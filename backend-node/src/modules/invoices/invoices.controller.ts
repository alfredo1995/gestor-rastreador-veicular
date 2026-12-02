import type { RequestHandler } from 'express'
import { z } from 'zod'
import * as svc from './invoices.service.js'
import { paginationSchema } from '../../utils/pagination.js'
import { success, paginated, errors } from '../../core/response.js'
import { exigirClienteDoTenant } from '../../core/vinculos.js'

const listSchema = paginationSchema.extend({
  search: z.string().optional(),
  status: z.string().optional(),
  client_id: z.coerce.number().int().positive().optional(),
  vencimento_de: z.string().optional(),
  vencimento_ate: z.string().optional(),
})

const createSchema = z.object({
  client_id: z.coerce.number().int().positive(),
  valor: z.coerce.number().nonnegative(),
  vencimento: z.string(),
  provider: z.string().max(30).optional().nullable(),
  cpf_cliente: z.string().max(20).optional().nullable(),
  telefone_cliente: z.string().max(20).optional().nullable(),
  recorrente: z.union([z.boolean(), z.coerce.number()]).optional().nullable(),
  proximo_vencimento: z.string().optional().nullable(),
})
const updateSchema = createSchema.partial().extend({
  status: z.enum(['pendente', 'pago', 'cancelado', 'atrasado']).optional(),
})

/**
 * Declarar uma fatura PAGA sem o gateway confirmar e ato do `admin`.
 *
 * A regra ja estava escrita em `POST /cobrancas/faturas/:id/baixa-manual`
 * (so admin, com valor, data, forma e observacao). Mas havia dois atalhos
 * abertos ao `financeiro` que faziam o mesmo sem nada disso: o `PUT` com
 * `status: pago` e o `POST /invoices/:id/pay`. E o mesmo `PUT` desfazia um
 * pagamento — voltava `pago` para `pendente`, devolvendo a fatura a regua de
 * cobranca e ao bloqueio de quem ja pagou (revisao de 16/09/2026).
 */
async function recusarBaixaForaDoAdmin(
  req: { auth?: { perfil: string } }, id: number, tenantId: number, status: string | undefined
): Promise<void> {
  if (status === undefined || req.auth?.perfil === 'admin') return
  if (status === 'pago') throw errors.forbidden('Somente o administrador da baixa manual em fatura.')
  const atual = await svc.findOrFail(id, tenantId)
  if (atual.status === 'pago' && status !== 'pago') {
    throw errors.forbidden('Somente o administrador altera o status de fatura já paga.')
  }
}

function tid(req: { auth?: { tenantId: number | null } }): number {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return req.auth.tenantId
}

export const list: RequestHandler = async (req, res, next) => {
  try {
    const params = listSchema.parse(req.query)
    const r = await svc.list({ tenantId: tid(req), ...params })
    paginated(res, r.items as unknown[], r.total, params.page, params.per_page, { counts: r.counts })
  } catch (e) { next(e) }
}
export const show: RequestHandler = async (req, res, next) => {
  try { success(res, await svc.show(Number(req.params.id), tid(req))) } catch (e) { next(e) }
}
/**
 * O CLIENTE DA FATURA TEM DE SER DESTA EMPRESA.
 *
 * A chave estrangeira `fk_invoices_client_id` garante que o cliente EXISTE, e
 * nao que ele e seu — o `CLAUDE.md` da v6.8.15 ja avisava disso ao criar as 14
 * FKs. Em 10/09/2026 a Frota Segura emitiu uma fatura para o cliente 1, da
 * empresa 62, digitando o id a mao; a listagem, que resolve o nome por
 * `LEFT JOIN clients`, passou a mostrar o nome do cliente alheio na tela.
 *
 * Vale para o POST e para o PUT: quem so protege a criacao deixa a edicao
 * repontar a fatura para fora depois.
 */
export const create: RequestHandler = async (req, res, next) => {
  try {
    const input = createSchema.parse(req.body)
    const tenantId = tid(req)
    await exigirClienteDoTenant(input.client_id, tenantId)
    success(res, await svc.create(input as Record<string, unknown>, tenantId), 'Fatura criada com sucesso.', 201)
  } catch (e) { next(e) }
}
export const update: RequestHandler = async (req, res, next) => {
  try {
    const input = updateSchema.parse(req.body ?? {})
    const tenantId = tid(req)
    await exigirClienteDoTenant(input.client_id, tenantId)
    await recusarBaixaForaDoAdmin(req, Number(req.params.id), tenantId, input.status)
    success(res, await svc.update(Number(req.params.id), tenantId, input as Record<string, unknown>), 'Fatura atualizada com sucesso.')
  } catch (e) { next(e) }
}
export const markAsPaid: RequestHandler = async (req, res, next) => {
  try { success(res, await svc.markAsPaid(Number(req.params.id), tid(req)), 'Fatura marcada como paga.') } catch (e) { next(e) }
}
export const destroy: RequestHandler = async (req, res, next) => {
  try { await svc.softDelete(Number(req.params.id), tid(req)); success(res, null, 'Fatura cancelada.') } catch (e) { next(e) }
}
export const calculate: RequestHandler = async (req, res, next) => {
  try { success(res, await svc.calculate(Number(req.params.id), tid(req))) } catch (e) { next(e) }
}
export const overdue: RequestHandler = async (req, res, next) => {
  try { success(res, await svc.overdue(tid(req))) } catch (e) { next(e) }
}
