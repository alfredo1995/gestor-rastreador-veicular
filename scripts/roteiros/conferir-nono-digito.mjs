#!/usr/bin/env node
/**
 * O NONO DIGITO NA TELA — o campo recusa o celular incompleto, e volta a
 * aceitar quando o 9 entra.
 *
 * ─── Por que um print, e nao so o teste ──────────────────────────────
 *
 * As guardas de rota ja provam o 422 (`core/telefone.test.ts`,
 * `nono-digito-na-porta.test.ts`). O que elas NAO provam e que a pessoa vai
 * descobrir isso: o aviso tem de aparecer DENTRO do modal, colado no campo.
 * O `error` da pagina do funil e desenhado atras do overlay — com a ficha
 * aberta, quem clica em Salvar nao ve resposta nenhuma e conclui que o botao
 * morreu (ver memory/resposta-fora-do-campo-de-visao). Varredura de codigo ja
 * deu "pronto" quatro vezes com a pagina aberta desmentindo
 * (memory/varredura-de-codigo-nao-ve-a-tela): o print e o ultimo teste.
 *
 * ─── Onde roda ───────────────────────────────────────────────────────
 *
 * So na empresa 66 (TESTE GERAL). Ele DIGITA num formulario de cadastro e
 * fecha sem salvar; nao cria nem apaga nada. Cliente real nao se toca.
 *
 *   SENHA='...' node scripts/roteiros/conferir-nono-digito.mjs
 *
 * Prints em `Downloads/nono-digito-NN-*.png`, recortados no MODAL: capturar a
 * tela inteira num defeito de campo esconde justamente o campo.
 */
import { spawn } from 'node:child_process'
import { writeFileSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const BASE = process.env.BASE || 'https://painel.rastor.com.br'
const EMAIL = process.env.EMAIL || 'admin.geral@rastor.com.br'
const SENHA = process.env.SENHA
if (!SENHA) { console.error('falta SENHA'); process.exit(1) }

/** Guarda explicita: o roteiro digita em formulario de cadastro. */
const TENANT_PERMITIDO = 66

const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORTA = 9371
const AQUI = import.meta.dirname
const PERFIL = join(AQUI, 'perfil-nono')
const SAIDA = process.env.SAIDA || join(homedir(), 'Downloads')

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
  const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text)
  return r.result?.value
}

const espera = (ms) => new Promise((r) => setTimeout(r, ms))

async function abrirChrome() {
  if (existsSync(PERFIL)) { try { rmSync(PERFIL, { recursive: true, force: true }) } catch { /* em uso */ } }
  spawn(CHROME, [
    '--headless=new', `--remote-debugging-port=${PORTA}`, `--user-data-dir=${PERFIL}`,
    '--window-size=1366,940', '--hide-scrollbars', '--force-device-scale-factor=1',
    '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--force-color-profile=srgb', 'about:blank',
  ], { stdio: 'ignore' })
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
        return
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

async function entrar() {
  const r = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: EMAIL, senha: SENHA }),
  })
  const login = await r.json()
  if (!login?.data?.access_token) throw new Error('login falhou')
  const usuario = login.data.user
  if (Number(usuario.tenant_id) !== TENANT_PERMITIDO) {
    throw new Error(`Abortado: este roteiro DIGITA e so roda na empresa ${TENANT_PERMITIDO}; ${EMAIL} e da ${usuario.tenant_id}.`)
  }
  await js(`(() => {
    localStorage.setItem('rastor_token', ${JSON.stringify(login.data.access_token)})
    localStorage.setItem('rastor_user', ${JSON.stringify(JSON.stringify(usuario))})
    localStorage.setItem('rastor_instalar_dispensado_em', String(Date.now()))
    return true
  })()`)
}

/** O recorte sai no MODAL, com a URL carimbada dentro da imagem. */
async function printDoModal(nome, nota) {
  passo++
  const arquivo = `nono-digito-${String(passo).padStart(2, '0')}-${nome}.png`
  const caixa = await js(`(() => {
    document.getElementById('faixa-print')?.remove()
    const m = document.querySelector('.ios-modal')
    if (!m) return null
    const d = document.createElement('div')
    d.id = 'faixa-print'
    d.style.cssText = 'position:absolute;left:0;right:0;bottom:0;z-index:2147483647;background:#0b0b0f;color:#fff;font:600 11.5px/1.4 "Segoe UI",system-ui,sans-serif;padding:6px 14px;display:flex;justify-content:space-between;gap:12px'
    d.innerHTML = ${JSON.stringify(`<span>painel.rastor.com.br/leads &middot; empresa 66 (TESTE GERAL)</span><span style="color:#8e8e93">${nota}</span>`)}
    m.style.position = m.style.position || 'relative'
    m.appendChild(d)
    const r = m.getBoundingClientRect()
    return { x: r.left, y: r.top, width: r.width, height: r.height }
  })()`)
  if (!caixa) throw new Error('o modal nao esta aberto')
  await espera(300)
  const r = await cdp('Page.captureScreenshot', {
    format: 'png', captureBeyondViewport: false,
    clip: { ...caixa, scale: 1 },
  })
  writeFileSync(join(SAIDA, arquivo), Buffer.from(r.data, 'base64'))
  await js(`document.getElementById('faixa-print')?.remove()`)
  console.log(`  ${arquivo}  ${nota}`)
}

