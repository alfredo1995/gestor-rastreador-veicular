#!/usr/bin/env node
/**
 * O TETO POR FUNCAO — o que a catraca de avisos nao pega.
 *
 * ─── Por que isto existe ─────────────────────────────────────────────
 *
 * `npm run lint` tem um teto de QUANTIDADE (`--max-warnings`): ele impede a
 * divida crescer em numero. So que uma funcao pode ir de complexidade 10 para
 * 49 sem mexer no contador — continua sendo UM aviso. Foi exatamente o que
 * aconteceu: em 18/09/2026 o handler de `POST /integrations/:id/test` estava
 * com complexidade ciclomatica 49 e 105 linhas, contra um teto declarado de
 * 10 e 50, e a suite ficava verde.
 *
 * Este script afirma sobre o PIOR CASO, e nao sobre a soma. Uma funcao nova
 * pode nascer com 12 (vira aviso, cabe na catraca); nenhuma pode passar dos
 * limites abaixo.
 *
 * ─── Os numeros nao sao a meta, sao a foto ───────────────────────────
 *
 * Eles foram medidos em 18/09/2026 e valem "ninguem piora daqui". A meta
 * continua sendo a do `eslint.config.js` (complexidade 10, 50 linhas, 30
 * statements). Ao refatorar e baixar o pior caso, BAIXE o numero aqui junto —
 * senao o teto deixa de apertar e vira enfeite, que e o mesmo defeito que a
 * catraca de avisos ja teve.
 *
 * ─── Provado nos DOIS sentidos (07/10/2026) ─────────────────────────
 *
 * Guarda que nunca fica vermelha nao e guarda. Medido a mao, e desfeito em
 * seguida: um arquivo com uma funcao de complexidade 12 fez o teto de
 * quantidade reprovar com 141/140; silenciar um aviso existente fez a outra
 * ponta reprovar, cobrando que o numero ACOMPANHE a limpeza (139 < 140).
 *
 * ─── Como ler uma falha ──────────────────────────────────────────────
 *
 * A saida diz funcao, arquivo, linha e quanto passou. Duas saidas honestas:
 * quebrar a funcao em partes com nome (foi o que se fez com o `switch` de
 * integracoes: 49 -> 3), ou, quando a complexidade for essencial e nao
 * acidental, justificar com `eslint-disable-next-line` explicando o porque na
 * linha — e ai o pior caso nao muda, porque a regra deixa de reportar.
 */
import { execFileSync } from 'node:child_process'

/** Medido em 07/10/2026 (era 18/09). Baixe junto com cada refatoracao. */
const TETO = {
  // 40 -> 34 em 07/10/2026: `sync.routes > gravarDispositivo` tinha 40 e virou
  // quatro etapas com nome. O pior caso agora e a emissao de NFS-e.
  complexity: 34,             // services/fiscal/nfse-service.ts > emitir
  // 255 -> 228 em 07/10/2026. O numero antigo era o PROPRIO tamanho do
  // `snapshot`: folga zero, e a proxima metrica do painel quebraria o lint sem
  // ninguem ter escrito nada errado. Saiu `faturamentoPorMes`.
  'max-lines-per-function': 228, // dashboard.service.ts > snapshot
  // 81 -> 54 em 07/10/2026. O 81 era de `app.ts > createApp`, que desde entao
  // encolheu; o pior caso hoje e o relatorio. (A nota antiga continua valendo:
  // se `createApp` voltar a ser tripwire a cada modulo novo, a saida e montar
  // os routers por um laco sobre uma lista, e nao subir o teto.)
  'max-statements': 54,       // modules/reports/reports.routes.ts
}

/**
 * O TETO DE QUANTIDADE — a catraca que antes vivia no `--max-warnings` do
 * `npm run lint`.
 *
 * ─── Por que ele mudou de lugar (07/10/2026) ─────────────────────────
 *
 * No `package.json` ele era um numero solto (`--max-warnings=200`) com a
 * divida exatamente em 200: um aviso novo de QUALQUER lugar deixava o lint
 * vermelho, e a mensagem do eslint ("too many warnings (maximum: 200)") nao
 * dizia o que fazer. Foi o que aconteceu ao acrescentar um teste: o 201
 * reprovou um arquivo que nao tinha nada de errado.
 *
 * Aqui ele carrega o motivo e a saida, e sai no mesmo relatorio dos tetos por
 * funcao — um lugar so para olhar.
 *
 * ─── Por que e EXATO, e nao "com folga" ──────────────────────────────
 *
 * Folga e divida autorizada: com 10 de sobra, dez avisos entram sem ninguem
 * decidir nada, e no decimo primeiro o problema volta igual. Exato significa
 * "a divida nao cresce": quem precisa de um aviso novo paga um velho. E a
 * mesma regra dos tetos por funcao logo acima.
 *
 * ─── As tres saidas honestas quando este numero reprovar ─────────────
 *
 *   1. Quebre a funcao em partes com nome — e o caso comum, e foi o que
 *      levou 200 a 140 em 07/10/2026.
 *   2. `eslint-disable-next-line <regra>` com o porque escrito na linha,
 *      quando a complexidade for essencial e nao acidental.
 *   3. Limpe outro aviso no mesmo commit, e deixe o numero como esta.
 *
 * O que NAO vale e subir o numero: subir e so adiar, e foi assim que a divida
 * chegou a 200.
 */
