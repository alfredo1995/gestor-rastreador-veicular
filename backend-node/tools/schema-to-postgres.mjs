/**
 * Converte o schema Prisma de MySQL para PostgreSQL.
 *
 * Gera `prisma/schema.postgres.prisma` a partir de `prisma/schema.prisma`.
 * Os dois convivem durante a transicao: producao e o backend PHP continuam
 * em MariaDB ate o corte, entao o schema original NAO e alterado.
 *
 *   node tools/schema-to-postgres.mjs            # gera e relata
 *   node tools/schema-to-postgres.mjs --check    # so relata, nao escreve
 *
 * ─── O que muda e por que ──────────────────────────────────────────
 *
 * @db.UnsignedBigInt -> (removido)
 *   PostgreSQL nao tem inteiro sem sinal. `BigInt` puro vira `bigint`, que
 *   cobre a mesma faixa util (IDs positivos ate 2^63). Nenhum ID do RASTOR
 *   chega perto disso.
 *
 * @db.TinyInt -> @db.SmallInt
 *   Nao existe TINYINT. As colunas sao flags 0/1; SmallInt preserva o valor
 *   e o shape JSON. Converter para Boolean mudaria a resposta da API de
 *   0/1 para false/true e quebraria frontend e app — fica para depois, se
 *   for o caso, com mudanca coordenada.
 *
 * @db.LongText -> @db.Text
 *   `text` do PostgreSQL nao tem limite pratico; LONGTEXT nao existe.
 *
 * provider mysql -> postgresql
 *
 * ─── O que NAO muda ────────────────────────────────────────────────
 * VarChar, Text, Decimal, Date e Char sao validos nos dois bancos.
 * Enums do Prisma viram tipos enum nativos no PostgreSQL, sem ajuste.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ORIGEM = path.join(ROOT, 'prisma', 'schema.prisma')
const DESTINO = path.join(ROOT, 'prisma', 'schema.postgres.prisma')

/** Cada regra: o que casar, com que trocar, e por que. */
const REGRAS = [
  {
    nome: 'UnsignedBigInt -> bigint',
    // Remove o atributo e o espaco extra que ele deixa
    de: /\s*@db\.UnsignedBigInt/g,
    para: '',
    motivo: 'PostgreSQL nao tem inteiro sem sinal',
  },
  {
    // Precisa vir ANTES da regra de TinyInt para nao depender de ordem de
    // leitura humana — as duas nao se sobrepoem no regex, mas ficam juntas.
    //
    // Esta regra faltava, e a falta so aparecia como a CONVERSAO INTEIRA
    // recusando escrever ("atributos sem equivalente tratado"). Quem topasse
    // com isso concluiria que o gerador nao serve e editaria
    // schema.postgres.prisma a mao — que e exatamente o que o cabecalho dele
    // manda nao fazer. As duas colunas afetadas (tenants.dia_vencimento e
    // whatsapp_queue.tentativas) ja estavam com SmallInt no destino, gravadas
    // a mao: o desvio existiu e ninguem viu.
    nome: 'UnsignedTinyInt -> SmallInt',
    de: /@db.UnsignedTinyInt/g,
    para: '@db.SmallInt',
    motivo: 'TINYINT UNSIGNED nao existe; SmallInt cobre 0-255 com folga',
  },
  {
    nome: 'TinyInt -> SmallInt',
    de: /@db\.TinyInt/g,
    para: '@db.SmallInt',
    motivo: 'TINYINT nao existe; SmallInt preserva o valor 0/1',
  },
  {
    nome: 'LongText -> Text',
    de: /@db\.LongText/g,
    para: '@db.Text',
    motivo: 'LONGTEXT nao existe; text do PostgreSQL nao tem limite pratico',
  },
  {
    nome: 'provider mysql -> postgresql',
    de: /provider\s*=\s*"mysql"/g,
    para: 'provider = "postgresql"',
    motivo: 'conector do banco',
  },
  {
    nome: 'DATABASE_URL -> DATABASE_URL_POSTGRES',
    de: /env\("DATABASE_URL"\)/g,
    para: 'env("DATABASE_URL_POSTGRES")',
    motivo: 'os dois bancos convivem na transicao; cada schema le a sua URL',
  },
  {
    nome: 'cliente gerado em pasta propria',
    de: /generator client \{\s*\n\s*provider = "prisma-client-js"\s*\n\}/,
    para: 'generator client {\n  provider = "prisma-client-js"\n  output   = "../node_modules/.prisma/client-postgres"\n}',
    motivo: 'nao sobrescrever o cliente do MySQL, que segue em uso',
  },
]

/** Atributos que continuam validos — verificados para nao passar nada batido. */
const COMPATIVEIS = ['@db.VarChar', '@db.Text', '@db.Decimal', '@db.Date', '@db.Char', '@db.SmallInt']

const CABECALHO = `// ATENCAO: arquivo GERADO por tools/schema-to-postgres.mjs — nao editar a mao.
// Fonte: prisma/schema.prisma (MariaDB). Regenerar apos qualquer mudanca la.
//
// Convive com o schema MySQL durante a migracao: producao e o backend PHP
// seguem em MariaDB ate o corte.

`

function main() {
  const apenasChecar = process.argv.includes('--check')
  const original = fs.readFileSync(ORIGEM, 'utf8')
  let saida = original
  const aplicadas = []

  for (const r of REGRAS) {
    const n = (saida.match(r.de) ?? []).length
    if (n > 0) saida = saida.replace(r.de, r.para)
    aplicadas.push({ ...r, ocorrencias: n })
  }

  // Nenhum atributo exclusivo do MySQL pode sobrar
  const restantes = [...saida.matchAll(/@db\.[A-Za-z]+/g)]
    .map((m) => m[0])
    .filter((a) => !COMPATIVEIS.includes(a))
  const naoConvertidos = [...new Set(restantes)]

  console.log('\n══ CONVERSAO DE SCHEMA: MySQL -> PostgreSQL ══\n')
  for (const r of aplicadas) {
    console.log(`  ${String(r.ocorrencias).padStart(4)}  ${r.nome.padEnd(34)} ${r.motivo}`)
  }

  const tipos = {}
  for (const m of saida.matchAll(/@db\.[A-Za-z]+/g)) tipos[m[0]] = (tipos[m[0]] ?? 0) + 1
  console.log('\n  atributos no schema convertido:')
  for (const [t, n] of Object.entries(tipos).sort((a, b) => b[1] - a[1])) {
    console.log(`    ${String(n).padStart(4)}  ${t}`)
  }

  if (naoConvertidos.length) {
    console.error(`\n  FALHA: atributos sem equivalente tratado: ${naoConvertidos.join(', ')}`)
    process.exit(1)
  }
  console.log('\n  nenhum atributo exclusivo do MySQL restante.')

  const models = (saida.match(/^model /gm) ?? []).length
  const enums = (saida.match(/^enum /gm) ?? []).length
  console.log(`  ${models} models · ${enums} enums preservados`)

  if (apenasChecar) {
    console.log('\n  --check: nada foi escrito.\n')
    return
  }

  fs.writeFileSync(DESTINO, CABECALHO + saida)
  console.log(`\n  gerado: ${path.relative(ROOT, DESTINO)}\n`)
}

main()
