#!/usr/bin/env node
/**
 * O SINO DE AVISOS, CONFERIDO NA TELA DE PRODUCAO.
 *
 * Pedido do dono em 09/10/2026: "quando o contrato for assinado, o sistema tem
 * que ser avisado de que o cliente assinou". O aviso JA era gravado — a
 * notificacao #53 nasceu 128 ms depois da assinatura do contrato #35 —, mas so
 * aparecia na pagina /notifications, no fim do menu.
 *
 * Este roteiro mede que o sino da barra superior:
 *   1. existe, tem onde clicar (geometria, nao so presenca) e mostra o cracha
 *   2. abre o painel com o aviso do contrato assinado
 *   3. desconta do cracha quando o aviso e aberto
 *
 * Varredura de codigo nao ve a tela, e build verde nao prova que abre
 * ([[varredura-de-codigo-nao-ve-a-tela]], [[build-ok-nao-prova-que-abre]]).
 *
 *   SENHA=... node scripts/roteiros/conferir-sino-de-avisos.mjs
 */
import { spawn } from 'node:child_process'
import { writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const BASE = 'https://painel.rastor.com.br'
const EMAIL = process.env.EMAIL || 'admin.geral@rastor.com.br'
const SENHA = process.env.SENHA
if (!SENHA) { console.error('falta SENHA'); process.exit(1) }

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORTA = 9361
const AQUI = import.meta.dirname
const PERFIL = join(AQUI, 'perfil-sino')
const SAIDA = join(homedir(), 'Downloads')
const LARGURA = 1440
const ALTURA = 900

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
  await espera(2500)
}

/**
 * MOUSE DE VERDADE, e nao `.click()`.
 *
 * Clique sintetico nao chega ao React num botao com `onClick`
 * ([[clique-sintetico-nao-abre-o-cartao]]). E o passo mede a GEOMETRIA antes
 * de clicar: campo que existe e tem largura zero aceita colagem e nao tem onde
 * clicar ([[campo-pode-existir-e-nao-ter-onde-clicar]]).
 */
async function clicar(seletor, nome, ladoMinimo = 24) {
  const alvo = await js(`(() => {
    const el = document.querySelector(${JSON.stringify(seletor)})
    if (!el) return null
    el.scrollIntoView({ block: 'center' })
    const r = el.getBoundingClientRect()
    return {
      x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2),
      largura: Math.round(r.width), altura: Math.round(r.height),
    }
  })()`)
  if (!alvo) throw new Error(`${nome} NAO existe na tela`)
  if (alvo.largura < ladoMinimo || alvo.altura < ladoMinimo) {
    throw new Error(`${nome} existe mas mede ${alvo.largura}x${alvo.altura}px — nao da para clicar`)
  }
  for (const type of ['mousePressed', 'mouseReleased']) {
    await cdp('Input.dispatchMouseEvent', { type, x: alvo.x, y: alvo.y, button: 'left', clickCount: 1 })
  }
  await espera(1500)
  return alvo
}

async function print(arquivo, caminho, nota) {
  await js(`(() => {
    document.getElementById('faixa-print')?.remove()
    const d = document.createElement('div')
    d.id = 'faixa-print'
    d.style.cssText = 'position:fixed;z-index:2147483647;left:0;right:0;bottom:0;background:#0b0b0f;color:#fff;font:600 12px/1.4 "Segoe UI",system-ui,sans-serif;padding:6px 12px;display:flex;justify-content:space-between;gap:10px'
    d.innerHTML = ${JSON.stringify(`<span>painel.rastor.com.br${caminho}</span><span style="color:#8e8e93">${nota}</span>`)}
    document.body.appendChild(d)
    return true
  })()`)
  await espera(300)
  const r = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  writeFileSync(join(SAIDA, arquivo), Buffer.from(r.data, 'base64'))
  await js(`document.getElementById('faixa-print')?.remove()`)
  console.log(`  ${arquivo}  ${nota}`)
}

