#!/usr/bin/env node
/**
 * GUARDA: nenhuma tela pode usar variavel CSS que o cupertino.css nao define.
 *
 * O defeito que esta guarda evita, medido em 01/10/2026: QUATORZE variaveis
 * eram escritas como `var(--color-bg-elevated, #fff)` em trinta arquivos e
 * nenhuma delas existia. Isso nao quebra nada, nao avisa nada e nao aparece no
 * build — o navegador simplesmente pinta o fallback, que e sempre a cor do
 * tema CLARO. No tema escuro os seis indicadores de Fechamento de Vendedores
 * saiam como caixas BRANCAS sobre fundo preto, e o mesmo acontecia em
 * Dashboard, Contratos, Regua de Cobranca, Agenda, Funil, NPS, SMS, Indicacoes
 * e no proprio CrudPage, que governa 21 telas.
 *
 * Fallback de `var()` e rede de seguranca para navegador antigo, nao licenca
 * para inventar nome de token: se o nome esta errado, ele vale SEMPRE, e o
 * tema escuro nunca chega. Por isso a guarda reprova mesmo quando ha fallback.
 *
 * Uso: npm run conferir:tokens   (roda no CI, junto do build)
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, dirname, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..')
const cssPath = join(raiz, 'src/styles/cupertino.css')

const css = readFileSync(cssPath, 'utf8')
const definidas = new Set([...css.matchAll(/(--[a-z0-9-]+)\s*:/gi)].map((m) => m[1]))

/**
 * Nem todo token nasce no CSS: a cor de cada secao do menu e a do cartao de
 * filtro chegam do React, por `style={{ '--secao-cor': ... }}`. Esses sao
 * definidos POR ELEMENTO de proposito (um valor diferente por item), entao
 * contam como definidos — o que a guarda procura e nome que ninguem escreve
 * em lugar nenhum.
 */
function adicionarDefinidasNoJsx(dir) {
  for (const nome of readdirSync(dir)) {
    const caminho = join(dir, nome)
    if (statSync(caminho).isDirectory()) { adicionarDefinidasNoJsx(caminho); continue }
    if (!nome.endsWith('.jsx') && !nome.endsWith('.js')) continue
    const txt = readFileSync(caminho, 'utf8')
    for (const m of txt.matchAll(/['"](--[a-z0-9-]+)['"]\s*:/gi)) definidas.add(m[1])
  }
}

/** Todo .jsx/.js de src, menos o proprio CSS. */
function varrer(dir, achados = []) {
  for (const nome of readdirSync(dir)) {
    const caminho = join(dir, nome)
    if (statSync(caminho).isDirectory()) { varrer(caminho, achados); continue }
    if (nome.endsWith('.jsx') || nome.endsWith('.js')) achados.push(caminho)
  }
  return achados
}

adicionarDefinidasNoJsx(join(raiz, 'src'))

/**
 * AUTO-TESTE (`--autoteste`): a guarda precisa provar que REPROVA.
 *
 * Guarda que so roda no caso bom passa a vida verde mesmo depois de parar de
 * enxergar — ja aconteceu neste projeto tres vezes com a guarda de texto. Aqui
 * o teste pega a resposta do PROPRIO extrator contra um trecho sabidamente
 * errado: se ele deixar passar, o conserto e no extrator, nao no CSS.
 */
if (process.argv.includes('--autoteste')) {
  const trecho = "  const caixa = { background: 'var(--nao-existe-de-jeito-nenhum, #fff)' }"
  const achou = [...trecho.matchAll(/var\(\s*(--[a-z0-9-]+)/gi)].map((m) => m[1])
  const passou = achou.length === 1 && achou[0] === '--nao-existe-de-jeito-nenhum' && !definidas.has(achou[0])
  console.log(passou
    ? 'auto-teste: ok — a guarda enxerga token inexistente mesmo com fallback.'
    : `auto-teste: FALHOU — extraiu ${JSON.stringify(achou)}`)
  if (!passou) process.exit(1)
}

const problemas = []
for (const arquivo of varrer(join(raiz, 'src'))) {
  const linhas = readFileSync(arquivo, 'utf8').split('\n')
  linhas.forEach((linha, i) => {
    for (const m of linha.matchAll(/var\(\s*(--[a-z0-9-]+)/gi)) {
      if (definidas.has(m[1])) continue
      problemas.push({ arquivo: relative(raiz, arquivo), linha: i + 1, token: m[1] })
    }
  })
}

// O CSS tambem se referencia: um token que o proprio cupertino.css usa e nao
// define cai no mesmo buraco, e ai some de uma vez em TODAS as telas.
css.split('\n').forEach((linha, i) => {
  for (const m of linha.matchAll(/var\(\s*(--[a-z0-9-]+)/gi)) {
    if (definidas.has(m[1])) continue
    problemas.push({ arquivo: 'src/styles/cupertino.css', linha: i + 1, token: m[1] })
  }
})

if (problemas.length === 0) {
  console.log(`tokens CSS: ok — ${definidas.size} variaveis definidas, nenhuma referencia orfa.`)
  process.exit(0)
}

console.error(`\nREPROVADO: ${problemas.length} referencia(s) a variavel CSS inexistente.\n`)
console.error('Elas nao dao erro: pintam o fallback claro tambem no tema escuro.')
console.error('Defina o token em src/styles/cupertino.css (ha um bloco de APELIDOS)')
console.error('ou troque pelo nome que existe.\n')
for (const p of problemas) {
  console.error(`  ${p.arquivo}:${p.linha}  ${p.token}`)
}
console.error('')
process.exit(1)
