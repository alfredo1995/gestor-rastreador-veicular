import type { RequestHandler } from 'express'
import { z } from 'zod'
import * as svc from './expenses.service.js'
import { paginationSchema } from '../../utils/pagination.js'
import { success, paginated, errors } from '../../core/response.js'

const CATEGORIA = z.enum(['instalacao', 'comissao', 'marketing', 'plataforma', 'operacional', 'equipamento', 'outro'])

const listSchema = paginationSchema.extend({
  search: z.string().optional(),
  status: z.string().optional(),
  categoria: z.string().optional(),
  data_de: z.string().optional(),
  data_ate: z.string().optional(),
})
const createSchema = z.object({
  descricao: z.string().min(1).max(255),
  categoria: CATEGORIA,
  valor: z.coerce.number().nonnegative(),
  data: z.string(),
  fornecedor: z.string().max(255).optional().nullable(),
})
const updateSchema = createSchema.partial().extend({
  status: z.enum(['pendente', 'pago', 'cancelado']).optional(),
})

function tid(req: { auth?: { tenantId: number | null } }): number {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return req.auth.tenantId
}

export const list: RequestHandler = async (req, res, next) => {
  try {
    const params = listSchema.parse(req.query)
    const r = await svc.list({ tenantId: tid(req), ...params })
    paginated(res, r.items, r.total, params.page, params.per_page, { counts: r.counts })
  } catch (e) { next(e) }
}
export const show: RequestHandler = async (req, res, next) => {
  try { success(res, await svc.findOrFail(Number(req.params.id), tid(req))) } catch (e) { next(e) }
}
export const create: RequestHandler = async (req, res, next) => {
  try {
    const input = createSchema.parse(req.body)
    success(res, await svc.create(input as Record<string, unknown>, tid(req)), 'Despesa criada com sucesso.', 201)
  } catch (e) { next(e) }
}
export const update: RequestHandler = async (req, res, next) => {
  try {
    const input = updateSchema.parse(req.body ?? {})
    success(res, await svc.update(Number(req.params.id), tid(req), input as Record<string, unknown>), 'Despesa atualizada com sucesso.')
  } catch (e) { next(e) }
}
export const markAsPaid: RequestHandler = async (req, res, next) => {
  try { success(res, await svc.markAsPaid(Number(req.params.id), tid(req)), 'Despesa marcada como paga.') } catch (e) { next(e) }
}
export const destroy: RequestHandler = async (req, res, next) => {
  try { await svc.softDelete(Number(req.params.id), tid(req)); success(res, null, 'Despesa cancelada.') } catch (e) { next(e) }
}
