/**
 * Mapa dos modulos do backend.
 *
 * Para cada modulo extrai o que e preciso saber para (a) testar em isolamento
 * e (b) decidir, na reuniao de escopo, se ele entra ou nao no lancamento:
 *
 *   endpoints          metodo + rota de cada handler
 *   perfis             quem pode chamar (requireProfile / publico)
 *   camada             tem .service.ts ou a logica esta na rota
 *   tamanho            linhas e numero de funcoes
 *   complexidade       pior funcao e media do modulo
 *   tabelas            tabelas do banco que o modulo toca
 *   integracoes        servicos externos de que depende (Traccar, Asaas, ...)
 *   testes             se ha arquivo de teste cobrindo o modulo
 *   testabilidade      o que e preciso para exercitar o modulo isoladamente
 *
 *   node tools/map-modules.mjs                 # tabela no console
 *   node tools/map-modules.mjs --json out.json
 */
import ts from 'typescript'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const MODULES = path.join(ROOT, 'src', 'modules')

/** Servicos externos: se o modulo importa, depende de rede/credencial para rodar. */
const INTEGRACOES = {
  'traccar-client-factory': 'Traccar/TrackMax',
  'traccar-service': 'Traccar/TrackMax',
  'asaas-service': 'Asaas (cobranca)',
  'whatsapp-service': 'WhatsApp',
  'email-service': 'SMTP',
  'http-client': 'HTTP externo',
}

const METODOS = new Set(['get', 'post', 'put', 'patch', 'delete', 'all'])

function listarArquivos(dir) {
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.ts')) : []
}

