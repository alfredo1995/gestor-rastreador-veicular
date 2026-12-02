/**
 * Indicadores — quem traz cliente para a empresa sem ser cliente dela.
 *
 * Ate 26/09/2026 indicador so existia como CLIENTE (`referrals`, tela de
 * Indicacoes): o mecanico, o despachante e o corretor que mais trazem placa
 * nao tinham onde ser cadastrados. Este e o cadastro deles, em Equipe, no
 * mesmo formato de Instaladores e Vendedores.
 *
 * `admin` e `supervisor` cadastram, como em Instaladores; `financeiro` tambem,
 * porque e ele quem paga a recompensa e precisa da chave PIX certa.
 */

import { Router, type RequestHandler } from 'express'
import { z } from 'zod'
import type { Prisma } from '@prisma/client'
import { prisma } from '../../config/database.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'
import { paginationSchema } from '../../utils/pagination.js'
import { success, paginated, errors } from '../../core/response.js'
import { statusCounts } from '../../core/status-counts.js'
import { contem } from '../../core/busca.js'

export const indicadoresRouter = Router()
indicadoresRouter.use('/indicadores', requireAuth, requireTenant, requireProfile('admin', 'supervisor', 'financeiro'))

const listSchema = paginationSchema.extend({
  search: z.string().optional(),
  status: z.string().optional(),
})

const vazioViraNulo = (s: z.ZodTypeAny) => z.preprocess((v) => (v === '' ? null : v), s)

const createSchema = z.object({
  nome: z.string().trim().min(1).max(255),
  cpf_cnpj: vazioViraNulo(z.string().max(20).nullable()).optional(),
  telefone: vazioViraNulo(z.string().max(20).nullable()).optional(),
  email: vazioViraNulo(z.string().email().max(255).nullable()).optional(),
  cidade: vazioViraNulo(z.string().max(100).nullable()).optional(),
  chave_pix: vazioViraNulo(z.string().max(120).nullable()).optional(),
  recompensa_padrao: vazioViraNulo(z.coerce.number().nonnegative().nullable()).optional(),
  observacao: vazioViraNulo(z.string().max(5000).nullable()).optional(),
})
// `.strip()` (o padrao do zod) descarta `id`, `tenant_id` e datas que a tela
// devolve ao editar: a CrudPage reenvia o item inteiro.
const updateSchema = createSchema.partial().extend({ status: z.enum(['ativo', 'inativo']).optional() })

function tid(req: { auth?: { tenantId: number | null } }): number {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return req.auth.tenantId
}

async function doTenant(id: number, tenantId: number) {
  const i = await prisma.indicadores.findFirst({ where: { id: BigInt(id), tenant_id: BigInt(tenantId) } })
  if (!i) throw errors.notFound('Indicador não encontrado.')
  return i
}

const listar: RequestHandler = async (req, res, next) => {
  try {
    const p = listSchema.parse(req.query)
    const tenantId = tid(req)
    const where: Prisma.indicadoresWhereInput = { tenant_id: BigInt(tenantId) }
    if (p.search) {
      where.OR = [
        { nome: contem(p.search) },
        { telefone: contem(p.search) },
        { cidade: contem(p.search) },
        { cpf_cnpj: contem(p.search) },
      ]
    }
    if (p.status) where.status = p.status
    const [total, items, counts] = await Promise.all([
      prisma.indicadores.count({ where }),
      prisma.indicadores.findMany({
        where, orderBy: { nome: 'asc' },
        skip: (p.page - 1) * p.per_page, take: p.per_page,
      }),
      statusCounts(prisma, 'indicadores', tenantId, ['ativo', 'inativo']),
    ])
    paginated(res, items, total, p.page, p.per_page, { counts })
  } catch (e) { next(e) }
}

indicadoresRouter.get('/indicadores', listar)

indicadoresRouter.get('/indicadores/:id', async (req, res, next) => {
  try { success(res, await doTenant(Number(req.params.id), tid(req))) } catch (e) { next(e) }
})

indicadoresRouter.post('/indicadores', async (req, res, next) => {
  try {
    const input = createSchema.parse(req.body ?? {})
    const agora = new Date()
    const criado = await prisma.indicadores.create({
      data: { ...input, nome: input.nome, tenant_id: BigInt(tid(req)), status: 'ativo', created_at: agora, updated_at: agora } as Prisma.indicadoresUncheckedCreateInput,
    })
    success(res, criado, 'Indicador cadastrado.', 201)
  } catch (e) { next(e) }
})

indicadoresRouter.put('/indicadores/:id', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const atual = await doTenant(Number(req.params.id), tenantId)
    const input = updateSchema.parse(req.body ?? {})
    const salvo = await prisma.indicadores.update({
      where: { id: atual.id },
      data: { ...input, updated_at: new Date() } as Prisma.indicadoresUncheckedUpdateInput,
    })
    success(res, salvo, 'Indicador atualizado.')
  } catch (e) { next(e) }
})

// Desativa, nao apaga: quem ja indicou continua tendo historico a pagar.
indicadoresRouter.delete('/indicadores/:id', async (req, res, next) => {
  try {
    const atual = await doTenant(Number(req.params.id), tid(req))
    await prisma.indicadores.update({ where: { id: atual.id }, data: { status: 'inativo', updated_at: new Date() } })
    success(res, null, 'Indicador desativado.')
  } catch (e) { next(e) }
})
