import { prisma } from '../../config/database.js'
import { hojeComoDia } from '../../core/dates.js'

/**
 * 18+ KPIs do dashboard, paridade com api/controllers/DashboardController.php.
 * Janelas de tempo:
 *   - mes corrente (1o do mes 00:00 ate ultimo dia 23:59:59)
 */

function monthRange() {
  const now = new Date()
  const start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0)
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999)
  return { start, end }
}

function lastNMonths(n: number): Array<{ start: Date; end: Date; ym: string }> {
  const now = new Date()
  const out: Array<{ start: Date; end: Date; ym: string }> = []
  for (let i = n - 1; i >= 0; i--) {
    const ref = new Date(now.getFullYear(), now.getMonth() - i, 1)
    const start = new Date(ref.getFullYear(), ref.getMonth(), 1, 0, 0, 0)
    const end = new Date(ref.getFullYear(), ref.getMonth() + 1, 0, 23, 59, 59, 999)
    const ym = `${ref.getFullYear()}-${String(ref.getMonth() + 1).padStart(2, '0')}`
    out.push({ start, end, ym })
  }
  return out
}

/**
 * O faturamento dos ultimos seis meses, por mes — o grafico "Visao Geral".
 *
 * Em funcao propria desde 07/10/2026: `snapshot` tinha 255 linhas contra um
 * teto declarado de 50, e estava exatamente no teto do `teto-de-complexidade`
 * (255/255, folga ZERO) — a proxima metrica do painel quebraria o `npm run
 * lint` sem ninguem ter escrito nada errado. Este bloco e o pedaco mais
 * autocontido dela: entra `tenantId`, sai a serie do grafico.
 */
async function faturamentoPorMes(tid: bigint) {
  // Faturamento por mes (ultimos 6 meses, baseado em invoices pagas).
  // Uma unica agregacao com GROUP BY; antes era uma query por mes (6 no total).
  // Os meses sem fatura paga continuam aparecendo zerados, como antes.
  const months = lastNMonths(6)
  const janelaInicio = months[0]!.start
  const janelaFim = months[months.length - 1]!.end
  // O agrupamento por mes saiu do SQL: `DATE_FORMAT` e exclusivo do MySQL.
  // Buscando valor e data das faturas pagas da janela e agrupando aqui, o
  // resultado e identico e a consulta roda nos dois bancos.
  const faturasPagas = await prisma.invoices.findMany({
    where: {
      tenant_id: tid,
      status: 'pago',
      updated_at: { gte: janelaInicio, lte: janelaFim },
    },
    select: { valor: true, updated_at: true },
  })

  const porMes = new Map<string, { total: number; qtd: number }>()
  for (const f of faturasPagas) {
    if (!f.updated_at) continue
    const chave = `${f.updated_at.getFullYear()}-${String(f.updated_at.getMonth() + 1).padStart(2, '0')}`
    const acc = porMes.get(chave) ?? { total: 0, qtd: 0 }
    acc.total += Number(f.valor ?? 0)
    acc.qtd += 1
    porMes.set(chave, acc)
  }

  const faturamento_por_mes_raw = months.map((m) => {
    const acc = porMes.get(m.ym)
    return {
      mes: m.ym,
      total: Math.round((acc?.total ?? 0) * 100) / 100,
      qtd: acc?.qtd ?? 0,
    }
  })

  return faturamento_por_mes_raw
}

