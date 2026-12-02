import type { RequestHandler } from 'express'
import { z } from 'zod'
import * as svc from './device-models.service.js'
import { success, errors } from '../../core/response.js'

const createSchema = z.object({
  nome: z.string().min(1).max(100),
  fabricante: z.string().max(100).optional().nullable(),
  modelo: z.string().max(100).optional().nullable(),
  tipo: z.string().max(50).optional().nullable(),
  protocolo: z.string().max(50).optional().nullable(),
  com_bateria: z.union([z.number(), z.string(), z.boolean()]).optional().nullable(),
  vida_util_anos: z.union([z.number(), z.string()]).optional().nullable(),
  alimentacao: z.string().max(100).optional().nullable(),
  caracteristicas: z.string().optional().nullable(),
  portas: z.string().max(50).optional().nullable(),
  observacao: z.string().optional().nullable(),
  status: z.string().optional().nullable(),
})
const updateSchema = createSchema.partial()

function tid(req: { auth?: { tenantId: number | null } }): number {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return req.auth.tenantId
}

// `fabricante` e `protocolo` chegam como CHAVE DE GRUPO (ver o service), nao
// como o texto que aparece na tela: e a chave que junta TELTONIKA e Teltonika
// no mesmo filtro.
const filtrosSchema = z.object({
  // Sem esta linha a busca da tela NAO FUNCIONA e nao da erro: o zod descarta
  // chave desconhecida em silencio, entao `?search=X` chegava e sumia aqui.
  search: z.string().optional(),
  tipo: z.string().optional(),
  status: z.string().optional(),
  tech: z.string().optional(),
  fabricante: z.string().optional(),
  protocolo: z.string().optional(),
})

export const list: RequestHandler = async (req, res, next) => {
  try {
    const filtros = filtrosSchema.parse(req.query)
    const r = await svc.list(tid(req), filtros)
    res.json({ success: true, data: r.items, meta: { counts: r.counts, typeCounts: r.typeCounts, techCounts: r.techCounts } })
  } catch (err) { next(err) }
}

/**
 * Opcoes dos seletores de fabricante, protocolo e tipo, com a contagem de cada
 * uma dentro do recorte atual. Separado da listagem porque a tela so precisa
 * refaze-lo quando um filtro muda.
 */
export const facets: RequestHandler = async (req, res, next) => {
  try {
    const filtros = filtrosSchema.parse(req.query)
    success(res, await svc.facets(tid(req), filtros))
  } catch (err) { next(err) }
}

/**
 * Traz para o cadastro os modelos que a plataforma conhece.
 *
 * A plataforma nao tem entidade "modelo": o catalogo e o conjunto distinto do
 * campo `hardware` dos dispositivos (docs/13, 4.1). Por isso a resposta diz
 * quantos dispositivos foram lidos e quantos nao tinham modelo preenchido la —
 * sem isso, "0 modelos novos" seria indistinguivel de "nao achei nada".
 */
export const sync: RequestHandler = async (req, res, next) => {
  try {
    const r = await svc.sincronizarDaPlataforma(tid(req))
    const resumo = r.criados || r.atualizados
      ? `${r.criados} modelo(s) cadastrado(s), ${r.atualizados} completado(s).`
      : `Nenhum modelo novo: os ${r.modelos_na_plataforma} da plataforma ja estao no cadastro.`
    success(res, r, resumo)
  } catch (err) { next(err) }
}

export const show: RequestHandler = async (req, res, next) => {
  try {
    const m = await svc.findOrFail(Number(req.params.id), tid(req))
    success(res, m)
  } catch (err) { next(err) }
}

export const create: RequestHandler = async (req, res, next) => {
  try {
    const input = createSchema.parse(req.body)
    const m = await svc.create(input, tid(req))
    success(res, m, 'Modelo cadastrado.', 201)
  } catch (err) { next(err) }
}

export const update: RequestHandler = async (req, res, next) => {
  try {
    const input = updateSchema.parse(req.body ?? {})
    const m = await svc.update(Number(req.params.id), input, tid(req))
    success(res, m, 'Modelo atualizado.')
  } catch (err) { next(err) }
}

export const destroy: RequestHandler = async (req, res, next) => {
  try {
    const r = await svc.remove(Number(req.params.id), tid(req), req.auth?.userId)
    // Duas frases porque sao duas coisas: modelo proprio sai do banco, modelo
    // do catalogo padrao sai so desta lista. Dizer "removido" nos dois casos
    // faria o usuario acreditar que apagou o catalogo de todo mundo.
    success(res, null, r.ocultado
      ? 'Modelo removido da sua lista. Ele faz parte do catálogo padrão, entao continua disponível para as outras empresas.'
      : 'Modelo removido.')
  } catch (err) { next(err) }
}
