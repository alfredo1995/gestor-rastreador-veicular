#!/usr/bin/env node
/**
 * O FLUXO COMPLETO DO TECNICO NO CELULAR — percorrido de verdade, com print a
 * cada passo, no painel de PRODUCAO (empresa 66, base de teste).
 *
 * Nao e simulacao: cada passo e um clique na tela, e o que o print mostra e a
 * resposta que o servidor deu. Os arquivos saem em Downloads/roteiro-NN-*.png.
 *
 * Tema CLARO fixado (o painel seguia o sistema, e esta maquina esta no escuro)
 * e viewport de celular (412x915), que e a tela de quem esta em campo.
 */
import { spawn } from 'node:child_process'
import { writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const BASE = 'https://painel.rastor.com.br'
const EMAIL = 'tecnico.geral@rastor.com.br'
const SENHA = process.env.SENHA
const ORDEM = process.env.ORDEM || 'OS-000335'
if (!SENHA) { console.error('falta SENHA'); process.exit(1) }

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORTA = 9347
const AQUI = import.meta.dirname
const PERFIL = join(AQUI, 'perfil-roteiro')
const SAIDA = join(homedir(), 'Downloads')
const LARGURA = 412
const ALTURA = 915

let ws, proxId = 1
const pendentes = new Map()
let passo = 0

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
  if (r.exceptionDetails) {
    throw new Error(r.exceptionDetails.text + ' :: ' + (r.exceptionDetails.exception?.description || ''))
  }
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
  for (let i = 0; i < 50; i++) {
    await espera(300)
    const pronto = await js(`(() => {
      const t = document.body ? document.body.innerText : ''
      return !/Carregando/i.test(t) && !!document.querySelector('.ios-card, h1, h2, form')
    })()`).catch(() => false)
    if (pronto) break
  }
  await espera(1200)
}

/** Rola para o elemento que contem este texto, para o print mostrar o passo. */
async function rolarAte(texto) {
  await js(`(() => {
    const alvo = [...document.querySelectorAll('h3, h2, .ios-card, button')]
      .find((e) => (e.textContent || '').includes(${JSON.stringify(texto)}))
    if (alvo) alvo.scrollIntoView({ block: 'center' })
    return !!alvo
  })()`)
  await espera(700)
}

async function print(nome, nota) {
  passo++
  const arquivo = `roteiro-${String(passo).padStart(2, '0')}-${nome}.png`
  await js(`(() => {
    document.getElementById('faixa-print')?.remove()
    const d = document.createElement('div')
    d.id = 'faixa-print'
    d.style.cssText = 'position:fixed;z-index:2147483647;left:0;right:0;bottom:0;background:#0b0b0f;color:#fff;font:600 11px/1.4 "Segoe UI",system-ui,sans-serif;padding:6px 10px;display:flex;justify-content:space-between;gap:10px'
    d.innerHTML = ${JSON.stringify(`<span>painel.rastor.com.br</span><span style="color:#8e8e93">${nota}</span>`)}
    document.body.appendChild(d)
    return true
  })()`)
  await espera(250)
  const r = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  writeFileSync(join(SAIDA, arquivo), Buffer.from(r.data, 'base64'))
  await js(`document.getElementById('faixa-print')?.remove()`)
  console.log(`  ${arquivo}  ${nota}`)
  return arquivo
}

/** Clica o primeiro botao cujo texto casa, dentro do cartao que contem `dentroDe`. */
async function clicar(texto, dentroDe) {
  const achou = await js(`(() => {
    const escopo = ${dentroDe ? `[...document.querySelectorAll('.ios-card, div')].find((c) => (c.textContent || '').includes(${JSON.stringify(dentroDe)}) && c.querySelectorAll('button').length)` : 'document'}
    if (!escopo) return false
    const b = [...escopo.querySelectorAll('button, label')]
      .find((x) => (x.textContent || '').trim().includes(${JSON.stringify(texto)}))
    if (!b) return false
    b.scrollIntoView({ block: 'center' })
    b.click()
    return true
  })()`)
  if (!achou) throw new Error(`nao achei o botao "${texto}"${dentroDe ? ` em "${dentroDe}"` : ''}`)
  await espera(1500)
}

/** Escreve num campo pelo placeholder (React precisa do evento nativo). */
async function escrever(placeholder, valor) {
  const ok = await js(`(() => {
    const campo = [...document.querySelectorAll('input, textarea')]
      .find((c) => (c.placeholder || '').includes(${JSON.stringify(placeholder)}))
    if (!campo) return false
    const proto = campo.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype
    const setter = Object.getOwnPropertyDescriptor(proto, 'value').set
    setter.call(campo, ${JSON.stringify(valor)})
    campo.dispatchEvent(new Event('input', { bubbles: true }))
    campo.scrollIntoView({ block: 'center' })
    return true
  })()`)
  if (!ok) throw new Error(`nao achei o campo "${placeholder}"`)
  await espera(400)
}

