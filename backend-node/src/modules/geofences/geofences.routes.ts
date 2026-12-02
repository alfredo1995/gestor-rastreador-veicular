import { Router } from 'express'
import { z } from 'zod'
import { Prisma } from '@prisma/client'
import { prisma } from '../../config/database.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'
import { paginationSchema } from '../../utils/pagination.js'
import { success, paginated, errors } from '../../core/response.js'
import { contem } from '../../core/busca.js'
import { vinculosDaPlataforma, contarNaPlataforma } from './geofences.espelho.js'

export const geofencesRouter = Router()
geofencesRouter.use('/geofences', requireAuth, requireTenant, requireProfile('admin', 'supervisor'))

function tid(req: { auth?: { tenantId: number | null } }): number {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return req.auth.tenantId
}

function maybeParseCoords(raw: string | null): unknown {
  if (!raw) return null
  try { return JSON.parse(raw) } catch { return raw }
}

const listSchema = paginationSchema.extend({ search: z.string().optional() })

const createSchema = z.object({
  nome: z.string().min(1).max(255),
  tipo: z.string().min(1),
  coordenadas: z.union([z.string(), z.array(z.unknown()), z.record(z.unknown())]),
  raio: z.coerce.number().int().nonnegative().optional().nullable(),
  cor: z.string().max(7).optional().nullable(),
  alerta_entrada: z.union([z.boolean(), z.coerce.number()]).optional().nullable(),
  alerta_saida: z.union([z.boolean(), z.coerce.number()]).optional().nullable(),
  velocidade_max: z.coerce.number().int().nonnegative().optional().nullable(),
})
const updateSchema = createSchema.partial().extend({ status: z.string().optional() })

const vehiclesSchema = z.object({
  vehicle_ids: z.array(z.coerce.number().int().positive()).min(1),
})

geofencesRouter.get('/geofences', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const params = listSchema.parse(req.query)
    const where: Prisma.geofencesWhereInput = { tenant_id: BigInt(tenantId) }
    if (params.search) where.nome = contem(params.search)

    const [total, items] = await prisma.$transaction([
      prisma.geofences.count({ where }),
      prisma.geofences.findMany({
        where, orderBy: { nome: 'asc' },
        skip: (params.page - 1) * params.per_page, take: params.per_page,
      }),
    ])

    // O numero que a PLATAFORMA tem, ao lado do que o RASTOR registrou.
    // Sozinho, "0 veiculos vinculados" se le como cerca que nao vigia
    // ninguem — e nao e isso: quem dispara o alerta e a plataforma, com os
    // vinculos dela. Ver `geofences.espelho.ts`.
    const espelho = await vinculosDaPlataforma(tenantId)
    const comEspelho = items.map((g) => ({
      ...g,
      vinculos_na_plataforma: contarNaPlataforma(espelho, g.id_externo),
    }))

    paginated(res, comEspelho, total, params.page, params.per_page)
  } catch (e) { next(e) }
})

geofencesRouter.post('/geofences', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const input = createSchema.parse(req.body)
    const coordsString = typeof input.coordenadas === 'string' ? input.coordenadas : JSON.stringify(input.coordenadas)

    const created = await prisma.geofences.create({
      data: {
        tenant_id: BigInt(tenantId),
        nome: input.nome,
        tipo: input.tipo,
        coordenadas: coordsString,
        raio: input.raio ?? null,
        cor: input.cor ?? '#FF0000',
        alerta_entrada: input.alerta_entrada == null ? 1 : input.alerta_entrada ? 1 : 0,
        alerta_saida: input.alerta_saida == null ? 1 : input.alerta_saida ? 1 : 0,
        velocidade_max: input.velocidade_max ?? null,
        status: 'ativo',
        created_at: new Date(),
        updated_at: new Date(),
      },
    })
    success(res, created, 'Cerca virtual criada.', 201)
  } catch (e) { next(e) }
})

