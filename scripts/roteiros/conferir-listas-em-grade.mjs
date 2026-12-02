#!/usr/bin/env node
/**
 * AS LISTAS EM GRADE, CONFERIDAS NA TELA DE PRODUCAO.
 *
 * Pedido do dono, repetido pela quarta vez em tres dias (09/10/2026):
 * "transforma em card as planilhas". As telas JA tinham um cartao por
 * registro — o que ele chama de planilha e a FAIXA de largura cheia: uns
 * 1.200px por registro para mostrar quatro dados curtos, com meia tela de
 * branco a direita. Ver [[cartao-em-faixa-ainda-e-planilha]].
 *
 * Este roteiro mede, tela por tela, as tres coisas que a palavra "planilha"
 * quer dizer na boca dele — e as tres se medem sem opiniao:
 *
 *   1. GRADE: a 1.440px, mais de um cartao por linha, e cartao estreito o
 *      bastante para caberem dois (a vistoria de codigo nao ve isto).
 *   2. ACHAR: onde ha situacao, um contador que FILTRA de verdade — clicar
 *      tem de mudar a quantidade desenhada.
 *   3. CELULAR: a 430px, uma coluna so e NENHUMA rolagem lateral na pagina.
 *
 * Varredura de codigo nao ve a tela ([[varredura-de-codigo-nao-ve-a-tela]]).
 *
 *   SENHA=... node scripts/roteiros/conferir-listas-em-grade.mjs
 */
