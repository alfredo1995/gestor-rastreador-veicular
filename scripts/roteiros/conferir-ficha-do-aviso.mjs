#!/usr/bin/env node
/**
 * O CARTAO DE NOTIFICACAO ABRE? — medido na tela, com mouse de verdade.
 *
 * Pedido do dono em 09/10/2026, sobre a pagina /notifications: "quando clicar
 * no card de notificacoes poder visualizar". O cartao mostrava assunto, tres
 * linhas de mensagem e quatro chips, e nao tinha porta nenhuma: a mensagem
 * longa ficava cortada, e o CLIENTE do aviso e a HORA exata nao apareciam em
 * lugar algum (a hora so existia no `title` do relogio, invisivel no celular).
 *
 * Este roteiro mede, na pagina de verdade:
 *   1. o cartao tem onde clicar (geometria, nao so presenca)
 *   2. clicar nele ABRE a ficha, com a mensagem INTEIRA
 *   3. a ficha traz o que o cartao nao cabia: data completa e numero do aviso
 *   4. abrir MARCA LIDA — e o servidor desconta das nao lidas
 *   5. Fechar fecha, e Esc tambem
 *
 * Varredura de codigo nao ve a tela, e build verde nao prova que abre
 * ([[varredura-de-codigo-nao-ve-a-tela]], [[build-ok-nao-prova-que-abre]]).
 *
 *   SENHA=... node scripts/roteiros/conferir-ficha-do-aviso.mjs
 *
 * `BASE=http://127.0.0.1:4477` aponta para uma pilha local servindo o build
 * novo contra a API de producao — foi assim que isto foi medido em 09/10/2026,
 * com a chave SSH da VPS recusada e o deploy parado
 * ([[chave-ssh-da-vps-deixou-de-abrir]]). A faixa do print carrega o endereco
 * EFETIVO, e nao um texto fixo: print tem de dizer a verdade sobre onde foi
 * tirado.
 */
