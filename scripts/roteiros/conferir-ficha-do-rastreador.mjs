#!/usr/bin/env node
/**
 * A FICHA DO RASTREADOR, CONFERIDA NA TELA.
 *
 * Pedido do dono em 09/10/2026: "trocar o botao editar por um botao ver, nesse
 * botao que abrir adicionar opção de editar".
 *
 * Sao TRES coisas, e cada uma falha de um jeito diferente:
 *
 *   · nenhum cartao mostra mais o lapis   — senao a troca nao chegou na tela
 *   · o olho abre a FICHA, com o aparelho — senao abriu o quadro de outro
 *   · a ficha tem "Editar", e ele ABRE o formulario do MESMO rastreador
 *
 * A terceira e a que importa, e e a que quase deu errado: as fichas antigas
 * chegavam ao formulario clicando no lapis do cartao pelo DOM, e aqui o lapis
 * deixou de existir. Um "Editar" que nao abre nada seria perda de funcao com
 * cara de faxina — e varredura de codigo nao ve isso
 * ([[varredura-de-codigo-nao-ve-a-tela]]).
 *
 * Clique de MOUSE, nunca `.click()` ([[clique-sintetico-nao-abre-o-cartao]]).
 *
 *   SENHA=... node scripts/roteiros/conferir-ficha-do-rastreador.mjs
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
const PORTA = 9373
const AQUI = import.meta.dirname
const PERFIL = join(AQUI, 'perfil-ficha-rastreador')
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

async function clicarNoElemento(expressao) {
  const alvo = await js(`(() => {
    const el = ${expressao}
    if (!el) return null
    el.scrollIntoView({ block: 'center' })
    const r = el.getBoundingClientRect()
    if (!r.width || !r.height) return null
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
  })()`)
  if (!alvo) return false
  for (const type of ['mousePressed', 'mouseReleased']) {
    await cdp('Input.dispatchMouseEvent', { type, x: alvo.x, y: alvo.y, button: 'left', clickCount: 1 })
  }
  return true
}

async function print(arquivo, nota) {
  await js(`(() => {
    document.getElementById('faixa-print')?.remove()
    const d = document.createElement('div')
    d.id = 'faixa-print'
    d.style.cssText = 'position:fixed;z-index:2147483647;left:0;right:0;bottom:0;background:#0b0b0f;color:#fff;font:600 12px/1.4 "Segoe UI",system-ui,sans-serif;padding:6px 12px;display:flex;justify-content:space-between;gap:10px'
    d.innerHTML = ${JSON.stringify(`<span>painel.rastor.com.br/devices</span><span style="color:#8e8e93">${nota}</span>`)}
    document.body.appendChild(d)
    return true
  })()`)
  await espera(300)
  const r = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  writeFileSync(join(SAIDA, arquivo), Buffer.from(r.data, 'base64'))
  await js(`document.getElementById('faixa-print')?.remove()`)
  console.log(`  ${arquivo}  ${nota}`)
}

/* O quadro de cima. Clique por texto no documento INTEIRO ja pegou o botao do
   cartao de tras e agiu no registro errado ([[selecao-fora-do-modal-age-na-tela-de-tras]]). */
