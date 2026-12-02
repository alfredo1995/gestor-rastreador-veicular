#!/usr/bin/env node
/**
 * GRAVADOR DO VIDEO DE APRESENTACAO — tela por tela, no painel de producao.
 *
 * Por que quadros e nao captura de tela de verdade: o que se quer no video e
 * uma tela LEGIVEL por alguns segundos, nao o movimento do ponteiro. Capturar
 * quadro por quadro e segurar cada um no ffmpeg da um video nitido (sem
 * recompressao de movimento) e, principalmente, com a duracao CONTROLADA —
 * "lento o bastante para entender" e um numero aqui, nao uma estimativa.
 *
 * A sessao e a conta de vistoria da empresa 66 (TESTE GERAL): dado de teste,
 * nenhum cliente real aparece no video. So LEITURA — o unico clique e no botao
 * "Novo", para mostrar o formulario, e logo depois vem um Esc. Nada e salvo.
 */
import { spawn } from 'node:child_process'
import { writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { SECOES } from './telas.mjs'

const BASE = 'https://painel.rastor.com.br'
const EMAIL = 'vistoria.geral@rastor.com.br'
// A senha NAO fica aqui. `memory/senhas.md` e gitignorado justamente para que
// credencial nao entre no historico do git, de onde nao sai mais.
const SENHA = process.env.SENHA_VISTORIA
if (!SENHA) {
  console.error('Faltou SENHA_VISTORIA. A senha da conta de vistoria esta em memory/senhas.md.')
  process.exit(1)
}
const AQUI = import.meta.dirname
const QUADROS = join(AQUI, 'quadros')
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORTA = 9333
const LARGURA = 1920
const ALTURA = 1010 // + 70 da faixa = 1080 exatos no video
// `TEMA=dark node gravar.mjs` grava a versao escura. O default e claro de
// proposito: ver o comentario em `Emulation.setEmulatedMedia`, abaixo.
const TEMA = process.env.TEMA === 'dark' ? 'dark' : 'light'

// Quanto tempo cada tipo de quadro fica na tela. O pedido foi "de forma lenta,
// pra dar tempo de ver e entender" — entao a tela inteira ganha 8s, e nao 2.
const SEG = { capa: 6, secao: 4.5, tela: 8, rolagem: 5, form: 6.5, fim: 6 }

const quadros = []
let n = 0

/* ---------- CDP cru, sem puppeteer (o Node 22 ja tem WebSocket) ---------- */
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
  const r = await cdp('Runtime.evaluate', {
    expression, returnByValue: true, awaitPromise,
  })
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' :: ' + (r.exceptionDetails.exception?.description || ''))
  return r.result?.value
}

const espera = (ms) => new Promise((r) => setTimeout(r, ms))

async function abrirChrome() {
  const perfil = join(AQUI, 'perfil-chrome')
  if (existsSync(perfil)) rmSync(perfil, { recursive: true, force: true })
  const proc = spawn(CHROME, [
    '--headless=new',
    `--remote-debugging-port=${PORTA}`,
    `--user-data-dir=${perfil}`,
    `--window-size=${LARGURA},${ALTURA}`,
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--force-color-profile=srgb',
    'about:blank',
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
    } catch { /* ainda subindo */ }
  }
  throw new Error('Chrome nao abriu a porta de depuracao')
}

/* ---------- navegacao ---------- */
async function ir(url, esperaExtra = 0) {
  await cdp('Page.navigate', { url })
  // readyState primeiro; depois a tela pronta (sem "Carregando", com cabecalho)
  for (let i = 0; i < 50; i++) {
    await espera(300)
    const pronto = await js(`document.readyState === 'complete'`).catch(() => false)
    if (pronto) break
  }
  for (let i = 0; i < 40; i++) {
    await espera(300)
    const estado = await js(`(() => {
      const txt = document.body ? document.body.innerText : ''
      const carregando = /Carregando/i.test(txt)
      const temConteudo = !!document.querySelector('table, .ios-card, .ios-empty, h1, h2')
      return !carregando && temConteudo
    })()`).catch(() => false)
    if (estado) break
  }
  await marcaDoProduto()
  await espera(1400 + esperaExtra)
}

