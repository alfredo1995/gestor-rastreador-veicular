import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../../config/database.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'
import { success, errors } from '../../core/response.js'
import { statusCounts } from '../../core/status-counts.js'
import { exigirOperadoraDoTenant } from '../../core/vinculos.js'

export const apnsRouter = Router()
apnsRouter.use('/apns', requireAuth, requireTenant, requireProfile('admin', 'supervisor'))

const createSchema = z.object({
  nome: z.string().min(1).max(100),
  apn: z.string().min(1).max(100),
  usuario: z.string().max(100).optional().nullable(),
  senha: z.string().max(100).optional().nullable(),
  operadora_id: z.coerce.number().int().positive().optional().nullable(),
  observacao: z.string().optional().nullable(),
  status: z.string().optional().nullable(),
})
const updateSchema = createSchema.partial()

function tid(req: { auth?: { tenantId: number | null } }): number {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return req.auth.tenantId
}

apnsRouter.get('/apns', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const [items, counts] = await Promise.all([
      prisma.$queryRaw`
        SELECT a.*, o.nome AS operadora_nome
        FROM apns a
        LEFT JOIN operadoras o ON o.id = a.operadora_id AND o.tenant_id = a.tenant_id
        WHERE a.tenant_id = ${BigInt(tenantId)}
        ORDER BY a.nome ASC
      `,
      statusCounts(prisma, 'apns', tenantId, ['ativo', 'inativo']),
    ])
    res.json({ success: true, data: items, meta: { counts } })
  } catch (e) { next(e) }
})

apnsRouter.post('/apns', async (req, res, next) => {
  try {
    const input = createSchema.parse(req.body)
    // `operadora_id` vem do corpo; sem conferir, a listagem devolvia o nome
    // da operadora de outra empresa pelo JOIN.
    await exigirOperadoraDoTenant(input.operadora_id, tid(req))
    const item = await prisma.apns.create({
      data: {
        tenant_id: BigInt(tid(req)),
        nome: input.nome,
        apn: input.apn,
        usuario: input.usuario ?? null,
        senha: input.senha ?? null,
        operadora_id: input.operadora_id ? BigInt(input.operadora_id) : null,
        observacao: input.observacao ?? null,
        status: input.status ?? 'ativo',
        created_at: new Date(),
      },
    })
    success(res, item, 'APN cadastrada.', 201)
  } catch (e) { next(e) }
})

apnsRouter.get('/apns/:id', async (req, res, next) => {
  try {
    const item = await prisma.apns.findFirst({
      where: { id: BigInt(Number(req.params.id)), tenant_id: BigInt(tid(req)) },
    })
    if (!item) throw errors.notFound('APN não encontrada.')
    success(res, item)
  } catch (e) { next(e) }
})

apnsRouter.put('/apns/:id', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const id = BigInt(Number(req.params.id))
    const exists = await prisma.apns.findFirst({ where: { id, tenant_id: BigInt(tenantId) }, select: { id: true } })
    if (!exists) throw errors.notFound('APN não encontrada.')

    const input = updateSchema.parse(req.body ?? {})
    const data: Record<string, unknown> = { updated_at: new Date() }
    for (const f of ['nome', 'apn', 'usuario', 'senha', 'observacao', 'status'] as const) {
      if (f in input) data[f] = input[f]
    }
    if ('operadora_id' in input) {
      await exigirOperadoraDoTenant(input.operadora_id, tid(req))
      data.operadora_id = input.operadora_id ? BigInt(input.operadora_id) : null
    }
    const item = await prisma.apns.update({ where: { id }, data })
    success(res, item, 'APN atualizada.')
  } catch (e) { next(e) }
})

apnsRouter.delete('/apns/:id', async (req, res, next) => {
  try {
    const removidos = await prisma.apns.deleteMany({
      where: { id: BigInt(Number(req.params.id)), tenant_id: BigInt(tid(req)) },
    })
    // 404 quando nada foi apagado: id inexistente OU de outra empresa, com a
    // mesma resposta. Antes devolvia 200 "removido" sem ter removido nada.
    if (removidos.count === 0) throw errors.notFound('Registro não encontrado.')
    success(res, null, 'APN removida.')
  } catch (e) { next(e) }
})
