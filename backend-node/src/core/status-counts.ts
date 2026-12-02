// Helper compartilhado: contadores por status de uma tabela, para popular os
// <StatusFilterCards> do frontend.
//
//   const counts = await statusCounts(prisma, 'vehicles', tenantId,
//     ['ativo','inativo','cancelado'])
//   // -> { todos: 1500, ativo: 1440, inativo: 60, cancelado: 0 }
//
// Os contadores sao INDEPENDENTES do filtro que o usuario aplicou na busca:
// referem-se sempre a todos os registros do tenant.
//
// ─── Por que isto foi reescrito ────────────────────────────────────
// A versao anterior montava a consulta como texto: `UNION ALL` de uma
// subconsulta por status, com o nome da tabela e da coluna entre CRASES e
// parametros posicionais `?`. As duas coisas sao exclusivas do MySQL e
// quebravam no PostgreSQL — e como esta funcao e usada por 17 modulos, era o
// bloqueio de praticamente toda listagem do sistema.
//
// Agora usa `groupBy` do ORM: funciona igual nos dois bancos, faz UMA consulta
// em vez de N+1 subconsultas, e nao concatena string alguma — o que torna a
// whitelist antiga contra injecao desnecessaria, porque nao ha mais nada a
// injetar.

import { PrismaClient } from '@prisma/client'

/** Colunas que podem agrupar. Mantido: o valor vem do chamador. */
const COLUNAS_PERMITIDAS = new Set<string>(['status', 'tipo'])

type ModeloAgrupavel = {
  groupBy: (args: unknown) => Promise<Array<Record<string, unknown>>>
}

export async function statusCounts(
  prisma: PrismaClient,
  table: string,
  tenantId: number,
  statuses: string[],
  column: string = 'status'
): Promise<Record<string, number>> {
  if (!COLUNAS_PERMITIDAS.has(column)) {
    throw new Error(`statusCounts: coluna "${column}" nao esta na whitelist`)
  }

  const modelo = (prisma as unknown as Record<string, ModeloAgrupavel | undefined>)[table]
  if (!modelo?.groupBy) {
    throw new Error(`statusCounts: model "${table}" nao existe no Prisma client`)
  }

  // Todo status pedido aparece no resultado, mesmo com zero registros — o
  // frontend desenha um cartao por status e nao pode ter buraco.
  const saida: Record<string, number> = { todos: 0 }
  for (const s of statuses) saida[s] = 0

  const grupos = await modelo.groupBy({
    by: [column],
    where: { tenant_id: BigInt(tenantId) },
    _count: { _all: true },
  })

  let todos = 0
  for (const g of grupos) {
    const chave = String(g[column] ?? '')
    const qtd = Number((g._count as { _all: number } | undefined)?._all ?? 0)
    // `todos` conta o tenant inteiro, inclusive status fora da lista pedida.
    todos += qtd
    if (chave in saida) saida[chave] = qtd
  }
  saida.todos = todos

  return saida
}

/**
 * Envolve uma listagem: recebe algo que retorna { items, total } e os
 * contadores, e devolve os tres juntos. Reduz repeticao nos controllers.
 */
export async function withCounts<T>(
  basePromise: Promise<{ items: T[]; total: number }>,
  countsPromise: Promise<Record<string, number>>
): Promise<{ items: T[]; total: number; counts: Record<string, number> }> {
  const [base, counts] = await Promise.all([basePromise, countsPromise])
  return { ...base, counts }
}

// `sql` vive em config/database.ts, ligado ao cliente ativo.
export { sql } from '../config/database.js'

/**
 * Atalho para os modulos de CRUD simples (fornecedores, operadoras, apns,
 * plans, sellers...) que so listam tudo do tenant mais os contadores.
 *
 * `modelKey` e `tableName` sao recebidos separadamente porque alguns models
 * tem @@map para nome diferente do model.
 */
export async function simpleListWithCounts(
  prisma: PrismaClient,
  modelKey: string,
  tableName: string,
  tenantId: number,
  statuses: string[],
  options?: {
    orderBy?: Record<string, 'asc' | 'desc'>
    where?: Record<string, unknown>
  }
): Promise<{ items: unknown[]; counts: Record<string, number> }> {
  const baseWhere = { tenant_id: BigInt(tenantId), ...(options?.where ?? {}) }
  const model = (prisma as unknown as Record<string, { findMany: (args: unknown) => Promise<unknown[]> }>)[modelKey]
  if (!model) throw new Error(`simpleListWithCounts: model "${modelKey}" nao existe no Prisma client`)

  const [items, counts] = await Promise.all([
    model.findMany({
      where: baseWhere,
      orderBy: options?.orderBy ?? { id: 'desc' },
    }),
    statusCounts(prisma, tableName, tenantId, statuses),
  ])
  return { items, counts }
}
