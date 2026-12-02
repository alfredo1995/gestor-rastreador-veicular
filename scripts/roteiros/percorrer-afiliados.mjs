#!/usr/bin/env node
/**
 * O PROGRAMA DE AFILIADOS, PERCORRIDO — os DOIS caminhos, até o pagamento.
 *
 * ─── O que ele exercita ──────────────────────────────────────────────
 *
 * "Programa de afiliado" no RASTOR sao DUAS coisas que se chamam parecido,
 * moram em tabelas diferentes e so se encontram no fechamento:
 *
 *   A. INDIQUE E GANHE — quem indica e um CLIENTE. Ele tem um link proprio
 *      (`clients.referral_code`), o amigo preenche a pagina publica, e nasce
 *      um lead JUNTO com uma linha em `referrals`. Quem decide a recompensa e
 *      o admin, no botao Creditar.
 *
 *   B. PARCEIRO INDICADOR — quem indica e um terceiro cadastrado em
 *      `indicadores` (despachante, corretora), com chave PIX e recompensa
 *      combinada. Aqui nao ha link: o lead aponta para ele no campo "Indicado
 *      por", e a recompensa CONGELA no lead quando ele vira ganho.
 *
 * Confundir os dois ja seria caro: os ids de `clients` e de `indicadores` sao
 * sequencias independentes e colidem — por isso o fechamento carrega
 * `pessoa_origem` junto do id.
 *
 * ─── Os tres achados que o percurso mede ─────────────────────────────
 *
 *   1. NAO HA TELA para pegar o link de um cliente que ainda nao foi indicado
 *      por ninguem. O botao "Link" so existe DENTRO de um cartao de indicacao
 *      — e o cartao so nasce depois de alguem usar o link. Ovo e galinha.
 *   2. CONVERTER O LEAD NAO CONVERTE A INDICACAO. Nenhuma linha de codigo liga
 *      a conversao do lead a `referrals`: o que marca `convertido` e grava
 *      `data_conversao` e o CLIQUE em Creditar. Sem ele, o fechamento — que
 *      filtra por essa data — nunca ve a indicacao.
 *   3. `referrals.indicado_client_id` nunca e preenchido por caminho nenhum.
 *      A coluna existe e fica nula.
 *
 * ─── Onde ele roda, e onde NAO roda ─────────────────────────────────
 *
 * So na empresa 66 (TESTE GERAL). Ele ESCREVE — cliente, lead, indicacao,
 * parceiro, fechamento — e a guarda do tenant aborta antes do primeiro clique
 * se o login for de outra empresa. Nunca contra cliente real (regra do dono
 * desde 08/09/2026). A cada rodada apaga o que a anterior deixou.
 *
 * ELE MARCA UM FECHAMENTO COMO PAGO. E o fim do programa e nao faz sentido
 * parar antes — mas e dinheiro: so na empresa de teste, onde o "pagamento" e
 * uma linha em `payouts` e nenhuma transferencia. A recompensa do indicador
 * tem UMA porta (Fechamentos), diferente da comissao do vendedor, que tem
 * duas e ja pagou em dobro.
 *
 * ─── Uso ────────────────────────────────────────────────────────────
 *
 *   SENHA='...' node scripts/roteiros/percorrer-afiliados.mjs
 *
 * Prints em `Downloads/afiliado-NN-*.png` e o indice em
 * `Downloads/afiliado-indice.json`. Depois:
 *   python scripts/roteiros/montar-ciclo.py \
 *     scripts/roteiros/roteiro-afiliados.json saida.html --prefixo afiliado-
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

/** Caminho A: o cliente que indica, e o amigo que ele indica. */
const INDICADOR = process.env.INDICADOR || 'PADARIA PAO DOURADO LTDA'
const INDICADO = process.env.INDICADO || 'MERCEARIA DOIS IRMAOS'
/** Caminho B: o parceiro cadastrado, e o lead que ele trouxe. */
const PARCEIRO = process.env.PARCEIRO || 'DESPACHANTE ROTA LEGAL'
const LEAD_DO_PARCEIRO = process.env.LEAD_DO_PARCEIRO || 'AUTO PECAS SAO JORGE LTDA'
/** Quanto se combina com o parceiro, e quanto se credita ao cliente. */
const RECOMPENSA_PARCEIRO = '80'
const RECOMPENSA_PARCEIRO_NOVA = '120'
const RECOMPENSA_CLIENTE = '50'

const TELEFONE_INDICADOR = '43977001100'
const TELEFONE_INDICADO = '43977002200'

const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORTA = Number(process.env.PORTA || 9388)
const AQUI = import.meta.dirname
const PERFIL = join(AQUI, 'perfil-afiliado')
const SAIDA = process.env.SAIDA || join(homedir(), 'Downloads')

const MESA = { largura: 1366, altura: 940, movel: false }
const CELULAR = { largura: 412, altura: 915, movel: true }

