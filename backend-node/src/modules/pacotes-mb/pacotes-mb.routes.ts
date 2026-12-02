import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../../config/database.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'
import { success, errors } from '../../core/response.js'
import { statusCounts } from '../../core/status-counts.js'
import { exigirOperadoraDoTenant } from '../../core/vinculos.js'

export const pacotesMbRouter = Router()
pacotesMbRouter.use('/pacotes-mb', requireAuth, requireTenant, requireProfile('admin', 'supervisor'))

const createSchema = z.object({
  nome: z.string().min(1).max(100),
  operadora_id: z.coerce.number().int().positive().optional().nullable(),
  franquia_mb: z.coerce.number().int().nonnegative().optional().nullable(),
  valor: z.coerce.number().nonnegative().optional().nullable(),
  periodicidade: z.string().max(20).optional().nullable(),
  observacao: z.string().optional().nullable(),
  status: z.string().optional().nullable(),
})
const updateSchema = createSchema.partial()

function tid(req: { auth?: { tenantId: number | null } }): number {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return req.auth.tenantId
}

pacotesMbRouter.get('/pacotes-mb', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const [items, counts] = await Promise.all([
      prisma.$queryRaw`
        SELECT p.*, o.nome AS operadora_nome
        FROM pacotes_mb p
        LEFT JOIN operadoras o ON o.id = p.operadora_id AND o.tenant_id = p.tenant_id
        WHERE p.tenant_id = ${BigInt(tenantId)}
        ORDER BY p.nome ASC
      `,
      statusCounts(prisma, 'pacotes_mb', tenantId, ['ativo', 'inativo']),
    ])
    res.json({ success: true, data: items, meta: { counts } })
  } catch (e) { next(e) }
})

pacotesMbRouter.post('/pacotes-mb', async (req, res, next) => {
  try {
    const input = createSchema.parse(req.body)
    // `operadora_id` vem do corpo; sem conferir, a listagem devolvia o nome
    // da operadora de outra empresa pelo JOIN.
    await exigirOperadoraDoTenant(input.operadora_id, tid(req))
    const item = await prisma.pacotes_mb.create({
      data: {
        tenant_id: BigInt(tid(req)),
        nome: input.nome,
        operadora_id: input.operadora_id ? BigInt(input.operadora_id) : null,
        franquia_mb: input.franquia_mb ?? null,
        valor: input.valor ?? null,
        periodicidade: input.periodicidade ?? 'mensal',
        observacao: input.observacao ?? null,
        status: input.status ?? 'ativo',
        created_at: new Date(),
      },
    })
    success(res, item, 'Pacote cadastrado.', 201)
  } catch (e) { next(e) }
})

pacotesMbRouter.get('/pacotes-mb/:id', async (req, res, next) => {
  try {
    const item = await prisma.pacotes_mb.findFirst({
      where: { id: BigInt(Number(req.params.id)), tenant_id: BigInt(tid(req)) },
    })
    if (!item) throw errors.notFound('Pacote não encontrado.')
    success(res, item)
  } catch (e) { next(e) }
})

pacotesMbRouter.put('/pacotes-mb/:id', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const id = BigInt(Number(req.params.id))
    const exists = await prisma.pacotes_mb.findFirst({ where: { id, tenant_id: BigInt(tenantId) }, select: { id: true } })
    if (!exists) throw errors.notFound('Pacote não encontrado.')

    const input = updateSchema.parse(req.body ?? {})
    const data: Record<string, unknown> = { updated_at: new Date() }
    for (const f of ['nome', 'franquia_mb', 'valor', 'periodicidade', 'observacao', 'status'] as const) {
      if (f in input) data[f] = input[f]
    }
    if ('operadora_id' in input) {
      await exigirOperadoraDoTenant(input.operadora_id, tid(req))
      data.operadora_id = input.operadora_id ? BigInt(input.operadora_id) : null
    }
    const item = await prisma.pacotes_mb.update({ where: { id }, data })
    success(res, item, 'Pacote atualizado.')
  } catch (e) { next(e) }
})

pacotesMbRouter.delete('/pacotes-mb/:id', async (req, res, next) => {
  try {
    const removidos = await prisma.pacotes_mb.deleteMany({
      where: { id: BigInt(Number(req.params.id)), tenant_id: BigInt(tid(req)) },
    })
    // 404 quando nada foi apagado: id inexistente OU de outra empresa, com a
    // mesma resposta. Antes devolvia 200 "removido" sem ter removido nada.
    if (removidos.count === 0) throw errors.notFound('Registro não encontrado.')
    success(res, null, 'Pacote removido.')
  } catch (e) { next(e) }
})
