import type { RequestHandler } from 'express'
import { z } from 'zod'
import * as svc from './installers.service.js'
import { paginationSchema } from '../../utils/pagination.js'
import { success, paginated, errors } from '../../core/response.js'
import { loginDoCadastroSchema, temLogin } from '../users/login-do-cadastro.js'

const listSchema = paginationSchema.extend({
  search: z.string().optional(),
  status: z.string().optional(),
})

const createSchema = z.object({
  nome: z.string().min(1).max(255),
  telefone: z.string().max(20).optional().nullable(),
  cidade: z.string().max(100).optional().nullable(),
  valor_instalacao: z.coerce.number().nonnegative().optional().nullable(),
  codigo: z.string().max(20).optional().nullable(),
  user_id: z.coerce.number().int().positive().optional().nullable(),
})
/**
 * O corpo aceita `login` — o acesso que nasce com o cadastro.
 *
 * Fica num schema a parte, e nao dentro de `createSchema`, porque
 * `updateSchema` e `createSchema.partial()`: herdado, o PUT ganharia o campo
 * por tabela e nao por decisao. Aqui os DOIS aceitam de proposito (dar acesso
 * a quem ja estava cadastrado e o caso mais comum), mas essa e uma escolha
 * escrita, e nao um efeito colateral da heranca.
 */
const comLogin = { login: loginDoCadastroSchema.optional().nullable() }
const cadastroSchema = createSchema.extend(comLogin)

/**
 * A mensagem DIZ que o acesso nasceu junto.
 *
 * "Vendedor criado com sucesso" descreve METADE do que aconteceu quando o
 * formulario trouxe e-mail e senha — e a outra metade e justamente a que a
 * pessoa precisa repassar a quem vai entrar. Sem isto, so abrindo a tela de
 * Usuarios para saber se a conta existe. Mesmo tratamento do cliente que
 * nasce com a placa e da operadora que nasce com o APN.
 */
function comAcesso(bruto: unknown, base: string): string {
  if (!temLogin(bruto)) return base
  const email = (bruto as { email: string }).email
  return `${base.replace(/\.$/, '')}, com acesso para ${email}.`
}


const updateSchema = createSchema.partial().extend({
  ...comLogin, status: z.string().optional() })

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
    const input = cadastroSchema.parse(req.body)
    success(res, await svc.create(input as Record<string, unknown>, tid(req)), comAcesso(input.login, 'Instalador criado com sucesso.'), 201)
  } catch (e) { next(e) }
}
export const update: RequestHandler = async (req, res, next) => {
  try {
    const input = updateSchema.parse(req.body ?? {})
    success(res, await svc.update(Number(req.params.id), tid(req), input as Record<string, unknown>), comAcesso(input.login, 'Instalador atualizado com sucesso.'))
  } catch (e) { next(e) }
}
export const destroy: RequestHandler = async (req, res, next) => {
  try { await svc.softDelete(Number(req.params.id), tid(req)); success(res, null, 'Instalador desativado.') } catch (e) { next(e) }
}
