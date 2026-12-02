import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { randomBytes } from 'node:crypto'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'
import { encode } from '../../core/jwt.js'
import { MODELOS, ESTADO_ITEM } from './checklist.catalogo.js'

/** PNG que a rota ACEITA (o 1x1 puro e recusado como canvas em branco). */
const PNG_ASSINATURA = Buffer.concat([
  Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'),
  Buffer.alloc(400, 7),
])

/**
 * A recusa tem de ser POR ESTAR ENCERRADA. Um corpo invalido tambem da 422, e
 * um teste que aceitasse qualquer 422 passaria com o defeito de volta.
 */
function recusadaPorEncerrada(r: { status: number; json: { message?: string } }, estado: string): void {
  expect(r.status).toBe(422)
  expect(String(r.json?.message)).toContain(estado)
}

/**
 * ORDEM ENCERRADA NAO VOLTA E NAO MUDA (17/09/2026).
 *
 * A analise de 17/09 achou que nenhuma operacao da OS conferia o status atual:
 *
 *   - `POST /agenda/os/:id/start` devolvia ordem concluida para `em_andamento`,
 *     e dali ela era concluida DE NOVO — outra `data_conclusao`, outro aviso ao
 *     cliente, e a ordem mudando de mes no fechamento do tecnico;
 *   - ordem CANCELADA podia ser concluida, e concluir ativa a placa e gera
 *     comissao;
 *   - o DELETE cancelava ordem concluida, tirando o valor do tecnico com a
 *     placa ainda ativa;
 *   - check-list, itens e assinatura seguiam editaveis — reassinar apaga a
 *     assinatura anterior, que e a prova numa reclamacao de avaria.
 *
 * E o instalador criava ordem com `valor` livre: uma "manutencao" de R$ 5.000
 * em nome dele, concluida na hora, entrava no fechamento.
 *
 * Os testes conferem o BANCO depois de cada recusa: um 422 que ainda assim
 * gravou nao protege nada.
 */

let api: ApiDeTeste
let tenant: bigint
let tokenInstalador: string
let clienteId: number
const ordens: bigint[] = []
const usuarios: bigint[] = []
const instaladores: bigint[] = []

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenant = BigInt(await tenantDeTeste())
  const cliente = await prisma.clients.findFirst({ where: { tenant_id: tenant }, select: { id: true } })
  if (!cliente) throw new Error('semente sem cliente para a empresa de teste')
  clienteId = Number(cliente.id)

  const agora = new Date()
  const u = await prisma.users.create({
    data: {
      tenant_id: tenant, nome: 'ENCERRADA instalador',
      email: `encerrada.${randomBytes(4).toString('hex')}@ordem-encerrada.local`,
      senha: 'nao-usada', perfil: 'instalador', status: 'ativo', created_at: agora, updated_at: agora,
    },
  })
  usuarios.push(u.id)
  // Ligado a um cadastro de instalador, como toda conta de tecnico nasce
  // desde 26/09/2026: sem vinculo o tecnico nao ve nem abre ordem nenhuma.
  const i = await prisma.installers.create({
    data: { tenant_id: tenant, nome: 'ENCERRADA instalador', user_id: u.id, status: 'ativo', created_at: agora, updated_at: agora },
    select: { id: true },
  })
  instaladores.push(i.id)
  tokenInstalador = await encode({ sub: Number(u.id), tenant_id: Number(tenant), perfil: 'instalador' })
}, 60_000)

afterAll(async () => {
  if (ordens.length) {
    await prisma.service_order_items.deleteMany({ where: { service_order_id: { in: ordens } } })
    await prisma.service_order_checklists.deleteMany({ where: { service_order_id: { in: ordens } } })
    await prisma.nps_responses.deleteMany({ where: { service_order_id: { in: ordens } } }).catch(() => {})
    await prisma.whatsapp_queue.deleteMany({ where: { tenant_id: tenant, texto: { contains: 'ENCERRADA' } } }).catch(() => {})
    await prisma.service_orders.deleteMany({ where: { id: { in: ordens } } })
  }
  if (instaladores.length) await prisma.installers.deleteMany({ where: { id: { in: instaladores } } })
  if (usuarios.length) await prisma.users.deleteMany({ where: { id: { in: usuarios } } })
  await api.encerrar()
})

