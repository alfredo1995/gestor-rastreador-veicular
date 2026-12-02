/**
 * Inventario do SQL cru que nao roda em PostgreSQL.
 *
 * O schema Prisma e convertido automaticamente, mas as ~110 chamadas de
 * $queryRaw/$executeRaw contem SQL escrito a mao com sintaxe do MySQL. Cada
 * uma precisa de decisao humana — este script apenas localiza e classifica,
 * para que o trabalho seja mensuravel em vez de estimado.
 *
 *   node tools/sql-mysql-inventory.mjs
 *   node tools/sql-mysql-inventory.mjs --json out.json
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SRC = path.join(ROOT, 'src')

/** Cada padrao: como detectar, e qual o equivalente em PostgreSQL. */
const PADROES = [
  { id: 'DATE_FORMAT', re: /\bDATE_FORMAT\s*\(/gi, equivalente: "TO_CHAR(campo, 'YYYY-MM')", risco: 'alto' },
  { id: 'DATE_SUB', re: /\bDATE_SUB\s*\(/gi, equivalente: "campo - INTERVAL '1 day'", risco: 'alto' },
  { id: 'DATE_ADD', re: /\bDATE_ADD\s*\(/gi, equivalente: "campo + INTERVAL '1 day'", risco: 'alto' },
  { id: 'LAST_DAY', re: /\bLAST_DAY\s*\(/gi, equivalente: "date_trunc('month', d) + INTERVAL '1 month - 1 day'", risco: 'alto' },
  { id: 'TIMESTAMPDIFF', re: /\bTIMESTAMPDIFF\s*\(/gi, equivalente: 'EXTRACT(EPOCH FROM (a - b))/60', risco: 'alto' },
  { id: 'DATEDIFF', re: /\bDATEDIFF\s*\(/gi, equivalente: '(a::date - b::date)', risco: 'alto' },
  { id: 'CURDATE', re: /\bCURDATE\s*\(\s*\)/gi, equivalente: 'CURRENT_DATE', risco: 'baixo' },
  { id: 'INTERVAL n UNIT', re: /\bINTERVAL\s+[^\s)]+\s+(SECOND|MINUTE|HOUR|DAY|MONTH|YEAR)\b/gi, equivalente: "INTERVAL '1 day' (string)", risco: 'alto' },
  { id: 'IFNULL', re: /\bIFNULL\s*\(/gi, equivalente: 'COALESCE(', risco: 'baixo' },
  { id: 'ON DUPLICATE KEY', re: /\bON\s+DUPLICATE\s+KEY\s+UPDATE\b/gi, equivalente: 'ON CONFLICT (col) DO UPDATE SET', risco: 'alto' },
  { id: 'crase (identificador)', re: /`[a-z_][a-z0-9_]*`/gi, equivalente: 'aspas duplas ou nada', risco: 'medio' },
  { id: 'SUM(condicao) booleana', re: /\bSUM\s*\(\s*[a-z_.]+\s*(=|<>|>=|<=|IN)\s/gi, equivalente: 'SUM(CASE WHEN cond THEN 1 ELSE 0 END)', risco: 'alto' },
  { id: 'GROUP_CONCAT', re: /\bGROUP_CONCAT\s*\(/gi, equivalente: 'STRING_AGG(campo, sep)', risco: 'medio' },
  // Sem `i` de proposito: `describe(` do Vitest casava com DESCRIBE e o
  // inventario acusava incompatibilidade em arquivo de teste.
  { id: 'SHOW / DESCRIBE', re: /\b(SHOW\s+(GLOBAL\s+)?(STATUS|VARIABLES|COLUMNS|INDEX)|DESCRIBE\s+[a-z_]+)\b/g, equivalente: 'catalogo pg_* / information_schema', risco: 'medio' },
  { id: 'AUTO_INCREMENT', re: /\bAUTO_INCREMENT\b/gi, equivalente: 'GENERATED ... AS IDENTITY', risco: 'medio' },
  { id: 'ENGINE=InnoDB', re: /\bENGINE\s*=\s*InnoDB\b/gi, equivalente: '(remover)', risco: 'baixo' },
  // REPLACE(str, de, para) e SQL padrao e funciona igual no PostgreSQL —
  // estava listado por engano. O problema do REPLACE aninhado nao e
  // portabilidade e sim desempenho: nenhum indice cobre a expressao, e a
  // consulta vira varredura completa. Isso esta registrado no relatorio como
  // risco de escalabilidade, que e onde pertence.
]

function arquivos(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name)
    if (e.isDirectory()) arquivos(full, acc)
    else if (e.name.endsWith('.ts') && !e.name.endsWith('.test.ts')) acc.push(full)
  }
  return acc
}

/**
 * Ignora comentario.
 *
 * Sem isto o inventario contava as proprias notas que explicam as migracoes
 * — os identificadores escritos entre crases num comentario casavam com o
 * padrao de crase do SQL, e a documentacao das correcoes inflava o numero de
 * pendencias. O relatorio chegou a mostrar 63 ocorrencias quando o codigo real
 * ja estava limpo.
 */
function ehComentario(linha) {
  const t = linha.trim()
  return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*') || t.startsWith('--')
}

function main() {
  const achados = []
  for (const full of arquivos(SRC)) {
    const rel = path.relative(ROOT, full).replace(/\\/g, '/')
    const linhas = fs.readFileSync(full, 'utf8').split(/\r?\n/)
    linhas.forEach((linha, i) => {
      if (ehComentario(linha)) return
      for (const p of PADROES) {
        p.re.lastIndex = 0
        if (p.re.test(linha)) {
          achados.push({ arquivo: rel, linha: i + 1, padrao: p.id, risco: p.risco, equivalente: p.equivalente, trecho: linha.trim().slice(0, 90) })
        }
      }
    })
  }

  const porPadrao = {}
  const porArquivo = {}
  for (const a of achados) {
    porPadrao[a.padrao] = (porPadrao[a.padrao] ?? 0) + 1
    porArquivo[a.arquivo] = (porArquivo[a.arquivo] ?? 0) + 1
  }

  console.log('\n══ SQL INCOMPATIVEL COM POSTGRESQL ══\n')
  console.log(`${achados.length} ocorrencias em ${Object.keys(porArquivo).length} arquivos\n`)

  console.log('por padrao:')
  for (const [id, n] of Object.entries(porPadrao).sort((a, b) => b[1] - a[1])) {
    const p = PADROES.find((x) => x.id === id)
    console.log(`  ${String(n).padStart(4)}  ${id.padEnd(24)} ${p.risco.padEnd(6)} -> ${p.equivalente}`)
  }

  console.log('\narquivos mais afetados:')
  for (const [f, n] of Object.entries(porArquivo).sort((a, b) => b[1] - a[1]).slice(0, 12)) {
    console.log(`  ${String(n).padStart(4)}  ${f}`)
  }

  const alto = achados.filter((a) => a.risco === 'alto').length
  console.log(`\nrisco alto (mudam resultado silenciosamente se traduzidos errado): ${alto}`)
  console.log(`risco medio/baixo: ${achados.length - alto}`)

  const i = process.argv.indexOf('--json')
  if (i !== -1 && process.argv[i + 1]) {
    fs.writeFileSync(process.argv[i + 1], JSON.stringify({ total: achados.length, porPadrao, porArquivo, achados }, null, 2))
    console.log(`\ninventario salvo em ${process.argv[i + 1]}`)
  }
  console.log()
}

main()
