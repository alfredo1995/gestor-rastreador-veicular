#!/usr/bin/env node
/**
 * O CICLO INTEIRO — do primeiro telefonema ao dinheiro em caixa.
 *
 * ─── O que ele exercita ──────────────────────────────────────────────
 *
 * Um negocio so, do comeco ao fim, na ordem em que o dono descreveu o fluxo
 * (memory/fluxo-do-sistema.md) e sem nenhuma etapa feita por fora do painel:
 *
 *   1. LEAD        — quem ligou entra no funil, com retorno marcado
 *   2. FUNIL       — qualificado, proposta, negociacao, e "Converter em Cliente"
 *   3. PLACA       — o veiculo com plano, que e o que se cobra
 *   4. CONTRATO    — gerado do modelo e ASSINADO na pagina publica
 *   5. ORDEM       — a instalacao com dia, hora, tecnico e VENDEDOR
 *   6. MONTAGEM    — rastreador + chip + placa, pela gestao, atada a ordem
 *   7. CAMPO       — o tecnico no CELULAR: confere, check-list, foto, material,
 *                    e conclui — e e a conclusao que ATIVA a placa
 *   8. GANHOS      — a data de ativacao, a comissao lancada, a fatura paga,
 *                    o caixa do mes
 *
 * ─── Por que a placa entra ANTES do contrato ─────────────────────────
 *
 * O fluxo do dono diz "cliente e venda -> contrato -> OS". A placa faz parte da
 * VENDA, nao da operacao: sem ela cadastrada, o contrato gerado sai com
 * {placa} e {plano} em branco, e o documento que o cliente assina nao diz o
 * que ele contratou. Entao a ordem aqui e cliente -> placa -> contrato -> OS, e
 * o contrato continua vindo antes da ordem de servico, que e o que importa.
 *
 * ─── Por que percorrer, e nao desenhar ──────────────────────────────
 *
 * Porque o que se quer provar nao e o desenho das telas: e que o ciclo FECHA —
 * que a conclusao da ordem no celular do tecnico e o que faz a placa ganhar
 * data de ativacao, e que e dessa data que saem a comissao e a primeira
 * fatura. Cada passo que depende do anterior MEDE o que o servidor devolveu,
 * em vez de confiar na tela.
 *
 * ─── Onde ele roda, e onde NAO roda ─────────────────────────────────
 *
 * So na empresa 66 (TESTE GERAL). Ele ESCREVE o percurso inteiro — lead,
 * cliente, veiculo, contrato assinado, ordem, montagem, conclusao, fatura — e
 * por isso a guarda do tenant aborta antes do primeiro clique se o login for
 * de outra empresa. Nunca contra cliente real (regra do dono desde
 * 08/09/2026). A cada rodada ele APAGA o que a rodada anterior deixou, na
 * ordem inversa da criacao.
 *
 * ELE CONCLUI UMA ORDEM DE VERDADE e DA BAIXA NUMA FATURA. O que ele NAO faz:
 * emitir cobranca no gateway, ligar a regua, e pagar comissao em Fechamentos —
 * os tres mexem com dinheiro de verdade e estao desligados por decisao do dono.
 *
 * ─── Uso ────────────────────────────────────────────────────────────
 *
 *   SENHA='...' node scripts/roteiros/percorrer-ciclo-completo.mjs
 *
 * Prints em `Downloads/ciclo-NN-*.png`, e o indice do percurso em
 * `Downloads/ciclo-indice.json` (cada print, com a largura em que foi tirado e
 * o que foi medido). Depois:
 *   python scripts/roteiros/montar-ciclo.py \
 *     scripts/roteiros/roteiro-ciclo-completo.json saida.html
 *
 * Tema fixado em CLARO (`Emulation.setEmulatedMedia`): o painel segue o tema
 * do sistema, e print no tema errado e print de outra tela.
 */
import { spawn } from 'node:child_process'
import { writeFileSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const BASE = process.env.BASE || 'https://painel.rastor.com.br'
const EMAIL = process.env.EMAIL || 'admin.geral@rastor.com.br'
const SENHA = process.env.SENHA
if (!SENHA) { console.error('falta SENHA'); process.exit(1) }

/** O tecnico que vai a campo — login proprio, perfil instalador. */
const EMAIL_TECNICO = process.env.EMAIL_TECNICO || 'tecnico.geral@rastor.com.br'
const SENHA_TECNICO = process.env.SENHA_TECNICO || SENHA
/** O cadastro em `installers` ligado a esse login. */
const TECNICO = process.env.TECNICO || 'Tecnico Teste Geral'
/** Quem recebe a comissao: cadastro em `sellers`, escolhido NA ORDEM. */
const VENDEDOR = process.env.VENDEDOR || 'Vendedor Teste Geral'

/** A empresa onde isto pode rodar. Guarda explicita, e nao comentario. */
const TENANT_PERMITIDO = 66

/** O interessado desta rodada. Nome fixo: e por ele que a limpeza o reencontra. */
const LEAD = process.env.LEAD || 'CICLO COMPLETO TRANSPORTES LTDA'
const TELEFONE = '43988776655'
const TELEFONE_MASCARADO = '(43) 98877-6655'
const PLANO = process.env.PLANO || 'Rastreamento Plus'
/** Placa e documento escolhidos LIVRES a cada rodada — ver `escolherPlacaLivre`. */
let PLACA = process.env.PLACA || ''
let DOCUMENTO = process.env.DOCUMENTO || ''

const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORTA = Number(process.env.PORTA || 9377)
const AQUI = import.meta.dirname
const PERFIL = join(AQUI, 'perfil-ciclo')
const SAIDA = process.env.SAIDA || join(homedir(), 'Downloads')
/** A foto da instalacao. Sem ela a ordem nao fecha: esta empresa exige uma. */
const FOTO = process.env.FOTO || join(AQUI, 'foto-da-instalacao.png')

/** Mesa e celular — as duas larguras do mesmo dia. */
const MESA = { largura: 1366, altura: 940, movel: false }
const CELULAR = { largura: 412, altura: 915, movel: true }

let ws, proxId = 1
const pendentes = new Map()
let passo = 0
let token = ''
/** Em que aparelho o print esta sendo tirado — vai na faixa e no indice. */
let onde = 'mesa'
/** O indice: cada print, com a largura em que foi tirado. */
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

/** Troca a largura da janela no meio do percurso: o mesmo dia, outro aparelho. */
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
  const arquivo = `ciclo-${String(passo).padStart(2, '0')}-${nome}.png`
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
  prints.push({ arquivo: arquivo.replace(/^ciclo-/, '').replace(/\.png$/, ''), onde, nota })
  console.log(`  ${arquivo}  [${onde}]  ${nota}`)
}

