#!/usr/bin/env node
/**
 * A PLANILHA DE CONTATOS ENTRA NO FUNIL — percorrido de verdade, no painel de
 * producao (empresa 66, base de teste), com a conta de VENDEDOR.
 *
 * Quinto roteiro, e o unico que comeca ANTES do primeiro lead existir: e o que
 * a empresa faz no dia em que chega: trazer a carteira que ja tinha.
 *
 * A planilha de ensaio tem OITO linhas de proposito, porque sao quatro
 * destinos diferentes e nenhum deles aparece se a planilha so tiver linha boa:
 *
 *   - as boas entram
 *   - uma e PULADA por nao ter nome
 *   - uma e PULADA por repetir um contato da propria planilha
 *   - uma e PULADA por ja estar no funil COM OUTRO NOME e o mesmo telefone —
 *     este nao foi planejado, apareceu no primeiro percurso, e e o caso que
 *     mais parece defeito quando nada o explica
 *   - uma e RECUSADA, com o numero da linha e o motivo (estagio que so existia
 *     no sistema antigo)
 *
 * E ela carrega uma coluna que o RASTOR nao conhece (`Cod. antigo`, o id do
 * CRM velho), para mostrar a conferencia dizendo que vai IGNORAR — coluna
 * ignorada nao da erro em lugar nenhum, e o lead entra sem telefone.
 *
 * Ele ESCREVE no banco: cria leads na empresa de teste. So contra a 66.
 *
 * Uso:  SENHA=... node percorrer-importacao.mjs
 */
import { spawn } from 'node:child_process'
import { writeFileSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const BASE = 'https://painel.rastor.com.br'
const EMAIL = process.env.EMAIL || 'vendedor.geral@rastor.com.br'
const SENHA = process.env.SENHA
const PLANILHA = process.env.PLANILHA
/** O lead que o ato 4 abre — tem de ser um dos que a planilha traz. */
const LEAD = process.env.LEAD || 'FRIGORIFICO DOIS PINHEIROS'
/** O que digitar na busca para achar esse lead no quadro. */
const BUSCA = process.env.BUSCA || 'DOIS PINHEIROS'
if (!SENHA) { console.error('falta SENHA'); process.exit(1) }
if (!PLANILHA) { console.error('falta PLANILHA=caminho/do/arquivo.csv'); process.exit(1) }

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORTA = 9381
const AQUI = import.meta.dirname
const PERFIL = join(AQUI, 'perfil-importacao')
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

async function print(nome, nota) {
  passo++
  const arquivo = `importacao-${String(passo).padStart(2, '0')}-${nome}.png`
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

async function clicar(texto) {
  const achou = await js(`(() => {
    const b = [...document.querySelectorAll('button, a.ios-btn, label')]
      .find((x) => (x.textContent || '').trim().includes(${JSON.stringify(texto)}))
    if (!b) return false
    b.scrollIntoView({ block: 'center' })
    b.click()
    return true
  })()`)
  if (!achou) throw new Error(`nao achei "${texto}"`)
  await espera(1500)
}

/**
 * Clica um botao DENTRO da folha aberta.
 *
 * Existe porque `clicar('Importar')` achava o "Importar planilha" da PAGINA
 * ATRAS — o botao que abre a folha. O clique "funcionava", nada era importado,
 * e o print seguinte saia identico ao anterior: o roteiro parecia ter passado.
 */
async function clicarNoModal(texto) {
  const achou = await js(`(() => {
    const folha = document.querySelector('.ios-modal')
    if (!folha) return false
    const b = [...folha.querySelectorAll('button')]
      .find((x) => (x.textContent || '').trim().startsWith(${JSON.stringify(texto)}))
    if (!b) return false
    b.scrollIntoView({ block: 'center' })
    b.click()
    return true
  })()`)
  if (!achou) throw new Error(`nao achei "${texto}" na folha aberta`)
  await espera(1500)
}

/**
 * Clique de MOUSE no cartao, pelas coordenadas.
 *
 * `elemento.click()` nao abriu a ficha do lead: o cartao e um `div` com
 * `onClick`, e o clique sintetico nao chegou ao React. O mouse de verdade
 * chega — e e o que a pessoa faz. Sem isto o roteiro seguia sem erro nenhum e
 * o print saia com a tela anterior.
 */
async function clicarDeVerdade(comecaCom) {
  const caixa = await js(`(() => {
    const c = [...document.querySelectorAll('div')]
      .find((d) => (d.textContent || '').trim().startsWith(${JSON.stringify(comecaCom)}))
    if (!c) return null
    c.scrollIntoView({ block: 'center' })
    const r = c.getBoundingClientRect()
    return JSON.stringify({ x: Math.round(r.x + r.width / 2), y: Math.round(r.y + 24) })
  })()`)
  if (!caixa) throw new Error(`nao achei o cartao "${comecaCom}"`)
  const { x, y } = JSON.parse(caixa)
  for (const type of ['mousePressed', 'mouseReleased']) {
    // eslint-disable-next-line no-await-in-loop
    await cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 })
  }
  await espera(1500)
}

