/**
 * Analise estatica do backend: complexidade ciclomatica, tamanho de funcoes,
 * profundidade de aninhamento, grafo de imports, dependencias circulares e
 * acoplamento (fan-in / fan-out).
 *
 * Usa a API do compilador TypeScript — AST real, nao heuristica de regex.
 *
 *   node tools/analyze-code.mjs              # relatorio no console
 *   node tools/analyze-code.mjs --json out.json
 *
 * Limites adotados (secao "Complexidade" do relatorio de qualidade):
 *   complexidade ciclomatica  <= 10  (aceitavel)   11-20 (alto)   > 20 (critico)
 *   linhas por funcao         <= 50  (aceitavel)   51-100 (alto)  > 100 (critico)
 *   profundidade de blocos    <= 4
 */
import ts from 'typescript'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SRC = path.join(ROOT, 'src')

export const LIMITS = {
  complexity: { ok: 10, high: 20 },
  lines: { ok: 50, high: 100 },
  depth: { ok: 4, high: 6 },
  fileLines: { ok: 300, high: 500 },
}

/**
 * Coleta os .ts de producao. Testes ficam de fora de proposito: descrevem
 * cenarios e naturalmente tem funcoes longas, o que inflaria as metricas de
 * complexidade do codigo que roda em producao — justamente o que se quer medir.
 */
function walk(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, acc)
    else if (
      entry.name.endsWith('.ts') &&
      !entry.name.endsWith('.d.ts') &&
      !entry.name.endsWith('.test.ts') &&
      !entry.name.endsWith('.spec.ts')
    ) acc.push(full)
  }
  return acc
}

/** Pontos de decisao que somam +1 na complexidade ciclomatica de McCabe. */
function isDecisionPoint(node) {
  switch (node.kind) {
    case ts.SyntaxKind.IfStatement:
    case ts.SyntaxKind.ForStatement:
    case ts.SyntaxKind.ForInStatement:
    case ts.SyntaxKind.ForOfStatement:
    case ts.SyntaxKind.WhileStatement:
    case ts.SyntaxKind.DoStatement:
    case ts.SyntaxKind.CatchClause:
    case ts.SyntaxKind.ConditionalExpression:
      return true
    case ts.SyntaxKind.CaseClause:
      return node.statements.length > 0 // case vazio (fallthrough) nao ramifica
    case ts.SyntaxKind.BinaryExpression: {
      const op = node.operatorToken.kind
      return op === ts.SyntaxKind.AmpersandAmpersandToken
        || op === ts.SyntaxKind.BarBarToken
        || op === ts.SyntaxKind.QuestionQuestionToken
    }
    default:
      return false
  }
}

const NESTING_KINDS = new Set([
  ts.SyntaxKind.IfStatement, ts.SyntaxKind.ForStatement, ts.SyntaxKind.ForInStatement,
  ts.SyntaxKind.ForOfStatement, ts.SyntaxKind.WhileStatement, ts.SyntaxKind.DoStatement,
  ts.SyntaxKind.SwitchStatement, ts.SyntaxKind.TryStatement,
])

function isFunctionLike(node) {
  return ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node)
    || ts.isArrowFunction(node) || ts.isMethodDeclaration(node)
    || ts.isGetAccessor(node) || ts.isSetAccessor(node) || ts.isConstructorDeclaration(node)
}

/** Nome legivel para a funcao (inclui a rota quando e handler de router). */
function functionName(node, sourceFile) {
  if (node.name) return node.name.getText(sourceFile)
  const p = node.parent
  if (p && ts.isVariableDeclaration(p) && p.name) return p.name.getText(sourceFile)
  if (p && ts.isPropertyAssignment(p) && p.name) return p.name.getText(sourceFile)
  // handler passado direto para router.get('/rota', ...) — usa a rota como nome
  if (p && ts.isCallExpression(p)) {
    const callee = p.expression.getText(sourceFile)
    const first = p.arguments[0]
    if (first && ts.isStringLiteral(first)) return `${callee}('${first.text}')`
    return `${callee}(...)`
  }
  return '<anonima>'
}