export async function snapshot(tenantId: number) {
  const tid = BigInt(tenantId)
  const { start, end } = monthRange()
  // `vencimento` e coluna DATE (ancorada em meia-noite UTC). Usando meia-noite
  // LOCAL como corte, a fatura que vence HOJE entrava na conta de atrasadas.
  const hoje = hojeComoDia()
  const startOfWeek = new Date()
  startOfWeek.setDate(startOfWeek.getDate() - 7)
  startOfWeek.setHours(0, 0, 0, 0)
  const startOfDay = new Date()
  startOfDay.setHours(0, 0, 0, 0)
  const start90Days = new Date()
  start90Days.setDate(start90Days.getDate() - 90)

  // As contagens que antes eram uma query por metrica viraram uma agregacao
  // condicional por TABELA. Cada linha da tabela e lida uma vez e todas as
  // metricas saem do mesmo passo — mesmos filtros, mesmos resultados, 14
  // idas ao banco a menos.
  const [
    clientesRows,
    ordensRows,
    veiculosRows,
    faturasRows,
    vendedoresRows,
    despesas_agg,
    tenant_with_plan,
    tickets_abertos,
    rastreadores_estoque,
    chips_disponiveis,
    instaladores_ativos,
    tempo_medio_rows,
  ] = await prisma.$transaction([
    // Nota sobre a forma destas agregacoes:
    // `SUM(condicao)` funciona no MySQL, que trata booleano como 0/1, mas no
    // PostgreSQL somar booleano e erro de tipo. `SUM(CASE WHEN cond THEN 1
    // ELSE 0 END)` diz a mesma coisa e vale nos dois bancos.
    prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT
        SUM(CASE WHEN status = 'ativo' THEN 1 ELSE 0 END)                        AS ativos,
        SUM(CASE WHEN status = 'inadimplente' THEN 1 ELSE 0 END)                 AS inadimplentes,
        SUM(CASE WHEN status = 'cancelado'
                  AND updated_at >= ${start} AND updated_at <= ${end}
                 THEN 1 ELSE 0 END)                                              AS cancelados_mes,
        SUM(CASE WHEN created_at >= ${start} AND created_at <= ${end}
                 THEN 1 ELSE 0 END)                                              AS novos_mes,
        COALESCE(SUM(CASE WHEN created_at >= ${start} AND created_at <= ${end}
                          THEN valor_mensal ELSE 0 END), 0)                      AS mrr_novos
      FROM clients WHERE tenant_id = ${tid}`,

    prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT
        SUM(CASE WHEN tipo_servico = 'instalacao'
                  AND created_at >= ${start} AND created_at <= ${end}
                 THEN 1 ELSE 0 END)                                              AS instalacoes_mes,
        SUM(CASE WHEN status IN ('aberta', 'agendada', 'em_andamento')
                 THEN 1 ELSE 0 END)                                              AS abertas,
        SUM(CASE WHEN status = 'concluida'
                  AND updated_at >= ${start} AND updated_at <= ${end}
                 THEN 1 ELSE 0 END)                                              AS concluidas_mes,
        SUM(CASE WHEN created_at >= ${start} AND created_at <= ${end}
                 THEN 1 ELSE 0 END)                                              AS total_mes,
        SUM(CASE WHEN created_at >= ${startOfDay} THEN 1 ELSE 0 END)             AS hoje,
        SUM(CASE WHEN created_at >= ${startOfWeek} THEN 1 ELSE 0 END)            AS semana,
        SUM(CASE WHEN status = 'concluida' AND updated_at >= ${startOfWeek}
                 THEN 1 ELSE 0 END)                                              AS finalizados_semana
      FROM service_orders WHERE tenant_id = ${tid}`,

    prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT
        SUM(CASE WHEN status = 'ativo' THEN 1 ELSE 0 END)        AS ativos,
        SUM(CASE WHEN status <> 'cancelado' THEN 1 ELSE 0 END)   AS total
      FROM vehicles WHERE tenant_id = ${tid}`,

    prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT
        COALESCE(SUM(CASE WHEN status = 'pago'
                          AND updated_at >= ${start} AND updated_at <= ${end}
                          THEN valor ELSE 0 END), 0)                             AS receita_mes,
        SUM(CASE WHEN status = 'pendente' AND vencimento < ${hoje}
                 THEN 1 ELSE 0 END)                                              AS atrasadas
      FROM invoices WHERE tenant_id = ${tid}`,

    prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT
        COALESCE(SUM(CASE WHEN status = 'ativo' THEN meta_mensal ELSE 0 END), 0) AS meta_total,
        SUM(CASE WHEN status = 'ativo' THEN 1 ELSE 0 END)                        AS ativos
      FROM sellers WHERE tenant_id = ${tid}`,

    prisma.expenses.aggregate({
      where: { tenant_id: tid, status: { not: 'cancelado' }, data: { gte: start, lte: end } },
      _sum: { valor: true },
    }),
    prisma.tenants.findUnique({
      where: { id: tid },
      include: { platform_plan: { select: { max_veiculos: true, nome: true, plataforma: true } } },
    }),
    prisma.support_tickets.count({
      where: { tenant_id: tid, status: { in: ['aberto', 'em_andamento'] } },
    }),
    prisma.devices.count({ where: { tenant_id: tid, status: 'estoque' } }),
    prisma.chips.count({ where: { tenant_id: tid, status: 'disponivel' } }),
    prisma.installers.count({ where: { tenant_id: tid, status: 'ativo' } }),
    // `TIMESTAMPDIFF` e exclusivo do MySQL. Buscando as duas datas e fazendo a
    // media aqui, o numero e o mesmo e a consulta roda nos dois bancos.
    prisma.service_orders.findMany({
      where: { tenant_id: tid, status: 'concluida', updated_at: { gte: start90Days } },
      select: { created_at: true, updated_at: true },
    }),
  ])

  const num = (linha: Record<string, unknown> | undefined, campo: string): number =>
    Number(linha?.[campo] ?? 0)

  const c = clientesRows[0]
  const o = ordensRows[0]
  const v = veiculosRows[0]
  const f = faturasRows[0]
  const s = vendedoresRows[0]

  const clientes_ativos = num(c, 'ativos')
  const clientes_inadimplentes = num(c, 'inadimplentes')
  const cancelamentos_mes = num(c, 'cancelados_mes')
  const novos_clientes_mes = num(c, 'novos_mes')

  const instalacoes_mes = num(o, 'instalacoes_mes')
  const os_abertas = num(o, 'abertas')
  const os_concluidas_mes = num(o, 'concluidas_mes')
  const os_total_mes = num(o, 'total_mes')
  const os_hoje = num(o, 'hoje')
  const os_semana = num(o, 'semana')
  const finalizados_semana = num(o, 'finalizados_semana')

  const veiculos_ativos = num(v, 'ativos')
  const veiculos_total = num(v, 'total')

  const faturas_atrasadas = num(f, 'atrasadas')
  const vendedores_ativos = num(s, 'ativos')

  // Media de minutos entre abertura e conclusao das OS dos ultimos 90 dias.
  // Linhas sem uma das datas ficam de fora, como o AVG do SQL fazia com NULL.
  const duracoes = tempo_medio_rows
    .filter((os) => os.created_at && os.updated_at)
    .map((os) => (os.updated_at!.getTime() - os.created_at!.getTime()) / 60_000)
  const tempo_medio_min = duracoes.length
    ? Math.round(duracoes.reduce((s, d) => s + d, 0) / duracoes.length)
    : 0

  const faturamento_por_mes_raw = await faturamentoPorMes(tid)

  // Top 5 planos mais vendidos (ultimos 90 dias) - card "Planos + Vendidos"
  // Junction plan_vehicle agrupa por plan_id; JOIN plans para o nome.
  const top_planos = await prisma.$queryRaw<Array<{ nome: string; total: bigint }>>`
    SELECT COALESCE(p.nome, 'Sem plano') AS nome, COUNT(pv.id) AS total
    FROM plan_vehicle pv
    LEFT JOIN plans p ON p.id = pv.plan_id AND p.tenant_id = pv.tenant_id
    WHERE pv.tenant_id = ${tid} AND pv.created_at >= ${start90Days}
    GROUP BY pv.plan_id, p.nome
    ORDER BY total DESC
    LIMIT 5
  `

  // Faturas recentes (top 5 mais recentes). Schema invoices nao tem
  // coluna 'numero', usamos id como identificador exibido.
  const faturas_recentes_raw = await prisma.$queryRaw<Array<{
    id: bigint; valor: number; vencimento: Date | null;
    status: string; client_nome: string | null; created_at: Date | null;
  }>>`
    SELECT i.id, i.valor, i.vencimento, i.status, i.created_at,
           c.nome AS client_nome
    FROM invoices i
    LEFT JOIN clients c ON c.id = i.client_id AND c.tenant_id = i.tenant_id
    WHERE i.tenant_id = ${tid}
    -- Desempate por id: varias faturas sao criadas no mesmo instante (geracao
    -- em lote) e, sem criterio secundario, a ordem fica a cargo do banco. A
    -- lista mudava de ordem entre chamadas, e MariaDB e PostgreSQL devolviam
    -- sequencias diferentes para os mesmos dados.
    ORDER BY i.created_at DESC, i.id DESC
    LIMIT 5
  `

  // Ranking vendedores (top 5 por vendas no mes)
  const sellers = await prisma.sellers.findMany({
    where: { tenant_id: tid, status: 'ativo' },
    select: { id: true, nome: true, comissao: true, meta_mensal: true, user_id: true },
  })

  // Vendas do mes agregadas por vendedor numa unica query.
  // Antes: duas queries dentro de uma transacao POR VENDEDOR (N+1) — com 4
  // vendedores ja eram 16 idas ao banco so para montar o ranking.
  //
  // Correcao de comportamento embutida: no formato anterior, um seller com
  // user_id NULL virava `vendedor_id: undefined` no where do Prisma, o que
  // REMOVE o filtro e fazia esse vendedor somar as vendas do tenant inteiro
  // como se fossem dele. Agrupando por vendedor_id, ele fica corretamente zerado.
  const vendasPorVendedor = await prisma.$queryRaw<Array<{ vendedor_id: bigint | null; vendas: bigint; valor: unknown }>>`
    SELECT vendedor_id, COUNT(*) AS vendas, COALESCE(SUM(valor_mensal), 0) AS valor
    FROM clients
    WHERE tenant_id = ${tid}
      AND created_at >= ${start} AND created_at <= ${end}
      AND vendedor_id IS NOT NULL
    GROUP BY vendedor_id
  `
  const vendasIndex = new Map(vendasPorVendedor.map((r) => [String(r.vendedor_id), r]))

  const ranking = sellers.map((s) => {
    const row = s.user_id == null ? undefined : vendasIndex.get(String(s.user_id))
    const vendas = Number(row?.vendas ?? 0)
    const valor_vendas = Number(row?.valor ?? 0)
    const comissao_percent = Number(s.comissao)
    const meta_mensal = Number(s.meta_mensal ?? 0)
    return {
      id: Number(s.id),
      nome: s.nome,
      comissao_percent,
      meta_mensal,
      vendas_mes: vendas,
      valor_vendas,
      comissao_gerada: Math.round(valor_vendas * comissao_percent) / 100,
      meta_atingida: meta_mensal > 0 ? Math.round((valor_vendas / meta_mensal) * 1000) / 10 : null,
    }
  })
  ranking.sort((a, b) => b.vendas_mes - a.vendas_mes)
  const ranking_vendedores = ranking.slice(0, 5)

  const receita = num(f, 'receita_mes')
  const despesas = Number(despesas_agg._sum.valor ?? 0)
  const meta_total = num(s, 'meta_total')
  const resultado_total = num(c, 'mrr_novos')

  return {
    // Operacional
    clientes_ativos,
    clientes_inadimplentes,
    cancelamentos_mes,
    novos_clientes_mes,
    veiculos_ativos,
    veiculos_total,
    instalacoes_mes,
    // Estoque
    rastreadores_estoque,
    chips_disponiveis,
    vendedores_ativos,
    instaladores_ativos,
    // Ordens de servico
    os_abertas,
    os_pendentes: os_abertas, // alias retro-compat
    os_concluidas_mes,
    os_total_mes,
    // Financeiro
    receita_mensal: Math.round(receita * 100) / 100,
    despesas_mensal: Math.round(despesas * 100) / 100,
    lucro_mensal: Math.round((receita - despesas) * 100) / 100,
    faturas_atrasadas,
    // Plano
    veiculos_limite: tenant_with_plan?.platform_plan?.max_veiculos ?? null,
    plano_nome: tenant_with_plan?.platform_plan?.nome ?? null,
    plataforma: tenant_with_plan?.platform_plan?.plataforma ?? null,
    // Vendas / Tickets
    ranking_vendedores,
    meta_total: Math.round(meta_total * 100) / 100,
    resultado_total: Math.round(resultado_total * 100) / 100,
    meta_atingida_percent:
      meta_total > 0 ? Math.round((resultado_total / meta_total) * 1000) / 10 : null,
    tickets_abertos,
    // Series para layout estilo CentralMax (Visao Geral / Top Servicos / Tabela)
    os_hoje,
    os_semana,
    finalizados_semana,
    finalizados_mes: os_concluidas_mes, // alias
    tempo_medio_min,
    faturamento_por_mes: faturamento_por_mes_raw,
    top_planos: top_planos.map(t => ({ nome: t.nome, total: Number(t.total) })),
    // alias retro-compat (Dashboard antigo lia top_servicos)
    top_servicos: top_planos.map(t => ({ nome: t.nome, total: Number(t.total) })),
    faturas_recentes: faturas_recentes_raw.map(f => ({
      id: Number(f.id),
      valor: Number(f.valor),
      vencimento: f.vencimento,
      status: f.status,
      client_nome: f.client_nome,
      created_at: f.created_at,
    })),
  }
}