async function main() {
  mkdirSync(SAIDA, { recursive: true })
  const proc = await abrirChrome()
  try {
    await cdp('Page.enable'); await cdp('Runtime.enable')
    await ir(`${BASE}/login`)
    const resp = await fetch(`${BASE}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: EMAIL, senha: SENHA }),
    })
    const login = await resp.json()
    if (!login?.data?.access_token) throw new Error('login falhou: ' + JSON.stringify(login).slice(0, 200))
    await js(`(() => {
      localStorage.setItem('rastor_token', ${JSON.stringify(login.data.access_token)})
      localStorage.setItem('rastor_user', ${JSON.stringify(JSON.stringify(login.data.user))})
      localStorage.setItem('rastor_instalar_dispensado_em', String(Date.now()))
      return true
    })()`)

    // O DASHBOARD de proposito: o aviso tem de alcancar quem esta em qualquer
    // tela, e nao so quem abriu Notificacoes.
    await ir(`${BASE}/dashboard`)

    const cracha = await js(`(() => {
      const b = document.querySelector('.topbar-sino-btn')
      if (!b) return null
      const r = b.getBoundingClientRect()
      const c = b.querySelector('.topbar-sino-cracha')
      return {
        largura: Math.round(r.width), altura: Math.round(r.height),
        no_topo: r.top >= 0 && r.bottom <= window.innerHeight,
        cracha: c ? c.textContent : null,
      }
    })()`)
    console.log('  sino:', JSON.stringify(cracha))
    if (!cracha) throw new Error('o sino NAO existe na barra superior')
    if (!cracha.no_topo) throw new Error('o sino esta fora do campo de visao')
    if (!cracha.cracha) throw new Error('o sino nao mostra contagem de nao lidas')
    /**
     * PRECISA DE PELO MENOS DOIS AVISOS NAO LIDOS.
     *
     * O passo 3 LE um (e o desconta), e o passo 4 confere a aba com o que
     * sobrou. Com um so, a aba fica vazia, o bloco de filtros nem e desenhado
     * e o roteiro reprovaria por falta de dado — um vermelho que nao e defeito
     * e que, repetido, faz parar de ler o resultado
     * ([[alarme-repetido-desliga-o-verdadeiro]]). Entao a falta de dado diz o
     * que e, e como semear.
     */
    if (Number(cracha.cracha) < 2) {
      throw new Error(
        `so ha ${cracha.cracha} aviso nao lido nesta empresa, e o roteiro precisa de 2. ` +
        'Assine dois contratos pela rota publica para semear.'
      )
    }

    await print('sino-1-cracha-no-dashboard.png', '/dashboard', `cracha: ${cracha.cracha} nao lidos`)

    await clicar('.topbar-sino-btn', 'o sino')

    const painel = await js(`(() => {
      const p = document.querySelector('.topbar-sino-painel')
      if (!p) return null
      const r = p.getBoundingClientRect()
      const itens = [...p.querySelectorAll('.topbar-sino-item')].map((el) => ({
        assunto: el.querySelector('.topbar-sino-assunto')?.textContent ?? '',
        mensagem: el.querySelector('.topbar-sino-mensagem')?.textContent ?? '',
        quando: el.querySelector('.topbar-sino-quando')?.textContent ?? '',
        nao_lido: el.classList.contains('nao-lido'),
      }))
      return {
        largura: Math.round(r.width),
        dentro_da_tela: r.right <= window.innerWidth + 1 && r.left >= -1,
        quantos: itens.length,
        itens,
        tem_contrato: itens.some((i) => /contrato/i.test(i.assunto)),
      }
    })()`)
    console.log('  painel:', JSON.stringify(painel))
    if (!painel) throw new Error('o sino nao abriu o painel de avisos')
    if (!painel.dentro_da_tela) throw new Error('o painel vaza para fora da janela')
    if (painel.quantos === 0) throw new Error('o painel abriu vazio, com o cracha dizendo que ha avisos')
    if (!painel.tem_contrato) {
      throw new Error('o aviso de contrato assinado nao esta no painel: ' + JSON.stringify(painel.itens))
    }

    await print('sino-2-painel-aberto.png', '/dashboard', 'o aviso do contrato assinado')

    // Abrir o aviso desconta do cracha E leva a pagina de Notificacoes.
    const antes = Number(cracha.cracha)
    await clicar('.topbar-sino-item', 'o primeiro aviso')
    await espera(2000)

    const depois = await js(`(() => ({
      url: location.pathname,
      cracha: document.querySelector('.topbar-sino-cracha')?.textContent ?? '0',
    }))()`)
    console.log('  depois do clique:', JSON.stringify(depois))
    if (depois.url !== '/notifications') {
      throw new Error(`clicar no aviso nao levou a Notificacoes (foi para ${depois.url})`)
    }
    if (Number(depois.cracha) >= antes) {
      throw new Error(`o cracha nao descontou o aviso lido (${antes} -> ${depois.cracha})`)
    }

    await print('sino-3-aviso-aberto.png', '/notifications', `cracha: ${antes} -> ${depois.cracha}`)

    /**
     * 4. A ABA "NAO LIDAS" TEM DE MOSTRAR TODAS ELAS.
     *
     * Aqui vivia o defeito irmao, medido em producao em 09/10/2026: o cracha
     * dizia 12, a aba dizia 4 e o botao "Marcar 12 como lida(s)" marcava 4 —
     * porque a tela baixava a primeira pagina (20 de 35) e peneirava essas 20
     * na memoria. Contar os CARTOES desenhados e comparar com o cracha e o
     * unico jeito de isso nao voltar em silencio.
     */
    const restantes = Number(depois.cracha)
    await clicar('[data-filtro="nao_lidas"]', 'a aba "Nao lidas"')
    await espera(2500)

    const aba = await js(`(() => {
      const b = document.querySelector('[data-filtro="nao_lidas"]')
      // SEM regex: isto viaja dentro de um template literal, onde \d vale d
      // e \( vale ( — o casador vira /((d+))/ e nunca acha o numero. Foi o
      // que fez este passo reprovar dizendo "a aba diz null".
      const texto = b?.textContent || ''
      const dentro = texto.slice(texto.lastIndexOf('(') + 1, texto.lastIndexOf(')'))
      const n = Number(dentro)
      return {
        rotulo_da_aba: dentro !== '' && Number.isInteger(n) ? n : null,
        cartoes: document.querySelectorAll('.ios-card').length,
      }
    })()`)
    console.log('  aba "Nao lidas":', JSON.stringify(aba), '· cracha:', restantes)
    if (aba.rotulo_da_aba !== restantes) {
      throw new Error(`a aba diz ${aba.rotulo_da_aba} nao lidas e o cracha diz ${restantes}`)
    }
    if (aba.cartoes !== restantes) {
      throw new Error(`a aba promete ${restantes} nao lidas e desenha ${aba.cartoes} cartoes`)
    }

    await print('sino-4-aba-nao-lidas.png', '/notifications', `${aba.cartoes} cartoes para ${restantes} nao lidas`)

    console.log(`\nO sino mostra ${antes} nao lidos, abre o aviso do contrato assinado, desconta ao ler,`)
    console.log(`e a aba "Nao lidas" desenha os ${restantes} que sobraram — sem recorte de pagina.`)
  } finally {
    try { ws?.close() } catch { /* ja fechado */ }
    try { proc.kill() } catch { /* ja morto */ }
  }
}

main().catch((e) => { console.error('\nREPROVADO:', e.message); process.exit(1) })
