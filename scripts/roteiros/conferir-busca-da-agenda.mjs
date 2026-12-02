#!/usr/bin/env node
/**
 * A BARRA DE PESQUISA DA AGENDA, CONFERIDA NA TELA.
 *
 * Pedido do dono em 08/10/2026: "adicionar barra de pesquisa para pesquisar
 * uma agenda ... por varias formas, nome, OS, tecnico, lead e etc".
 *
 * Varredura de codigo nao ve a tela, e teste verde contra o banco nao prova
 * que o campo aceita tecla nem que o resultado aparece — ja houve "pronto"
 * desmentido pela pagina aberta quatro vezes em quatro dias
 * ([[varredura-de-codigo-nao-ve-a-tela]]). Aqui a busca e feita DIGITANDO, com
 * teclado de verdade, e o veredito sai do DOM antes do print.
 *
 * O termo padrao tem DUAS PALAVRAS de proposito: e o caso que a primeira
 * versao do backend reprovava, porque comparava a frase inteira de uma vez.
 *
 *   SENHA=... node scripts/roteiros/conferir-busca-da-agenda.mjs
 *   SENHA=... TERMO="rota do sol" node scripts/roteiros/conferir-busca-da-agenda.mjs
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
const PORTA = 9357
const AQUI = import.meta.dirname
const PERFIL = join(AQUI, 'perfil-busca')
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
    const campo = document.querySelector('input[aria-label="Procurar na agenda"]')
    if (!campo) return null
    campo.scrollIntoView({ block: 'center' })
    const r = campo.getBoundingClientRect()
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), largura: Math.round(r.width) }
  })()`)
  if (!achou) throw new Error('a barra de pesquisa NAO existe na tela da Agenda')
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
    await print('agenda-1-sem-busca.png', 'a barra, antes de digitar')

    const campo = await digitarNaBusca(TERMO)
    console.log(`  campo da busca: ${campo.largura}px de largura`)

    /**
     * O veredito sai do DOM, e nao do print.
     *
     * Tres coisas precisam ser verdade, e cada uma falha diferente:
     *   · o campo guardou o texto      — senao o React nao recebeu a tecla
     *   · vieram cartoes de resultado  — senao a rota respondeu vazio
     *   · cada cartao traz a DATA      — e o que diferencia a busca do dia
     */
    const veredito = await js(`(() => {
      const t = document.body.innerText
      const campo = document.querySelector('input[aria-label="Procurar na agenda"]')
      return {
        digitado: campo?.value ?? '',
        diz_resultados: /resultados? para/.test(t),
        nada_encontrado: /Nada encontrado para/.test(t),
        cartoes_com_data: [...document.querySelectorAll('button')]
          .filter((b) => /^📆/.test((b.textContent || '').trim())).length,
        datas: [...new Set([...document.querySelectorAll('button')]
          .map((b) => (b.textContent || '').trim())
          .filter((s) => /^📆/.test(s)))].slice(0, 8),
        secao_funil: /Compromissos marcados no funil/.test(t),
      }
    })()`)
    console.log('  veredito:', JSON.stringify(veredito))

    await print('agenda-2-resultado-da-busca.png', `busca: "${TERMO}"`)

    if (veredito.digitado !== TERMO) {
      throw new Error(`o campo nao guardou o texto digitado (ficou "${veredito.digitado}")`)
    }
    if (veredito.nada_encontrado) {
      throw new Error(`a busca por "${TERMO}" nao achou nada nesta empresa — escolha outro TERMO`)
    }
    if (!veredito.diz_resultados || veredito.cartoes_com_data === 0) {
      throw new Error('a busca respondeu, mas nenhum cartao com DATA apareceu: ' + JSON.stringify(veredito))
    }
    // O FUNIL fica abaixo das ordens, fora da primeira tela: sem rolar ate
    // ele, o print afirmaria que a secao nao existe. Resposta fora do campo de
    // visao ja passou por botao morto antes.
    if (veredito.secao_funil) {
      await js(`(() => {
        const alvo = [...document.querySelectorAll('div')]
          .reverse()
          .find((e) => /^💬 Compromissos marcados no funil/.test((e.textContent || '').trim()))
        if (alvo) alvo.scrollIntoView({ block: 'center' })
        return !!alvo
      })()`)
      await espera(1200)
      await print('agenda-3-compromisso-do-funil.png', `busca: "${TERMO}" · o lado do funil`)
    }

    const diasDiferentes = new Set(veredito.datas).size
    console.log(`\n${veredito.cartoes_com_data} resultados, em ${diasDiferentes} dia(s) diferente(s).`)
    console.log(veredito.secao_funil
      ? 'A secao de compromissos do funil tambem apareceu.'
      : 'Nenhum compromisso de funil casou com este termo (normal, depende do dado).')
  } finally {
    try { ws?.close() } catch { /* ja fechou */ }
    proc.kill()
  }
}

main().catch((e) => { console.error('\nFALHOU:', e.message); process.exitCode = 1 })
