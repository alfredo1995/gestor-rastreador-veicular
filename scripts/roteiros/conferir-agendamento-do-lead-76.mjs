#!/usr/bin/env node
/**
 * O AGENDAMENTO DO LEAD 76 MOSTRA 15:00? — conferido NA TELA.
 *
 * ─── Por que isto existe, e por que o banco nao bastava ──────────────
 *
 * O delta de 08/10 que corrigia este agendamento rodou, ficou registrado como
 * aplicado e **nao mexeu em nada** (literal de timestamp sem fuso contra coluna
 * `timestamptz`; a historia esta em
 * `prisma/sql/2026-10-09-agendamento-do-lead-76-que-o-delta-nao-alcancou-postgres.sql`).
 * O relatorio do dia afirmou que estava corrigido, e a afirmacao vinha do
 * arquivo SQL, nao do dado.
 *
 * Refeito o conserto, conferir o banco tambem nao bastaria: o defeito original
 * era exatamente **gravado certo, mostrado errado** — o instante ia correto para
 * a coluna e voltava recortado para o `datetime-local`. Quem responde "a
 * vendedora vai ver 15:00?" e a TELA. Ver [[varredura-de-codigo-nao-ve-a-tela]].
 *
 * ─── O oraculo nao esta escrito aqui ─────────────────────────────────
 *
 * A conferencia nao compara a tela com a string "16/10 15:00" digitada neste
 * arquivo — oraculo escrito a mao envelhece junto com o defeito
 * ([[guarda-entre-duas-copias-fica-verde]]). Ela faz tres perguntas:
 *
 *   1. a API devolve o instante que, em Sao Paulo, e 16/10 15:00?
 *   2. a FICHA, em leitura, mostra a HORA e nao so a data?
 *   3. o campo "Proxima Acao" do formulario mostra o MESMO instante que a API?
 *   4. o campo esta preenchido? (ISO cru no `datetime-local` abre VAZIO, e
 *      isso parece "nao salvou" — ver [[data-iso-no-input-abre-vazio]])
 *
 * A 2 e a que custou 94 agendamentos derivados sem ninguem notar; a 3 e a
 * que o banco nao responde; a 4 e a que o olho desatento perde.
 *
 * ─── SO LEITURA, e por isso pode rodar na empresa 65 ────────────────
 *
 * A 65 e DRIVE RASTREAMENTO, cliente REAL ([[nunca-testar-com-cliente-real]]).
 * Este roteiro nao cria, nao edita e nao apaga nada: abre a ficha, le e
 * fotografa. O `api()` recusa qualquer metodo que nao seja GET, para que uma
 * edicao futura neste arquivo nao consiga escrever por descuido.
 *
 *   SENHA='...' node scripts/roteiros/conferir-agendamento-do-lead-76.mjs
 *
 * Print em `Downloads/agendamento-lead-76-*.png`.
 */
import { spawn } from 'node:child_process'
import { writeFileSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const BASE = process.env.BASE || 'https://painel.rastor.com.br'
const EMAIL = process.env.EMAIL || 'driveseguros@hotmail.com'
const SENHA = process.env.SENHA
if (!SENHA) { console.error('falta SENHA'); process.exit(1) }

const TENANT = 65
const LEAD = 76
/** O que a tela TEM de mostrar, em Sao Paulo. Conferido contra a API, nunca contra si mesmo. */
const ESPERADO_SP = '2026-10-16 15:00'

const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
/** Porta propria. Repetida, ela ANEXA no Chrome de outra sessao e fotografa a
 *  tela dela sem dar erro — ver [[porta-de-cdp-repetida-fotografa-outra-sessao]]. */
const PORTA = 9391
const PERFIL = join(import.meta.dirname, 'perfil-agendamento-76')
const SAIDA = process.env.SAIDA || join(homedir(), 'Downloads')
const LARGURA = 1366
const ALTURA = 940

let ws, proxId = 1, passo = 0, token = ''
const pendentes = new Map()
const espera = (ms) => new Promise((r) => setTimeout(r, ms))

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
  await espera(2600)
}

