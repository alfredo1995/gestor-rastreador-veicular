#!/usr/bin/env node
/**
 * O PE DO CARTAO DA AGENDA, CONFERIDO NA TELA.
 *
 * Pedido do dono em 08/10/2026, com o print da Agenda Tecnicos: "remover botao
 * editar, no botao ver ja tem a opcao pra editar".
 *
 * O que precisa ser verdade sao DUAS coisas, e cada uma falha de um jeito:
 *
 *   · o cartao NAO tem mais "Editar"  — senao a remocao nao chegou na tela
 *   · o quadro aberto por 📅 Ver TEM  — senao a remocao fechou o unico caminho
 *     de remarcar data, hora e tecnico, e isso e perda de funcao, nao faxina
 *
 * A segunda e a que importa: tirar um botao e trivial, e "ja tem a opcao no
 * Ver" e exatamente o tipo de afirmacao que a varredura de codigo confirma e a
 * pagina aberta desmente ([[varredura-de-codigo-nao-ve-a-tela]]).
 *
 * O clique e de MOUSE, e nao `.click()`: num `div onClick` o clique sintetico
 * nao chega ao React ([[clique-sintetico-nao-abre-o-cartao]]).
 *
 *   SENHA=... node scripts/roteiros/conferir-pe-do-cartao-da-agenda.mjs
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
const PORTA = 9371
const AQUI = import.meta.dirname
const PERFIL = join(AQUI, 'perfil-pe-do-cartao')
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

/** Clique de MOUSE no elemento que a expressao devolver. */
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
  return true
}

async function print(arquivo, nota) {
  await js(`(() => {
    document.getElementById('faixa-print')?.remove()
    const d = document.createElement('div')
    d.id = 'faixa-print'
    d.style.cssText = 'position:fixed;z-index:2147483647;left:0;right:0;bottom:0;background:#0b0b0f;color:#fff;font:600 12px/1.4 "Segoe UI",system-ui,sans-serif;padding:6px 12px;display:flex;justify-content:space-between;gap:10px'
    d.innerHTML = ${JSON.stringify(`<span>painel.rastor.com.br/agenda</span><span style="color:#8e8e93">${nota}</span>`)}
    document.body.appendChild(d)
    return true
  })()`)
  await espera(300)
  const r = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  writeFileSync(join(SAIDA, arquivo), Buffer.from(r.data, 'base64'))
  await js(`document.getElementById('faixa-print')?.remove()`)
  console.log(`  ${arquivo}  ${nota}`)
}

/* Os cartoes do dia: o `.ios-card` mais interno que tem um botao terminando em
   "Ver" — "Ver Semana", no cabecalho da tela, tambem casaria com /Ver/ solto, e
   foi assim que um roteiro ja abriu a visita de outro cliente. */
const CARTOES = `[...document.querySelectorAll('.ios-card')]
  .filter((c) => [...c.querySelectorAll('button')].some((b) => /Ver$/.test((b.textContent || '').trim())))`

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

    await ir(`${BASE}/agenda`)

    const cartoes = await js(`(() => {
      const cs = ${CARTOES}
      return cs.map((c) => ({
        texto: (c.textContent || '').slice(0, 60),
        botoes: [...c.querySelectorAll('button')]
          .map((b) => (b.textContent || '').trim())
          .filter((s) => s && !/^📆/.test(s)),
      }))
    })()`)
    console.log(`  ${cartoes.length} cartao(oes) no dia`)
    if (!cartoes.length) throw new Error('nenhum cartao de visita no dia aberto — escolha um dia com ordens')
    for (const c of cartoes) console.log(`    [${c.botoes.join(' | ')}]`)

    const comEditar = cartoes.filter((c) => c.botoes.some((b) => /^Editar$/.test(b)))
    await print('agenda-pe-1-cartao-sem-editar.png', 'o pe do cartao: Ver · OS · conversa')
    if (comEditar.length) {
      throw new Error(`${comEditar.length} cartao(oes) ainda mostram "Editar" no pe`)
    }

    /* A OUTRA METADE — e a que importa. Sem ela este script so provaria que
       um botao sumiu, que e o resultado de apagar a tela inteira tambem. */
    const abriu = await clicarNoElemento(`(() => {
      const c = ${CARTOES}[0]
      return c ? [...c.querySelectorAll('button')].find((b) => /Ver$/.test((b.textContent || '').trim())) : null
    })()`)
    if (!abriu) throw new Error('nao achei o botao 📅 Ver no primeiro cartao')
    await espera(1800)

    const quadro = await js(`(() => {
      const m = [...document.querySelectorAll('.ios-modal')].pop()
      if (!m) return null
      const botoes = [...m.querySelectorAll('button')].map((b) => (b.textContent || '').trim()).filter(Boolean)
      const editar = [...m.querySelectorAll('button')]
        .find((b) => /^Editar$/.test((b.textContent || '').trim()))
      const r = editar?.getBoundingClientRect()
      return { botoes, tem_editar: !!editar, largura: r ? Math.round(r.width) : 0, altura: r ? Math.round(r.height) : 0 }
    })()`)
    if (!quadro) throw new Error('o 📅 Ver nao abriu quadro nenhum')
    console.log('  quadro:', JSON.stringify(quadro))
    await print('agenda-pe-2-editar-dentro-do-ver.png', 'o Editar vive no quadro, no alto a direita')
    if (!quadro.tem_editar) {
      throw new Error('o quadro abriu SEM "Editar": remarcar ficou sem porta — ' + JSON.stringify(quadro.botoes))
    }
    // Botao pode existir e nao ter onde clicar ([[campo-pode-existir-e-nao-ter-onde-clicar]]).
    if (quadro.largura < 40 || quadro.altura < 20) {
      throw new Error(`o "Editar" do quadro mede ${quadro.largura}x${quadro.altura}px`)
    }

    /* E ele abre mesmo os campos? Botao que existe e nao faz nada e o terceiro
       jeito de a mesma afirmacao ser falsa. */
    await clicarNoElemento(`(() => {
      const m = [...document.querySelectorAll('.ios-modal')].pop()
      return m ? [...m.querySelectorAll('button')].find((b) => /^Editar$/.test((b.textContent || '').trim())) : null
    })()`)
    await espera(1500)
    const editando = await js(`(() => {
      const m = [...document.querySelectorAll('.ios-modal')].pop()
      if (!m) return null
      return {
        campos: m.querySelectorAll('input, select, textarea').length,
        tem_salvar: [...m.querySelectorAll('button')].some((b) => /^Salvar/.test((b.textContent || '').trim())),
        tem_data: !!m.querySelector('input[type="date"]'),
        tem_hora: !!m.querySelector('input[type="time"]'),
      }
    })()`)
    console.log('  editando:', JSON.stringify(editando))
    await print('agenda-pe-3-campos-abertos.png', 'data, hora e tecnico — os campos da gestao')
    if (!editando?.tem_salvar || !editando.tem_data || !editando.tem_hora) {
      throw new Error('o "Editar" do quadro nao abriu os campos: ' + JSON.stringify(editando))
    }

    console.log('\nOK — o cartao perdeu o Editar, e o quadro do 📅 Ver continua remarcando.')
  } finally {
    try { ws?.close() } catch { /* ja fechou */ }
    proc.kill()
  }
}

main().catch((e) => { console.error('\nFALHOU:', e.message); process.exitCode = 1 })