function analisarArquivo(full) {
  const texto = fs.readFileSync(full, 'utf8')
  const sf = ts.createSourceFile(full, texto, ts.ScriptTarget.ES2022, true)

  const endpoints = []
  const perfis = new Set()
  const tabelas = new Set()
  const integracoes = new Set()
  let publico = false

  for (const st of sf.statements) {
    if (ts.isImportDeclaration(st) && ts.isStringLiteral(st.moduleSpecifier)) {
      for (const [arquivo, nome] of Object.entries(INTEGRACOES)) {
        if (st.moduleSpecifier.text.includes(arquivo)) integracoes.add(nome)
      }
    }
  }

  const visitar = (node) => {
    // xRouter.get('/rota', ...)
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const metodo = node.expression.name.text.toLowerCase()
      const alvo = node.expression.expression.getText(sf)
      const arg0 = node.arguments[0]

      if (METODOS.has(metodo) && alvo.endsWith('Router') && arg0 && ts.isStringLiteral(arg0)) {
        const mws = node.arguments.slice(1).map((a) => a.getText(sf)).join(' ')
        endpoints.push({
          metodo: metodo.toUpperCase(),
          rota: `/api${arg0.text}`,
          publico: alvo.includes('Public'),
        })
        if (alvo.includes('Public')) publico = true
        for (const m of mws.matchAll(/requireProfile\(([^)]*)\)/g)) {
          for (const p of m[1].split(',')) {
            const limpo = p.trim().replace(/['"]/g, '')
            if (limpo) perfis.add(limpo)
          }
        }
      }

      // .use('/prefixo', requireAuth, requireProfile(...))
      if (metodo === 'use' && alvo.endsWith('Router')) {
        const txt = node.getText(sf)
        for (const m of txt.matchAll(/requireProfile\(([^)]*)\)/g)) {
          for (const p of m[1].split(',')) {
            const limpo = p.trim().replace(/['"]/g, '')
            if (limpo) perfis.add(limpo)
          }
        }
      }

      // prisma.tabela.metodo(...)
      if (alvo.startsWith('prisma.')) {
        const t = alvo.split('.')[1]
        if (t && !['$queryRaw', '$executeRaw', '$transaction'].includes(t)) tabelas.add(t)
      }
    }
    ts.forEachChild(node, visitar)
  }
  ts.forEachChild(sf, visitar)

  // tabelas citadas em SQL cru
  for (const m of texto.matchAll(/\b(?:FROM|JOIN|INTO|UPDATE)\s+`?([a-z_]{3,})`?/gi)) {
    const t = m[1].toLowerCase()
    if (!['select', 'where', 'values', 'set', 'dual'].includes(t)) tabelas.add(t)
  }

  return { endpoints, perfis: [...perfis], tabelas: [...tabelas], integracoes: [...integracoes], publico, linhas: texto.split(/\r?\n/).length }
}

function complexidadeDe(full) {
  const sf = ts.createSourceFile(full, fs.readFileSync(full, 'utf8'), ts.ScriptTarget.ES2022, true)
  let max = 0, soma = 0, n = 0
  const ehFuncao = (x) => ts.isFunctionDeclaration(x) || ts.isFunctionExpression(x)
    || ts.isArrowFunction(x) || ts.isMethodDeclaration(x)
  const medir = (fn) => {
    let cc = 1
    const anda = (x) => {
      if (x !== fn && ehFuncao(x)) return
      const k = x.kind
      if (k === ts.SyntaxKind.IfStatement || k === ts.SyntaxKind.ForStatement
        || k === ts.SyntaxKind.ForOfStatement || k === ts.SyntaxKind.ForInStatement
        || k === ts.SyntaxKind.WhileStatement || k === ts.SyntaxKind.DoStatement
        || k === ts.SyntaxKind.CatchClause || k === ts.SyntaxKind.ConditionalExpression) cc++
      if (k === ts.SyntaxKind.CaseClause && x.statements.length) cc++
      if (ts.isBinaryExpression(x)) {
        const op = x.operatorToken.kind
        if (op === ts.SyntaxKind.AmpersandAmpersandToken || op === ts.SyntaxKind.BarBarToken
          || op === ts.SyntaxKind.QuestionQuestionToken) cc++
      }
      ts.forEachChild(x, anda)
    }
    ts.forEachChild(fn, anda)
    return cc
  }
  const coleta = (x) => {
    if (ehFuncao(x)) { const cc = medir(x); if (cc > max) max = cc; soma += cc; n++ }
    ts.forEachChild(x, coleta)
  }
  ts.forEachChild(sf, coleta)
  return { max, media: n ? Math.round((soma / n) * 100) / 100 : 0, funcoes: n }
}

/** O que e preciso montar para exercitar o modulo sem subir o sistema inteiro. */
function testabilidade(m) {
  const requisitos = []
  if (m.integracoes.length) requisitos.push(`stub de ${m.integracoes.join(' e ')}`)
  if (m.tabelas.length) requisitos.push(`dados em ${m.tabelas.length} tabela(s)`)
  if (!m.temService) requisitos.push('subir HTTP (logica na rota)')
  if (m.publico) requisitos.push('sem auth (rota publica)')
  else if (m.perfis.length) requisitos.push(`token de ${m.perfis.join('/')}`)
  else requisitos.push('token autenticado')

  let nivel = 'facil'
  if (!m.temService && m.integracoes.length) nivel = 'dificil'
  else if (!m.temService || m.integracoes.length) nivel = 'medio'
  return { nivel, requisitos }
}

function main() {
  const nomes = fs.readdirSync(MODULES).filter((d) =>
    fs.statSync(path.join(MODULES, d)).isDirectory())

  const modulos = nomes.map((nome) => {
    const dir = path.join(MODULES, nome)
    const arquivos = listarArquivos(dir)
    const temService = arquivos.some((f) => f.endsWith('.service.ts'))
    const temTeste = arquivos.some((f) => f.endsWith('.test.ts'))

    const agregado = {
      nome, temService, temTeste,
      endpoints: [], perfis: new Set(), tabelas: new Set(), integracoes: new Set(),
      publico: false, linhas: 0, funcoes: 0, ccMax: 0, ccSoma: 0, ccN: 0,
    }

    for (const f of arquivos) {
      if (f.endsWith('.test.ts')) continue
      const full = path.join(dir, f)
      const a = analisarArquivo(full)
      const c = complexidadeDe(full)
      agregado.endpoints.push(...a.endpoints)
      a.perfis.forEach((p) => agregado.perfis.add(p))
      a.tabelas.forEach((t) => agregado.tabelas.add(t))
      a.integracoes.forEach((i) => agregado.integracoes.add(i))
      agregado.publico ||= a.publico
      agregado.linhas += a.linhas
      agregado.funcoes += c.funcoes
      agregado.ccMax = Math.max(agregado.ccMax, c.max)
      agregado.ccSoma += c.media * c.funcoes
      agregado.ccN += c.funcoes
    }

    const m = {
      nome,
      temService,
      temTeste,
      publico: agregado.publico,
      endpoints: agregado.endpoints,
      qtdEndpoints: agregado.endpoints.length,
      perfis: [...agregado.perfis].sort(),
      tabelas: [...agregado.tabelas].sort(),
      integracoes: [...agregado.integracoes].sort(),
      linhas: agregado.linhas,
      funcoes: agregado.funcoes,
      cc_max: agregado.ccMax,
      cc_media: agregado.ccN ? Math.round((agregado.ccSoma / agregado.ccN) * 100) / 100 : 0,
    }
    m.testabilidade = testabilidade(m)
    return m
  })

  modulos.sort((a, b) => b.linhas - a.linhas)

  const total = {
    modulos: modulos.length,
    endpoints: modulos.reduce((s, m) => s + m.qtdEndpoints, 0),
    com_service: modulos.filter((m) => m.temService).length,
    com_teste: modulos.filter((m) => m.temTeste).length,
    publicos: modulos.filter((m) => m.publico).length,
    com_integracao: modulos.filter((m) => m.integracoes.length).length,
    faceis: modulos.filter((m) => m.testabilidade.nivel === 'facil').length,
    medios: modulos.filter((m) => m.testabilidade.nivel === 'medio').length,
    dificeis: modulos.filter((m) => m.testabilidade.nivel === 'dificil').length,
  }

  console.log('\n══ MAPA DE MODULOS — backend-node ══')
  console.log(`${total.modulos} modulos · ${total.endpoints} endpoints`)
  console.log(`com camada de service: ${total.com_service} · com teste: ${total.com_teste}`)
  console.log(`com integracao externa: ${total.com_integracao} · com rota publica: ${total.publicos}`)
  console.log(`testabilidade -> facil ${total.faceis} · medio ${total.medios} · dificil ${total.dificeis}\n`)

  console.log('modulo'.padEnd(21) + 'end'.padStart(4) + 'linhas'.padStart(8) + 'ccMax'.padStart(7)
    + '  svc tst  ' + 'testar'.padEnd(8) + 'integracoes')
  console.log('─'.repeat(104))
  for (const m of modulos) {
    console.log(
      m.nome.padEnd(21) +
      String(m.qtdEndpoints).padStart(4) +
      String(m.linhas).padStart(8) +
      String(m.cc_max).padStart(7) +
      '   ' + (m.temService ? ' S ' : ' - ') + (m.temTeste ? ' S ' : ' - ') + ' ' +
      m.testabilidade.nivel.padEnd(8) +
      (m.integracoes.join(', ') || '—')
    )
  }

  const i = process.argv.indexOf('--json')
  if (i !== -1 && process.argv[i + 1]) {
    fs.writeFileSync(process.argv[i + 1], JSON.stringify({ gerado_em: new Date().toISOString(), total, modulos }, null, 2))
    console.log(`\nmapa salvo em ${process.argv[i + 1]}`)
  }
}

main()
