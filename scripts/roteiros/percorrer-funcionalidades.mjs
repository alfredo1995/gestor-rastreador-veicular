#!/usr/bin/env node
/**
 * O ROTEIRO DE TESTE DE FUNCIONALIDADE — a volta COMPLETA pelo sistema, uma
 * tela por vez, com o print de cada uma.
 *
 * Os outros roteiros desta pasta EXECUTAM um lado do dia (o celular do
 * tecnico, a mesa do escritorio, o funil de quem vende). Este e diferente de
 * proposito: ele so ABRE e FOTOGRAFA. O documento que sai dele e para uma
 * PESSOA executar — e quem vai executar precisa reconhecer a tela antes de
 * clicar, nao ler o relato de um clique que outro ja deu.
 *
 * Por isso ele e SO-LEITURA: nenhuma linha do banco muda. Formulario aberto
 * (Novo lead, Nova ordem) e fotografado VAZIO e fechado sem Salvar — e onde a
 * pessoa vai digitar, e e o unico lugar em que a foto de uma lista nao basta.
 *
 * Isso tem um motivo pratico: um roteiro que escreve so pode rodar na empresa
 * de teste e so uma vez por rodada; este pode ser refeito a qualquer hora,
 * inclusive depois de um deploy, para conferir que as 40 telas continuam
 * abrindo. Foi assim que se descobriu, duas vezes, tela que o build compilava
 * e que nao abria (memory/MEMORY.md -> build-ok-nao-prova-que-abre).
 *
 * Saida: `Downloads/teste-NN-<nome>.png` + `Downloads/teste-indice.json` (o
 * indice guarda a LARGURA de cada print, porque o percurso troca de janela no
 * meio — quatro telas sao de celular — e `montar-funcionalidades.py` tira dali
 * se o print desce para baixo do texto ou fica na coluna estreita).
 *
 * Uso:
 *   SENHA='...' SENHA_TECNICO='...' SENHA_VENDEDOR='...' \
 *     node scripts/roteiros/percorrer-funcionalidades.mjs
 *
 * O tema e fixado em CLARO por `Emulation.setEmulatedMedia`: desde 07/10 o
 * painel nao segue mais o sistema operacional, mas a trava continua aqui para
 * o caso de a maquina que grava estar no escuro — print no tema errado e
 * print de outra tela.
 */