/**
 * A empresa 66 e base de TESTE, e o logo que subiram nela e um logo qualquer
 * (hoje, o do Google Cloud). Num video de apresentacao isso aparece em todos os
 * quadros e vira um aval de marca que ninguem deu. Entao o quadro usa o logo
 * PADRAO do proprio sistema — `/logo-horizontal.svg`, o mesmo que o painel
 * mostra para empresa sem logo proprio. So isso muda; nenhum dado e tocado.
 */
async function marcaDoProduto() {
  await js(`(() => {
    const img = document.querySelector('.app-sidebar-logo-img')
    if (img && !/logo-horizontal/.test(img.src)) img.src = '/logo-horizontal.svg'
    return true
  })()`).catch(() => {})
}

/* ---------- captura ---------- */
async function quadro({ tipo, titulo, subtitulo, segundos }) {
  const r = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  const arquivo = `q${String(++n).padStart(4, '0')}.png`
  writeFileSync(join(QUADROS, arquivo), Buffer.from(r.data, 'base64'))
  quadros.push({ arquivo, tipo, titulo: titulo || '', subtitulo: subtitulo || '', segundos })
  console.log(`  [${n}] ${tipo.padEnd(8)} ${segundos}s  ${titulo || ''}`)
}

/** Rola o container que realmente rola (o painel usa area interna, nao o body). */
async function rolar(posicao = 0) {
  return js(`(() => {
    const cands = [document.scrollingElement, document.body, ...document.querySelectorAll('main, .ios-content, .app-content, div')]
    let melhor = null, folga = 0
    for (const el of cands) {
      if (!el) continue
      const f = el.scrollHeight - el.clientHeight
      if (f > folga && el.clientHeight > 300) { folga = f; melhor = el }
    }
    if (!melhor) return { folga: 0, pos: 0 }
    melhor.scrollTop = ${Number(posicao) || 0}
    return { folga, pos: melhor.scrollTop, altura: melhor.clientHeight }
  })()`)
}

/** Abre o formulario de cadastro, se a tela tiver um botao que so abre modal. */
async function abrirFormulario() {
  const abriu = await js(`(() => {
    const bts = [...document.querySelectorAll('button')]
    const alvo = bts.find(b => /^\\s*\\+?\\s*(Novo|Nova|Adicionar|Cadastrar)\\b/i.test(b.textContent || ''))
    if (!alvo) return false
    alvo.click()
    return true
  })()`)
  if (!abriu) return false
  await espera(1600)
  const temModal = await js(`!!document.querySelector('.ios-modal, .ios-modal-overlay, [role="dialog"]')`)
  return !!temModal
}

async function fecharFormulario() {
  await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 })
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 })
  await espera(400)
  // Esc pode nao estar ligado: tenta o Cancelar, e nunca o botao de salvar.
  await js(`(() => {
    const b = [...document.querySelectorAll('.ios-modal button, [role="dialog"] button')]
      .find(x => /^\\s*(Cancelar|Fechar|X)\\s*$/i.test(x.textContent || ''))
    if (b) b.click()
  })()`).catch(() => {})
  await espera(400)
}

/* ---------- cartelas (titulo de secao) ---------- */
function cartela(arquivo, { kicker, titulo, linhas }) {
  const html = `<!doctype html><meta charset="utf-8"><style>
    html,body{margin:0;height:100%;background:#0b0b0f;color:#fff;
      font-family:"Segoe UI",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
    .fundo{position:fixed;inset:0;background:
      radial-gradient(1100px 600px at 18% 12%, rgba(10,132,255,.28), transparent 62%),
      radial-gradient(900px 520px at 85% 88%, rgba(48,209,88,.20), transparent 60%);}
    .caixa{position:relative;height:100%;display:flex;flex-direction:column;
      justify-content:center;padding:0 140px;box-sizing:border-box}
    .kicker{font-size:22px;letter-spacing:.32em;text-transform:uppercase;
      color:#0a84ff;font-weight:700;margin-bottom:26px}
    h1{font-size:74px;line-height:1.08;margin:0 0 30px;font-weight:700;letter-spacing:-1.5px}
    p{font-size:31px;line-height:1.5;margin:0;color:#b9bbc6;max-width:1200px}
    .risco{width:120px;height:6px;border-radius:3px;background:#0a84ff;margin:38px 0 0}
    .marca{position:fixed;right:70px;bottom:52px;font-size:21px;color:#6b6d78;letter-spacing:.05em}
  </style><div class="fundo"></div><div class="caixa">
    ${kicker ? `<div class="kicker">${kicker}</div>` : ''}
    <h1>${titulo}</h1>
    ${linhas.map((l) => `<p>${l}</p>`).join('')}
    <div class="risco"></div></div>
    <div class="marca">painel.rastor.com.br</div>`
  const caminho = join(QUADROS, arquivo)
  writeFileSync(caminho, html)
  return 'file:///' + caminho.replace(/\\/g, '/')
}

