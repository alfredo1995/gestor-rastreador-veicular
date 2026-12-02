#!/usr/bin/env node
/**
 * AS FICHAS DE CHIP E DE VEICULO, CONFERIDAS NA TELA.
 *
 * Pedido do dono em 09/10/2026: "fazer o mesmo nas telas de chips e veiculos",
 * depois de Rastreadores — e, sobre os icones, "em chip o icone pra ver pode
 * ser um chip, em veiculo o icone pra ver pode ser um carro de frente".
 *
 * Mede, em cada uma das duas telas:
 *
 *   · o lapis saiu do cartao
 *   · o botao de ver tem DESENHO (um `<svg>`), e nao emoji nem letra — o
 *     pedido foi de icone especifico, e `title` certo com desenho errado passa
 *     despercebido em varredura de codigo
 *   · ele abre a ficha DAQUELE registro, em leitura (zero campo editavel)
 *   · a ficha tem "Editar", e ele abre o formulario do MESMO registro
 *
 * A ultima e a que importa: em Chips a porta para o formulario deixou de ser o
 * lapis do cartao, entao um "Editar" que nao abre nada seria perda de funcao
 * com cara de faxina.
 *
 * Clique de MOUSE, nunca `.click()` ([[clique-sintetico-nao-abre-o-cartao]]),
 * e sempre preso ao `.ios-modal` de cima
 * ([[selecao-fora-do-modal-age-na-tela-de-tras]]).
 *
 *   SENHA=... node scripts/roteiros/conferir-fichas-de-chip-e-veiculo.mjs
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
const PORTA = 9375
const AQUI = import.meta.dirname
const PERFIL = join(AQUI, 'perfil-ficha-chip-veiculo')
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

async function print(arquivo, caminho, nota) {
  await js(`(() => {
    document.getElementById('faixa-print')?.remove()
    const d = document.createElement('div')
    d.id = 'faixa-print'
    d.style.cssText = 'position:fixed;z-index:2147483647;left:0;right:0;bottom:0;background:#0b0b0f;color:#fff;font:600 12px/1.4 "Segoe UI",system-ui,sans-serif;padding:6px 12px;display:flex;justify-content:space-between;gap:10px'
    d.innerHTML = ${JSON.stringify('<span>painel.rastor.com.br')}+${JSON.stringify(caminho)}+'</span><span style="color:#8e8e93">'+${JSON.stringify(nota)}+'</span>'
    document.body.appendChild(d)
    return true
  })()`)
  await espera(300)
  const r = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  writeFileSync(join(SAIDA, arquivo), Buffer.from(r.data, 'base64'))
  await js(`document.getElementById('faixa-print')?.remove()`)
  console.log(`  ${arquivo}  ${nota}`)
}

const MODAL = `([...document.querySelectorAll('.ios-modal')].pop())`

/**
 * Uma tela inteira: lista → ficha → formulario.
 *
 * `padrao` e a forma do numero que identifica o registro — o ICCID do chip, a
 * placa do veiculo. O mesmo padrao e procurado no TEXTO do cartao clicado e no
 * do quadro aberto, e e o que prova que a ficha e daquele cartao e nao a do
 * primeiro da lista. Vai como string, e nao como expressao pronta: a procura
 * acontece em dois escopos diferentes (o cartao, depois o modal), e expressao
 * escrita para um deles nao sobrevive ao outro.
 */