let ws, proxId = 1
const pendentes = new Map()
let passo = 0
let token = ''
let onde = 'mesa'
const prints = []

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
    `--window-size=${MESA.largura},${MESA.altura}`, '--hide-scrollbars', '--force-device-scale-factor=1',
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

async function usar(tela, rotulo) {
  await cdp('Emulation.setDeviceMetricsOverride', {
    width: tela.largura, height: tela.altura, deviceScaleFactor: 1, mobile: tela.movel,
  })
  onde = rotulo
  await espera(600)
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
  const arquivo = `afiliado-${String(passo).padStart(2, '0')}-${nome}.png`
  const noCelular = onde === 'celular'
  await js(`(() => {
    document.getElementById('faixa-print')?.remove()
    const d = document.createElement('div')
    d.id = 'faixa-print'
    d.style.cssText = 'position:fixed;z-index:2147483647;left:0;right:0;bottom:0;background:#0b0b0f;color:#fff;font:600 ${noCelular ? '10.5' : '12'}px/1.4 "Segoe UI",system-ui,sans-serif;padding:6px ${noCelular ? '9' : '14'}px;display:flex;justify-content:space-between;gap:10px'
    d.innerHTML = ${JSON.stringify(`<span>painel.rastor.com.br${noCelular ? '' : ' &middot; empresa 66 (TESTE GERAL)'}</span><span style="color:#8e8e93">${nota}</span>`)}
    document.body.appendChild(d)
    return true
  })()`)
  await espera(250)
  const r = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  writeFileSync(join(SAIDA, arquivo), Buffer.from(r.data, 'base64'))
  await js(`document.getElementById('faixa-print')?.remove()`)
  prints.push({ arquivo: arquivo.replace(/^afiliado-/, '').replace(/\.png$/, ''), onde, nota })
  console.log(`  ${arquivo}  [${onde}]  ${nota}`)
}

async function medir(titulo, linhas) {
  const noCelular = onde === 'celular'
  await js(`(() => {
    document.getElementById('quadro-medida')?.remove()
    const d = document.createElement('div')
    d.id = 'quadro-medida'
    d.style.cssText = 'position:fixed;z-index:2147483646;${noCelular
      ? 'left:10px;right:10px;top:46%;transform:translateY(-50%);'
      : 'left:14px;bottom:46px;width:400px;'}background:#0b0b0f;color:#fff;border-radius:12px;padding:12px 14px;font:${noCelular ? '12' : '13'}px/1.55 Consolas,ui-monospace,monospace;box-shadow:0 12px 40px rgba(0,0,0,.45)'
    d.innerHTML = '<div style="font:700 ${noCelular ? '11' : '12'}px/1.4 \\'Segoe UI\\',system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#8e8e93;margin-bottom:8px">' + ${JSON.stringify(titulo)} + '</div>'
    for (const [rotulo, valor, estado] of ${JSON.stringify(linhas)}) {
      const cor = estado === 'mal' ? '#ff6b6b' : estado === 'bom' ? '#4ade80' : '#d7dbe3'
      d.innerHTML += '<div style="display:flex;gap:10px;justify-content:space-between;padding:3px 0">'
        + '<span style="color:#8e8e93;white-space:nowrap">' + rotulo + '</span>'
        + '<span style="color:' + cor + ';text-align:right;word-break:break-all">' + valor + '</span></div>'
    }
    document.body.appendChild(d)
    return true
  })()`)
  await espera(250)
}

const limparQuadro = () => js(`document.getElementById('quadro-medida')?.remove()`)

/** Clique de MOUSE DE VERDADE — ver o comentario gemeo em percorrer-ciclo-completo. */
async function clicarNoElemento(expressaoQueAchaOElemento) {
  const caixa = await js(`(() => {
    const alvo = ${expressaoQueAchaOElemento}
    if (!alvo) return null
    alvo.scrollIntoView({ block: 'center' })
    const r = alvo.getBoundingClientRect()
    if (!r.width || !r.height) return null
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  })()`)
  if (!caixa) return false
  await espera(400)
  for (const type of ['mousePressed', 'mouseReleased']) {
    await cdp('Input.dispatchMouseEvent', {
      type, x: Math.round(caixa.x), y: Math.round(caixa.y), button: 'left', clickCount: 1,
    })
  }
  await espera(1200)
  return true
}

async function clicar(texto, dentroDe) {
  const achou = await js(`(() => {
    const escopo = ${dentroDe
      ? `[...document.querySelectorAll('.ios-card, .ios-modal, div')].find((c) => (c.textContent || '').includes(${JSON.stringify(dentroDe)}) && c.querySelectorAll('button').length)`
      : 'document'}
    if (!escopo) return false
    const b = [...escopo.querySelectorAll('button, a.ios-btn, label')]
      .find((x) => (x.textContent || '').trim().includes(${JSON.stringify(texto)}))
    if (!b) return false
    b.scrollIntoView({ block: 'center' })
    b.click()
    return true
  })()`)
  if (!achou) throw new Error(`nao achei "${texto}"${dentroDe ? ` em "${dentroDe}"` : ''}`)
  await espera(1500)
}