/* ---------- roteiro ---------- */
async function main() {
  mkdirSync(QUADROS, { recursive: true })

  const proc = await abrirChrome()
  await cdp('Page.enable')
  await cdp('Runtime.enable')
  await cdp('Emulation.setDeviceMetricsOverride', {
    width: LARGURA, height: ALTURA, deviceScaleFactor: 1, mobile: false,
  })
  // O painel tem tema CLARO fixo desde 07/10/2026 (`color-scheme: light` no
  // cupertino.css), justamente por causa do que aconteceu aqui: ele seguia o
  // SISTEMA OPERACIONAL, o Chrome headless herdou o escuro da maquina de quem
  // gravou e o video inteiro saiu escuro sem ninguem ter escolhido.
  //
  // A emulacao continua: ela e o que garante o tema do VIDEO independente da
  // maquina, inclusive nas cartelas HTML daqui, que nao carregam o
  // cupertino.css e teriam o proprio `prefers-color-scheme` do SO.
  // Ver `memory/tema-claro-e-o-padrao-de-quem-usa` no memory do assistente.
  // Ver `memory/tema-claro-e-o-padrao-de-quem-usa` no memory do assistente.
  await cdp('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-color-scheme', value: TEMA }],
  })

  // 1. Capa
  await ir(cartela('capa.html', {
    kicker: 'ERP de rastreamento veicular',
    titulo: 'RASTOR',
    linhas: [
      'O sistema que faz uma empresa de rastreamento funcionar como negocio:',
      'cliente, contrato, instalacao, estoque de rastreadores, cobranca e comissao.',
    ],
  }))
  await quadro({ tipo: 'capa', segundos: SEG.capa })

  await ir(cartela('aviso.html', {
    kicker: 'Antes de comecar',
    titulo: 'A diferenca que explica tudo',
    linhas: [
      'A plataforma de rastreamento sabe ONDE o veiculo esta.',
      'O RASTOR sabe DE QUEM ele e, se o cliente pagou, quem instalou e quanto de comissao gerou.',
      '<br>Este video roda na empresa de teste — nenhum dado de cliente real aparece.',
    ],
  }))
  await quadro({ tipo: 'capa', segundos: SEG.capa })

  // 2. Login (antes de ter sessao)
  await ir(`${BASE}/login`)
  await quadro({
    tipo: 'tela', segundos: SEG.tela,
    titulo: 'Entrada no sistema  ·  painel.rastor.com.br/login',
    subtitulo: 'Um login por pessoa, com perfil proprio — e segundo fator quando a empresa exige',
  })

  // 3. Sessao: token assinado pelo proprio login, gravado onde o painel le
  const resp = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: EMAIL, senha: SENHA }),
  })
  const login = await resp.json()
  if (!login?.data?.access_token) throw new Error('login falhou: ' + JSON.stringify(login).slice(0, 300))
  const token = login.data.access_token
  const usuario = JSON.stringify(login.data.user)
  await js(`(() => {
    localStorage.setItem('rastor_token', ${JSON.stringify(token)})
    localStorage.setItem('rastor_user', ${JSON.stringify(usuario)})
    localStorage.setItem('rastor.sidebar.expanded', 'true')
    // O convite "Instalar o app RASTOR" (PromptInstalar.jsx) nasce no
    // beforeinstallprompt e fica ancorado no RODAPE: num perfil novo do Chrome
    // ele aparece em TODO quadro e tapa a ultima faixa da tela — na gravacao de
    // 07/10 cobriu o grafico de faturamento do Dashboard. Esta e a MESMA chave
    // que o botao "Agora nao" grava, entao o quadro mostra o painel como quem
    // ja dispensou o convite ve, e nada e escondido por CSS.
    localStorage.setItem('rastor_instalar_dispensado_em', String(Date.now()))
    return true
  })()`)
  console.log(`sessao montada: ${login.data.user.nome} (empresa ${login.data.tenant_id})`)

  // 4. As telas, secao por secao
  // Ensaio: ROTEIRO_CURTO=1 roda duas secoes com duas telas cada, so para
  // provar que a sessao monta e que a tela chega preenchida antes de gastar
  // doze minutos na gravacao inteira.
  const roteiro = process.env.ROTEIRO_CURTO
    ? SECOES.slice(0, 2).map((s) => ({ ...s, telas: s.telas.slice(0, 2) }))
    : SECOES

  for (const secao of roteiro) {
    await ir(cartela(`secao-${secao.titulo.replace(/[^a-z0-9]/gi, '-')}.html`, {
      kicker: 'Modulo',
      titulo: secao.titulo,
      linhas: [secao.legenda],
    }))
    await quadro({ tipo: 'secao', segundos: SEG.secao })

    for (const tela of secao.telas) {
      const url = BASE + tela.rota
      console.log(`\n${tela.nome}  ->  ${tela.rota}`)
      try {
        await ir(url, tela.rota === '/tracking' ? 3500 : 0)
        await rolar(0)
        await quadro({
          tipo: 'tela', segundos: SEG.tela,
          titulo: `${tela.nome}  ·  painel.rastor.com.br${tela.rota}`,
          subtitulo: tela.desc,
        })

        // Tela alta: mostra o resto, em dois passos, para dar tempo de ler
        const m = await rolar(0)
        const folga = m?.folga || 0
        if (folga > 120) {
          const passos = folga > 900 ? [Math.round(folga / 2), folga] : [folga]
          for (const p of passos) {
            await rolar(p)
            await espera(900)
            await quadro({
              tipo: 'rolagem', segundos: SEG.rolagem,
              titulo: `${tela.nome}  ·  painel.rastor.com.br${tela.rota}`,
              subtitulo: 'continuacao da mesma tela',
            })
          }
          await rolar(0)
          await espera(500)
        }

        if (tela.abrirForm) {
          const abriu = await abrirFormulario()
          if (abriu) {
            await quadro({
              tipo: 'form', segundos: SEG.form,
              titulo: `${tela.nome}  ·  cadastro`,
              subtitulo: 'Formulario em secoes — e so leitura: nada foi salvo nesta gravacao',
            })
            await fecharFormulario()
          } else {
            console.log('  (sem botao de cadastro nesta tela)')
          }
        }
      } catch (e) {
        console.log(`  !! ${tela.nome}: ${e.message}`)
      }
    }
  }

  // 5. Fechamento
  await ir(cartela('fim.html', {
    kicker: 'Resumo',
    titulo: 'Do lead ao recebimento, num so lugar',
    linhas: [
      'Venda -> contrato assinado -> ordem de servico -> montagem do conjunto -> ativacao da placa -> cobranca e comissao.',
      '<br>Cada empresa ve apenas os proprios dados, com usuario, perfil e integracoes separados.',
    ],
  }))
  await quadro({ tipo: 'fim', segundos: SEG.fim })

  writeFileSync(join(AQUI, 'quadros.json'), JSON.stringify(quadros, null, 2))
  const total = quadros.reduce((s, q) => s + q.segundos, 0)
  console.log(`\n${quadros.length} quadros, ${Math.floor(total / 60)}min ${Math.round(total % 60)}s de video`)

  try { ws.close() } catch {}
  try { proc.kill() } catch {}
  process.exit(0)
}

main().catch((e) => { console.error('FALHOU:', e); process.exit(1) })
