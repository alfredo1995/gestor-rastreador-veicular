import { prisma } from '../../config/database.js'
import { errors } from '../../core/response.js'
import type { Prisma } from '@prisma/client'

export interface ListParams {
  page: number
  per_page: number
  plataforma?: string
}

export async function list(p: ListParams) {
  const where: Prisma.platform_plansWhereInput = {}
  if (p.plataforma) where.plataforma = p.plataforma as 'trackmax' | 'traccar'

  const [total, plans] = await prisma.$transaction([
    prisma.platform_plans.count({ where }),
    prisma.platform_plans.findMany({
      where,
      orderBy: [{ plataforma: 'asc' }, { max_veiculos: 'asc' }],
      skip: (p.page - 1) * p.per_page,
      take: p.per_page,
      include: {
        _count: { select: { tenants: true } },
      },
    }),
  ])

  const items = plans.map((p) => ({
    id: p.id,
    plataforma: p.plataforma,
    nome: p.nome,
    max_veiculos: p.max_veiculos,
    valor: p.valor,
    valor_por_veiculo: p.valor_por_veiculo,
    status: p.status,
    created_at: p.created_at,
    updated_at: p.updated_at,
    tenants_count: p._count.tenants,
  }))
  return { items, total }
}

export async function findOrFail(id: number) {
  const plan = await prisma.platform_plans.findUnique({ where: { id: BigInt(id) } })
  if (!plan) throw errors.notFound('Plano não encontrado.')
  return plan
}

export async function show(id: number) {
  const plan = await findOrFail(id)
  const tenants = await prisma.tenants.findMany({
    where: { platform_plan_id: BigInt(id) },
    select: { id: true, empresa_nome: true, status: true },
  })
  return { ...plan, tenants }
}

/**
 * Teto de placas devolvidas POR EMPRESA.
 *
 * A maior empresa de producao tinha 413 veiculos em 29/09/2026, e o catalogo
 * vende ate 10.000: sem teto, abrir o quadro de um plano grande baixaria a
 * frota inteira de cada empresa dele num JSON so. O teto e generoso de
 * proposito — quem quer a lista completa usa a tela de Veiculos, que pagina —
 * e a resposta diz quantas FICARAM de fora, porque corte silencioso se le como
 * "e so isso que existe".
 */
const TETO_DE_PLACAS = 500

/**
 * As placas que ocupam um plano, agrupadas por empresa.
 *
 * O que o cartao do plano mostrava era "ate N veiculos" e "X empresa(s)" — o
 * que o plano VENDE e quantos compraram. Faltava o que decide conversa de
 * upgrade: quanto do limite ja esta ocupado, e por quais placas. O limite e
 * POR EMPRESA, nao um bolo do plano: duas empresas no plano de 50 tem 50 cada
 * uma, e por isso a conta de ocupacao e feita empresa a empresa.
 *
 * A contagem usa a MESMA definicao da tela de Empresas (`vehicles_count`):
 * todo veiculo do tenant, sem filtrar status. Se divergisse, o cartao diria
 * "413/1000" e este quadro diria outro numero para a mesma empresa.
 */
export async function placasDoPlano(id: number) {
  const plano = await findOrFail(id)

  const tenants = await prisma.tenants.findMany({
    where: { platform_plan_id: BigInt(id) },
    select: { id: true, empresa_nome: true, status: true },
    orderBy: { empresa_nome: 'asc' },
  })

  const empresas = await Promise.all(
    tenants.map(async (t) => {
      const [total, veiculos] = await prisma.$transaction([
        prisma.vehicles.count({ where: { tenant_id: t.id } }),
        prisma.vehicles.findMany({
          where: { tenant_id: t.id },
          // Mesma ordem da listagem de Veiculos: com placa primeiro (a coluna
          // gerada `sem_placa` existe para isso), e depois alfabetica.
          orderBy: [{ sem_placa: 'asc' }, { placa: 'asc' }],
          take: TETO_DE_PLACAS,
          select: {
            id: true,
            placa: true,
            marca: true,
            modelo: true,
            tipo: true,
            tipo_veiculo: true,
            cor: true,
            status: true,
          },
        }),
      ])
      return {
        id: Number(t.id),
        empresa_nome: t.empresa_nome,
        status: t.status,
        total,
        // Quantas nao couberam: o quadro escreve isso na tela.
        nao_listadas: Math.max(0, total - veiculos.length),
        placas: veiculos.map((v) => ({ ...v, id: Number(v.id) })),
      }
    })
  )

  return {
    plano: {
      id: Number(plano.id),
      nome: plano.nome,
      plataforma: plano.plataforma,
      max_veiculos: plano.max_veiculos,
    },
    empresas,
  }
}

export interface CreateInput {
  plataforma: 'trackmax' | 'traccar'
  nome: string
  max_veiculos: number
  valor: number
  valor_por_veiculo?: number | null
}

export async function create(input: CreateInput) {
  const valor_por_veiculo =
    input.valor_por_veiculo != null && input.valor_por_veiculo > 0
      ? input.valor_por_veiculo
      : input.max_veiculos > 0
      ? Math.round((input.valor / input.max_veiculos) * 100) / 100
      : 0

  return prisma.platform_plans.create({
    data: {
      plataforma: input.plataforma,
      nome: input.nome,
      max_veiculos: input.max_veiculos,
      valor: input.valor,
      valor_por_veiculo,
      status: 'ativo',
      created_at: new Date(),
      updated_at: new Date(),
    },
  })
}

export async function update(id: number, input: Partial<CreateInput> & { status?: 'ativo' | 'inativo' }) {
  await findOrFail(id)
  const data: Prisma.platform_plansUpdateInput = { updated_at: new Date() }
  if (input.plataforma !== undefined) data.plataforma = input.plataforma
  if (input.nome !== undefined) data.nome = input.nome
  if (input.max_veiculos !== undefined) data.max_veiculos = input.max_veiculos
  if (input.valor !== undefined) data.valor = input.valor
  if (input.valor_por_veiculo !== undefined && input.valor_por_veiculo !== null) {
    data.valor_por_veiculo = input.valor_por_veiculo
  } else if (input.valor !== undefined && input.max_veiculos !== undefined && input.max_veiculos > 0) {
    data.valor_por_veiculo = Math.round((input.valor / input.max_veiculos) * 100) / 100
  }
  if (input.status !== undefined) data.status = input.status
  return prisma.platform_plans.update({ where: { id: BigInt(id) }, data })
}

export async function remove(id: number) {
  await findOrFail(id)
  const count = await prisma.tenants.count({ where: { platform_plan_id: BigInt(id) } })
  if (count > 0) {
    throw errors.unprocessable(`Não e possível remover. ${count} empresa(s) usam este plano.`)
  }
  await prisma.platform_plans.delete({ where: { id: BigInt(id) } })
}
