import { Prisma } from '@prisma/client'
import { prisma, sql, empty } from '../../config/database.js'
import { errors } from '../../core/response.js'
import { statusCounts } from '../../core/status-counts.js'
import { exigirUsuarioDoTenant } from '../../core/vinculos.js'
import { contem } from '../../core/busca.js'
import { temLogin, prepararLogin, gravarLogin } from '../users/login-do-cadastro.js'

const FILLABLE = ['nome', 'telefone', 'cidade', 'comissao', 'meta_mensal', 'user_id'] as const
const UPDATABLE = [...FILLABLE, 'status'] as const

function pick<K extends string>(input: Record<string, unknown>, fields: readonly K[]): Record<K, unknown> {
  const out = {} as Record<K, unknown>
  for (const f of fields) if (f in input) out[f] = input[f]
  return out
}

function monthRange(yyyymm?: string): { start: Date; end: Date } {
  const today = new Date()
  if (yyyymm) {
    const [y, m] = yyyymm.split('-').map(Number)
    if (y && m) {
      return {
        start: new Date(y, m - 1, 1, 0, 0, 0),
        end: new Date(y, m, 0, 23, 59, 59, 999),
      }
    }
  }
  return {
    start: new Date(today.getFullYear(), today.getMonth(), 1, 0, 0, 0),
    end: new Date(today.getFullYear(), today.getMonth() + 1, 0, 23, 59, 59, 999),
  }
}

export interface ListParams {
  tenantId: number
  page: number
  per_page: number
  search?: string
  status?: string
  /** Quando preenchido, so o cadastro vinculado a este usuario (perfil vendedor). */
  somenteDoUsuario?: number | null
}

export async function list(p: ListParams) {
  const where: Prisma.sellersWhereInput = { tenant_id: BigInt(p.tenantId) }
  if (p.somenteDoUsuario) where.user_id = BigInt(p.somenteDoUsuario)
  if (p.search) {
    where.OR = [{ nome: contem(p.search) }, { telefone: contem(p.search) }]
  }
  if (p.status) where.status = p.status

  const [total, items, counts] = await Promise.all([
    prisma.sellers.count({ where }),
    prisma.sellers.findMany({
      where, orderBy: { nome: 'asc' },
      skip: (p.page - 1) * p.per_page, take: p.per_page,
    }),
    statusCounts(prisma, 'sellers', p.tenantId, ['ativo', 'inativo']),
  ])
  return { items, total, counts }
}

export async function findOrFail(id: number, tenantId: number) {
  const s = await prisma.sellers.findFirst({ where: { id: BigInt(id), tenant_id: BigInt(tenantId) } })
  if (!s) throw errors.notFound('Vendedor não encontrado.')
  return s
}

/**
 * Vendedor so abre o proprio cadastro. Mesma resposta de id inexistente: quem
 * varre ids nao distingue "e de um colega" de "nao existe".
 */
export async function exigirProprioSeVendedor(id: number, tenantId: number, userId: number | null): Promise<void> {
  if (userId === null) return
  const s = await findOrFail(id, tenantId)
  if (s.user_id === null || s.user_id !== BigInt(userId)) throw errors.notFound('Vendedor não encontrado.')
}