geofencesRouter.get('/geofences/:id', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const id = Number(req.params.id)
    const geo = await prisma.geofences.findFirst({
      where: { id: BigInt(id), tenant_id: BigInt(tenantId) },
    })
    if (!geo) throw errors.notFound('Cerca virtual não encontrada.')

    const vehicles = await prisma.$queryRaw`
      SELECT gv.vehicle_id, v.placa, v.modelo, c.nome AS client_nome
      FROM geofence_vehicles gv
      -- geofence_vehicles nao tem tenant_id: a empresa vem da cerca, ja
      -- conferida acima.
      LEFT JOIN vehicles v ON v.id = gv.vehicle_id AND v.tenant_id = ${BigInt(tenantId)}
      LEFT JOIN clients c ON c.id = v.client_id AND c.tenant_id = v.tenant_id
      WHERE gv.geofence_id = ${BigInt(id)}
    `

    // `vehicles` e o que o RASTOR registrou; `plataforma` e o que a origem
    // informa. Os dois lado a lado de proposito: sao respostas de DONOS
    // diferentes, e mistura-los faria parecer que o RASTOR sabe algo que ele
    // so espelhou.
    const espelho = await vinculosDaPlataforma(tenantId)
    const plataforma = geo.id_externo == null
      ? []
      : espelho.get(String(geo.id_externo)) ?? []

    success(res, {
      ...geo,
      coordenadas: maybeParseCoords(geo.coordenadas),
      vehicles,
      plataforma,
    })
  } catch (e) { next(e) }
})

geofencesRouter.put('/geofences/:id', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const id = Number(req.params.id)
    const exists = await prisma.geofences.findFirst({
      where: { id: BigInt(id), tenant_id: BigInt(tenantId) }, select: { id: true },
    })
    if (!exists) throw errors.notFound('Cerca virtual não encontrada.')

    const input = updateSchema.parse(req.body ?? {})
    const data: Prisma.geofencesUncheckedUpdateInput = { updated_at: new Date() }
    if (input.nome !== undefined) data.nome = input.nome
    if (input.tipo !== undefined) data.tipo = input.tipo
    if (input.coordenadas !== undefined) {
      data.coordenadas = typeof input.coordenadas === 'string' ? input.coordenadas : JSON.stringify(input.coordenadas)
    }
    if (input.raio !== undefined) data.raio = input.raio
    if (input.cor !== undefined) data.cor = input.cor ?? '#FF0000'
    if (input.alerta_entrada !== undefined) data.alerta_entrada = input.alerta_entrada ? 1 : 0
    if (input.alerta_saida !== undefined) data.alerta_saida = input.alerta_saida ? 1 : 0
    if (input.velocidade_max !== undefined) data.velocidade_max = input.velocidade_max
    if (input.status !== undefined) data.status = input.status

    const updated = await prisma.geofences.update({ where: { id: BigInt(id) }, data })
    success(res, updated, 'Cerca virtual atualizada.')
  } catch (e) { next(e) }
})

geofencesRouter.delete('/geofences/:id', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const id = Number(req.params.id)
    const exists = await prisma.geofences.findFirst({
      where: { id: BigInt(id), tenant_id: BigInt(tenantId) }, select: { id: true },
    })
    if (!exists) throw errors.notFound('Cerca virtual não encontrada.')

    await prisma.$transaction([
      prisma.geofence_vehicles.deleteMany({ where: { geofence_id: BigInt(id) } }),
      prisma.geofences.delete({ where: { id: BigInt(id) } }),
    ])
    success(res, null, 'Cerca virtual removida.')
  } catch (e) { next(e) }
})

geofencesRouter.post('/geofences/:id/vehicles', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const id = Number(req.params.id)
    const exists = await prisma.geofences.findFirst({
      where: { id: BigInt(id), tenant_id: BigInt(tenantId) }, select: { id: true },
    })
    if (!exists) throw errors.notFound('Cerca virtual não encontrada.')

    const input = vehiclesSchema.parse(req.body ?? {})

    let added = 0
    for (const vid of input.vehicle_ids) {
      const v = await prisma.vehicles.findFirst({
        where: { id: BigInt(vid), tenant_id: BigInt(tenantId) }, select: { id: true },
      })
      if (!v) continue
      try {
        await prisma.geofence_vehicles.create({
          data: { geofence_id: BigInt(id), vehicle_id: BigInt(vid), created_at: new Date() },
        })
        added++
      } catch {
        // duplicata (unique constraint) -> pula
      }
    }
    success(res, { added }, `${added} veículo(s) vinculado(s) a cerca.`)
  } catch (e) { next(e) }
})

geofencesRouter.delete('/geofences/:id/vehicles', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const id = Number(req.params.id)
    const exists = await prisma.geofences.findFirst({
      where: { id: BigInt(id), tenant_id: BigInt(tenantId) }, select: { id: true },
    })
    if (!exists) throw errors.notFound('Cerca virtual não encontrada.')

    const input = vehiclesSchema.parse(req.body ?? {})
    await prisma.geofence_vehicles.deleteMany({
      where: {
        geofence_id: BigInt(id),
        vehicle_id: { in: input.vehicle_ids.map((v) => BigInt(v)) },
      },
    })
    success(res, null, 'Veículo(s) desvinculado(s).')
  } catch (e) { next(e) }
})
