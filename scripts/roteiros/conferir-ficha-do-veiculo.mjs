#!/usr/bin/env node
/**
 * O BOTAO DE VER A FICHA DO VEICULO — conferido na tela, contra a API.
 *
 * Ele abre? E o que ele mostra e o que o servidor tem? As duas perguntas sao
 * diferentes, e a segunda e a que pega defeito: uma ficha que abre bonita com
 * o IMEI de outra placa, ou com o campo do chip vazio porque o `SELECT` nao
 * traz o ICCID, passa por pronta num print.
 *
 * Por isso o esperado vem de `GET /vehicles/:id` buscado AQUI — nao de um
 * valor escrito neste arquivo, que envelheceria junto com o defeito.
 *
 * So LE: nao escreve nada em lugar nenhum. Mesmo assim roda contra a empresa
 * de teste, que e onde ha conjunto montado para conferir.
 *
 *   SENHA='...' node scripts/roteiros/conferir-ficha-do-veiculo.mjs
 *
 * Prints em `Downloads/ficha-veiculo-NN-*.png`.
 */
import { spawn } from 'node:child_process'
import { writeFileSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const BASE = process.env.BASE || 'https://painel.rastor.com.br'
const EMAIL = process.env.EMAIL || 'admin.geral@rastor.com.br'
const SENHA = process.env.SENHA
if (!SENHA) { console.error('falta SENHA'); process.exit(1) }

/** A placa de prova: precisa ter conjunto montado, senao nao ha o que conferir. */
const PLACA = process.env.PLACA || 'DEM1A01'

const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORTA = 9368
const PERFIL = join(import.meta.dirname, 'perfil-ficha-veiculo')
const SAIDA = process.env.SAIDA || join(homedir(), 'Downloads')
const LARGURA = 1366
const ALTURA = 940

let ws, proxId = 1, passo = 0, token = ''
const pendentes = new Map()
const espera = (ms) => new Promise((r) => setTimeout(r, ms))

function cdp(method, params = {}) {
  const id = proxId++
  ws.send(JSON.stringify({ id, method, params }))
  return new Promise((ok, erro) => {
    pendentes.set(id, { ok, erro })
    setTimeout(() => { if (pendentes.has(id)) { pendentes.delete(id); erro(new Error('timeout ' + method)) } }, 60000)
  })
}

async function js(expression) {
  const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text)
  return r.result?.value
}

async function abrirChrome() {
  if (existsSync(PERFIL)) { try { rmSync(PERFIL, { recursive: true, force: true }) } catch { /* em uso */ } }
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
  await espera(2200)
}

async function print(nome, nota) {
  passo++
  const arquivo = `ficha-veiculo-${String(passo).padStart(2, '0')}-${nome}.png`
  await js(`(() => {
    document.getElementById('faixa-print')?.remove()
    const d = document.createElement('div')
    d.id = 'faixa-print'
    d.style.cssText = 'position:fixed;z-index:2147483647;left:0;right:0;bottom:0;background:#0b0b0f;color:#fff;font:600 12px/1.4 "Segoe UI",system-ui,sans-serif;padding:6px 14px;display:flex;justify-content:space-between;gap:12px'
    d.innerHTML = ${JSON.stringify(`<span>painel.rastor.com.br &middot; empresa 66 (TESTE GERAL)</span><span style="color:#8e8e93">${nota}</span>`)}
    document.body.appendChild(d)
    return true
  })()`)
  await espera(200)
  const r = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  writeFileSync(join(SAIDA, arquivo), Buffer.from(r.data, 'base64'))
  await js(`document.getElementById('faixa-print')?.remove()`)
  console.log(`  ${arquivo}  ${nota}`)
}

async function medir(titulo, linhas) {
  await js(`(() => {
    document.getElementById('quadro-medida')?.remove()
    const d = document.createElement('div')
    d.id = 'quadro-medida'
    d.style.cssText = 'position:fixed;z-index:2147483646;left:14px;bottom:46px;width:430px;background:#0b0b0f;color:#fff;border-radius:12px;padding:12px 14px;font:13px/1.55 Consolas,ui-monospace,monospace;box-shadow:0 12px 40px rgba(0,0,0,.45)'
    d.innerHTML = '<div style="font:700 12px/1.4 \\'Segoe UI\\',system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#8e8e93;margin-bottom:8px">' + ${JSON.stringify(titulo)} + '</div>'
    for (const [rotulo, valor, estado] of ${JSON.stringify(linhas)}) {
      const cor = estado === 'mal' ? '#ff6b6b' : estado === 'bom' ? '#4ade80' : '#d7dbe3'
      d.innerHTML += '<div style="display:flex;gap:10px;justify-content:space-between;padding:3px 0">'
        + '<span style="color:#8e8e93;white-space:nowrap">' + rotulo + '</span>'
        + '<span style="color:' + cor + ';text-align:right;word-break:break-all">' + valor + '</span></div>'
    }
    document.body.appendChild(d)
    return true
  })()`)
  await espera(200)
}

