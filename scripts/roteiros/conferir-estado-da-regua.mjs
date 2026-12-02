#!/usr/bin/env node
/**
 * A TELA DA REGUA DA UM VEREDICTO SO?
 *
 * Em 09/10/2026 a tela de Regua de Cobranca dizia duas coisas ao mesmo tempo
 * sobre a mesma regua: o cartao do topo trazia "RÉGUA ATIVA" em verde com o
 * nome dela, a pastilha logo abaixo dizia "(inativa)", e o botao oferecia
 * "Ligar régua". Quem abre essa tela abre para saber UMA coisa — ela esta
 * disparando? —, e saia com duas respostas opostas.
 *
 * A causa era o nome da variavel: `activeRule` era a regua ABERTA na tela, e
 * nao a ligada; a legenda foi escrita a partir do nome. Por isso esta guarda
 * nao confere o texto do cartao contra uma constante: ela le OS TRES LUGARES
 * na pagina montada e exige que concordem entre si, e com o `ativo` que a API
 * devolve. Guarda que compara a tela com uma copia do que a tela deveria
 * dizer fica verde quando as duas esquecem a mesma coisa.
 *
 * So-leitura: nao liga nem desliga regua nenhuma — ligar a regua em producao
 * dispara cobranca de verdade, e foi o que aconteceu em 30/08/2026.
 *
 * Uso:
 *   SENHA='...' node scripts/roteiros/conferir-estado-da-regua.mjs
 *   BASE=http://127.0.0.1:4173 SENHA='...' node ...   (build local, antes do deploy)
 */
import { spawn } from 'node:child_process'
import { rmSync, existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const BASE = process.env.BASE || 'https://painel.rastor.com.br'
const API = process.env.API || BASE
const EMAIL = process.env.EMAIL || 'admin.geral@rastor.com.br'
const SENHA = process.env.SENHA
if (!SENHA) { console.error('falta SENHA'); process.exit(1) }

const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORTA = Number(process.env.PORTA || 9359)
const PERFIL = join(import.meta.dirname, 'perfil-regua')
let ws, proxId = 1
const pend = new Map()
const espera = (ms) => new Promise((r) => setTimeout(r, ms))
const falhas = []

function cdp(method, params = {}) {
  const i = proxId++
  ws.send(JSON.stringify({ id: i, method, params }))
  return new Promise((ok, erro) => {
    pend.set(i, { ok, erro })
    setTimeout(() => { if (pend.has(i)) { pend.delete(i); erro(new Error('timeout ' + method)) } }, 45000)
  })
}
async function js(expression) {
  const r = await cdp('Runtime.evaluate', { expression, returnByValue: true })
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text)
  return r.result?.value
}

function conferir(titulo, condicao, detalhe) {
  console.log(`${condicao ? '  ok  ' : ' FALHA'} ${titulo}${detalhe ? `  — ${detalhe}` : ''}`)
  if (!condicao) falhas.push(titulo)
}