/** Manutencao: nao exige montagem, entao conclui sem depender do estoque do seed. */
async function novaOrdem(): Promise<number> {
  const r = await api.post('/api/service-orders', {
    tipo_servico: 'manutencao', client_id: clienteId, observacoes: 'ENCERRADA teste',
  })
  expect(r.status, r.texto.slice(0, 200)).toBe(201)
  const id = Number(r.json.data.id)
  ordens.push(BigInt(id))
  return id
}

const lerOrdem = (id: number) =>
  prisma.service_orders.findUniqueOrThrow({
    where: { id: BigInt(id) },
    select: { status: true, data_conclusao: true, data_inicio: true, observacoes: true },
  })

describe('ordem CONCLUIDA', () => {
  let id: number
  let concluidaEm: Date | null

  beforeAll(async () => {
    id = await novaOrdem()
    const f = await api.post(`/api/service-orders/${id}/finish`, {})
    expect(f.status, f.texto.slice(0, 200)).toBe(200)
    concluidaEm = (await lerOrdem(id)).data_conclusao
    expect(concluidaEm).toBeInstanceOf(Date)
  })

  it('"Iniciar" nao a devolve para em_andamento', async () => {
    recusadaPorEncerrada(await api.post(`/api/agenda/os/${id}/start`, {}), 'concluida')
    expect((await lerOrdem(id)).status).toBe('concluida')
  })

  it('o PUT nao a reabre nem a edita', async () => {
    expect((await api.put(`/api/service-orders/${id}`, { status: 'aberta' })).status).toBe(422)
    recusadaPorEncerrada(await api.put(`/api/service-orders/${id}`, { observacoes: 'mudado depois' }), 'concluida')
    const o = await lerOrdem(id)
    expect(o.status).toBe('concluida')
    expect(o.observacoes).toBe('ENCERRADA teste')
  })

  it('concluir de novo e recusado e nao regrava a data de conclusao', async () => {
    recusadaPorEncerrada(await api.post(`/api/service-orders/${id}/finish`, {}), 'concluida')
    recusadaPorEncerrada(await api.post(`/api/agenda/os/${id}/finish`, {}), 'concluida')
    expect((await lerOrdem(id)).data_conclusao).toEqual(concluidaEm)
  })

  it('o DELETE nao cancela ordem concluida', async () => {
    recusadaPorEncerrada(await api.delete(`/api/service-orders/${id}`), 'concluida')
    expect((await lerOrdem(id)).status).toBe('concluida')
  })

  it('check-list, itens e assinatura ficam congelados', async () => {
    // Corpos VALIDOS — os mesmos que uma ordem aberta aceita (ver o describe
    // de ordem aberta abaixo). So o estado da ordem pode explicar a recusa.
    const checklist = await api.post(`/api/service-orders/${id}/checklist`, {
      forma: 'carro', momento: 'antes',
      respostas: MODELOS.carro.map((i) => ({ chave: i.chave, status: ESTADO_ITEM.NAO_FUNCIONA })),
    })
    recusadaPorEncerrada(checklist, 'concluida')

    recusadaPorEncerrada(
      await api.post(`/api/service-orders/${id}/items`, { descricao: 'item depois', valor: 10 }), 'concluida')

    recusadaPorEncerrada(await api.post(`/api/service-orders/${id}/assinatura`, {
      imagem: `data:image/png;base64,${PNG_ASSINATURA.toString('base64')}`,
      nome: 'OUTRA PESSOA',
    }), 'concluida')

    expect(await prisma.service_order_checklists.count({ where: { service_order_id: BigInt(id) } })).toBe(0)
    expect(await prisma.service_order_items.count({ where: { service_order_id: BigInt(id) } })).toBe(0)
  })
})

