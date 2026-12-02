#!/usr/bin/env node
/**
 * DO TELEFONEMA A VISITA MARCADA — o funil e o agendamento, percorridos.
 *
 * ─── O que ele exercita ──────────────────────────────────────────────
 *
 * Os tres pedacos que a pergunta junta, na ordem em que acontecem na vida
 * real, sem pular nenhuma tela:
 *
 *   1. CADASTRO DE LEAD   — quem ligou, o que tem para rastrear, quanto vale,
 *      e o retorno marcado (a `proxima_acao`, que e o primeiro agendamento do
 *      negocio: o do telefone, nao o da visita).
 *   2. FUNIL DE VENDAS    — mover de estagio, a recusa de perder sem motivo, e
 *      o "Converter em Cliente" que cria o cadastro de verdade.
 *   3. AGENDAMENTO        — a placa do novo cliente, a ordem de instalacao com
 *      dia, hora e tecnico, a agenda do dia, e REMARCAR pelo quadro da visita.
 *
 * ─── Por que percorrer, e nao desenhar ──────────────────────────────
 *
 * Porque o que se quer provar nao e o desenho: e que o fluxo FECHA, e que a
 * hora combinada com o cliente e a hora que fica gravada. Agendamento foi
 * justamente onde dois defeitos moraram semanas sem ninguem receber erro: o
 * horario que andava tres horas a cada Salvar, e a ordem que perdia a data na
 * edicao e sumia da agenda com resposta 200. Por isso cada passo que escreve
 * hora MEDE: o que foi pedido, e o que o servidor devolveu depois.
 *
 * ─── Onde ele roda, e onde NAO roda ─────────────────────────────────
 *
 * So na empresa 66 (TESTE GERAL). Ele ESCREVE — cria lead, cliente, veiculo e
 * ordem de servico — e por isso a guarda do tenant aborta antes do primeiro
 * clique se o login for de outra empresa. Nunca contra cliente real (regra do
 * dono desde 08/09/2026). A cada rodada ele APAGA o que a rodada anterior
 * deixou, na ordem inversa da criacao, para ser repetivel.
 *
 * ─── Uso ────────────────────────────────────────────────────────────
 *
 *   SENHA='...' node scripts/roteiros/percorrer-funil-e-agenda.mjs
 *
 * Prints em `Downloads/funil-NN-*.png`. Depois:
 *   python scripts/roteiros/montar-artefato.py \
 *     scripts/roteiros/roteiro-funil-e-agenda.json saida.html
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

/** A empresa onde isto pode rodar. Guarda explicita, e nao comentario. */
const TENANT_PERMITIDO = 66

/** O interessado desta rodada. Nome fixo: e por ele que a limpeza o reencontra. */
const LEAD = process.env.LEAD || 'ROTA DO SOL TRANSPORTES LTDA'
/**
 * O documento desta rodada — tambem escolhido livre, e pelo mesmo motivo da
 * placa: excluir cliente e baixa logica (`status='excluido'`), e o CNPJ segue
 * ocupado na empresa. A segunda rodada batia em "Ja existe um cliente com este
 * CPF/CNPJ nesta empresa" na hora de converter, e o lead parava em proposta.
 */
let DOCUMENTO = process.env.DOCUMENTO || ''
const TELEFONE = '43999887766'
const TELEFONE_MASCARADO = '(43) 99988-7766'
/**
 * A placa desta rodada — escolhida LIVRE no comeco, e nao fixa.
 *
 * Apagar veiculo no RASTOR e baixa logica (`status='inativo'`): a linha fica, e
 * com ela o indice unico da placa por empresa. Placa fixa fazia a segunda
 * rodada do roteiro bater nesse indice, e o passo da placa virava um erro que
 * nao era defeito nenhum do sistema — era o roteiro tentando nascer duas vezes
 * no mesmo lugar.
 */
let PLACA = process.env.PLACA || ''
const PLANO = 'Rastreamento Plus'

