import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../../config/database.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'
import { success, errors } from '../../core/response.js'
import { simpleListWithCounts } from '../../core/status-counts.js'

export const fornecedoresRouter = Router()
fornecedoresRouter.use('/fornecedores', requireAuth, requireTenant, requireProfile('admin', 'supervisor'))

const createSchema = z.object({
  nome: z.string().min(1).max(100),
  cnpj: z.string().max(20).optional().nullable(),
  contato: z.string().max(100).optional().nullable(),
  telefone: z.string().max(20).optional().nullable(),
  email: z.string().max(255).optional().nullable(),
  site: z.string().max(255).optional().nullable(),
  observacao: z.string().optional().nullable(),
  status: z.string().optional().nullable(),
})
const updateSchema = createSchema.partial()

function tid(req: { auth?: { tenantId: number | null } }): number {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return req.auth.tenantId
}

fornecedoresRouter.get('/fornecedores', async (req, res, next) => {
  try {
    const r = await simpleListWithCounts(prisma, 'fornecedores', 'fornecedores', tid(req), ['ativo', 'inativo'], { orderBy: { nome: 'asc' } })
    res.json({ success: true, data: r.items, meta: { counts: r.counts } })
  } catch (e) { next(e) }
})

fornecedoresRouter.post('/fornecedores', async (req, res, next) => {
  try {
    const input = createSchema.parse(req.body)
    const item = await prisma.fornecedores.create({
      data: {
        tenant_id: BigInt(tid(req)),
        nome: input.nome,
        cnpj: input.cnpj ?? null,
        contato: input.contato ?? null,
        telefone: input.telefone ?? null,
        email: input.email ?? null,
        site: input.site ?? null,
        observacao: input.observacao ?? null,
        status: input.status ?? 'ativo',
        created_at: new Date(),
      },
    })
    success(res, item, 'Fornecedor cadastrado.', 201)
  } catch (e) { next(e) }
})

fornecedoresRouter.get('/fornecedores/:id', async (req, res, next) => {
  try {
    const item = await prisma.fornecedores.findFirst({
      where: { id: BigInt(Number(req.params.id)), tenant_id: BigInt(tid(req)) },
    })
    if (!item) throw errors.notFound('Fornecedor não encontrado.')
    success(res, item)
  } catch (e) { next(e) }
})

fornecedoresRouter.put('/fornecedores/:id', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const id = BigInt(Number(req.params.id))
    const exists = await prisma.fornecedores.findFirst({ where: { id, tenant_id: BigInt(tenantId) }, select: { id: true } })
    if (!exists) throw errors.notFound('Fornecedor não encontrado.')

    const input = updateSchema.parse(req.body ?? {})
    const data: Record<string, unknown> = { updated_at: new Date() }
    for (const f of ['nome', 'cnpj', 'contato', 'telefone', 'email', 'site', 'observacao', 'status'] as const) {
      if (f in input) data[f] = input[f]
    }
    const item = await prisma.fornecedores.update({ where: { id }, data })
    success(res, item, 'Fornecedor atualizado.')
  } catch (e) { next(e) }
})

fornecedoresRouter.delete('/fornecedores/:id', async (req, res, next) => {
  try {
    const removidos = await prisma.fornecedores.deleteMany({
      where: { id: BigInt(Number(req.params.id)), tenant_id: BigInt(tid(req)) },
    })
    // 404 quando nada foi apagado: id inexistente OU de outra empresa, com a
    // mesma resposta. Antes devolvia 200 "removido" sem ter removido nada.
    if (removidos.count === 0) throw errors.notFound('Registro não encontrado.')
    success(res, null, 'Fornecedor removido.')
  } catch (e) { next(e) }
})