/**
 * O botao DENTRO do cartao de uma indicacao — achado pelo nome do indicado.
 *
 * `clicar('Creditar')` varreria o documento e pegaria o primeiro cartao da
 * tela, que pode ser de outra pessoa. O mesmo defeito ja remarcou a visita de
 * outro cliente no roteiro da agenda; aqui ele creditaria dinheiro a quem nao
 * indicou ninguem.
 */
async function clicarNoCartao(nomeNoCartao, textoDoBotao) {
  const ok = await clicarNoElemento(`(() => {
    const cartao = [...document.querySelectorAll('div')]
      .filter((c) => (c.textContent || '').includes(${JSON.stringify(nomeNoCartao)}))
      .filter((c) => [...c.querySelectorAll('button')]
        .some((b) => (b.textContent || '').trim().includes(${JSON.stringify(textoDoBotao)})))
      .sort((a, b) => a.getBoundingClientRect().height - b.getBoundingClientRect().height)[0]
    if (!cartao) return null
    return [...cartao.querySelectorAll('button')]
      .find((b) => (b.textContent || '').trim().includes(${JSON.stringify(textoDoBotao)})) || null
  })()`)
  if (!ok) throw new Error(`nao achei "${textoDoBotao}" no cartao de "${nomeNoCartao}"`)
}

const MODAL = `([...document.querySelectorAll('.ios-modal')].pop())`

async function clicarNoModal(texto) {
  const achou = await js(`(() => {
    const modal = ${MODAL}
    if (!modal) return false
    const b = [...modal.querySelectorAll('button, a.ios-btn, label')]
      .find((x) => (x.textContent || '').trim().includes(${JSON.stringify(texto)}))
    if (!b) return false
    b.scrollIntoView({ block: 'center' })
    b.click()
    return true
  })()`)
  if (!achou) throw new Error(`nao achei "${texto}" no quadro aberto`)
  await espera(1500)
}

/** Escreve numa linha `.ios-form-row` achada pelo ROTULO. */
async function escreverNaLinha(rotulo, valor, tipo = 'input, textarea') {
  const ok = await js(`(() => {
    const rot = ${JSON.stringify(rotulo)}
    const linha = [...document.querySelectorAll('.ios-form-row')].find((l) => {
      const r = l.querySelector('label')
      return r && (r.textContent || '').trim().replace(/\\s*\\*$/, '') === rot
    })
    const alvo = linha && linha.querySelector(${JSON.stringify(tipo)})
    if (!alvo) return false
    const proto = alvo.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(alvo, ${JSON.stringify(valor)})
    alvo.dispatchEvent(new Event('input', { bubbles: true }))
    alvo.scrollIntoView({ block: 'center' })
    return true
  })()`)
  if (!ok) throw new Error(`nao achei a linha "${rotulo}"`)
  await espera(350)
}

async function escolherNaLinha(rotulo, trecho) {
  const escolhido = await js(`(() => {
    const rot = ${JSON.stringify(rotulo)}
    const tre = ${JSON.stringify(trecho || '')}
    const linha = [...document.querySelectorAll('.ios-form-row')].find((l) => {
      const r = l.querySelector('label')
      return r && (r.textContent || '').trim().replace(/\\s*\\*$/, '') === rot
    })
    const alvo = linha && linha.querySelector('select')
    if (!alvo) return false
    const op = [...alvo.options].find((o) => (tre ? (o.textContent || '').includes(tre) : !!o.value))
    if (!op) return false
    Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set.call(alvo, op.value)
    alvo.dispatchEvent(new Event('change', { bubbles: true }))
    alvo.scrollIntoView({ block: 'center' })
    return op.textContent.trim()
  })()`)
  if (!escolhido) throw new Error(`nao achei a opcao "${trecho}" na linha "${rotulo}"`)
  await espera(500)
  return escolhido
}

/** Campo achado pelo PLACEHOLDER (React precisa do evento nativo). */
async function escrever(placeholder, valor) {
  const ok = await js(`(() => {
    const campo = [...document.querySelectorAll('input, textarea')]
      .find((c) => (c.placeholder || '').includes(${JSON.stringify(placeholder)}))
    if (!campo) return false
    const proto = campo.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(campo, ${JSON.stringify(valor)})
    campo.dispatchEvent(new Event('input', { bubbles: true }))
    campo.dispatchEvent(new Event('change', { bubbles: true }))
    campo.scrollIntoView({ block: 'center' })
    return true
  })()`)
  if (!ok) throw new Error(`nao achei o campo "${placeholder}"`)
  await espera(400)
}

