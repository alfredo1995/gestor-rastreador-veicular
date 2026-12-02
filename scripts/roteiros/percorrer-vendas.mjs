#!/usr/bin/env node
/**
 * O MESMO DIA, PELO LADO DE QUEM VENDE — percorrido de verdade com a conta de
 * vendedor, no painel de producao (empresa 66, base de teste).
 *
 * Terceiro dos tres roteiros. O do vendedor vem ANTES dos outros dois na vida
 * real: e dele que sai o cliente que depois ganha ordem de servico, visita e
 * cobranca. Por isso ele termina onde o do escritorio comeca.
 *
 * Ele ESCREVE no banco: cria um lead, move de estagio e converte em cliente.
 * So contra a empresa de teste.
 */
import { spawn } from 'node:child_process'
import { writeFileSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const BASE = 'https://painel.rastor.com.br'
const EMAIL = process.env.EMAIL || 'vendedor.geral@rastor.com.br'
const SENHA = process.env.SENHA
/** O lead que este roteiro cria — o nome tambem serve para reencontra-lo. */
const LEAD = process.env.LEAD || 'MERCADO SAO JUDAS LTDA'
if (!SENHA) { console.error('falta SENHA'); process.exit(1) }

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORTA = 9361
const AQUI = import.meta.dirname
const PERFIL = join(AQUI, 'perfil-vendas')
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
  const arquivo = `vendas-${String(passo).padStart(2, '0')}-${nome}.png`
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

    // ── ATO 1: onde o vendedor comeca ──
    await ir(`${BASE}/login`)
    await print('login', 'entrada do vendedor')

    await sessao()
    await ir(`${BASE}/leads`)
    await print('funil', 'o funil: onde a conta dele abre')

    // ── ATO 2: um lead novo ──
    await clicar('Novo Lead')
    await espera(2000)
    await print('lead-form', 'o cadastro do interessado')

    await escreverPorRotulo('Nome', LEAD)
    await escreverPorRotulo('Telefone', '4333040100')
    await escreverPorRotulo('Cidade', 'LONDRINA')
    await escreverPorRotulo('UF', 'PR')
    await escreverPorRotulo('Veículo Marca', 'FIAT')
    await escreverPorRotulo('Veículo Modelo', 'STRADA')
    await escreverPorRotulo('Quantidade', '3')
    await escreverPorRotulo('Plano', 'Rastreamento Plus')
    await escreverPorRotulo('Valor Estimado', '239.70')
    await escreverPorRotulo('Observação',
      'Tres entregas proprias. Quer bloqueio e aviso de ignicao fora do horario.')
    await print('lead-preenchido', 'quem e, o que tem e quanto vale')

    await clicar('Salvar')
    await espera(3000)
    await print('lead-no-funil', 'o lead entra na primeira coluna')

    // ── ATO 3: tocar o funil ──
    await js(`(() => {
      const c = [...document.querySelectorAll('div')].find((d) => (d.textContent || '').trim().startsWith(${JSON.stringify(LEAD)}))
      if (c) { c.scrollIntoView({ block: 'center' }); c.click() }
      return !!c
    })()`)
    await espera(2000)
    await print('lead-aberto', 'a ficha do lead, com os estagios')

    await clicar('Qualificado')
    await espera(2500)
    await print('lead-qualificado', 'avancou de estagio, com a data do movimento')

    await ir(`${BASE}/plans`)
    await print('precos', 'a tabela de precos que ele oferece')

    // ── ATO 4: virou cliente ──
    await ir(`${BASE}/leads`)
    await js(`window.confirm = () => true`)
    await js(`(() => {
      const c = [...document.querySelectorAll('div')].find((d) => (d.textContent || '').trim().startsWith(${JSON.stringify(LEAD)}))
      if (c) { c.scrollIntoView({ block: 'center' }); c.click() }
      return !!c
    })()`)
    await espera(2200)
    await js(`window.confirm = () => true`)
    await clicar('Converter em Cliente')
    await espera(3500)
    await print('convertido', 'o lead virou cadastro de cliente')

    await ir(`${BASE}/clients`)
    await print('clientes', 'a carteira dele — e so a dele')

    // ── ATO 5: o que ele ganha ──
    await ir(`${BASE}/comissoes`)
    await print('comissoes', 'minhas comissoes: o que ja virou dinheiro')

    await ir(`${BASE}/referrals`)
    await print('indicacoes', 'indicacao: cliente que traz cliente')

    // ── ATO 6: a porta fechada ──
    await ir(`${BASE}/service-orders`)
    await print('porta-fechada', 'ordens de servico nao sao dele')
  } finally {
    try { ws?.close() } catch { /* ok */ }
    proc.kill()
  }
}

main().catch((e) => { console.error('FALHOU no passo ' + passo + ': ' + e.message); process.exitCode = 1 })
