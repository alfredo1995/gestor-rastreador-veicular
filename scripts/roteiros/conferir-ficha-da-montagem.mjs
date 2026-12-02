#!/usr/bin/env node
/**
 * O CLIQUE NO CARTAO DE MONTAR VEICULO — abre a ficha, e nao copia.
 *
 * Ate 09/10/2026 o cartao tinha tres areas clicaveis (veiculo, rastreador e
 * chip) e todas faziam a mesma coisa: copiar. Quem clicava para LER recebia
 * "Copiado!" e nenhuma informacao nova. Agora o cartao abre a FICHA DA
 * MONTAGEM, e e isso que este roteiro mede — na tela, com mouse de verdade:
 *
 *   1. o clique no corpo do cartao abre a ficha (e NAO mostra "Copiado!")
 *   2. o que a ficha mostra e o que o servidor tem (o oraculo e
 *      `GET /vehicle-assembly`, buscado aqui — valor escrito neste arquivo
 *      envelheceria junto com o defeito)
 *   3. o checkbox de ativacao continua marcando SEM abrir a ficha por cima
 *
 * `.click()` nao serve: o cartao e um `div onClick` de React, e o clique
 * sintetico nao chega ao handler — por isso `Input.dispatchMouseEvent`.
 *
 * So LE: nao monta, nao ativa, nao desmonta nada. Roda contra a empresa de
 * teste, que e onde ha conjunto montado para conferir.
 *
 *   SENHA='...' node scripts/roteiros/conferir-ficha-da-montagem.mjs
 *
 * Prints em `Downloads/ficha-montagem-NN-*.png`.
 */
