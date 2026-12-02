#!/usr/bin/env node
/**
 * A TELA DE PLANOS, CONFERIDA NA TELA.
 *
 * Pedido do dono em 09/10/2026: "melhora a ui/ux da tela de planos, deixar
 * mais bonita e principalmente mais intuitiva".
 *
 * Varredura de codigo nao ve a tela ([[varredura-de-codigo-nao-ve-a-tela]]):
 * quatro vezes em quatro dias a guarda deu "pronto" e a pagina aberta
 * desmentiu. Entao este roteiro ABRE o painel e MEDE, uma pergunta por vez:
 *
 *   1. o PRECO e o maior texto do cartao — e nao mais uma pilula de 12px
 *      igual a "mensal". A medida e `getComputedStyle().fontSize`, comparada
 *      com a do nome do plano: desenho que "parece maior" nao conta.
 *   2. a lista nasce do MAIS BARATO para o mais caro, e nao em ordem
 *      alfabetica. Mede os precos na ordem em que estao na tela.
 *   3. cada cartao diz quantas PLACAS usam o plano — a informacao que decide
 *      se da para mexer no preco, e que a tela nunca teve.
 *   4. o botao azul abre a FICHA daquele plano, com a lista de placas.
 *   5. o cabecalho nao tem mais a sigla "PL".
 *   6. o VENDEDOR ve a mesma tela, sem "Novo" nem lapis, e COM o botao de
 *      copiar proposta — ele le esta tela para vender.
 *
 * Clique de MOUSE, nunca `.click()` ([[clique-sintetico-nao-abre-o-cartao]]).
 * Porta de CDP propria ([[porta-de-cdp-repetida-fotografa-outra-sessao]]).
 *
 *   SENHA=... node scripts/roteiros/conferir-tela-de-planos.mjs
 *
 * Prints em `Downloads/planos-*.png`.
 */
import { spawn } from 'node:child_process'
import { writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const BASE = process.env.BASE || 'https://painel.rastor.com.br'
const ADMIN = process.env.EMAIL || 'admin.geral@rastor.com.br'
const VENDEDOR = process.env.EMAIL_VENDEDOR || 'vendedor.geral@rastor.com.br'
const SENHA = process.env.SENHA
if (!SENHA) { console.error('falta SENHA'); process.exit(1) }

const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORTA = Number(process.env.PORTA || 9397)
const AQUI = import.meta.dirname
const PERFIL = join(AQUI, 'perfil-planos')
const SAIDA = process.env.SAIDA || join(homedir(), 'Downloads')
const LARGURA = 1440
const ALTURA = 940

let ws, proxId = 1
const pendentes = new Map()
const falhas = []

function cdp(method, params = {}) {
  const id = proxId++
  ws.send(JSON.stringify({ id, method, params }))
  return new Promise((ok, erro) => {
    pendentes.set(id, { ok, erro })
    setTimeout(() => {
      if (pendentes.has(id)) { pendentes.delete(id); erro(new Error(`timeout em ${method}`)) }
    }, 60000)
  })
}

async function js(expression, awaitPromise = false) {
  const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise })
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text)
  return r.result?.value
}

const espera = (ms) => new Promise((r) => setTimeout(r, ms))

/** Mede e ACUSA. Passo que falha calado e passo que nao existe. */
function conferir(pergunta, condicao, visto) {
  const sinal = condicao ? 'ok  ' : 'NAO '
  console.log(`  ${sinal} ${pergunta}${visto === undefined ? '' : `  [${visto}]`}`)
  if (!condicao) falhas.push(pergunta)
}

async function abrirChrome() {
  if (existsSync(PERFIL)) rmSync(PERFIL, { recursive: true, force: true })
  const proc = spawn(CHROME, [
    '--headless=new', `--remote-debugging-port=${PORTA}`, `--user-data-dir=${PERFIL}`,
    `--window-size=${LARGURA},${ALTURA}`, '--hide-scrollbars', '--force-device-scale-factor=1',
    '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--force-color-profile=srgb', 'about:blank',
  ], { stdio: 'ignore', detached: false })
  for (let i = 0; i < 60; i++) {
    await espera(500)
    try {
      const alvos = await (await fetch(`http://127.0.0.1:${PORTA}/json`)).json()
      const pagina = alvos.find((a) => a.type === 'page')
      if (pagina?.webSocketDebuggerUrl) {
        ws = new WebSocket(pagina.webSocketDebuggerUrl)
        await new Promise((ok, erro) => { ws.onopen = ok; ws.onerror = erro })
        ws.onmessage = (ev) => {
          const m = JSON.parse(ev.data)
          if (m.id && pendentes.has(m.id)) {
            const { ok, erro } = pendentes.get(m.id)
            pendentes.delete(m.id)
            m.error ? erro(new Error(m.error.message)) : ok(m.result)
          }
        }
        return proc
      }
    } catch { /* subindo */ }
  }
  throw new Error('Chrome nao abriu a porta de depuracao')
}

async function ir(url) {
  await cdp('Page.navigate', { url })
  for (let i = 0; i < 60; i++) {
    await espera(300)
    if (await js('document.readyState === "complete"').catch(() => false)) break
  }
  await espera(2600)
}