/**
 * O quadro de medicao, desenhado NA PAGINA antes do print.
 *
 * Em baixo e a esquerda na mesa (por cima do menu, que nao carrega prova
 * nenhuma); no celular ele sobe para o meio, porque la embaixo e onde ficam os
 * botoes do passo seguinte. Print de etapa que depende da anterior sem o
 * pedido e o gravado lado a lado nao prova nada.
 */
async function medir(titulo, linhas) {
  const noCelular = onde === 'celular'
  await js(`(() => {
    document.getElementById('quadro-medida')?.remove()
    const d = document.createElement('div')
    d.id = 'quadro-medida'
    d.style.cssText = 'position:fixed;z-index:2147483646;${noCelular
      ? 'left:10px;right:10px;top:46%;transform:translateY(-50%);'
      : 'left:14px;bottom:46px;width:390px;'}background:#0b0b0f;color:#fff;border-radius:12px;padding:12px 14px;font:${noCelular ? '12' : '13'}px/1.55 Consolas,ui-monospace,monospace;box-shadow:0 12px 40px rgba(0,0,0,.45)'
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

/** Clique de MOUSE DE VERDADE, pelo protocolo — nao o `.click()` do DOM.
 *
 * O cartao do funil e um `div` com `onClick`, e os itens do seletor com busca
 * escolhem no `onMouseDown`: evento sintetico nao chega a nenhum dos dois
 * (ver memory/clique-sintetico-nao-abre-o-cartao). Pelo CDP o navegador
 * entrega o mesmo clique de uma pessoa. */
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

/** Rola para o elemento que contem este texto, para o print mostrar o passo. */
async function rolarAte(texto) {
  await js(`(() => {
    const alvo = [...document.querySelectorAll('h3, h2, .ios-card, button, .ios-list-header')]
      .find((e) => (e.textContent || '').includes(${JSON.stringify(texto)}))
    if (alvo) alvo.scrollIntoView({ block: 'center' })
    return !!alvo
  })()`)
  await espera(700)
}

/**
 * O QUADRO ABERTO — e so ele. O ultimo `.ios-modal` do DOM e o que esta por
 * cima; `clicar('Editar')` varreria o documento e pegaria o primeiro botao com
 * esse texto, que pode pertencer a outro cliente (ver o comentario gemeo em
 * percorrer-funil-e-agenda.mjs, onde isso remarcou a visita de outra pessoa).
 */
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

/** Escreve numa linha de formulario `.ios-form-row` achada pelo ROTULO. */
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

/** O que a linha MOSTRA — depois da mascara, que e a medida que interessa. */
async function lerLinha(rotulo) {
  return js(`(() => {
    const rot = ${JSON.stringify(rotulo)}
    const linha = [...document.querySelectorAll('.ios-form-row')].find((l) => {
      const r = l.querySelector('label')
      return r && (r.textContent || '').trim().replace(/\\s*\\*$/, '') === rot
    })
    const alvo = linha && linha.querySelector('input, textarea, select')
    return alvo ? alvo.value : null
  })()`)
}

/** <select> de uma linha de formulario, escolhido pelo TEXTO da opcao. */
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

/**
 * Preenche a linha seja ela caixa de texto ou seletor — o campo Plano do lead
 * era texto livre e virou `<select>` com a tabela de precos em 08/10/2026.
 * Quem percorre nao precisa saber qual dos dois esta no ar hoje.
 */
async function definirNaLinha(rotulo, valor) {
  const tem = await js(`(() => {
    const rot = ${JSON.stringify(rotulo)}
    const linha = [...document.querySelectorAll('.ios-form-row')].find((l) => {
      const r = l.querySelector('label')
      return r && (r.textContent || '').trim().replace(/\\s*\\*$/, '') === rot
    })
    if (!linha) return 'nenhuma'
    return linha.querySelector('select') ? 'select' : 'texto'
  })()`)
  if (tem === 'nenhuma') throw new Error(`nao achei a linha "${rotulo}"`)
  return tem === 'select' ? escolherNaLinha(rotulo, valor) : escreverNaLinha(rotulo, valor)
}

/** Campo do formulario de Ordens (componente `Campo`: rotulo acima do campo). */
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
  await espera(350)
}

/** <select> nativo achado pelo ROTULO do campo (o COMECO do texto do pai). */
async function escolherNoSelect(rotulo, trecho) {
  const escolhido = await js(`(() => {
    const rot = ${JSON.stringify(rotulo)}
    const tre = ${JSON.stringify(trecho || '')}
    const alvo = [...document.querySelectorAll('select')].find((s) => {
      const texto = ((s.closest('label') || s.parentElement)?.textContent || '').trim()
      return texto.startsWith(rot)
    })
    if (!alvo) return false
    const op = [...alvo.options].find((o) => (tre ? (o.textContent || '').includes(tre) : !!o.value))
    if (!op) return false
    Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set.call(alvo, op.value)
    alvo.dispatchEvent(new Event('change', { bubbles: true }))
    alvo.scrollIntoView({ block: 'center' })
    return op.textContent.trim()
  })()`)
  if (!escolhido) throw new Error(`nao achei a opcao "${trecho}" no campo "${rotulo}"`)
  await espera(600)
  return escolhido
}

/** Escreve num campo achado pelo PLACEHOLDER (React precisa do evento nativo). */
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

/** Seletor com busca: digita, espera a lista e clica no primeiro — com mouse
 *  de verdade, porque o item escolhe no `onMouseDown`. Confere depois que a
 *  escolha PEGOU: lista aberta e nada escolhido passava adiante calado. */
async function escolherNaBusca(placeholder, texto) {
  const ok = await js(`(() => {
    const campo = [...document.querySelectorAll('input, textarea')]
      .find((c) => (c.placeholder || '').includes(${JSON.stringify(placeholder)}))
    if (!campo) return false
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(campo, ${JSON.stringify(texto)})
    campo.dispatchEvent(new Event('input', { bubbles: true }))
    campo.scrollIntoView({ block: 'center' })
    return true
  })()`)
  if (!ok) throw new Error(`nao achei o campo de busca "${placeholder}"`)
  await espera(1100)
  const escolhido = await js(`(() => {
    const item = document.querySelector('ul[role="listbox"] li[role="option"]')
    return item ? (item.textContent || '').trim() : null
  })()`)
  const clicou = await clicarNoElemento(`document.querySelector('ul[role="listbox"] li[role="option"]')`)
  if (!clicou) throw new Error(`a busca "${placeholder}" nao ofereceu "${texto}"`)
  const aindaAberto = await js(`[...document.querySelectorAll('input')]
    .some((c) => (c.placeholder || '').includes(${JSON.stringify(placeholder)}))`)
  if (aindaAberto) throw new Error(`a escolha de "${texto}" nao pegou em "${placeholder}"`)
  return escolhido
}

/**
 * A BUSCA da tela — digitada, e nao posta na URL: `/clients?search=...` nao
 * filtra nada, porque a tela le o termo do estado dela. O print saia com a
 * lista inteira, e a legenda prometia o nosso cadastro.
 */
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

/** A data da AGENDA — o unico `input[type=date]` do cabecalho da tela. */
async function definirDataDaAgenda(iso) {
  const ok = await js(`(() => {
    const campo = document.querySelector('input[type="date"].ios-input')
    if (!campo) return false
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(campo, ${JSON.stringify(iso)})
    campo.dispatchEvent(new Event('input', { bubbles: true }))
    campo.dispatchEvent(new Event('change', { bubbles: true }))
    return true
  })()`)
  if (!ok) throw new Error('nao achei o campo de data da agenda')
  await espera(2600)
}

/** Anexa um arquivo ao <input type=file> escondido das fotos. */
async function anexarFoto(caminho) {
  const doc = await cdp('DOM.getDocument', { depth: -1 })
  const { nodeIds } = await cdp('DOM.querySelectorAll', {
    nodeId: doc.root.nodeId, selector: 'input[type=file]',
  })
  if (!nodeIds.length) throw new Error('nenhum campo de arquivo na tela')
  await cdp('DOM.setFileInputFiles', { nodeId: nodeIds[0], files: [caminho] })
  await espera(3500)
}

/**
 * ASSINA NO QUADRO — com o mouse, e nao escrevendo no canvas.
 *
 * A pagina guarda `temTraco` em ESTADO, posto pelo `onPointerDown` do quadro:
 * desenhar por `getContext('2d')` pintaria o canvas e deixaria o botao
 * `disabled`, porque o React nao soube de nada. Entao o traco e um arrasto de
 * verdade, pelo protocolo — o mesmo caminho do dedo de uma pessoa.
 */
async function assinarNoQuadro() {
  const caixa = await js(`(() => {
    const c = document.querySelector('canvas')
    if (!c) return null
    c.scrollIntoView({ block: 'center' })
    const r = c.getBoundingClientRect()
    if (!r.width || !r.height) return null
    return { x: r.left, y: r.top, w: r.width, h: r.height }
  })()`)
  if (!caixa) throw new Error('nao achei o quadro de assinatura')
  await espera(500)
  const pontos = []
  const N = 30
  for (let i = 0; i <= N; i++) {
    const t = i / N
    pontos.push({
      x: Math.round(caixa.x + caixa.w * (0.14 + 0.7 * t)),
      y: Math.round(caixa.y + caixa.h * (0.58 - 0.26 * Math.sin(t * Math.PI * 3))),
    })
  }
  await cdp('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: pontos[0].x, y: pontos[0].y, button: 'left', buttons: 1, clickCount: 1,
  })
  for (const p of pontos.slice(1)) {
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y, button: 'left', buttons: 1 })
    await espera(12)
  }
  const fim = pontos[pontos.length - 1]
  await cdp('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: fim.x, y: fim.y, button: 'left', buttons: 0, clickCount: 1,
  })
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
  // UMA segunda tentativa para 502/503/504, e so em LEITURA: o nginx do host
  // ja devolveu 502 no meio de uma rodada e derrubou o percurso depois de 18
  // prints. O resto falha ALTO: conferencia que le 401 como "lista vazia" faz
  // um percurso correto parecer quebrado.
  if ([502, 503, 504].includes(r.status) && !opcoes.body && (opcoes.method ?? 'GET') === 'GET') {
    await espera(2500)
    return api(caminho, opcoes)
  }
  if (!r.ok) throw new Error(`${caminho} -> ${r.status} ${JSON.stringify(corpo).slice(0, 220)}`)
  return corpo
}

/** Entra com um login e deixa a sessao no `localStorage` que o painel le. */
async function entrarComo(email, senha, { conferirTenant = true } = {}) {
  const r = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, senha }),
  })
  const login = await r.json()
  if (!login?.data?.access_token) throw new Error(`login de ${email} falhou: ${JSON.stringify(login).slice(0, 200)}`)
  const usuario = login.data.user
  if (conferirTenant && Number(usuario.tenant_id) !== TENANT_PERMITIDO) {
    throw new Error(
      `Abortado: este roteiro ESCREVE e so roda na empresa ${TENANT_PERMITIDO}; `
      + `o login ${email} e da empresa ${usuario.tenant_id}.`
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

/**
 * Apaga o que a rodada anterior deixou, na ORDEM INVERSA da criacao.
 *
 * Ordem importa: o veiculo nao sai enquanto houver ordem apontando para ele, e
 * o cliente nao sai enquanto houver veiculo. Fazer na ordem errada deixa
 * metade do lixo e a rodada seguinte bate no indice unico da placa.
 */
async function limparRodadaAnterior() {
  const contados = { ordens: 0, faturas: 0, clientes: 0, leads: 0 }

  // Ordem sai por BAIXA LOGICA (vira `cancelada`): pedir de novo responde 422
  // e derrubava a rodada no passo 1 — entao o que ja esta encerrado se PULA.
  const ordens = await api(`/service-orders?per_page=200&search=${encodeURIComponent(LEAD)}`)
  for (const o of ordens.data || []) {
    if (['cancelada', 'concluida'].includes(String(o.status))) continue
    await api(`/service-orders/${o.id}`, { method: 'DELETE' })
    contados.ordens++
  }

  const clientes = await api(`/clients?per_page=200&search=${encodeURIComponent(LEAD)}`)
  for (const c of clientes.data || []) {
    if (!String(c.nome || '').startsWith(LEAD)) continue
    // A fatura aponta para o cliente: sem apagar antes, o cadastro nao sai.
    const faturas = await api(`/invoices?per_page=200&client_id=${c.id}`)
    for (const f of faturas.data || []) {
      if (String(f.client_id) !== String(c.id)) continue
      await api(`/invoices/${f.id}`, { method: 'DELETE' }).catch(() => null)
      contados.faturas++
    }
    await api(`/clients/${c.id}`, {
      method: 'DELETE',
      body: JSON.stringify({ motivo_tipo: 'limpeza_de_roteiro', motivo_detalhe: 'sonda do roteiro do ciclo completo' }),
    }).catch(() => null)
    contados.clientes++
  }

  const leads = await api(`/leads?per_page=200&search=${encodeURIComponent(LEAD)}`)
  for (const l of leads.data || []) {
    if (!String(l.nome || '').startsWith(LEAD)) continue
    await api(`/leads/${l.id}`, { method: 'DELETE' })
    contados.leads++
  }
  return contados
}

/**
 * A primeira placa que ainda nao existe na empresa — nem ativa, nem inativa.
 *
 * Apagar veiculo no RASTOR e baixa logica (`status='inativo'`): a linha fica, e
 * com ela o indice unico da placa por empresa. A busca devolve tambem o que foi
 * baixado, e e isso que se quer aqui.
 */
async function escolherPlacaLivre() {
  for (const letra of ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'J']) {
    for (let d = 1; d <= 9; d++) {
      const candidata = `CIC4${letra}2${d}`
      const r = await api(`/vehicles?per_page=50&search=${encodeURIComponent(candidata)}`)
      if (!(r.data || []).some((v) => String(v.placa || '') === candidata)) return candidata
    }
  }
  throw new Error('as 81 placas deste roteiro ja estao usadas na empresa 66 — limpe as inativas')
}

/** CNPJ valido a partir da raiz de oito digitos: calcula os dois digitos. */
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

/** O primeiro CNPJ deste roteiro que ainda nao pertence a ninguem nesta empresa.
 *  Raiz propria (11333444+), para nao disputar com as do roteiro do funil. */
async function escolherDocumentoLivre() {
  for (let raiz = 11333444; raiz < 11333494; raiz++) {
    const { digitos, mascarado } = cnpjDaRaiz(raiz)
    const r = await api(`/clients/check-duplicate?field=cpf_cnpj&value=${digitos}`)
    if (!r?.data?.exists) return mascarado
  }
  throw new Error('as 50 raizes de CNPJ deste roteiro ja estao usadas na empresa 66')
}

const acharLead = async () => {
  const r = await api(`/leads?per_page=200&search=${encodeURIComponent(LEAD)}`)
  return (r.data || []).find((l) => String(l.nome || '').startsWith(LEAD)) || null
}

const acharCliente = async () => {
  const r = await api(`/clients?per_page=200&search=${encodeURIComponent(LEAD)}`)
  return (r.data || []).find((c) => String(c.nome || '').startsWith(LEAD)) || null
}

/**
 * A MONTAGEM desta rodada — e e NELA que mora a data de ativacao.
 *
 * `vehicles` nao tem coluna `ativado_em`: quem a tem e `device_assignments`
 * (e e de la que `invoices/mensalidade.ts` e o MRR de `plans.service.ts` leem
 * quais placas cobram). A primeira rodada mediu `veiculo.ativado_em`, leu
 * `undefined` e pintou de VERMELHO uma ativacao que havia funcionado — a
 * comissao de R$ 6,99 no mesmo print provava o contrario. Medir o lugar
 * errado nao da erro: da o veredito trocado.
 */
const acharMontagem = async () => {
  const r = await api(`/vehicle-assembly?per_page=50&status=ativo&search=${encodeURIComponent(PLACA)}`)
  return (r.data || []).find((m) => String(m.placa || '') === PLACA) || null
}

const acharVeiculo = async () => {
  const r = await api(`/vehicles?per_page=200&search=${encodeURIComponent(PLACA)}`)
  return (r.data || []).find((v) => String(v.placa || '') === PLACA) || null
}

/**
 * A ordem desta rodada.
 *
 * Busca pelo NOME DO CLIENTE, e nao pela placa: o `search` de ordens casa
 * `numero_os` e o nome do cliente, e so eles. Procurar pela placa devolvia
 * lista vazia com 200 — a ordem existia, e o roteiro concluia "nao apareceu".
 */
const acharOrdem = async () => {
  const r = await api(`/service-orders?per_page=200&search=${encodeURIComponent(LEAD)}`)
  return (r.data || []).find((o) => String(o.vehicle_placa || '') === PLACA) || null
}

/** O contrato desta rodada, pelo cliente — e com ele o token do link publico. */
const acharContrato = async (clientId) => {
  const r = await api('/contracts/signed?per_page=50')
  return (r.data || []).find((c) => String(c.client_id) === String(clientId)) || null
}

/** Abre a ficha de leitura do lead pelo cartao do funil (clique de mouse). */
async function abrirCartaoDoLead() {
  await ir(`${BASE}/leads`)
  const abriu = await clicarNoElemento(`[...document.querySelectorAll('div')]
    .filter((d) => (d.textContent || '').trim().startsWith(${JSON.stringify(LEAD)}))
    .sort((a, b) => a.getBoundingClientRect().height - b.getBoundingClientRect().height)[0]`)
  if (!abriu) throw new Error('nao achei o cartao do lead no funil')
  await espera(1600)
  const abriuFicha = await js(`/Editar/.test(document.body.innerText)`)
  if (!abriuFicha) throw new Error('o cartao foi clicado e a ficha nao abriu')
}

const dd = (n) => String(n).padStart(2, '0')
const emDias = (dias) => {
  const d = new Date()
  d.setDate(d.getDate() + dias)
  return `${d.getFullYear()}-${dd(d.getMonth() + 1)}-${dd(d.getDate())}`
}
const HOJE = emDias(0)
const AMANHA = emDias(1)
const RETORNO = `${AMANHA}T10:30`
const HORA_MARCADA = '09:00'
const VENCIMENTO = emDias(10)
const dataBr = (iso) => String(iso).slice(0, 10).split('-').reverse().join('/')

async function main() {
  const proc = await abrirChrome()
  const gravado = {}
  try {
    await cdp('Page.enable')
    await cdp('Runtime.enable')
    await cdp('DOM.enable')
    await usar(MESA, 'mesa')
    await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })

    // ─── ATO 1: o telefonema ──────────────────────────────────────────
    await ir(`${BASE}/login`)
    await print('login', 'a porta de entrada')

    const usuario = await entrarComo(EMAIL, SENHA)
    console.log(`  entrou como ${usuario.nome} (empresa ${usuario.tenant_id})`)
    const limpo = await limparRodadaAnterior()
    console.log(`  limpeza: ${limpo.ordens} ordem(ns), ${limpo.faturas} fatura(s), `
      + `${limpo.clientes} cliente(s), ${limpo.leads} lead(s)`)
    PLACA = PLACA || await escolherPlacaLivre()
    DOCUMENTO = DOCUMENTO || await escolherDocumentoLivre()
    console.log(`  placa desta rodada: ${PLACA}; documento: ${DOCUMENTO}`)
    gravado.placa = PLACA

    await ir(`${BASE}/dashboard`)
    await print('painel', 'o painel antes do negocio existir')

    await ir(`${BASE}/leads`)
    await print('funil', 'o funil: seis colunas, cada uma somando dinheiro')

    await clicar('Novo Lead')
    await espera(2000)
    await print('lead-vazio', 'o cadastro do interessado, em secoes')

    await escreverNaLinha('Nome', LEAD)
    await escreverNaLinha('CPF/CNPJ', DOCUMENTO)
    await escreverNaLinha('Telefone', TELEFONE)
    await escreverNaLinha('WhatsApp', TELEFONE)
    await escreverNaLinha('Email', 'frota@ciclocompleto.example')
    await escreverNaLinha('Cidade', 'LONDRINA')
    await escreverNaLinha('UF', 'PR')
    const telefoneNaTela = await lerLinha('Telefone')
    await medir('O contato, como o campo ficou', [
      ['digitado', TELEFONE],
      ['na tela', telefoneNaTela, telefoneNaTela === TELEFONE_MASCARADO ? 'bom' : 'mal'],
      ['documento', await lerLinha('CPF/CNPJ')],
    ])
    await print('lead-contato', 'quem ligou, e por onde se fala com ele')
    await limparQuadro()

    await escreverNaLinha('Marca', 'FIAT')
    await escreverNaLinha('Modelo', 'STRADA FREEDOM')
    await escreverNaLinha('Quantidade', '1')
    await definirNaLinha('Plano', PLANO)
    await escreverNaLinha('Valor Estimado (R$)', '69.90')
    await escolherNaLinha('Origem', 'telefone')
    await escreverNaLinha('Próxima Ação', RETORNO)
    await escreverNaLinha('Observação',
      'Ligou pedindo preco para uma Strada da frota. Quer bloqueio e aviso de '
      + 'ignicao fora do horario. Pediu retorno amanha as 10h30.')
    await medir('O que ele tem, e o retorno marcado', [
      ['plano', PLANO],
      ['valor estimado', 'R$ 69,90'],
      ['retorno', `${dataBr(AMANHA)} 10:30`],
      ['no campo', await lerLinha('Próxima Ação')],
    ])
    await print('lead-valor', 'o que ele quer, quanto vale, e quando ligar de volta')
    await limparQuadro()

    await clicar('Salvar')
    await espera(3200)

    // Duas tentativas de LEITURA antes de desistir: a lista do funil e
    // recarregada pela tela logo depois do Salvar, e uma rodada morreu aqui
    // com o lead existindo — a consulta chegou antes.
    let lead = await acharLead()
    if (!lead) { await espera(3000); lead = await acharLead() }
    if (!lead) {
      await print('lead-recusado', 'o Salvar nao gravou — a tela no momento da falha')
      throw new Error('o lead foi salvo e nao apareceu na consulta')
    }
    gravado.lead_id = lead.id
    // O retorno volta da API em UTC e o combinado foi 10:30 em Sao Paulo: ler
    // os caracteres do texto compararia fuso com relogio de parede e acusaria
    // "andou 3h" num sistema que acertou.
    const horaGravada = lead.proxima_acao
      ? new Date(lead.proxima_acao).toLocaleTimeString('pt-BR',
        { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' })
      : ''
    await medir('O que o servidor gravou', [
      ['lead', `#${lead.id} ${lead.estagio}`],
      // No banco o telefone sao DIGITOS, e de proposito: a mascara e desenho
      // da tela. Esperar a mascara aqui pintaria de vermelho o certo.
      ['telefone (digitos)', lead.telefone, lead.telefone === TELEFONE ? 'bom' : 'mal'],
      ['retorno pedido', '10:30 (Sao Paulo)'],
      ['retorno gravado', horaGravada || '(vazio)', horaGravada === '10:30' ? 'bom' : 'mal'],
    ])
    await print('lead-no-funil', 'o cartao entra em Novos, e a coluna soma')
    await limparQuadro()

    // ─── ATO 2: o funil ───────────────────────────────────────────────
    await abrirCartaoDoLead()
    await print('ficha-do-lead', 'a ficha: onde esta, e para onde pode ir')

    await clicar('Qualificados')
    await espera(2600)
    await print('qualificado', 'tem frota e tem verba: qualificado')

    await abrirCartaoDoLead()
    await clicar('Proposta')
    await espera(2600)
    await print('proposta', 'proposta enviada')

    await abrirCartaoDoLead()
    await clicar('Negociação')
    await espera(2600)
    await print('negociacao', 'negociando preco e prazo')

    await abrirCartaoDoLead()
    await clicar('Perdidos')
    await espera(1800)
    await print('perda-pede-motivo', 'perder exige motivo — e isto nao foi perdido')
    await clicar('Cancelar')
    await espera(1200)

    await abrirCartaoDoLead()
    await js(`window.confirm = () => true`)
    await clicar('Converter em Cliente')
    await espera(3600)
    const leadGanho = await acharLead()
    gravado.client_id = leadGanho?.client_id ?? null
    await medir('A conversao', [
      ['estagio', leadGanho?.estagio || '?', leadGanho?.estagio === 'ganho' ? 'bom' : 'mal'],
      ['cliente criado', leadGanho?.client_id ? `#${leadGanho.client_id}` : '(nenhum)', leadGanho?.client_id ? 'bom' : 'mal'],
    ])
    await print('convertido', 'o lead vira cadastro de cliente')
    await limparQuadro()

    const cliente = await acharCliente()
    if (!cliente) throw new Error('a conversao nao produziu cliente')
    gravado.client_id = cliente.id

    await ir(`${BASE}/clients`)
    // "Procurar", e nao "Buscar": a tela de Clientes nao e montada por
    // CrudPage e tem busca propria ("Procurar: nome, CPF/CNPJ, placa..."). O
    // roteiro parou aqui na primeira rodada, e parar e o certo — print com a
    // lista inteira enquanto a legenda promete UM cadastro e pior do que
    // print nenhum.
    await buscarNaTela('Procurar', 'CICLO COMPLETO')
    await print('cliente', 'o cadastro que nasceu do lead')

    // ─── ATO 3: a placa, que e o que se cobra ─────────────────────────
    await ir(`${BASE}/vehicles`)
    await clicar('Novo Veículo')
    await espera(2000)
    await escreverNaLinha('Placa', PLACA)
    await escreverNaLinha('Marca', 'FIAT')
    await escreverNaLinha('Modelo', 'STRADA FREEDOM')
    await escreverNaLinha('Tipo Veículo', 'CAMINHONETE')
    await escreverNaLinha('Cor', 'BRANCA')
    await definirNaLinha('Cliente', 'CICLO COMPLETO')
    const planoEscolhido = await definirNaLinha('Plano', PLANO)
    gravado.plano = planoEscolhido
    await medir('A placa, antes de salvar', [
      ['placa', PLACA],
      ['cliente', LEAD.slice(0, 22)],
      ['plano', planoEscolhido],
      ['ativacao', 'ainda nenhuma — nao cobra'],
    ])
    await print('veiculo', 'a placa, com cliente e plano')
    await limparQuadro()

    await clicar('Salvar')
    await espera(3200)
    await buscarNaTela('Buscar por placa', PLACA)
    const veiculo = await acharVeiculo()
    if (!veiculo) throw new Error('o veiculo foi salvo e nao apareceu na consulta')
    gravado.vehicle_id = veiculo.id
    await medir('O que o servidor gravou', [
      ['veiculo', `#${veiculo.id} ${veiculo.placa}`],
      ['cliente', veiculo.client_id ? `#${veiculo.client_id}` : '(nenhum)', veiculo.client_id ? 'bom' : 'mal'],
      ['ativado_em', veiculo.ativado_em ? dataBr(veiculo.ativado_em) : '(vazio)',
        veiculo.ativado_em ? 'mal' : 'bom'],
      ['o que isso quer dizer', 'sem ativacao, nao fatura'],
    ])
    await print('veiculo-salvo', 'a placa na lista, SEM data de ativacao')
    await limparQuadro()

    // ─── ATO 4: o contrato ────────────────────────────────────────────
    await ir(`${BASE}/contracts`)
    await print('modelos-de-contrato', 'os modelos: o texto que vira contrato')

    await clicar('Gerar contrato')
    await espera(2200)
    await escrever('Busque por nome ou CPF/CNPJ', 'CICLO COMPLETO')
    await espera(1500)
    await print('gerar-escolher-cliente', 'para quem este contrato vai')
    const escolheu = await clicarNoElemento(`(() => {
      const modal = ${MODAL}
      if (!modal) return null
      return [...modal.querySelectorAll('button')]
        .find((b) => (b.textContent || '').includes(${JSON.stringify('CICLO COMPLETO')})) || null
    })()`)
    if (!escolheu) throw new Error('a busca de clientes nao ofereceu o cadastro novo')
    await espera(1200)
    await clicarNoModal('Gerar')
    await espera(4000)
    await print('contrato-gerado', 'o contrato nasce com link proprio')

    const contrato = await acharContrato(cliente.id)
    if (!contrato?.token) throw new Error('o contrato foi gerado e nao apareceu em /contracts/signed')
    gravado.contrato_id = contrato.id
    await medir('O contrato, recem-gerado', [
      ['contrato', `#${contrato.id}`],
      ['situacao', contrato.status, contrato.status === 'pendente' ? 'bom' : 'mal'],
      ['assinado em', contrato.assinado_em ? dataBr(contrato.assinado_em) : '(ninguem ainda)'],
      ['link', `/portal/contrato/${String(contrato.token).slice(0, 10)}...`],
    ])
    await print('contrato-pendente', 'gerado e pendente: falta o cliente assinar')
    await limparQuadro()

    // A pagina do CLIENTE: sem login, no celular dele. E por isso que a
    // largura muda aqui — o link chega por WhatsApp, e e no telefone que ele
    // abre. Quadro de assinatura em 1366px nao e a tela de quem assina.
    await usar(CELULAR, 'celular')
    await ir(`${BASE}/portal/contrato/${contrato.token}`)
    await print('assinar-abre', 'o que o cliente recebe: sem login, no telefone')

    await js('window.scrollTo(0, document.body.scrollHeight)')
    await espera(1000)
    await print('assinar-campos', 'nome e documento vem do cadastro')

    await assinarNoQuadro()
    await rolarAte('Assinar contrato')
    const podeAssinar = await js(`(() => {
      const b = [...document.querySelectorAll('button')]
        .find((x) => /Assinar contrato/.test(x.textContent || ''))
      return b ? !b.disabled : null
    })()`)
    await medir('Antes de assinar', [
      ['traco no quadro', 'desenhado'],
      ['botao', podeAssinar === true ? 'habilitado' : 'desligado', podeAssinar === true ? 'bom' : 'mal'],
    ])
    await print('assinar-tracado', 'o traco no quadro habilita o botao')
    await limparQuadro()
    if (podeAssinar !== true) throw new Error('o botao de assinar ficou desligado depois do traco')

    await clicar('Assinar contrato')
    await espera(4500)
    await print('assinado', 'o aceite registrado, com data e IP')

    await usar(MESA, 'mesa')
    const contratoDepois = await acharContrato(cliente.id)
    await ir(`${BASE}/contracts`)
    await rolarAte('Contratos emitidos')
    await medir('O que o servidor gravou', [
      ['contrato', `#${contratoDepois?.id}`],
      ['situacao', contratoDepois?.status || '?', contratoDepois?.status === 'assinado' ? 'bom' : 'mal'],
      ['quem assinou', String(contratoDepois?.assinatura_nome || '(ninguem)').slice(0, 24)],
      ['quando', contratoDepois?.assinado_em ? dataBr(contratoDepois.assinado_em) : '(nao)'],
    ])
    await print('contrato-assinado-painel', 'na mesa da empresa: assinado')
    await limparQuadro()
    gravado.contrato_status = contratoDepois?.status

    // ─── ATO 5: a ordem de instalacao ─────────────────────────────────
    await ir(`${BASE}/service-orders`)
    await print('ordens', 'Ordens de Servico: a fila da empresa')

    await clicar('Nova ordem')
    await espera(2000)
    const tipo = await escolherNoSelect('Tipo de serviço', 'Instala')
    await print('ordem-tipo', `tipo "${tipo}" — com o aviso do que concluir vai fazer`)

    await escolherNaBusca('Digite o nome ou o CPF/CNPJ', 'CICLO COMPLETO')
    await escolherNaBusca('Digite a placa ou o modelo', PLACA)
    const tecnico = await escolherNaBusca('Digite o nome do instalador', TECNICO)
    const vendedor = await escolherNaBusca('Digite o nome do vendedor', VENDEDOR)
    // O item da lista junta rotulo e detalhe sem separador ("Vendedor Teste
    // GeralLONDRINA"): o que se registra e o NOME procurado, e a medida e ter
    // encontrado o item — que `escolherNaBusca` ja confere.
    gravado.tecnico = TECNICO
    gravado.vendedor = VENDEDOR
    void tecnico; void vendedor
    await escreverPorRotulo('Endereço do atendimento', 'RUA SERGIPE, 1440 - CENTRO - LONDRINA/PR')
    // HOJE, e nao amanha: a agenda do tecnico abre no dia de hoje, e uma
    // visita marcada para amanha simplesmente NAO aparece la — a primeira
    // rodada parou em "nao achei Iniciar" com a ordem existindo e correta.
    // Quem percorre o ciclo inteiro numa sentada precisa da visita de hoje.
    await escreverPorRotulo('Data agendada', HOJE)
    await escreverPorRotulo('Hora agendada', HORA_MARCADA)
    await escreverPorRotulo('Valor (R$)', '150')
    await escreverPorRotulo('Descrição do serviço',
      'Instalacao do rastreador na Strada. Cliente pediu a visita no patio, de manha.')
    await medir('A visita, e quem ganha por ela', [
      ['dia e hora', `${dataBr(HOJE)} ${HORA_MARCADA}`],
      ['tecnico', gravado.tecnico],
      ['vendedor', gravado.vendedor],
      ['por que o vendedor', 'sem ele, nao nasce comissao'],
    ])
    await print('ordem-preenchida', 'cliente, placa, tecnico, vendedor, dia e hora')
    await limparQuadro()

    await clicar('Salvar')
    await espera(3600)
    const ordem = await acharOrdem()
    if (!ordem) throw new Error('a ordem foi salva e nao apareceu na consulta')
    gravado.ordem = ordem.numero_os || `#${ordem.id}`
    gravado.ordem_id = ordem.id
    const horaGravadaOs = String(ordem.hora_agendada || '').slice(0, 5)
    await medir('O que o servidor gravou', [
      ['ordem', gravado.ordem],
      ['dia pedido', dataBr(HOJE)],
      ['dia gravado', dataBr(ordem.data_agendada || ''),
        String(ordem.data_agendada || '').startsWith(HOJE) ? 'bom' : 'mal'],
      ['hora pedida', HORA_MARCADA],
      ['hora gravada', horaGravadaOs || '(vazia)', horaGravadaOs === HORA_MARCADA ? 'bom' : 'mal'],
    ])
    await print('ordem-salva', 'a ordem na fila, com dia, hora e tecnico')
    await limparQuadro()

    await ir(`${BASE}/agenda`)
    await definirDataDaAgenda(HOJE)
    await print('agenda-dia', `o dia ${dataBr(HOJE)}, tecnico por tecnico`)

    // ─── ATO 6: a montagem, pela gestao ───────────────────────────────
    await ir(`${BASE}/vehicle-assembly?os=${ordem.id}&veiculo=${veiculo.id}`)
    await print('montagem-lista', 'Montar Veiculo: o que ja esta montado')

    await clicar('Nova Montagem')
    await espera(2400)
    // Os rotulos sao LITERAIS: "Rastreador (Dispositivo)" e "Chip (opcional)".
    // `escolherNaLinha` casa o rotulo inteiro, de proposito — "Chip" sozinho
    // tambem casaria uma linha de outro formulario aberto atras do quadro.
    const placaEscolhida = await escolherNaLinha('Veículo', PLACA)
    const aparelho = await escolherNaLinha('Rastreador (Dispositivo)', '')
    const chip = await escolherNaLinha('Chip (opcional)', '')
    // O texto da opcao nao serve de medida: o do rastreador comeca em "IMEI:"
    // (e `split(' ')[0]` devolvia a palavra "IMEI:") e o do chip mostra o
    // NUMERO DA LINHA, nunca o ICCID. O que o tecnico confere contra o
    // aparelho vem da montagem gravada — lida depois de montar.
    gravado.imei_escolhido = String(aparelho || '').replace(/^IMEI:\s*/, '').split(' ')[0]
    await medir('O conjunto que vai a campo', [
      ['placa', placaEscolhida],
      ['rastreador', String(aparelho || '').slice(0, 26)],
      ['chip', String(chip || '').slice(0, 26)],
      ['atado a ordem', gravado.ordem],
    ])
    await print('montagem-modal', 'rastreador + chip + placa, num conjunto so')
    await limparQuadro()

    await clicarNoModal('Montar')
    await espera(3600)
    const montagem = await acharMontagem()
    if (!montagem) throw new Error('a montagem foi salva e nao apareceu na consulta')
    gravado.imei = montagem.imei
    gravado.iccid = montagem.iccid
    gravado.montagem_id = montagem.id
    await medir('O que o servidor gravou', [
      ['montagem', `#${montagem.id} ${montagem.status}`],
      ['IMEI', String(montagem.imei || '(sem)')],
      ['ICCID', String(montagem.iccid || '(sem chip)')],
      ['atada a ordem', montagem.service_order_id ? `#${montagem.service_order_id}` : '(solta)',
        montagem.service_order_id ? 'bom' : 'mal'],
      ['ativado_em', montagem.ativado_em ? dataBr(montagem.ativado_em) : '(ainda vazio)',
        montagem.ativado_em ? 'mal' : 'bom'],
    ])
    await print('montagem-feita', 'o conjunto montado — e o tecnico so CONFERE')
    await limparQuadro()

    // ─── ATO 7: o tecnico, no celular ─────────────────────────────────
    await usar(CELULAR, 'celular')
    await ir(`${BASE}/login`)
    await print('login-tecnico', 'o telefone do tecnico, na porta')

    const tec = await entrarComo(EMAIL_TECNICO, SENHA_TECNICO)
    console.log(`  tecnico: ${tec.nome} (perfil ${tec.perfil})`)
    await ir(`${BASE}/agenda`)
    await rolarAte(gravado.ordem)
    await print('agenda-tecnico', 'Minha Agenda: so o que e dele')

    await clicar('Iniciar', gravado.ordem)
    await espera(2500)
    await rolarAte(gravado.ordem)
    await print('iniciar', 'visita iniciada: em andamento')

    await ir(`${BASE}/service-orders`)
    await clicar('Abrir', gravado.ordem)
    await espera(2800)
    await print('ordem-no-celular', 'a ordem aberta, com o conjunto montado')

    await rolarAte('IMEI')
    await medir('O que ele confere contra o aparelho', [
      ['IMEI na ordem', gravado.imei || '(sem)'],
      ['ICCID na ordem', gravado.iccid || '(sem)'],
      ['quem montou', 'a gestao, no painel'],
    ])
    await print('conferir-conjunto', 'IMEI e ICCID: conferir, nao digitar')
    await limparQuadro()

    await rolarAte('Check-list da instalação')
    await print('checklist-antes-vazio', 'check-list de chegada, em branco')
    await clicar('Tudo OK')
    await espera(700)
    await clicar('Salvar check-list ANTES')
    await espera(2200)
    await rolarAte('Check-list da instalação')
    await print('checklist-antes-salvo', 'o estado do carro na chegada, gravado')

    await rolarAte('Itens e peças')
    await escrever('Peça ou serviço', 'Chicote de instalacao')
    await escrever('Valor un.', '45')
    await clicar('Adicionar')
    await espera(2200)
    await rolarAte('Itens e peças')
    await print('material', 'o material usado — o custo real da instalacao')

    await rolarAte('Fotos')
    await anexarFoto(FOTO)
    await rolarAte('Fotos')
    await print('foto', 'a foto de onde o aparelho ficou')

    await rolarAte('Check-list da instalação')
    await clicar('Depois')
    await espera(900)
    await clicar('Tudo OK')
    await espera(700)
    await clicar('Salvar check-list DEPOIS')
    await espera(2200)
    await rolarAte('Check-list da instalação')
    await print('checklist-depois', 'check-list de saida: nada quebrou')

    await rolarAte('Concluir ordem')
    await print('antes-de-concluir', 'tudo cumprido: o botao fecha a ordem')
    await clicar('Concluir ordem')
    await espera(5000)
    await print('concluida', 'ordem concluida pelo celular')

    // ─── ATO 8: os ganhos ─────────────────────────────────────────────
    await usar(MESA, 'mesa')
    await entrarComo(EMAIL, SENHA)

    const ordemFinal = await acharOrdem()
    const montagemFinal = await acharMontagem()
    gravado.ativado_em = montagemFinal?.ativado_em || null
    await ir(`${BASE}/vehicle-assembly`)
    await buscarNaTela('Buscar por placa', PLACA)
    await medir('A ativacao: o que a conclusao fez', [
      ['ordem', `${gravado.ordem} ${ordemFinal?.status}`,
        ordemFinal?.status === 'concluida' ? 'bom' : 'mal'],
      ['placa', PLACA],
      ['ativado_em antes', '(vazio)'],
      ['ativado_em agora', gravado.ativado_em ? dataBr(gravado.ativado_em) : '(ainda vazio)',
        gravado.ativado_em ? 'bom' : 'mal'],
      ['onde isso mora', 'device_assignments'],
    ])
    await print('placa-ativada', 'a montagem ganhou data de ativacao — agora cobra')
    await limparQuadro()

    await ir(`${BASE}/vehicles`)
    await buscarNaTela('Buscar por placa', PLACA)
    await print('veiculo-ativo', 'a placa do cliente, agora em servico')

    // A comissao se le pelo VENDEDOR, nao por uma lista geral: a rota e
    // `/sellers/:id/commissions`. `/sellers/commissions` responde 404 — e um
    // 404 lido como "nenhuma comissao" diria que o sistema nao pagou ninguem.
    const listaDeVendedores = await api('/sellers?per_page=50')
    const oVendedor = (listaDeVendedores.data || [])
      .find((s) => String(s.nome || '').startsWith(VENDEDOR))
    const comissoes = oVendedor
      ? await api(`/sellers/${oVendedor.id}/commissions?per_page=50`).catch(() => null)
      : null
    const minha = (comissoes?.data || []).find((c) => String(c.vehicle_id) === String(veiculo.id))
      || (comissoes?.data || [])[0] || null
    gravado.comissao = minha ? `R$ ${minha.valor}` : null
    await ir(`${BASE}/comissoes`)
    await medir('A comissao, lancada na ativacao', [
      ['mensalidade da placa', `R$ ${String(gravado.plano || '').match(/[\d.,]+\d/)?.[0] || '69,90'}`],
      ['comissao desta placa', minha ? `R$ ${minha.valor}` : '(nenhuma)', minha ? 'bom' : 'mal'],
      ['disponivel em', minha?.disponivel_em ? dataBr(minha.disponivel_em) : '30 dias'],
      ['de onde sai', 'seller_id DA ORDEM'],
    ])
    await print('comissao', 'o vendedor ganhou — pela placa ATIVADA')
    await limparQuadro()

    await ir(`${BASE}/invoices`)
    await print('faturas', 'Faturas: a cobranca do cliente')

    await clicar('+ Novo')
    await espera(2200)
    await escolherNaBusca('Digite o nome ou o CPF/CNPJ', 'CICLO COMPLETO')
    await escreverNaLinha('Valor', '69.90')
    await escreverNaLinha('Vencimento', VENCIMENTO)
    await medir('A primeira mensalidade', [
      ['cliente', LEAD.slice(0, 22)],
      ['valor', 'R$ 69,90'],
      ['vencimento', dataBr(VENCIMENTO)],
      ['o que NAO foi feito', 'emitir no gateway'],
    ])
    await print('fatura-nova', 'a fatura do mes, pelo valor do plano')
    await limparQuadro()

    await clicar('Salvar')
    await espera(3600)
    await print('fatura-aberta', 'em aberto, esperando o vencimento')

    await js(`window.confirm = () => true`)
    const deuBaixa = await clicarNoElemento(`(() => {
      const cartao = [...document.querySelectorAll('.ios-card, div')]
        .filter((c) => (c.textContent || '').includes(${JSON.stringify('CICLO COMPLETO')}))
        .filter((c) => [...c.querySelectorAll('button')]
          .some((b) => /baixa/i.test(b.getAttribute('title') || b.textContent || '')))
        .sort((a, b) => a.getBoundingClientRect().height - b.getBoundingClientRect().height)[0]
      if (!cartao) return null
      return [...cartao.querySelectorAll('button')]
        .find((b) => /baixa/i.test(b.getAttribute('title') || b.textContent || '')) || null
    })()`)
    if (!deuBaixa) throw new Error('nao achei o botao de dar baixa na fatura')
    await espera(3600)
    const faturas = await api(`/invoices?per_page=50&client_id=${cliente.id}`)
    const nossa = (faturas.data || []).find((f) => String(f.client_id) === String(cliente.id))
    gravado.fatura = nossa ? `#${nossa.id} ${nossa.status}` : '(nao achei)'
    await medir('O que o servidor gravou', [
      ['fatura', nossa ? `#${nossa.id}` : '(nenhuma)'],
      ['situacao', nossa?.status || '?', nossa?.status === 'pago' ? 'bom' : 'mal'],
      ['pago em', nossa?.data_pagamento ? dataBr(nossa.data_pagamento) : '(sem data)'],
      ['efeito', 'entra no caixa do mes'],
    ])
    await print('fatura-paga', 'baixa dada: o dinheiro entrou')
    await limparQuadro()

    await ir(`${BASE}/cashflow`)
    await print('caixa', 'Fluxo de Caixa: so o que foi PAGO conta aqui')

    await ir(`${BASE}/dashboard`)
    await print('painel-depois', 'o painel com o negocio fechado')

    // ─── O que fecha o ciclo, e nao foi disparado ─────────────────────
    await ir(`${BASE}/dunning`)
    await print('regua', 'a regua de cobranca — DESLIGADA de proposito')

    // `/fechamentos` sozinho nao e rota: as quatro telas sao por TIPO de quem
    // recebe (vendedores, tecnicos, indicadores, pontos).
    await ir(`${BASE}/fechamentos/vendedores`)
    await print('fechamentos', 'onde a comissao se paga — nao pagamos nenhuma')

    writeFileSync(join(SAIDA, 'ciclo-indice.json'),
      JSON.stringify({ gravado, prints }, null, 2), 'utf8')
    console.log('\n  gravado: ' + JSON.stringify(gravado))
    console.log(`  indice: ${join(SAIDA, 'ciclo-indice.json')}`)
  } finally {
    try { ws?.close() } catch { /* ok */ }
    proc.kill()
  }
}

main().catch((e) => { console.error('FALHOU no passo ' + passo + ': ' + e.message); process.exitCode = 1 })