import { spawn } from 'node:child_process'
import { writeFileSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const BASE = process.env.BASE || 'https://painel.rastor.com.br'
const CONTAS = {
  admin: { email: process.env.EMAIL || 'admin.geral@rastor.com.br', senha: process.env.SENHA },
  tecnico: { email: process.env.EMAIL_TECNICO || 'tecnico.geral@rastor.com.br', senha: process.env.SENHA_TECNICO || process.env.SENHA },
  vendedor: { email: process.env.EMAIL_VENDEDOR || 'vendedor.geral@rastor.com.br', senha: process.env.SENHA_VENDEDOR || process.env.SENHA },
  financeiro: { email: process.env.EMAIL_FINANCEIRO || 'financeiro.geral@rastor.com.br', senha: process.env.SENHA_FINANCEIRO || process.env.SENHA },
}
if (!CONTAS.admin.senha) { console.error('falta SENHA (a conta de administracao)'); process.exit(1) }

const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORTA = Number(process.env.PORTA || 9357)
const AQUI = import.meta.dirname
const PERFIL = join(AQUI, 'perfil-funcionalidades')
const SAIDA = join(homedir(), 'Downloads')
const COMPUTADOR = { largura: 1366, altura: 940, movel: false }
const CELULAR = { largura: 412, altura: 915, movel: true }

let ws, proxId = 1
const pendentes = new Map()
let passo = 0
let janela = COMPUTADOR
const indice = []

function cdp(method, params = {}) {
  const id = proxId++
  ws.send(JSON.stringify({ id, method, params }))
  return new Promise((ok, erro) => {
    pendentes.set(id, { ok, erro })
    setTimeout(() => { if (pendentes.has(id)) { pendentes.delete(id); erro(new Error('timeout ' + method)) } }, 60000)
  })
}

async function js(expression) {
  const r = await cdp('Runtime.evaluate', { expression, returnByValue: true })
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
    `--window-size=${COMPUTADOR.largura},${COMPUTADOR.altura}`, '--hide-scrollbars',
    '--force-device-scale-factor=1', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--force-color-profile=srgb', 'about:blank',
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

async function trocarJanela(nova) {
  janela = nova
  await cdp('Emulation.setDeviceMetricsOverride', {
    width: nova.largura, height: nova.altura, deviceScaleFactor: 1, mobile: nova.movel,
  })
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
  await espera(1800)
}

/**
 * Clique de VERDADE, com o mouse, no lugar onde o elemento esta.
 *
 * `.click()` por JS nao chega ao React quando quem escuta e um `div onClick` —
 * e os cartoes da grade nova sao justamente isso (memory/MEMORY.md ->
 * clique-sintetico-nao-abre-o-cartao). Entao: acha, rola para o meio, mede, e
 * despacha pressionar+soltar nas coordenadas.
 */
async function clicarDeVerdade(texto, seletor = 'button, a, .ios-card, [role="button"], li') {
  const caixa = await js(`(() => {
    const alvo = [...document.querySelectorAll(${JSON.stringify(seletor)})]
      .find((e) => (e.textContent || '').trim().includes(${JSON.stringify(texto)}) && e.offsetParent !== null)
    if (!alvo) return null
    alvo.scrollIntoView({ block: 'center' })
    const r = alvo.getBoundingClientRect()
    return { x: Math.round(r.left + Math.min(r.width / 2, 60)), y: Math.round(r.top + r.height / 2) }
  })()`)
  if (!caixa) return false
  await espera(500)
  const depois = await js(`(() => {
    const alvo = [...document.querySelectorAll(${JSON.stringify(seletor)})]
      .find((e) => (e.textContent || '').trim().includes(${JSON.stringify(texto)}) && e.offsetParent !== null)
    if (!alvo) return null
    const r = alvo.getBoundingClientRect()
    return { x: Math.round(r.left + Math.min(r.width / 2, 60)), y: Math.round(r.top + r.height / 2) }
  })()`)
  const p = depois || caixa
  for (const type of ['mousePressed', 'mouseReleased']) {
    await cdp('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 })
  }
  await espera(1600)
  return true
}

/** Clique por seletor CSS (o sino da barra superior nao tem texto). */
async function clicarSeletor(seletor) {
  const p = await js(`(() => {
    const a = document.querySelector(${JSON.stringify(seletor)})
    if (!a) return null
    const r = a.getBoundingClientRect()
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
  })()`)
  if (!p) return false
  for (const type of ['mousePressed', 'mouseReleased']) {
    await cdp('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 })
  }
  await espera(1400)
  return true
}

/** Fecha modal sem salvar — o roteiro e so-leitura. */
async function fecharModal() {
  await js(`(() => {
    const b = [...document.querySelectorAll('button')]
      .find((x) => /^(Cancelar|Fechar|×|✕)$/.test((x.textContent || '').trim()))
    if (b) { b.click(); return true }
    return false
  })()`)
  await espera(900)
}

async function print(nome, nota) {
  passo++
  const arquivo = `teste-${String(passo).padStart(2, '0')}-${nome}.png`
  await js(`(() => {
    document.getElementById('faixa-print')?.remove()
    const d = document.createElement('div')
    d.id = 'faixa-print'
    d.style.cssText = 'position:fixed;z-index:2147483647;left:0;right:0;bottom:0;background:#0b0b0f;color:#fff;font:600 11px/1.35 "Segoe UI",system-ui,sans-serif;padding:5px 12px;display:flex;justify-content:space-between;gap:10px'
    d.innerHTML = ${JSON.stringify(`<span>painel.rastor.com.br</span><span style="color:#8e8e93">${nota}</span>`)}
    document.body.appendChild(d)
    return true
  })()`)
  await espera(250)
  const r = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  writeFileSync(join(SAIDA, arquivo), Buffer.from(r.data, 'base64'))
  await js(`document.getElementById('faixa-print')?.remove()`)
  const url = await js('location.pathname')
  /* O TEXTO da tela vai junto no indice, e nao so o PNG. Duas razoes: quem
     escreve o roteiro precisa citar o que a tela realmente diz (prometer um
     botao que nao existe manda a pessoa procurar o que nao esta la), e uma
     rodada futura compara com esta — tela que esvaziou continua rendendo um
     print bonito, e so o texto denuncia. */
  const texto = await js(`(() => {
    const alvo = document.querySelector('.ios-main') || document.querySelector('main') || document.body
    return (alvo.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 900)
  })()`).catch(() => '')
  indice.push({ n: passo, arquivo: arquivo.replace(/\.png$/, ''), nome, nota, rota: url, largura: janela.largura, texto })
  console.log(`  ${arquivo}  ${nota}`)
}

/** Rola ate o primeiro elemento que contenha o texto (sem clicar). */
async function rolarAte(texto) {
  const achou = await js(`(() => {
    const alvo = [...document.querySelectorAll('h1, h2, h3, button, .ios-card, label')]
      .find((e) => (e.textContent || '').includes(${JSON.stringify(texto)}) && e.offsetParent !== null)
    if (alvo) alvo.scrollIntoView({ block: 'center' })
    return !!alvo
  })()`)
  await espera(800)
  return achou
}

/** Troca a sessao do navegador pela de outro perfil, sem passar pela tela. */
async function entrarComo(perfil) {
  const conta = CONTAS[perfil]
  if (!conta?.senha) throw new Error(`falta a senha de ${perfil}`)
  const resp = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: conta.email, senha: conta.senha }),
  })
  const login = await resp.json()
  if (!login?.data?.access_token) throw new Error(`login de ${perfil} falhou: ${JSON.stringify(login).slice(0, 200)}`)
  await js(`(() => {
    localStorage.setItem('rastor_token', ${JSON.stringify(login.data.access_token)})
    localStorage.setItem('rastor_user', ${JSON.stringify(JSON.stringify(login.data.user))})
    localStorage.setItem('rastor_instalar_dispensado_em', String(Date.now()))
    return true
  })()`)
  console.log(`\n== sessao: ${perfil} (${conta.email}) ==`)
  return login.data.access_token
}

