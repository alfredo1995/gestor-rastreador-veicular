#!/usr/bin/env node
/**
 * SEGUNDA PASSADA: poe o portugues de verdade no video.
 *
 * Duas coisas, e nenhuma delas volta ao painel para capturar de novo:
 *
 *  1. as CARTELAS (capa, titulo de secao, fechamento) sao desenhadas em HTML,
 *     entao sao refotografadas — custa 12 quadros, nao a gravacao inteira;
 *  2. a FAIXA de cada tela e so texto no `quadros.json`, trocado aqui.
 *
 * A tela do painel em si nao e tocada: o que esta na imagem e o sistema, e
 * reescrever aquilo seria outra coisa que nao um video do sistema.
 */
import { spawn } from 'node:child_process'
import { readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { CAPAS, SECOES_TEXTO, TELAS_TEXTO, LEGENDA_FORM, LEGENDA_ROLAGEM } from './acentos.mjs'

const AQUI = import.meta.dirname
const QUADROS = join(AQUI, 'quadros')
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORTA = 9334
const [LARGURA, ALTURA] = [1920, 1010]

const quadros = JSON.parse(readFileSync(join(AQUI, 'quadros.json'), 'utf8'))

/* -------- faixa das telas: casa pela ROTA, que esta dentro do titulo -------- */
const semAcento = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
const porNomeSimples = new Map(
  Object.entries(TELAS_TEXTO).map(([rota, [nome, desc]]) => [semAcento(nome), { rota, nome, desc }]),
)

let trocadas = 0, orfas = []
for (const q of quadros) {
  if (q.tipo === 'capa' || q.tipo === 'secao' || q.tipo === 'fim') continue

  const m = q.titulo.match(/painel\.rastor\.com\.br(\/[^\s]*)?/)
  let entrada = null
  if (m) {
    const rota = m[1] || '/'
    if (TELAS_TEXTO[rota]) entrada = { rota, nome: TELAS_TEXTO[rota][0], desc: TELAS_TEXTO[rota][1] }
  } else {
    // quadro de formulario: o titulo e "<nome>  ·  cadastro"
    const nome = q.titulo.split('·')[0].trim()
    entrada = porNomeSimples.get(nome) || null
  }
  if (!entrada) { orfas.push(q.titulo); continue }

  if (q.tipo === 'form') {
    q.titulo = `${entrada.nome}  ·  cadastro`
    q.subtitulo = LEGENDA_FORM
  } else {
    q.titulo = `${entrada.nome}  ·  painel.rastor.com.br${entrada.rota === '/' ? '/' : entrada.rota}`
    q.subtitulo = q.tipo === 'rolagem' ? LEGENDA_ROLAGEM : entrada.desc
  }
  trocadas++
}
console.log(`faixas acentuadas: ${trocadas}`)
if (orfas.length) console.log('sem correspondencia:', orfas)

/* -------------------- cartelas: refotografadas em HTML -------------------- */
function cartelaHtml(arquivo, { kicker, titulo, linhas }) {
  const html = `<!doctype html><meta charset="utf-8"><style>
    html,body{margin:0;height:100%;background:#0b0b0f;color:#fff;
      font-family:"Segoe UI",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
    .fundo{position:fixed;inset:0;background:
      radial-gradient(1100px 600px at 18% 12%, rgba(10,132,255,.28), transparent 62%),
      radial-gradient(900px 520px at 85% 88%, rgba(48,209,88,.20), transparent 60%);}
    .caixa{position:relative;height:100%;display:flex;flex-direction:column;
      justify-content:center;padding:0 140px;box-sizing:border-box}
    .kicker{font-size:22px;letter-spacing:.32em;text-transform:uppercase;
      color:#0a84ff;font-weight:700;margin-bottom:26px}
    h1{font-size:74px;line-height:1.08;margin:0 0 30px;font-weight:700;letter-spacing:-1.5px}
    p{font-size:31px;line-height:1.5;margin:0;color:#b9bbc6;max-width:1200px}
    .risco{width:120px;height:6px;border-radius:3px;background:#0a84ff;margin:38px 0 0}
    .marca{position:fixed;right:70px;bottom:52px;font-size:21px;color:#6b6d78;letter-spacing:.05em}
  </style><div class="fundo"></div><div class="caixa">
    ${kicker ? `<div class="kicker">${kicker}</div>` : ''}
    <h1>${titulo}</h1>
    ${linhas.map((l) => `<p>${l}</p>`).join('')}
    <div class="risco"></div></div>
    <div class="marca">painel.rastor.com.br</div>`
  const caminho = join(QUADROS, arquivo)
  writeFileSync(caminho, html, 'utf8')
  return 'file:///' + caminho.replace(/\\/g, '/')
}

let ws, proxId = 1
const pendentes = new Map()
const espera = (ms) => new Promise((r) => setTimeout(r, ms))
function cdp(method, params = {}) {
  const id = proxId++
  ws.send(JSON.stringify({ id, method, params }))
  return new Promise((ok, erro) => {
    pendentes.set(id, { ok, erro })
    setTimeout(() => { if (pendentes.delete(id)) erro(new Error(`timeout em ${method}`)) }, 30000)
  })
}

async function main() {
  const perfil = join(AQUI, 'perfil-chrome-2')
  if (existsSync(perfil)) rmSync(perfil, { recursive: true, force: true })
  const proc = spawn(CHROME, [
    '--headless=new', `--remote-debugging-port=${PORTA}`, `--user-data-dir=${perfil}`,
    `--window-size=${LARGURA},${ALTURA}`, '--hide-scrollbars', '--force-device-scale-factor=1',
    '--no-first-run', '--no-default-browser-check', '--force-color-profile=srgb', 'about:blank',
  ], { stdio: 'ignore' })

  for (let i = 0; i < 60; i++) {
    await espera(500)
    try {
      const alvos = await (await fetch(`http://127.0.0.1:${PORTA}/json`)).json()
      const pagina = alvos.find((a) => a.type === 'page')
      if (!pagina?.webSocketDebuggerUrl) continue
      ws = new WebSocket(pagina.webSocketDebuggerUrl)
      await new Promise((ok, erro) => { ws.onopen = ok; ws.onerror = erro })
      ws.onmessage = (ev) => {
        const m = JSON.parse(ev.data)
        const p = pendentes.get(m.id)
        if (p) { pendentes.delete(m.id); m.error ? p.erro(new Error(m.error.message)) : p.ok(m.result) }
      }
      break
    } catch { /* ainda subindo */ }
  }
  await cdp('Page.enable')
  await cdp('Emulation.setDeviceMetricsOverride', { width: LARGURA, height: ALTURA, deviceScaleFactor: 1, mobile: false })

  // As cartelas nunca falham na gravacao, entao a ordem delas e sempre a mesma:
  // capa, aviso, uma por secao, fechamento.
  const cartelas = quadros.filter((q) => q.tipo === 'capa' || q.tipo === 'secao' || q.tipo === 'fim')
  const roteiro = [CAPAS.capa, CAPAS.aviso, ...SECOES_TEXTO.map((s) => ({
    kicker: 'Módulo', titulo: s.titulo, linhas: [s.legenda],
  })), CAPAS.fim]

  if (cartelas.length !== roteiro.length) {
    throw new Error(`cartelas de menos/de mais: ${cartelas.length} no video, ${roteiro.length} no texto`)
  }

  for (let i = 0; i < cartelas.length; i++) {
    const url = cartelaHtml(`acento-${i}.html`, roteiro[i])
    await cdp('Page.navigate', { url })
    await espera(1200)
    const r = await cdp('Page.captureScreenshot', { format: 'png' })
    writeFileSync(join(QUADROS, cartelas[i].arquivo), Buffer.from(r.data, 'base64'))
    console.log(`  cartela ${i + 1}/${cartelas.length}: ${roteiro[i].titulo}`)
  }

  writeFileSync(join(AQUI, 'quadros.json'), JSON.stringify(quadros, null, 2))
  try { ws.close() } catch {}
  try { proc.kill() } catch {}
  console.log('pronto')
  process.exit(0)
}

main().catch((e) => { console.error('FALHOU:', e); process.exit(1) })
