/**
 * CONFIRMACAO: o telefone e o agendamento, nas QUATRO portas.
 *
 * ─── Por que este roteiro existe, separado do percurso ───────────────
 *
 * O percurso de 08/10 (`percorrer-telefone-e-horario.mjs`) prova a TELA. Mas o
 * relato que o originou voltou com a palavra "ainda" — e relato com "ainda",
 * nesta base, quase sempre significa que a camada corrigida nao e a que a
 * pessoa esta vendo (ver memory/parar-de-destruir-nao-e-parar-de-mover).
 *
 * Telefone de lead entra por QUATRO portas, e cada uma pode estar certa ou
 * errada por conta propria:
 *
 *   1. a tela          — formulario do funil (provada no outro roteiro)
 *   2. a API direta    — POST /api/leads (site, bot e aplicativo postam aqui)
 *   3. a importacao    — POST /api/leads/importar (por onde as 1.018 entraram)
 *   4. o que ja esta gravado — nenhuma linha nova pode sair errada
 *
 * E mede a ARMADILHA que explica "ainda" sem haver defeito: uma aba aberta
 * ANTES da publicacao continua rodando o bundle antigo, com o defeito vivo,
 * ate recarregar. A tela mente para quem nao atualizou; o banco nao.
 *
 * ─── Uso ─────────────────────────────────────────────────────────────
 *
 *   SENHA='...' node scripts/roteiros/confirmar-telefone-e-horario.mjs
 *
 * Escreve o resultado em `Downloads/confirmacao-telefone-e-horario.json`.
 * Escreve SO na empresa 66 (guarda abaixo), e apaga as sondas no fim.
 */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const BASE = process.env.BASE || 'https://painel.rastor.com.br'
const EMAIL = process.env.EMAIL || 'admin.geral@rastor.com.br'
const SENHA = process.env.SENHA
const SONDA = 'SONDA CONFIRMACAO TELEFONE'

/**
 * A empresa onde isto pode rodar. Guarda explicita, e nao comentario: o login
 * do `.env` de alguem ja apontou para producao antes, e aqui o roteiro ESCREVE.
 */
const TENANT_PERMITIDO = 66

if (!SENHA) { console.error('falta SENHA'); process.exit(1) }

const digitos = (v) => String(v ?? '').replace(/[^0-9]/g, '')
const medidas = []
let token = ''

function anotar(porta, entrou, saiu, esperado) {
  const confere = digitos(saiu) === digitos(esperado)
  medidas.push({ porta, entrou, saiu: String(saiu ?? ''), esperado, confere })
  console.log(`  ${confere ? 'confere    ' : 'NAO CONFERE'}  ${porta.padEnd(24)} ${String(entrou).padEnd(20)} -> ${saiu}`)
  return confere
}

