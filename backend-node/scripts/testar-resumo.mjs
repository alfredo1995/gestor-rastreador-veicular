#!/usr/bin/env node
/* global process, console */
/**
 * Roda o Vitest e devolve SO o resumo — para rodar teste de dentro do Claude
 * Code sem despejar a saida inteira no contexto.
 *
 *   npm run test:resumo                          # suite completa
 *   npm run test:resumo -- src/modules/clients   # so os caminhos pedidos
 *
 * ─── O defeito que isto evita (16/09/2026) ────────────────────────────
 *
 * Cada requisicao feita por um teste gera uma linha de log JSON (pino-http em
 * `LOG_LEVEL=info`), e o reporter padrao ainda lista teste por teste. Rodado
 * de dentro do Claude Code, TUDO isso volta como resultado da ferramenta e e
 * lido pelo modelo — a suite completa sao ~2.200 testes. Somado ao ritual de
 * rodar a suite antes do commit e de novo com o "defeito replantado", era o
 * que consumia os tokens da conta.
 *
 * O que este script faz:
 *   - `LOG_LEVEL=fatal` (e NAO `silent`: `config/env.ts` so aceita
 *     fatal|error|warn|info|debug|trace, e `silent` derruba o processo no
 *     import — 138 arquivos "falhando" sem nenhum defeito);
 *   - grava a saida INTEIRA em `backend-node/.teste.log`, para quando for
 *     preciso ler o detalhe de uma falha;
 *   - imprime so: arquivos/testes que falharam, a primeira linha de cada erro
 *     e as linhas `Test Files` / `Tests` / `Duration`.
 *
 * E trata o FALSO VERDE: se a saida nao tiver a linha `Tests`, a suite nao
 * rodou (ja aconteceu com `--reporter=basic`, que nao existe no vitest 4 e sai
 * com codigo 0). Nesse caso o script sai com erro, mesmo que o vitest nao.
 */
import { spawn } from 'node:child_process'
import { createWriteStream } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const LOG = path.join(RAIZ, '.teste.log')
const MAX_ERROS = 30

// eslint-disable-next-line no-control-regex
const semCor = (s) => s.replace(/\x1b\[[0-9;]*m/g, '')

// O binario do vitest chamado pelo proprio node, e nao `npx`: no Windows o
// `npx` so roda com `shell: true`, que concatena os argumentos sem escapar
// (aviso DEP0190 do Node) — um caminho com espaco quebraria a chamada.
const VITEST = path.join(RAIZ, 'node_modules', 'vitest', 'vitest.mjs')
const args = [VITEST, 'run', ...process.argv.slice(2)]
const log = createWriteStream(LOG)
const filho = spawn(process.execPath, args, {
  cwd: RAIZ,
  env: { ...process.env, LOG_LEVEL: 'fatal', FORCE_COLOR: '0' },
})

let resto = ''
const linhas = []
function colher(chunk) {
  log.write(chunk)
  const partes = (resto + chunk.toString()).split(/\r?\n/)
  resto = partes.pop() ?? ''
  for (const p of partes) linhas.push(semCor(p))
}
filho.stdout.on('data', colher)
filho.stderr.on('data', colher)

filho.on('close', (codigo) => {
  if (resto) linhas.push(semCor(resto))
  log.end()

  const falhas = [...new Set(linhas.filter((l) => /^\s*FAIL\s/.test(l)).map((l) => l.trim()))]
  const erros = linhas
    .filter((l) => /^\s*(AssertionError|Error|TypeError|ReferenceError|SyntaxError)\b/.test(l))
    .map((l) => l.trim().slice(0, 200))
  const resumo = linhas.filter((l) => /^\s*(Test Files|Tests|Duration)\s/.test(l)).map((l) => l.trim())

  if (falhas.length) {
    console.log(`FALHAS (${falhas.length}):`)
    for (const f of falhas) console.log(`  ${f}`)
  }
  if (erros.length) {
    console.log(`ERROS (primeiros ${Math.min(erros.length, MAX_ERROS)} de ${erros.length}):`)
    for (const e of erros.slice(0, MAX_ERROS)) console.log(`  ${e}`)
  }
  for (const r of resumo) console.log(r)
  console.log(`saida completa: ${path.relative(process.cwd(), LOG) || LOG}`)

  if (!resumo.some((r) => r.startsWith('Tests'))) {
    console.log('ATENCAO: a saida nao tem a linha "Tests" — a suite NAO rodou. Veja o log.')
    process.exit(codigo || 1)
  }
  process.exit(codigo ?? 1)
})