async function sessao() {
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
}

/** Anexa um arquivo ao <input type=file> escondido das fotos. */
async function anexarFoto(caminho) {
  const doc = await cdp('DOM.getDocument', { depth: -1 })
  const { nodeIds } = await cdp('DOM.querySelectorAll', {
    nodeId: doc.root.nodeId, selector: 'input[type=file]',
  })
  if (!nodeIds.length) throw new Error('nenhum campo de arquivo na tela')
  await cdp('DOM.setFileInputFiles', { nodeId: nodeIds[0], files: [caminho] })
  await espera(3500)
}

async function main() {
  mkdirSync(SAIDA, { recursive: true })
  const proc = await abrirChrome()
  try {
    await cdp('Page.enable')
    await cdp('Runtime.enable')
    await cdp('DOM.enable')
    await cdp('Emulation.setDeviceMetricsOverride', {
      width: LARGURA, height: ALTURA, deviceScaleFactor: 1, mobile: true,
    })
    await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })

    // 1. A tela de entrada
    await ir(`${BASE}/login`)
    await print('login', 'entrada do tecnico')

    // 2. A agenda do dia
    await sessao()
    await ir(`${BASE}/agenda`)
    await print('agenda', 'Minha Agenda: o dia dele')

    // 3. Iniciar a visita
    await clicar('Iniciar', ORDEM)
    await espera(2500)
    await rolarAte(ORDEM)
    await print('iniciar', 'visita iniciada: em andamento')

    // 4. Falar com o escritorio
    await js(`(() => {
      const cartao = [...document.querySelectorAll('.ios-card')].find((c) => (c.textContent || '').includes(${JSON.stringify(ORDEM)}))
      const b = cartao && [...cartao.querySelectorAll('button')].find((x) => /Conversa/i.test(x.getAttribute('aria-label') || ''))
      if (b) b.click()
      return !!b
    })()`)
    await espera(2500)
    await escrever('Escreva uma mensagem', 'Cheguei na padaria, veiculo liberado. Comecando a instalacao.')
    await print('conversa-escrevendo', 'recado para o escritorio')
    await clicar('Enviar')
    await espera(2000)
    await print('conversa-enviada', 'o recado entrou com autor e hora')
    await clicar('Fechar')
    await espera(1200)

    // 5. Minhas Ordens
    await ir(`${BASE}/service-orders`)
    await print('minhas-ordens', 'Minhas Ordens: so as dele')

    // 6. Abrir a ordem
    await clicar('Abrir', ORDEM)
    await espera(2500)
    await print('detalhe', 'a ordem aberta, com o conjunto montado')

    // 7. A conferencia do conjunto (IMEI e ICCID)
    await rolarAte('IMEI')
    await print('conjunto', 'conferir IMEI e ICCID contra o aparelho')

    // 8. Check-list ANTES
    await rolarAte('Check-list da instalação')
    await print('checklist-antes-vazio', 'check-list de chegada, em branco')
    await clicar('Tudo OK')
    await espera(600)
    await rolarAte('Check-list da instalação')
    await print('checklist-antes-marcado', 'tudo OK marcado de uma vez')
    await clicar('Salvar check-list ANTES')
    await espera(2000)
    await print('checklist-antes-salvo', 'check-list ANTES gravado')

    // 9. Materiais
    await rolarAte('Itens e peças')
    await escrever('Peça ou serviço', 'Chicote de instalacao')
    await escrever('Valor un.', '45')
    await print('item-digitado', 'material usado na instalacao')
    await clicar('Adicionar')
    await espera(2000)
    await rolarAte('Itens e peças')
    await print('item-lancado', 'o custo real da instalacao')

    // 10. Foto
    await rolarAte('Fotos')
    await anexarFoto(process.env.FOTO)
    await rolarAte('Fotos')
    await print('foto', 'a foto de onde o aparelho ficou')

    // 11. Check-list DEPOIS
    await rolarAte('Check-list da instalação')
    await clicar('Depois')
    await espera(800)
    await clicar('Tudo OK')
    await espera(600)
    await clicar('Salvar check-list DEPOIS')
    await espera(2000)
    await rolarAte('Check-list da instalação')
    await print('checklist-depois', 'check-list de saida: nada quebrou')

    // 12. Concluir
    await rolarAte('Concluir ordem')
    await print('antes-de-concluir', 'tudo cumprido: o botao fecha a ordem')
    await clicar('Concluir ordem')
    await espera(3500)
    await print('concluida', 'ordem concluida pelo celular')

    // 13. A agenda depois
    await ir(`${BASE}/agenda`)
    await rolarAte(ORDEM)
    await print('agenda-final', 'a visita some das pendencias do dia')
  } finally {
    try { ws?.close() } catch { /* ok */ }
    proc.kill()
  }
}

main().catch((e) => { console.error('FALHOU no passo ' + passo + ': ' + e.message); process.exitCode = 1 })
