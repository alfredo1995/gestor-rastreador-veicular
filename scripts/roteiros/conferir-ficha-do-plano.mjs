#!/usr/bin/env node
/**
 * A FICHA DO PLANO DA PLATAFORMA, CONFERIDA NA TELA.
 *
 * Pedido do dono em 09/10/2026: "remover o botao de editar do plano, troca o
 * icone de olho pelo icone de plano da plataforma no botao ver que possui a
 * opcao editar".
 *
 * Sao QUATRO perguntas, e cada uma falha de um jeito diferente:
 *
 *   · nenhum cartao mostra mais o lapis      — senao a troca nao chegou na tela
 *   · o botao azul desenha a PILHA, nao o olho — senao trocou so o `title`
 *   · ele abre a ficha DAQUELE plano          — senao abriu o quadro de outro
 *   · a ficha tem "Editar", e ele ABRE o formulario do MESMO plano
 *
 * A quarta e a que importa, e e a que quase deu errado: com o lapis fora do
 * cartao, a ficha virou a UNICA porta do formulario. Um "Editar" que nao abre
 * nada seria perda de funcao com cara de faxina — e varredura de codigo nao ve
 * isso ([[varredura-de-codigo-nao-ve-a-tela]]).
 *
 * A segunda tambem merece explicacao: o icone e conferido pelo `d` do `path`,
 * e nao por "tem um svg". Trocar o `title` e esquecer o desenho deixaria a
 * tela igualzinha a de antes com o roteiro verde — foi assim que o olho
 * sobreviveu a tres correcoes em `components/`
 * ([[guarda-so-ve-onde-voce-aponta]]).
 *
 * Clique de MOUSE, nunca `.click()` ([[clique-sintetico-nao-abre-o-cartao]]).
 *
 *   SENHA=... node scripts/roteiros/conferir-ficha-do-plano.mjs
 */