async function conferirTela({ caminho, nome, tituloDoVer, tituloDaFicha, padrao, prefixo }) {
  console.log(`\n── ${nome} ──`)
  await ir(`${BASE}${caminho}`)

  const cartoes = await js(`(() => {
    const cs = [...document.querySelectorAll('.ios-card')]
      .filter((c) => c.querySelector('button[title=${JSON.stringify(tituloDoVer)}]'))
    const primeiro = cs[0]
    const ver = primeiro?.querySelector('button[title=${JSON.stringify(tituloDoVer)}]')
    return {
      total: cs.length,
      com_lapis: cs.filter((c) => [...c.querySelectorAll('button')]
        .some((b) => (b.textContent || '').includes('✏️'))).length,
      data_editar: document.querySelectorAll('[data-editar]').length,
      // O botao de ver tem DESENHO? Um title certo com emoji dentro passaria
      // por qualquer varredura de codigo e desmentiria o pedido.
      ver_tem_svg: !!ver?.querySelector('svg'),
      ver_texto: (ver?.textContent || '').trim(),
      identidade: ((primeiro?.innerText || '').match(new RegExp(${JSON.stringify(padrao)})) || [])[0] || null,
      botoes: cs.slice(0, 2).map((c) => [...c.querySelectorAll('button')]
        .map((b) => (b.getAttribute('title') || b.textContent || '').trim()).join(' | ')),
    }
  })()`)
  console.log(`  ${cartoes.total} cartao(oes); com lapis: ${cartoes.com_lapis}; [data-editar]: ${cartoes.data_editar}`)
  for (const b of cartoes.botoes) console.log(`    [${b}]`)
  console.log(`  primeiro cartao: ${cartoes.identidade}`)
  await print(`${prefixo}-1-cartao.png`, caminho, 'o pe do cartao, sem o lápis')

  if (!cartoes.total) throw new Error(`nenhum cartao em ${nome}`)
  if (cartoes.com_lapis) throw new Error(`${cartoes.com_lapis} cartao(oes) ainda mostram o lapis em ${nome}`)
  if (!cartoes.ver_tem_svg) {
    throw new Error(`o botao de ver de ${nome} nao tem desenho (texto: "${cartoes.ver_texto}")`)
  }
  /* SEM identidade, o resto deste roteiro nao compara nada — e e o passo que
     prova que a ficha aberta e a do cartao clicado. Falhar aqui, alto, em vez
     de deixar as comparacoes abaixo passarem por cima de um `null`. */
  if (!cartoes.identidade) {
    throw new Error(`nao achei ${padrao} no primeiro cartao de ${nome}: sem isso nada e comparado`)
  }

  const abriu = await clicarNoElemento(`(() => {
    const c = [...document.querySelectorAll('.ios-card')]
      .find((x) => x.querySelector('button[title=${JSON.stringify(tituloDoVer)}]'))
    return c ? c.querySelector('button[title=${JSON.stringify(tituloDoVer)}]') : null
  })()`)
  if (!abriu) throw new Error(`nao achei o botao de ver em ${nome}`)
  await espera(2500)

  const ficha = await js(`(() => {
    const m = ${MODAL}
    if (!m) return null
    const editar = [...m.querySelectorAll('button')]
      .find((b) => /^Editar$/.test((b.textContent || '').trim()))
    const r = editar?.getBoundingClientRect()
    return {
      titulo: m.querySelector('h2')?.textContent?.trim(),
      identidade: ((m.innerText || '').match(new RegExp(${JSON.stringify(padrao)})) || [])[0] || null,
      tem_editar: !!editar,
      editar_px: r ? [Math.round(r.width), Math.round(r.height)] : null,
      campos_editaveis: m.querySelectorAll('input, select, textarea').length,
      texto: m.innerText.slice(0, 400),
    }
  })()`)
  if (!ficha) throw new Error(`o botao de ver de ${nome} nao abriu quadro nenhum`)
  console.log(`  ficha: ${ficha.titulo} · ${ficha.identidade} · editar ${ficha.editar_px} · campos ${ficha.campos_editaveis}`)
  await print(`${prefixo}-2-ficha.png`, caminho, 'a ficha, em leitura')

  if (tituloDaFicha && ficha.titulo !== tituloDaFicha) {
    throw new Error(`o quadro de ${nome} abriu como "${ficha.titulo}"`)
  }
  if (ficha.identidade !== cartoes.identidade) {
    throw new Error(`a ficha e de ${ficha.identidade}, e o cartao clicado era ${cartoes.identidade}`)
  }
  // LEITURA quer dizer sem campo para digitar: um `input` aqui seria o
  // formulario de edicao com outro nome.
  if (ficha.campos_editaveis > 0) {
    throw new Error(`a ficha de ${nome} tem ${ficha.campos_editaveis} campo(s) editavel(eis)`)
  }
  if (!ficha.tem_editar) throw new Error(`a ficha de ${nome} abriu SEM "Editar"`)
  if (ficha.editar_px[0] < 40 || ficha.editar_px[1] < 20) {
    throw new Error(`o "Editar" de ${nome} mede ${ficha.editar_px.join('x')}px`)
  }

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
      valores: [...m.querySelectorAll('input')].map((i) => i.value).filter(Boolean).slice(0, 8),
      campos: m.querySelectorAll('input, select, textarea').length,
      tem_salvar: [...m.querySelectorAll('button')].some((b) => /Salvar/.test((b.textContent || '').trim())),
    }
  })()`)
  console.log(`  formulario: ${form?.titulo} · ${form?.campos} campos · salvar ${form?.tem_salvar}`)
  await print(`${prefixo}-3-editar.png`, caminho, 'o Editar da ficha abre o cadastro do mesmo registro')

  if (!form?.tem_salvar || form.campos < 4) {
    throw new Error(`o Editar de ${nome} nao abriu o formulario: ${JSON.stringify(form)}`)
  }
  if (!form.valores.some((v) => v === cartoes.identidade)) {
    throw new Error(`o formulario de ${nome} nao traz ${cartoes.identidade}: ${JSON.stringify(form.valores)}`)
  }
  console.log(`  OK — ${nome}`)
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

    await conferirTela({
      caminho: '/chips', nome: 'Chips', prefixo: 'chip',
      tituloDoVer: 'Ver a ficha do chip', tituloDaFicha: 'Chip',
      // O ICCID: 18 a 20 digitos seguidos.
      //
      // `\\b` com DUAS barras, e isto nao e preciosismo: numa string JS, '\b'
      // e o caractere BACKSPACE (0x08), nao a borda de palavra. O regex passa a
      // procurar um byte de controle que nenhuma tela tem, devolve `null`, e a
      // comparacao "a ficha e a do cartao clicado" fica verde sem comparar
      // nada — foi assim na primeira versao deste script.
      padrao: '\\b\\d{18,20}\\b',
    })

    await conferirTela({
      caminho: '/vehicles', nome: 'Veículos', prefixo: 'veiculo',
      tituloDoVer: 'Ver a ficha do veículo', tituloDaFicha: null,
      // A placa, nos dois formatos: ABC1234 e o Mercosul ABC1D23.
      padrao: '\\b[A-Z]{3}\\d[A-Z0-9]\\d{2}\\b',
    })

    console.log('\nOK — as duas telas: lapis fora, icone proprio, ficha em leitura e Editar que abre o certo.')
  } finally {
    try { ws?.close() } catch { /* ja fechou */ }
    proc.kill()
  }
}

main().catch((e) => { console.error('\nFALHOU:', e.message); process.exitCode = 1 })