import { spawn } from 'node:child_process'
import { writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const BASE = 'https://painel.rastor.com.br'
const EMAIL = process.env.EMAIL || 'admin.geral@rastor.com.br'
const SENHA = process.env.SENHA
if (!SENHA) { console.error('falta SENHA'); process.exit(1) }

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
// Porta PROPRIA deste roteiro: porta repetida nao da erro — anexa no Chrome
// da outra sessao e fotografa a tela dela ([[porta-de-cdp-repetida-fotografa-outra-sessao]]).
const PORTA = 9372
const AQUI = import.meta.dirname
const PERFIL = join(AQUI, 'perfil-grade')
const SAIDA = join(homedir(), 'Downloads')
const LARGURA = 1440
const ALTURA = 900
const CELULAR = 430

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

async function janela(largura, altura) {
  await cdp('Emulation.setDeviceMetricsOverride', {
    width: largura, height: altura, deviceScaleFactor: 1, mobile: largura <= 600,
  })
  await espera(900)
}

async function ir(url) {
  await cdp('Page.navigate', { url })
  for (let i = 0; i < 60; i++) {
    await espera(300)
    if (await js('document.readyState === "complete"').catch(() => false)) break
  }
  await espera(2600)
}

/** Mouse de verdade: clique sintetico nao chega ao React ([[clique-sintetico-nao-abre-o-cartao]]). */
async function clicar(seletor, nome, ladoMinimo = 20) {
  const alvo = await js(`(() => {
    const el = document.querySelector(${JSON.stringify(seletor)})
    if (!el) return null
    el.scrollIntoView({ block: 'center' })
    const r = el.getBoundingClientRect()
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), largura: Math.round(r.width), altura: Math.round(r.height) }
  })()`)
  if (!alvo) throw new Error(`${nome} NAO existe na tela`)
  if (alvo.largura < ladoMinimo || alvo.altura < ladoMinimo) {
    throw new Error(`${nome} existe mas mede ${alvo.largura}x${alvo.altura}px — nao da para clicar`)
  }
  for (const type of ['mousePressed', 'mouseReleased']) {
    await cdp('Input.dispatchMouseEvent', { type, x: alvo.x, y: alvo.y, button: 'left', clickCount: 1 })
  }
  await espera(1800)
  return alvo
}

/**
 * LEVA A LISTA PARA O CAMPO DE VISAO antes de fotografar.
 *
 * Sem isto o print de NFS-e saiu mostrando o formulario de dados da
 * prefeitura: a lista vivia 900px abaixo, a medida dizia "3 por linha" e a
 * imagem nao mostrava nenhuma. Print que nao mostra o que o texto afirma nao
 * serve de prova ([[varredura-de-codigo-nao-ve-a-tela]]).
 */
async function mostrarAGrade() {
  await js(`(() => {
    const g = document.querySelector('[data-lista-em-grade]')
    if (!g) return false
    const y = g.getBoundingClientRect().top + window.scrollY - 70
    window.scrollTo({ top: Math.max(0, y) })
    return true
  })()`)
  await espera(700)
}

async function print(arquivo, caminho, nota) {
  await js(`(() => {
    document.getElementById('faixa-print')?.remove()
    const d = document.createElement('div')
    d.id = 'faixa-print'
    d.style.cssText = 'position:fixed;z-index:2147483647;left:0;right:0;bottom:0;background:#0b0b0f;color:#fff;font:600 12px/1.4 "Segoe UI",system-ui,sans-serif;padding:6px 12px;display:flex;justify-content:space-between;gap:10px'
    d.innerHTML = ${JSON.stringify(`<span>painel.rastor.com.br${caminho}</span><span style="color:#8e8e93">${nota}</span>`)}
    document.body.appendChild(d)
    return true
  })()`)
  await espera(300)
  const r = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  writeFileSync(join(SAIDA, arquivo), Buffer.from(r.data, 'base64'))
  await js(`document.getElementById('faixa-print')?.remove()`)
  console.log(`  ${arquivo}  ${nota}`)
}

/**
 * A MEDIDA DA GRADE — e a armadilha que ela evita.
 *
 * Mede os filhos de `[data-lista-em-grade]`, e nao `.ios-card`. Contando
 * cartao por classe, a primeira rodada reprovou tres telas CERTAS: o painel
 * em volta da lista tambem e um `.ios-card`, entao a "largura do cartao"
 * saia 1.096px (a da secao) e "um por linha" era o painel sozinho. Guarda que
 * aponta o que esta certo ensina a ignorar a lista.
 *
 * Conta cartoes na MESMA linha (mesmo `top`, 4px de folga) e devolve o maior
 * grupo: um por linha e exatamente a faixa reclamada; dois ou mais e grade.
 */
const MEDIR = () => `(() => {
  const grades = [...document.querySelectorAll('[data-lista-em-grade]')]
  const itens = []
  for (const g of grades) {
    for (const filho of g.children) {
      const r = filho.getBoundingClientRect()
      if (r.width > 100 && r.height > 30) itens.push(r)
    }
  }
  const pagina = Math.round(document.documentElement.clientWidth)
  const rola = document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
  if (!itens.length) return { quantos: 0, grades: grades.length, largura_da_pagina: pagina, rola_de_lado: rola }
  const linhas = new Map()
  for (const r of itens) {
    const chave = Math.round(r.top / 4)
    linhas.set(chave, (linhas.get(chave) ?? 0) + 1)
  }
  return {
    quantos: itens.length,
    grades: grades.length,
    por_linha: Math.max(...linhas.values()),
    largura_do_cartao: Math.max(...itens.map((r) => Math.round(r.width))),
    largura_da_pagina: pagina,
    rola_de_lado: rola,
  }
})()`

const reprovados = []
function conferir(condicao, mensagem) {
  if (!condicao) { reprovados.push(mensagem); console.log(`  REPROVA: ${mensagem}`) }
}

/** Uma tela: mede a grade a 1.440, fotografa, e confere o celular a 430. */
async function tela({ nome, caminho, arquivo, minimoDeCartoes = 2, depoisDeAbrir }) {
  console.log(`\n── ${nome}`)
  await janela(LARGURA, ALTURA)
  await ir(`${BASE}${caminho}`)
  if (depoisDeAbrir) await depoisDeAbrir()

  const m = await js(MEDIR())
  console.log('  ', JSON.stringify(m))
  if (m.quantos < minimoDeCartoes) {
    console.log(`  (so ${m.quantos} cartao(oes) nesta empresa — sem dado para provar a grade)`)
    await print(arquivo, caminho, `${m.quantos} cartão(ões) — sem volume para medir`)
    return m
  }
  conferir(m.por_linha >= 2, `${nome}: ${m.por_linha} cartao por linha a ${LARGURA}px — continua faixa`)
  conferir(
    m.largura_do_cartao < m.largura_da_pagina * 0.75,
    `${nome}: cartao de ${m.largura_do_cartao}px numa pagina de ${m.largura_da_pagina}px`,
  )
  await mostrarAGrade()
  await print(arquivo, caminho, `${m.por_linha} por linha · cartão de ${m.largura_do_cartao}px`)

  // O CELULAR: uma coluna, e nenhuma rolagem lateral da PAGINA.
  await janela(CELULAR, 860)
  await espera(1200)
  const c = await js(MEDIR())
  console.log('   celular:', JSON.stringify(c))
  conferir(!c.rola_de_lado, `${nome}: a pagina rola de lado a ${CELULAR}px`)
  conferir(c.por_linha === 1 || c.quantos === 0, `${nome}: ${c.por_linha} cartoes por linha a ${CELULAR}px`)
  await mostrarAGrade()
  await print(arquivo.replace('.png', '-celular.png'), caminho, `${CELULAR}px · uma coluna`)
  await janela(LARGURA, ALTURA)
  return m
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
    console.log(`logado como ${EMAIL} (empresa ${login.data.user?.tenant_id})`)

    await tela({ nome: 'Contratos — modelos', caminho: '/contracts', arquivo: 'grade-1-contratos-modelos.png' })

    // Contratos EMITIDOS: a lista e o contador que filtra.
    console.log('\n── Contratos — emitidos')
    await ir(`${BASE}/contracts`)
    await clicar('.ios-btn.ios-btn-secondary', 'o botao "Contratos emitidos"')
    const emitidos = await js(MEDIR())
    console.log('  ', JSON.stringify(emitidos))
    const contadores = await js(`(() => [...document.querySelectorAll('.status-filter-card')].map((b) => b.textContent.trim()))()`)
    console.log('  contadores:', JSON.stringify(contadores))
    conferir(contadores.length >= 3, 'Contratos emitidos: nao ha contador que filtra')
    if (emitidos.quantos >= 2) {
      conferir(emitidos.por_linha >= 2, `Contratos emitidos: ${emitidos.por_linha} por linha — continua faixa`)
    }
    await print('grade-2-contratos-emitidos.png', '/contracts', `${emitidos.por_linha ?? 0} por linha · ${contadores.length} contadores`)

    // O contador tem de FILTRAR de verdade: clicar muda a quantidade desenhada.
    const antes = await js(`document.querySelectorAll('.ios-card').length`)
    await clicar('.status-filter-card:nth-child(3)', 'o contador "Assinados"')
    const depois = await js(`document.querySelectorAll('.ios-card').length`)
    console.log(`  cartoes: ${antes} -> ${depois} ao filtrar por "Assinados"`)
    conferir(depois !== antes || antes === 0, 'Contratos emitidos: o contador nao mudou a lista ao ser clicado')
    await print('grade-3-contratos-filtro.png', '/contracts', `filtro: ${antes} → ${depois} cartões`)

    await tela({ nome: 'NFS-e', caminho: '/fiscal', arquivo: 'grade-4-fiscal.png' })
    await tela({ nome: 'SMS', caminho: '/sms', arquivo: 'grade-5-sms.png' })
    await tela({ nome: 'WhatsApp', caminho: '/whatsapp', arquivo: 'grade-6-whatsapp.png' })
    await tela({ nome: 'Reajustes', caminho: '/reajustes', arquivo: 'grade-7-reajustes.png' })
    await tela({ nome: 'Painel — faturas recentes', caminho: '/dashboard', arquivo: 'grade-8-dashboard.png' })
    await tela({
      nome: 'Info e atualizações — changelog',
      caminho: '/info-updates',
      arquivo: 'grade-9-info-updates.png',
      // O changelog nasce fechado: sem este clique a tela nao tem lista nenhuma.
      depoisDeAbrir: async () => {
        await js(`(() => {
          const b = [...document.querySelectorAll('button')].find((x) => /changelog/i.test(x.textContent))
          if (b) b.scrollIntoView({ block: 'center' })
          return !!b
        })()`)
        const alvo = await js(`(() => {
          const b = [...document.querySelectorAll('button')].find((x) => /changelog/i.test(x.textContent))
          if (!b) return null
          const r = b.getBoundingClientRect()
          return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
        })()`)
        if (alvo) {
          for (const type of ['mousePressed', 'mouseReleased']) {
            await cdp('Input.dispatchMouseEvent', { type, x: alvo.x, y: alvo.y, button: 'left', clickCount: 1 })
          }
          await espera(1200)
        }
      },
    })

    if (reprovados.length) {
      console.error(`\nREPROVADO em ${reprovados.length} ponto(s):`)
      for (const r of reprovados) console.error(`  · ${r}`)
      process.exitCode = 1
    } else {
      console.log('\nTodas as listas conferidas: grade a 1.440px, uma coluna a 430px, sem rolagem lateral.')
    }
  } finally {
    try { ws?.close() } catch { /* ja fechado */ }
    try { proc.kill() } catch { /* ja morto */ }
  }
}

main().catch((e) => { console.error('\nREPROVADO:', e.message); process.exit(1) })