import { spawn } from 'node:child_process'
import { writeFileSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const BASE = process.env.BASE || 'https://painel.rastor.com.br'
const EMAIL = process.env.EMAIL || 'admin.geral@rastor.com.br'
const SENHA = process.env.SENHA
if (!SENHA) { console.error('falta SENHA'); process.exit(1) }

const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORTA = 9371
const PERFIL = join(import.meta.dirname, 'perfil-ficha-montagem')
const SAIDA = process.env.SAIDA || join(homedir(), 'Downloads')
const LARGURA = 1366
/* 1040 de altura: a ficha da montagem tem quatro secoes, e com os 940 dos
   outros roteiros a ultima ("A montagem") ficava fora do print — a prova
   cortada no rodape e a parte que ninguem confere. */
const ALTURA = Number(process.env.ALTURA || 1040)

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
  const arquivo = `ficha-montagem-${String(passo).padStart(2, '0')}-${nome}.png`
  await js(`(() => {
    document.getElementById('faixa-print')?.remove()
    const d = document.createElement('div')
    d.id = 'faixa-print'
    d.style.cssText = 'position:fixed;z-index:2147483647;left:0;right:0;bottom:0;background:#0b0b0f;color:#fff;font:600 12px/1.4 "Segoe UI",system-ui,sans-serif;padding:6px 14px;display:flex;justify-content:space-between;gap:12px'
    d.innerHTML = ${JSON.stringify(`<span>painel.rastor.com.br/vehicle-assembly &middot; empresa 66 (TESTE GERAL)</span><span style="color:#8e8e93">${nota}</span>`)}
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
    d.style.cssText = 'position:fixed;z-index:2147483646;left:14px;bottom:46px;width:366px;background:#0b0b0f;color:#fff;border-radius:12px;padding:12px 14px;font:13px/1.55 Consolas,ui-monospace,monospace;box-shadow:0 12px 40px rgba(0,0,0,.45)'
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

/** Clique de mouse de verdade — o cartao e um `div onClick` de React. */
async function clicar(expressao, { dy = 0 } = {}) {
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
      type, x: Math.round(caixa.x), y: Math.round(caixa.y + dy), button: 'left', clickCount: 1,
    })
  }
  await espera(1200)
  return true
}

async function fecharFicha() {
  await clicar(`[...document.querySelectorAll('.ios-modal-header button')].find((b) => /Fechar/i.test(b.textContent))`)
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

    // O ESPERADO, da API. A montagem de prova e a PRIMEIRA com placa e IMEI:
    // escolher uma placa a dedo aqui so daria trabalho no dia em que a base de
    // teste mudar.
    const lista = await api('/vehicle-assembly?per_page=20')
    const alvo = (lista.data || []).find((m) => m.placa && m.imei)
    if (!alvo) throw new Error('nenhuma montagem com placa e IMEI nesta empresa')
    console.log(`  API: ${alvo.placa} · imei ${alvo.imei} · iccid ${alvo.iccid || '-'} · linha ${alvo.chip_numero || '-'} · OS ${alvo.service_order_id ?? '-'}`)

    await ir(`${BASE}/vehicle-assembly`)
    await print('lista', 'os cartoes — o clique agora abre a ficha')

    // 1. O CLIQUE NO CARTAO. Cai sobre a peca do veiculo, que era onde o
    //    clique copiava: e exatamente o ponto que mudou de comportamento.
    const abriu = await clicar(`(() => {
      const titulo = [...document.querySelectorAll('div')]
        .find((d) => d.textContent.trim() === ${JSON.stringify(alvo.placa)} && d.children.length === 0)
      return titulo ? titulo.closest('.ios-card') : null
    })()`)
    if (!abriu) throw new Error(`nao achei o cartao da placa ${alvo.placa}`)
    await espera(1200)

    const copiou = await js(`document.body.innerText.includes('Copiado!')`)
    const texto = await js(`(() => { const m = document.querySelector('.ios-modal'); return m ? m.innerText : '' })()`)
    if (!texto) throw new Error('o clique no cartao NAO abriu a ficha')
    if (copiou) { reprovou = true }

    // 2. O QUE A FICHA MOSTRA x O QUE O SERVIDOR TEM.
    const conferencias = [
      ['placa', alvo.placa],
      ['IMEI', alvo.imei],
      ['ICCID', alvo.iccid],
      ['linha', alvo.chip_numero],
      ['operadora', alvo.operadora],
      ['cliente', alvo.client_nome],
      ['fabricante', alvo.fabricante],
      ['tecnologia', alvo.tecnologia],
      ['OS', alvo.service_order_id ? `#${alvo.service_order_id}` : null],
    ].filter(([, v]) => !!v)
    const linhas = conferencias.map(([rotulo, valor]) => {
      const ok = texto.includes(String(valor))
      if (!ok) reprovou = true
      return [rotulo, `${String(valor).slice(0, 24)} ${ok ? '' : '(fora da ficha)'}`, ok ? 'bom' : 'mal']
    })
    linhas.push(['copiou sem pedir', copiou ? 'SIM' : 'nao', copiou ? 'mal' : 'bom'])
    await medir('A ficha x a API', linhas)
    await print('ficha', reprovou ? 'a ficha NAO mostra tudo o que a API tem' : 'tudo o que a API tem esta na ficha')

    // 3. O CHECKBOX DE ATIVACAO nao pode abrir a ficha por cima da selecao.
    await fecharFicha()
    await espera(600)
    const marcou = await clicar(`document.querySelector('.ios-card input[type="checkbox"]')`)
    if (marcou) {
      const estado = await js(`(() => {
        const c = document.querySelector('.ios-card input[type="checkbox"]')
        return { marcado: !!c?.checked, ficha: !!document.querySelector('.ios-modal') }
      })()`)
      const bem = estado.marcado && !estado.ficha
      if (!bem) reprovou = true
      await medir('O checkbox de ativar', [
        ['marcou a placa', estado.marcado ? 'sim' : 'NAO', estado.marcado ? 'bom' : 'mal'],
        ['abriu a ficha por cima', estado.ficha ? 'SIM' : 'nao', estado.ficha ? 'mal' : 'bom'],
      ])
      await print('checkbox', bem ? 'o checkbox marca sem abrir a ficha' : 'o checkbox briga com a ficha')
    } else {
      console.log('  (sem placa montada-e-nao-ativada para conferir o checkbox)')
    }

    console.log(reprovou ? '\n  REPROVOU' : '\n  passou')
  } finally {
    try { ws?.close() } catch { /* ok */ }
    proc.kill()
  }
  if (reprovou) process.exitCode = 1
}

main().catch((e) => { console.error('FALHOU no passo ' + passo + ': ' + e.message); process.exitCode = 1 })