const MODAL = `([...document.querySelectorAll('.ios-modal')].pop())`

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

    await ir(`${BASE}/devices`)

    /* O LAPIS SUMIU? Procura o emoji, e nao um seletor de classe: e o emoji
       que a pessoa ve. `data-editar` tambem some junto, e e o que as fichas
       antigas usavam — conferir os dois separa "escondi o botao" de "tirei a
       porta". */
    const cartoes = await js(`(() => {
      const cs = [...document.querySelectorAll('.ios-card')]
        .filter((c) => c.querySelector('.crud-action-btn'))
      return {
        total: cs.length,
        com_lapis: cs.filter((c) => [...c.querySelectorAll('button')]
          .some((b) => (b.textContent || '').includes('✏️'))).length,
        com_data_editar: document.querySelectorAll('[data-editar]').length,
        botoes: cs.slice(0, 3).map((c) => [...c.querySelectorAll('button')]
          .map((b) => (b.getAttribute('title') || b.textContent || '').trim()).join(' | ')),
      }
    })()`)
    console.log(`  ${cartoes.total} cartao(oes); com lapis: ${cartoes.com_lapis}; [data-editar]: ${cartoes.com_data_editar}`)
    for (const b of cartoes.botoes) console.log(`    [${b}]`)
    await print('rastreador-1-cartao-com-olho.png', 'o pe do cartao: Ver e Excluir')
    if (!cartoes.total) throw new Error('nenhum cartao de rastreador na tela')
    if (cartoes.com_lapis) throw new Error(`${cartoes.com_lapis} cartao(oes) ainda mostram o lapis`)

    // O IMEI do primeiro cartao, para conferir que a ficha e DELE.
    const imeiDoCartao = await js(`(() => {
      const c = [...document.querySelectorAll('.ios-card')].find((x) => x.querySelector('.crud-action-btn'))
      return (c?.textContent || '').match(/\\d{15}/)?.[0] || null
    })()`)
    console.log(`  primeiro cartao: IMEI ${imeiDoCartao}`)

    const abriu = await clicarNoElemento(`(() => {
      const c = [...document.querySelectorAll('.ios-card')].find((x) => x.querySelector('.crud-action-btn'))
      return c ? c.querySelector('button[title="Ver a ficha do rastreador"]') : null
    })()`)
    if (!abriu) throw new Error('nao achei o botao de ver no cartao')
    // A ficha busca `GET /devices/:id`: chip e montagem chegam depois do quadro.
    await espera(2500)

    const ficha = await js(`(() => {
      const m = ${MODAL}
      if (!m) return null
      const t = m.innerText
      const editar = [...m.querySelectorAll('button')]
        .find((b) => /^Editar$/.test((b.textContent || '').trim()))
      const r = editar?.getBoundingClientRect()
      return {
        titulo: m.querySelector('h2')?.textContent?.trim(),
        imei: t.match(/\\d{15}/)?.[0] || null,
        diz_chip: /CHIP/.test(t),
        diz_onde: /montado em|Não está montado/.test(t),
        tem_editar: !!editar,
        editar_px: r ? [Math.round(r.width), Math.round(r.height)] : null,
        campos_editaveis: m.querySelectorAll('input, select, textarea').length,
      }
    })()`)
    if (!ficha) throw new Error('o botao de ver nao abriu quadro nenhum')
    console.log('  ficha:', JSON.stringify(ficha))
    await print('rastreador-2-ficha-de-leitura.png', 'a ficha: onde esta, chip, especificação')

    if (ficha.titulo !== 'Rastreador') throw new Error(`o quadro aberto e "${ficha.titulo}"`)
    if (imeiDoCartao && ficha.imei !== imeiDoCartao) {
      throw new Error(`a ficha e do ${ficha.imei}, e nao do ${imeiDoCartao} do cartao clicado`)
    }
    // LEITURA quer dizer sem campo para digitar. Um `input` aqui seria o
    // formulario de edicao com outro nome.
    if (ficha.campos_editaveis > 0) {
      throw new Error(`a ficha de LEITURA tem ${ficha.campos_editaveis} campo(s) editavel(eis)`)
    }
    if (!ficha.diz_onde) throw new Error('a ficha nao diz onde o rastreador esta montado')
    if (!ficha.diz_chip) throw new Error('a ficha nao tem a seção do chip')
    if (!ficha.tem_editar) throw new Error('a ficha abriu SEM "Editar"')
    if (ficha.editar_px[0] < 40 || ficha.editar_px[1] < 20) {
      throw new Error(`o "Editar" mede ${ficha.editar_px.join('x')}px`)
    }

    /* A TERCEIRA PERGUNTA: o Editar abre o formulario, e do MESMO aparelho?
       Botao que existe e nao faz nada seria perda de funcao com cara de
       faxina — e e exatamente o risco desta mudanca, porque a porta para o
       formulario deixou de ser o lapis do cartao. */
    await clicarNoElemento(`(() => {
      const m = ${MODAL}
      return m ? [...m.querySelectorAll('button')].find((b) => /^Editar$/.test((b.textContent || '').trim())) : null
    })()`)
    await espera(1800)

    const form = await js(`(() => {
      const m = ${MODAL}
      if (!m) return null
      return {
        titulo: m.querySelector('h2')?.textContent?.trim(),
        imei_no_campo: [...m.querySelectorAll('input')].map((i) => i.value).find((v) => /^\\d{15}$/.test(v)) || null,
        campos: m.querySelectorAll('input, select, textarea').length,
        tem_salvar: [...m.querySelectorAll('button')].some((b) => /Salvar/.test((b.textContent || '').trim())),
      }
    })()`)
    console.log('  formulario:', JSON.stringify(form))
    await print('rastreador-3-editar-do-mesmo.png', 'o Editar da ficha abre o cadastro do mesmo IMEI')

    if (!form || form.titulo !== 'Editar') throw new Error(`o "Editar" da ficha abriu "${form?.titulo}"`)
    if (!form.tem_salvar || form.campos < 5) {
      throw new Error('o formulario abriu sem campos ou sem Salvar: ' + JSON.stringify(form))
    }
    if (imeiDoCartao && form.imei_no_campo !== imeiDoCartao) {
      throw new Error(`o formulario abriu o ${form.imei_no_campo}, e nao o ${imeiDoCartao}`)
    }

    console.log('\nOK — o lapis saiu, o olho abre a ficha, e o Editar dela abre o cadastro certo.')
  } finally {
    try { ws?.close() } catch { /* ja fechou */ }
    proc.kill()
  }
}

main().catch((e) => { console.error('\nFALHOU:', e.message); process.exitCode = 1 })