async function abrirChrome() {
  if (existsSync(PERFIL)) { try { rmSync(PERFIL, { recursive: true, force: true }) } catch { /* em uso */ } }
  const proc = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORTA}`, `--user-data-dir=${PERFIL}`,
    '--window-size=1366,940', '--hide-scrollbars', '--force-device-scale-factor=1', '--no-first-run',
    '--no-default-browser-check', '--disable-extensions', '--force-color-profile=srgb', 'about:blank'],
  { stdio: 'ignore' })
  for (let i = 0; i < 60; i++) {
    await espera(500)
    try {
      const alvos = await (await fetch(`http://127.0.0.1:${PORTA}/json`)).json()
      const p = alvos.find((a) => a.type === 'page')
      if (p?.webSocketDebuggerUrl) {
        ws = new WebSocket(p.webSocketDebuggerUrl)
        await new Promise((ok, e) => { ws.onopen = ok; ws.onerror = e })
        ws.onmessage = (ev) => {
          const m = JSON.parse(ev.data)
          if (m.id && pend.has(m.id)) {
            const { ok, erro } = pend.get(m.id)
            pend.delete(m.id)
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
  for (let i = 0; i < 80; i++) {
    await espera(300)
    const pronto = await js(`document.readyState === 'complete' && !/Carregando/i.test(document.body?.innerText || '')`).catch(() => false)
    if (pronto) break
  }
  await espera(2200)
}

async function main() {
  const proc = await abrirChrome()
  try {
    await cdp('Page.enable')
    await cdp('Runtime.enable')
    await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })

    const resp = await fetch(`${API}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: EMAIL, senha: SENHA }),
    })
    const login = await resp.json()
    if (!login?.data?.access_token) throw new Error('login falhou')

    // O VEREDICTO DA API — a ancora. Sem ela, esta guarda estaria comparando
    // duas copias da mesma tela, e as duas podem estar erradas juntas.
    const rRegras = await fetch(`${API}/api/dunning/rules`, {
      headers: { Authorization: `Bearer ${login.data.access_token}` },
    })
    const regras = (await rRegras.json())?.data || []
    const padrao = regras.find((r) => r.is_default) || regras[0]
    if (!padrao) throw new Error('esta empresa nao tem regua cadastrada')
    const ligadaNaApi = !!padrao.ativo
    console.log(`\nregua "${padrao.nome}": a API diz ${ligadaNaApi ? 'LIGADA' : 'DESLIGADA'}\n`)

    await ir(`${BASE}/login`)
    await js(`(() => {
      localStorage.setItem('rastor_token', ${JSON.stringify(login.data.access_token)})
      localStorage.setItem('rastor_user', ${JSON.stringify(JSON.stringify(login.data.user))})
      localStorage.setItem('rastor_instalar_dispensado_em', String(Date.now()))
      return true
    })()`)
    await ir(`${BASE}/dunning`)

    const tela = await js(`(() => {
      const texto = (e) => (e?.innerText || '').replace(/\\s+/g, ' ').trim()
      // O CARTAO, e nao o titulo da pagina. Procurar "div cujo primeiro
      // filho comeca com REGUA" achava o cabecalho "Regua de Cobranca" — e a
      // guarda media o lugar errado e passava. O que distingue o cartao e a
      // forma do rotulo dele: minusculo e em caixa alta por CSS.
      const cartao = [...document.querySelectorAll('div')].filter((d) => {
        const r = d.children[0]
        if (!r || d.children.length < 2) return false
        const e = getComputedStyle(r)
        return e.textTransform === 'uppercase' && parseFloat(e.fontSize) <= 12
      }).find((d) => /R[ÉE]GUA/i.test(texto(d.children[0])))
      const pastilha = [...document.querySelectorAll('button')]
        .find((b) => /\\((ligada|desligada|inativa|ativa)\\)/i.test(texto(b)))
      const botao = [...document.querySelectorAll('button')]
        .find((b) => /^(Ligar|Desligar) r[ée]gua$/i.test(texto(b)))
      return {
        rotulo: texto(cartao?.children[0]),
        valor: texto(cartao?.children[1]),
        apoio: texto(cartao?.children[2]),
        corDoValor: cartao?.children[1] ? getComputedStyle(cartao.children[1]).color : '',
        pastilha: texto(pastilha),
        botao: texto(botao),
      }
    })()`)

    console.log(JSON.stringify(tela, null, 2) + '\n')

    const VERDE = 'rgb(52, 199, 89)'
    const rotuloDizLigada = /LIGADA/i.test(tela.rotulo) && !/DESLIGADA/i.test(tela.rotulo)
    const pastilhaDizLigada = /\(ligada\)/i.test(tela.pastilha)
    // O botao OFERECE o contrario do estado: "Desligar regua" => esta ligada.
    const botaoDizLigada = /^Desligar/i.test(tela.botao)

    // Antes de julgar o que o cartao diz: ele foi encontrado? Guarda que nao
    // acha o alvo e mede `undefined` dá veredicto sobre o nada.
    conferir('o cartao de estado da regua existe na tela', !!tela.rotulo,
      `rotulo: "${tela.rotulo}"`)
    conferir('a pastilha da regua existe na tela', !!tela.pastilha,
      `pastilha: "${tela.pastilha}"`)
    conferir('o botao de ligar/desligar existe na tela', !!tela.botao,
      `botao: "${tela.botao}"`)
    conferir('o cartao fala de LIGADA/DESLIGADA, e nao de "ativa"',
      /LIGADA|DESLIGADA/i.test(tela.rotulo) && !/^R[ÉE]GUA ATIVA$/i.test(tela.rotulo),
      `rotulo: "${tela.rotulo}"`)
    conferir('o cartao concorda com a API', rotuloDizLigada === ligadaNaApi,
      `cartao diz ${rotuloDizLigada ? 'ligada' : 'desligada'}, API diz ${ligadaNaApi ? 'ligada' : 'desligada'}`)
    conferir('a pastilha concorda com a API', pastilhaDizLigada === ligadaNaApi,
      `pastilha: "${tela.pastilha}"`)
    conferir('o botao concorda com a API', botaoDizLigada === ligadaNaApi,
      `botao: "${tela.botao}"`)
    conferir('a cor do cartao segue o estado — verde so quando dispara',
      (tela.corDoValor === VERDE) === ligadaNaApi,
      `cor: ${tela.corDoValor}`)
    conferir('o apoio diz se dispara ou nao',
      /disparando|n[ãa]o dispara/i.test(tela.apoio), `apoio: "${tela.apoio}"`)

    const foto = await cdp('Page.captureScreenshot', { format: 'png' })
    const saida = join(homedir(), 'Downloads', 'estado-da-regua.png')
    writeFileSync(saida, Buffer.from(foto.data, 'base64'))
    console.log(`\nprint: ${saida}`)

    if (falhas.length) {
      console.error(`\n${falhas.length} falha(s): a tela nao da um veredicto so.`)
      process.exitCode = 1
    } else {
      console.log('\nos tres lugares e a API dizem a mesma coisa.')
    }
  } finally {
    try { ws?.close() } catch { /* fechado */ }
    try { proc.kill() } catch { /* morto */ }
  }
}

main().catch((e) => { console.error('\nPAROU:', e.message); process.exit(1) })
