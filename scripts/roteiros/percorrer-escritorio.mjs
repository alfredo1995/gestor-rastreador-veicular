#!/usr/bin/env node
/**
 * O MESMO DIA, DO LADO DO ESCRITORIO — percorrido de verdade com a conta de
 * administracao, no painel de producao (empresa 66, base de teste).
 *
 * Par do `percorrer.mjs` (o lado do tecnico, no celular): aqui a tela e de
 * computador, porque e nela que o escritorio trabalha — e o que ele faz e
 * justamente o que o tecnico NAO pode: marcar a visita, atribuir o tecnico,
 * montar o conjunto, escrever a nota, responder o campo e encerrar a conversa.
 *
 * Ele ESCREVE no banco: cria uma ordem, monta um conjunto e encerra uma
 * conversa. So contra a empresa de teste.
 */
import { spawn } from 'node:child_process'
import { writeFileSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const BASE = 'https://painel.rastor.com.br'
const EMAIL = process.env.EMAIL || 'admin.geral@rastor.com.br'
const SENHA = process.env.SENHA
/** A ordem que o tecnico concluiu no roteiro do celular. */
const ORDEM_FEITA = process.env.ORDEM_FEITA || 'OS-000335'
/** A ordem em que o tecnico deixou recado (continua viva). */
const ORDEM_CONVERSA = process.env.ORDEM_CONVERSA || 'OS-000332'
if (!SENHA) { console.error('falta SENHA'); process.exit(1) }

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORTA = 9353
const AQUI = import.meta.dirname
const PERFIL = join(AQUI, 'perfil-admin')
const SAIDA = join(homedir(), 'Downloads')
const LARGURA = 1366
const ALTURA = 940

let ws, proxId = 1
const pendentes = new Map()
let passo = 0

function cdp(method, params = {}) {
  const id = proxId++
  ws.send(JSON.stringify({ id, method, params }))
  return new Promise((ok, erro) => {
    pendentes.set(id, { ok, erro })
    setTimeout(() => { if (pendentes.has(id)) { pendentes.delete(id); erro(new Error('timeout ' + method)) } }, 60000)
  })
}

async function js(expression) {
  const r = await cdp('Runtime.evaluate', { expression, returnByValue: true })
  if (r.exceptionDetails) {
    throw new Error(r.exceptionDetails.text + ' :: ' + (r.exceptionDetails.exception?.description || ''))
  }
  return r.result?.value
}

const espera = (ms) => new Promise((r) => setTimeout(r, ms))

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
  for (let i = 0; i < 50; i++) {
    await espera(300)
    const pronto = await js(`(() => {
      const t = document.body ? document.body.innerText : ''
      return !/Carregando/i.test(t) && !!document.querySelector('.ios-card, h1, h2, form, table')
    })()`).catch(() => false)
    if (pronto) break
  }
  await espera(1600)
}

async function rolarAte(texto) {
  await js(`(() => {
    const alvo = [...document.querySelectorAll('h1, h2, h3, .ios-card, button, label')]
      .find((e) => (e.textContent || '').includes(${JSON.stringify(texto)}))
    if (alvo) alvo.scrollIntoView({ block: 'center' })
    return !!alvo
  })()`)
  await espera(700)
}

async function print(nome, nota) {
  passo++
  const arquivo = `admin-${String(passo).padStart(2, '0')}-${nome}.png`
  await js(`(() => {
    document.getElementById('faixa-print')?.remove()
    const d = document.createElement('div')
    d.id = 'faixa-print'
    d.style.cssText = 'position:fixed;z-index:2147483647;left:0;right:0;bottom:0;background:#0b0b0f;color:#fff;font:600 12px/1.4 "Segoe UI",system-ui,sans-serif;padding:6px 14px;display:flex;justify-content:space-between;gap:12px'
    d.innerHTML = ${JSON.stringify(`<span>painel.rastor.com.br</span><span style="color:#8e8e93">${nota}</span>`)}
    document.body.appendChild(d)
    return true
  })()`)
  await espera(250)
  const r = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  writeFileSync(join(SAIDA, arquivo), Buffer.from(r.data, 'base64'))
  await js(`document.getElementById('faixa-print')?.remove()`)
  console.log(`  ${arquivo}  ${nota}`)
}