/** Clique de mouse de verdade — o cartao e os botoes dele sao React. */
async function clicarNoElemento(expressao) {
  const caixa = await js(`(() => {
    const alvo = ${expressao}
    if (!alvo) return null
    alvo.scrollIntoView({ block: 'center' })
    const r = alvo.getBoundingClientRect()
    if (!r.width || !r.height) return null
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  })()`)
  if (!caixa) return false
  await espera(300)
  for (const type of ['mousePressed', 'mouseReleased']) {
    await cdp('Input.dispatchMouseEvent', {
      type, x: Math.round(caixa.x), y: Math.round(caixa.y), button: 'left', clickCount: 1,
    })
  }
  await espera(1400)
  return true
}

async function buscarNaTela(placeholder, texto) {
  const ok = await js(`(() => {
    const campo = [...document.querySelectorAll('input')]
      .find((c) => (c.placeholder || '').includes(${JSON.stringify(placeholder)}))
    if (!campo) return false
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(campo, ${JSON.stringify(texto)})
    campo.dispatchEvent(new Event('input', { bubbles: true }))
    return true
  })()`)
  if (!ok) throw new Error(`nao achei a busca "${placeholder}"`)
  await espera(2600)
}

async function api(caminho) {
  const r = await fetch(`${BASE}/api${caminho}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
  })
  const corpo = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(`${caminho} -> ${r.status}`)
  return corpo
}

async function entrar() {
  const r = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: EMAIL, senha: SENHA }),
  })
  const login = await r.json()
  if (!login?.data?.access_token) throw new Error('login falhou')
  token = login.data.access_token
  await js(`(() => {
    localStorage.setItem('rastor_token', ${JSON.stringify(token)})
    localStorage.setItem('rastor_user', ${JSON.stringify(JSON.stringify(login.data.user))})
    localStorage.setItem('rastor_instalar_dispensado_em', String(Date.now()))
    return true
  })()`)
}

async function main() {
  const proc = await abrirChrome()
  let reprovou = false
  try {
    await cdp('Page.enable'); await cdp('Runtime.enable')
    await cdp('Emulation.setDeviceMetricsOverride', { width: LARGURA, height: ALTURA, deviceScaleFactor: 1, mobile: false })
    await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })

    await ir(`${BASE}/login`)
    await entrar()

    // O ESPERADO, da API — o oraculo desta conferencia.
    const lista = await api(`/vehicles?per_page=50&search=${encodeURIComponent(PLACA)}`)
    const alvo = (lista.data || []).find((v) => String(v.placa || '') === PLACA)
    if (!alvo) throw new Error(`a placa ${PLACA} nao existe nesta empresa`)
    const detalhe = (await api(`/vehicles/${alvo.id}`)).data
    const montagem = (detalhe.device_assignments || []).find((m) => m.status === 'ativo') || {}
    console.log(`  API: ${detalhe.placa} · ${detalhe.marca} ${detalhe.modelo} · imei ${montagem.imei || '-'} · iccid ${montagem.chip_iccid || '-'}`)

    await ir(`${BASE}/vehicles`)
    await buscarNaTela('Buscar por placa', PLACA)
    await print('lista', 'o cartao, agora com quatro acoes')

    const abriu = await clicarNoElemento(`[...document.querySelectorAll('button')]
      .find((b) => /Ver a ficha do ve/i.test(b.getAttribute('title') || ''))`)
    if (!abriu) throw new Error('nao achei o botao de ver a ficha')
    // A montagem chega depois do cadastro: a ficha abre com o que o cartao ja
    // tinha e completa quando `GET /vehicles/:id` volta.
    await espera(2500)

    const texto = await js(`(() => {
      const m = document.querySelector('.ios-modal')
      return m ? m.innerText : ''
    })()`)
    if (!texto) throw new Error('a ficha nao abriu')

    const temNaTela = (v) => !!v && texto.includes(String(v))
    const conferencias = [
      ['placa', detalhe.placa],
      ['chassi', detalhe.chassi],
      ['renavam', detalhe.renavam],
      ['cliente', detalhe.client_nome],
      ['IMEI', montagem.imei],
      ['ICCID', montagem.chip_iccid],
    ].filter(([, v]) => !!v)
    const linhas = conferencias.map(([rotulo, valor]) => {
      const ok = temNaTela(valor)
      if (!ok) reprovou = true
      return [rotulo, `${String(valor).slice(0, 24)} ${ok ? '' : '(fora da ficha)'}`, ok ? 'bom' : 'mal']
    })
    await medir('A ficha x a API', linhas)
    await print('ficha', reprovou ? 'a ficha NAO mostra tudo o que a API tem' : 'tudo o que a API tem esta na ficha')

    console.log(reprovou ? '\n  REPROVOU' : '\n  passou')
  } finally {
    try { ws?.close() } catch { /* ok */ }
    proc.kill()
  }
  if (reprovou) process.exitCode = 1
}

main().catch((e) => { console.error('FALHOU no passo ' + passo + ': ' + e.message); process.exitCode = 1 })
