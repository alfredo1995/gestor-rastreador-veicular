#!/usr/bin/env node
/**
 * OS DOIS DEFEITOS DO CADASTRO DE LEAD, REPRODUZIDOS NA TELA — o telefone que
 * perde digito e o horario que anda tres horas a cada Salvar.
 *
 * ─── Por que percorrer em vez de descrever ───────────────────────────
 *
 * Os dois chegaram como relato ("esta ficando salvo como (55) 119917858",
 * "o agendamento fica trocando o horario") e os dois tem a mesma assinatura:
 * **ninguem recebe erro**. A tela responde 200, diz "salvo", e o estrago so
 * aparece na hora de ligar para o cliente ou de chegar na visita. Roteiro
 * escrito a mao mostraria a tela que alguem imaginou; este mostra o que o
 * servidor devolveu, com o print de cada passo.
 *
 * Ele reproduz de proposito, e nao conserta nada: e o "antes" contra o qual a
 * correcao vai ser conferida. Rodar depois do deploy da correcao e o "depois".
 *
 * ─── O que ele exercita ──────────────────────────────────────────────
 *
 * TELEFONE — quatro entradas no mesmo campo, lendo a mascara em cada uma:
 *   11991785801    celular daqui, 11 digitos        (tem de ficar inteiro)
 *   5511991785801  o mesmo numero com o 55 do pais  (o caso do relato)
 *   +55 11 99178-5801  o mesmo, ja mascarado        (mesma conta, outra forma)
 *   1133334444     fixo de 10 digitos               (nao pode virar celular)
 * E uma quinta pela PORTA, sem passar pela tela: `POST /api/leads` com o
 * telefone cru. E ali que as 1.018 linhas da empresa 65 entraram — por
 * planilha, nao digitadas —, entao conferir so o teclado nao cobre o defeito.
 *
 * HORARIO — a Proxima Acao do lead, que e o `datetime-local` que a vendedora
 * chama de agendamento. Marca 14:30, salva, reabre; salva de novo, reabre. Se
 * o horario andar, ele anda de novo — e o roteiro mostra as duas voltas,
 * porque "mudou uma vez" e "anda a cada Salvar" sao defeitos diferentes e
 * levam a causas diferentes.
 *
 * ─── Onde ele roda, e onde NAO roda ──────────────────────────────────
 *
 * So na empresa 66 (TESTE GERAL). O relato veio da 65 (DRIVE RASTREAMENTO),
 * que e CLIENTE REAL e nao se toca — regra do dono desde 08/09/2026. O
 * roteiro ESCREVE: cria um lead de sonda, salva duas vezes e apaga no fim.
 * O nome do lead e fixo para ele reencontrar e limpar a sonda da rodada
 * anterior antes de comecar.
 *
 * ─── Uso ─────────────────────────────────────────────────────────────
 *
 *   SENHA='...' node scripts/roteiros/percorrer-telefone-e-horario.mjs
 *
 * Prints em `Downloads/telhora-NN-*.png`. Depois:
 *   python scripts/roteiros/montar-artefato.py roteiro-telefone-e-horario.json saida.html
 *
 * O tema vai fixado em CLARO (`Emulation.setEmulatedMedia`): o painel segue o
 * sistema, e print no tema errado e print de outra tela.
 */