async function api(caminho, { metodo = 'GET', body } = {}) {
  const r = await fetch(`${BASE}/api${caminho}`, {
    method: metodo,
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const texto = await r.text()
  let json
  try { json = JSON.parse(texto) } catch { json = { bruto: texto.slice(0, 300) } }
  return { status: r.status, json }
}

// ─── entrar, e CONFERIR em qual empresa ────────────────────────────────
const entrada = await api('/auth/login', { metodo: 'POST', body: { email: EMAIL, senha: SENHA } })
if (!entrada.json?.success) { console.error('login recusado:', entrada.json?.message); process.exit(1) }
// O campo e `access_token`, nao `token`. Ler o nome errado aqui devolve 401 em
// tudo que vem depois — e 401 com corpo vazio ja foi lido como "a lista esta
// vazia" nesta base (ver memory/ESTADO-ATUAL, 07/10). Por isso o roteiro
// RECUSA seguir sem token, em vez de medir quatro portas contra o nada.
token = entrada.json.data.access_token
if (!token) { console.error('login respondeu sem access_token:', Object.keys(entrada.json.data || {})); process.exit(1) }
const usuario = entrada.json.data.user
if (Number(usuario.tenant_id) !== TENANT_PERMITIDO) {
  console.error(`Abortado: este roteiro ESCREVE e so roda na empresa ${TENANT_PERMITIDO}; o login e da ${usuario.tenant_id}.`)
  process.exit(1)
}
console.log(`entrou como ${usuario.nome} (empresa ${usuario.tenant_id})`)

const criados = []

// ─── porta 2: a API direta, por onde o site, o bot e o aplicativo postam ──
console.log('')
console.log('porta 2 — API direta (POST /api/leads)')
const formatos = [
  ['numero daqui', '11991785801', '11991785801'],
  ['com o 55 do pais', '5511991785801', '11991785801'],
  ['mascarado com o pais', '+55 11 99178-5801', '11991785801'],
  ['fixo de 10 digitos', '1133334444', '1133334444'],
]
for (const [rotulo, valor, esperado] of formatos) {
  const r = await api('/leads', { metodo: 'POST', body: { nome: `${SONDA} API`, telefone: valor, whatsapp: valor, origem: 'site' } })
  const lead = r.json?.data
  if (!lead?.id) { anotar(`API ${rotulo}`, valor, `ERRO ${r.status}`, esperado); continue }
  criados.push(lead.id)
  const lido = (await api(`/leads/${lead.id}`)).json?.data
  anotar(`API ${rotulo}`, valor, lido?.telefone, esperado)
}

// ─── porta 3: a importacao de planilha, por onde as 1.018 entraram ────────
console.log('')
console.log('porta 3 — importacao de planilha (POST /api/leads/importar)')
// Numero DIFERENTE do usado na porta 2 de proposito: a importacao pula linha
// com telefone repetido (e a deduplicacao compara pelo numero ja sem o 55,
// que e metade do motivo de `telefoneDoCadastro` existir). Reusar o mesmo
// numero aqui faria a planilha ser pulada e a porta ficar SEM MEDIDA, com cara
// de erro.
const FONE_PLANILHA = '5511987654321'
const WHATS_PLANILHA = '+55 11 98765-4321'
const imp = await api('/leads/importar', {
  metodo: 'POST',
  body: { linhas: [{ nome: `${SONDA} PLANILHA`, telefone: FONE_PLANILHA, whatsapp: WHATS_PLANILHA, origem: 'site' }] },
})
console.log(`  a importacao respondeu: ${JSON.stringify(imp.json?.data ?? imp.json)}`)
const resposta = (await api(`/leads?search=${encodeURIComponent('987654321')}&per_page=20`)).json
const lista = Array.isArray(resposta?.data) ? resposta.data : resposta?.data?.items ?? []
const daPlanilha = lista.find((l) => String(l.nome || '').includes('PLANILHA'))
if (daPlanilha) criados.push(daPlanilha.id)
anotar('planilha telefone', FONE_PLANILHA, daPlanilha?.telefone ?? `NAO ACHEI (status ${imp.status})`, '11987654321')
anotar('planilha whatsapp', WHATS_PLANILHA, daPlanilha?.whatsapp ?? '-', '11987654321')

// ─── o agendamento: ida e volta DUAS vezes, que e quando ele andava ───────
console.log('')
console.log('agendamento — o instante sobrevive a dois Salvar?')
const agenda = { horario_marcado: '09/10/2026 14:30 (Sao Paulo)', voltas: [], parou: false }
const nasceu = (await api('/leads', {
  metodo: 'POST',
  body: { nome: `${SONDA} AGENDA`, origem: 'site', proxima_acao: new Date('2026-10-09T14:30:00-03:00').toISOString() },
})).json?.data
if (nasceu?.id) {
  criados.push(nasceu.id)
  for (let volta = 1; volta <= 2; volta++) {
    const lido = (await api(`/leads/${nasceu.id}`)).json?.data
    const emSaoPaulo = new Date(lido.proxima_acao).toLocaleString('pt-BR', {
      timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
    })
    agenda.voltas.push({ volta, gravado: lido.proxima_acao, em_sao_paulo: emSaoPaulo })
    console.log(`  volta ${volta}: ${lido.proxima_acao}  =  ${emSaoPaulo} em Sao Paulo`)
    // salvar de novo mandando o MESMO instante, como a tela corrigida faz
    await api(`/leads/${nasceu.id}`, { metodo: 'PUT', body: { proxima_acao: lido.proxima_acao } })
  }
  agenda.parou = agenda.voltas.every((v) => v.em_sao_paulo === agenda.voltas[0].em_sao_paulo)
  console.log(`  ${agenda.parou ? 'parou — o horario nao anda mais' : 'AINDA ANDA'}`)
}

// ─── a armadilha: qual bundle o painel serve agora ────────────────────────
console.log('')
console.log('a armadilha do "ainda": que codigo a aba da pessoa esta rodando')
const html = await (await fetch(`${BASE}/`, { headers: { Accept: 'text/html' } })).text()
const bundle = (html.match(/[/]assets[/]index-[A-Za-z0-9_-]+[.]js/) || [])[0] || '(nao achei)'
const saude = (await api('/health')).json
console.log(`  bundle servido agora: ${bundle}`)
console.log(`  publicado em: ${saude?.codigo?.publicado_em} (commit ${saude?.codigo?.commit})`)
console.log('  uma aba aberta ANTES disso segue rodando o bundle velho ate recarregar.')

// ─── faxina: a sonda nao fica no funil de ninguem ─────────────────────────
let apagados = 0
for (const id of criados) {
  const r = await api(`/leads/${id}`, { metodo: 'DELETE' })
  if (r.status < 300) apagados++
}
console.log('')
console.log(`sondas apagadas: ${apagados} de ${criados.length}`)

const resultado = {
  medido_em: new Date().toISOString(),
  base: BASE,
  empresa: usuario.tenant_id,
  commit_em_producao: saude?.codigo?.commit,
  publicado_em: saude?.codigo?.publicado_em,
  bundle_servido: bundle,
  telefone: medidas,
  agendamento: agenda,
  sondas_apagadas: `${apagados}/${criados.length}`,
  tudo_confere: medidas.every((m) => m.confere) && agenda.parou === true,
}
const saida = join(homedir(), 'Downloads', 'confirmacao-telefone-e-horario.json')
writeFileSync(saida, JSON.stringify(resultado, null, 2))
console.log('')
console.log(`===== ${resultado.tudo_confere ? 'TUDO CONFERE' : 'TEM COISA ERRADA'} =====`)
console.log(saida)
