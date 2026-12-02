#!/usr/bin/env node
/**
 * COMISSAO TEM UMA PORTA DE PAGAMENTO SO? MEDIDO NA TELA.
 *
 * Em 04/09/2026 um vendedor recebeu DUAS VEZES a mesma comissao: o fechamento
 * do mes (grava em `payouts`) e o botao "$" da tela de Vendedores
 * (`POST /sellers/:id/commissions/pay`, grava em `seller_commissions`)
 * quitavam o mesmo dinheiro sem se enxergar.
 *
 * Este roteiro cobra as duas pontas do conserto de 09/10/2026, e cobra NA
 * PAGINA, porque codigo removido do fonte prova que o arquivo mudou e nao que
 * a tela entregue mudou ([[varredura-de-codigo-nao-ve-a-tela]]):
 *
 *   1. em `/sellers` nao existe mais botao de pagar, e a rota do "$" responde
 *      404 com token valido de admin (401 nao serve de prova: o `requireAuth`
 *      do prefixo `/sellers` responde antes de a rota ser procurada);
 *   2. em `/fechamentos/vendedores` o "Pagar" NAO quita mais em um clique:
 *      abre confirmacao com nome, periodo e valor, e com o campo de forma de
 *      pagamento — que antes so entrava depois, pelo Editar;
 *   3. em `/comissoes` nao nasceu botao de pagar: aquela tela so OLHA.
 *
 * O clique e de mouse de verdade (`Input.dispatchMouseEvent`): `.click()` ja
 * deixou de chegar ao React antes ([[clique-sintetico-nao-abre-o-cartao]]).
 *
 *   BASE=http://localhost:5173 TOKEN=... USUARIO='{"id":...}' \
 *     node scripts/roteiros/conferir-uma-porta-de-comissao.mjs
 *
 * Sem TOKEN, faz login com EMAIL/SENHA contra a API de BASE_API.
 */