import { spawn } from 'node:child_process'
import { writeFileSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const BASE = process.env.BASE || 'https://painel.rastor.com.br'
const EMAIL = process.env.EMAIL || 'admin.geral@rastor.com.br'
const SENHA = process.env.SENHA
const LEAD = process.env.LEAD || 'SONDA TELEFONE E HORARIO'
if (!SENHA) { console.error('falta SENHA'); process.exit(1) }

/**
 * A empresa onde isto pode rodar. Guarda explicita, e nao comentario: o login
 * do `.env` de alguem ja apontou para producao antes, e aqui o roteiro
 * ESCREVE. Ver memory/nunca-testar-com-cliente-real.
 */
const TENANT_PERMITIDO = 66

const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORTA = 9365
const AQUI = import.meta.dirname
const PERFIL = join(AQUI, 'perfil-telhora')
const SAIDA = process.env.SAIDA || join(homedir(), 'Downloads')
const LARGURA = 1366
const ALTURA = 940

let ws, proxId = 1
const pendentes = new Map()
let passo = 0
let token = ''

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
  const arquivo = `telhora-${String(passo).padStart(2, '0')}-${nome}.png`
  await js(`(() => {
    document.getElementById('faixa-print')?.remove()
    const d = document.createElement('div')
    d.id = 'faixa-print'
    d.style.cssText = 'position:fixed;z-index:2147483647;left:0;right:0;bottom:0;background:#0b0b0f;color:#fff;font:600 12px/1.4 "Segoe UI",system-ui,sans-serif;padding:6px 14px;display:flex;justify-content:space-between;gap:12px'
    d.innerHTML = ${JSON.stringify(`<span>painel.rastor.com.br &middot; empresa 66 (TESTE GERAL)</span><span style="color:#8e8e93">${nota}</span>`)}
    document.body.appendChild(d)
    return true
  })()`)
  await espera(250)
  const r = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  writeFileSync(join(SAIDA, arquivo), Buffer.from(r.data, 'base64'))
  await js(`document.getElementById('faixa-print')?.remove()`)
  console.log(`  ${arquivo}  ${nota}`)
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

/** input/textarea achado pelo ROTULO do campo. */
async function escreverPorRotulo(rotulo, valor) {
  const ok = await js(`(() => {
    const rot = ${JSON.stringify(rotulo)}
    const alvo = [...document.querySelectorAll('input, textarea')].find((c) => {
      const texto = ((c.closest('label') || c.parentElement)?.textContent || '').trim()
      return texto.startsWith(rot)
    })
    if (!alvo) return false
    const proto = alvo.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(alvo, ${JSON.stringify(valor)})
    alvo.dispatchEvent(new Event('input', { bubbles: true }))
    alvo.scrollIntoView({ block: 'center' })
    return true
  })()`)
  if (!ok) throw new Error(`nao achei o campo "${rotulo}"`)
  await espera(500)
}

/** O que o campo MOSTRA depois da mascara — a medida que interessa. */
async function lerCampo(rotulo) {
  return js(`(() => {
    const rot = ${JSON.stringify(rotulo)}
    const alvo = [...document.querySelectorAll('input, textarea')].find((c) => {
      const texto = ((c.closest('label') || c.parentElement)?.textContent || '').trim()
      return texto.startsWith(rot)
    })
    return alvo ? alvo.value : null
  })()`)
}

/**
 * O quadro de medicao, desenhado NA PAGINA antes do print.
 *
 * Ele mora em BAIXO E A ESQUERDA, por cima da barra de menu — que nao carrega
 * prova nenhuma. No canto superior direito, que era onde ele estava na
 * primeira rodada, ele cobria o botao Salvar do formulario: o print perdia
 * justamente o controle que a pessoa aperta no passo seguinte.
 *
 * Sem ele o print mostra um campo com um numero e nada mais: quem le depois
 * nao sabe o que foi digitado, nem o que se esperava. Print que nao carrega a
 * entrada, o esperado e o obtido nao prova nada — e esse e justamente o tipo
 * de evidencia que estes dois defeitos precisam, porque os dois respondem 200.
 */
async function medir(titulo, linhas) {
  await js(`(() => {
    document.getElementById('quadro-medida')?.remove()
    const d = document.createElement('div')
    d.id = 'quadro-medida'
    d.style.cssText = 'position:fixed;z-index:2147483646;left:14px;bottom:46px;width:360px;background:#0b0b0f;color:#fff;border-radius:12px;padding:12px 14px;font:13px/1.55 Consolas,ui-monospace,monospace;box-shadow:0 12px 40px rgba(0,0,0,.45)'
    d.innerHTML = ${JSON.stringify(titulo)}.length
      ? '<div style="font:700 12px/1.4 \\'Segoe UI\\',system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#8e8e93;margin-bottom:8px">' + ${JSON.stringify(titulo)} + '</div>'
      : ''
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

async function limparQuadro() {
  await js(`document.getElementById('quadro-medida')?.remove()`)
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
  // Falha ALTO. Uma conferencia que leu 401 como "lista vazia" ja fez um seed
  // correto parecer quebrado — ver memory/ESTADO-ATUAL (08/10/2026).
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
      `Abortado: este roteiro ESCREVE e so roda na empresa ${TENANT_PERMITIDO}; ` +
      `o login ${EMAIL} e da empresa ${usuario.tenant_id}.`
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

/** Apaga a sonda da rodada anterior, para o roteiro ser repetivel. */
async function limparSonda() {
  const r = await api(`/leads?per_page=200&search=${encodeURIComponent(LEAD)}`)
  const achados = (r.data || []).filter((l) => String(l.nome || '').startsWith(LEAD))
  for (const l of achados) await api(`/leads/${l.id}`, { method: 'DELETE' })
  return achados.length
}

async function acharSonda() {
  const r = await api(`/leads?per_page=200&search=${encodeURIComponent(LEAD)}`)
  return (r.data || []).find((l) => String(l.nome || '').startsWith(LEAD)) || null
}

/**
 * Clique de MOUSE DE VERDADE, pelo protocolo — nao o `.click()` do DOM.
 *
 * O cartao do funil e um `div` com `onClick`, e evento sintetico nem sempre
 * chega ao React nele (ver memory/clique-sintetico-nao-abre-o-cartao). Pelo
 * CDP o navegador entrega um clique igual ao de uma pessoa, e o passo falha
 * alto quando o elemento nao existe, em vez de seguir para o proximo e
 * reclamar de outra coisa — foi assim que este roteiro acusou "nao achei
 * Editar" quando o problema era o cartao que nunca abriu.
 */
async function clicarNoElemento(expressaoQueAchaOElemento) {
  const caixa = await js(`(() => {
    const alvo = ${expressaoQueAchaOElemento}
    if (!alvo) return null
    alvo.scrollIntoView({ block: 'center' })
    const r = alvo.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  })()`)
  if (!caixa) return false
  await espera(400)
  for (const type of ['mousePressed', 'mouseReleased']) {
    await cdp('Input.dispatchMouseEvent', {
      type, x: Math.round(caixa.x), y: Math.round(caixa.y),
      button: 'left', clickCount: 1,
    })
  }
  await espera(1200)
  return true
}

/** Abre a sonda no formulario de edicao, pelo cartao do funil. */
async function abrirSondaParaEditar() {
  await ir(`${BASE}/leads`)
  const abriu = await clicarNoElemento(`[...document.querySelectorAll('div')]
    .filter((d) => (d.textContent || '').trim().startsWith(${JSON.stringify(LEAD)}))
    .sort((a, b) => a.getBoundingClientRect().height - b.getBoundingClientRect().height)[0]`)
  if (!abriu) throw new Error('nao achei o cartao da sonda no funil')
  await espera(1800)
  const temFicha = await js(`/Editar/.test(document.body.innerText)`)
  if (!temFicha) throw new Error('o cartao foi clicado mas a ficha nao abriu')
  await clicar('Editar')
  await espera(1800)
}

/** O horario que o roteiro marca: amanha, 14:30 — hora redonda e de dia. */
const MARCADO = (() => {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  const dd = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${dd(d.getMonth() + 1)}-${dd(d.getDate())}T14:30`
})()

async function main() {
  const proc = await abrirChrome()
  try {
    await cdp('Page.enable')
    await cdp('Runtime.enable')
    await cdp('Emulation.setDeviceMetricsOverride', { width: LARGURA, height: ALTURA, deviceScaleFactor: 1, mobile: false })
    await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })

    await ir(`${BASE}/login`)
    await print('login', 'a porta de entrada')

    const usuario = await entrar()
    console.log(`  entrou como ${usuario.nome} (empresa ${usuario.tenant_id})`)
    const apagados = await limparSonda()
    if (apagados) console.log(`  ${apagados} sonda(s) da rodada anterior apagada(s)`)

    await ir(`${BASE}/leads`)
    await print('funil', 'o funil de vendas, onde o lead nasce')

    // ── ATO 1: o telefone, entrada por entrada ──
    await clicar('Novo Lead')
    await espera(2000)
    await print('form-vazio', 'o cadastro do lead, com Telefone e WhatsApp mascarados')

    await escreverPorRotulo('Nome', LEAD)

    const CASOS = [
      ['11991785801', '(11) 99178-5801', 'celular daqui, 11 digitos'],
      ['5511991785801', '(11) 99178-5801', 'o mesmo numero com o 55 do pais'],
      ['+55 11 99178-5801', '(11) 99178-5801', 'o mesmo, ja mascarado com o pais'],
      ['1133334444', '(11) 3333-4444', 'fixo de 10 digitos'],
    ]
    const medidas = []
    for (const [entrada, esperado, legenda] of CASOS) {
      await escreverPorRotulo('Telefone', '')
      await escreverPorRotulo('Telefone', entrada)
      const obtido = await lerCampo('Telefone')
      const bate = obtido === esperado
      medidas.push({ entrada, esperado, obtido, bate, legenda })
      await medir('Telefone — o que o campo mostra', [
        ['digitado', entrada, 'neutro'],
        ['esperado', esperado, 'neutro'],
        ['na tela', obtido || '(vazio)', bate ? 'bom' : 'mal'],
        ['veredito', bate ? 'confere' : 'NAO CONFERE', bate ? 'bom' : 'mal'],
      ])
      await print(`telefone-${entrada.replace(/[^0-9]/g, '').slice(0, 13)}`, legenda)
      await limparQuadro()
      console.log(`  telefone ${entrada} -> ${obtido} ${bate ? 'OK' : '<< NAO CONFERE'}`)
    }

    // Fica com o caso do relato no campo: e ele que vai para o banco.
    await escreverPorRotulo('Telefone', '')
    await escreverPorRotulo('Telefone', '5511991785801')
    await escreverPorRotulo('WhatsApp', '5511991785801')

    // ── ATO 2: o horario, antes de salvar ──
    await escreverPorRotulo('Próxima Ação', MARCADO)
    const antes = await lerCampo('Próxima Ação')
    await medir('Proxima Acao — antes de salvar', [
      ['marcado', MARCADO.replace('T', ' '), 'neutro'],
      ['no campo', (antes || '').replace('T', ' '), 'neutro'],
    ])
    await print('horario-marcado', 'o agendamento como a vendedora marcou: 14:30')
    await limparQuadro()

    await clicar('Salvar')
    await espera(3000)
    await print('salvo', 'a tela diz salvo, sem erro nenhum')

    // ── ATO 3: o que o servidor guardou ──
    const gravado = await api(`/leads?per_page=200&search=${encodeURIComponent(LEAD)}`)
    const sonda = (gravado.data || []).find((l) => String(l.nome || '').startsWith(LEAD))
    if (!sonda) throw new Error('a sonda nao apareceu na API depois de salvar')
    console.log(`  API: telefone=${sonda.telefone}  proxima_acao=${sonda.proxima_acao}`)

    // O JSON cru desenhado NA PAGINA: e a "verificacao tecnica" do roteiro —
    // o que a aba Network mostraria, no mesmo print da tela.
    //
    // O texto e montado AQUI e vai como UMA string: montar a quebra de linha
    // dentro do template que vira codigo na pagina obriga a escapar a barra
    // duas vezes, e foi exatamente onde este passo quebrou na primeira rodada.
    const amostra = {
      id: sonda.id, nome: sonda.nome, telefone: sonda.telefone,
      whatsapp: sonda.whatsapp, proxima_acao: sonda.proxima_acao,
    }
    const textoDaResposta = [
      `GET /api/leads?search=${LEAD}   —   o que o servidor devolve`,
      '',
      JSON.stringify(amostra, null, 2),
      '',
      `proxima_acao no relogio de Sao Paulo:  ${new Date(sonda.proxima_acao).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`,
      `marcado no formulario:                 ${MARCADO.replace('T', ' ')}`,
    ].join(String.fromCharCode(10))
    await js(`(() => {
      document.getElementById('resposta-api')?.remove()
      const d = document.createElement('div')
      d.id = 'resposta-api'
      d.style.cssText = 'position:fixed;z-index:2147483646;inset:60px 80px auto 80px;background:#0b0b0f;color:#d7dbe3;border-radius:14px;padding:18px 22px;font:13px/1.7 Consolas,ui-monospace,monospace;box-shadow:0 20px 60px rgba(0,0,0,.5);white-space:pre-wrap'
      d.textContent = ${JSON.stringify(textoDaResposta)}
      document.body.appendChild(d)
      return true
    })()`)
    await print('resposta-api', 'o registro como a API devolve — telefone e instante')
    await js(`document.getElementById('resposta-api')?.remove()`)

    // ── ATO 4: reabrir. O horario andou? ──
    await abrirSondaParaEditar()
    const depois1 = await lerCampo('Próxima Ação')
    const telefoneNaEdicao = await lerCampo('Telefone')
    const andou1 = depois1 !== MARCADO
    await medir('Reabrindo o mesmo lead', [
      ['marcado', MARCADO.replace('T', ' '), 'neutro'],
      ['reabriu em', (depois1 || '').replace('T', ' '), andou1 ? 'mal' : 'bom'],
      ['telefone', telefoneNaEdicao || '(vazio)', 'neutro'],
      ['veredito', andou1 ? 'ANDOU' : 'ficou', andou1 ? 'mal' : 'bom'],
    ])
    await print('reabriu', 'primeira reabertura: o horario mudou sozinho?')
    await limparQuadro()
    console.log(`  reabriu em ${depois1} (marcado ${MARCADO}) ${andou1 ? '<< ANDOU' : 'ok'}`)

    // ── ATO 5: salvar DE NOVO, sem tocar no horario ──
    await clicar('Salvar')
    await espera(3000)
    await abrirSondaParaEditar()
    const depois2 = await lerCampo('Próxima Ação')
    const andou2 = depois2 !== depois1
    await medir('Salvar de novo, sem tocar no campo', [
      ['marcado', MARCADO.replace('T', ' '), 'neutro'],
      ['1a reabertura', (depois1 || '').replace('T', ' '), andou1 ? 'mal' : 'bom'],
      ['2a reabertura', (depois2 || '').replace('T', ' '), andou2 ? 'mal' : 'bom'],
      ['veredito', andou2 ? 'ANDA A CADA SALVAR' : (andou1 ? 'andou uma vez so' : 'ficou'), andou2 || andou1 ? 'mal' : 'bom'],
    ])
    await print('segunda-volta', 'segunda volta: anda de novo, ou parou?')
    await limparQuadro()
    console.log(`  segunda volta: ${depois2} ${andou2 ? '<< ANDOU DE NOVO' : 'parou'}`)

    await clicar('Cancelar').catch(() => {})
    await espera(800)

    // ── ATO 6: a porta de tras — telefone cru pela API ──
    const crua = await api('/leads', {
      method: 'POST',
      body: JSON.stringify({
        nome: `${LEAD} VIA API`,
        telefone: '5511991785801',
        whatsapp: '+55 11 99178-5801',
        estagio: 'novo',
        origem: 'site',
      }),
    })
    const idCru = crua?.data?.id
    const lidoCru = await api(`/leads/${idCru}`)
    const dCru = lidoCru.data || lidoCru
    console.log(`  via API: telefone=${dCru.telefone}  whatsapp=${dCru.whatsapp}`)

    await ir(`${BASE}/leads`)
    await medir('Pela API, sem passar pela tela', [
      ['enviado', '5511991785801', 'neutro'],
      ['gravado', dCru.telefone || '(vazio)', dCru.telefone === '11991785801' ? 'bom' : 'mal'],
      ['whatsapp enviado', '+55 11 99178-5801', 'neutro'],
      ['whatsapp gravado', dCru.whatsapp || '(vazio)', dCru.whatsapp === '11991785801' ? 'bom' : 'mal'],
    ])
    await print('via-api', 'a porta por onde as 1.018 linhas entraram')
    await limparQuadro()

    await ir(`${BASE}/leads`)
    await print('funil-com-sonda', 'os dois leads de sonda no funil, como qualquer um os ve')

    // ── Limpeza: a sonda nao fica ──
    const apagadosNoFim = await limparSonda()
    console.log(`  sondas apagadas no fim: ${apagadosNoFim}`)

    // ── O resumo, para colar no artefato ──
    console.log('\n===== MEDIDO =====')
    for (const m of medidas) {
      console.log(`telefone  ${m.entrada.padEnd(18)} -> ${String(m.obtido).padEnd(20)} ${m.bate ? 'confere' : 'NAO CONFERE (esperado ' + m.esperado + ')'}`)
    }
    console.log(`horario   marcado ${MARCADO}`)
    console.log(`horario   1a reabertura ${depois1} ${andou1 ? 'ANDOU' : 'ok'}`)
    console.log(`horario   2a reabertura ${depois2} ${andou2 ? 'ANDOU DE NOVO' : 'parou'}`)
    console.log(`api       telefone cru 5511991785801 -> ${dCru.telefone}`)
    console.log(`api       whatsapp +55 11 99178-5801 -> ${dCru.whatsapp}`)
    console.log(`producao  ${(await (await fetch(`${BASE}/api/health`)).json()).codigo?.commit}`)
  } finally {
    try { ws?.close() } catch { /* ok */ }
    proc.kill()
  }
}

main().catch((e) => { console.error('FALHOU no passo ' + passo + ': ' + e.message); process.exitCode = 1 })
