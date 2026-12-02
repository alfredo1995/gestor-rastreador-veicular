import { Router } from 'express'
import { z } from 'zod'
import { Prisma } from '@prisma/client'
import { prisma, sql, empty } from '../../config/database.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'
import { paginationSchema } from '../../utils/pagination.js'
import { success, paginated, errors } from '../../core/response.js'
import { statusCounts } from '../../core/status-counts.js'
import { exigirClienteDoTenant, exigirUsuarioDoTenant } from '../../core/vinculos.js'
import { contem } from '../../core/busca.js'

export const supportTicketsRouter = Router()
supportTicketsRouter.use('/support-tickets', requireAuth, requireTenant, requireProfile('admin', 'suporte'))

const listSchema = paginationSchema.extend({
  search: z.string().optional(),
  status: z.string().optional(),
  prioridade: z.string().optional(),
})
// O seletor da tela manda '' quando volta para "vazio"; coerce faria disso 0 e
// a validacao recusaria o chamado inteiro. Vazio = sem escolha.
const responsavel = z.preprocess((v) => (v === '' ? null : v), z.coerce.number().int().positive().nullable()).optional()
const PRIORIDADE = z.enum(['baixa', 'media', 'alta', 'urgente'])
const createSchema = z.object({
  client_id: z.coerce.number().int().positive(),
  assunto: z.string().min(1).max(255),
  descricao: z.string().min(1),
  prioridade: PRIORIDADE.optional().nullable(),
  // O responsavel pelo chamado (26/09/2026). Vazio = quem abriu, como sempre
  // foi. Existe porque quem registra o chamado (a recepcao, o admin) quase
  // nunca e quem vai resolver.
  user_id: responsavel,
})
const updateSchema = z.object({
  assunto: z.string().min(1).max(255).optional(),
  prioridade: PRIORIDADE.optional(),
  status: z.string().optional(),
  user_id: responsavel,
})
const replySchema = z.object({
  mensagem: z.string().min(1),
  arquivo: z.string().max(255).optional().nullable(),
})

function tid(req: { auth?: { tenantId: number | null; userId: number } }): { tenantId: number; userId: number } {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return { tenantId: req.auth.tenantId, userId: req.auth.userId }
}

supportTicketsRouter.get('/support-tickets', async (req, res, next) => {
  try {
    const { tenantId } = tid(req)
    const params = listSchema.parse(req.query)
    const search = params.search ? `%${params.search}%` : null

    // UPPER dos dois lados: o PostgreSQL diferencia maiusculas no LIKE. Ver
    // core/busca.ts — esta listagem monta SQL na mao e nao passa pelo helper.
    const filterSearch = search
      ? sql`AND (UPPER(t.assunto) LIKE UPPER(${search}) OR UPPER(c.nome) LIKE UPPER(${search}))`
      : empty
    const filterStatus = params.status ? sql`AND t.status = ${params.status}` : empty
    const filterPrio = params.prioridade ? sql`AND t.prioridade = ${params.prioridade}` : empty

    const totalRows = await prisma.$queryRaw<Array<{ total: bigint }>>`
      SELECT COUNT(*) AS total
      FROM support_tickets t
      LEFT JOIN clients c ON c.id = t.client_id AND c.tenant_id = t.tenant_id
      WHERE t.tenant_id = ${BigInt(tenantId)} ${filterSearch} ${filterStatus} ${filterPrio}
    `
    const total = Number(totalRows[0]?.total ?? 0)

    const [items, counts] = await Promise.all([
      prisma.$queryRaw`
        SELECT t.*, c.nome AS client_nome, u.nome AS user_nome
        FROM support_tickets t
        LEFT JOIN clients c ON c.id = t.client_id AND c.tenant_id = t.tenant_id
        LEFT JOIN users u ON u.id = t.user_id AND u.tenant_id = t.tenant_id
        WHERE t.tenant_id = ${BigInt(tenantId)} ${filterSearch} ${filterStatus} ${filterPrio}
        ORDER BY t.created_at DESC
        LIMIT ${params.per_page} OFFSET ${(params.page - 1) * params.per_page}
      `,
      statusCounts(prisma, 'support_tickets', tenantId, ['aberto', 'em_andamento', 'aguardando', 'resolvido', 'fechado']),
    ])
    paginated(res, items as unknown[], total, params.page, params.per_page, { counts })
  } catch (e) { next(e) }
})

