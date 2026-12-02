#!/usr/bin/env node
/**
 * O MAPA DA ORDEM, CONFERIDO NA TELA — e nao no banco.
 *
 * Relato de 08/10/2026, com print da OS-000339 aberta no celular pelo tecnico
 * da empresa 63: "mapa nao sendo exibido". A ordem tinha endereco
 * ("RUA JOAQUIM NABUCO, 875 - VILA MARCONDES - PRESIDENTE PRUDENTE/SP") e
 * nenhuma coordenada — as 17 ordens com endereco da empresa 63 estavam assim,
 * porque a carga unica de `geocodificar-ordens.mjs` so tinha rodado na 66.
 *
 * Este script abre a MESMA tela, no mesmo tamanho de celular, com o MESMO
 * login do print, e fotografa o quadro do endereco. Varredura de codigo nao ve
 * a tela, e banco com latitude preenchida nao prova que o Leaflet desenhou —
 * ja houve "pronto" desmentido pela pagina aberta quatro vezes em quatro dias.
 *
 *   SENHA=... ORDEM=OS-000339 node scripts/roteiros/conferir-mapa-da-ordem.mjs
 */
import { spawn } from 'node:child_process'
import { writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const BASE = 'https://painel.rastor.com.br'
const EMAIL = process.env.EMAIL || 'tecnico.teste@rastor.com.br'
const SENHA = process.env.SENHA
const ORDEM = process.env.ORDEM || 'OS-000339'
if (!SENHA) { console.error('falta SENHA'); process.exit(1) }

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORTA = 9351
const AQUI = import.meta.dirname
const PERFIL = join(AQUI, 'perfil-mapa')
const SAIDA = join(homedir(), 'Downloads')
const LARGURA = 412
const ALTURA = 915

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
 * Mouse DE VERDADE, e nao `.click()`: o cartao da ordem e um `<div onClick>`,
 * e o clique sintetico nao chega ao React. Ja custou uma rodada inteira de
 * prints "sem nada acontecendo" — ver [[clique-sintetico-nao-abre-o-cartao]].
 */
async function abrirOrdem(numero) {
  const caixa = await js(`(() => {
    // O cartao MENOR que ainda contem o numero da ordem: subir ate o pai certo
    // evita clicar na lista inteira, e descer demais pega so o texto do titulo.
    const cartao = [...document.querySelectorAll('div')]
      .filter((e) => (e.textContent || '').includes(${JSON.stringify(numero)}))
      .filter((e) => e.querySelector('button'))
      .sort((a, b) => a.textContent.length - b.textContent.length)[0]
    if (!cartao) return null
    const botao = [...cartao.querySelectorAll('button')]
      .find((b) => /Abrir/i.test(b.textContent || '')) || cartao
    botao.scrollIntoView({ block: 'center' })
    const r = botao.getBoundingClientRect()
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
  })()`)
  if (!caixa) throw new Error(`nao achei o cartao da ordem "${numero}" na tela`)
  await espera(500)
  for (const type of ['mousePressed', 'mouseReleased']) {
    await cdp('Input.dispatchMouseEvent', {
      type, x: caixa.x, y: caixa.y, button: 'left', clickCount: 1,
    })
  }
  await espera(2500)
}

async function print(arquivo, nota) {
  await js(`(() => {
    document.getElementById('faixa-print')?.remove()
    const d = document.createElement('div')
    d.id = 'faixa-print'
    d.style.cssText = 'position:fixed;z-index:2147483647;left:0;right:0;bottom:0;background:#0b0b0f;color:#fff;font:600 11px/1.4 "Segoe UI",system-ui,sans-serif;padding:6px 10px;display:flex;justify-content:space-between;gap:10px'
    d.innerHTML = ${JSON.stringify(`<span>painel.rastor.com.br</span><span style="color:#8e8e93">${nota}</span>`)}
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

    await ir(`${BASE}/service-orders`)
    await abrirOrdem(ORDEM)

    // O quadro do endereco fica no meio do modal: rolar ate ele e o que faz o
    // print mostrar o mapa, e nao o cabecalho. Resposta fora do campo de visao
    // ja pareceu "botao morto" antes.
    await js(`(() => {
      const alvo = [...document.querySelectorAll('div')]
        .find((e) => /ONDE E COM QUEM|Atendimento/.test(e.textContent || ''))
      if (alvo) alvo.scrollIntoView({ block: 'center' })
      return !!alvo
    })()`)
    await espera(3000)

    // LADRILHO NO DOM NAO E LADRILHO PINTADO. O primeiro print desta conferencia
    // saiu com o pino certo sobre um retangulo CINZA: as imagens do
    // OpenStreetMap ainda estavam vindo, e o `<img>` existe antes de ter pixel.
    // Quem responde e `naturalWidth`, nao a contagem de elementos — print de
    // mapa vazio e exatamente o que esta conferencia precisa nao produzir.
    for (let i = 0; i < 40; i++) {
      const pintados = await js(`[...document.querySelectorAll('.leaflet-tile')]
        .filter((t) => t.complete && t.naturalWidth > 0).length`)
      if (pintados >= 3) break
      await espera(500)
    }
    await espera(1000)

    // O veredito NAO sai do print: ele sai do DOM. Mapa desenhado tem o
    // container do Leaflet com ladrilhos; mapa ausente tem a frase "Sem mapa".
    const veredito = await js(`(() => {
      const t = document.body.innerText
      return {
        semMapa: /Sem mapa para este endere/.test(t),
        ladrilhos: [...document.querySelectorAll('.leaflet-tile')]
          .filter((t) => t.complete && t.naturalWidth > 0).length,
        mapas: document.querySelectorAll('.leaflet-container').length,
      }
    })()`)
    console.log('  veredito:', JSON.stringify(veredito))
    await print(`mapa-${ORDEM}.png`, `${ORDEM} · mapa do atendimento`)
    // DUAS FALHAS DIFERENTES, e misturar as duas faria esta conferencia mentir
    // nas duas direcoes.
    //
    // · "Sem mapa", ou nenhum container do Leaflet = A ORDEM nao tem
    //   coordenada. E o defeito sob teste, e reprova.
    // · Container desenhado e nenhum ladrilho pintado = as imagens do
    //   OpenStreetMap nao chegaram a ESTA MAQUINA. Medido em 08/10/2026: a
    //   rede daqui nao resolve `openstreetmap.org` (nem `tile.`, nem o dominio
    //   raiz), enquanto a VPS baixa o mesmo ladrilho com HTTP 200. Isso e a
    //   rede de quem olha, e nao a ordem — reprovar por isso carimbaria como
    //   defeito do RASTOR algo que o RASTOR nao controla. Avisar, sim: senao o
    //   print cinza passa por mapa funcionando.
    if (veredito.semMapa || veredito.mapas === 0) {
      throw new Error(`a ordem ${ORDEM} continua SEM mapa na tela: ${JSON.stringify(veredito)}`)
    }
    if (veredito.ladrilhos === 0) {
      console.log('\nmapa desenhado (container + pino), mas NENHUM ladrilho pintou.')
      console.log('Confira se esta maquina resolve openstreetmap.org — sem isso o print sai cinza.')
    } else {
      console.log('\nmapa desenhado na tela, com ladrilho pintado.')
    }
  } finally {
    try { ws?.close() } catch { /* ja fechou */ }
    proc.kill()
  }
}

main().catch((e) => { console.error('FALHOU:', e.message); process.exit(1) })
