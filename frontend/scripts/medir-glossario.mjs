/**
 * Mede o alcance do glossario do painel — e produz a fila de trabalho.
 *
 * ─── Por que este script existe ───────────────────────────────────────
 *
 * O painel tem um dicionario embutido (`src/utils/glossary.js`) e um
 * componente que mostra a definicao no toque (`components/Term.jsx`). Os dois
 * funcionam desde sempre, e em 23/09/2026 alcancavam SEIS das 63 telas: os
 * verbetes eram quase todos de indicador (MRR, churn, LTV, NPS), porque
 * nasceram junto das telas de diretoria, e o vocabulario que trava o usuario
 * novo e o da operacao — gateway, baixa, regua, competencia, ativacao.
 *
 * Contar isso a mao envelhece no dia seguinte. Este script responde, a
 * qualquer momento e sem opiniao:
 *
 *   1. quantos verbetes existem e quais telas usam o componente;
 *   2. quantas telas nao tem subtitulo (o outro lado da mesma divida);
 *   3. quais termos de negocio aparecem nas telas, quantas vezes, e em quais
 *      — que e a ORDEM em que vale a pena trabalhar;
 *   4. quais termos ja marcados apontam para verbete que nao existe. Isso
 *      hoje falha CALADO: `lookup()` devolve null e o `<T>` renderiza o texto
 *      sem explicacao nenhuma, entao o defeito e invisivel na tela.
 *
 * O plano que consome esta saida esta em `docs/PLANO-GLOSSARIO.md`.
 *
 * Uso, da raiz do repositorio ou de `frontend/`:
 *
 *   node frontend/scripts/medir-glossario.mjs
 *   node frontend/scripts/medir-glossario.mjs --paginas   # detalhe por tela
 */

import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const AQUI = dirname(fileURLToPath(import.meta.url))
const FRONTEND = resolve(AQUI, '..')
const PAGES = join(FRONTEND, 'src/pages')
const COMPONENTS = join(FRONTEND, 'src/components')
const GLOSSARIO = join(FRONTEND, 'src/utils/glossary.js')

const detalharPaginas = process.argv.includes('--paginas')

/**
 * Jargao de NEGOCIO que este sistema usa nas telas.
 *
 * A lista e curada de proposito, e o criterio e um so: entra o que engana.
 * CPF, CNPJ, CEP, SMS e PIX aparecem muito e NAO estao aqui — explicar o que
 * todo brasileiro ja sabe transforma o sublinhado pontilhado em ruido, e
 * quando tudo esta sublinhado ninguem toca em nada.
 *
 * Cada entrada traz as variantes com e sem acento porque a busca do
 * dicionario normaliza caixa e espaco, mas nao acento.
 */
const TERMOS_DE_NEGOCIO = {
  gateway: ['gateway'],
  comissao: ['comissão', 'comissao'],
  baixa: ['baixa'],
  boleto: ['boleto'],
  regua: ['régua', 'regua'],
  ativacao: ['ativação', 'ativacao'],
  inadimplencia: ['inadimpl'],
  fechamento: ['fechamento', 'payout'],
  multa_juros: ['multa', 'juros'],
  periodicidade: ['periodicidade'],
  montagem: ['montagem'],
  reajuste: ['reajuste', 'ipca'],
  segunda_via: ['segunda via'],
  competencia: ['competência', 'competencia'],
  recorrente: ['recorrente'],
  indicacao: ['indicação', 'indicacao'],
  portal_do_cliente: ['portal do cliente'],
  ponto_de_instalacao: ['ponto de instalação', 'ponto de instalacao'],
  modo_manual: ['modo manual'],
  conciliacao: ['conciliação', 'conciliacao'],
  comodato: ['comodato'],
  nfse: ['nfs-e'],
  carencia: ['carência', 'carencia'],
  meta_mensal: ['meta mensal'],
  geocerca: ['geocerca'],
}

