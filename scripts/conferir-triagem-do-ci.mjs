/**
 * A triagem do CI decide se as OUTRAS guardas rodam. Esta confere a triagem.
 *
 * Por que existe: em 05/10/2026 os 2.000 minutos/mes de Actions acabaram no
 * quinto dia, o GitHub passou a recusar os jobs antes de comecarem, e 153
 * commits entraram sem nenhuma verificacao. A saida foi filtrar — cada raia so
 * roda quando a pasta dela muda — e isso criou um risco novo, pior que o
 * gasto: um filtro errado nao fica vermelho, fica VERDE sem ter olhado nada.
 *
 * E o mesmo formato de "regra larga desarma a propria guarda": a linha existe,
 * ninguem ve erro, e a protecao parou de proteger. Duas armadilhas concretas
 * que esta guarda tranca:
 *
 *  1. `.github/workflows/ci.yml` TEM de ligar todas as raias. Sem isso, mexer
 *     no proprio CI nunca seria verificado por ele.
 *  2. `backend-node/src/workers/agendador.ts` TEM de ligar a raia do FRONTEND,
 *     porque `frontend/scripts/conferir-jobs-na-tela.mjs` le esse arquivo para
 *     cobrar que todo job do agendador tenha explicacao na tela de Automacoes.
 *     Filtrar por pasta sem olhar o que a guarda LE desarmaria justamente a
 *     guarda que existe para job novo.
 *
 * Nao reescreve a logica: EXTRAI o bloco `run:` do passo `filtro` e executa o
 * mesmo texto que roda no GitHub. Comparar uma copia com outra concorda
 * quando as duas esquecem a mesma coisa.
 *
 * Uso:
 *   node scripts/conferir-triagem-do-ci.mjs              # confere
 *   node scripts/conferir-triagem-do-ci.mjs --autoteste  # prova que reprova
 */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const CI = join(RAIZ, '.github/workflows/ci.yml')

/**
 * O bloco `run:` do passo `id: filtro`, sem biblioteca de YAML.
 *
 * `js-yaml` existe em `node_modules` so por tabela — vem de dentro do eslint,
 * e nao e dependencia declarada de ninguem. Guarda que depende de pacote
 * transitivo quebra no dia em que o eslint trocar de parser, e quebra com cara
 * de problema de ambiente. Entao: recorte por indentacao, e erro ALTO se a
 * ancora sumir — guarda que nao acha o que medir nao pode passar calada.
 */
function blocoDaTriagem() {
  const linhas = readFileSync(CI, 'utf8').split('\n')
  const iPasso = linhas.findIndex((l) => /^\s*-\s+id:\s*filtro\s*$/.test(l))
  if (iPasso < 0) {
    throw new Error(
      'nao achei o passo `- id: filtro` em .github/workflows/ci.yml. ' +
      'Se a triagem mudou de nome, ajuste esta guarda — nao a apague.'
    )
  }
  const iRun = linhas.findIndex((l, i) => i > iPasso && /^\s*run:\s*\|\s*$/.test(l))
  if (iRun < 0 || iRun - iPasso > 20) {
    throw new Error('achei `- id: filtro` mas nao o `run: |` dele em ate 20 linhas.')
  }

  const corpo = []
  const recuo = linhas[iRun].match(/^\s*/)[0].length + 2
  for (let i = iRun + 1; i < linhas.length; i++) {
    const l = linhas[i]
    if (l.trim() === '') { corpo.push(''); continue }
    if (l.match(/^\s*/)[0].length < recuo) break
    corpo.push(l.slice(recuo))
  }
  if (corpo.length < 20) throw new Error(`o bloco da triagem veio com ${corpo.length} linhas — curto demais.`)
  return corpo.join('\n')
}

const TMP = mkdtempSync(join(tmpdir(), 'triagem-ci-'))

/**
 * Roda o bloco com um `gh` de mentira e devolve as raias ligadas.
 *
 * O `gh` entra como FUNCAO de shell, nao como arquivo no PATH: funcao vence o
 * PATH em qualquer sistema, e o PATH do Git Bash no Windows nao aceita
 * `C:/...` (o dois-pontos e o separador). A guarda tem de rodar na maquina de
 * quem desenvolve E no runner, senao vira guarda que so o CI le.
 */
function decidir(bloco, { arquivos = [], antes = 'aaa', pr = '', ghFalha = false } = {}) {
  const arqBloco = join(TMP, 'bloco.sh')
  const saida = join(TMP, 'saida.txt')
  writeFileSync(arqBloco, bloco)
  writeFileSync(saida, '')

  const gh = ghFalha
    ? 'gh() { return 1; }'
    : `gh() { printf '%s\\n' ${arquivos.map((a) => `'${a}'`).join(' ')}; }`

  const r = spawnSync('bash', ['-c', `${gh}\n. "$1"`, '_', arqBloco], {
    env: {
      ...process.env,
      GITHUB_OUTPUT: saida,
      REPO: 'x/y', ANTES: antes, DEPOIS: 'bbb', PR: pr, GH_TOKEN: 'x',
    },
    encoding: 'utf8',
  })
  if (r.error) throw new Error(`nao consegui rodar o bash: ${r.error.message}`)

  const ligadas = {}
  for (const l of readFileSync(saida, 'utf8').split('\n')) {
    const m = l.trim().match(/^(\w+)=(true|false)$/)
    if (m) ligadas[m[1]] = m[2] === 'true'
  }
  return ligadas
}

