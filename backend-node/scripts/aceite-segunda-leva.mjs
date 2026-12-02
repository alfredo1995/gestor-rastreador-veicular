/**
 * Segunda leva do aceite: os modulos que NUNCA rodaram.
 *
 * ─── Como estes itens foram escolhidos ────────────────────────────────
 *
 * Nao por palpite: contando linha em producao. As tabelas em ZERO dizem quais
 * modulos existem e nunca foram usados, e sao esses que este roteiro percorre.
 *
 *   client_leads 0 · expenses 0 · geofence_vehicles 0 · notifications 0
 *   payouts 0 · referrals 0 · support_tickets 0 · reajustes 0
 *
 * O caso mais concreto: **21 geocercas e ZERO veiculos vinculados**. Cerca sem
 * veiculo nao dispara alerta nenhum — ela existe, aparece na tela, e nao serve
 * para nada. E a listagem nao diz isso.
 *
 * Tudo no sandbox (empresa 5). Pela PORTA, como a tela faz.
 */

import { encode } from '../dist/core/jwt.js'
import { prisma } from '../dist/config/database.js'
import { exigirSandbox } from './exigir-sandbox.mjs'

const TENANT = Number(process.env.BASE_TENANT ?? 5)
const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:3000'
// Era `if (TENANT === 2)` — lista de id, que envelhece na primeira empresa
// real nova. Agora a empresa e quem responde. Ver exigir-sandbox.mjs.

const resultados = []
let TOKEN = ''
const reg = (passo, ok, det) => {
  resultados.push({ ok })
  console.log(`${ok ? 'PASSOU' : 'FALHOU'}  ${passo}${det ? '  ·  ' + det : ''}`)
}

async function chamar(metodo, caminho, corpo, semToken = false) {
  const h = { 'content-type': 'application/json', accept: 'application/json' }
  if (!semToken) h.authorization = `Bearer ${TOKEN}`
  const r = await fetch(`${BASE}/api${caminho}`, {
    method: metodo, headers: h, body: corpo === undefined ? undefined : JSON.stringify(corpo),
  })
  let json
  try { json = JSON.parse(await r.text()) } catch { json = {} }
  return { status: r.status, json }
}
const get = (c, s) => chamar('GET', c, undefined, s)
const post = (c, b, s) => chamar('POST', c, b, s)
const del = (c, b) => chamar('DELETE', c, b)

// ─── 1. NPS: o cliente RESPONDE ────────────────────────────────────────

async function nps() {
  const pendente = await prisma.nps_responses.findFirst({
    where: { tenant_id: BigInt(TENANT), nota: null },
    select: { id: true, token: true },
  })
  if (!pendente?.token) return reg('NPS · resposta do cliente', false, 'nenhum disparo pendente com token')

  // A pagina abre SEM login — quem responde e o cliente.
  const p = await get(`/portal/nps/${pendente.token}`, true)
  reg('NPS · pagina abre sem login', p.status === 200, p.status === 200 ? 'o cliente le a pergunta' : `HTTP ${p.status}`)

  const r = await post(`/portal/nps/${pendente.token}`, { nota: 9, comentario: 'Aceite ponta a ponta' }, true)
  reg('NPS · cliente responde', r.status < 300, r.status < 300 ? 'nota 9 registrada' : `HTTP ${r.status} ${r.json?.message ?? ''}`)

  // Responder duas vezes nao pode virar duas respostas.
  const r2 = await post(`/portal/nps/${pendente.token}`, { nota: 1, comentario: 'segunda tentativa' }, true)
  const depois = await prisma.nps_responses.findUnique({ where: { id: pendente.id }, select: { nota: true } })
  reg('NPS · nao aceita resposta em dobro', Number(depois?.nota) === 9,
    Number(depois?.nota) === 9 ? `a nota continua 9 (HTTP ${r2.status} na segunda)` : `a nota virou ${depois?.nota}`)

  const s = await get('/nps/stats')
  reg('NPS · estatisticas', s.status === 200,
    s.status === 200 ? JSON.stringify(s.json?.data ?? {}).slice(0, 120) : `HTTP ${s.status}`)
}

// ─── 2. GEOCERCA: vincular veiculo ─────────────────────────────────────

