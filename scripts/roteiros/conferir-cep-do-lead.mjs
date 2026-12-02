#!/usr/bin/env node
/**
 * O CEP DO LEAD PUXA O ENDERECO? — conferido na tela, contra o ViaCEP.
 *
 * ─── Por que isto existe ─────────────────────────────────────────────
 *
 * "Digitei o CEP e preencheu" e uma frase que o autor da mudanca sempre
 * consegue dizer. O que ela nao diz e SE o que entrou nos campos e o endereco
 * daquele CEP — e e por isso que a conferencia compara a tela com a
 * **resposta do ViaCEP buscada aqui**, e nao com um endereco escrito a mao
 * neste arquivo. Oraculo escrito a mao envelhece junto com o defeito: no dia
 * em que a tela preencher a cidade errada, o esperado estaria errado do mesmo
 * jeito. Ver [[guarda-entre-duas-copias-fica-verde]].
 *
 * Tres casos, nesta ordem:
 *
 *   1. CEP valido  — os tres campos (endereco, cidade, UF) tem de bater com o
 *      ViaCEP, cada um conferido por si.
 *   2. CEP que NAO existe — o painel nao pode apagar o que ja estava nos
 *      campos. Endereco e opcional no lead; servico de terceiro fora do ar ou
 *      CEP errado nao podem virar bloqueio nem perda de dado.
 *   3. O lead e SALVO e relido pela API — o que a tela preencheu tem de estar
 *      no banco. Campo que a tela mostra e o banco nao recebe ja aconteceu
 *      aqui ([[campo-fora-do-schema-some-calado]]): o zod descarta chave
 *      desconhecida em silencio, e a tela diz "salvo".
 *
 * ─── Onde roda ───────────────────────────────────────────────────────
 *
 * So na empresa 66 (TESTE GERAL) — ele ESCREVE um lead de sonda e o apaga no
 * fim. Nunca contra cliente real.
 *
 *   SENHA='...' node scripts/roteiros/conferir-cep-do-lead.mjs
 *
 * Prints em `Downloads/cep-NN-*.png`.
 */
import { spawn } from 'node:child_process'
import { writeFileSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const BASE = process.env.BASE || 'https://painel.rastor.com.br'
const EMAIL = process.env.EMAIL || 'admin.geral@rastor.com.br'
const SENHA = process.env.SENHA
if (!SENHA) { console.error('falta SENHA'); process.exit(1) }

const TENANT_PERMITIDO = 66
const LEAD = 'SONDA CEP DO LEAD'
/** Um CEP que existe (Av. Paulista) e um que nao existe. */
const CEP_BOM = process.env.CEP || '01310100'
const CEP_RUIM = '99999999'

const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORTA = 9367
const PERFIL = join(import.meta.dirname, 'perfil-cep')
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
  await espera(2200)
}

