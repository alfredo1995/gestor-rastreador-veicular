import type { RequestHandler } from 'express'
import { z } from 'zod'
import * as svc from './plans.service.js'
import { paginationSchema } from '../../utils/pagination.js'
import { success, paginated, errors } from '../../core/response.js'

const PERIODICIDADE = z.enum(['semanal', 'quinzenal', 'mensal', 'bimestral', 'trimestral', 'semestral', 'anual'])

const listSchema = paginationSchema.extend({
  search: z.string().optional(),
  status: z.string().optional(),
  // A tela de Planos ordena por PREÇO; o resto do painel (os seletores de
  // plano) continua recebendo por nome, que é o default do serviço. Lista
  // fechada por `enum`: ordenação vinda de fora vira nome de coluna.
  ordenar: z.enum(svc.ORDENACOES).optional(),
})

const createSchema = z.object({
  nome: z.string().min(1).max(255),
  descricao: z.string().optional().nullable(),
  valor: z.coerce.number().nonnegative(),
  periodicidade: PERIODICIDADE.optional().nullable(),
  tempo_contrato: z.coerce.number().int().nonnegative().optional().nullable(),
  modelo_contrato_id: z.coerce.number().int().positive().optional().nullable(),
  carencia_dias: z.coerce.number().int().nonnegative().optional().nullable(),
  promocional: z.union([z.boolean(), z.coerce.number()]).optional().nullable(),
})
const updateSchema = createSchema.partial().extend({
  status: z.enum(['ativo', 'inativo']).optional(),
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
  // `ficha`, e não `findOrFail`: quem abre um plano quer ver o modelo de
  // contrato pelo NOME e quais placas estão nele — ver `plans.service.ts`.
  try { success(res, await svc.ficha(Number(req.params.id), tid(req))) } catch (e) { next(e) }
}
export const create: RequestHandler = async (req, res, next) => {
  try {
    const input = createSchema.parse(req.body)
    success(res, await svc.create(input as Record<string, unknown>, tid(req)), 'Plano criado com sucesso.', 201)
  } catch (e) { next(e) }
}
export const update: RequestHandler = async (req, res, next) => {
  try {
    const input = updateSchema.parse(req.body ?? {})
    success(res, await svc.update(Number(req.params.id), tid(req), input as Record<string, unknown>), 'Plano atualizado com sucesso.')
  } catch (e) { next(e) }
}
export const destroy: RequestHandler = async (req, res, next) => {
  try { await svc.softDelete(Number(req.params.id), tid(req)); success(res, null, 'Plano desativado.') } catch (e) { next(e) }
}