function chavesDoGlossario() {
  const texto = readFileSync(GLOSSARIO, 'utf8')
  const chaves = new Set()
  for (const linha of texto.split('\n')) {
    const m = linha.match(/^\s{2}([A-Z][A-Z0-9_]*):\s+'/)
    if (m) chaves.add(m[1])
  }
  // Apelidos contam como chave alcancavel: `RETENÇÃO` -> `RETENTION`.
  for (const m of texto.matchAll(/^\s{2}'([^']+)':\s*'([A-Z0-9_]+)',/gm)) chaves.add(m[1].toUpperCase())
  return chaves
}

function arquivosJsx(dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir).filter((f) => f.endsWith('.jsx')).map((f) => join(dir, f))
}

function contar(texto, agulha) {
  let n = 0
  let i = 0
  while ((i = texto.indexOf(agulha, i)) !== -1) { n++; i += agulha.length }
  return n
}

const chaves = chavesDoGlossario()
const paginas = arquivosJsx(PAGES)
const componentes = arquivosJsx(COMPONENTS)

const usamT = []
const semSubtitulo = []
const comEstadoVazio = []
const termosMarcadosSemVerbete = []
const porTermo = new Map()
const porPagina = new Map()

for (const caminho of [...paginas, ...componentes]) {
  const bruto = readFileSync(caminho, 'utf8')
  const texto = bruto.toLowerCase()
  const nome = caminho.split(/[\\/]/).pop()
  const ehPagina = caminho.startsWith(PAGES)

  if (/<T\s/.test(bruto)) usamT.push(nome)
  if (ehPagina && !bruto.includes('subtitle=')) semSubtitulo.push(nome)
  if (bruto.includes('ios-empty')) comEstadoVazio.push(nome)

  // O defeito invisivel: termo marcado que o dicionario nao conhece.
  for (const m of bruto.matchAll(/<T\s+term="([^"]+)"/g)) {
    const termo = m[1].toUpperCase().replace(/\s+/g, ' ').trim()
    if (!chaves.has(termo)) termosMarcadosSemVerbete.push(`${nome}: ${m[1]}`)
  }

  if (!ehPagina) continue
  let total = 0
  const achadosAqui = []
  for (const [chave, variantes] of Object.entries(TERMOS_DE_NEGOCIO)) {
    const n = variantes.reduce((soma, v) => soma + contar(texto, v), 0)
    if (n === 0) continue
    porTermo.set(chave, (porTermo.get(chave) ?? 0) + n)
    total += n
    achadosAqui.push(`${chave}(${n})`)
  }
  if (total > 0) porPagina.set(nome, { total, termos: achadosAqui })
}

const n = (x) => String(x).padStart(3)

console.log('GLOSSARIO DO PAINEL — medido agora\n')
console.log(`  verbetes no dicionario ........ ${chaves.size}`)
console.log(`  telas que usam <T> ............ ${usamT.filter((f) => !f.startsWith('Term')).length} de ${paginas.length}`)
console.log(`  telas sem subtitulo ........... ${semSubtitulo.length}`)
console.log(`  arquivos com estado vazio ..... ${comEstadoVazio.length}`)

if (termosMarcadosSemVerbete.length) {
  console.log(`\n  ATENCAO — <T term="..."> sem verbete (falha calada na tela):`)
  for (const t of termosMarcadosSemVerbete) console.log(`    ${t}`)
} else {
  console.log(`\n  todo <T term="..."> aponta para verbete existente.`)
}

console.log('\nJARGAO NAS TELAS — quantas vezes cada termo aparece:')
for (const [termo, qtd] of [...porTermo.entries()].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${n(qtd)}x  ${termo}${chaves.has(termo.toUpperCase()) ? '   (ja no dicionario)' : ''}`)
}

console.log('\nFILA DE TRABALHO — telas com mais jargao primeiro:')
const fila = [...porPagina.entries()].sort((a, b) => b[1].total - a[1].total)
for (const [pagina, { total, termos }] of fila.slice(0, detalharPaginas ? fila.length : 12)) {
  console.log(`  ${n(total)}  ${pagina}`)
  if (detalharPaginas) console.log(`       ${termos.join(' ')}`)
}

if (detalharPaginas) {
  console.log('\nTELAS SEM SUBTITULO:')
  for (const p of semSubtitulo) console.log(`  ${p}`)
}