async function clicar(texto, dentroDe) {
  const achou = await js(`(() => {
    const escopo = ${dentroDe
      ? `[...document.querySelectorAll('.ios-card, .ios-modal, div')].find((c) => (c.textContent || '').includes(${JSON.stringify(dentroDe)}) && c.querySelectorAll('button').length)`
      : 'document'}
    if (!escopo) return false
    const b = [...escopo.querySelectorAll('button, a.ios-btn, label')]
      .find((x) => (x.textContent || '').trim().includes(${JSON.stringify(texto)}))
    if (!b) return false
    b.scrollIntoView({ block: 'center' })
    b.click()
    return true
  })()`)
  if (!achou) throw new Error(`nao achei "${texto}"${dentroDe ? ` em "${dentroDe}"` : ''}`)
  await espera(1500)
}

/** Escreve num campo (input/textarea) achado por placeholder. */
async function escrever(placeholder, valor) {
  const ok = await js(`(() => {
    const campo = [...document.querySelectorAll('input, textarea')]
      .find((c) => (c.placeholder || '').includes(${JSON.stringify(placeholder)}))
    if (!campo) return false
    const proto = campo.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(campo, ${JSON.stringify(valor)})
    campo.dispatchEvent(new Event('input', { bubbles: true }))
    campo.scrollIntoView({ block: 'center' })
    return true
  })()`)
  if (!ok) throw new Error(`nao achei o campo "${placeholder}"`)
  await espera(500)
}

/** Seletor com busca: digita e escolhe o primeiro da lista. */
async function escolherNaBusca(placeholder, texto) {
  await escrever(placeholder, texto)
  await espera(900)
  const ok = await js(`(() => {
    const lista = document.querySelector('ul[role="listbox"]')
    const item = lista && lista.querySelector('li')
    if (!item) return false
    item.click()
    return true
  })()`)
  if (!ok) throw new Error(`a busca "${placeholder}" nao achou "${texto}"`)
  await espera(700)
}

/**
 * <select> nativo, achado pelo ROTULO.
 *
 * A tela de Ordens tem TRES selects quando o formulario esta aberto — os dois
 * filtros da lista (situacao e tipo) e o do formulario. Procurar "o primeiro
 * select cujo container contem o rotulo" pegava um filtro, porque o container
 * que a busca encontrava era um `div` grande que contem os tres. O rotulo e o
 * COMECO do texto do pai imediato: e isso que distingue.
 */
async function escolherNoSelect(rotulo, trecho) {
  const ok = await js(`(() => {
    const rot = ${JSON.stringify(rotulo)}
    const tre = ${JSON.stringify(trecho || '')}
    const alvo = [...document.querySelectorAll('select')].find((s) => {
      const texto = ((s.closest('label') || s.parentElement)?.textContent || '').trim()
      return texto.startsWith(rot)
    })
    if (!alvo) return false
    const op = [...alvo.options].find((o) => (tre ? (o.textContent || '').includes(tre) : !!o.value))
    if (!op) return false
    Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set.call(alvo, op.value)
    alvo.dispatchEvent(new Event('change', { bubbles: true }))
    alvo.scrollIntoView({ block: 'center' })
    return op.textContent.trim()
  })()`)
  if (!ok) throw new Error(`nao achei a opcao "${trecho}" no campo "${rotulo}"`)
  await espera(600)
  return ok
}