async function api(caminho) {
  // Trava de leitura: nao ha parametro de metodo, de proposito.
  const r = await fetch(`${BASE}/api${caminho}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
  })
  const corpo = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(`${caminho} -> ${r.status} ${JSON.stringify(corpo).slice(0, 200)}`)
  return corpo
}

async function entrar() {
  const r = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: EMAIL, senha: SENHA }),
  })
  const login = await r.json()
  // O campo e `access_token`. Ler `token` manda "Bearer undefined", leva 401 em
  // tudo e o roteiro imprime zero com cara de defeito — ja aconteceu aqui.
  if (!login?.data?.access_token) throw new Error(`login falhou: ${JSON.stringify(login).slice(0, 200)}`)
  if (Number(login.data.user.tenant_id) !== TENANT) {
    throw new Error(`esperava a empresa ${TENANT}, entrei na ${login.data.user.tenant_id}`)
  }
  token = login.data.access_token
  await js(`(() => {
    localStorage.setItem('rastor_token', ${JSON.stringify(token)})
    localStorage.setItem('rastor_user', ${JSON.stringify(JSON.stringify(login.data.user))})
    localStorage.setItem('rastor_instalar_dispensado_em', String(Date.now()))
    return true
  })()`)
}

/** Um instante qualquer, visto de Sao Paulo, no formato "AAAA-MM-DD HH:MM". */
function emSaoPaulo(iso) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  const p = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(d)
  return p.replace('T', ' ').slice(0, 16)
}

async function lerLinha(rotulo) {
  return js(`(() => {
    const linha = [...document.querySelectorAll('.ios-form-row')].find((l) => {
      const r = l.querySelector('label')
      return r && (r.textContent || '').trim().replace(/\\s*\\*$/, '') === ${JSON.stringify(rotulo)}
    })
    const alvo = linha && linha.querySelector('input, textarea, select')
    return alvo ? alvo.value : null
  })()`)
}

/** Clique por TEXTO, restrito ao modal aberto.
 *
 * Varrer o documento inteiro pega o botao de um cartao atras do overlay e age
 * na linha errada — ver [[selecao-fora-do-modal-age-na-tela-de-tras]]. E o
 * clique vai por mouse de verdade: `.click()` em `div onClick` nao chega ao
 * React ([[clique-sintetico-nao-abre-o-cartao]]).
 */
async function clicar(texto) {
  const caixa = await js(`(() => {
    const modal = document.querySelector('.ios-modal, .ios-sheet, [role="dialog"]') || document.body
    const b = [...modal.querySelectorAll('button, a.ios-btn')]
      .find((x) => (x.textContent || '').trim().includes(${JSON.stringify(texto)}))
    if (!b) return null
    b.scrollIntoView({ block: 'center' })
    const r = b.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  })()`)
  if (!caixa) throw new Error(`nao achei "${texto}" dentro do quadro aberto`)
  for (const type of ['mousePressed', 'mouseReleased']) {
    await cdp('Input.dispatchMouseEvent', { type, x: caixa.x, y: caixa.y, button: 'left', clickCount: 1 })
  }
  await espera(1600)
}

async function medir(titulo, linhas) {
  await js(`(() => {
    document.getElementById('quadro-medida')?.remove()
    const d = document.createElement('div')
    d.id = 'quadro-medida'
    d.style.cssText = 'position:fixed;z-index:2147483646;left:14px;bottom:46px;width:460px;background:#0b0b0f;color:#fff;border-radius:12px;padding:12px 14px;font:13px/1.55 Consolas,ui-monospace,monospace;box-shadow:0 12px 40px rgba(0,0,0,.45)'
    d.innerHTML = '<div style="font:700 12px/1.4 \\'Segoe UI\\',system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#8e8e93;margin-bottom:8px">' + ${JSON.stringify(titulo)} + '</div>'
    for (const [rotulo, valor, estado] of ${JSON.stringify(linhas)}) {
      const cor = estado === 'mal' ? '#ff6b6b' : estado === 'bom' ? '#4ade80' : '#d7dbe3'
      d.innerHTML += '<div style="display:flex;gap:10px;justify-content:space-between;padding:3px 0">'
        + '<span style="color:#8e8e93;white-space:nowrap">' + rotulo + '</span>'
        + '<span style="color:' + cor + ';text-align:right;word-break:break-all">' + valor + '</span></div>'
    }
    document.body.appendChild(d)
    return true
  })()`)
  await espera(200)
}

async function print(nome, nota) {
  passo++
  const arquivo = `agendamento-lead-76-${String(passo).padStart(2, '0')}-${nome}.png`
  // A URL vai DENTRO da imagem: print sem endereco nao prova de onde veio.
  const url = await js('location.href')
  await js(`(() => {
    document.getElementById('faixa-print')?.remove()
    const d = document.createElement('div')
    d.id = 'faixa-print'
    d.style.cssText = 'position:fixed;z-index:2147483647;left:0;right:0;bottom:0;background:#0b0b0f;color:#fff;font:600 12px/1.4 "Segoe UI",system-ui,sans-serif;padding:6px 14px;display:flex;justify-content:space-between;gap:12px'
    d.innerHTML = ${JSON.stringify(`<span>${url} &middot; empresa ${TENANT} (DRIVE RASTREAMENTO) &middot; so leitura</span><span style="color:#8e8e93">${nota}</span>`)}
    document.body.appendChild(d)
    return true
  })()`)
  await espera(200)
  const r = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  writeFileSync(join(SAIDA, arquivo), Buffer.from(r.data, 'base64'))
  await js(`document.getElementById('faixa-print')?.remove()`)
  console.log(`  ${arquivo}  ${nota}`)
}

async function main() {
  const proc = await abrirChrome()
  let reprovou = false
  try {
    await cdp('Page.enable'); await cdp('Runtime.enable')
    await cdp('Emulation.setDeviceMetricsOverride', { width: LARGURA, height: ALTURA, deviceScaleFactor: 1, mobile: false })
    await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })

    await ir(`${BASE}/login`)
    await entrar()

    // 1. O que a API diz, que e o oraculo das comparacoes seguintes.
    const resposta = await api(`/leads/${LEAD}`)
    const lead = resposta.data || resposta
    const naApi = lead.proxima_acao
    const apiEmSp = emSaoPaulo(naApi)
    console.log(`\nAPI  lead ${LEAD} (${lead.nome})`)
    console.log(`     proxima_acao = ${naApi}`)
    console.log(`     em Sao Paulo = ${apiEmSp}`)

    if (apiEmSp !== ESPERADO_SP) {
      reprovou = true
      console.log(`  REPROVA: a API devolve ${apiEmSp}, esperado ${ESPERADO_SP}`)
    }

    // 2. A ficha, aberta pelo atalho do funil.
    //
    // A ficha mostra data E HORA desde 09/10/2026 (`instanteBr`). Ate entao
    // mostrava so a data, e a hora — exatamente o campo que derivou 3h por
    // Salvar — so existia dentro do formulario de Editar: 94 leads da empresa
    // 65 derivaram sem ninguem notar, porque a data continuava certa.
    //
    // Por isso a ficha e conferida ANTES do formulario, e a hora e EXIGIDA
    // nela: e o que o vendedor ve sem clicar em nada.
    await ir(`${BASE}/leads?abrir=${LEAD}`)
    const naFicha = await js(`(() => {
      const d = [...document.querySelectorAll('*')].find((e) =>
        (e.children.length === 0) && (e.textContent || '').trim() === 'Próxima ação')
      const caixa = d && d.parentElement
      return caixa ? (caixa.innerText || '').replace(/\\s+/g, ' ').trim() : null
    })()`)
    console.log(`
FICHA (leitura) = ${JSON.stringify(naFicha)}`)

    // A hora exigida e a que a API devolve, nao uma escrita neste arquivo.
    const horaEsperada = apiEmSp ? apiEmSp.slice(11) : null
    const fichaTemHora = Boolean(naFicha && horaEsperada && naFicha.includes(horaEsperada))
    if (!fichaTemHora) {
      reprovou = true
      console.log(`  REPROVA: a ficha nao mostra a hora ${horaEsperada} — mostra ${JSON.stringify(naFicha)}`)
    }
    await print('ficha-em-leitura', fichaTemHora
      ? `a ficha mostra data e hora: ${naFicha}`
      : 'REPROVOU: a ficha nao mostra a hora')

    // Abre o formulario SO PARA LER. Nunca aperta Salvar — ver o cabecalho.
    await clicar('Editar')
    const naTela = await lerLinha('Próxima Ação')
    console.log(`TELA Proxima Acao = ${JSON.stringify(naTela)}`)

    // Vazio e o sintoma de ISO cru entregue ao datetime-local: a tela parece
    // "nao salvou" com o dado inteiro no banco.
    if (!naTela) {
      reprovou = true
      console.log('  REPROVA: o campo abriu VAZIO — o valor nao chegou ao datetime-local')
    }

    // O campo guarda hora de parede ("2026-10-16T15:00"); a API guarda instante.
    const telaEmSp = naTela ? String(naTela).replace('T', ' ').slice(0, 16) : null
    if (telaEmSp && telaEmSp !== apiEmSp) {
      reprovou = true
      console.log(`  REPROVA: a tela mostra ${telaEmSp} e a API diz ${apiEmSp}`)
    }
    if (telaEmSp && telaEmSp !== ESPERADO_SP) {
      reprovou = true
      console.log(`  REPROVA: a tela mostra ${telaEmSp}, esperado ${ESPERADO_SP}`)
    }

    await medir(`lead ${LEAD} · ${lead.nome}`, [
      ['API (instante)', String(naApi), 'neutro'],
      ['API em Sao Paulo', String(apiEmSp), apiEmSp === ESPERADO_SP ? 'bom' : 'mal'],
      ['TELA Proxima Acao', String(naTela), telaEmSp === ESPERADO_SP ? 'bom' : 'mal'],
      ['tela = API?', telaEmSp === apiEmSp ? 'sim' : 'NAO', telaEmSp === apiEmSp ? 'bom' : 'mal'],
      ['esperado', ESPERADO_SP, 'neutro'],
    ])
    // O campo tem de APARECER no print. Painel de medicao sozinho prova o que
    // o script leu, nao o que a pessoa ve — e foi a tela que desmentiu a
    // varredura em [[varredura-de-codigo-nao-ve-a-tela]].
    const enquadrou = await js(`(() => {
      const linha = [...document.querySelectorAll('.ios-form-row')].find((l) => {
        const r = l.querySelector('label')
        return r && (r.textContent || '').trim() === 'Próxima Ação'
      })
      if (!linha) return false
      linha.scrollIntoView({ block: 'center' })
      linha.style.outline = '2px solid #0a84ff'
      linha.style.borderRadius = '8px'
      return true
    })()`)
    if (!enquadrou) { reprovou = true; console.log('  REPROVA: nao consegui trazer a linha para o enquadramento') }
    await espera(500)
    await print('campo-no-formulario', reprovou ? 'REPROVOU' : 'tela e API concordam em 15:00')

    console.log(reprovou ? '\nREPROVOU' : '\nPASSOU — a tela mostra 16/10 15:00, igual a API')
  } finally {
    try { ws?.close() } catch { /* ja fechado */ }
    try { proc.kill() } catch { /* ja morreu */ }
  }
  process.exit(reprovou ? 1 : 0)
}

main().catch((e) => { console.error('\nERRO:', e.message); process.exit(1) })
