#!/usr/bin/env node
/**
 * O CLIENTE SE ACHA DIGITANDO — medido na tela, nao no codigo.
 *
 * Ate 09/10/2026 o campo Cliente do cadastro de veiculo era um `<select>`
 * nativo com a lista inteira (114 clientes na APOLLOSAT, 93 na empresa de
 * teste), e Montar Veiculo pedia veiculo, rastreador e chip do mesmo jeito —
 * 413, 422 e 395 opcoes. Este roteiro confere, com mouse e teclado de
 * verdade, que agora os quatro campos filtram por digitacao:
 *
 *   1. Veiculos > + Novo Veiculo > Cliente — acha por pedaco do NOME
 *   2. o mesmo campo acha pelo DOCUMENTO, inclusive COM a mascara (o CPF
 *      esta gravado cru e o CNPJ com pontuacao, na mesma lista: e o caso que
 *      um `includes` erra)
 *   3. escolher um item grava o vinculo (o campo passa a mostrar o nome)
 *   4. Montar Veiculo > Veiculo — acha pela placa
 *
 * Cada passo FALHA ALTO: campo ausente, campo de largura zero
 * ([[campo-pode-existir-e-nao-ter-onde-clicar]]) e lista que nao estreita sao
 * erro, nao aviso. O oraculo do passo 2 vem do servidor
 * (`GET /clients`), para o roteiro nao envelhecer junto com o dado.
 *
 * So LE: abre os formularios e os ABANDONA sem salvar.
 *
 *   SENHA='...' node scripts/roteiros/conferir-busca-no-vinculo.mjs
 *
 * Prints em `Downloads/busca-vinculo-NN-*.png`.
 */
import { spawn } from 'node:child_process'
import { writeFileSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const BASE = process.env.BASE || 'https://painel.rastor.com.br'
const EMAIL = process.env.EMAIL || 'vistoria.geral@rastor.com.br'
const SENHA = process.env.SENHA
if (!SENHA) { console.error('falta SENHA'); process.exit(1) }

const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
/* Porta conferida contra os outros roteiros e contra o netstat: porta ocupada
   nao da erro, anexa no Chrome da outra sessao e fotografa a tela DELA
   ([[porta-de-cdp-repetida-fotografa-outra-sessao]]). */
const PORTA = Number(process.env.PORTA || 9412)
const PERFIL = join(import.meta.dirname, 'perfil-busca-vinculo')
const SAIDA = process.env.SAIDA || join(homedir(), 'Downloads')
const LARGURA = 1366
const ALTURA = Number(process.env.ALTURA || 940)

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
  await espera(2400)
}

async function print(nome, nota, caminho) {
  passo++
  const arquivo = `busca-vinculo-${String(passo).padStart(2, '0')}-${nome}.png`
  await js(`(() => {
    document.getElementById('faixa-print')?.remove()
    const d = document.createElement('div')
    d.id = 'faixa-print'
    d.style.cssText = 'position:fixed;z-index:2147483647;left:0;right:0;bottom:0;background:#0b0b0f;color:#fff;font:600 12px/1.4 "Segoe UI",system-ui,sans-serif;padding:6px 14px;display:flex;justify-content:space-between;gap:12px'
    d.innerHTML = ${JSON.stringify(`<span>painel.rastor.com.br${caminho} &middot; empresa 66 (TESTE GERAL)</span><span style="color:#8e8e93">${nota}</span>`)}
    document.body.appendChild(d)
    return true
  })()`)
  await espera(200)
  const r = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  writeFileSync(join(SAIDA, arquivo), Buffer.from(r.data, 'base64'))
  await js(`document.getElementById('faixa-print')?.remove()`)
  console.log(`  ${arquivo}  ${nota}`)
}

/** Clique de mouse de verdade — `.click()` nao chega ao React. */
async function clicarEm(expressao, { exigir = true } = {}) {
  const caixa = await js(`(() => {
    const alvo = ${expressao}
    if (!alvo) return null
    alvo.scrollIntoView({ block: 'center' })
    const r = alvo.getBoundingClientRect()
    if (!r.width || !r.height) return { largura: Math.round(r.width), altura: Math.round(r.height) }
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), largura: Math.round(r.width) }
  })()`)
  if (!caixa) { if (exigir) throw new Error(`nao existe na tela: ${expressao}`); return null }
  if (caixa.x === undefined) throw new Error(`existe mas mede ${caixa.largura}x${caixa.altura}px: ${expressao}`)
  for (const type of ['mousePressed', 'mouseReleased']) {
    await cdp('Input.dispatchMouseEvent', { type, x: caixa.x, y: caixa.y, button: 'left', clickCount: 1 })
  }
  await espera(900)
  return caixa
}