const TUDO = { backend: true, frontend: true, mobile: true, deps: true }

/**
 * Cada caso carrega o motivo de existir. Os que dizem "liga tudo" sao os que
 * impedem a economia de virar ponto cego; os que dizem "nao liga" sao os que
 * provam que a economia acontece de verdade.
 */
const CASOS = [
  { nome: 'so o frontend mudou', arquivos: ['frontend/src/App.jsx'],
    espera: { backend: false, frontend: true, mobile: false, deps: false } },
  { nome: 'so o backend mudou', arquivos: ['backend-node/src/app.ts'],
    espera: { backend: true, frontend: false, mobile: false, deps: false } },
  { nome: 'so o app mudou', arquivos: ['mobile/src/telas.ts'],
    espera: { backend: false, frontend: false, mobile: true, deps: false } },
  { nome: 'so documentacao: nao gasta raia nenhuma', arquivos: ['docs/a.md', 'memory/b.md'],
    espera: { backend: false, frontend: false, mobile: false, deps: false } },
  { nome: 'o agendador liga TAMBEM o frontend (conferir:jobs o le)',
    arquivos: ['backend-node/src/workers/agendador.ts'],
    espera: { backend: true, frontend: true, mobile: false, deps: false } },
  { nome: 'package-lock liga a varredura de dependencia',
    arquivos: ['backend-node/package-lock.json'],
    espera: { backend: true, frontend: false, mobile: false, deps: true } },
  { nome: 'o proprio ci.yml liga TUDO', arquivos: ['.github/workflows/ci.yml'], espera: TUDO },
  // Sem este caso, enfraquecer a triagem editando SO esta guarda nao acionaria
  // raia nenhuma — e a mudanca passaria sem ninguem conferir.
  { nome: 'a guarda da triagem liga TUDO', arquivos: ['scripts/conferir-triagem-do-ci.mjs'], espera: TUDO },
  { nome: 'branch nova liga TUDO', arquivos: ['docs/a.md'], antes: '0'.repeat(40), espera: TUDO },
  { nome: 'a API fora do ar liga TUDO', arquivos: ['docs/a.md'], ghFalha: true, espera: TUDO },
  { nome: 'lista vazia liga TUDO', arquivos: [], espera: TUDO },
  { nome: 'num PR, le os arquivos do PR', arquivos: ['frontend/src/App.jsx'], pr: '7',
    espera: { backend: false, frontend: true, mobile: false, deps: false } },
]

function conferir(bloco) {
  const falhas = []
  for (const c of CASOS) {
    const deu = decidir(bloco, c)
    const erradas = Object.entries(c.espera).filter(([k, v]) => deu[k] !== v)
    if (erradas.length) {
      falhas.push(`${c.nome}\n    esperado ${JSON.stringify(c.espera)}\n    veio     ${JSON.stringify(deu)}`)
    }
  }
  return falhas
}

// ─── AUTO-TESTE: a guarda consegue ficar VERMELHA? ─────────────────────
//
// Sem isto ela e so uma lista de `ok` que nunca reprovou nada. Quebra a regra
// que manda o `ci.yml` ligar tudo e exige que a guarda ACUSE — se passar com o
// bloco estragado, ela nao esta medindo o que diz medir.
if (process.argv.includes('--autoteste')) {
  const bom = blocoDaTriagem()
  // Ancora pelo FORMATO (um `if` sobre `$mudou` que chama `tudo`), e nao pela
  // letra do padrao: a letra ja mudou uma vez, e um auto-teste que deixa de
  // encaixar some em silencio levando junto a unica prova de que a guarda
  // reprova. Encaixe quebrado e erro ALTO, nunca um "ok".
  const estragado = bom.replace(/if echo "\$mudou" \| grep -qE? '[^\n]*\n\s*tudo "[^\n]*\n\s*fi\n/, '')
  if (estragado === bom) {
    console.error('auto-teste INVALIDO: nao achei a regra do ci.yml para estragar — o texto mudou.')
    process.exit(1)
  }
  if (!conferir(estragado).length) {
    console.error('auto-teste FALHOU: tirei a regra do ci.yml e a guarda ficou verde.')
    process.exit(1)
  }
  console.log('auto-teste: ok — sem a regra do ci.yml a guarda reprova.')
}

const falhas = conferir(blocoDaTriagem())
if (falhas.length) {
  console.error(`\ntriagem do CI: ${falhas.length} caso(s) decidindo errado.\n`)
  for (const f of falhas) console.error('  - ' + f + '\n')
  console.error('Raia que deixa de rodar sem precisar nao custa nada; raia que deixa de')
  console.error('rodar PRECISANDO fica verde sem ter olhado o codigo. Conserte o filtro.')
  process.exit(1)
}
console.log(`triagem do CI: ok — ${CASOS.length} casos, inclusive os quatro que ligam tudo por duvida.`)