const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const PORTA = 9366
const AQUI = import.meta.dirname
const PERFIL = join(AQUI, 'perfil-funil')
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
  const arquivo = `funil-${String(passo).padStart(2, '0')}-${nome}.png`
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

/**
 * O quadro de medicao, desenhado NA PAGINA antes do print.
 *
 * Em baixo e a esquerda, por cima do menu — que nao carrega prova nenhuma. No
 * canto de cima ele cobriria o Salvar, que e o controle do passo seguinte.
 * Print de agendamento sem o pedido e o gravado lado a lado nao prova nada:
 * os dois defeitos de hora deste mes respondiam 200 e mostravam o campo certo
 * na tela ao lado.
 */
async function medir(titulo, linhas) {
  await js(`(() => {
    document.getElementById('quadro-medida')?.remove()
    const d = document.createElement('div')
    d.id = 'quadro-medida'
    d.style.cssText = 'position:fixed;z-index:2147483646;left:14px;bottom:46px;width:380px;background:#0b0b0f;color:#fff;border-radius:12px;padding:12px 14px;font:13px/1.55 Consolas,ui-monospace,monospace;box-shadow:0 12px 40px rgba(0,0,0,.45)'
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

/**
 * O QUADRO ABERTO — e so ele.
 *
 * `clicar('Editar')` varre o documento inteiro e pega o PRIMEIRO botao com
 * esse texto. Na agenda, cada cartao do dia tinha um "Editar" (o botao saiu do
 * cartao em 08/10/2026; editar hoje e so de dentro do quadro), e todos eles
 * vinham ANTES do modal no DOM: o roteiro abria a ficha certa, conferia que
 * era a certa, e em seguida clicava no Editar do primeiro cartao da tela —
 * abrindo a visita de outro cliente e remarcando a hora DELE. A busca presa ao
 * modal fica de pe de qualquer jeito: e o unico lugar onde o botao deve ser
 * procurado. Duas rodadas escreveram
 * 16:00 na OS-000163 de ISABELA ESTEVES SANTANA antes de isto aparecer, e a
 * medicao final dizia "a hora nao mudou" porque media a ordem certa enquanto a
 * tela mexia na errada.
 *
 * O ultimo `.ios-modal` do DOM e o que esta por cima.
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

async function escreverNoModal(rotulo, valor) {
  const ok = await js(`(() => {
    const modal = ${MODAL}
    if (!modal) return false
    const rot = ${JSON.stringify(rotulo)}
    const linha = [...modal.querySelectorAll('.ios-form-row')].find((l) => {
      const r = l.querySelector('label')
      return r && (r.textContent || '').trim().replace(/\\s*\\*$/, '') === rot
    })
    const alvo = linha && linha.querySelector('input, textarea')
    if (!alvo) return false
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(alvo, ${JSON.stringify(valor)})
    alvo.dispatchEvent(new Event('input', { bubbles: true }))
    alvo.dispatchEvent(new Event('change', { bubbles: true }))
    alvo.scrollIntoView({ block: 'center' })
    return true
  })()`)
  if (!ok) throw new Error(`nao achei a linha "${rotulo}" no quadro aberto`)
  await espera(400)
}

/** De qual ordem e o quadro que esta aberto. Conferencia, nao enfeite. */
async function ordemDoModal() {
  return js(`(() => {
    const modal = ${MODAL}
    const m = modal && (modal.textContent || '').match(/OS-\\d{6}/)
    return m ? m[0] : null
  })()`)
}

/** Escreve numa linha de formulario `.ios-form-row` achada pelo ROTULO.
 *
 * Leads, Veiculos e o quadro da visita usam `<label>` + campo na mesma linha,
 * e em Veiculos o campo da Placa divide o `div` com o botao Consultar — por
 * isso a busca e pela LINHA, e nao pelo pai imediato do campo. */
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
 * Preenche a linha seja ela caixa de texto ou seletor.
 *
 * O campo Plano do lead era texto livre e virou `<select>` com a tabela de
 * precos (producao, 08/10/2026) — o roteiro parou em "nao achei a linha
 * Plano", que acusava a tela certa pelo motivo errado. Quem percorre nao
 * precisa saber qual dos dois esta no ar hoje: o passo e "escolher o plano".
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
  await espera(500)
  return escolhido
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
 * A BUSCA da tela — digitada, e nao posta na URL.
 *
 * `/clients?search=ROTA DO SOL` nao filtra nada: a tela le o termo do estado
 * dela, nao do endereco. O print saia com a lista inteira em ordem
 * alfabetica, e o passo que dizia "o cadastro que nasceu do lead" mostrava 74
 * clientes, nenhum deles o nosso. Print que nao mostra o que a legenda promete
 * e pior do que print nenhum.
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
  // UMA segunda tentativa para 502/503/504, e so para elas: o nginx do host
  // devolveu 502 no meio de uma rodada e derrubou o roteiro depois de 18
  // prints — perder o percurso inteiro por um soluco de proxy e caro, e
  // repetir uma LEITURA nao duplica nada. O resto falha ALTO: uma conferencia
  // que leu 401 como "lista vazia" ja fez um seed correto parecer quebrado.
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

/**
 * Apaga o que a rodada anterior deixou, na ORDEM INVERSA da criacao.
 *
 * Ordem importa: o veiculo nao sai enquanto houver ordem apontando para ele, e
 * o cliente nao sai enquanto houver veiculo. Fazer na ordem errada deixa
 * metade do lixo e a rodada seguinte bate no indice unico da placa.
 */
async function limparRodadaAnterior() {
  const contados = { ordens: 0, veiculos: 0, clientes: 0, leads: 0 }

  // Ordem e veiculo saem por BAIXA LOGICA, nao por exclusao: a ordem vira
  // `cancelada` e o veiculo `inativo`. Pedir de novo responde 422 ("nao e
  // possivel cancelar") e derrubava a rodada no passo 1 — entao o que ja esta
  // encerrado se PULA, em vez de ser pedido outra vez.
  const ordens = await api(`/service-orders?per_page=200&search=${encodeURIComponent(LEAD)}`)
  for (const o of ordens.data || []) {
    if (['cancelada', 'concluida'].includes(String(o.status))) continue
    await api(`/service-orders/${o.id}`, { method: 'DELETE' })
    contados.ordens++
  }

  const clientes = await api(`/clients?per_page=200&search=${encodeURIComponent(LEAD)}`)
  for (const c of clientes.data || []) {
    if (!String(c.nome || '').startsWith(LEAD)) continue
    await api(`/clients/${c.id}`, {
      method: 'DELETE',
      body: JSON.stringify({ motivo_tipo: 'limpeza_de_roteiro', motivo_detalhe: 'sonda do roteiro do funil' }),
    })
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
 * A busca de veiculos devolve tambem o que foi baixado, e e isso que se quer
 * aqui: o indice unico nao distingue ativo de inativo.
 */
async function escolherPlacaLivre() {
  for (const letra of ['F', 'G', 'H', 'J', 'K']) {
    for (let d = 1; d <= 9; d++) {
      const candidata = `RTS4${letra}2${d}`
      const r = await api(`/vehicles?per_page=50&search=${encodeURIComponent(candidata)}`)
      if (!(r.data || []).some((v) => String(v.placa || '') === candidata)) return candidata
    }
  }
  throw new Error('as 45 placas de roteiro ja estao usadas na empresa 66 — limpe as inativas')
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

/** O primeiro CNPJ de roteiro que ainda nao pertence a ninguem nesta empresa. */
async function escolherDocumentoLivre() {
  for (let raiz = 11222333; raiz < 11222373; raiz++) {
    const { digitos, mascarado } = cnpjDaRaiz(raiz)
    const r = await api(`/clients/check-duplicate?field=cpf_cnpj&value=${digitos}`)
    if (!r?.data?.exists) return mascarado
  }
  throw new Error('as 40 raizes de CNPJ do roteiro ja estao usadas na empresa 66')
}

const acharLead = async () => {
  const r = await api(`/leads?per_page=200&search=${encodeURIComponent(LEAD)}`)
  return (r.data || []).find((l) => String(l.nome || '').startsWith(LEAD)) || null
}

/**
 * A ordem desta rodada.
 *
 * Busca pelo NOME DO CLIENTE, e nao pela placa: o `search` de ordens casa
 * `numero_os` e o nome do cliente, e so eles (`service-orders.service.ts`).
 * Procurar por `RTS4F21` devolvia lista vazia com 200 — a ordem existia, e o
 * roteiro concluiu "nao apareceu na consulta".
 */
const acharOrdem = async () => {
  const r = await api(`/service-orders?per_page=200&search=${encodeURIComponent(LEAD)}`)
  return (r.data || []).find((o) => String(o.vehicle_placa || '') === PLACA) || null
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
const AMANHA = emDias(1)
const RETORNO = `${AMANHA}T10:30`
const HORA_MARCADA = '14:30'
const HORA_REMARCADA = '16:00'
const dataBr = (iso) => String(iso).slice(0, 10).split('-').reverse().join('/')

async function main() {
  const proc = await abrirChrome()
  const gravado = {}
  try {
    await cdp('Page.enable')
    await cdp('Runtime.enable')
    await cdp('Emulation.setDeviceMetricsOverride', { width: LARGURA, height: ALTURA, deviceScaleFactor: 1, mobile: false })
    await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })

    // ─── ATO 1: o telefonema ──────────────────────────────────────────
    await ir(`${BASE}/login`)
    await print('login', 'a porta de entrada')

    const usuario = await entrar()
    console.log(`  entrou como ${usuario.nome} (empresa ${usuario.tenant_id})`)
    const limpo = await limparRodadaAnterior()
    console.log(`  limpeza: ${limpo.ordens} ordem(ns), ${limpo.clientes} cliente(s), ${limpo.leads} lead(s)`)
    PLACA = PLACA || await escolherPlacaLivre()
    DOCUMENTO = DOCUMENTO || await escolherDocumentoLivre()
    console.log(`  placa desta rodada: ${PLACA}; documento: ${DOCUMENTO}`)

    await ir(`${BASE}/leads`)
    await print('funil', 'o funil: seis colunas, cada uma somando dinheiro')

    await clicar('Novo Lead')
    await espera(2000)
    await print('lead-vazio', 'o cadastro do interessado, em secoes')

    await escreverNaLinha('Nome', LEAD)
    await escreverNaLinha('CPF/CNPJ', DOCUMENTO)
    await escreverNaLinha('Telefone', TELEFONE)
    await escreverNaLinha('WhatsApp', TELEFONE)
    await escreverNaLinha('Email', 'compras@rotadosol.example')
    await escreverNaLinha('Cidade', 'MARINGA')
    await escreverNaLinha('UF', 'PR')
    const telefoneNaTela = await lerLinha('Telefone')
    await medir('O contato, como o campo ficou', [
      ['digitado', TELEFONE],
      ['na tela', telefoneNaTela, telefoneNaTela === TELEFONE_MASCARADO ? 'bom' : 'mal'],
      ['documento', await lerLinha('CPF/CNPJ')],
    ])
    await print('lead-contato', 'quem ligou, e por onde se fala com ele')
    await limparQuadro()

    await escreverNaLinha('Marca', 'FORD')
    await escreverNaLinha('Modelo', 'RANGER XLS')
    await escreverNaLinha('Quantidade', '2')
    await definirNaLinha('Plano', PLANO)
    await escreverNaLinha('Valor Estimado (R$)', '139.80')
    await escolherNaLinha('Origem', 'telefone')
    await print('lead-valor', 'o que ele tem para rastrear, e quanto vale')

    await escreverNaLinha('Próxima Ação', RETORNO)
    await escreverNaLinha('Observação',
      'Ligou pedindo preco para duas caminhonetes da frota. Quer bloqueio e '
      + 'aviso de ignicao fora do horario comercial. Pediu retorno amanha as 10h30.')
    await medir('O primeiro agendamento: o retorno', [
      ['marcado para', `${dataBr(AMANHA)} 10:30`],
      ['no campo', await lerLinha('Próxima Ação')],
    ])
    await print('lead-retorno', 'a Proxima Acao: o retorno marcado')
    await limparQuadro()

    await clicar('Salvar')
    await espera(3200)

    // Duas tentativas de LEITURA antes de desistir: a lista do funil e
    // recarregada pela tela logo depois do Salvar, e uma rodada morreu aqui
    // com o lead existindo — a consulta chegou antes. Se mesmo assim nao
    // houver lead, o print mostra a tela com a recusa, em vez de so a
    // mensagem no terminal.
    let lead = await acharLead()
    if (!lead) { await espera(3000); lead = await acharLead() }
    if (!lead) {
      await print('lead-recusado', 'o Salvar nao gravou — a tela no momento da falha')
      throw new Error('o lead foi salvo e nao apareceu na consulta')
    }
    gravado.lead_id = lead.id
    // O retorno volta da API em UTC (`...T13:30:00.000Z`), e o combinado foi
    // 10:30 em Sao Paulo. Ler os caracteres 11..16 do texto compara fuso com
    // relogio de parede e acusaria "andou 3h" num sistema que acertou — o
    // contrario do defeito que este roteiro existe para vigiar.
    const horaGravada = lead.proxima_acao
      ? new Date(lead.proxima_acao).toLocaleTimeString('pt-BR',
        { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' })
      : ''
    await medir('O que o servidor gravou', [
      ['lead', `#${lead.id} ${lead.estagio}`],
      // No banco o telefone sao DIGITOS, e de proposito: a mascara e desenho da
      // tela. Esperar a mascara aqui pintaria de vermelho o comportamento certo.
      ['telefone (digitos)', lead.telefone, lead.telefone === TELEFONE ? 'bom' : 'mal'],
      ['retorno pedido', '10:30 (Sao Paulo)'],
      ['retorno gravado', horaGravada || '(vazio)', horaGravada === '10:30' ? 'bom' : 'mal'],
    ])
    gravado.retorno = horaGravada
    await print('lead-no-funil', 'o cartao entra em Novos, e a coluna soma')
    await limparQuadro()

    // ─── ATO 2: o funil ───────────────────────────────────────────────
    await abrirCartaoDoLead()
    await print('ficha', 'a ficha do lead: onde esta, e para onde pode ir')

    await clicar('Qualificados')
    await espera(2600)
    await print('qualificado', 'mudou de coluna, e a soma muda com ele')

    await abrirCartaoDoLead()
    await clicar('Proposta')
    await espera(2600)
    await print('proposta', 'proposta enviada: a segunda parada')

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

    // ─── ATO 3: a placa, que e o que se cobra ─────────────────────────
    await ir(`${BASE}/clients`)
    await buscarNaTela('Buscar', 'ROTA DO SOL')
    await print('cliente', 'o cadastro que nasceu do lead')

    await ir(`${BASE}/vehicles`)
    await clicar('Novo Veículo')
    await espera(2000)
    await escreverNaLinha('Placa', PLACA)
    await escreverNaLinha('Marca', 'FORD')
    await escreverNaLinha('Modelo', 'RANGER XLS')
    await escreverNaLinha('Tipo Veículo', 'CAMINHONETE')
    await escreverNaLinha('Cor', 'BRANCA')
    await definirNaLinha('Cliente', 'ROTA DO SOL')
    const planoEscolhido = await definirNaLinha('Plano', PLANO)
    await medir('A placa, antes de salvar', [
      ['placa', PLACA],
      ['cliente', LEAD],
      ['plano', planoEscolhido],
      ['ativacao', 'ainda nenhuma — nao cobra'],
    ])
    await print('veiculo', 'a placa, com cliente e plano')
    await limparQuadro()

    await clicar('Salvar')
    await espera(3200)
    await buscarNaTela('Buscar por placa', PLACA)
    await print('veiculo-salvo', 'a placa na lista, sem ativacao')

    // ─── ATO 4: a visita marcada ──────────────────────────────────────
    await ir(`${BASE}/service-orders`)
    await print('ordens', 'Ordens de Servico: a fila da empresa')

    await clicar('Nova ordem')
    await espera(2000)
    const tipo = await escolherNoSelect('Tipo de serviço', 'Instala')
    await print('ordem-tipo', `tipo "${tipo}" — com o aviso do que concluir vai fazer`)

    await escolherNaBusca('Digite o nome ou o CPF/CNPJ', 'ROTA DO SOL')
    await escolherNaBusca('Digite a placa ou o modelo', PLACA)
    const tecnico = await escolherNaBusca('Digite o nome do instalador', 'Tecnico Teste Geral')
    gravado.tecnico = tecnico
    await escreverPorRotulo('Endereço do atendimento', 'AVENIDA COLOMBO, 5790 - MARINGA/PR')
    await escreverPorRotulo('Data agendada', AMANHA)
    await escreverPorRotulo('Hora agendada', HORA_MARCADA)
    await escreverPorRotulo('Valor (R$)', '150')
    await escreverPorRotulo('Descrição do serviço',
      'Instalacao das duas primeiras caminhonetes. Cliente pediu a visita no patio da empresa.')
    await medir('A visita, como foi combinada', [
      ['dia', dataBr(AMANHA)],
      ['hora', HORA_MARCADA],
      // O item da lista junta rotulo e detalhe (nome + telefone) sem separador:
      // "Tecnico Teste Geral44999000004". O quadro mostra o NOME.
      ['tecnico', String(tecnico || '').replace(/\d+$/, '').trim()],
    ])
    await print('ordem-agenda', 'cliente, placa, tecnico, dia e hora')
    await limparQuadro()

    await clicar('Salvar')
    await espera(3600)

    const ordem = await acharOrdem()
    if (!ordem) throw new Error('a ordem foi salva e nao apareceu na consulta')
    gravado.ordem = ordem.numero_os || `#${ordem.id}`
    gravado.hora_apos_criar = String(ordem.hora_agendada || '').slice(0, 5)
    const diaOk = String(ordem.data_agendada || '').startsWith(AMANHA)
    await medir('O que o servidor gravou', [
      ['ordem', gravado.ordem],
      ['dia pedido', dataBr(AMANHA)],
      ['dia gravado', dataBr(ordem.data_agendada || ''), diaOk ? 'bom' : 'mal'],
      ['hora pedida', HORA_MARCADA],
      ['hora gravada', gravado.hora_apos_criar || '(vazia)', gravado.hora_apos_criar === HORA_MARCADA ? 'bom' : 'mal'],
    ])
    await print('ordem-salva', 'a ordem na fila, com dia, hora e tecnico')
    await limparQuadro()

    await ir(`${BASE}/agenda`)
    await definirDataDaAgenda(AMANHA)
    await print('agenda-dia', `o dia ${dataBr(AMANHA)}, tecnico por tecnico`)

    // O cartao e achado pelo NUMERO DA ORDEM, e o botao por `Ver` no FIM do
    // rotulo. A primeira versao procurava a PLACA e qualquer botao com "Ver":
    // "Ver Semana", no cabecalho da tela, tambem casa — e o roteiro abriu a
    // visita de OUTRO cliente, remarcou a hora dela, e seguiu verde medindo a
    // ordem errada (ate escrever 16:00 na OS-000163 de outra pessoa). Por isso
    // a conferencia logo abaixo: a ficha aberta tem de ser a desta ordem.
    const abriuVisita = await clicarNoElemento(`(() => {
      const cartao = [...document.querySelectorAll('div')]
        .filter((c) => (c.textContent || '').includes(${JSON.stringify(gravado.ordem)}))
        .filter((c) => [...c.querySelectorAll('button')].some((b) => /Ver$/.test((b.textContent || '').trim())))
        .sort((a, b) => a.getBoundingClientRect().height - b.getBoundingClientRect().height)[0]
      if (!cartao) return null
      return [...cartao.querySelectorAll('button')].find((b) => /Ver$/.test((b.textContent || '').trim())) || null
    })()`)
    if (!abriuVisita) throw new Error('nao achei o botao Ver no cartao da visita')
    await espera(1800)
    if (await ordemDoModal() !== gravado.ordem) {
      throw new Error(`a ficha aberta e a de ${await ordemDoModal()}, e nao a de ${gravado.ordem}`)
    }
    await print('visita-ficha', 'a ficha da visita, em LEITURA')

    await clicarNoModal('Editar')
    await espera(1600)
    // Conferido DE NOVO depois do Editar: e aqui que o quadro trocava de dono.
    if (await ordemDoModal() !== gravado.ordem) {
      throw new Error(`o Editar abriu ${await ordemDoModal()}, e nao ${gravado.ordem}`)
    }
    await print('visita-editar', 'dia, hora e tecnico — os tres campos da gestao')

    await escreverNoModal('Hora', HORA_REMARCADA)
    await medir('Remarcar', [
      ['hora antiga', HORA_MARCADA],
      ['hora nova', HORA_REMARCADA],
      ['o que vai no PUT', 'so hora_agendada'],
    ])
    await print('visita-remarcada', 'o cliente pediu mais tarde: 16:00')
    await limparQuadro()

    await clicarNoModal('Salvar')
    await espera(3600)

    const ordemDepois = await acharOrdem()
    gravado.hora_apos_remarcar = String(ordemDepois?.hora_agendada || '').slice(0, 5)
    const andou = gravado.hora_apos_remarcar !== HORA_REMARCADA
    const diaSeguiu = String(ordemDepois?.data_agendada || '').startsWith(AMANHA)
    /* A hora que a FICHA mostra depois de salvar — e nao a que o banco tem.
       Salvar devolve o quadro para a leitura, e a leitura desenha a `ordem`
       que o quadro recebeu ao abrir: a agenda atras recarrega, o quadro nao.
       Quem remarca le a hora ANTIGA no instante seguinte ao Salvar, que e o
       sintoma de "remarquei e ele voltou sozinho". Medir so o banco aqui
       daria verde num caminho onde a pessoa ve vermelho. */
    const naFicha = await js(`(() => {
      const m = ${MODAL}
      const t = m && (m.textContent || '').match(/às (\\d{2}:\\d{2})/)
      return t ? t[1] : null
    })()`)
    gravado.hora_na_ficha = naFicha
    await medir('O que o servidor gravou, de novo', [
      ['pedido', HORA_REMARCADA],
      ['gravado no banco', gravado.hora_apos_remarcar || '(vazia)', andou ? 'mal' : 'bom'],
      ['mostrado na ficha', naFicha || '(sem hora)', naFicha === HORA_REMARCADA ? 'bom' : 'mal'],
      ['dia', dataBr(ordemDepois?.data_agendada || ''), diaSeguiu ? 'bom' : 'mal'],
    ])
    /* A legenda sai da MEDIDA, e nao de uma frase fixa: ela ja afirmou "a
     * ficha ainda diz 14:30" num print tirado depois da correcao, e legenda
     * que nao acompanha o que foi medido e a primeira coisa que faz um
     * artefato envelhecer mentindo. */
    await print('agenda-depois', andou
      ? `a hora ANDOU — gravou ${gravado.hora_apos_remarcar || 'nada'}`
      : naFicha === HORA_REMARCADA
        ? 'o banco e a ficha dizem 16:00'
        : `gravou 16:00; a ficha ainda diz ${naFicha || 'outra coisa'}`)
    await limparQuadro()

    await clicarNoModal('Fechar')
    await espera(2000)
    await print('agenda-cartao', 'fechado o quadro, o cartao mostra a hora nova')

    await clicar('Ver Semana')
    await espera(3000)
    await print('semana', 'a semana por tecnico: so o que esta em aberto')

    console.log('\n  gravado: ' + JSON.stringify(gravado))
  } finally {
    try { ws?.close() } catch { /* ok */ }
    proc.kill()
  }
}

main().catch((e) => { console.error('FALHOU no passo ' + passo + ': ' + e.message); process.exitCode = 1 })