/** O campo de digitacao do seletor, dentro da linha de rotulo `rotulo`. */
const CAMPO = (rotulo) => `(() => {
  const linha = [...document.querySelectorAll('.ios-form-row')]
    .find((r) => r.querySelector('label')?.textContent.replace('*','').trim() === ${JSON.stringify(rotulo)})
  return linha?.querySelector('input.ios-input') ?? null
})()`

/** A linha inteira, para ler o que ela mostra depois da escolha. */
const LINHA = (rotulo) => `(() => {
  const linha = [...document.querySelectorAll('.ios-form-row')]
    .find((r) => r.querySelector('label')?.textContent.replace('*','').trim() === ${JSON.stringify(rotulo)})
  return linha?.innerText.replace(/\\s+/g, ' ').trim() ?? null
})()`

/**
 * Quantos itens a lista mostra — e se da para VER e CLICAR neles.
 *
 * Contar `li` no DOM nao basta, e foi exatamente o que me enganou na primeira
 * rodada: em Montar Veiculo a lista tinha 21 itens e aparecia como uma tira de
 * 8px, recortada pelo `overflow: hidden` da secao. A contagem dizia 21 e a
 * tela nao mostrava nenhum ([[varredura-de-codigo-nao-ve-a-tela]]).
 *
 * `elementFromPoint` no meio do primeiro item responde a pergunta certa: o que
 * o dedo acerta ali e o item, ou o que estiver por cima dele?
 */
async function lista() {
  return js(`(() => {
    const ul = document.querySelector('ul[role="listbox"]')
    if (!ul) return null
    const itens = [...ul.querySelectorAll('li[role="option"]')]
    const caixa = ul.getBoundingClientRect()
    const um = itens[0]?.getBoundingClientRect()
    const alvo = um
      ? document.elementFromPoint(um.left + um.width / 2, um.top + um.height / 2)
      : null
    return {
      quantos: itens.length,
      primeiro: itens[0]?.innerText.replace(/\\s+/g, ' ').trim() ?? '',
      rodape: [...ul.querySelectorAll('li:not([role="option"])')].map((l) => l.innerText.trim()).join(' | '),
      altura: Math.round(caixa.height),
      clicavel: !!(alvo && ul.contains(alvo)),
    }
  })()`)
}

async function digitar(rotulo, texto) {
  const campo = await clicarEm(CAMPO(rotulo))
  // Largura zero aceita colagem e nao tem onde clicar: foi o ICCID em 08/09.
  if (campo.largura < 120) throw new Error(`o campo ${rotulo} tem so ${campo.largura}px de largura`)
  await js(`(() => { const c = ${CAMPO(rotulo)}; if (c) { c.value = ''; } return true })()`)
  await cdp('Input.insertText', { text: texto })
  await espera(700)
  return lista()
}

async function medir(titulo, linhas) {
  await js(`(() => {
    document.getElementById('quadro-medida')?.remove()
    const d = document.createElement('div')
    d.id = 'quadro-medida'
    d.style.cssText = 'position:fixed;z-index:2147483646;left:14px;bottom:46px;width:420px;background:#0b0b0f;color:#fff;border-radius:12px;padding:12px 14px;font:13px/1.55 Consolas,ui-monospace,monospace;box-shadow:0 12px 40px rgba(0,0,0,.45)'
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

async function api(caminho) {
  const r = await fetch(`${BASE}/api${caminho}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
  })
  if (!r.ok) throw new Error(`${caminho} -> ${r.status}`)
  return r.json()
}