/** Campo da landing publica, achado pelo ROTULO acima dele. */
async function escreverPorRotuloAcima(rotulo, valor) {
  const ok = await js(`(() => {
    const rot = ${JSON.stringify(rotulo)}
    const marca = [...document.querySelectorAll('label')]
      .find((l) => (l.textContent || '').trim().replace(/\\s*\\*$/, '') === rot)
    const campo = marca && (marca.parentElement?.querySelector('input, textarea'))
    if (!campo) return false
    const proto = campo.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(campo, ${JSON.stringify(valor)})
    campo.dispatchEvent(new Event('input', { bubbles: true }))
    campo.scrollIntoView({ block: 'center' })
    return true
  })()`)
  if (!ok) throw new Error(`nao achei o campo "${rotulo}" na pagina publica`)
  await espera(350)
}

async function buscarNaTela(placeholder, texto) {
  const ok = await js(`(() => {
    const campo = [...document.querySelectorAll('input')]
      .find((c) => (c.placeholder || '').includes(${JSON.stringify(placeholder)}))
    if (!campo) return false
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(campo, ${JSON.stringify(texto)})
    campo.dispatchEvent(new Event('input', { bubbles: true }))
    campo.dispatchEvent(new Event('change', { bubbles: true }))
    return true
  })()`)
  if (!ok) throw new Error(`nao achei a busca "${placeholder}"`)
  await espera(2600)
}

async function rolarAte(texto) {
  await js(`(() => {
    const alvo = [...document.querySelectorAll('h1, h2, h3, .ios-card, button, div')]
      .find((e) => (e.textContent || '').includes(${JSON.stringify(texto)}))
    if (alvo) alvo.scrollIntoView({ block: 'center' })
    return !!alvo
  })()`)
  await espera(700)
}

async function api(caminho, opcoes = {}) {
  const r = await fetch(`${BASE}/api${caminho}`, {
    ...opcoes,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      ...(opcoes.body ? { 'Content-Type': 'application/json' } : {}),
      ...(opcoes.headers || {}),
    },
  })
  const corpo = await r.json().catch(() => ({}))
  if ([502, 503, 504].includes(r.status) && !opcoes.body && (opcoes.method ?? 'GET') === 'GET') {
    await espera(2500)
    return api(caminho, opcoes)
  }
  if (!r.ok) throw new Error(`${caminho} -> ${r.status} ${JSON.stringify(corpo).slice(0, 220)}`)
  return corpo
}

async function entrar() {
  const r = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: EMAIL, senha: SENHA }),
  })
  const login = await r.json()
  if (!login?.data?.access_token) throw new Error('login falhou: ' + JSON.stringify(login).slice(0, 200))
  const usuario = login.data.user
  if (Number(usuario.tenant_id) !== TENANT_PERMITIDO) {
    throw new Error(
      `Abortado: este roteiro ESCREVE e so roda na empresa ${TENANT_PERMITIDO}; `
      + `o login ${EMAIL} e da empresa ${usuario.tenant_id}.`
    )
  }
  token = login.data.access_token
  await js(`(() => {
    localStorage.setItem('rastor_token', ${JSON.stringify(token)})
    localStorage.setItem('rastor_user', ${JSON.stringify(JSON.stringify(usuario))})
    localStorage.setItem('rastor_instalar_dispensado_em', String(Date.now()))
    return true
  })()`)
  return usuario
}

function cnpjDaRaiz(raiz) {
  const base = `${raiz}0001`
  const digito = (parcial) => {
    const pesos = parcial.length === 12
      ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
      : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    let soma = 0
    for (let i = 0; i < parcial.length; i++) soma += Number(parcial[i]) * pesos[i]
    const resto = soma % 11
    return resto < 2 ? 0 : 11 - resto
  }
  const d1 = digito(base)
  const d2 = digito(base + d1)
  const cheio = `${base}${d1}${d2}`
  return {
    digitos: cheio,
    mascarado: `${cheio.slice(0, 2)}.${cheio.slice(2, 5)}.${cheio.slice(5, 8)}/${cheio.slice(8, 12)}-${cheio.slice(12)}`,
  }
}

/** Raiz propria (11444555+) para nao disputar com os outros roteiros. */
async function documentoLivre() {
  for (let raiz = 11444555; raiz < 11444605; raiz++) {
    const { digitos, mascarado } = cnpjDaRaiz(raiz)
    const r = await api(`/clients/check-duplicate?field=cpf_cnpj&value=${digitos}`)
    if (!r?.data?.exists) return { digitos, mascarado }
  }
  throw new Error('as 50 raizes de CNPJ deste roteiro ja estao usadas na empresa 66')
}