export async function show(id: number, tenantId: number) {
  const seller = await findOrFail(id, tenantId)
  const { start, end } = monthRange()

  let user = null
  if (seller.user_id) {
    // findFirst com tenant, e nao findUnique: o vinculo pode ter sido gravado
    // antes da validacao existir, e a tela nao deve exibir usuario de outra
    // empresa por causa de dado antigo.
    user = await prisma.users.findFirst({
      where: { id: seller.user_id, tenant_id: BigInt(tenantId) },
      select: { id: true, nome: true, email: true },
    })
  }

  // Vendas do mes via clients.vendedor_id == seller.user_id
  const userIdRef = seller.user_id ?? BigInt(0)
  const [vendas_mes, vendasAgg] = await prisma.$transaction([
    prisma.clients.count({
      where: { tenant_id: BigInt(tenantId), vendedor_id: userIdRef, created_at: { gte: start, lte: end } },
    }),
    prisma.clients.aggregate({
      where: { tenant_id: BigInt(tenantId), vendedor_id: userIdRef, created_at: { gte: start, lte: end } },
      _sum: { valor_mensal: true },
    }),
  ])

  const valor_vendas_mes = Number(vendasAgg._sum.valor_mensal ?? 0)
  const comissao_percent = Number(seller.comissao)
  const meta_mensal = Number(seller.meta_mensal ?? 0)

  // Comissoes pendente vs pago
  const groupedComm = await prisma.seller_commissions.groupBy({
    by: ['status'],
    where: { tenant_id: BigInt(tenantId), seller_id: BigInt(id) },
    _sum: { valor: true },
    orderBy: { status: 'asc' },
  })
  const comissoes = { pendente: 0, pago: 0 } as Record<string, number>
  for (const g of groupedComm) {
    comissoes[g.status] = Math.round(Number(g._sum.valor ?? 0) * 100) / 100
  }

  return {
    ...seller,
    user,
    vendas_mes,
    valor_vendas_mes: Math.round(valor_vendas_mes * 100) / 100,
    comissao_gerada: Math.round(valor_vendas_mes * comissao_percent) / 100,
    meta_atingida: meta_mensal > 0 ? Math.round((valor_vendas_mes / meta_mensal) * 1000) / 10 : null,
    comissoes,
  }
}

export async function create(input: Record<string, unknown>, tenantId: number) {
  const data = pick(input, FILLABLE)
  // O `user_id` vem do corpo: sem esta checagem, apontar para um usuario de
  // outra empresa fazia a listagem devolver o nome e o e-mail dele pelo JOIN.
  await exigirUsuarioDoTenant(data.user_id as number | undefined, tenantId)
  if (data.user_id && typeof data.user_id === 'number') data.user_id = BigInt(data.user_id)

  const nome = data.nome as string
  // O ACESSO NASCE COM O VENDEDOR, quando o formulario ja trouxe e-mail e
  // senha. Medido em 09/10/2026: 8 dos 16 vendedores de producao nao tem
  // login, e sem ele "Minhas Comissoes" so sabe dizer que a pessoa nao tem
  // cadastro. As conferencias vem antes da transacao de proposito — ver
  // `users/login-do-cadastro.ts`.
  if (!temLogin(input.login)) {
    return prisma.sellers.create({
      data: {
        tenant_id: BigInt(tenantId), status: 'ativo',
        ...data, nome,
        created_at: new Date(), updated_at: new Date(),
      } as Prisma.sellersUncheckedCreateInput,
    })
  }

  const preparado = await prepararLogin(input.login, tenantId, { nome })
  return prisma.$transaction(async (tx) => {
    const userId = await gravarLogin(tx, preparado, {
      tenantId, perfil: 'vendedor', nome, telefone: data.telefone, comissao: data.comissao,
    })
    return tx.sellers.create({
      data: {
        tenant_id: BigInt(tenantId), status: 'ativo',
        ...data, nome, user_id: userId,
        created_at: new Date(), updated_at: new Date(),
      } as Prisma.sellersUncheckedCreateInput,
    })
  })
}

export async function update(id: number, tenantId: number, input: Record<string, unknown>) {
  const atual = await findOrFail(id, tenantId)
  const data = pick(input, UPDATABLE)
  await exigirUsuarioDoTenant(data.user_id as number | undefined, tenantId)
  if (data.user_id && typeof data.user_id === 'number') data.user_id = BigInt(data.user_id)

  // DAR ACESSO A QUEM JA ESTAVA CADASTRADO — o caso mais comum dos oito
  // vendedores sem login medidos em producao. So quando ainda NAO ha conta:
  // com uma ja ligada, trocar o e-mail e a senha e assunto da tela de
  // Usuarios, que registra historico e derruba as sessoes antigas.
  if (temLogin(input.login) && atual.user_id == null) {
    const nome = (data.nome as string) ?? atual.nome
    const preparado = await prepararLogin(input.login, tenantId, { nome })
    return prisma.$transaction(async (tx) => {
      const userId = await gravarLogin(tx, preparado, {
        tenantId, perfil: 'vendedor', nome,
        telefone: data.telefone ?? atual.telefone,
        comissao: data.comissao ?? atual.comissao,
      })
      return tx.sellers.update({
        where: { id: BigInt(id) },
        data: { ...data, user_id: userId, updated_at: new Date() } as Prisma.sellersUncheckedUpdateInput,
      })
    })
  }

  return prisma.sellers.update({
    where: { id: BigInt(id) },
    data: { ...data, updated_at: new Date() } as Prisma.sellersUncheckedUpdateInput,
  })
}

