import type { RequestHandler } from 'express'
import { z } from 'zod'
import * as svc from './devices.service.js'
import { paginationSchema } from '../../utils/pagination.js'
import { success, paginated, errors } from '../../core/response.js'
import { chipDoRastreadorSchema, temChip } from '../chips/chip-do-rastreador.js'

// `fabricante` e `modelo` chegam como CHAVE DE GRUPO (ver devices.service),
// nao como o texto que aparece na tela: e a chave que junta TRACKMAX e
// TRACK MAX no mesmo filtro.
const filtrosSchema = z.object({
  search: z.string().optional(),
  status: z.string().optional(),
  fabricante: z.string().optional(),
  modelo: z.string().optional(),
  // Sem esta linha o parametro seria descartado pelo `parse` em silencio: a
  // tela mandaria `?tecnologia=4G`, a lista viria inteira, e nada acusaria.
  tecnologia: z.string().optional(),
})

const listSchema = paginationSchema.merge(filtrosSchema)

const createSchema = z.object({
  imei: z.string().min(1).max(20),
  identificador: z.string().max(50).optional().nullable(),
  device_model_id: z.coerce.number().int().positive().optional().nullable(),
  modelo: z.string().max(50).optional().nullable(),
  fabricante: z.string().max(50).optional().nullable(),
  tecnologia: z.string().max(50).optional().nullable(),
  comodato: z.union([z.boolean(), z.string(), z.number()]).optional().nullable(),
  fornecedor: z.string().max(100).optional().nullable(),
  data_compra: z.string().optional().nullable(),
  valor: z.coerce.number().nonnegative().optional().nullable(),
  contingencia: z.string().max(100).optional().nullable(),
  lote: z.string().max(50).optional().nullable(),
  observacoes: z.string().optional().nullable(),
})

/**
 * O corpo de `POST /devices`: o aparelho MAIS o chip que veio nele.
 *
 * `chip` fica FORA de `createSchema` porque `updateSchema` e
 * `createSchema.partial()`: herdado, o PUT aceitaria `chip` e o descartaria em
 * silencio — a tela diria "salvo" e nenhum chip nasceria. Acrescentar chip a
 * um aparelho que ja existe e o botao "vincular" da tela de Chips, que trata
 * tambem o caso de o chip ja estar noutro rastreador.
 */
const cadastroSchema = createSchema.extend({
  chip: chipDoRastreadorSchema.optional().nullable(),
})

const updateSchema = createSchema.partial().extend({
  status: z.string().optional(),
})

// `assignSchema` e `assign` sairam com a rota `POST /devices/:id/assign`
// (25/08/2026). A montagem vive em `POST /vehicle-assembly`, que e o que a
// tela Montar Veiculo usa. Deixar o controlador orfao aqui seria trocar uma
// rota morta por uma funcao morta.

function tid(req: { auth?: { tenantId: number | null } }): number {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return req.auth.tenantId
}

export const list: RequestHandler = async (req, res, next) => {
  try {
    const params = listSchema.parse(req.query)
    const r = await svc.list({ tenantId: tid(req), ...params })
    paginated(res, r.items, r.total, params.page, params.per_page, { counts: r.counts })
  } catch (err) { next(err) }
}

/**
 * Opcoes dos seletores de fabricante e modelo, com a contagem de cada uma
 * dentro do recorte atual. Separado da listagem porque a tela so precisa
 * refaze-lo quando um filtro muda, nao a cada troca de pagina.
 */
export const facets: RequestHandler = async (req, res, next) => {
  try {
    const params = filtrosSchema.parse(req.query)
    const data = await svc.facets({ tenantId: tid(req), ...params })
    success(res, data)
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
    const input = cadastroSchema.parse(req.body)
    const d = await svc.create(input as Record<string, unknown>, tid(req))
    // A mensagem DIZ que o chip entrou junto. Sem isso, quem preencheu o ICCID
    // no mesmo formulario teria de abrir a tela de Chips para saber se deu
    // certo — e um chip que nao nasceu so aparece no dia da instalacao.
    const iccid = temChip(input.chip) ? input.chip?.iccid : ''
    success(
      res, d,
      iccid
        ? `Rastreador criado com sucesso. Chip ${iccid} cadastrado e vinculado a ele.`
        : 'Dispositivo criado com sucesso.',
      201
    )
  } catch (err) { next(err) }
}

export const update: RequestHandler = async (req, res, next) => {
  try {
    const input = updateSchema.parse(req.body ?? {})
    const d = await svc.update(Number(req.params.id), tid(req), input as Record<string, unknown>)
    success(res, d, 'Dispositivo atualizado com sucesso.')
  } catch (err) { next(err) }
}

export const destroy: RequestHandler = async (req, res, next) => {
  try {
    await svc.softDelete(Number(req.params.id), tid(req))
    success(res, null, 'Dispositivo cancelado com sucesso.')
  } catch (err) { next(err) }
}