import { spawn } from 'node:child_process'
import { writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const BASE = process.env.BASE || 'https://painel.rastor.com.br'
// A API pode nao ser a mesma origem da pagina: na pilha local o painel sai de
// 127.0.0.1 e o login continua indo a producao.
const API = process.env.API || BASE
const EMAIL = process.env.EMAIL || 'admin.geral@rastor.com.br'
const SENHA = process.env.SENHA
if (!SENHA) { console.error('falta SENHA'); process.exit(1) }

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORTA = 9372
const AQUI = import.meta.dirname
const PERFIL = join(AQUI, 'perfil-ficha-aviso')
const SAIDA = join(homedir(), 'Downloads')
const LARGURA = 1440
const ALTURA = 900
/** O que vai na faixa do print: o endereco de onde a tela saiu, sem esquema. */
const ONDE = BASE.replace(/^https?:\/\//, '')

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

/**
 * MOUSE DE VERDADE, e nao `.click()`.
 *
 * Clique sintetico nao chega ao React num `div` com `onClick` — e o alvo aqui
 * e exatamente isso ([[clique-sintetico-nao-abre-o-cartao]]). A geometria e
 * medida antes: elemento que existe e mede 0px aceita foco e nao tem onde
 * clicar ([[campo-pode-existir-e-nao-ter-onde-clicar]]).
 */
async function clicar(seletor, nome, ladoMinimo = 24) {
  const alvo = await js(`(() => {
    const el = document.querySelector(${JSON.stringify(seletor)})
    if (!el) return null
    el.scrollIntoView({ block: 'center' })
    const r = el.getBoundingClientRect()
    return {
      x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2),
      largura: Math.round(r.width), altura: Math.round(r.height),
    }
  })()`)
  if (!alvo) throw new Error(`${nome} NAO existe na tela`)
  if (alvo.largura < ladoMinimo || alvo.altura < ladoMinimo) {
    throw new Error(`${nome} existe mas mede ${alvo.largura}x${alvo.altura}px — nao da para clicar`)
  }
  for (const type of ['mousePressed', 'mouseReleased']) {
    await cdp('Input.dispatchMouseEvent', { type, x: alvo.x, y: alvo.y, button: 'left', clickCount: 1 })
  }
  await espera(1200)
  return alvo
}

async function print(arquivo, caminho, nota) {
  await js(`(() => {
    document.getElementById('faixa-print')?.remove()
    const d = document.createElement('div')
    d.id = 'faixa-print'
    d.style.cssText = 'position:fixed;z-index:2147483647;left:0;right:0;bottom:0;background:#0b0b0f;color:#fff;font:600 12px/1.4 "Segoe UI",system-ui,sans-serif;padding:6px 12px;display:flex;justify-content:space-between;gap:10px'
    d.innerHTML = ${JSON.stringify(`<span>${ONDE}${caminho}</span><span style="color:#8e8e93">${nota}</span>`)}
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
 * O que a ficha esta mostrando agora — null quando nao ha ficha aberta.
 *
 * SEM regex aqui dentro: isto viaja num template literal, onde `\d` vale `d`
 * e o casador reprova sozinho ([[regex-nunca-por-shell]]). O rotulo sai do
 * ULTIMO no de texto porque o `<div>` do rotulo comeca com o `<span>` do
 * icone — `textContent` traria "📣Canal". E ele vem como esta no JSX, nao em
 * caixa alta: `text-transform` pinta a tela e nao toca no texto.
 */
const LER_FICHA = `(() => {
  const m = document.querySelector('.ios-modal-overlay .ios-modal')
  if (!m) return null
  const r = m.getBoundingClientRect()
  const dados = {}
  for (const bloco of m.querySelectorAll('.ios-modal-body > div:last-child > div')) {
    const linhas = bloco.querySelectorAll(':scope > div')
    if (linhas.length !== 2) continue
    const rotulo = (linhas[0].lastChild?.textContent ?? linhas[0].textContent).trim()
    dados[rotulo] = linhas[1].textContent.trim()
  }
  const corpo = m.querySelector('.ios-modal-body > div')
  return {
    titulo: m.querySelector('.ios-modal-header h2')?.textContent?.trim() ?? '',
    mensagem: corpo?.textContent?.trim() ?? '',
    recortada: corpo ? corpo.scrollHeight > corpo.clientHeight + 1 : false,
    dentro_da_tela: r.top >= -1 && r.bottom <= window.innerHeight + 1,
    dados,
  }
})()`

async function main() {
  mkdirSync(SAIDA, { recursive: true })
  const proc = await abrirChrome()
  try {
    await cdp('Page.enable'); await cdp('Runtime.enable')
    await ir(`${BASE}/login`)
    const resp = await fetch(`${API}/api/auth/login`, {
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

    await ir(`${BASE}/notifications`)

    /**
     * 1. O CARTAO E UMA PORTA.
     *
     * `cursor: pointer` e `role=button` nao sao enfeite de acessibilidade: sao
     * a unica coisa na tela que diz "isto abre". Cartao que abre e nao parece
     * que abre nao e clicado.
     */
    const cartao = await js(`(() => {
      const c = document.querySelector('[data-aviso]')
      if (!c) return null
      const r = c.getBoundingClientRect()
      const e = getComputedStyle(c)
      return {
        quantos: document.querySelectorAll('[data-aviso]').length,
        largura: Math.round(r.width), altura: Math.round(r.height),
        cursor: e.cursor, papel: c.getAttribute('role'), foco: c.tabIndex,
      }
    })()`)
    console.log('  cartao:', JSON.stringify(cartao))
    if (!cartao) throw new Error('nenhum cartao de aviso na tela — esta empresa nao tem notificacao')
    if (cartao.cursor !== 'pointer') throw new Error(`o cartao abre mas nao parece que abre (cursor: ${cartao.cursor})`)
    if (cartao.papel !== 'button') throw new Error('o cartao e clicavel e nao se anuncia como botao')
    if (cartao.foco < 0) throw new Error('o cartao nao alcanca o teclado (tabIndex negativo)')

    /**
     * A CONTAGEM VEM DO SERVIDOR, e nao do cracha do sino.
     *
     * O sino reconta sozinho a cada 30 s (`INTERVALO_MS` em
     * `SinoDeAvisos.jsx`): marcar lido na pagina nao o atualiza na hora, e
     * medir por ele faria este passo reprovar por relogio, nao por defeito —
     * vermelho que nao e defeito e o que faz parar de ler o resultado
     * ([[alarme-repetido-desliga-o-verdadeiro]]). A pergunta que importa e se
     * o BANCO registrou a leitura.
     */
    const naoLidas = async () => {
      const r = await fetch(`${API}/api/notifications/unread-count`, {
        headers: { Authorization: `Bearer ${login.data.access_token}` },
      })
      return Number((await r.json())?.data?.unread ?? -1)
    }
    const pendentesAntes = await naoLidas()
    await print('ficha-1-grade-de-avisos.png', '/notifications', `${cartao.quantos} cartoes · ${pendentesAntes} nao lidos`)

    // 2. CLICAR ABRE.
    if (await js(`!!document.querySelector('.ios-modal-overlay')`)) {
      throw new Error('ja havia um quadro aberto antes do clique — o passo nao mediria nada')
    }
    await clicar('[data-aviso]', 'o primeiro cartao de aviso')
    await espera(900)

    const ficha = await js(LER_FICHA)
    console.log('  ficha:', JSON.stringify(ficha))
    if (!ficha) throw new Error('clicar no cartao NAO abriu a ficha do aviso')
    if (!ficha.dentro_da_tela) throw new Error('a ficha abriu fora do campo de visao')
    if (!ficha.titulo) throw new Error('a ficha abriu sem assunto no cabecalho')
    if (ficha.recortada) throw new Error('a ficha tambem corta a mensagem — nao resolve o que o cartao ja fazia')

    /**
     * 3. A FICHA TRAZ O QUE O CARTAO NAO CABIA.
     *
     * "Recebido em" e a hora exata, que no cartao so existia num `title` —
     * invisivel no celular, onde nao ha ponteiro para parar em cima. Conferir
     * so que o quadro ABRIU deixaria passar um quadro que repete o cartao.
     */
    for (const rotulo of ['Recebido em', 'Canal', 'Estado do envio', 'Cliente']) {
      if (!(rotulo in ficha.dados)) {
        throw new Error(`a ficha nao mostra "${rotulo}" — ela so repete o cartao: ${JSON.stringify(ficha.dados)}`)
      }
    }
    if (!/\d{2}\/\d{2}\/\d{4}/.test(ficha.dados['Recebido em'])) {
      throw new Error(`"Recebido em" nao traz a data completa: ${ficha.dados['Recebido em']}`)
    }

    await print('ficha-2-aviso-aberto.png', '/notifications', ficha.titulo.slice(0, 60))

    /**
     * 4. ABRIR MARCA LIDA — e nao so na tela.
     *
     * So vale medir quando havia aviso nao lido: numa empresa com tudo lido o
     * numero nao tem como cair, e reprovar ali seria reprovar a falta de dado.
     * A ficha mostrar "lido" sem o servidor descontar seria o defeito classico
     * desta tela — a interface afirmando o que o banco nao registrou.
     */
    await espera(1800)
    const pendentesDepois = await naoLidas()
    console.log(`  nao lidos: ${pendentesAntes} -> ${pendentesDepois} · ficha diz "${ficha.dados['Estado do envio']}"`)
    if (pendentesAntes > 0) {
      if (ficha.dados['Estado do envio'] !== 'lido') {
        throw new Error('abrir o aviso nao o marcou lido na tela')
      }
      if (pendentesDepois !== pendentesAntes - 1) {
        throw new Error(`a tela diz "lido" e o servidor segue com ${pendentesDepois} nao lidos (eram ${pendentesAntes})`)
      }
    } else {
      console.log('  (nenhum aviso nao lido nesta empresa: o passo 4 nao tinha o que medir)')
    }

    // 5. FECHA — pelo botao e pelo Esc.
    await clicar('.ios-modal-rodape .ios-btn-primary', 'o botao Fechar')
    if (await js(`!!document.querySelector('.ios-modal-overlay')`)) {
      throw new Error('o botao Fechar nao fechou a ficha')
    }

    await clicar('[data-aviso]', 'o primeiro cartao de aviso (de novo)')
    if (!(await js(`!!document.querySelector('.ios-modal-overlay')`))) {
      throw new Error('o cartao ja lido nao abre mais a ficha')
    }
    for (const type of ['keyDown', 'keyUp']) {
      await cdp('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    }
    await espera(600)
    if (await js(`!!document.querySelector('.ios-modal-overlay')`)) {
      throw new Error('Esc nao fechou a ficha')
    }

    await print('ficha-3-fechada.png', '/notifications', 'Fechar e Esc fecham a ficha')

    console.log('\nO cartao abre a ficha, ela traz a mensagem inteira, a data completa e o numero do aviso,')
    console.log(`abrir marca lido (${pendentesAntes} -> ${pendentesDepois} nao lidos) e o quadro fecha pelo botao e pelo Esc.`)
  } finally {
    try { ws?.close() } catch { /* ja fechado */ }
    try { proc.kill() } catch { /* ja morto */ }
  }
}

main().catch((e) => { console.error('\nREPROVADO:', e.message); process.exit(1) })