describe('ordem CANCELADA', () => {
  it('nao pode ser concluida nem iniciada', async () => {
    const id = await novaOrdem()
    expect((await api.delete(`/api/service-orders/${id}`)).status).toBe(200)

    recusadaPorEncerrada(await api.post(`/api/service-orders/${id}/finish`, {}), 'cancelada')
    recusadaPorEncerrada(await api.post(`/api/agenda/os/${id}/start`, {}), 'cancelada')
    const o = await lerOrdem(id)
    expect(o.status).toBe('cancelada')
    expect(o.data_conclusao).toBeNull()
  })
})

describe('ordem ABERTA continua funcionando', () => {
  it('iniciar duas vezes nao regrava a hora de inicio', async () => {
    const id = await novaOrdem()
    expect((await api.post(`/api/agenda/os/${id}/start`, {})).status).toBe(200)
    const inicio = (await lerOrdem(id)).data_inicio
    expect(inicio).toBeInstanceOf(Date)

    await new Promise((r) => setTimeout(r, 20))
    expect((await api.post(`/api/agenda/os/${id}/start`, {})).status).toBe(200)
    const o = await lerOrdem(id)
    expect(o.status).toBe('em_andamento')
    expect(o.data_inicio).toEqual(inicio)
  })

  it('edicao, check-list, item, assinatura e cancelamento de ordem aberta sao aceitos', async () => {
    // Os MESMOS corpos recusados na ordem concluida: prova que la a recusa
    // veio do estado, e nao do corpo.
    const id = await novaOrdem()
    expect((await api.put(`/api/service-orders/${id}`, { observacoes: 'ajuste' })).status).toBe(200)
    const checklist = await api.post(`/api/service-orders/${id}/checklist`, {
      forma: 'carro', momento: 'antes',
      respostas: MODELOS.carro.map((i) => ({ chave: i.chave, status: ESTADO_ITEM.NAO_FUNCIONA })),
    })
    expect(checklist.status, checklist.texto.slice(0, 200)).toBe(200)
    expect((await api.post(`/api/service-orders/${id}/items`, { descricao: 'item depois', valor: 10 })).status).toBe(201)
    const assinatura = await api.post(`/api/service-orders/${id}/assinatura`, {
      imagem: `data:image/png;base64,${PNG_ASSINATURA.toString('base64')}`,
      nome: 'OUTRA PESSOA',
    })
    expect(assinatura.status, assinatura.texto.slice(0, 200)).toBe(200)
    expect((await api.delete(`/api/service-orders/${id}`)).status).toBe(200)
  })
})

describe('instalador criando ordem', () => {
  it('nao define valor nem vendedor', async () => {
    const tk = { token: tokenInstalador }
    const comValor = await api.post('/api/service-orders',
      { tipo_servico: 'manutencao', client_id: clienteId, valor: 5000 }, tk)
    expect(comValor.status).toBe(403)

    const vendedor = await prisma.sellers.findFirst({ where: { tenant_id: tenant }, select: { id: true } })
    if (vendedor) {
      const comVendedor = await api.post('/api/service-orders',
        { tipo_servico: 'manutencao', client_id: clienteId, seller_id: Number(vendedor.id) }, tk)
      expect(comVendedor.status).toBe(403)
    }
  })

  it('continua podendo abrir ordem sem os campos de dinheiro', async () => {
    const r = await api.post('/api/service-orders',
      { tipo_servico: 'manutencao', client_id: clienteId, observacoes: 'ENCERRADA aberta pelo tecnico' },
      { token: tokenInstalador })
    expect(r.status, r.texto.slice(0, 200)).toBe(201)
    ordens.push(BigInt(r.json.data.id))
    const o = await prisma.service_orders.findUniqueOrThrow({
      where: { id: BigInt(r.json.data.id) }, select: { valor: true },
    })
    // Manutencao nao recebe o valor padrao de instalacao.
    expect(Number(o.valor ?? 0)).toBe(0)
  })
})
