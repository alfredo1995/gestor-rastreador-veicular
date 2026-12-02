import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../../config/database.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'
import { success, errors } from '../../core/response.js'
import { simpleListWithCounts } from '../../core/status-counts.js'

export const tecnologiasRouter = Router()
tecnologiasRouter.use('/tecnologias', requireAuth, requireTenant, requireProfile('admin', 'supervisor'))

const createSchema = z.object({
  nome: z.string().min(1).max(100),
  descricao: z.string().optional().nullable(),
  status: z.string().optional().nullable(),
})
const updateSchema = createSchema.partial()

function tid(req: { auth?: { tenantId: number | null } }): number {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return req.auth.tenantId
}

tecnologiasRouter.get('/tecnologias', async (req, res, next) => {
  try {
    const r = await simpleListWithCounts(prisma, 'tecnologias', 'tecnologias', tid(req), ['ativo', 'inativo'], { orderBy: { nome: 'asc' } })
    res.json({ success: true, data: r.items, meta: { counts: r.counts } })
  } catch (e) { next(e) }
})

tecnologiasRouter.post('/tecnologias', async (req, res, next) => {
  try {
    const input = createSchema.parse(req.body)
    const item = await prisma.tecnologias.create({
      data: {
        tenant_id: BigInt(tid(req)),
        nome: input.nome,
        descricao: input.descricao ?? null,
        status: input.status ?? 'ativo',
        created_at: new Date(),
      },
    })
    success(res, item, 'Tecnologia cadastrada.', 201)
  } catch (e) { next(e) }
})

tecnologiasRouter.get('/tecnologias/:id', async (req, res, next) => {
  try {
    const item = await prisma.tecnologias.findFirst({
      where: { id: BigInt(Number(req.params.id)), tenant_id: BigInt(tid(req)) },
    })
    if (!item) throw errors.notFound('Tecnologia não encontrada.')
    success(res, item)
  } catch (e) { next(e) }
})

tecnologiasRouter.put('/tecnologias/:id', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const id = BigInt(Number(req.params.id))
    const exists = await prisma.tecnologias.findFirst({ where: { id, tenant_id: BigInt(tenantId) }, select: { id: true } })
    if (!exists) throw errors.notFound('Tecnologia não encontrada.')

    const input = updateSchema.parse(req.body ?? {})
    const data: Record<string, unknown> = { updated_at: new Date() }
    for (const f of ['nome', 'descricao', 'status'] as const) {
      if (f in input) data[f] = input[f]
    }
    const item = await prisma.tecnologias.update({ where: { id }, data })
    success(res, item, 'Tecnologia atualizada.')
  } catch (e) { next(e) }
})

tecnologiasRouter.delete('/tecnologias/:id', async (req, res, next) => {
  try {
    const removidos = await prisma.tecnologias.deleteMany({
      where: { id: BigInt(Number(req.params.id)), tenant_id: BigInt(tid(req)) },
    })
    // 404 quando nada foi apagado: id inexistente OU de outra empresa, com a
    // mesma resposta. Antes devolvia 200 "removido" sem ter removido nada.
    if (removidos.count === 0) throw errors.notFound('Registro não encontrado.')
    success(res, null, 'Tecnologia removida.')
  } catch (e) { next(e) }
})
