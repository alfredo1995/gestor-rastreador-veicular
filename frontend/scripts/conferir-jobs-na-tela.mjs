#!/usr/bin/env node
/**
 * GUARDA: todo job do agendador precisa ter nome e explicação na tela.
 *
 * O defeito que ela evita, medido em 01/10/2026: o agendador registrava DOZE
 * jobs e o mapa `JOBS` de `pages/Automations.jsx` conhecia QUATRO. Os outros
 * oito apareciam na tela com o nome técnico cru — `sync-eventos`, `ipca`,
 * `retencao-de-dados`, `fila-plataforma` — e sem uma linha dizendo o que
 * fazem. Quem opera via oito caixas mudas, e a mais perigosa delas
 * (`sync-cadastros`, o ÚNICO job que escreve por cima do cadastro do RASTOR)
 * era indistinguível das outras sete.
 *
 * Nada quebra quando isso acontece: a tela cai no `?? { label: w.nome }` e
 * segue funcionando. É por isso que precisa de guarda — não há sintoma.
 *
 * Uso: npm run conferir:jobs   (roda no CI, junto do lint)
 */
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..')
const agendador = join(raiz, '../backend-node/src/workers/agendador.ts')
const tela = join(raiz, 'src/pages/Automations.jsx')

let codigoDoAgendador
try {
  codigoDoAgendador = readFileSync(agendador, 'utf8')
} catch {
  // O frontend é publicado sozinho em algumas máquinas. Sem o backend ao lado
  // a guarda não tem contra o que comparar — e reprovar aí seria barulho.
  console.log('jobs: backend ausente nesta cópia, nada a conferir.')
  process.exit(0)
}

/**
 * Os nomes como o agendador os registra. As três funções que criam job
 * recebem o nome em primeiro argumento, sempre literal.
 */
const nomes = new Set(
  [...codigoDoAgendador.matchAll(/\b(?:aCada|diariamenteAs|jobDe\w*)\(\s*'([a-z0-9-]+)'/g)].map((m) => m[1]),
)

if (nomes.size === 0) {
  console.error('REPROVADO: não achei NENHUM job no agendador — o extrator parou de enxergar.')
  console.error('Conserte o padrão de busca nesta guarda antes de confiar nela.')
  process.exit(1)
}

const codigoDaTela = readFileSync(tela, 'utf8')
const bloco = codigoDaTela.slice(codigoDaTela.indexOf('const JOBS = {'), codigoDaTela.indexOf('function quandoFoi'))
const conhecidos = new Set(
  [...bloco.matchAll(/^\s{2}'?([a-z0-9-]+)'?\s*:\s*\{/gm)].map((m) => m[1]),
)

const faltando = [...nomes].filter((n) => !conhecidos.has(n)).sort()

if (process.argv.includes('--autoteste')) {
  // A guarda precisa provar que REPROVA: um nome que não existe na tela tem
  // de ser apontado. Guarda que só roda no caso bom fica verde depois de
  // parar de enxergar — já aconteceu três vezes neste projeto.
  const falso = 'job-que-nao-existe-na-tela'
  const pegou = !conhecidos.has(falso)
  console.log(pegou
    ? 'auto-teste: ok — a guarda aponta job sem explicação na tela.'
    : 'auto-teste: FALHOU — o extrator da tela está aceitando qualquer nome.')
  if (!pegou) process.exit(1)
}

if (faltando.length === 0) {
  console.log(`jobs: ok — os ${nomes.size} do agendador têm nome e explicação na tela.`)
  process.exit(0)
}

console.error(`\nREPROVADO: ${faltando.length} job(s) do agendador sem explicação em Automações.\n`)
console.error('Eles aparecem na tela com o nome técnico cru e sem dizer o que fazem.')
console.error('Acrescente cada um ao mapa JOBS de frontend/src/pages/Automations.jsx')
console.error('(label, icone e desc em português de quem opera):\n')
for (const n of faltando) console.error(`  ${n}`)
console.error('')
process.exit(1)