supportTicketsRouter.post('/support-tickets', async (req, res, next) => {
  try {
    const { tenantId, userId } = tid(req)
    const input = createSchema.parse(req.body)
    // `client_id` vem do corpo: sem conferir, o ticket apontava para cliente de
    // outra empresa e a listagem devolvia o nome dele pelo JOIN.
    await exigirClienteDoTenant(input.client_id, tenantId)
    await exigirUsuarioDoTenant(input.user_id, tenantId)
    const ticket = await prisma.support_tickets.create({
      data: {
        tenant_id: BigInt(tenantId),
        client_id: BigInt(input.client_id),
        user_id: BigInt(input.user_id ?? userId),
        assunto: input.assunto,
        descricao: input.descricao,
        prioridade: input.prioridade ?? 'media',
        status: 'aberto',
        created_at: new Date(),
        updated_at: new Date(),
      },
    })
    success(res, ticket, 'Ticket criado.', 201)
  } catch (e) { next(e) }
})

// ─── As listas do formulario (26/09/2026) ─────────────────────────────
// Declaradas ANTES de `/support-tickets/:id`, que as engoliria como id.
//
// O suporte abre chamado para CLIENTE e o atribui a um USUARIO, mas as duas
// listas completas sao de outros perfis: `/clients` nao aceita suporte, e
// `/users` e so do admin. O seletor de cliente vinha VAZIO para o suporte — o
// perfil que mais abre chamado nao conseguia abrir nenhum. Aqui sai so o que o
// seletor mostra: id, nome e documento; id e nome.

/** Clientes para o seletor, com busca e paginacao no formato de `/clients`. */
supportTicketsRouter.get('/support-tickets/opcoes/clientes', async (req, res, next) => {
  try {
    const { tenantId } = tid(req)
    const p = paginationSchema.extend({ search: z.string().optional() }).parse(req.query)
    const where: Prisma.clientsWhereInput = { tenant_id: BigInt(tenantId), status: { not: 'excluido' } }
    if (p.search) where.OR = [{ nome: contem(p.search) }, { cpf_cnpj: contem(p.search) }]
    const [total, items] = await Promise.all([
      prisma.clients.count({ where }),
      prisma.clients.findMany({
        where, select: { id: true, nome: true, cpf_cnpj: true }, orderBy: { nome: 'asc' },
        skip: (p.page - 1) * p.per_page, take: p.per_page,
      }),
    ])
    paginated(res, items, total, p.page, p.per_page)
  } catch (e) { next(e) }
})

/** Usuarios ativos da empresa que podem ser responsaveis pelo chamado. */
supportTicketsRouter.get('/support-tickets/opcoes/responsaveis', async (req, res, next) => {
  try {
    const { tenantId } = tid(req)
    const itens = await prisma.users.findMany({
      where: { tenant_id: BigInt(tenantId), status: 'ativo' },
      select: { id: true, nome: true, perfil: true },
      orderBy: { nome: 'asc' },
      take: 500,
    })
    success(res, itens)
  } catch (e) { next(e) }
})

supportTicketsRouter.get('/support-tickets/:id', async (req, res, next) => {
  try {
    const { tenantId } = tid(req)
    const id = BigInt(Number(req.params.id))
    const ticket = await prisma.support_tickets.findFirst({
      where: { id, tenant_id: BigInt(tenantId) },
    })
    if (!ticket) throw errors.notFound('Ticket não encontrado.')

    let client = null
    if (ticket.client_id) {
      client = await prisma.clients.findFirst({
        where: { id: ticket.client_id, tenant_id: BigInt(tenantId) },
        select: { id: true, nome: true, telefone: true, email: true },
      })
    }
    // `user_perfil` vai junto para a conversa mostrar QUEM respondeu — tecnico,
    // suporte, admin — e nao so o nome: e o que responde "a tratativa ja foi
    // dada?" sem abrir o cadastro de ninguem (tela V, 26/09/2026).
    const messages = await prisma.$queryRaw`
      SELECT sm.*, u.nome AS user_nome, u.perfil AS user_perfil
      FROM support_messages sm
      LEFT JOIN users u ON u.id = sm.user_id AND u.tenant_id = sm.tenant_id
      WHERE sm.ticket_id = ${id} AND sm.tenant_id = ${BigInt(tenantId)}
      ORDER BY sm.created_at ASC
    `
    const responsavel = ticket.user_id
      ? await prisma.users.findFirst({ where: { id: ticket.user_id, tenant_id: BigInt(tenantId) }, select: { nome: true, perfil: true } })
      : null
    success(res, { ...ticket, client, responsavel, messages })
  } catch (e) { next(e) }
})