async function entrar(email) {
  const resp = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, senha: SENHA }),
  })
  const login = await resp.json()
  if (!login?.data?.access_token) throw new Error(`login de ${email} falhou: ${JSON.stringify(login).slice(0, 200)}`)
  await ir(`${BASE}/login`)
  await js(`(() => {
    localStorage.setItem('rastor_token', ${JSON.stringify(login.data.access_token)})
    localStorage.setItem('rastor_user', ${JSON.stringify(JSON.stringify(login.data.user))})
    localStorage.setItem('rastor_instalar_dispensado_em', String(Date.now()))
    return true
  })()`)
}

async function clicarNoElemento(expressao) {
  const alvo = await js(`(() => {
    const el = ${expressao}
    if (!el) return null
    el.scrollIntoView({ block: 'center' })
    const r = el.getBoundingClientRect()
    if (!r.width || !r.height) return null
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
  })()`)
  if (!alvo) return false
  for (const type of ['mousePressed', 'mouseReleased']) {
    await cdp('Input.dispatchMouseEvent', { type, x: alvo.x, y: alvo.y, button: 'left', clickCount: 1 })
  }
  await espera(1200)
  return true
}

async function print(arquivo, nota) {
  await js(`(() => {
    document.getElementById('faixa-print')?.remove()
    const d = document.createElement('div')
    d.id = 'faixa-print'
    d.style.cssText = 'position:fixed;z-index:2147483647;left:0;right:0;bottom:0;background:#0b0b0f;color:#fff;font:600 12px/1.4 "Segoe UI",system-ui,sans-serif;padding:6px 12px;display:flex;justify-content:space-between;gap:10px'
    d.innerHTML = ${JSON.stringify(`<span>painel.rastor.com.br/plans · empresa 66 (TESTE GERAL)</span><span style="color:#8e8e93">${''}</span>`)}
      .replace('</span><span style="color:#8e8e93"></span>', '</span><span style="color:#8e8e93">' + ${JSON.stringify(nota)} + '</span>')
    document.body.appendChild(d)
    return true
  })()`)
  await espera(300)
  const r = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  writeFileSync(join(SAIDA, arquivo), Buffer.from(r.data, 'base64'))
  await js(`document.getElementById('faixa-print')?.remove()`)
  console.log(`  print ${arquivo}`)
}

/* O cartao do plano: o unico `.ios-card` que carrega o preco em corpo grande.
   Ancorar na CLASSE do cartao e no texto "R$" acha os mesmos cartoes sem
   depender da ordem dos filhos. */
const CARTOES = `([...document.querySelectorAll('.ios-card')]
  .filter((c) => /R\\$/.test(c.textContent) && c.querySelector('button')))`