async function print(nome, nota) {
  passo++
  const arquivo = `cep-${String(passo).padStart(2, '0')}-${nome}.png`
  await js(`(() => {
    document.getElementById('faixa-print')?.remove()
    const d = document.createElement('div')
    d.id = 'faixa-print'
    d.style.cssText = 'position:fixed;z-index:2147483647;left:0;right:0;bottom:0;background:#0b0b0f;color:#fff;font:600 12px/1.4 "Segoe UI",system-ui,sans-serif;padding:6px 14px;display:flex;justify-content:space-between;gap:12px'
    d.innerHTML = ${JSON.stringify(`<span>painel.rastor.com.br &middot; empresa 66 (TESTE GERAL)</span><span style="color:#8e8e93">${nota}</span>`)}
    document.body.appendChild(d)
    return true
  })()`)
  await espera(200)
  const r = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  writeFileSync(join(SAIDA, arquivo), Buffer.from(r.data, 'base64'))
  await js(`document.getElementById('faixa-print')?.remove()`)
  console.log(`  ${arquivo}  ${nota}`)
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

const limparQuadro = () => js(`document.getElementById('quadro-medida')?.remove()`)

async function clicar(texto) {
  const ok = await js(`(() => {
    const b = [...document.querySelectorAll('button, a.ios-btn')]
      .find((x) => (x.textContent || '').trim().includes(${JSON.stringify(texto)}))
    if (!b) return false
    b.scrollIntoView({ block: 'center' }); b.click(); return true
  })()`)
  if (!ok) throw new Error(`nao achei "${texto}"`)
  await espera(1500)
}

/** Escreve numa linha de formulario, tecla por tecla no ultimo digito.
 *
 * O valor vai pelo setter nativo (como nos outros roteiros), mas a BUSCA do
 * CEP dispara no `onChange` do oitavo digito — entao o valor entra com sete e
 * o oitavo vai por evento proprio. Colar os oito de uma vez tambem dispara,
 * e e esse o caminho de quem copia o CEP de uma mensagem: os dois valem. */
async function escreverNaLinha(rotulo, valor) {
  const ok = await js(`(() => {
    const linha = [...document.querySelectorAll('.ios-form-row')].find((l) => {
      const r = l.querySelector('label')
      return r && (r.textContent || '').trim().replace(/\\s*\\*$/, '') === ${JSON.stringify(rotulo)}
    })
    const alvo = linha && linha.querySelector('input, textarea')
    if (!alvo) return false
    const proto = alvo.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(alvo, ${JSON.stringify(valor)})
    alvo.dispatchEvent(new Event('input', { bubbles: true }))
    alvo.scrollIntoView({ block: 'center' })
    return true
  })()`)
  if (!ok) throw new Error(`nao achei a linha "${rotulo}"`)
  await espera(300)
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

async function api(caminho, opcoes = {}) {
  const r = await fetch(`${BASE}/api${caminho}`, {
    ...opcoes,
    headers: {
      Authorization: `Bearer ${token}`, Accept: 'application/json',
      ...(opcoes.body ? { 'Content-Type': 'application/json' } : {}),
    },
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
  if (!login?.data?.access_token) throw new Error('login falhou')
  if (Number(login.data.user.tenant_id) !== TENANT_PERMITIDO) {
    throw new Error(`este roteiro ESCREVE e so roda na empresa ${TENANT_PERMITIDO}`)
  }
  token = login.data.access_token
  await js(`(() => {
    localStorage.setItem('rastor_token', ${JSON.stringify(token)})
    localStorage.setItem('rastor_user', ${JSON.stringify(JSON.stringify(login.data.user))})
    localStorage.setItem('rastor_instalar_dispensado_em', String(Date.now()))
    return true
  })()`)
}

/** O endereco DAQUELE CEP, direto da fonte — o oraculo desta conferencia. */
async function noViaCep(cep) {
  const r = await fetch(`https://viacep.com.br/ws/${cep}/json/`)
  const d = await r.json()
  if (!d || d.erro) throw new Error(`o ViaCEP nao conhece ${cep} — escolha outro CEP de prova`)
  const caixa = (v) => String(v || '').toUpperCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  return { endereco: caixa(d.logradouro), cidade: caixa(d.localidade), estado: caixa(d.uf) }
}

async function limparSonda() {
  const r = await api(`/leads?per_page=200&search=${encodeURIComponent(LEAD)}`)
  for (const l of (r.data || []).filter((x) => String(x.nome || '').startsWith(LEAD))) {
    await api(`/leads/${l.id}`, { method: 'DELETE' })
  }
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
    await limparSonda()
    const esperado = await noViaCep(CEP_BOM)
    console.log(`  ViaCEP ${CEP_BOM}: ${esperado.endereco} — ${esperado.cidade}/${esperado.estado}`)

    await ir(`${BASE}/leads`)
    await clicar('Novo Lead')
    await espera(1800)
    await escreverNaLinha('Nome', LEAD)
    await print('form', 'o cadastro do lead, com o campo CEP')

    // ── 1. o CEP que existe ──
    await escreverNaLinha('CEP', CEP_BOM)
    await espera(2600)
    const tela = {
      endereco: await lerLinha('Endereço'),
      cidade: await lerLinha('Cidade'),
      estado: await lerLinha('UF'),
    }
    const bate = (campo) => (tela[campo] || '') === esperado[campo] ? 'bom' : 'mal'
    if (['endereco', 'cidade', 'estado'].some((c) => bate(c) === 'mal')) reprovou = true
    await medir(`CEP ${CEP_BOM} — tela x ViaCEP`, [
      ['endereço (ViaCEP)', esperado.endereco],
      ['endereço (tela)', tela.endereco || '(vazio)', bate('endereco')],
      ['cidade (ViaCEP)', esperado.cidade],
      ['cidade (tela)', tela.cidade || '(vazio)', bate('cidade')],
      ['UF (ViaCEP)', esperado.estado],
      ['UF (tela)', tela.estado || '(vazio)', bate('estado')],
    ])
    await print('preenchido', 'oito digitos, e o endereco veio sozinho')
    await limparQuadro()

    // ── 2. o CEP que nao existe nao apaga nada ──
    await escreverNaLinha('CEP', CEP_RUIM)
    await espera(2600)
    const depois = {
      endereco: await lerLinha('Endereço'),
      cidade: await lerLinha('Cidade'),
      estado: await lerLinha('UF'),
    }
    const manteve = ['endereco', 'cidade', 'estado'].every((c) => depois[c] === tela[c])
    if (!manteve) reprovou = true
    await medir(`CEP ${CEP_RUIM} — inexistente`, [
      ['endereço', depois.endereco || '(vazio)', manteve ? 'bom' : 'mal'],
      ['cidade', depois.cidade || '(vazio)', manteve ? 'bom' : 'mal'],
      ['UF', depois.estado || '(vazio)', manteve ? 'bom' : 'mal'],
      ['o que se espera', 'nada apagado'],
    ])
    await print('cep-inexistente', manteve ? 'CEP que nao existe nao apaga nada' : 'APAGOU o que estava preenchido')
    await limparQuadro()

    // ── 3. o que a tela preencheu chega ao BANCO ──
    await escreverNaLinha('CEP', CEP_BOM)
    await espera(2600)
    await clicar('Salvar')
    await espera(3000)
    const r = await api(`/leads?per_page=50&search=${encodeURIComponent(LEAD)}`)
    const salvo = (r.data || []).find((l) => String(l.nome || '').startsWith(LEAD))
    const noBanco = {
      endereco: salvo?.endereco || '',
      cidade: salvo?.cidade || '',
      estado: salvo?.estado || '',
      cep: String(salvo?.cep || ''),
    }
    const gravou = noBanco.endereco === esperado.endereco
      && noBanco.cidade === esperado.cidade
      && noBanco.estado === esperado.estado
      && noBanco.cep.replace(/\D/g, '') === CEP_BOM
    if (!gravou) reprovou = true
    await medir('O que chegou ao banco', [
      ['endereço', noBanco.endereco || '(vazio)', noBanco.endereco === esperado.endereco ? 'bom' : 'mal'],
      ['cidade', noBanco.cidade || '(vazio)', noBanco.cidade === esperado.cidade ? 'bom' : 'mal'],
      ['UF', noBanco.estado || '(vazio)', noBanco.estado === esperado.estado ? 'bom' : 'mal'],
      ['CEP', noBanco.cep || '(vazio)', noBanco.cep.replace(/\D/g, '') === CEP_BOM ? 'bom' : 'mal'],
    ])
    await print('no-banco', gravou ? 'a tela preencheu e o banco recebeu' : 'a tela mostrou e o banco NAO recebeu')
    await limparQuadro()

    // A ficha, que e onde o endereco e lido depois.
    await js(`window.confirm = () => true`)
    const abriu = await js(`(() => {
      const c = [...document.querySelectorAll('div')]
        .filter((d) => (d.textContent || '').trim().startsWith(${JSON.stringify(LEAD)}))
        .sort((a, b) => a.getBoundingClientRect().height - b.getBoundingClientRect().height)[0]
      if (!c) return false
      c.scrollIntoView({ block: 'center' }); c.click(); return true
    })()`)
    if (abriu) {
      await espera(1800)
      await print('ficha', 'o endereco e o CEP na ficha do lead')
    }

    await limparSonda()
    console.log(reprovou ? '\n  REPROVOU' : '\n  passou: tela, recusa e banco')
  } finally {
    try { ws?.close() } catch { /* ok */ }
    proc.kill()
  }
  if (reprovou) process.exitCode = 1
}

main().catch((e) => { console.error('FALHOU no passo ' + passo + ': ' + e.message); process.exitCode = 1 })
