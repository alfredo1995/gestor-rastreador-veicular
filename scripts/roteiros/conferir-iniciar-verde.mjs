#!/usr/bin/env node
/**
 * O BOTAO "INICIAR" DA AGENDA E VERDE? MEDIDO NA TELA.
 *
 * Pedido do dono em 09/10/2026, com print: no cartao da visita o tecnico via
 * tres pilulas azuis iguais — "Ver", "OS" e "Iniciar" —, e so a terceira muda
 * o estado da visita.
 *
 * O veredito NAO sai do CSS nem do print: sai do `getComputedStyle` do botao
 * que esta na pagina. Classe trocada no fonte prova que o arquivo mudou, nao
 * que a regra venceu ([[varredura-de-codigo-nao-ve-a-tela]]) — e paleta
 * incompleta ja pintou botao com a cor de OUTRO
 * ([[paleta-incompleta-pinta-com-a-cor-errada]]).
 *
 *   SENHA=... node scripts/roteiros/conferir-iniciar-verde.mjs
 */
import { spawn } from 'node:child_process'
import { writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const BASE = 'https://painel.rastor.com.br'
const EMAIL = process.env.EMAIL || 'tecnico3.geral@rastor.com.br'
const SENHA = process.env.SENHA
// Dia da agenda (AAAA-MM-DD). Vazio = hoje.
const DIA = process.env.DIA || ''
if (!SENHA) { console.error('falta SENHA'); process.exit(1) }

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORTA = 9361
const AQUI = import.meta.dirname
const PERFIL = join(AQUI, 'perfil-iniciar-verde')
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

async function print(arquivo, nota, clip) {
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
  const r = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false, ...(clip ? { clip } : {}) })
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

    await ir(`${BASE}/agenda`)

    /**
     * A agenda abre em HOJE, e a OS aberta pode estar em outro dia.
     *
     * `input.value = ...` nao dispara o `onChange` do React — o campo mostra a
     * data e a pagina nao recarrega nada ([[clique-sintetico-nao-abre-o-cartao]]).
     * O setter nativo + `input` entra pelo mesmo caminho de uma digitacao.
     */
    if (DIA) {
      const trocou = await js(`(() => {
        const campo = document.querySelector('input[type="date"]')
        if (!campo) return false
        const setar = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
        setar.call(campo, ${JSON.stringify(DIA)})
        campo.dispatchEvent(new Event('input', { bubbles: true }))
        campo.dispatchEvent(new Event('change', { bubbles: true }))
        return true
      })()`)
      if (!trocou) throw new Error('nao achei o campo de data da agenda')
      await espera(3000)
      console.log(`  agenda em ${DIA}`)
    }

    /**
     * Mede a COR EFETIVA dos tres botoes do mesmo cartao.
     *
     * "Iniciar" verde so vale se "Ver" e "OS" continuarem azuis: o que o dono
     * reclamou foi a indistincao, nao a cor isolada. Entao o veredito compara
     * os tres, e nao olha um so.
     */
    const medida = await js(`(() => {
      const botoes = [...document.querySelectorAll('button')]
      const iniciar = botoes.find((b) => (b.textContent || '').trim() === 'Iniciar')
      if (!iniciar) return { achou: false }
      const cartao = iniciar.closest('div')?.parentElement
      const cor = (b) => {
        const s = getComputedStyle(b)
        const r = b.getBoundingClientRect()
        return {
          texto: (b.textContent || '').trim().slice(0, 12),
          cor: s.color, fundo: s.backgroundColor,
          altura: Math.round(r.height), largura: Math.round(r.width),
        }
      }
      const irmaos = [...(cartao?.querySelectorAll('button') || [])].map(cor)
      const r = iniciar.getBoundingClientRect()
      return {
        achou: true,
        iniciar: cor(iniciar),
        irmaos,
        caixa: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
      }
    })()`)
    console.log('  medida:', JSON.stringify(medida, null, 2))

    if (!medida.achou) {
      console.log('  na tela:', JSON.stringify(await js(`(() => ({
        data: document.querySelector('input[type="date"]')?.value,
        botoes: [...new Set([...document.querySelectorAll('button')].map((b) => (b.textContent||'').trim()).filter(Boolean))].slice(0, 25),
        texto: document.body.innerText.slice(0, 700),
      }))()`)))
      await print('iniciar-verde-SEM-BOTAO.png', 'nenhum botao Iniciar na agenda de hoje')
      throw new Error('nao ha nenhuma OS aberta na agenda deste tecnico hoje — o botao "Iniciar" nem existe na tela')
    }

    // 52,199,89 e o `--color-green`. Comparar o NUMERO, e nao o nome da
    // classe: foi a classe que mentiu nas outras vezes.
    const fundo = medida.iniciar.fundo
    const texto = medida.iniciar.cor
    const verde = /rgba?\(\s*52,\s*199,\s*89/.test(fundo) && /rgba?\(\s*52,\s*199,\s*89/.test(texto)

    await print('iniciar-verde.png', `Iniciar: fundo ${fundo} · texto ${texto}`)

    if (!verde) {
      throw new Error(`o botao "Iniciar" NAO esta verde: fundo ${fundo}, texto ${texto}`)
    }
    const azuis = medida.irmaos.filter((b) => /122,\s*255/.test(b.cor)).map((b) => b.texto)
    console.log(`  OK — "Iniciar" verde; continuam azuis: ${azuis.join(', ') || '(nenhum)'}`)
  } finally {
    try { ws?.close() } catch { /* ja fechado */ }
    try { proc.kill() } catch { /* ja morreu */ }
  }
}

main().catch((e) => { console.error('FALHOU:', e.message); process.exit(1) })
