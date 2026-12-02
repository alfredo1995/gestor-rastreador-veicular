import type { RequestHandler } from 'express'
import { campoDeSenha } from '../../core/senha.js'
import { z } from 'zod'
import * as svc from './users.service.js'
import { paginationSchema } from '../../utils/pagination.js'
import { success, paginated, errors } from '../../core/response.js'

// A lista vem do service, e nao repetida aqui: ver `PERFIL_USER`.
const PERFIL = z.enum(svc.PERFIL_USER)

const listSchema = paginationSchema.extend({
  search: z.string().optional(),
  perfil: z.string().optional(),
  status: z.string().optional(),
})

const createSchema = z.object({
  nome: z.string().min(1).max(255),
  email: z.string().email().max(255),
  senha: campoDeSenha(),
  telefone: z.string().max(20).optional().nullable(),
  perfil: PERFIL,
  comissao: z.coerce.number().min(0).max(100).optional().nullable(),
})

const updateSchema = z.object({
  nome: z.string().min(1).max(255).optional(),
  email: z.string().email().max(255).optional(),
  senha: campoDeSenha().optional(),
  telefone: z.string().max(20).optional().nullable(),
  perfil: PERFIL.optional(),
  comissao: z.coerce.number().min(0).max(100).optional().nullable(),
  status: z.enum(['ativo', 'inativo']).optional(),
})

export const list: RequestHandler = async (req, res, next) => {
  try {
    if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
    const params = listSchema.parse(req.query)
    const result = await svc.list({ ...params, tenantId: req.auth.tenantId })
    paginated(res, result.items, result.total, params.page, params.per_page, { counts: result.counts })
  } catch (err) {
    next(err)
  }
}

export const show: RequestHandler = async (req, res, next) => {
  try {
    if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
    const id = Number(req.params.id)
    const user = await svc.findOrFail(id, req.auth.tenantId)
    success(res, user)
  } catch (err) {
    next(err)
  }
}

export const create: RequestHandler = async (req, res, next) => {
  try {
    if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
    const input = createSchema.parse(req.body)
    const user = await svc.create({ ...input, tenantId: req.auth.tenantId })
    success(res, user, 'Usuário criado com sucesso.', 201)
  } catch (err) {
    next(err)
  }
}

export const update: RequestHandler = async (req, res, next) => {
  try {
    if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
    const id = Number(req.params.id)
    const input = updateSchema.parse(req.body ?? {})
    const user = await svc.update(id, req.auth.tenantId, input)
    success(res, user, 'Usuário atualizado com sucesso.')
  } catch (err) {
    next(err)
  }
}

export const destroy: RequestHandler = async (req, res, next) => {
  try {
    if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
    const id = Number(req.params.id)
    await svc.softDelete(id, req.auth.tenantId, req.auth.userId)
    success(res, null, 'Usuário desativado com sucesso.')
  } catch (err) {
    next(err)
  }
}
