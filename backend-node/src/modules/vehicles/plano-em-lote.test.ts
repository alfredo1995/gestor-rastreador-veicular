import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { criarTenantVizinho, removerTenantVizinho, type TenantVizinho } from '../../test-support/dois-tenants.js'
import { prisma } from '../../config/database.js'
import { MAXIMO_POR_LOTE } from './plano-da-placa.js'

/**
 * Atribuir plano a varias placas de uma vez.
 *
 * ─── O que estes testes protegem ──────────────────────────────────────
 *
 * 1. **NAO sobrescreve por padrao.** Placa que ja tem plano e cliente com
 *    preco acordado; trocar em massa por descuido reprecifica quem ja e
 *    faturado, e o erro so aparece na fatura seguinte.
 *
 * 2. **Placa sem cliente nao derruba o lote.** Sao 10 delas em producao. A
 *    regra de uma placa por vez recusa com 422 — correta la, e desastrosa aqui,
 *    porque impediria as outras 393.
 *
 * 3. **Placa de outra empresa nao entra**, e a resposta nao diz que ela existe:
 *    conta como "nao encontrada", igual a um id inventado.
 *
 * 4. **A resposta diz o que ACONTECEU.** Quem manda 400 placas precisa saber
 *    quantas ficaram de fora e por que — senao a operacao parece completa e o
 *    buraco de receita continua, so que invisivel.
 *
 * 5. **O filtro `sem_plano` conta igual ao que lista.** A contagem e as linhas
 *    usam a mesma lista de condicoes; um filtro que dependesse do JOIN valeria
 *    so para as linhas, e o total da paginacao discordaria da tela.
 */

let api: ApiDeTeste
let tenantA: number
let vizinho: TenantVizinho
let clienteId: bigint
let planoA: bigint
let planoB: bigint

const lixo = { veiculos: [] as bigint[], planos: [] as bigint[] }

async function criarPlano(nome: string, valor: number): Promise<bigint> {
  const p = await prisma.plans.create({
    data: {
      tenant_id: BigInt(tenantA), nome, valor, status: 'ativo',
      created_at: new Date(), updated_at: new Date(),
    },
    select: { id: true },
  })
  lixo.planos.push(p.id)
  return p.id
}

let seq = 0
async function criarVeiculo(comCliente = true): Promise<bigint> {
  seq += 1
  const v = await prisma.vehicles.create({
    data: {
      tenant_id: BigInt(tenantA),
      client_id: comCliente ? clienteId : null,
      placa: `LOT${String(seq).padStart(4, '0')}`,
      marca: 'LOTE', modelo: 'TESTE', status: 'ativo',
      created_at: new Date(), updated_at: new Date(),
    },
    select: { id: true },
  })
  lixo.veiculos.push(v.id)
  return v.id
}

async function emLote(corpo: Record<string, unknown>) {
  return api.post('/api/vehicles/plano-em-lote', corpo)
}

async function planoDe(vehicleId: bigint): Promise<bigint | null> {
  const l = await prisma.plan_vehicle.findFirst({
    where: { tenant_id: BigInt(tenantA), vehicle_id: vehicleId }, select: { plan_id: true },
  })
  return l?.plan_id ?? null
}

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantA = await tenantDeTeste()
  vizinho = await criarTenantVizinho()

  const c = await prisma.clients.findFirst({ where: { tenant_id: BigInt(tenantA) }, select: { id: true } })
  if (!c) throw new Error('semente sem cliente')
  clienteId = c.id

  planoA = await criarPlano('LOTE PLANO A', 100)
  planoB = await criarPlano('LOTE PLANO B', 250)
})

beforeEach(async () => {
  // Cada caso monta as proprias placas; o vinculo de plano nao pode vazar.
  if (lixo.veiculos.length) {
    await prisma.plan_vehicle.deleteMany({ where: { vehicle_id: { in: lixo.veiculos } } })
  }
})

afterAll(async () => {
  if (lixo.veiculos.length) {
    await prisma.plan_vehicle.deleteMany({ where: { vehicle_id: { in: lixo.veiculos } } })
    await prisma.vehicles.deleteMany({ where: { id: { in: lixo.veiculos } } })
  }
  if (lixo.planos.length) await prisma.plans.deleteMany({ where: { id: { in: lixo.planos } } })
  await removerTenantVizinho(vizinho)
  await api.encerrar()
})

describe('atribui em lote', () => {
  it('precifica varias placas de uma vez, e soma o mensal', async () => {
    const a = await criarVeiculo()
    const b = await criarVeiculo()
    const c = await criarVeiculo()

    const r = await emLote({ plan_id: Number(planoA), vehicle_ids: [a, b, c].map(Number) })

    expect(r.status, `${r.status}: ${r.texto.slice(0, 200)}`).toBe(200)
    expect(r.json.data.atribuidas).toBe(3)
    expect(r.json.data.mensal_atribuido, '3 placas a R$ 100').toBe(300)
    for (const v of [a, b, c]) expect(String(await planoDe(v))).toBe(String(planoA))
  })

  it('a mensagem diz o que aconteceu, e nao apenas "ok"', async () => {
    const a = await criarVeiculo()
    const r = await emLote({ plan_id: Number(planoA), vehicle_ids: [Number(a)] })
    expect(r.json.message).toContain('1 placa(s) passaram a ter plano')
  })
})

