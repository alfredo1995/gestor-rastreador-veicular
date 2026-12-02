import type { RequestHandler } from 'express'
import { z } from 'zod'
import * as svc from './vehicles.service.js'
import { aplicarPlanoEmLote } from './plano-da-placa.js'
import { estadoDoVeiculo } from './estado-do-veiculo.js'
import { paginationSchema } from '../../utils/pagination.js'
import { success, paginated, errors } from '../../core/response.js'
import { exigirClienteDoTenant, exigirUsuarioDoTenant } from '../../core/vinculos.js'

const listSchema = paginationSchema.extend({
  search: z.string().optional(),
  status: z.string().optional(),
  client_id: z.coerce.number().int().positive().optional(),
})

const planoEmLoteSchema = z.object({
  plan_id: z.coerce.number().int().positive(),
  vehicle_ids: z.array(z.coerce.number().int().positive()).min(1),
  // Trocar o plano de quem JA tem so acontece com pedido explicito: em massa,
  // isso reprecifica cliente que ja esta sendo faturado.
  substituir: z.coerce.boolean().optional(),
})

const createSchema = z.object({
  client_id: z.coerce.number().int().positive().optional().nullable(),
  placa: z.string().min(1).max(10),
  marca: z.string().max(100).optional().nullable(),
  modelo: z.string().max(100).optional().nullable(),
  ano: z.string().optional().nullable(),
  ano_fabricacao: z.string().optional().nullable(),
  ano_modelo: z.string().optional().nullable(),
  cor: z.string().max(30).optional().nullable(),
  municipio: z.string().max(100).optional().nullable(),
  uf: z.string().max(2).optional().nullable(),
  chassi: z.string().max(50).optional().nullable(),
  renavam: z.string().max(20).optional().nullable(),
  tipo: z.string().max(50).optional().nullable(),
  tipo_veiculo: z.string().max(50).optional().nullable(),
  combustivel: z.string().max(50).optional().nullable(),
  /**
   * O plano da placa — etapa 1 do fluxo ("cliente e venda: escolha do plano").
   *
   * Nao e coluna de `vehicles`: vai para `plan_vehicle`, e e de la que sai o
   * preco da fatura. `null` significa "sem plano", e a AUSENCIA da chave
   * significa "esta edicao nao fala de plano" — ver `aplicarPlano`.
   */
  plan_id: z.coerce.number().int().positive().nullable().optional(),
  vendedor_id: z.coerce.number().int().positive().nullable().optional(),
})

const updateSchema = createSchema.partial().extend({
  status: z.enum(['ativo', 'inativo', 'suspenso', 'cancelado']).optional(),
})

const destroyQuerySchema = z.object({
  action: z.enum(['inativar', 'excluir', 'excluir_api']).default('inativar'),
})

function tid(req: { auth?: { tenantId: number | null } }): number {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return req.auth.tenantId
}

export const list: RequestHandler = async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const params = listSchema.parse(req.query)
    const r = await svc.list({ tenantId, ...params })
    paginated(res, r.items, r.total, params.page, params.per_page, { counts: r.counts })
  } catch (err) { next(err) }
}

export const show: RequestHandler = async (req, res, next) => {
  try {
    const data = await svc.show(Number(req.params.id), tid(req))
    success(res, data)
  } catch (err) { next(err) }
}

export const create: RequestHandler = async (req, res, next) => {
  try {
    const input = createSchema.parse(req.body)
    const tenantId = tid(req)
    // A FK garante que o cliente EXISTE, e nao que ele e desta empresa. Sem
    // isto, gravar `client_id` alheio faz a listagem — que resolve o nome por
    // JOIN — devolver o nome do cliente de outra empresa. Ver core/vinculos.ts.
    await exigirClienteDoTenant(input.client_id, tenantId)
    await exigirUsuarioDoTenant(input.vendedor_id, tenantId)
    const v = await svc.create(input as Record<string, unknown>, tenantId)
    success(res, v, 'Veículo criado com sucesso.', 201)
  } catch (err) { next(err) }
}

export const update: RequestHandler = async (req, res, next) => {
  try {
    const input = updateSchema.parse(req.body ?? {})
    const tenantId = tid(req)
    await exigirClienteDoTenant(input.client_id, tenantId)
    await exigirUsuarioDoTenant(input.vendedor_id, tenantId)
    const v = await svc.update(Number(req.params.id), tenantId, input as Record<string, unknown>)
    success(res, v, 'Veículo atualizado com sucesso.')
  } catch (err) { next(err) }
}

export const destroy: RequestHandler = async (req, res, next) => {
  try {
    const { action } = destroyQuerySchema.parse(req.query)
    // Excluir de vez (e da plataforma de rastreamento) nao tem volta: so admin.
    // O supervisor segue podendo inativar, que e o que a operacao pede.
    if (action !== 'inativar' && req.auth?.perfil !== 'admin') {
      throw errors.forbidden('Somente o administrador exclui veículo definitivamente.')
    }
    const msg = await svc.destroy(Number(req.params.id), tid(req), action)
    success(res, null, msg)
  } catch (err) { next(err) }
}

/**
 * Atribui um plano a varias placas de uma vez.
 *
 * A mensagem devolve o que ACONTECEU, e nao um "ok": quem manda 400 placas
 * precisa saber quantas ficaram de fora e por que — senao a operacao parece
 * completa e o buraco de receita continua, so que invisivel.
 */
export const planoEmLote: RequestHandler = async (req, res, next) => {
  try {
    const input = planoEmLoteSchema.parse(req.body ?? {})
    const r = await aplicarPlanoEmLote({
      tenantId: tid(req),
      planId: input.plan_id,
      vehicleIds: input.vehicle_ids,
      substituir: input.substituir ?? false,
    })

    const partes = [`${r.atribuidas} placa(s) passaram a ter plano`]
    if (r.substituidas) partes.push(`${r.substituidas} tiveram o plano trocado`)
    if (r.ja_tinham) partes.push(`${r.ja_tinham} ja tinham plano e nao foram alteradas`)
    if (r.sem_cliente) partes.push(`${r.sem_cliente} sem cliente vinculado ficaram de fora`)
    if (r.nao_encontradas) partes.push(`${r.nao_encontradas} nao foram encontradas`)

    success(res, r, `${partes.join('; ')}.`)
  } catch (err) { next(err) }
}

/**
 * O estado AO VIVO do veiculo na plataforma: onde esta, ignicao, os dois
 * bloqueios.
 *
 * GET, e nao POST como a conferencia da OS: aqui a leitura nao grava nada. A
 * da OS e POST porque carimba o resultado na ordem — a diferenca e essa, e nao
 * o custo da chamada.
 */
export const estado: RequestHandler = async (req, res, next) => {
  try {
    const r = await estadoDoVeiculo(Number(req.params.id), tid(req))
    success(res, r, r.mensagem)
  } catch (err) { next(err) }
}