/** input/textarea achado pelo ROTULO do campo (mesmo criterio do select). */
async function escreverPorRotulo(rotulo, valor) {
  const ok = await js(`(() => {
    const rot = ${JSON.stringify(rotulo)}
    const alvo = [...document.querySelectorAll('input, textarea')].find((c) => {
      const texto = ((c.closest('label') || c.parentElement)?.textContent || '').trim()
      return texto.startsWith(rot)
    })
    if (!alvo) return false
    const proto = alvo.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(alvo, ${JSON.stringify(valor)})
    alvo.dispatchEvent(new Event('input', { bubbles: true }))
    alvo.scrollIntoView({ block: 'center' })
    return true
  })()`)
  if (!ok) throw new Error(`nao achei o campo "${rotulo}"`)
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

const amanha = (() => {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  return d.toISOString().slice(0, 10)
})()

async function main() {
  const proc = await abrirChrome()
  try {
    await cdp('Page.enable')
    await cdp('Runtime.enable')
    await cdp('Emulation.setDeviceMetricsOverride', { width: LARGURA, height: ALTURA, deviceScaleFactor: 1, mobile: false })
    await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })

    // ── ATO 1: o escritorio abre o dia ──
    await ir(`${BASE}/login`)
    await print('login', 'entrada da administracao')

    await sessao()
    await ir(`${BASE}/dashboard`)
    await print('painel', 'o painel do dia')

    await ir(`${BASE}/agenda`)
    await print('agenda', 'as rotas dos tecnicos, lado a lado')

    // ── ATO 2: marcar a visita ──
    await ir(`${BASE}/service-orders`)
    await print('ordens', 'Ordens de Servico: a fila da empresa')

    await clicar('Nova ordem')
    await espera(1800)
    await print('form-vazio', 'o formulario, em secoes')

    await escolherNoSelect('Tipo de serviço', 'Manuten')
    await escolherNaBusca('Digite o nome ou o CPF/CNPJ', 'PANIFICADORA')
    await escolherNaBusca('Digite a placa ou o modelo', 'DEM1A01')
    await escolherNaBusca('Digite o nome do instalador', 'Tecnico Teste Geral')
    await escreverPorRotulo('Endereço do atendimento', 'AVENIDA HIGIENOPOLIS, 1400')
    await escreverPorRotulo('Data agendada', amanha)
    await escreverPorRotulo('Hora agendada', '15:00')
    await escreverPorRotulo('Valor (R$)', '150')
    await escreverPorRotulo('Descrição do serviço',
      'Cliente ligou: quer conferir o bloqueio antes de por o carro na estrada.')
    await print('form-preenchido', 'cliente, placa, tecnico, dia e hora')

    await clicar('Salvar')
    await espera(3000)
    await print('ordem-criada', 'a ordem entra na fila')

    // ── ATO 3: preparar o conjunto ──
    await ir(`${BASE}/vehicle-assembly`)
    await print('montagem-lista', 'Montagem: o que ja esta montado')

    await clicar('Nova Montagem')
    await espera(2000)
    const placa = await escolherNoSelect('Veículo', '')
    const aparelho = await escolherNoSelect('Rastreador', '')
    const chip = await escolherNoSelect('Chip', '')
    console.log(`    conjunto: ${placa} + ${aparelho} + ${chip}`)
    await print('montagem-modal', 'rastreador + chip + placa, num conjunto so')
    await clicar('Montar')
    await espera(3000)
    await print('montagem-feita', 'o conjunto montado pela gestao')

    // ── ATO 4: falar com o campo ──
    await ir(`${BASE}/agenda`)
    await js(`(() => {
      const cartao = [...document.querySelectorAll('.ios-card')].find((c) => (c.textContent || '').includes(${JSON.stringify(ORDEM_CONVERSA)}))
      const b = cartao && [...cartao.querySelectorAll('button')].find((x) => /Conversa/i.test(x.getAttribute('aria-label') || ''))
      if (b) { b.scrollIntoView({ block: 'center' }); b.click() }
      return !!b
    })()`)
    await espera(2500)
    await print('conversa', 'o recado que o tecnico deixou')

    await escrever('Escreva uma mensagem', 'Combinado. Avisei o cliente que voce chega as 10h30. Qualquer coisa, me chama por aqui.')
    await clicar('Enviar')
    await espera(2200)
    await print('conversa-respondida', 'a resposta do escritorio')

    await js(`window.confirm = () => true`)
    await clicar('Encerrar conversa')
    await espera(2500)
    await print('conversa-encerrada', 'assunto fechado: ninguem escreve mais')
    await clicar('Fechar')
    await espera(1000)

    // ── ATO 5: conferir o que foi entregue ──
    await ir(`${BASE}/service-orders`)
    await js(`(() => {
      const cartao = [...document.querySelectorAll('.ios-card')].find((c) => (c.textContent || '').includes(${JSON.stringify(ORDEM_FEITA)}))
      const b = cartao && [...cartao.querySelectorAll('button')].find((x) => /Abrir/i.test(x.textContent || ''))
      if (b) { b.scrollIntoView({ block: 'center' }); b.click() }
      return !!b
    })()`)
    await espera(3000)
    await print('ordem-concluida', 'a ordem que o tecnico fechou no celular')

    await rolarAte('Registro do dia')
    await print('registro', 'check-list comparado, materiais e fotos')

    await js('window.scrollTo(0, document.body.scrollHeight)')
    await espera(1200)
    await print('registro-fim', 'a conversa fica no pe da ordem')

    // ── a semana ──
    await ir(`${BASE}/agenda`)
    await clicar('Ver Semana')
    await espera(2500)
    await print('semana', 'a semana por tecnico')
  } finally {
    try { ws?.close() } catch { /* ok */ }
    proc.kill()
  }
}

main().catch((e) => { console.error('FALHOU no passo ' + passo + ': ' + e.message); process.exitCode = 1 })