async function clicar(texto) {
  const ok = await js(`(() => {
    const b = [...document.querySelectorAll('button, a.ios-btn')]
      .find((x) => (x.textContent || '').trim().includes(${JSON.stringify(texto)}))
    if (!b) return false
    b.scrollIntoView({ block: 'center' }); b.click(); return true
  })()`)
  if (!ok) throw new Error(`nao achei "${texto}"`)
  await espera(1400)
}

async function escrever(rotulo, valor) {
  const ok = await js(`(() => {
    const rot = ${JSON.stringify(rotulo)}
    const alvo = [...document.querySelectorAll('.ios-modal input')].find((c) => {
      const t = ((c.closest('.ios-form-row') || c.parentElement)?.textContent || '').trim()
      return t.startsWith(rot)
    })
    if (!alvo) return false
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(alvo, ${JSON.stringify(valor)})
    alvo.dispatchEvent(new Event('input', { bubbles: true }))
    alvo.scrollIntoView({ block: 'center' })
    return true
  })()`)
  if (!ok) throw new Error(`nao achei o campo "${rotulo}"`)
  await espera(700)
}

/**
 * O aviso que fica COLADO no campo — vazio quando nao ha aviso nenhum.
 *
 * Ancorado na linha do campo (o irmao seguinte do `.ios-form-row` do
 * Telefone), e nao em "qualquer div vermelha do modal": a primeira versao
 * procurava no modal inteiro e enxergava o aviso do SALVAR anterior, entao
 * "o aviso sumiu" ficaria verde ou vermelho pelo motivo errado. Guarda tem
 * que medir o lugar certo — ver memory/guarda-so-ve-onde-voce-aponta.
 */
async function avisoDoCampo(rotulo = 'Telefone') {
  return js(`(() => {
    const linha = [...document.querySelectorAll('.ios-modal .ios-form-row')]
      .find((l) => (l.textContent || '').trim().startsWith(ROTULO))
    const seguinte = linha && linha.nextElementSibling
    if (!seguinte || seguinte.classList.contains('ios-form-row')) return ''
    return (seguinte.textContent || '').trim()
  })()`.replace('ROTULO', JSON.stringify(rotulo)))
}

const falhas = []
function conferir(afirmacao, ok) {
  console.log(`  ${ok ? 'ok    ' : 'FALHOU'} ${afirmacao}`)
  if (!ok) falhas.push(afirmacao)
}

await abrirChrome()
await ir(`${BASE}/login`)
await entrar()
await ir(`${BASE}/leads`)

console.log('\n— o celular sem o nono digito')
await clicar('+ Novo Lead')
await escrever('Nome', 'PROVA DO NONO DIGITO')
await escrever('Telefone', '4499980053')
const avisoRuim = await avisoDoCampo()
conferir('o campo avisa que falta o 9', /nove d/i.test(avisoRuim))
await printDoModal('falta-o-9', 'digitado (44) 9998-0053 — dez digitos')

console.log('\n— o Salvar nao passa, e o motivo fica DENTRO do modal')
await clicar('Salvar')
const erroNoModal = await js(`(() => {
  const m = document.querySelector('.ios-modal')
  if (!m) return ''
  return (m.innerText.split('\\n').find((l) => /^Telefone:/.test(l.trim())) || '').trim()
})()`)
conferir('o modal continua aberto com o motivo visivel', !!erroNoModal)
await printDoModal('salvar-recusado', 'Salvar recusado, com o motivo no modal')

console.log('\n— com o 9, o aviso some')
await escrever('Telefone', '44999980053')
const avisoBom = await avisoDoCampo()
conferir('o aviso some quando o numero fecha', avisoBom === '')
await printDoModal('com-o-9', 'digitado (44) 99998-0053 — onze digitos')

await clicar('Cancelar')
console.log(`\n${falhas.length ? `FALHAS: ${falhas.length}` : 'tudo conferido'}`)
await cdp('Browser.close').catch(() => {})
process.exit(falhas.length ? 1 : 0)