/**
 * Rola DENTRO do modal, nao a janela.
 *
 * A folha da importacao tem rolagem propria (`overflow-y` no corpo) para o
 * rodape com o botao ficar fixo. `window.scrollTo` nao mexe nela — a pagina
 * atras e que rola, e o print sai identico ao anterior.
 */
async function rolarNoModal(para) {
  await js(`(() => {
    const corpo = document.querySelector('.ios-modal .ios-modal-body')
    if (!corpo) return false
    corpo.scrollTop = ${para === 'fim' ? 'corpo.scrollHeight' : '0'}
    return corpo.scrollTop
  })()`)
  await espera(700)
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

/** Entrega o arquivo ao <input type=file> escondido do modal. */
async function entregarPlanilha() {
  const doc = await cdp('DOM.getDocument', { depth: -1 })
  const { nodeIds } = await cdp('DOM.querySelectorAll', {
    nodeId: doc.root.nodeId, selector: 'input[type=file]',
  })
  if (!nodeIds.length) throw new Error('nenhum campo de arquivo no modal')
  await cdp('DOM.setFileInputFiles', { nodeId: nodeIds[0], files: [PLANILHA] })
  await espera(2500)
}

async function main() {
  const proc = await abrirChrome()
  try {
    await cdp('Page.enable')
    await cdp('Runtime.enable')
    await cdp('DOM.enable')
    await cdp('Emulation.setDeviceMetricsOverride', { width: LARGURA, height: ALTURA, deviceScaleFactor: 1, mobile: false })
    // O painel segue o tema do sistema, e o de quem usa e o CLARO.
    await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })

    // ── ATO 1: o funil antes ──
    await ir(`${BASE}/login`)
    await print('login', 'quem importa e quem vende: a conta do vendedor')
    await sessao()

    await ir(`${BASE}/leads`)
    await print('funil-antes', 'o funil de hoje — e o botao ao lado do + Novo Lead')

    // ── ATO 2: a planilha ──
    await clicar('Importar planilha')
    await espera(1200)
    await print('modal-vazio', 'escolher o arquivo, ou baixar o modelo pronto')

    await entregarPlanilha()
    await rolarNoModal('inicio')
    await print('conferencia', 'cada coluna, o que vai ser ignorado e a previa')

    // ── ATO 3: importar ──
    await clicarNoModal('Importar ')
    await espera(7000)
    await rolarNoModal('inicio')
    await print('resultado', 'entraram, pulados e recusados — com o numero da linha')

    await clicarNoModal('Ver o funil')
    await espera(3000)
    await print('funil-depois', 'cada contato no estagio que a planilha dizia')

    // ── ATO 4: de quem e o lead ──
    // Pela BUSCA, e nao procurando o cartao na coluna: o nome e gravado na
    // caixa do painel e SEM acento ("AUTO PECAS SAO JORGE"), entao procurar
    // pelo texto da planilha nao achava nada — e o roteiro seguia, com o
    // print saindo igual ao anterior.
    await js(`(() => {
      const campo = [...document.querySelectorAll('input')]
        .find((c) => (c.placeholder || '').includes('Buscar por nome'))
      if (!campo) return false
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')
        .set.call(campo, ${JSON.stringify(BUSCA)})
      campo.dispatchEvent(new Event('input', { bubbles: true }))
      return true
    })()`)
    await espera(2500)
    await clicarDeVerdade(LEAD)
    await espera(2500)
    await print('lead-importado', 'a ficha: telefone, veiculo, valor e o vendedor')
    await js(`document.querySelector('.ios-modal-header button')?.click()`)
    await espera(1200)
    await ir(`${BASE}/leads`)

    // ── ATO 5: a mesma planilha de novo ──
    // O medo de quem importa e importar duas vezes. Este passo existe para
    // responder isso com a tela, e nao com uma promessa.
    await clicar('Importar planilha')
    await espera(1000)
    await entregarPlanilha()
    await clicarNoModal('Importar ')
    await espera(7000)
    await rolarNoModal('inicio')
    await print('nada-duplica', 'a MESMA planilha outra vez: nada entra duas vezes')
  } finally {
    try { ws?.close() } catch { /* ok */ }
    proc.kill()
  }
}

main().catch((e) => { console.error('FALHOU no passo ' + passo + ': ' + e.message); process.exitCode = 1 })