export async function softDelete(id: number, tenantId: number) {
  await findOrFail(id, tenantId)
  await prisma.sellers.update({
    where: { id: BigInt(id) },
    data: { status: 'inativo', updated_at: new Date() },
  })
}

/**
 * Ranking de vendedores do mes (todos os ativos).
 * Suporta ?mes=YYYY-MM. Default: mes corrente.
 */
export async function ranking(tenantId: number, yyyymm?: string) {
  const { start, end } = monthRange(yyyymm)
  const sellers = await prisma.sellers.findMany({
    where: { tenant_id: BigInt(tenantId), status: 'ativo' },
    select: { id: true, nome: true, comissao: true, meta_mensal: true, user_id: true },
  })

  const out = await Promise.all(
    sellers.map(async (s) => {
      const userIdRef = s.user_id ?? BigInt(0)
      const [vendas_mes, agg] = await prisma.$transaction([
        prisma.clients.count({
          where: { tenant_id: BigInt(tenantId), vendedor_id: userIdRef, created_at: { gte: start, lte: end } },
        }),
        prisma.clients.aggregate({
          where: { tenant_id: BigInt(tenantId), vendedor_id: userIdRef, created_at: { gte: start, lte: end } },
          _sum: { valor_mensal: true },
        }),
      ])
      const valor_vendas = Number(agg._sum.valor_mensal ?? 0)
      const comissao_percent = Number(s.comissao)

      // A COMISSAO SAI DE `seller_commissions`, e nao de uma conta feita aqui.
      //
      // O ranking multiplicava `clients.valor_mensal` pelo percentual do
      // vendedor. Desde a v6.8.26 a comissao nasce na ATIVACAO da montagem
      // (`comissao-da-ativacao.ts`) e no modelo de plano por placa
      // `valor_mensal` fica vazio — entao a tela mostrava zero, ou um valor que
      // nao existe em lugar nenhum. Quem paga e o fechamento, que le esta mesma
      // tabela: as duas telas passam a dizer o mesmo numero (17/09/2026).
      const comissoes = await prisma.seller_commissions.aggregate({
        where: { tenant_id: BigInt(tenantId), seller_id: s.id, created_at: { gte: start, lte: end } },
        _sum: { valor: true },
      })
      const meta_mensal = Number(s.meta_mensal ?? 0)
      return {
        id: Number(s.id),
        nome: s.nome,
        comissao_percent,
        meta_mensal,
        vendas_mes,
        valor_vendas,
        comissao_gerada: Math.round(Number(comissoes._sum.valor ?? 0) * 100) / 100,
        meta_atingida: meta_mensal > 0 ? Math.round((valor_vendas / meta_mensal) * 1000) / 10 : null,
      }
    })
  )
  out.sort((a, b) => b.vendas_mes - a.vendas_mes || b.valor_vendas - a.valor_vendas)
  return out
}

export async function commissions(id: number, tenantId: number, status?: string) {
  await findOrFail(id, tenantId)
  const where: Prisma.seller_commissionsWhereInput = {
    tenant_id: BigInt(tenantId),
    seller_id: BigInt(id),
  }
  if (status) where.status = status

  return prisma.$queryRaw`
    SELECT sc.*, i.vencimento, i.valor AS fatura_valor, c.nome AS client_nome
    FROM seller_commissions sc
    LEFT JOIN invoices i ON i.id = sc.invoice_id AND i.tenant_id = sc.tenant_id
    LEFT JOIN clients c ON c.id = i.client_id AND c.tenant_id = i.tenant_id
    WHERE sc.tenant_id = ${BigInt(tenantId)}
      AND sc.seller_id = ${BigInt(id)}
      ${status ? sql`AND sc.status = ${status}` : empty}
    ORDER BY sc.created_at DESC
  `
}

// `payCommissions` ficava aqui, e era a segunda porta de pagamento da mesma
// comissao — ver o porque em `sellers.routes.ts`. Quem quita comissao hoje e o
// fechamento (`PUT /payouts/:id` com status `pago`), e so ele.