function analyzeFile(file) {
  const text = fs.readFileSync(file, 'utf8')
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.ES2022, true)
  const rel = path.relative(ROOT, file).replace(/\\/g, '/')
  const functions = []
  const imports = []

  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier)) continue

    // `import type` NAO e dependencia em tempo de execucao.
    //
    // O TypeScript apaga esses imports na compilacao: o `.js` que roda nao
    // tem require nenhum para o arquivo citado. Conta-los inventava ciclo
    // onde nao ha — medido em 18/09/2026, o "ciclo"
    // zapmax-service -> provedor -> whatsapp-service era exatamente isto: os
    // dois servicos so pegam a INTERFACE `ClienteDeWhatsApp` de `provedor`,
    // com `import type`, e o provedor instancia os dois.
    //
    // Importa distinguir porque ciclo de tipo nao tem os riscos do ciclo de
    // verdade (ordem de inicializacao, export `undefined` em tempo de carga),
    // e relatorio que acusa problema inexistente ensina a ignorar o relatorio.
    const clausula = st.importClause
    const soTipo = clausula?.isTypeOnly === true
    if (soTipo) continue

    imports.push(st.moduleSpecifier.text)
  }

  /** Percorre o corpo de UMA funcao, sem descer em funcoes aninhadas. */
  function measure(fnNode) {
    let complexity = 1
    let maxDepth = 0
    const visit = (node, depth) => {
      if (node !== fnNode && isFunctionLike(node)) return // funcao aninhada mede separado
      if (isDecisionPoint(node)) complexity++
      const nextDepth = NESTING_KINDS.has(node.kind) ? depth + 1 : depth
      if (nextDepth > maxDepth) maxDepth = nextDepth
      ts.forEachChild(node, (c) => visit(c, nextDepth))
    }
    ts.forEachChild(fnNode, (c) => visit(c, 0))
    return { complexity, maxDepth }
  }

  const collect = (node) => {
    if (isFunctionLike(node)) {
      const start = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line
      const end = sf.getLineAndCharacterOfPosition(node.getEnd()).line
      const { complexity, maxDepth } = measure(node)
      functions.push({
        file: rel,
        name: functionName(node, sf),
        line: start + 1,
        lines: end - start + 1,
        params: node.parameters?.length ?? 0,
        complexity,
        maxDepth,
      })
    }
    ts.forEachChild(node, collect)
  }
  ts.forEachChild(sf, collect)

  return {
    file: rel,
    lines: text.split(/\r?\n/).length,
    functions,
    imports,
  }
}

/** Resolve import relativo (.js do ESM -> .ts no disco) para caminho do projeto. */
function resolveImport(fromFile, spec) {
  if (!spec.startsWith('.')) return null // pacote externo
  const base = path.resolve(path.dirname(path.join(ROOT, fromFile)), spec)
  const cands = [
    base.replace(/\.js$/, '.ts'),
    `${base}.ts`,
    path.join(base, 'index.ts'),
  ]
  for (const c of cands) {
    if (fs.existsSync(c)) return path.relative(ROOT, c).replace(/\\/g, '/')
  }
  return null
}

/** Tarjan: componentes fortemente conexos = ciclos de import. */
function findCycles(graph) {
  let index = 0
  const idx = new Map(), low = new Map(), onStack = new Set(), stack = []
  const sccs = []

  function strongconnect(v) {
    idx.set(v, index); low.set(v, index); index++
    stack.push(v); onStack.add(v)
    for (const w of graph.get(v) ?? []) {
      if (!idx.has(w)) { strongconnect(w); low.set(v, Math.min(low.get(v), low.get(w))) }
      else if (onStack.has(w)) low.set(v, Math.min(low.get(v), idx.get(w)))
    }
    if (low.get(v) === idx.get(v)) {
      const comp = []
      let w
      do { w = stack.pop(); onStack.delete(w); comp.push(w) } while (w !== v)
      if (comp.length > 1) sccs.push(comp)
      else if ((graph.get(v) ?? []).includes(v)) sccs.push(comp) // auto-import
    }
  }
  for (const v of graph.keys()) if (!idx.has(v)) strongconnect(v)
  return sccs
}