async function geocerca() {
  // `coordenadas` num campo so (a rota aceita string, array ou objeto), e nao
  // latitude/longitude soltos — a cerca pode ser circulo OU poligono, e um par
  // de colunas nao representaria o segundo.
  const cerca = await post('/geofences', {
    nome: `CERCA ACEITE ${Date.now()}`,
    tipo: 'circulo',
    coordenadas: { lat: -16.6869, lng: -49.2648 },
    raio: 500,
    alerta_entrada: 1, alerta_saida: 1,
  })
  if (cerca.status >= 300) return reg('geocerca · criar', false, `HTTP ${cerca.status} ${cerca.json?.message ?? ''}`)
  const cercaId = cerca.json?.data?.id
  reg('geocerca · criar', true, `cerca ${cercaId}, raio 500 m`)

  const v = await prisma.vehicles.findFirst({
    where: { tenant_id: BigInt(TENANT), status: 'ativo' }, select: { id: true, placa: true },
  })
  const lig = await post(`/geofences/${cercaId}/vehicles`, { vehicle_ids: [Number(v.id)] })
  reg('geocerca · vincular veiculo', lig.status < 300,
    lig.status < 300
      ? `placa ${v.placa} vinculada — sem isto a cerca nao dispara alerta nenhum`
      : `HTTP ${lig.status} ${lig.json?.message ?? ''}`)

  const conf = await prisma.geofence_vehicles.count({ where: { geofence_id: BigInt(cercaId) } })
  reg('geocerca · o vinculo ficou gravado', conf === 1, `${conf} veiculo(s)`)

  const desl = await del(`/geofences/${cercaId}/vehicles`, { vehicle_ids: [Number(v.id)] })
  reg('geocerca · desvincular', desl.status < 300,
    desl.status < 300 ? 'desfazer tambem funciona' : `HTTP ${desl.status}`)

  await prisma.geofence_vehicles.deleteMany({ where: { geofence_id: BigInt(cercaId) } })
  await prisma.geofences.delete({ where: { id: BigInt(cercaId) } })
}

// ─── 3. INDICACAO: o fluxo do cliente que indica ───────────────────────

async function indicacao() {
  const cliente = await prisma.clients.findFirst({
    where: { tenant_id: BigInt(TENANT) }, select: { id: true, nome: true },
  })
  const cod = await get(`/referrals/code/${cliente.id}`)
  const codigo = cod.json?.data?.codigo ?? cod.json?.data?.referral_code ?? cod.json?.data?.code
  reg('indicacao · codigo do cliente', Boolean(codigo),
    codigo ? `${cliente.nome} -> ${codigo}` : `HTTP ${cod.status} ${JSON.stringify(cod.json?.data ?? {}).slice(0, 80)}`)
  if (!codigo) return

  // A pagina publica que o indicado abre.
  const p = await get(`/portal/indique/${codigo}`, true)
  reg('indicacao · pagina publica', p.status === 200,
    p.status === 200 ? 'o indicado ve de quem veio' : `HTTP ${p.status}`)

  const nome = `INDICADO ACEITE ${Date.now().toString().slice(-6)}`
  const env = await post(`/portal/indique/${codigo}`, {
    nome, telefone: '62999990000', email: 'indicado@ex.com', cidade: 'GOIANIA',
  }, true)
  reg('indicacao · o indicado se cadastra', env.status < 300,
    env.status < 300 ? 'virou lead para a equipe' : `HTTP ${env.status} ${env.json?.message ?? ''}`)

  const lead = await prisma.client_leads.count({ where: { tenant_id: BigInt(TENANT) } })
  const ind = await prisma.referrals.count({ where: { tenant_id: BigInt(TENANT) } })
  reg('indicacao · lead e indicacao gravados', lead > 0 && ind > 0, `${lead} lead(s), ${ind} indicacao(oes)`)
}

// ─── 4. CONTAS A PAGAR ─────────────────────────────────────────────────

async function despesas() {
  // `data`, e nao `vencimento`. A categoria vem de uma lista fechada de sete.
  const d = await post('/expenses', {
    descricao: 'Chips do mes — aceite', categoria: 'operacional',
    valor: 540, data: new Date().toISOString().slice(0, 10),
    fornecedor: 'OPERADORA TESTE',
  })
  if (d.status >= 300) return reg('despesa · criar', false, `HTTP ${d.status} ${d.json?.message ?? ''}`)
  const id = d.json?.data?.id
  reg('despesa · criar', true, `R$ 540,00`)

  const pg = await post(`/expenses/${id}/pay`, { data_pagamento: new Date().toISOString().slice(0, 10) })
  reg('despesa · dar baixa', pg.status < 300, pg.status < 300 ? 'marcada como paga' : `HTTP ${pg.status} ${pg.json?.message ?? ''}`)

  const cx = await get('/cashflow')
  reg('fluxo de caixa · responde', cx.status === 200,
    cx.status === 200 ? Object.keys(cx.json?.data ?? {}).slice(0, 5).join(', ') : `HTTP ${cx.status}`)

  await prisma.expenses.deleteMany({ where: { id: BigInt(id) } })
}

// ─── 5. SUPORTE ────────────────────────────────────────────────────────

