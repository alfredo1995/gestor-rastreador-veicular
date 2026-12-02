import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { randomBytes } from 'node:crypto'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'

/**
 * O HORARIO COMBINADO COM O CLIENTE, pela PORTA.
 *
 * ─── Por que este arquivo existe ──────────────────────────────────────
 *
 * Reclamacao do cliente em 05/10/2026: "meus colaboradores agendam e a agenda
 * se altera sozinho, o RASTOR esta mudando os horarios". Duas causas, as duas
 * invisiveis para quem olhava so a tela ou so o banco:
 *
 *   1. `hora_agendada` nao estava no schema zod de `service-orders` nem no
 *      `FILLABLE` do service. A tela da Agenda mandava o campo no PUT desde
 *      sempre; zod descarta chave desconhecida em silencio. A API respondia
 *      200, a tela dizia "OS atualizada", e nada era gravado.
 *   2. `/agenda/reorder` e `/agenda/optimize` eram os UNICOS lugares do
 *      backend que escreviam a coluna — com `08:00 + indice`, em todas as
 *      ordens do dia. Mover uma visita reescrevia o horario das outras.
 *
 * Medido no banco de producao no mesmo dia: 100 ordens, 7 com hora, todas
 * semeadas na empresa de teste. Nenhuma empresa real tinha conseguido marcar
 * horario nenhum — o campo parecia existir e nao existia.
 *
 * Em 08/10/2026 veio a SEGUNDA rodada do mesmo relato — "o agendamento ainda
 * troca o horario" —, porque a correcao de 05/10 trocou a reescrita por uma
 * PERMUTACAO: os relogios do dia ficavam e mudava quem atendia em cada um, o
 * que move a hora de cada cliente do mesmo jeito. Hoje a hora combinada nao sai
 * da ordem dela. Ver o cabecalho de `horarios-da-rota.ts`.
 *
 * `horarios-da-rota.test.ts` cobre a REGRA, em memoria. Este arquivo cobre a
 * PORTA: campo que nao esta no schema da rota passa em todo teste de regra e e
 * descartado na vida real. Ver [[testar-a-regra-nao-testa-a-porta]].
 */

let api: ApiDeTeste
let tenant: bigint
let clienteId: bigint
let instaladorId: bigint
const limpar: { ordens: bigint[]; instaladores: bigint[] } = { ordens: [], instaladores: [] }

/**
 * Dia proprio desta suite — e um dia DIFERENTE por caso.
 *
 * `/agenda/optimize` age sobre TODAS as ordens abertas do dia do instalador,
 * nao so sobre as que o teste acabou de criar. Com um dia unico para a suite,
 * as ordens de um caso entravam na rota do outro e a expectativa quebrava sem
 * que houvesse defeito nenhum. Ver [[teste-nao-limpa-dado-compartilhado]].
 */
const DIA = '2027-03-11'
const dia = (n: number): string => `2027-03-${String(11 + n).padStart(2, '0')}`

async function criarOrdem(corpo: Record<string, unknown>, quando: string = DIA): Promise<{ status: number; id?: bigint; texto: string }> {
  const r = await api.post('/api/service-orders', {
    tipo_servico: 'manutencao',
    client_id: Number(clienteId),
    installer_id: Number(instaladorId),
    data_agendada: quando,
    ...corpo,
  })
  const id = r.json?.data?.id ? BigInt(r.json.data.id) : undefined
  if (id) limpar.ordens.push(id)
  return { status: r.status, id, texto: r.texto }
}