supportTicketsRouter.put('/support-tickets/:id', async (req, res, next) => {
  try {
    const { tenantId } = tid(req)
    const id = BigInt(Number(req.params.id))
    const exists = await prisma.support_tickets.findFirst({ where: { id, tenant_id: BigInt(tenantId) }, select: { id: true } })
    if (!exists) throw errors.notFound('Ticket não encontrado.')

    const input = updateSchema.parse(req.body ?? {})
    const data: Prisma.support_ticketsUncheckedUpdateInput = { updated_at: new Date() }
    if (input.assunto !== undefined) data.assunto = input.assunto
    if (input.prioridade !== undefined) data.prioridade = input.prioridade
    if (input.status !== undefined) data.status = input.status
    // O responsavel vem do corpo e a listagem resolve o nome dele por JOIN:
    // sem conferir a empresa, gravar o id de um usuario alheio virava oraculo
    // de nome (revisao multi-tenant de 16/09/2026).
    await exigirUsuarioDoTenant(input.user_id, tenantId)
    if (input.user_id !== undefined) data.user_id = input.user_id ? BigInt(input.user_id) : null

    const ticket = await prisma.support_tickets.update({ where: { id }, data })
    success(res, ticket, 'Ticket atualizado.')
  } catch (e) { next(e) }
})

supportTicketsRouter.post('/support-tickets/:id/reply', async (req, res, next) => {
  try {
    const { tenantId, userId } = tid(req)
    const id = BigInt(Number(req.params.id))
    const exists = await prisma.support_tickets.findFirst({ where: { id, tenant_id: BigInt(tenantId) }, select: { id: true, status: true } })
    if (!exists) throw errors.notFound('Ticket não encontrado.')

    const input = replySchema.parse(req.body)
    const msg = await prisma.support_messages.create({
      data: {
        tenant_id: BigInt(tenantId),
        ticket_id: id,
        user_id: BigInt(userId),
        mensagem: input.mensagem,
        arquivo: input.arquivo ?? null,
        created_at: new Date(),
      },
    })
    if (exists.status === 'aberto') {
      await prisma.support_tickets.update({
        where: { id },
        data: { status: 'em_andamento', updated_at: new Date() },
      })
    }
    success(res, msg, 'Resposta enviada.', 201)
  } catch (e) { next(e) }
})

supportTicketsRouter.post('/support-tickets/:id/close', async (req, res, next) => {
  try {
    const { tenantId } = tid(req)
    const id = BigInt(Number(req.params.id))
    const exists = await prisma.support_tickets.findFirst({ where: { id, tenant_id: BigInt(tenantId) }, select: { id: true } })
    if (!exists) throw errors.notFound('Ticket não encontrado.')
    const ticket = await prisma.support_tickets.update({
      where: { id }, data: { status: 'fechado', updated_at: new Date() },
    })
    success(res, ticket, 'Ticket fechado.')
  } catch (e) { next(e) }
})

supportTicketsRouter.delete('/support-tickets/:id', async (req, res, next) => {
  try {
    const { tenantId } = tid(req)
    const id = BigInt(Number(req.params.id))
    const exists = await prisma.support_tickets.findFirst({ where: { id, tenant_id: BigInt(tenantId) }, select: { id: true } })
    if (!exists) throw errors.notFound('Ticket não encontrado.')
    await prisma.support_tickets.update({
      where: { id }, data: { status: 'fechado', updated_at: new Date() },
    })
    success(res, null, 'Ticket fechado.')
  } catch (e) { next(e) }
})