/**
 * A ordem que o tecnico vai abrir no telefone.
 *
 * Perguntada a API, nunca escolhida a dedo: numero de ordem escrito no
 * programa envelhece na rodada seguinte (a de ontem fecha, e o print passa a
 * mostrar uma ordem concluida onde o texto promete o check-list). Pede-se uma
 * ABERTA; se nao houver, serve a primeira que vier — e melhor fotografar uma
 * concluida do que parar o percurso.
 */
async function ordemDoTecnico(token) {
  const r = await fetch(`${BASE}/api/service-orders?per_page=30`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  const lista = (await r.json())?.data || []
  const viva = lista.find((o) => o.status === 'aberta' || o.status === 'em_andamento')
  return (viva || lista[0])?.id || null
}

/* ── O percurso ──────────────────────────────────────────────────────────── */

/** Telas que se fotografa abrindo e mais nada — a maioria. */
const TELAS_ADMIN = [
  ['/', 'painel', 'O painel: os numeros do dia'],
  ['/leads', 'funil', 'Funil de vendas: o lead por estagio'],
  ['/clients', 'clientes', 'Clientes: a carteira da empresa'],
  ['/plans', 'planos', 'Planos: a tabela de precos'],
  ['/referrals', 'indicacoes', 'Indicacoes: quem trouxe quem'],
  ['/contracts', 'contratos', 'Contratos: emitir, enviar, acompanhar a assinatura'],
  ['/devices', 'rastreadores', 'Rastreadores: o estoque de aparelhos'],
  ['/chips', 'chips', 'Chips: linha, ICCID e operadora'],
  ['/vehicle-assembly', 'montagem', 'Montagem: rastreador + chip + placa'],
  ['/vehicles', 'veiculos', 'Veiculos: a placa, o plano e a ativacao'],
  ['/service-orders', 'ordens', 'Ordens de servico: a fila do campo'],
  ['/agenda', 'agenda', 'Agenda: o dia de cada tecnico'],
  ['/installers', 'instaladores', 'Instaladores: quem atende em campo'],
  ['/installation-points', 'pontos', 'Pontos de instalacao: onde se atende'],
  ['/invoices', 'faturas', 'Faturas: o que a empresa tem a receber'],
  ['/cobrancas', 'cobrancas', 'Cobrancas: o que foi ao gateway'],
  ['/dunning', 'regua', 'Regua de cobranca: os passos do atraso'],
  ['/expenses', 'despesas', 'Despesas: o que a empresa tem a pagar'],
  ['/cashflow', 'caixa', 'Fluxo de caixa: entrou, saiu, sobrou'],
  ['/comissoes', 'comissoes', 'Comissoes: o que cada vendedor ganhou'],
  ['/fechamentos/vendedores', 'fechamentos', 'Fechamentos: o pagamento do mes'],
  ['/tracking', 'mapa', 'Rastreamento: a frota no mapa'],
  ['/reports', 'relatorios', 'Relatorios: o que se exporta'],
  ['/strategic', 'estrategico', 'Painel estrategico: a empresa em tendencia'],
  ['/support-tickets', 'suporte', 'Suporte: os chamados abertos'],
  ['/nps', 'nps', 'NPS: a nota que o cliente deu'],
  ['/whatsapp', 'whatsapp', 'WhatsApp: a fila de mensagens'],
  ['/auditoria', 'auditoria', 'Auditoria: quem mexeu em que'],
  ['/users', 'usuarios', 'Usuarios: quem entra e com qual perfil'],
  ['/integrations', 'integracoes', 'Integracoes: plataforma, cobranca, mensagem'],
  ['/settings', 'parametros', 'Parametros: as regras desta empresa'],
  ['/minha-conta', 'minha-conta', 'Minha conta: senha e dados de quem usa'],
]

async function main() {
  const proc = await abrirChrome()
  try {
    await cdp('Page.enable')
    await cdp('Runtime.enable')
    await trocarJanela(COMPUTADOR)
    await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })

    // ── A porta ──
    await ir(`${BASE}/login`)
    await print('login', 'A entrada: e-mail e senha')

    await entrarComo('admin')

    // ── O formulario de lead, aberto vazio (e onde a pessoa digita) ──
    await ir(`${BASE}/leads`)
    if (await clicarDeVerdade('Novo')) {
      await print('lead-novo', 'O cadastro de lead, em secoes')
      await fecharModal()
    }

    // ── As telas, uma a uma ──
    for (const [rota, nome, nota] of TELAS_ADMIN) {
      await ir(`${BASE}${rota}`)
      await print(nome, nota)
    }

    // ── A ordem de servico, com o formulario aberto ──
    await ir(`${BASE}/service-orders`)
    if (await clicarDeVerdade('Nova ordem')) {
      await print('ordem-nova', 'A ordem: cliente, placa, tecnico, dia e hora')
      await fecharModal()
    }

    // ── O sino da barra superior (o aviso que antes so vivia numa tela) ──
    await ir(`${BASE}/`)
    if (await clicarSeletor('.topbar-sino-btn')) {
      await print('sino', 'O sino: os ultimos avisos, de qualquer tela')
    }

    // ── O que o cliente final ve, sem login ──
    await ir(`${BASE}/portal/conferir`)
    await print('conferir-contrato', 'Pagina publica: conferir um contrato assinado')

    // ── O celular do tecnico ──
    await trocarJanela(CELULAR)
    await ir(`${BASE}/login`)
    await print('cel-login', 'A mesma entrada, no telefone')
    const tokenTecnico = await entrarComo('tecnico')
    await ir(`${BASE}/service-orders`)
    await print('cel-ordens', 'Minhas Ordens: so as do tecnico que entrou')
    await ir(`${BASE}/agenda`)
    await rolarAte('Iniciar')
    await print('cel-agenda', 'A agenda do dia, e o Iniciar verde')
    const osId = await ordemDoTecnico(tokenTecnico)
    if (osId) {
      // A agenda abre a ordem por `?abrir=`; clicar no botao "OS" do cartao
      // levaria ao mesmo lugar, e o endereco e o que da para repetir.
      await ir(`${BASE}/service-orders?abrir=${osId}`)
      await rolarAte('IMEI')
      await print('cel-os', 'A ordem aberta: IMEI, ICCID e o check-list')
    }
    await ir(`${BASE}/clients`)
    await print('cel-recusa', 'A recusa: o tecnico nao ve Clientes')

    // ── Cada perfil ve o seu ──
    await trocarJanela(COMPUTADOR)
    await entrarComo('vendedor')
    await ir(`${BASE}/leads`)
    await print('vend-funil', 'O vendedor: o funil e o menu curto')
    await ir(`${BASE}/comissoes`)
    await print('vend-comissoes', 'Minhas Comissoes: o que ele ganhou')

    await entrarComo('financeiro')
    await ir(`${BASE}/invoices`)
    await print('fin-faturas', 'O financeiro: as faturas e a baixa')

    writeFileSync(join(SAIDA, 'teste-indice.json'), JSON.stringify(indice, null, 2))
    console.log(`\n${passo} prints em ${SAIDA}`)
    console.log(`indice: ${join(SAIDA, 'teste-indice.json')}`)
  } finally {
    try { ws?.close() } catch { /* fechado */ }
    try { proc.kill() } catch { /* morto */ }
  }
}

main().catch((e) => { console.error('\nPAROU:', e.message); process.exit(1) })