describe('nao reprecifica quem ja tem plano', () => {
  it('placa com plano fica como estava, e a resposta conta', async () => {
    const a = await criarVeiculo()
    await emLote({ plan_id: Number(planoA), vehicle_ids: [Number(a)] })

    const r = await emLote({ plan_id: Number(planoB), vehicle_ids: [Number(a)] })

    expect(r.json.data.ja_tinham).toBe(1)
    expect(r.json.data.atribuidas).toBe(0)
    expect(String(await planoDe(a)), 'o plano da placa foi trocado sem pedido').toBe(String(planoA))
  })

  it('com `substituir`, troca — e diz quantas trocou', async () => {
    const a = await criarVeiculo()
    await emLote({ plan_id: Number(planoA), vehicle_ids: [Number(a)] })

    const r = await emLote({ plan_id: Number(planoB), vehicle_ids: [Number(a)], substituir: true })

    expect(r.json.data.substituidas).toBe(1)
    expect(r.json.data.ja_tinham).toBe(0)
    expect(String(await planoDe(a))).toBe(String(planoB))
  })

  /** `created_at` marca quando a venda daquela placa aconteceu. */
  it('trocar o plano nao reescreve a data original', async () => {
    const a = await criarVeiculo()
    await emLote({ plan_id: Number(planoA), vehicle_ids: [Number(a)] })
    const antes = await prisma.plan_vehicle.findFirst({ where: { vehicle_id: a }, select: { created_at: true } })

    await emLote({ plan_id: Number(planoB), vehicle_ids: [Number(a)], substituir: true })
    const depois = await prisma.plan_vehicle.findFirst({ where: { vehicle_id: a }, select: { created_at: true } })

    expect(depois?.created_at?.toISOString()).toBe(antes?.created_at?.toISOString())
  })
})

describe('o que fica de fora, e por que', () => {
  it('placa sem cliente nao entra, e nao derruba as outras', async () => {
    const comDono = await criarVeiculo()
    const orfa = await criarVeiculo(false)

    const r = await emLote({ plan_id: Number(planoA), vehicle_ids: [comDono, orfa].map(Number) })

    expect(r.status, 'uma placa sem cliente derrubou o lote inteiro').toBe(200)
    expect(r.json.data.atribuidas).toBe(1)
    expect(r.json.data.sem_cliente).toBe(1)
    expect(await planoDe(orfa)).toBeNull()
    expect(r.json.message).toContain('sem cliente')
  })

  it('placa de outra empresa conta como nao encontrada, sem dizer que existe', async () => {
    const minha = await criarVeiculo()
    const alheia = Number(vizinho.recursos.vehicles)

    const r = await emLote({ plan_id: Number(planoA), vehicle_ids: [Number(minha), alheia] })

    expect(r.json.data.atribuidas).toBe(1)
    expect(r.json.data.nao_encontradas).toBe(1)

    const vazou = await prisma.plan_vehicle.findFirst({ where: { vehicle_id: BigInt(alheia) } })
    expect(vazou, 'gravou plano na placa de outra empresa').toBeNull()
  })

  it('plano de outra empresa nao toca em nada', async () => {
    const a = await criarVeiculo()
    const r = await emLote({ plan_id: Number(vizinho.recursos.plans), vehicle_ids: [Number(a)] })

    expect(r.status).toBe(404)
    expect(await planoDe(a), 'o lote gravou apesar do plano alheio').toBeNull()
  })

  it('recusa lote acima do teto', async () => {
    const r = await emLote({
      plan_id: Number(planoA),
      vehicle_ids: Array.from({ length: MAXIMO_POR_LOTE + 1 }, (_, i) => i + 1),
    })
    expect(r.status).toBe(422)
  })
})

describe('o filtro de placas sem plano', () => {
  it('lista so as sem plano, e a contagem bate com as linhas', async () => {
    const semPlano = await criarVeiculo()
    const comPlano = await criarVeiculo()
    await emLote({ plan_id: Number(planoA), vehicle_ids: [Number(comPlano)] })

    const r = await api.get('/api/vehicles?status=sem_plano&per_page=100&search=LOTE')
    expect(r.status).toBe(200)

    const ids = (r.json.data as Array<{ id: number }>).map((v) => String(v.id))
    expect(ids, 'a placa sem plano nao apareceu').toContain(String(semPlano))
    expect(ids, 'a placa COM plano apareceu no filtro de sem plano').not.toContain(String(comPlano))

    // A contagem da paginacao usa as MESMAS condicoes das linhas.
    const total = Number(r.json.meta?.total ?? r.json.meta?.pagination?.total ?? ids.length)
    expect(total, 'o total da paginacao discorda das linhas').toBe(ids.length)
  })
})