function main() {
  const files = walk(SRC)
  const analyses = files.map(analyzeFile)

  // ── grafo de imports internos ──
  const graph = new Map()
  const externalDeps = new Map()
  for (const a of analyses) {
    const targets = []
    for (const spec of a.imports) {
      const resolved = resolveImport(a.file, spec)
      if (resolved) targets.push(resolved)
      else if (!spec.startsWith('.')) {
        const pkg = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]
        externalDeps.set(pkg, (externalDeps.get(pkg) ?? 0) + 1)
      }
    }
    graph.set(a.file, targets)
  }

  // fan-out = quantos modulos ele importa; fan-in = quantos o importam
  const fanIn = new Map()
  for (const [, targets] of graph) {
    for (const t of targets) fanIn.set(t, (fanIn.get(t) ?? 0) + 1)
  }
  const coupling = analyses.map((a) => ({
    file: a.file,
    fanOut: (graph.get(a.file) ?? []).length,
    fanIn: fanIn.get(a.file) ?? 0,
    lines: a.lines,
  }))

  const cycles = findCycles(graph)
  const allFns = analyses.flatMap((a) => a.functions)

  const classify = (fn) => {
    if (fn.complexity > LIMITS.complexity.high || fn.lines > LIMITS.lines.high) return 'critico'
    if (fn.complexity > LIMITS.complexity.ok || fn.lines > LIMITS.lines.ok || fn.maxDepth > LIMITS.depth.ok) return 'alto'
    return 'ok'
  }
  for (const fn of allFns) fn.nivel = classify(fn)

  const report = {
    gerado_em: new Date().toISOString(),
    limites: LIMITS,
    resumo: {
      arquivos: analyses.length,
      linhas: analyses.reduce((s, a) => s + a.lines, 0),
      funcoes: allFns.length,
      complexidade_media: Math.round((allFns.reduce((s, f) => s + f.complexity, 0) / allFns.length) * 100) / 100,
      complexidade_max: Math.max(...allFns.map((f) => f.complexity)),
      funcoes_criticas: allFns.filter((f) => f.nivel === 'critico').length,
      funcoes_altas: allFns.filter((f) => f.nivel === 'alto').length,
      ciclos_import: cycles.length,
      pacotes_externos: externalDeps.size,
    },
    piores_funcoes: [...allFns].sort((a, b) => b.complexity - a.complexity).slice(0, 25),
    funcoes_longas: [...allFns].sort((a, b) => b.lines - a.lines).slice(0, 15),
    arquivos_grandes: [...analyses].sort((a, b) => b.lines - a.lines).slice(0, 15)
      .map((a) => ({ file: a.file, lines: a.lines, funcoes: a.functions.length })),
    ciclos: cycles,
    acoplamento_fan_in: [...coupling].sort((a, b) => b.fanIn - a.fanIn).slice(0, 15),
    acoplamento_fan_out: [...coupling].sort((a, b) => b.fanOut - a.fanOut).slice(0, 15),
    pacotes_externos: [...externalDeps.entries()].sort((a, b) => b[1] - a[1]).map(([nome, usos]) => ({ nome, usos })),
  }

  const jsonIdx = process.argv.indexOf('--json')
  if (jsonIdx !== -1 && process.argv[jsonIdx + 1]) {
    fs.writeFileSync(process.argv[jsonIdx + 1], JSON.stringify(report, null, 2))
    console.log(`relatorio salvo em ${process.argv[jsonIdx + 1]}`)
  }

  const r = report.resumo
  console.log('\n══ ANALISE ESTATICA — backend-node/src ══')
  console.log(`arquivos ${r.arquivos} · linhas ${r.linhas} · funcoes ${r.funcoes}`)
  console.log(`complexidade media ${r.complexidade_media} · maxima ${r.complexidade_max}`)
  console.log(`funcoes CRITICAS ${r.funcoes_criticas} · ALTAS ${r.funcoes_altas}`)
  console.log(`ciclos de import ${r.ciclos_import} · pacotes externos ${r.pacotes_externos}`)

  console.log('\n── 12 funcoes mais complexas ──')
  for (const f of report.piores_funcoes.slice(0, 12)) {
    console.log(`  CC ${String(f.complexity).padStart(3)} | ${String(f.lines).padStart(4)} linhas | prof ${f.maxDepth} | ${f.nivel.toUpperCase().padEnd(8)} | ${f.file}:${f.line} ${f.name}`)
  }

  console.log('\n── arquivos maiores ──')
  for (const a of report.arquivos_grandes.slice(0, 8)) {
    console.log(`  ${String(a.lines).padStart(4)} linhas | ${a.funcoes} funcoes | ${a.file}`)
  }

  console.log('\n── acoplamento (fan-in: quantos modulos dependem dele) ──')
  for (const c of report.acoplamento_fan_in.slice(0, 8)) {
    console.log(`  fan-in ${String(c.fanIn).padStart(3)} | fan-out ${String(c.fanOut).padStart(2)} | ${c.file}`)
  }

  console.log(`\n── dependencias circulares: ${cycles.length} ──`)
  for (const c of cycles.slice(0, 10)) console.log(`  ${c.join(' -> ')}`)

  console.log()
}

main()