import { spawn } from 'node:child_process'
import { writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const BASE = 'https://painel.rastor.com.br'
const EMAIL = process.env.EMAIL || 'super@rastor.com.br'
const SENHA = process.env.SENHA
if (!SENHA) { console.error('falta SENHA'); process.exit(1) }

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORTA = 9374
const AQUI = import.meta.dirname
const PERFIL = join(AQUI, 'perfil-ficha-plano')
const SAIDA = join(homedir(), 'Downloads')
const LARGURA = 1440
const ALTURA = 900

/* O desenho que o botao azul tem que carregar: a MESMA pilha de camadas do
   item "Planos" no menu (`Sidebar.jsx`, caso `planos-plataforma`). Comparar a
   primeira aresta ja distingue do olho, que e uma amendoa com um circulo. */
const PILHA = 'M12 3l9 4.5-9 4.5-9-4.5L12 3z'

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
    d.innerHTML = ${JSON.stringify(`<span>painel.rastor.com.br/admin/platform-plans</span><span style="color:#8e8e93">${nota}</span>`)}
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
   cartao de tras e agiu no registro errado. */
const MODAL = `([...document.querySelectorAll('.ios-modal')].pop())`

/* O cartao de plano nao usa `.ios-card`: e um `div` solto com o pe de botoes.
   Ancorar no PE (o bloco que tem o botao de excluir) acha os mesmos cartoes
   sem depender da classe. */
const CARTOES = `([...document.querySelectorAll('button[title="Excluir"]')]
  .map((b) => b.closest('div[style]')?.parentElement).filter(Boolean))`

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

    await ir(`${BASE}/admin/platform-plans`)

    /* O LAPIS SUMIU? Procura o emoji, e nao um seletor de classe: e o emoji
       que a pessoa ve. E o OLHO, idem — ele saiu do cartao junto. */
    const cartoes = await js(`(() => {
      const cs = ${CARTOES}
      const botoes = (c) => [...c.querySelectorAll('button')]
      return {
        total: cs.length,
        com_lapis: cs.filter((c) => botoes(c).some((b) => (b.textContent || '').includes('✏️'))).length,
        com_olho: cs.filter((c) => botoes(c).some((b) =>
          [...b.querySelectorAll('circle')].some((o) => o.getAttribute('r') === '3.1'))).length,
        com_pilha: cs.filter((c) => botoes(c).some((b) =>
          [...b.querySelectorAll('path')].some((p) => p.getAttribute('d') === ${JSON.stringify(PILHA)}))).length,
        titulos: cs.slice(0, 3).map((c) => botoes(c).map((b) => (b.getAttribute('title') || b.textContent || '').trim()).join(' | ')),
      }
    })()`)
    console.log(`  ${cartoes.total} cartao(oes); lapis: ${cartoes.com_lapis}; olho: ${cartoes.com_olho}; pilha: ${cartoes.com_pilha}`)
    for (const t of cartoes.titulos) console.log(`    [${t}]`)
    await print('plano-1-cartao-com-pilha.png', 'o pé do cartão: Ver (ícone de plano) e Excluir')

    if (!cartoes.total) throw new Error('nenhum cartao de plano na tela')
    if (cartoes.com_lapis) throw new Error(`${cartoes.com_lapis} cartao(oes) ainda mostram o lapis`)
    if (cartoes.com_olho) throw new Error(`${cartoes.com_olho} cartao(oes) ainda desenham o OLHO`)
    if (cartoes.com_pilha !== cartoes.total) {
      throw new Error(`so ${cartoes.com_pilha} de ${cartoes.total} cartoes desenham a pilha de camadas`)
    }

    // O nome do primeiro cartao, para conferir que a ficha e DELE.
    const nomeDoCartao = await js(`(() => {
      const c = ${CARTOES}[0]
      return c?.querySelector('h3, h4, strong, div')?.textContent?.trim()?.slice(0, 60) || null
    })()`)
    console.log(`  primeiro cartao: ${nomeDoCartao}`)

    const abriu = await clicarNoElemento(`(() => {
      const c = ${CARTOES}[0]
      return c ? c.querySelector('button[title^="Ver a ficha deste plano"]') : null
    })()`)
    if (!abriu) throw new Error('nao achei o botao de ver no cartao')
    // A ficha busca `GET /admin/platform-plans/:id`: as empresas chegam depois.
    await espera(2500)

    const ficha = await js(`(() => {
      const m = ${MODAL}
      if (!m) return null
      const editar = [...m.querySelectorAll('button')]
        .find((b) => /^Editar$/.test((b.textContent || '').trim()))
      const r = editar?.getBoundingClientRect()
      return {
        titulo: m.querySelector('h2')?.textContent?.trim(),
        tem_editar: !!editar,
        editar_px: r ? [Math.round(r.width), Math.round(r.height)] : null,
        campos_editaveis: m.querySelectorAll('input, select, textarea').length,
      }
    })()`)
    if (!ficha) throw new Error('o botao de ver nao abriu quadro nenhum')
    console.log('  ficha:', JSON.stringify(ficha))
    await print('plano-2-ficha-de-leitura.png', 'a ficha do plano, aberta pelo botão azul')

    if (nomeDoCartao && ficha.titulo !== nomeDoCartao) {
      throw new Error(`a ficha e de "${ficha.titulo}", e nao de "${nomeDoCartao}" do cartao clicado`)
    }
    // LEITURA quer dizer sem campo para digitar. Um `input` aqui seria o
    // formulario de edicao com outro nome.
    if (ficha.campos_editaveis > 0) {
      throw new Error(`a ficha de LEITURA tem ${ficha.campos_editaveis} campo(s) editavel(eis)`)
    }
    if (!ficha.tem_editar) throw new Error('a ficha abriu SEM "Editar"')
    if (ficha.editar_px[0] < 40 || ficha.editar_px[1] < 20) {
      throw new Error(`o "Editar" mede ${ficha.editar_px.join('x')}px`)
    }

    /* A QUARTA PERGUNTA: o Editar abre o formulario, e do MESMO plano? Com o
       lapis fora do cartao, esta e a unica porta que sobrou — se ela nao
       abrir, a tela perdeu a edicao inteira. */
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
        nome_no_campo: [...m.querySelectorAll('input')].map((i) => i.value).find((v) => v && v.length > 3) || null,
        campos: m.querySelectorAll('input, select, textarea').length,
        tem_salvar: [...m.querySelectorAll('button')].some((b) => /Salvar/.test((b.textContent || '').trim())),
      }
    })()`)
    console.log('  formulario:', JSON.stringify(form))
    await print('plano-3-editar-do-mesmo.png', 'o Editar da ficha abre o cadastro do mesmo plano')

    if (!form || !/Editar/.test(form.titulo || '')) throw new Error(`o "Editar" da ficha abriu "${form?.titulo}"`)
    if (!form.tem_salvar || form.campos < 5) {
      throw new Error('o formulario abriu sem campos ou sem Salvar: ' + JSON.stringify(form))
    }
    if (nomeDoCartao && form.nome_no_campo !== nomeDoCartao) {
      throw new Error(`o formulario abriu "${form.nome_no_campo}", e nao "${nomeDoCartao}"`)
    }

    console.log('\nOK — o lapis saiu, o botao azul desenha o plano, e o Editar da ficha abre o cadastro certo.')
  } finally {
    try { ws?.close() } catch { /* ja fechou */ }
    proc.kill()
  }
}

main().catch((e) => { console.error('\nFALHOU:', e.message); process.exitCode = 1 })