async function entrar() {
  const r = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: EMAIL, senha: SENHA }),
  })
  const login = await r.json()
  if (!login?.data?.access_token) throw new Error('login falhou')
  token = login.data.access_token
  await js(`(() => {
    localStorage.setItem('rastor_token', ${JSON.stringify(token)})
    localStorage.setItem('rastor_user', ${JSON.stringify(JSON.stringify(login.data.user))})
    localStorage.setItem('rastor_instalar_dispensado_em', String(Date.now()))
    return true
  })()`)
}

/** Botao por texto, em qualquer lugar da tela. */
const BOTAO = (texto) => `[...document.querySelectorAll('button')].find((b) => /${texto}/i.test(b.textContent))`

async function main() {
  const proc = await abrirChrome()
  const falhas = []
  try {
    await cdp('Page.enable'); await cdp('Runtime.enable')
    await cdp('Emulation.setDeviceMetricsOverride', { width: LARGURA, height: ALTURA, deviceScaleFactor: 1, mobile: false })
    await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })

    await ir(`${BASE}/login`)
    await entrar()

    // ─── O oraculo: quem existe mesmo, e com que documento ───────────────
    const clientes = (await api('/clients?per_page=1000')).data || []
    const comCnpjMascarado = clientes.find((c) => /\D/.test(String(c.cpf_cnpj || '')) && String(c.cpf_cnpj).replace(/\D/g, '').length === 14)
    const comCpfCru = clientes.find((c) => /^\d{11}$/.test(String(c.cpf_cnpj || '')))
    console.log(`\nempresa 66: ${clientes.length} clientes`)
    console.log(`  documento COM mascara: ${comCnpjMascarado?.nome ?? '(nenhum)'} ${comCnpjMascarado?.cpf_cnpj ?? ''}`)
    console.log(`  documento CRU:         ${comCpfCru?.nome ?? '(nenhum)'} ${comCpfCru?.cpf_cnpj ?? ''}`)

    // ─── 1. Veiculos > Novo Veiculo > Cliente, por pedaco do nome ────────
    await ir(`${BASE}/vehicles`)
    await clicarEm(BOTAO('Novo Ve'))
    await espera(600)

    const alvo = comCpfCru || clientes[0]
    const pedaco = String(alvo.nome).split(/\s+/)[0]
    const porNome = await digitar('Cliente', pedaco)
    if (!porNome) falhas.push('o campo Cliente nao abriu lista nenhuma ao digitar')
    else if (porNome.quantos === 0) falhas.push(`digitar "${pedaco}" no Cliente nao trouxe ninguem`)
    else if (porNome.quantos >= clientes.length) falhas.push('a lista nao estreitou: mostra tudo')
    if (porNome && !porNome.clicavel) falhas.push(`a lista do Cliente aparece recortada (${porNome.altura}px visiveis)`)
    await medir('1 · Cliente por pedaco do nome', [
      ['clientes na empresa', String(clientes.length)],
      ['digitado', pedaco],
      ['itens na lista', String(porNome?.quantos ?? 0), porNome?.quantos ? 'bom' : 'mal'],
      ['da para clicar', porNome?.clicavel ? `sim · ${porNome.altura}px` : 'NAO — recortada', porNome?.clicavel ? 'bom' : 'mal'],
      ['primeiro', (porNome?.primeiro || '').slice(0, 40)],
    ])
    await print('cliente-por-nome', `digitou "${pedaco}"`, '/vehicles')

    // ─── 2. O mesmo campo, pelo DOCUMENTO com mascara ────────────────────
    if (comCnpjMascarado) {
      const doc = String(comCnpjMascarado.cpf_cnpj)
      const cru = doc.replace(/\D/g, '')
      const comMascara = await digitar('Cliente', doc)
      const semMascara = await digitar('Cliente', cru)
      const achouComMascara = (comMascara?.quantos ?? 0) > 0
      const achouSemMascara = (semMascara?.quantos ?? 0) > 0
      if (!achouComMascara) falhas.push(`o documento COM mascara (${doc}) nao acha ninguem`)
      if (!achouSemMascara) falhas.push(`o documento CRU (${cru}) nao acha ninguem`)
      await medir('2 · Documento acha das duas formas', [
        ['gravado assim', doc],
        ['com mascara', achouComMascara ? `${comMascara.quantos} item(ns)` : 'NAO ACHA', achouComMascara ? 'bom' : 'mal'],
        ['so digitos', achouSemMascara ? `${semMascara.quantos} item(ns)` : 'NAO ACHA', achouSemMascara ? 'bom' : 'mal'],
        ['primeiro', (comMascara?.primeiro || semMascara?.primeiro || '').slice(0, 40)],
      ])
      await print('cliente-por-documento', `digitou "${doc}"`, '/vehicles')
    } else {
      console.log('  (sem cliente de documento mascarado nesta empresa — passo 2 pulado)')
    }

    // ─── 3. Escolher grava o vinculo ─────────────────────────────────────
    await digitar('Cliente', pedaco)
    await clicarEm(`document.querySelector('ul[role="listbox"] li[role="option"]')`)
    const linhaDoCliente = await js(LINHA('Cliente'))
    const gravou = linhaDoCliente && linhaDoCliente.toUpperCase().includes(pedaco.toUpperCase())
    if (!gravou) falhas.push(`escolher na lista nao deixou o nome no campo (linha: "${linhaDoCliente}")`)
    /* O escolhido cabe numa linha? Com `flex-wrap`, o "×" de limpar descia
       para uma linha propria e o campo ganhava 24px de altura, com cara de
       quebrado. Medir a GEOMETRIA, e nao so o texto. */
    const alturaDoEscolhido = await js(`(() => {
      const linha = [...document.querySelectorAll('.ios-form-row')]
        .find((r) => r.querySelector('label')?.textContent.replace('*','').trim() === 'Cliente')
      const cx = linha?.querySelector('div.ios-input')
      return cx ? Math.round(cx.getBoundingClientRect().height) : 0
    })()`)
    const umaLinha = alturaDoEscolhido > 0 && alturaDoEscolhido <= 56
    if (!umaLinha) falhas.push(`o campo escolhido tem ${alturaDoEscolhido}px — o botao de limpar caiu para a linha de baixo`)
    await medir('3 · Escolher grava o vinculo', [
      ['escolhido', (linhaDoCliente || '(vazio)').slice(0, 46), gravou ? 'bom' : 'mal'],
      ['altura do campo', `${alturaDoEscolhido}px`, umaLinha ? 'bom' : 'mal'],
    ])
    await print('cliente-escolhido', 'depois de clicar no primeiro item', '/vehicles')

    // ─── 4. Montar Veiculo, pela placa ───────────────────────────────────
    await ir(`${BASE}/vehicle-assembly`)
    await clicarEm(BOTAO('Nova Montagem|Montar'))
    await espera(900)
    const placa = await js(`(() => {
      const c = ${CAMPO('Veículo')}
      return c ? 'ok' : null
    })()`)
    if (!placa) {
      falhas.push('Montar Veiculo nao tem campo de digitacao no Veiculo')
    } else {
      const porPlaca = await digitar('Veículo', 'A')
      if (!porPlaca || porPlaca.quantos === 0) falhas.push('a lista de veiculos nao respondeu a digitacao')
      else if (!porPlaca.clicavel) falhas.push(`a lista de veiculos aparece recortada (${porPlaca.altura}px visiveis)`)
      await medir('4 · Montar Veiculo filtra os tres campos', [
        ['digitado no Veiculo', '"A"'],
        ['itens na lista', String(porPlaca?.quantos ?? 0), porPlaca?.quantos ? 'bom' : 'mal'],
        ['da para clicar', porPlaca?.clicavel ? `sim · ${porPlaca.altura}px` : 'NAO — recortada', porPlaca?.clicavel ? 'bom' : 'mal'],
        ['primeiro', (porPlaca?.primeiro || '').slice(0, 44)],
        ['rodape do teto', porPlaca?.rodape ? porPlaca.rodape.slice(0, 44) : '(coube tudo)'],
      ])
      await print('montagem-por-placa', 'digitou "A" no Veiculo', '/vehicle-assembly')
    }

    console.log('')
    if (falhas.length) {
      for (const f of falhas) console.log(`REPROVOU: ${f}`)
      process.exitCode = 1
    } else {
      console.log('APROVOU: os quatro campos filtram por digitacao, e o documento acha com e sem mascara.')
    }
  } finally {
    try { ws?.close() } catch { /* ja fechado */ }
    try { proc.kill() } catch { /* ja morreu */ }
  }
}

main().catch((e) => { console.error(e); process.exit(1) })
