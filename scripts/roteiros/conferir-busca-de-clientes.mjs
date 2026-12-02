#!/usr/bin/env node
/**
 * A BARRA DE PESQUISA DE CLIENTES, CONFERIDA NA TELA.
 *
 * Terceira da sequencia (Agenda, Ordens, Clientes), e a que tem o achado
 * proprio: aqui a busca passou a alcancar a PLACA, que vive em outra tabela.
 * "Quem e o dono da ABC1D23?" e das perguntas mais comuns do atendimento.
 *
 * Mede tambem o caso que mais pode doer: termo que nao casa com ninguem tem
 * de devolver VAZIO. A busca resolve ids em SQL e filtra por id IN (...);
 * lista vazia confundida com "sem filtro" devolveria a empresa INTEIRA, e
 * isso PARECE que funcionou.
 *
 *   SENHA=... node scripts/roteiros/conferir-busca-de-clientes.mjs
 *   SENHA=... TERMO=RTS4F21 node scripts/roteiros/conferir-busca-de-clientes.mjs
 */
import { spawn } from 'node:child_process'
import { writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const BASE = 'https://painel.rastor.com.br'
const EMAIL = process.env.EMAIL || 'admin.geral@rastor.com.br'
const SENHA = process.env.SENHA
const TERMO = process.env.TERMO || 'rota do sol'
if (!SENHA) { console.error('falta SENHA'); process.exit(1) }

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORTA = 9359
const AQUI = import.meta.dirname
const PERFIL = join(AQUI, 'perfil-busca-cli')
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
 * DIGITAR, e nao atribuir `value`.
 *
 * Mexer em `input.value` por script nao dispara o `onChange` do React — o
 * campo fica com o texto na tela e o estado da pagina vazio, e a busca nunca
 * sai. Mesmo defeito de [[clique-sintetico-nao-abre-o-cartao]], no teclado.
 * `Input.insertText` entra pelo mesmo caminho de uma tecla.
 */
async function digitarNaBusca(texto) {
  const achou = await js(`(() => {
    const campo = document.querySelector('input[aria-label="Procurar cliente"]')
    if (!campo) return null
    campo.scrollIntoView({ block: 'center' })
    const r = campo.getBoundingClientRect()
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), largura: Math.round(r.width) }
  })()`)
  if (!achou) throw new Error('a barra de pesquisa NAO existe na tela de Clientes')
  // Campo com largura zero aceita colagem e nao tem onde clicar: ja aconteceu
  // com o ICCID ([[campo-pode-existir-e-nao-ter-onde-clicar]]). Medir a
  // geometria, e nao so a presenca.
  if (achou.largura < 120) throw new Error(`a barra existe mas tem ${achou.largura}px de largura`)
  for (const type of ['mousePressed', 'mouseReleased']) {
    await cdp('Input.dispatchMouseEvent', { type, x: achou.x, y: achou.y, button: 'left', clickCount: 1 })
  }
  await espera(300)
  await cdp('Input.insertText', { text: texto })
  // 350ms de atraso na tela + a ida ao servidor.
  await espera(3000)
  return achou
}

async function print(arquivo, nota) {
  await js(`(() => {
    document.getElementById('faixa-print')?.remove()
    const d = document.createElement('div')
    d.id = 'faixa-print'
    d.style.cssText = 'position:fixed;z-index:2147483647;left:0;right:0;bottom:0;background:#0b0b0f;color:#fff;font:600 12px/1.4 "Segoe UI",system-ui,sans-serif;padding:6px 12px;display:flex;justify-content:space-between;gap:10px'
    d.innerHTML = ${JSON.stringify(`<span>painel.rastor.com.br/clients</span><span style="color:#8e8e93">${nota}</span>`)}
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

    await ir(`${BASE}/clients`)
    // QUANTOS cartoes a empresa mostra ANTES de buscar. E a referencia do
    // teste do vazio: sem ela, "veio muita coisa" e "veio TUDO" tem a mesma
    // cara, e devolver a empresa inteira para uma busca sem resultado e o
    // defeito que mais parece sucesso.
    const cartoesAntes = await js(`document.querySelectorAll('[data-linha]').length`)
    await print('clientes-1-sem-busca.png', 'a barra, antes de digitar')

    const campo = await digitarNaBusca(TERMO)
    console.log(`  campo da busca: ${campo.largura}px de largura · ${cartoesAntes} cartoes antes de buscar`)

    const veredito = await js(`(() => {
      const t = document.body.innerText
      return {
        digitado: document.querySelector('input[aria-label="Procurar cliente"]')?.value ?? '',
        nada_encontrado: /Nada encontrado/.test(t),
        vazio_antigo: /Nenhum cliente ainda/.test(t),
        cartoes: document.querySelectorAll('[data-linha]').length,
      }
    })()`)
    console.log('  veredito:', JSON.stringify(veredito))

    await print('clientes-2-resultado-da-busca.png', `busca: "${TERMO}"`)

    if (veredito.digitado !== TERMO) {
      throw new Error(`o campo nao guardou o texto digitado (ficou "${veredito.digitado}")`)
    }
    if (veredito.vazio_antigo) {
      throw new Error('o vazio ainda diz "Nenhum cliente ainda" depois de uma busca')
    }
    if (veredito.nada_encontrado) {
      if (veredito.cartoes > 0) {
        throw new Error(`a tela diz "Nada encontrado" E mostra ${veredito.cartoes} cartoes`)
      }
      console.log(`
Nada casou com "${TERMO}" — e a tela disse isso, em vez de convidar a cadastrar o primeiro.`)
      return
    }
    if (veredito.cartoes === 0) {
      throw new Error('a busca respondeu, mas nenhum cartao apareceu: ' + JSON.stringify(veredito))
    }
    console.log(`
${veredito.cartoes} clientes na tela para "${TERMO}" (eram ${cartoesAntes} sem busca).`)
  } finally {
    try { ws?.close() } catch { /* ja fechou */ }
    proc.kill()
  }
}

main().catch((e) => { console.error(`
FALHOU:`, e.message); process.exitCode = 1 })