async function main() {
  mkdirSync(SAIDA, { recursive: true })
  const proc = await abrirChrome()
  try {
    await cdp('Page.enable'); await cdp('Runtime.enable')

    /* ─────────────────────────── ADMIN ─────────────────────────── */
    console.log('\nADMIN — a tabela de precos de quem define o preco')
    await entrar(ADMIN)
    await ir(`${BASE}/plans`)

    const medida = await js(`(() => {
      const cs = ${CARTOES}
      const corpo = (el) => el ? Math.round(parseFloat(getComputedStyle(el).fontSize)) : 0
      const doPrimeiro = cs[0]
      // O preco e o maior numero do cartao; o nome e o primeiro texto em
      // negrito. Procura os DOIS pelo tamanho computado, nao por posicao.
      const spans = doPrimeiro ? [...doPrimeiro.querySelectorAll('span,div')] : []
      const maior = spans.reduce((a, b) => corpo(b) > corpo(a) ? b : a, spans[0])
      return {
        cartoes: cs.length,
        maiorCorpo: corpo(maior),
        maiorTexto: (maior?.textContent || '').trim().slice(0, 12),
        // Os precos NA ORDEM da tela.
        precos: cs.map((c) => {
          const m = c.textContent.match(/R\\$\\s*([\\d.]+),(\\d{2})/)
          return m ? Number(m[1].replace(/\\./g, '')) + Number(m[2]) / 100 : null
        }),
        comPlacas: cs.filter((c) => /placa|nenhuma placa/i.test(c.textContent)).length,
        cabecalho: (document.querySelector('.app-page-header-icon-letter')?.textContent || '').trim(),
        temOrdenar: [...document.querySelectorAll('.ios-facet-filter span')].some((s) => /Ordenar por/i.test(s.textContent)),
      }
    })()`)

    conferir('ha cartao de plano na tela', medida.cartoes > 0, `${medida.cartoes} cartoes`)
    // 28px e o piso: o corpo antigo do preco era 12px, igual ao de "mensal".
    conferir('o PRECO e o maior texto do cartao', medida.maiorCorpo >= 28 && /^\d/.test(medida.maiorTexto),
      `${medida.maiorCorpo}px "${medida.maiorTexto}"`)
    const ordenados = medida.precos.every((v, i, a) => i === 0 || a[i - 1] == null || v == null || a[i - 1] <= v)
    conferir('a lista nasce do mais barato para o mais caro', ordenados, medida.precos.join(' · '))
    conferir('todo cartao diz quantas placas usam o plano', medida.comPlacas === medida.cartoes,
      `${medida.comPlacas}/${medida.cartoes}`)
    conferir('o cabecalho nao tem mais a sigla "PL"', medida.cabecalho !== 'PL', medida.cabecalho)
    conferir('ha o seletor "Ordenar por"', medida.temOrdenar)
    await print('planos-1-tabela-de-precos.png', 'o preço em corpo de etiqueta, do mais barato ao mais caro')

    // O botao azul do primeiro cartao abre a FICHA daquele plano.
    /* O TEXTO INTEIRO do cartao, e nao o nome: o nome e o primeiro `div` de
       uma arvore de `div`s, e `querySelector('div')` pega o invólucro, que
       carrega o cartao todo. A assercao compara por PREFIXO — o titulo da
       ficha tem de ser o comeco do texto daquele cartao, que e o mesmo que
       dizer "abriu o plano certo" sem depender da estrutura. */
    /* `\s` com DUAS barras: a expressao viaja dentro de um template literal,
       e `\s` ali e lido pelo proprio JavaScript como a letra "s" — a primeira
       versao mandou ao navegador `replace(/s+/g, ' ')` e voltou com
       "Frota Full (acima de 10 placa )", sem nenhum "s". O teste reprovou,
       que e o que se espera de uma guarda; o susto foi achar que a ficha
       tinha aberto o plano errado. */
    const textoDoPrimeiro = await js(`(${CARTOES}[0]?.textContent || '').replace(/\\s+/g, ' ').trim()`)
    const abriu = await clicarNoElemento(`${CARTOES}[0].querySelector('button[title^="Ver a ficha"]')`)
    conferir('o botao azul abre a ficha', abriu)
    const ficha = await js(`(() => {
      const m = document.querySelector('.ios-modal')
      if (!m) return null
      return {
        titulo: (m.querySelector('h2')?.textContent || '').trim(),
        secoes: [...m.querySelectorAll('.ios-list-header')].map((h) => h.textContent.trim()),
        temProposta: [...m.querySelectorAll('button')].some((b) => /Copiar proposta/i.test(b.textContent)),
        temEditar: [...m.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Editar'),
      }
    })()`)
    conferir('a ficha e do plano do cartao clicado',
      !!ficha?.titulo && textoDoPrimeiro.startsWith(ficha.titulo),
      `ficha="${ficha?.titulo}" cartao="${String(textoDoPrimeiro).slice(0, 60)}"`)
    conferir('a ficha diz quem esta no plano', (ficha?.secoes || []).some((s) => /Quem está neste plano/i.test(s)),
      (ficha?.secoes || []).join(' | '))
    conferir('a ficha tem "Copiar proposta"', !!ficha?.temProposta)
    conferir('a ficha tem "Editar" para o admin', !!ficha?.temEditar)
    await print('planos-2-ficha-do-plano.png', 'a ficha: preço, condições, o que inclui e quem está no plano')

    /* ────────────────────────── VENDEDOR ───────────────────────── */
    console.log('\nVENDEDOR — a mesma tabela, para quem vende')
    await entrar(VENDEDOR)
    await ir(`${BASE}/plans`)
    const doVendedor = await js(`(() => {
      const cs = ${CARTOES}
      const botoes = (c) => [...c.querySelectorAll('button')].map((b) => (b.getAttribute('title') || '').trim())
      return {
        cartoes: cs.length,
        comLapis: cs.filter((c) => botoes(c).some((t) => /Editar/i.test(t))).length,
        comProposta: cs.filter((c) => botoes(c).some((t) => /Copiar a proposta/i.test(t))).length,
        temNovo: [...document.querySelectorAll('button')].some((b) => /\\+\\s*Novo/i.test(b.textContent)),
        titulo: (document.querySelector('.app-page-header-title')?.textContent || '').trim(),
      }
    })()`)
    conferir('o vendedor ve a tabela', doVendedor.cartoes > 0, `${doVendedor.cartoes} cartoes`)
    conferir('nenhum cartao oferece editar', doVendedor.comLapis === 0)
    conferir('nao ha botao "+ Novo"', !doVendedor.temNovo)
    conferir('todo cartao tem "Copiar proposta"', doVendedor.comProposta === doVendedor.cartoes,
      `${doVendedor.comProposta}/${doVendedor.cartoes}`)
    conferir('o titulo e "Tabela de Preços"', /Tabela de Pre/i.test(doVendedor.titulo), doVendedor.titulo)
    await print('planos-3-visao-do-vendedor.png', 'o vendedor: lê o preço e copia a proposta, sem editar')

    console.log(falhas.length ? `\nFALHOU em ${falhas.length}: ${falhas.join(' | ')}` : '\nTudo conferido.')
    if (falhas.length) process.exitCode = 1
  } finally {
    try { ws?.close() } catch { /* ja fechado */ }
    try { proc.kill() } catch { /* ja morreu */ }
  }
}

main().catch((e) => { console.error('FALHOU:', e.message); process.exit(1) })