async function horaNoBanco(id: bigint): Promise<string | null> {
  const so = await prisma.service_orders.findFirst({ where: { id }, select: { hora_agendada: true } })
  return so?.hora_agendada ?? null
}

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenant = BigInt(await tenantDeTeste())
  const agora = new Date()

  const c = await prisma.clients.findFirst({ where: { tenant_id: tenant }, select: { id: true } })
  if (!c) throw new Error('semente sem cliente para a empresa de teste')
  clienteId = c.id

  const i = await prisma.installers.create({
    data: {
      tenant_id: tenant, nome: `HORA instalador ${randomBytes(3).toString('hex')}`,
      status: 'ativo', created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  limpar.instaladores.push(i.id)
  instaladorId = i.id
}, 60_000)

afterAll(async () => {
  await prisma.service_orders.deleteMany({ where: { id: { in: limpar.ordens } } })
  await prisma.installers.deleteMany({ where: { id: { in: limpar.instaladores } } })
  await api.encerrar()
})

describe('o horario digitado chega ao banco', () => {
  it('a criacao grava a hora (o campo era descartado em silencio)', async () => {
    const { status, id, texto } = await criarOrdem({ hora_agendada: '14:30' })
    expect(status, texto.slice(0, 300)).toBe(201)
    expect(await horaNoBanco(id as bigint)).toBe('14:30')
  })

  it('a edicao troca a hora, e a resposta nao mente sobre isso', async () => {
    const { id } = await criarOrdem({ hora_agendada: '09:00' })
    const r = await api.put(`/api/service-orders/${id}`, { hora_agendada: '16:45' })
    expect(r.status, r.texto.slice(0, 300)).toBe(200)
    expect(await horaNoBanco(id as bigint)).toBe('16:45')
  })

  it('campo vazio LIMPA a hora — e o que o <input type="time"> manda apagado', async () => {
    const { id } = await criarOrdem({ hora_agendada: '11:00' })
    const r = await api.put(`/api/service-orders/${id}`, { hora_agendada: '' })
    expect(r.status, r.texto.slice(0, 300)).toBe(200)
    expect(await horaNoBanco(id as bigint)).toBeNull()
  })

  it('editar OUTRO campo nao apaga a hora combinada', async () => {
    const { id } = await criarOrdem({ hora_agendada: '13:15' })
    await api.put(`/api/service-orders/${id}`, { observacoes: 'cliente pediu ligar antes' })
    expect(await horaNoBanco(id as bigint)).toBe('13:15')
  })

  it('hora impossivel e RECUSADA, em vez de virar lixo na coluna', async () => {
    const r = await criarOrdem({ hora_agendada: '25:99' })
    expect(r.status).toBe(422)
  })

  it('a agenda do dia DEVOLVE a hora gravada', async () => {
    const { id } = await criarOrdem({ hora_agendada: '10:20' }, dia(1))
    const r = await api.get(`/api/agenda?date_from=${dia(1)}&date_to=${dia(1)}&installer_id=${instaladorId}`)
    expect(r.status).toBe(200)
    const item = (r.json.data as Array<{ id: string; hora_agendada: string | null }>)
      .find((o) => String(o.id) === String(id))
    expect(item?.hora_agendada).toBe('10:20')
  })
})

/**
 * A OUTRA metade de "a agenda some": a ordem perdia a data e ficava invisivel.
 *
 * Montado em producao em 05/10/2026, na empresa de teste: editar mandando a
 * data em branco respondia 200, gravava null, e a ordem sumia de TODA a
 * agenda — continuava aberta e continuava na lista de Ordens de Servico, mas
 * nao existia dia nenhum onde ela aparecesse.
 */
describe('ordem aberta nao fica sem data', () => {
  it('apagar a data na edicao e RECUSADO', async () => {
    const { id } = await criarOrdem({ hora_agendada: '10:00' }, dia(5))
    const r = await api.put(`/api/service-orders/${id}`, { data_agendada: null })
    expect(r.status).toBe(422)

    const so = await prisma.service_orders.findFirst({ where: { id: id as bigint }, select: { data_agendada: true } })
    expect(so?.data_agendada).not.toBeNull()
  })

  it('string vazia tambem nao passa — e o que o <input type="date"> manda em branco', async () => {
    const { id } = await criarOrdem({ hora_agendada: '10:00' }, dia(5))
    const r = await api.put(`/api/service-orders/${id}`, { data_agendada: '' })
    expect(r.status).toBe(422)
  })

  it('editar sem tocar na data continua funcionando (ausente nao e apagar)', async () => {
    const { id } = await criarOrdem({ hora_agendada: '10:00' }, dia(5))
    const r = await api.put(`/api/service-orders/${id}`, { observacoes: 'so mexi na observacao' })
    expect(r.status, r.texto.slice(0, 300)).toBe(200)
    const so = await prisma.service_orders.findFirst({ where: { id: id as bigint }, select: { data_agendada: true } })
    expect(so?.data_agendada).not.toBeNull()
  })

  it('a ordem continua alcancavel pela agenda do dia depois da recusa', async () => {
    const { id } = await criarOrdem({ hora_agendada: '10:00' }, dia(6))
    await api.put(`/api/service-orders/${id}`, { data_agendada: '' })
    const r = await api.get(`/api/agenda?date_from=${dia(6)}&date_to=${dia(6)}&installer_id=${instaladorId}`)
    const achou = (r.json.data as Array<{ id: string }>).some((o) => String(o.id) === String(id))
    expect(achou).toBe(true)
  })
})

/**
 * SEGUNDA RODADA, 08/10/2026. O relato voltou com a mesma frase — "o
 * agendamento ainda troca o horario" — e estava certo: a correcao de 05/10
 * trocou a reescrita por uma PERMUTACAO, e permutar move a hora de cada
 * cliente do mesmo jeito. Os dois primeiros casos deste bloco afirmavam a
 * troca como comportamento desejado; agora cobram o contrario.
 */
describe('reordenar a rota NAO mexe nos horarios combinados', () => {
  it('mover a ultima parada para a frente NAO troca as duas de horario', async () => {
    const a = await criarOrdem({ hora_agendada: '09:00', endereco: 'RUA A' }, dia(2))
    const b = await criarOrdem({ hora_agendada: '14:00', endereco: 'RUA B' }, dia(2))

    // O que a tela manda ao clicar na setinha: a lista inteira, na ordem nova.
    const r = await api.post('/api/agenda/reorder', {
      date: dia(2),
      installer_id: Number(instaladorId),
      ordered_so_ids: [Number(b.id), Number(a.id)],
    })
    expect(r.status, r.texto.slice(0, 300)).toBe(200)

    // Antes de 05/10: as duas viravam 08:00 e 09:00 (o 14:00 era destruido).
    // Depois de 05/10 e antes de hoje: A ficava com 14:00 e B com 09:00 — o
    // cliente da RUA A, que combinou 09:00, passava a ser esperado as 14:00.
    expect(await horaNoBanco(a.id as bigint), 'a hora combinada com a RUA A mudou').toBe('09:00')
    expect(await horaNoBanco(b.id as bigint), 'a hora combinada com a RUA B mudou').toBe('14:00')
  })

  it('otimizar a rota nao move nenhum horario combinado, e diz que manteve', async () => {
    const a = await criarOrdem({ hora_agendada: '08:40', endereco: 'ZZ FINAL' }, dia(3))
    const b = await criarOrdem({ hora_agendada: '15:10', endereco: 'AA INICIO' }, dia(3))

    const r = await api.post('/api/agenda/optimize', { date: dia(3), installer_id: Number(instaladorId) })
    expect(r.status, r.texto.slice(0, 300)).toBe(200)

    // "AA INICIO" vem antes no alfabeto, e ATE HOJE isso levava o 08:40 para
    // ela. O endereco decide a ORDEM de visita; o relogio, nao.
    expect(await horaNoBanco(a.id as bigint), 'ZZ FINAL perdeu o 08:40 combinado').toBe('08:40')
    expect(await horaNoBanco(b.id as bigint), 'AA INICIO perdeu o 15:10 combinado').toBe('15:10')

    // A tela precisa do numero para parar de dizer "N OS reordenadas" quando
    // nada foi reordenado. Ver `resumoDaRota` em `pages/Agenda.jsx`.
    const d = r.json.data as { mantidas: number; agendadas: number }
    expect(d.mantidas, 'as duas visitas ja combinadas deviam contar como mantidas').toBe(2)
    expect(d.agendadas).toBe(0)
  })

  it('otimizar DA hora a quem nao tem, sem tocar em quem tem', async () => {
    const combinada = await criarOrdem({ hora_agendada: '10:00', endereco: 'AAA PRIMEIRA' }, dia(7))
    const semHora = await criarOrdem({ endereco: 'BBB SEGUNDA' }, dia(7))
    await prisma.service_orders.updateMany({
      where: { id: { in: [semHora.id as bigint] } },
      data: { hora_agendada: null },
    })

    const r = await api.post('/api/agenda/optimize', { date: dia(7), installer_id: Number(instaladorId) })
    expect(r.status, r.texto.slice(0, 300)).toBe(200)

    expect(await horaNoBanco(combinada.id as bigint), 'a visita combinada foi movida').toBe('10:00')
    expect(await horaNoBanco(semHora.id as bigint), 'a visita sem hora nao recebeu horario').toBe('11:00')
  })

  it('dia sem horario nenhum continua recebendo a sequencia das 08:00', async () => {
    const a = await criarOrdem({ endereco: 'SEM HORA 1' }, dia(4))
    const b = await criarOrdem({ endereco: 'SEM HORA 2' }, dia(4))
    await prisma.service_orders.updateMany({
      where: { id: { in: [a.id as bigint, b.id as bigint] } },
      data: { hora_agendada: null },
    })

    const r = await api.post('/api/agenda/reorder', {
      date: dia(4),
      installer_id: Number(instaladorId),
      ordered_so_ids: [Number(a.id), Number(b.id)],
    })
    expect(r.status).toBe(200)
    expect(await horaNoBanco(a.id as bigint)).toBe('08:00')
    expect(await horaNoBanco(b.id as bigint)).toBe('09:00')
  })
})
