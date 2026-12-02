import type { RequestHandler } from 'express'
import { z } from 'zod'
import * as svc from './sellers.service.js'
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
  comissao: z.coerce.number().min(0).max(100).optional().nullable(),
  meta_mensal: z.coerce.number().nonnegative().optional().nullable(),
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
  ...comLogin, status: z.enum(['ativo', 'inativo']).optional() })

const rankingSchema = z.object({ mes: z.string().regex(/^\d{4}-\d{2}$/).optional() })
const commissionsQuerySchema = z.object({ status: z.string().optional() })

function tid(req: { auth?: { tenantId: number | null } }): number {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return req.auth.tenantId
}

/**
 * Para o perfil `vendedor`, o usuario logado — e `null` para os demais.
 *
 * O vendedor enxerga o PROPRIO cadastro (vinculado por `sellers.user_id`), e
 * nao o dos colegas: comissao, meta, vendas do mes e a lista de comissoes com
 * o nome do cliente de cada fatura sao dado de remuneracao de outra pessoa.
 * Ate 16/09/2026 bastava trocar o id na URL.
 */
function vendedorLogado(req: { auth?: { perfil: string; userId: number } }): number | null {
  return req.auth?.perfil === 'vendedor' ? req.auth.userId : null
}

export const list: RequestHandler = async (req, res, next) => {
  try {
    const params = listSchema.parse(req.query)
    const r = await svc.list({ tenantId: tid(req), ...params, somenteDoUsuario: vendedorLogado(req) })
    paginated(res, r.items, r.total, params.page, params.per_page, { counts: r.counts })
  } catch (e) { next(e) }
}
export const show: RequestHandler = async (req, res, next) => {
  try {
    await svc.exigirProprioSeVendedor(Number(req.params.id), tid(req), vendedorLogado(req))
    success(res, await svc.show(Number(req.params.id), tid(req)))
  } catch (e) { next(e) }
}
export const create: RequestHandler = async (req, res, next) => {
  try {
    const input = cadastroSchema.parse(req.body)
    success(res, await svc.create(input as Record<string, unknown>, tid(req)), comAcesso(input.login, 'Vendedor criado com sucesso.'), 201)
  } catch (e) { next(e) }
}
export const update: RequestHandler = async (req, res, next) => {
  try {
    const input = updateSchema.parse(req.body ?? {})
    success(res, await svc.update(Number(req.params.id), tid(req), input as Record<string, unknown>), comAcesso(input.login, 'Vendedor atualizado com sucesso.'))
  } catch (e) { next(e) }
}
export const destroy: RequestHandler = async (req, res, next) => {
  try { await svc.softDelete(Number(req.params.id), tid(req)); success(res, null, 'Vendedor desativado.') } catch (e) { next(e) }
}

export const ranking: RequestHandler = async (req, res, next) => {
  try {
    const params = rankingSchema.parse(req.query)
    success(res, await svc.ranking(tid(req), params.mes))
  } catch (e) { next(e) }
}

export const commissions: RequestHandler = async (req, res, next) => {
  try {
    const params = commissionsQuerySchema.parse(req.query)
    await svc.exigirProprioSeVendedor(Number(req.params.id), tid(req), vendedorLogado(req))
    const data = await svc.commissions(Number(req.params.id), tid(req), params.status)
    success(res, data)
  } catch (e) { next(e) }
}