const acharLead = async (nome) => {
  const r = await api(`/leads?per_page=200&search=${encodeURIComponent(nome)}`)
  return (r.data || []).find((l) => String(l.nome || '').startsWith(nome)) || null
}
const acharCliente = async (nome) => {
  const r = await api(`/clients?per_page=200&search=${encodeURIComponent(nome)}`)
  return (r.data || []).find((c) => String(c.nome || '').startsWith(nome)) || null
}
const acharIndicacao = async (nomeDoIndicado) => {
  const r = await api('/referrals?per_page=100')
  return (r.data || []).find((x) => String(x.indicado_nome || '').startsWith(nomeDoIndicado)) || null
}
const acharParceiro = async () => {
  const r = await api(`/indicadores?per_page=100&search=${encodeURIComponent(PARCEIRO)}`)
  return (r.data || []).find((p) => String(p.nome || '').startsWith(PARCEIRO)) || null
}

/**
 * Apaga o que a rodada anterior deixou, na ordem inversa da criacao.
 *
 * A INDICACAO nao tem rota de exclusao — so muda de status. Entao ela e
 * CANCELADA, que e o que uma pessoa faria, e o fechamento (que soma por
 * `status = 'convertido'`) deixa de ve-la. Fingir que da para apagar seria
 * pior: a rodada seguinte somaria as duas.
 */
async function limparRodadaAnterior() {
  const contados = { indicacoes: 0, clientes: 0, leads: 0, parceiros: 0, fechamentos: 0 }

  for (const nome of [INDICADO, LEAD_DO_PARCEIRO]) {
    const ind = await acharIndicacao(nome)
    if (ind && ind.status !== 'cancelado') {
      await api(`/referrals/${ind.id}`, { method: 'PUT', body: JSON.stringify({ status: 'cancelado' }) })
      contados.indicacoes++
    }
  }

  for (const nome of [INDICADOR, INDICADO, LEAD_DO_PARCEIRO]) {
    const c = await acharCliente(nome)
    if (c) {
      await api(`/clients/${c.id}`, {
        method: 'DELETE',
        body: JSON.stringify({ motivo_tipo: 'limpeza_de_roteiro', motivo_detalhe: 'sonda do roteiro de afiliados' }),
      }).catch(() => null)
      contados.clientes++
    }
    const l = await acharLead(nome)
    if (l) { await api(`/leads/${l.id}`, { method: 'DELETE' }).catch(() => null); contados.leads++ }
  }

  const p = await acharParceiro()
  if (p) { await api(`/indicadores/${p.id}`, { method: 'DELETE' }).catch(() => null); contados.parceiros++ }

  // O fechamento do mes e refeito do zero a cada rodada: `generate` soma o que
  // existe HOJE, e a linha velha de uma rodada apagada ficaria no periodo
  // dizendo que se deve a alguem que nao existe mais.
  const mes = new Date().toISOString().slice(0, 7)
  const f = await api(`/payouts?tipo=indicador&periodo=${mes}`)
  for (const linha of f.data || []) {
    if (!/PADARIA PAO DOURADO|DESPACHANTE ROTA LEGAL/.test(String(linha.pessoa_nome || ''))) continue
    await api(`/payouts/${linha.id}`, { method: 'DELETE' }).catch(() => null)
    contados.fechamentos++
  }
  return contados
}

const PERIODO = new Date().toISOString().slice(0, 7)
const dataBr = (iso) => String(iso).slice(0, 10).split('-').reverse().join('/')
const reais = (v) => `R$ ${Number(v ?? 0).toFixed(2).replace('.', ',')}`

