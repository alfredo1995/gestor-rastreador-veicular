import type { Prisma } from '@prisma/client'
import { prisma } from '../../config/database.js'
import { errors } from '../../core/response.js'
import { statusCounts } from '../../core/status-counts.js'
import { contem } from '../../core/busca.js'

const FILLABLE = ['descricao', 'categoria', 'valor', 'data', 'fornecedor'] as const
const UPDATABLE = [...FILLABLE, 'status'] as const

function pick<K extends string>(input: Record<string, unknown>, fields: readonly K[]): Record<K, unknown> {
  const out = {} as Record<K, unknown>
  for (const f of fields) if (f in input) out[f] = input[f]
  return out
}

function coerceTypes(data: Record<string, unknown>): void {
  if (typeof data.data === 'string') data.data = new Date(data.data)
}

export interface ListParams {
  tenantId: number
  page: number
  per_page: number
  search?: string
  status?: string
  categoria?: string
  data_de?: string
  data_ate?: string
}

export async function list(p: ListParams) {
  const where: Prisma.expensesWhereInput = { tenant_id: BigInt(p.tenantId) }
  if (p.search) {
    where.OR = [
      { descricao: contem(p.search) },
      { fornecedor: contem(p.search) },
    ]
  }
  if (p.status) where.status = p.status
  if (p.categoria) where.categoria = p.categoria
  if (p.data_de || p.data_ate) {
    where.data = {}
    if (p.data_de) (where.data as { gte?: Date }).gte = new Date(p.data_de)
    if (p.data_ate) (where.data as { lte?: Date }).lte = new Date(p.data_ate)
  }

  const [total, items, counts] = await Promise.all([
    prisma.expenses.count({ where }),
    prisma.expenses.findMany({
      where, orderBy: { data: 'desc' },
      skip: (p.page - 1) * p.per_page, take: p.per_page,
    }),
    statusCounts(prisma, 'expenses', p.tenantId, ['pendente', 'pago', 'cancelado']),
  ])
  return { items, total, counts }
}

export async function findOrFail(id: number, tenantId: number) {
  const e = await prisma.expenses.findFirst({ where: { id: BigInt(id), tenant_id: BigInt(tenantId) } })
  if (!e) throw errors.notFound('Despesa não encontrada.')
  return e
}

export async function create(input: Record<string, unknown>, tenantId: number) {
  const data = pick(input, FILLABLE)
  coerceTypes(data)
  return prisma.expenses.create({
    data: {
      tenant_id: BigInt(tenantId),
      status: 'pendente',
      ...data,
      descricao: data.descricao as string,
      valor: data.valor as number,
      created_at: new Date(),
      updated_at: new Date(),
    } as Prisma.expensesUncheckedCreateInput,
  })
}

export async function update(id: number, tenantId: number, input: Record<string, unknown>) {
  await findOrFail(id, tenantId)
  const data = pick(input, UPDATABLE)
  coerceTypes(data)
  return prisma.expenses.update({
    where: { id: BigInt(id) },
    data: { ...data, updated_at: new Date() } as Prisma.expensesUncheckedUpdateInput,
  })
}

export async function markAsPaid(id: number, tenantId: number) {
  await findOrFail(id, tenantId)
  return prisma.expenses.update({
    where: { id: BigInt(id) },
    data: { status: 'pago', updated_at: new Date() },
  })
}

export async function softDelete(id: number, tenantId: number) {
  await findOrFail(id, tenantId)
  await prisma.expenses.update({
    where: { id: BigInt(id) },
    data: { status: 'cancelado', updated_at: new Date() },
  })
}
