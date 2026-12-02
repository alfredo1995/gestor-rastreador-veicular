import type { RequestHandler } from 'express'
import { z } from 'zod'
import * as svc from './platform-plans.service.js'
import { paginationSchema } from '../../utils/pagination.js'
import { success, paginated } from '../../core/response.js'

const PLATAFORMA = z.enum(['trackmax', 'traccar'])

const listSchema = paginationSchema.extend({
  per_page: z.coerce.number().int().min(1).max(100).default(50),
  plataforma: z.string().optional(),
})

const createSchema = z.object({
  plataforma: PLATAFORMA,
  nome: z.string().min(1).max(255),
  max_veiculos: z.coerce.number().int().positive(),
  valor: z.coerce.number().nonnegative(),
  valor_por_veiculo: z.coerce.number().nonnegative().optional().nullable(),
})

const updateSchema = createSchema.partial().extend({
  status: z.enum(['ativo', 'inativo']).optional(),
})

export const list: RequestHandler = async (req, res, next) => {
  try {
    const params = listSchema.parse(req.query)
    const result = await svc.list(params)
    paginated(res, result.items, result.total, params.page, params.per_page)
  } catch (err) {
    next(err)
  }
}

export const show: RequestHandler = async (req, res, next) => {
  try {
    const plan = await svc.show(Number(req.params.id))
    success(res, plan)
  } catch (err) {
    next(err)
  }
}

export const placas: RequestHandler = async (req, res, next) => {
  try {
    const dados = await svc.placasDoPlano(Number(req.params.id))
    success(res, dados)
  } catch (err) {
    next(err)
  }
}

export const create: RequestHandler = async (req, res, next) => {
  try {
    const input = createSchema.parse(req.body)
    const plan = await svc.create(input)
    success(res, plan, 'Plano criado com sucesso.', 201)
  } catch (err) {
    next(err)
  }
}

export const update: RequestHandler = async (req, res, next) => {
  try {
    const input = updateSchema.parse(req.body ?? {})
    const plan = await svc.update(Number(req.params.id), input)
    success(res, plan, 'Plano atualizado com sucesso.')
  } catch (err) {
    next(err)
  }
}

export const destroy: RequestHandler = async (req, res, next) => {
  try {
    await svc.remove(Number(req.params.id))
    success(res, null, 'Plano removido.')
  } catch (err) {
    next(err)
  }
}