async function main() {
  const proc = await abrirChrome()
  const gravado = {}
  try {
    await cdp('Page.enable')
    await cdp('Runtime.enable')
    await usar(MESA, 'mesa')
    await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })

    await ir(`${BASE}/login`)
    await entrar()
    const limpo = await limparRodadaAnterior()
    console.log(`  limpeza: ${JSON.stringify(limpo)}`)

    // ─── ATO 1: os dois caminhos ──────────────────────────────────────
    await ir(`${BASE}/referrals`)
    await print('programa', 'Programa de Indicacao: o painel do afiliado')

    await ir(`${BASE}/indicadores`)
    await print('parceiros', 'Indicadores (parceiros): o OUTRO caminho')

    // ─── ATO 2: caminho A — o cliente indica ──────────────────────────
    // O cadastro do cliente nao e o assunto deste roteiro (ele e percorrido
    // inteiro no roteiro do ciclo): aqui ele entra pela rota, para o percurso
    // comecar onde o programa de afiliado comeca — um cliente que JA existe.
    const doc = await documentoLivre()
    const criado = await api('/clients', {
      method: 'POST',
      body: JSON.stringify({
        nome: INDICADOR, cpf_cnpj: doc.digitos, telefone: TELEFONE_INDICADOR,
        whatsapp: TELEFONE_INDICADOR, cidade: 'LONDRINA', estado: 'PR',
      }),
    })
    gravado.indicador_id = criado?.data?.id
    console.log(`  cliente indicador #${gravado.indicador_id} (${doc.mascarado})`)

    await ir(`${BASE}/clients`)
    await buscarNaTela('Procurar', 'PAO DOURADO')
    const codigo = await api(`/referrals/code/${gravado.indicador_id}`)
    gravado.codigo = codigo?.data?.referral_code
    gravado.link = codigo?.data?.link
    await medir('O cliente que vai indicar', [
      ['cliente', `#${gravado.indicador_id}`],
      ['codigo de indicacao', gravado.codigo || '(nenhum)', gravado.codigo ? 'bom' : 'mal'],
      ['nasce com o cadastro', 'sim, automatico'],
      ['botao na tela de Clientes', 'NAO EXISTE', 'mal'],
    ])
    await print('cliente-indicador', 'o cliente ja nasce com codigo — e sem onde ve-lo')
    await limparQuadro()
    if (!gravado.link) throw new Error('o cliente nasceu sem codigo de indicacao')

    // A pagina do AMIGO: sem login, no telefone dele.
    await usar(CELULAR, 'celular')
    await ir(gravado.link)
    await print('landing', 'o que o amigo recebe: pagina publica, sem login')

    await escreverPorRotuloAcima('Seu nome', INDICADO)
    await escreverPorRotuloAcima('WhatsApp / Telefone', TELEFONE_INDICADO)
    await escreverPorRotuloAcima('E-mail', 'contato@merceariadoisirmaos.example')
    await escreverPorRotuloAcima('Cidade', 'LONDRINA')
    await escreverPorRotuloAcima('Modelo do veículo', 'FIORINO 2021')
    await print('landing-preenchida', 'so o nome e obrigatorio; o resto ajuda a proposta')

    await clicar('Quero')
      .catch(async () => { await clicar('Enviar') })
    await espera(3500)
    await print('landing-obrigado', 'a indicacao entrou — e o amigo nao viu o painel')

    await usar(MESA, 'mesa')
    await ir(`${BASE}/referrals`)
    const ind = await acharIndicacao(INDICADO)
    if (!ind) throw new Error('a indicacao nao apareceu na consulta')
    gravado.indicacao_id = ind.id
    const leadIndicado = await acharLead(INDICADO)
    gravado.lead_indicado_id = leadIndicado?.id ?? null
    await medir('O que um clique no link criou', [
      ['indicacao', `#${ind.id} ${ind.status}`],
      ['lead', leadIndicado ? `#${leadIndicado.id} ${leadIndicado.estagio}` : '(nenhum)',
        leadIndicado ? 'bom' : 'mal'],
      ['origem do lead', leadIndicado?.origem || '?', leadIndicado?.origem === 'indicacao' ? 'bom' : 'mal'],
      ['recompensa', reais(ind.recompensa_valor), 'mal'],
    ])
    await print('indicacao-pendente', 'duas coisas num clique: o lead e a indicacao')
    await limparQuadro()

    await ir(`${BASE}/leads`)
    await print('lead-no-funil', 'o indicado entra em Novos, marcado como indicacao')

    await ir(`${BASE}/referrals`)
    await clicarNoCartao(INDICADO, 'Qualificar')
    await espera(2500)
    await print('qualificada', 'qualificada: o indicado tem perfil')

    // Converter o LEAD — e medir que a indicacao NAO acompanha.
    await ir(`${BASE}/leads`)
    const abriu = await clicarNoElemento(`[...document.querySelectorAll('div')]
      .filter((d) => (d.textContent || '').trim().startsWith(${JSON.stringify(INDICADO)}))
      .sort((a, b) => a.getBoundingClientRect().height - b.getBoundingClientRect().height)[0]`)
    if (!abriu) throw new Error('nao achei o cartao do lead indicado')
    await espera(1600)
    await js(`window.confirm = () => true`)
    await clicar('Converter em Cliente')
    await espera(3600)

    const indDepois = await acharIndicacao(INDICADO)
    const clienteIndicado = await acharCliente(INDICADO)
    gravado.indicado_virou_cliente = clienteIndicado ? `#${clienteIndicado.id}` : null
    await ir(`${BASE}/referrals`)
    await medir('O ACHADO: converter o lead nao converte a indicacao', [
      ['o indicado virou cliente', gravado.indicado_virou_cliente || '(nao)',
        clienteIndicado ? 'bom' : 'mal'],
      ['a indicacao continua', indDepois?.status || '?', indDepois?.status === 'convertido' ? 'bom' : 'mal'],
      ['data_conversao', indDepois?.data_conversao ? dataBr(indDepois.data_conversao) : '(vazia)',
        indDepois?.data_conversao ? 'bom' : 'mal'],
      ['sem ela, o fechamento', 'nao ve esta indicacao', 'mal'],
    ])
    await print('indicacao-nao-acompanha', 'o lead virou cliente e a indicacao nao soube')
    await limparQuadro()

    await clicarNoCartao(INDICADO, 'Creditar')
    await espera(2000)
    await escreverNaLinha('Valor (R$)', RECOMPENSA_CLIENTE)
    await escreverNaLinha('Como será creditada',
      'Desconto de R$ 50,00 na proxima mensalidade da padaria.', 'textarea')
    await print('creditar', 'quem decide a recompensa e uma pessoa, aqui')

    // "Aplicar", e nao "Salvar": o quadro de creditar e o unico do painel cujo
    // botao de confirmar tem esse nome — e o roteiro parou nele, com razao.
    await clicarNoModal('Aplicar')
    await espera(3500)
    const indCreditada = await acharIndicacao(INDICADO)
    gravado.recompensa_cliente = indCreditada?.recompensa_valor
    await medir('O que o Creditar gravou', [
      ['recompensa', reais(indCreditada?.recompensa_valor), 'bom'],
      ['situacao', indCreditada?.status || '?', indCreditada?.status === 'convertido' ? 'bom' : 'mal'],
      ['data_conversao', indCreditada?.data_conversao ? dataBr(indCreditada.data_conversao) : '(vazia)',
        indCreditada?.data_conversao ? 'bom' : 'mal'],
      ['"aplicada" quer dizer', 'valor decidido, nao pago'],
    ])
    await print('creditada', 'creditada: agora o fechamento enxerga')
    await limparQuadro()

    await clicarNoCartao(INDICADO, 'Link')
    await espera(2000)
    await print('link-do-cliente', 'o link — que so aparece DEPOIS da primeira indicacao')
    await clicarNoModal('Fechar').catch(() => null)
    await espera(1000)

    // ─── ATO 3: caminho B — o parceiro cadastrado ─────────────────────
    await ir(`${BASE}/indicadores`)
    await clicar('+ Novo')
    await espera(2000)
    await escreverNaLinha('Nome', PARCEIRO)
    await escreverNaLinha('Telefone', '43977003300')
    await escreverNaLinha('Cidade', 'LONDRINA')
    await escreverNaLinha('Chave PIX', 'rotalegal@despachante.example')
    await escreverNaLinha('Recompensa por indicação (R$)', RECOMPENSA_PARCEIRO)
    await print('parceiro-novo', 'o parceiro: chave PIX e quanto se combinou')

    await clicar('Salvar')
    await espera(3200)
    const parceiro = await acharParceiro()
    if (!parceiro) throw new Error('o parceiro foi salvo e nao apareceu na consulta')
    gravado.parceiro_id = parceiro.id
    await print('parceiro-salvo', 'cadastrado, com a recompensa combinada')

    await ir(`${BASE}/leads`)
    await clicar('Novo Lead')
    await espera(2200)
    await escreverNaLinha('Nome', LEAD_DO_PARCEIRO)
    await escreverNaLinha('Telefone', '43977004400')
    await escreverNaLinha('Cidade', 'LONDRINA')
    await escreverNaLinha('UF', 'PR')
    const escolhido = await escolherNaLinha('Indicado por', PARCEIRO)
    await medir('O outro caminho: sem link', [
      ['indicado por', escolhido],
      ['origem', 'vira "indicacao" sozinha'],
      ['a recompensa', 'so congela quando GANHAR'],
    ])
    await print('lead-do-parceiro', 'aqui nao ha link: a gestao aponta o parceiro')
    await limparQuadro()

    await clicar('Salvar')
    await espera(3200)
    const leadP = await acharLead(LEAD_DO_PARCEIRO)
    if (!leadP) throw new Error('o lead do parceiro nao apareceu na consulta')
    await medir('Antes de ganhar', [
      ['lead', `#${leadP.id} ${leadP.estagio}`],
      ['indicador_id', String(leadP.indicador_id ?? '(nenhum)'),
        leadP.indicador_id ? 'bom' : 'mal'],
      ['recompensa congelada', leadP.indicador_recompensa ? reais(leadP.indicador_recompensa) : '(ainda nao)'],
    ])
    await print('lead-salvo', 'o vinculo existe; a recompensa ainda nao')
    await limparQuadro()

    const abriuP = await clicarNoElemento(`[...document.querySelectorAll('div')]
      .filter((d) => (d.textContent || '').trim().startsWith(${JSON.stringify(LEAD_DO_PARCEIRO)}))
      .sort((a, b) => a.getBoundingClientRect().height - b.getBoundingClientRect().height)[0]`)
    if (!abriuP) throw new Error('nao achei o cartao do lead do parceiro')
    await espera(1600)
    await js(`window.confirm = () => true`)
    await clicar('Converter em Cliente')
    await espera(3600)
    const leadPDepois = await acharLead(LEAD_DO_PARCEIRO)
    gravado.recompensa_congelada = leadPDepois?.indicador_recompensa
    await ir(`${BASE}/leads`)
    await medir('O que a conversao congelou', [
      ['lead', leadPDepois?.status || '?'],
      ['recompensa congelada', reais(leadPDepois?.indicador_recompensa),
        Number(leadPDepois?.indicador_recompensa) > 0 ? 'bom' : 'mal'],
      ['veio de', 'indicadores.recompensa_padrao'],
      ['e nao muda mais', 'nem se o combinado subir'],
    ])
    await print('recompensa-congelada', 'ganhou: a recompensa vira numero fixo no lead')
    await limparQuadro()

    // ─── ATO 4: o fechamento, e o pagamento ───────────────────────────
    await ir(`${BASE}/fechamentos/indicadores`)
    await print('fechamento-antes', 'Fechamento de Indicadores, antes de apurar')

    await clicar('Gerar / Atualizar')
    await espera(4500)
    const apurado = await api(`/payouts?tipo=indicador&periodo=${PERIODO}`)
    const doCliente = (apurado.data || []).find((l) => String(l.pessoa_nome || '').startsWith(INDICADOR))
    const doParceiro = (apurado.data || []).find((l) => String(l.pessoa_nome || '').startsWith(PARCEIRO))
    gravado.fechamento_cliente = doCliente?.valor_total
    gravado.fechamento_parceiro = doParceiro?.valor_total
    await medir(`Os dois caminhos, no mesmo fechamento (${PERIODO})`, [
      ['cliente que indicou', doCliente ? reais(doCliente.valor_total) : '(nao apareceu)',
        doCliente ? 'bom' : 'mal'],
      ['origem', doCliente?.pessoa_origem || '?'],
      ['parceiro', doParceiro ? reais(doParceiro.valor_total) : '(nao apareceu)',
        doParceiro ? 'bom' : 'mal'],
      ['origem', doParceiro?.pessoa_origem || '?'],
    ])
    await print('fechamento-apurado', 'cliente e parceiro, lado a lado — origens diferentes')
    await limparQuadro()
    if (!doCliente || !doParceiro) throw new Error('o fechamento nao trouxe os dois caminhos')

    await clicarNoCartao(PARCEIRO, 'Pagar')
    await espera(3500)
    const depoisDePagar = await api(`/payouts?tipo=indicador&periodo=${PERIODO}`)
    const pago = (depoisDePagar.data || []).find((l) => String(l.pessoa_nome || '').startsWith(PARCEIRO))
    gravado.parceiro_status = pago?.status
    await medir('O pagamento', [
      ['parceiro', reais(pago?.valor_total)],
      ['situacao', pago?.status || '?', pago?.status === 'pago' ? 'bom' : 'mal'],
      ['pago em', pago?.data_pagamento ? dataBr(pago.data_pagamento) : '(sem data)'],
      ['UMA porta', 'so aqui — nao ha botao gemeo'],
    ])
    await print('pago', 'a recompensa do parceiro, quitada')
    await limparQuadro()

    // A prova do congelamento: subir o combinado NAO reescreve o apurado.
    await api(`/indicadores/${parceiro.id}`, {
      method: 'PUT', body: JSON.stringify({ recompensa_padrao: RECOMPENSA_PARCEIRO_NOVA }),
    })
    await ir(`${BASE}/fechamentos/indicadores`)
    await clicar('Gerar / Atualizar')
    await espera(4500)
    const reapurado = await api(`/payouts?tipo=indicador&periodo=${PERIODO}`)
    const depois = (reapurado.data || []).find((l) => String(l.pessoa_nome || '').startsWith(PARCEIRO))
    gravado.reapurado = depois?.valor_total
    const naoMudou = Number(depois?.valor_total) === Number(doParceiro.valor_total)
    await medir('Subir o combinado reescreve o passado?', [
      ['combinado era', reais(RECOMPENSA_PARCEIRO)],
      ['combinado agora', reais(RECOMPENSA_PARCEIRO_NOVA)],
      ['fechamento do mes', reais(depois?.valor_total), naoMudou ? 'bom' : 'mal'],
      ['veredito', naoMudou ? 'nao mexeu — congelado' : 'MUDOU', naoMudou ? 'bom' : 'mal'],
    ])
    await print('congelado', 'o mes ja apurado nao se reescreve sozinho')
    await limparQuadro()

    await ir(`${BASE}/referrals`)
    await rolarAte('Programa de Indicação')
    await print('programa-no-fim', 'o painel do programa, com a indicacao fechada')

    writeFileSync(join(SAIDA, 'afiliado-indice.json'),
      JSON.stringify({ gravado, prints }, null, 2), 'utf8')
    console.log('\n  gravado: ' + JSON.stringify(gravado))
    console.log(`  indice: ${join(SAIDA, 'afiliado-indice.json')}`)
  } finally {
    try { ws?.close() } catch { /* ok */ }
    proc.kill()
  }
}

main().catch((e) => { console.error('FALHOU no passo ' + passo + ': ' + e.message); process.exitCode = 1 })
