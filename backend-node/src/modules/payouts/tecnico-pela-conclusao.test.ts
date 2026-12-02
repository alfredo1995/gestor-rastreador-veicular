import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'

/**
 * O TECNICO E PAGO PELO MES EM QUE CONCLUIU (17/09/2026).
 *
 * A apuracao filtrava `service_orders.created_at` e somava so as `concluida`.
 * Uma OS aberta em 28/08 e concluida em 03/09 nao entrava em fechamento nenhum:
 * em agosto ainda nao estava concluida, em setembro nao tinha sido criada. O
 * tecnico simplesmente nao recebia por ela, e ninguem percebia — o valor nao
 * aparecia como pendencia em lugar algum.
 *
 * O fechamento de PONTO ja usava `data_conclusao`; o de tecnico ficou para
 * tras.
 */

let api: ApiDeTeste
let tenant: bigint
let installerId: bigint
let clienteId: bigint
const ordens: bigint[] = []

const ABERTURA = new Date(2026, 4, 28, 10, 0, 0)   // 28/05/2026
const CONCLUSAO = new Date(2026, 5, 3, 16, 0, 0)   // 03/06/2026
const MES_DA_ABERTURA = '2026-05'
const MES_DA_CONCLUSAO = '2026-06'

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
      tenant_id: tenant, nome: 'CONCLUSAO tecnico', status: 'ativo',
      created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  installerId = i.id

  // A ordem nasce pela ROTA (a numeracao e a validacao sao dela) e so as datas
  // sao ajustadas no banco: e o caso que se quer exercitar — aberta num mes,
  // concluida no seguinte.
  const criada = await api.post('/api/service-orders', {
    tipo_servico: 'instalacao', client_id: Number(clienteId),
    installer_id: Number(installerId), valor: 540,
  })
  expect(criada.status, criada.texto.slice(0, 200)).toBe(201)
  const osId = BigInt(criada.json.data.id)
  ordens.push(osId)
  await prisma.service_orders.update({
    where: { id: osId },
    data: { status: 'concluida', created_at: ABERTURA, updated_at: CONCLUSAO, data_conclusao: CONCLUSAO },
  })
}, 60_000)

afterAll(async () => {
  if (ordens.length) await prisma.service_orders.deleteMany({ where: { id: { in: ordens } } })
  await prisma.installers.deleteMany({ where: { id: installerId } })
  await api.encerrar()
})

async function apurado(periodo: string): Promise<number> {
  const r = await api.get(`/api/payouts/preview?tipo=tecnico&periodo=${periodo}`)
  expect(r.status, r.texto.slice(0, 200)).toBe(200)
  const linhas = (r.json.data?.items ?? []) as Array<Record<string, unknown>>
  const minha = linhas.find((l) => Number(l.pessoa_id) === Number(installerId) && l.pessoa_origem === 'installers')
  return Number(minha?.valor_total ?? 0)
}

describe('apuracao do tecnico', () => {
  it('a OS entra no mes em que foi CONCLUIDA', async () => {
    expect(await apurado(MES_DA_CONCLUSAO)).toBe(540)
  })

  it('e nao no mes em que foi aberta', async () => {
    // Ate 17/09/2026 era o contrario: contava na abertura, e a OS concluida no
    // mes seguinte sumia dos dois fechamentos.
    expect(await apurado(MES_DA_ABERTURA)).toBe(0)
  })
})
