import type { RequestHandler } from 'express'
import { z } from 'zod'
import * as svc from './installation-points.service.js'
import { paginationSchema } from '../../utils/pagination.js'
import { success, paginated, errors } from '../../core/response.js'

const listSchema = paginationSchema.extend({
  search: z.string().optional(),
  status: z.string().optional(),
})
const createSchema = z.object({
  nome: z.string().min(1).max(255),
  responsavel: z.string().max(255).optional().nullable(),
  endereco: z.string().max(255).optional().nullable(),
  cidade: z.string().max(100).optional().nullable(),
  estado: z.string().max(2).optional().nullable(),
  telefone: z.string().max(20).optional().nullable(),
  valor_por_instalacao: z.coerce.number().nonnegative().optional().nullable(),
})
const updateSchema = createSchema.partial().extend({ status: z.string().optional() })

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
  try { success(res, await svc.show(Number(req.params.id), tid(req))) } catch (e) { next(e) }
}
export const create: RequestHandler = async (req, res, next) => {
  try {
    const input = createSchema.parse(req.body)
    success(res, await svc.create(input as Record<string, unknown>, tid(req)), 'Ponto de instalação criado.', 201)
  } catch (e) { next(e) }
}
export const update: RequestHandler = async (req, res, next) => {
  try {
    const input = updateSchema.parse(req.body ?? {})
    success(res, await svc.update(Number(req.params.id), tid(req), input as Record<string, unknown>), 'Ponto atualizado.')
  } catch (e) { next(e) }
}
export const destroy: RequestHandler = async (req, res, next) => {
  try { await svc.softDelete(Number(req.params.id), tid(req)); success(res, null, 'Ponto desativado.') } catch (e) { next(e) }
}
