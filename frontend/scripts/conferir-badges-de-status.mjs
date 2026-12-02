#!/usr/bin/env node
/**
 * GUARDA: todo status tem cor, e toda cor de badge existe no CSS.
 *
 * ─── Os dois defeitos que esta guarda evita, medidos em 02/10/2026 ────
 *
 * 1. `getStatusBadge` cai em `ios-badge-gray` quando o status nao esta em
 *    `STATUS_BADGE_MAP`. O fallback e silencioso: a tela desenha, o build
 *    passa, e a coluna que existe para diferenciar nao diferencia nada.
 *    Contados no banco de producao, QUINZE estados em uso caiam nesse cinza —
 *    os cinco do chamado (ABERTO, ANDAMENTO, AGUARDANDO, RESOLVIDO, FECHADO
 *    identicos entre si), `em_andamento` e `agendada` das ordens, `em_uso` de
 *    528 chips, os tres do lead, `assinado`, `confirmado` e os tres da
 *    notificacao. O dono viu pela tela antes de qualquer teste ver.
 *
 * 2. `enviado_instalacao` apontava para `ios-badge-cyan`, uma classe que o
 *    `cupertino.css` NUNCA definiu. Badge sem classe nao some nem erra: ele
 *    cai na `.ios-badge` crua, sem fundo e sem cor — texto solto onde deveria
 *    haver pilula. Mesmo buraco dos tokens CSS inventados, e pelo mesmo
 *    motivo: CSS ausente nao reclama (ver `conferir-tokens-css.mjs`).
 *
 * ─── A pergunta que a guarda faz ──────────────────────────────────────
 *
 * Os cartoes de filtro do topo de cada listagem (`utils/statusFilters.js`) sao
 * a lista do que um registro PODE ser — eles ja nascem com cor, e e por eles
 * que o usuario filtra. Entao: todo status oferecido num filtro tem cor de
 * badge? E toda classe citada no mapa existe no CSS?
 *
 * Uso: npm run conferir:badges   (roda no CI, junto do build)
 */
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..')
const css = readFileSync(join(raiz, 'src/styles/cupertino.css'), 'utf8')
const mapaFonte = readFileSync(join(raiz, 'src/utils/formatting.js'), 'utf8')
const filtrosFonte = readFileSync(join(raiz, 'src/utils/statusFilters.js'), 'utf8')

/**
 * Presets que NAO sao status, e por isso nao entram na conferencia: filtram o
 * TIPO do modelo e a TECNOLOGIA do rastreador. Exigir cor de badge para `4g`
 * ou `carga` encheria o mapa de chave que nenhum registro tem em `status`.
 */
const NAO_SAO_STATUS = ['STATUS_FILTERS_MODEL_TYPE', 'STATUS_FILTERS_MODEL_TECH']

/** As classes `.ios-badge-x` que o CSS realmente define. */
function classesDefinidas(texto) {
  return new Set([...texto.matchAll(/\.(ios-badge-[a-z0-9-]+)\s*\{/gi)].map((m) => m[1]))
}

/** Os pares `chave: 'ios-badge-x'` de dentro do STATUS_BADGE_MAP. */
function lerMapa(texto) {
  const corpo = texto.split('export const STATUS_BADGE_MAP = {')[1]
  if (!corpo) throw new Error('STATUS_BADGE_MAP nao encontrado em utils/formatting.js')
  const ate = corpo.split('\n}')[0]
  const pares = {}
  for (const m of ate.matchAll(/^\s*([a-z0-9_]+)\s*:\s*'(ios-badge-[a-z0-9-]+)'/gim)) pares[m[1]] = m[2]
  return pares
}

/** As chaves de status oferecidas pelos cartoes de filtro, menos `todos`. */
function lerFiltros(texto) {
  const porPreset = {}
  for (const bloco of texto.split('export const ').slice(1)) {
    const nome = bloco.split(/[\s=]/)[0]
    if (!nome.startsWith('STATUS_FILTERS_') || NAO_SAO_STATUS.includes(nome)) continue
    const chaves = [...bloco.split('\n]')[0].matchAll(/key:\s*'([a-z0-9_]+)'/gi)]
      .map((m) => m[1])
      .filter((k) => k !== 'todos')
    porPreset[nome] = chaves
  }
  return porPreset
}

const definidas = classesDefinidas(css)
const mapa = lerMapa(mapaFonte)
const filtros = lerFiltros(filtrosFonte)

/**
 * AUTO-TESTE (`--autoteste`): a guarda precisa provar que REPROVA.
 *
 * Guarda que so roda no caso bom fica verde justamente quando para de
 * enxergar — ja aconteceu tres vezes neste projeto. Aqui o teste passa pelos
 * PROPRIOS leitores um texto sabidamente errado: um mapa com classe que nao
 * existe no CSS e um filtro com status que o mapa nao tem. Se algum deles
 * passar, o conserto e no leitor.
 */
if (process.argv.includes('--autoteste')) {
  const mapaRuim = lerMapa("export const STATUS_BADGE_MAP = {\n  ativo: 'ios-badge-green',\n  xpto: 'ios-badge-inexistente',\n}\n")
  const filtroRuim = lerFiltros("export const STATUS_FILTERS_FALSO = [\n  { key: 'todos', label: 'T' },\n  { key: 'status_sem_cor', label: 'S' },\n]\n")
  const classesRuins = classesDefinidas('.ios-badge-green { color: red; }')

  const viuClasseOrfa = mapaRuim.xpto === 'ios-badge-inexistente' && !classesRuins.has(mapaRuim.xpto)
  const viuStatusSemCor = filtroRuim.STATUS_FILTERS_FALSO?.length === 1
    && filtroRuim.STATUS_FILTERS_FALSO[0] === 'status_sem_cor'
    && !(filtroRuim.STATUS_FILTERS_FALSO[0] in mapaRuim)
  // O `todos` nao pode ser cobrado: ele e filtro, nao estado de registro.
  const ignorouTodos = !filtroRuim.STATUS_FILTERS_FALSO?.includes('todos')

  const passou = viuClasseOrfa && viuStatusSemCor && ignorouTodos
  console.log(passou
    ? 'auto-teste: ok — a guarda enxerga classe inexistente E status sem cor.'
    : `auto-teste: FALHOU — orfa:${viuClasseOrfa} semCor:${viuStatusSemCor} todos:${ignorouTodos}`)
  if (!passou) process.exit(1)
}

const problemas = []

for (const [status, classe] of Object.entries(mapa)) {
  if (definidas.has(classe)) continue
  problemas.push(`src/utils/formatting.js  ${status} -> .${classe} NAO existe no cupertino.css`)
}

for (const [preset, chaves] of Object.entries(filtros)) {
  for (const chave of chaves) {
    if (chave in mapa) continue
    problemas.push(`src/utils/statusFilters.js  ${preset} oferece "${chave}", que nao tem cor em STATUS_BADGE_MAP`)
  }
}

if (problemas.length === 0) {
  const presets = Object.keys(filtros).length
  console.log(`badges de status: ok — ${Object.keys(mapa).length} status com cor, ${definidas.size} classes definidas, ${presets} filtros conferidos.`)
  process.exit(0)
}

console.error(`\nREPROVADO: ${problemas.length} problema(s) de cor de status.\n`)
console.error('Nenhum deles quebra a tela — e esse e o ponto. Status sem cor sai')
console.error('CINZA junto com todos os outros, e classe sem CSS vira texto solto.\n')
for (const p of problemas) console.error(`  ${p}`)
console.error('')
process.exit(1)