async function suporte() {
  const cliente = await prisma.clients.findFirst({ where: { tenant_id: BigInt(TENANT) }, select: { id: true } })
  const t = await post('/support-tickets', {
    client_id: Number(cliente.id), assunto: 'Rastreador sem sinal',
    descricao: 'O cliente relata que o veiculo sumiu do mapa ontem a noite.',
    prioridade: 'alta',
  })
  if (t.status >= 300) return reg('suporte · abrir chamado', false, `HTTP ${t.status} ${t.json?.message ?? ''}`)
  const id = t.json?.data?.id
  reg('suporte · abrir chamado', true, `chamado ${id}, prioridade alta`)

  const rp = await post(`/support-tickets/${id}/reply`, { mensagem: 'Verificamos: o chip estava sem sinal na regiao.' })
  reg('suporte · responder', rp.status < 300, rp.status < 300 ? 'resposta registrada' : `HTTP ${rp.status} ${rp.json?.message ?? ''}`)

  const fc = await post(`/support-tickets/${id}/close`, { solucao: 'Chip trocado' })
  reg('suporte · fechar', fc.status < 300, fc.status < 300 ? 'chamado encerrado' : `HTTP ${fc.status} ${fc.json?.message ?? ''}`)

  await prisma.support_messages.deleteMany({ where: { ticket_id: BigInt(id) } })
  await prisma.support_tickets.delete({ where: { id: BigInt(id) } })
}

// ─── 6. FECHAMENTO: gerar o PAGAMENTO, e nao so a previa ───────────────

async function fechamento() {
  const periodo = new Date().toISOString().slice(0, 7)
  const g = await post('/payouts/generate', { tipo: 'tecnico', periodo })
  if (g.status >= 300) return reg('fechamento · gerar', false, `HTTP ${g.status} ${g.json?.message ?? ''}`)
  // Conferido no BANCO, e nao pelo nome do campo da resposta: ja errei tres
  // vezes hoje presumindo nome, e uma delas imprimiu R$ 0,00 sobre comissao
  // lancada.
  const gravados = await prisma.payouts.count({ where: { tenant_id: BigInt(TENANT), periodo } })
  reg('fechamento · gerar o pagamento', gravados > 0,
    `${gravados} no banco · resposta: ${JSON.stringify(g.json?.data ?? {}).slice(0, 90)}`)

  // A listagem exige `tipo` ALEM de `periodo` — sem ele o zod barra e a
  // resposta vem vazia, que se le como 'nao ha fechamento' em vez de 'faltou
  // um filtro'.
  const l = await get(`/payouts?tipo=tecnico&periodo=${periodo}`)
  const linhas = l.json?.data ?? []
  reg('fechamento · aparece na listagem', l.status === 200 && linhas.length > 0,
    `${linhas.length} linha(s)` + (linhas[0] ? ` · ${linhas[0].pessoa_nome ?? ''} R$ ${linhas[0].valor_total ?? linhas[0].valor ?? '?'}` : ''))

  // Gerar duas vezes nao pode duplicar: o unico e (tenant, tipo, pessoa, periodo).
  const g2 = await post('/payouts/generate', { tipo: 'tecnico', periodo })
  const depois = (await get(`/payouts?tipo=tecnico&periodo=${periodo}`)).json?.data ?? []
  reg('fechamento · gerar de novo nao duplica', depois.length === linhas.length,
    `continua ${depois.length} (HTTP ${g2.status} na segunda)`)

  await prisma.payouts.deleteMany({ where: { tenant_id: BigInt(TENANT) } })
}

// ─── principal ─────────────────────────────────────────────────────────

async function principal() {
  await exigirSandbox(prisma, TENANT, 'percorrer a segunda leva do aceite')
  const u = await prisma.users.findFirst({
    where: { tenant_id: BigInt(TENANT), perfil: 'admin', status: 'ativo' }, select: { id: true, email: true },
  })
  TOKEN = await encode({ sub: Number(u.id), tenant_id: TENANT, perfil: 'admin' })
  console.log(`\nsegunda leva na empresa ${TENANT}, como ${u.email}\n${'-'.repeat(72)}\n`)

  for (const [nome, fn] of [['NPS', nps], ['GEOCERCA', geocerca], ['INDICACAO', indicacao],
                            ['DESPESAS', despesas], ['SUPORTE', suporte], ['FECHAMENTO', fechamento]]) {
    try { await fn() } catch (e) { reg(`${nome} · erro`, false, e.message) }
    console.log('')
  }

  const ok = resultados.filter((r) => r.ok).length
  console.log(`${'-'.repeat(72)}\nRESUMO  ${ok} de ${resultados.length} passaram`)
}

principal()
  .catch((e) => console.error('ERRO:', e.message))
  .finally(() => prisma.$disconnect())