const TETO_DE_AVISOS = 140

/** De que jeito cada regra anuncia o numero na mensagem. */
const EXTRAIR = {
  complexity: /complexity of (\d+)/,
  'max-lines-per-function': /too many lines \((\d+)\)/,
  'max-statements': /too many statements \((\d+)\)/,
}

function rodarEslint() {
  // `--format json` sai por stdout; o eslint sai com codigo != 0 quando ha
  // aviso acima do `--max-warnings`, e aqui isso nao interessa — queremos o
  // relatorio, nao o veredito dele.
  try {
    return execFileSync('npx', ['eslint', 'src', '--format', 'json'], {
      encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, shell: process.platform === 'win32',
    })
  } catch (err) {
    if (err.stdout) return err.stdout
    throw err
  }
}

const relatorio = JSON.parse(rodarEslint())

const estouros = []
const piores = {}

for (const arquivo of relatorio) {
  const caminho = arquivo.filePath.split(/[\\/]backend-node[\\/]/).pop() ?? arquivo.filePath
  for (const aviso of arquivo.messages) {
    const regra = aviso.ruleId
    const padrao = EXTRAIR[regra]
    if (!padrao) continue

    const achado = padrao.exec(aviso.message ?? '')
    if (!achado) continue

    const valor = Number(achado[1])
    const ondeMaximo = piores[regra]
    if (!ondeMaximo || valor > ondeMaximo.valor) {
      piores[regra] = { valor, caminho, linha: aviso.line }
    }
    if (valor > TETO[regra]) {
      estouros.push({ regra, valor, teto: TETO[regra], caminho, linha: aviso.line, msg: aviso.message })
    }
  }
}

const totalDeAvisos = relatorio.reduce((n, a) => n + a.warningCount, 0)

console.log(`avisos no total: ${totalDeAvisos} / ${TETO_DE_AVISOS}`)
console.log('teto por funcao — pior caso de cada regra:')
for (const [regra, teto] of Object.entries(TETO)) {
  const p = piores[regra]
  const onde = p ? `${p.caminho}:${p.linha}` : '(nenhuma ocorrencia)'
  const folga = p ? teto - p.valor : teto
  console.log(`  ${regra.padEnd(24)} ${String(p?.valor ?? 0).padStart(4)} / ${teto}   folga ${folga}   ${onde}`)
}

if (totalDeAvisos > TETO_DE_AVISOS) {
  console.error(
    `\nAVISOS DEMAIS: ${totalDeAvisos}, e o teto e ${TETO_DE_AVISOS}.\n\n` +
    'A divida de lint nao pode crescer. Tres saidas, nesta ordem:\n' +
    '  1. quebre a funcao em partes com nome;\n' +
    '  2. `eslint-disable-next-line <regra>` com o porque escrito na linha,\n' +
    '     quando a complexidade for essencial;\n' +
    '  3. limpe outro aviso no mesmo commit.\n\n' +
    'Subir o TETO_DE_AVISOS deste script e so adiar — veja a nota la em cima.'
  )
  process.exit(1)
}

// O teto baixa SOZINHO quando alguem limpa: sem isto, a folga ganha numa
// faxina vira espaco para a divida voltar na semana seguinte.
if (totalDeAvisos < TETO_DE_AVISOS) {
  console.error(
    `\nBAIXE O TETO: ha ${totalDeAvisos} avisos e o teto diz ${TETO_DE_AVISOS}.\n` +
    `Troque TETO_DE_AVISOS por ${totalDeAvisos} em scripts/teto-de-complexidade.mjs.\n` +
    'A catraca so aperta se o numero acompanhar a limpeza.'
  )
  process.exit(1)
}

if (estouros.length === 0) {
  console.log('\nok: ninguem passou do teto.')
  process.exit(0)
}

console.error(`\n${estouros.length} funcao(oes) acima do teto:\n`)
for (const e of estouros) {
  console.error(`  ${e.caminho}:${e.linha}`)
  console.error(`    ${e.regra}: ${e.valor} (teto ${e.teto}) — ${e.msg}`)
}
console.error(
  '\nQuebre a funcao em partes com nome, ou justifique com eslint-disable\n' +
  'explicando o porque na linha. Subir o numero em TETO so vale quando a\n' +
  'complexidade for essencial, e com o motivo escrito aqui.'
)
process.exit(1)