import { spawn } from 'node:child_process'
import { writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const BASE = process.env.BASE || 'https://painel.rastor.com.br'
const BASE_API = process.env.BASE_API || BASE
const TOKEN = process.env.TOKEN || ''
const EMAIL = process.env.EMAIL || ''
const SENHA = process.env.SENHA || ''
const USUARIO = process.env.USUARIO || ''
const PERIODO = process.env.PERIODO || ''
const ETIQUETA = process.env.ETIQUETA || BASE.replace(/^https?:\/\//, '')
const SUFIXO = process.env.SUFIXO || ''

/**
 * `MODO=antes` inverte a expectativa e fotografa o ANTES.
 *
 * Serve para montar o par antes/depois da tela de Vendedores: com o
 * `Sellers.jsx` do commit anterior no lugar, este modo EXIGE que o botao de
 * pagar esteja la — e falha se nao estiver, porque um "antes" sem o defeito e
 * um par que nao prova nada. Ele nao segue para o fechamento: clicar em
 * qualquer coisa com codigo antigo meio aplicado e como se paga errado.
 */
const ANTES = process.env.MODO === 'antes'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORTA = Number(process.env.PORTA || 9421)
const AQUI = import.meta.dirname
const PERFIL = join(AQUI, 'perfil-uma-porta')
const SAIDA = join(homedir(), 'Downloads')
const LARGURA = 1440
const ALTURA = 980

let ws, proxId = 1
const pendentes = new Map()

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

async function abrirChrome() {
  if (existsSync(PERFIL)) rmSync(PERFIL, { recursive: true, force: true })

  // Porta ocupada NAO da erro: o script anexa no Chrome da outra sessao e
  // fotografa a tela dela ([[porta-de-cdp-repetida-fotografa-outra-sessao]]).
  const livre = await fetch(`http://127.0.0.1:${PORTA}/json/version`).then(() => false).catch(() => true)
  if (!livre) throw new Error(`a porta ${PORTA} ja esta em uso — escolha outra em PORTA=`)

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

/** Clique de mouse de verdade no centro do elemento devolvido por `seletorJs`. */
async function clicar(seletorJs) {
  const caixa = await js(`(() => {
    const el = ${seletorJs}
    if (!el) return null
    el.scrollIntoView({ block: 'center' })
    const r = el.getBoundingClientRect()
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
  })()`)
  if (!caixa) throw new Error(`nao achei o elemento para clicar: ${seletorJs}`)
  await espera(300)
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
    await cdp('Input.dispatchMouseEvent', {
      type, x: caixa.x, y: caixa.y, button: 'left',
      clickCount: type === 'mouseMoved' ? 0 : 1,
      buttons: type === 'mousePressed' ? 1 : 0,
    })
    await espera(80)
  }
  await espera(1200)
}

async function print(arquivo, caminho, nota) {
  const faixa = `<span>${ETIQUETA}${caminho}</span><span style="color:#8e8e93">${nota}</span>`
  await js(`(() => {
    document.getElementById('faixa-print')?.remove()
    const d = document.createElement('div')
    d.id = 'faixa-print'
    d.style.cssText = 'position:fixed;z-index:2147483647;left:0;right:0;bottom:0;background:#0b0b0f;color:#fff;font:600 12px/1.4 "Segoe UI",system-ui,sans-serif;padding:7px 14px;display:flex;justify-content:space-between;gap:12px'
    d.innerHTML = ${JSON.stringify(faixa)}
    document.body.appendChild(d)
    return true
  })()`)
  await espera(350)
  const r = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  writeFileSync(join(SAIDA, arquivo), Buffer.from(r.data, 'base64'))
  await js(`document.getElementById('faixa-print')?.remove()`)
  console.log(`  ${arquivo}  ${nota}`)
}

async function entrar() {
  await ir(`${BASE}/login`)
  let token = TOKEN
  let usuario = USUARIO
  if (!token) {
    const resp = await fetch(`${BASE_API}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: EMAIL, senha: SENHA }),
    })
    const login = await resp.json()
    if (!login?.data?.access_token) throw new Error('login falhou: ' + JSON.stringify(login).slice(0, 200))
    token = login.data.access_token
    usuario = JSON.stringify(login.data.user)
  }
  if (!usuario) throw new Error('falta USUARIO (json do usuario) quando o TOKEN vem de fora')
  await js(`(() => {
    localStorage.setItem('rastor_token', ${JSON.stringify(token)})
    localStorage.setItem('rastor_user', ${JSON.stringify(usuario)})
    localStorage.setItem('rastor_instalar_dispensado_em', String(Date.now()))
    return true
  })()`)
  return token
}

/** A rota do "$" responde 404 — e com token, senao e o `requireAuth` falando. */
async function conferirRotaRemovida(token) {
  const r = await fetch(`${BASE_API}/api/sellers/1/commissions/pay`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: '{}',
  })
  console.log(`  POST /api/sellers/1/commissions/pay -> ${r.status}`)
  if (r.status === 401) throw new Error('401 nao prova nada aqui: o token nao chegou')
  if (r.status !== 404) throw new Error(`a rota do botao "$" responde ${r.status}, e deveria nao existir (404)`)
  return r.status
}

async function conferirVendedores() {
  await ir(`${BASE}/sellers`)
  const medida = await js(`(() => {
    const botoes = [...document.querySelectorAll('button')].map((b) => ({
      texto: (b.textContent || '').trim().slice(0, 24),
      titulo: (b.getAttribute('title') || '').slice(0, 70),
    }))
    return {
      total: botoes.length,
      // "$" era um botao de UMA letra; se voltar com outro rotulo, o cifrao e
      // a palavra "comissao" continuam sendo a assinatura.
      pagar: botoes.filter((b) => /pagar|comiss|[$]/i.test(b.texto + ' ' + b.titulo)),
      // A lista virou GRADE DE CARTOES: contar tbody tr devolvia 0 com cinco
      // vendedores na tela, e o print saiu dizendo "0 vendedores".
      // (Sem crase nestes comentarios: o codigo abaixo viaja DENTRO de uma
      // template string, e uma crase aqui a encerra no meio.)
      quantos: (document.body.innerText.match(/[0-9]+-[0-9]+ de ([0-9]+)/) || [])[1] || '?',
    }
  })()`)
  console.log('  /sellers:', JSON.stringify(medida))

  if (ANTES) {
    if (!medida.pagar.length) {
      throw new Error('MODO=antes, mas a tela ja esta sem o botao de pagar — o "antes" nao foi restaurado')
    }
    await print(
      `2026-10-09_comissao-uma-porta_vendedores-ANTES-com-botao-de-pagar${SUFIXO}.png`,
      '/sellers',
      `ANTES (commit 2ba038a) · "${medida.pagar[0].texto}" em cada um dos ${medida.quantos} vendedores`
    )
    return medida
  }

  if (medida.pagar.length) {
    await print(`comissao-DUAS-PORTAS-sellers${SUFIXO}.png`, '/sellers', 'a segunda porta VOLTOU')
    throw new Error('a tela de Vendedores voltou a ter botao de pagar comissao: ' + JSON.stringify(medida.pagar))
  }
  return medida
}

async function conferirFechamento() {
  await ir(`${BASE}/fechamentos/vendedores`)

  // A tela abre no MES CORRENTE e nao le `?periodo=` da URL — a primeira
  // passada fotografou outubro vazio achando que setembro estava vazio. E
  // `input.value = ...` nao dispara o onChange do React: o campo mostra o mes
  // e a lista nao recarrega ([[clique-sintetico-nao-abre-o-cartao]]).
  if (PERIODO) {
    const trocou = await js(`(() => {
      const campo = document.querySelector('input[type="month"]')
      if (!campo) return false
      const setar = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
      setar.call(campo, ${JSON.stringify(PERIODO)})
      campo.dispatchEvent(new Event('input', { bubbles: true }))
      campo.dispatchEvent(new Event('change', { bubbles: true }))
      return true
    })()`)
    if (!trocou) throw new Error('nao achei o campo de mes do fechamento')
    await espera(2600)
    console.log(`  fechamento em ${PERIODO}`)
  }

  const antes = await js(`(() => {
    const b = [...document.querySelectorAll('button')].find((x) => (x.textContent || '').trim() === 'Pagar')
    return { temPagar: !!b, modalAberto: !!document.querySelector('.ios-modal') }
  })()`)
  if (!antes.temPagar) {
    await print(`comissao-fechamento-SEM-PENDENTE${SUFIXO}.png`, '/fechamentos/vendedores', 'nenhum fechamento pendente no periodo')
    throw new Error('nao ha fechamento pendente neste periodo — o botao "Pagar" nem existe na tela')
  }
  if (antes.modalAberto) throw new Error('ja havia modal aberto antes do clique')

  await clicar(`[...document.querySelectorAll('button')].find((x) => (x.textContent || '').trim() === 'Pagar')`)

  const modal = await js(`(() => {
    const m = document.querySelector('.ios-modal')
    if (!m) return { abriu: false }
    const sel = m.querySelector('select')
    return {
      abriu: true,
      titulo: (m.querySelector('h2')?.textContent || '').trim(),
      temFormaDePagamento: !!sel,
      formas: sel ? [...sel.options].map((o) => o.textContent.trim()) : [],
      // O texto que diz que este e o unico lugar que paga. Sem ele, quem opera
      // continua procurando a baixa em outra tela.
      diz_unico_lugar: /lugar que paga comiss/i.test(m.textContent || ''),
      botoes: [...m.querySelectorAll('button')].map((b) => (b.textContent || '').trim()).filter(Boolean),
      // Barra-barra-s, com DUAS barras: este codigo viaja dentro de uma
      // template string, e uma barra so ali vira a letra s — a regex passou a
      // ser /s+/g e o relato saiu sem a letra S ("Como o dinheiro  aiu",
      // "comi ão"). E nada de crase nestes comentarios, pelo mesmo motivo:
      // uma crase encerra a template string no meio e o script nem carrega.
      texto: (m.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 300),
    }
  })()`)
  console.log('  modal:', JSON.stringify(modal, null, 2))

  if (!modal.abriu) throw new Error('o "Pagar" NAO abriu confirmacao: continua quitando em um clique')
  if (!modal.temFormaDePagamento) throw new Error('a confirmacao abriu sem o campo de forma de pagamento')
  if (!modal.diz_unico_lugar) throw new Error('a confirmacao nao diz que este e o unico lugar que paga comissao')

  return modal
}

async function conferirComissoes() {
  await ir(`${BASE}/comissoes`)
  const medida = await js(`(() => {
    const b = [...document.querySelectorAll('button')].map((x) => (x.textContent || '').trim())
    return { botoes: [...new Set(b)].filter(Boolean).slice(0, 20), paga: b.some((t) => /^pagar/i.test(t)) }
  })()`)
  console.log('  /comissoes:', JSON.stringify(medida))
  if (medida.paga) throw new Error('a tela de Comissoes ganhou botao de pagar — ela so OLHA')
  return medida
}

async function main() {
  mkdirSync(SAIDA, { recursive: true })
  const proc = await abrirChrome()
  try {
    await cdp('Page.enable'); await cdp('Runtime.enable')
    const token = await entrar()

    if (ANTES) {
      await conferirVendedores()
      console.log('\n  ANTES fotografado — restaure o Sellers.jsx atual antes de qualquer outra coisa.')
      return
    }

    const status = await conferirRotaRemovida(token)
    const sellers = await conferirVendedores()
    await print(
      `2026-10-09_comissao-uma-porta_vendedores-DEPOIS-sem-botao-de-pagar${SUFIXO}.png`,
      '/sellers',
      `DEPOIS · nenhum botao de pagar nos ${sellers.quantos} vendedores · POST /sellers/:id/commissions/pay -> ${status}`
    )

    const modal = await conferirFechamento()
    await print(
      `2026-10-09_comissao-uma-porta_fechamento-pede-confirmacao${SUFIXO}.png`,
      '/fechamentos/vendedores',
      `o "Pagar" confirma e pergunta a forma (${modal.formas.length} opcoes) — unica porta de pagamento`
    )

    await conferirComissoes()
    await print(
      `2026-10-09_comissao-uma-porta_comissoes-so-olha${SUFIXO}.png`,
      '/comissoes',
      'nenhum botao de pagar: esta tela so OLHA'
    )

    console.log('\n  OK — uma porta so: Fechamentos > Vendedores, com confirmacao e forma de pagamento.')
  } finally {
    try { ws?.close() } catch { /* ja fechado */ }
    try { proc.kill() } catch { /* ja morreu */ }
  }
}

main().catch((e) => { console.error('FALHOU:', e.message); process.exit(1) })
