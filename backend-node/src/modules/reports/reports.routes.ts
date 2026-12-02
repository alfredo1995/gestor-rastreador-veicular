import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../../config/database.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'
import { success, errors } from '../../core/response.js'
import { inicioDoMes, fimDoMes, hojeComoDia, mesesAtras } from '../../core/dates.js'
import {
  mrrDaEmpresa, placasFaturaveis, agruparPorCliente, placasEm, contribuicaoDoCliente,
  proximaCompetencia,
} from './mrr.js'

export const reportsRouter = Router()
reportsRouter.use('/reports', requireAuth, requireTenant)

const monthSchema = z.object({
  mes: z.string().regex(/^\d{4}-\d{2}$/).optional(),
})

function tid(req: { auth?: { tenantId: number | null } }): number {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return req.auth.tenantId
}

function monthBounds(mes: string | undefined): { dataDe: Date; dataAte: Date; periodo: string } {
  const today = new Date()
  const yyyymm = mes ?? `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`
  const [yy, mm] = yyyymm.split('-').map(Number)
  const y = yy ?? today.getFullYear()
  const m = mm ?? today.getMonth() + 1
  const dataDe = new Date(y, m - 1, 1, 0, 0, 0)
  const dataAte = new Date(y, m, 0, 23, 59, 59, 999)
  return { dataDe, dataAte, periodo: yyyymm }
}

// GET /api/reports/financial (admin/financeiro)
reportsRouter.get('/reports/financial', requireProfile('admin', 'financeiro'), async (req, res, next) => {
  try {
    const tenantId = BigInt(tid(req))
    const { dataDe, dataAte, periodo } = monthBounds(monthSchema.parse(req.query).mes)

    const faturasPorStatus = await prisma.$queryRaw`
      SELECT status, COUNT(*) AS qtd, COALESCE(SUM(valor), 0) AS total
      FROM invoices WHERE tenant_id = ${tenantId}
        AND vencimento BETWEEN ${dataDe} AND ${dataAte}
      GROUP BY status
    `
    const despesasPorCategoria = await prisma.$queryRaw`
      SELECT categoria, COUNT(*) AS qtd, COALESCE(SUM(valor), 0) AS total
      FROM expenses WHERE tenant_id = ${tenantId} AND status != 'cancelado'
        AND data BETWEEN ${dataDe} AND ${dataAte}
      GROUP BY categoria
      ORDER BY total DESC
    `

    const [receitaAgg, despesaAgg, comissoes, inadimplenciaRows] = await prisma.$transaction([
      prisma.invoices.aggregate({
        where: { tenant_id: tenantId, status: 'pago', updated_at: { gte: dataDe, lte: dataAte } },
        _sum: { valor: true },
      }),
      prisma.expenses.aggregate({
        where: { tenant_id: tenantId, status: { not: 'cancelado' }, data: { gte: dataDe, lte: dataAte } },
        _sum: { valor: true },
      }),
      prisma.$queryRaw`
        SELECT s.nome, COALESCE(SUM(sc.valor), 0) AS total_comissao, sc.status
        FROM seller_commissions sc
        JOIN sellers s ON s.id = sc.seller_id AND s.tenant_id = sc.tenant_id
        WHERE sc.tenant_id = ${tenantId} AND sc.created_at BETWEEN ${dataDe} AND ${dataAte}
        GROUP BY s.id, s.nome, sc.status
      `,
      prisma.$queryRaw<Array<{ qtd: bigint; total: unknown }>>`
        SELECT COUNT(*) AS qtd, COALESCE(SUM(valor), 0) AS total
        FROM invoices WHERE tenant_id = ${tenantId} AND status = 'pendente' AND vencimento < ${hojeComoDia()}
      `,
    ])

    const receita = Number(receitaAgg._sum.valor ?? 0)
    const despesa = Number(despesaAgg._sum.valor ?? 0)
    const ina = inadimplenciaRows[0]

    success(res, {
      periodo,
      receita_total: Math.round(receita * 100) / 100,
      despesa_total: Math.round(despesa * 100) / 100,
      lucro_liquido: Math.round((receita - despesa) * 100) / 100,
      faturas_por_status: faturasPorStatus,
      despesas_por_categoria: despesasPorCategoria,
      comissoes,
      inadimplencia: ina ? { qtd: Number(ina.qtd), total: Number(ina.total ?? 0) } : { qtd: 0, total: 0 },
    })
  } catch (e) { next(e) }
})

// GET /api/reports/sellers (admin/supervisor)
reportsRouter.get('/reports/sellers', requireProfile('admin', 'supervisor'), async (req, res, next) => {
  try {
    const tenantId = BigInt(tid(req))
    const { dataDe, dataAte, periodo } = monthBounds(monthSchema.parse(req.query).mes)
    void periodo

    const rows = await prisma.$queryRaw<Array<{
      id: bigint; nome: string; comissao_percent: unknown; meta_mensal: unknown;
      vendas: bigint; valor_vendas: unknown; comissao_gerada: unknown; comissao_paga: unknown
    }>>`
      SELECT s.id, s.nome, s.comissao AS comissao_percent, s.meta_mensal,
             COUNT(c.id) AS vendas,
             COALESCE(SUM(c.valor_mensal), 0) AS valor_vendas,
             COALESCE(SUM(c.valor_mensal) * s.comissao / 100, 0) AS comissao_gerada,
             (SELECT COALESCE(SUM(sc2.valor), 0) FROM seller_commissions sc2
              WHERE sc2.seller_id = s.id AND sc2.status = 'pago'
                AND sc2.data_recebido BETWEEN ${dataDe} AND ${dataAte}) AS comissao_paga
      FROM sellers s
      LEFT JOIN clients c ON c.vendedor_id = s.user_id AND c.tenant_id = s.tenant_id
        AND c.created_at BETWEEN ${dataDe} AND ${dataAte}
      WHERE s.tenant_id = ${tenantId} AND s.status = 'ativo'
      GROUP BY s.id, s.nome, s.comissao, s.meta_mensal
      ORDER BY vendas DESC
    `
    const enriched = rows.map((v) => {
      const valor_vendas = Number(v.valor_vendas ?? 0)
      const comissao_gerada = Math.round(Number(v.comissao_gerada ?? 0) * 100) / 100
      const comissao_paga = Math.round(Number(v.comissao_paga ?? 0) * 100) / 100
      const meta_mensal = Number(v.meta_mensal ?? 0)
      return {
        id: Number(v.id), nome: v.nome,
        comissao_percent: Number(v.comissao_percent ?? 0),
        meta_mensal,
        vendas: Number(v.vendas),
        valor_vendas,
        comissao_gerada,
        comissao_paga,
        comissao_pendente: Math.round((comissao_gerada - comissao_paga) * 100) / 100,
        meta_atingida: meta_mensal > 0 ? Math.round((valor_vendas / meta_mensal) * 1000) / 10 : null,
      }
    })
    success(res, enriched)
  } catch (e) { next(e) }
})

// GET /api/reports/installations (admin/supervisor)
reportsRouter.get('/reports/installations', requireProfile('admin', 'supervisor'), async (req, res, next) => {
  try {
    const tenantId = BigInt(tid(req))
    const { dataDe, dataAte, periodo } = monthBounds(monthSchema.parse(req.query).mes)

    const por_instalador = await prisma.$queryRaw`
      SELECT i.id, i.nome, i.valor_instalacao,
             COUNT(so.id) AS total_os,
             SUM(CASE WHEN so.status = 'concluida' THEN 1 ELSE 0 END) AS concluidas,
             SUM(CASE WHEN so.status IN ('aberta','agendada','em_andamento') THEN 1 ELSE 0 END) AS pendentes,
             COALESCE(SUM(CASE WHEN so.status = 'concluida' THEN so.valor ELSE 0 END), 0) AS valor_total
      FROM installers i
      LEFT JOIN service_orders so ON so.installer_id = i.id
        AND so.tenant_id = i.tenant_id
        AND so.created_at BETWEEN ${dataDe} AND ${dataAte}
      WHERE i.tenant_id = ${tenantId} AND i.status = 'ativo'
      GROUP BY i.id, i.nome, i.valor_instalacao
      ORDER BY total_os DESC
    `

    const por_tipo = await prisma.$queryRaw`
      SELECT tipo_servico, COUNT(*) AS total,
             SUM(CASE WHEN status = 'concluida' THEN 1 ELSE 0 END) AS concluidas,
             COALESCE(SUM(valor), 0) AS valor_total
      FROM service_orders WHERE tenant_id = ${tenantId} AND created_at BETWEEN ${dataDe} AND ${dataAte}
      GROUP BY tipo_servico
      ORDER BY total DESC
    `

    /**
     * Por PONTO, atribuido pela coluna — e nao pelo nome dentro do endereco.
     *
     * ─── O que esta consulta fazia ate 27/08/2026 ──────────────────────
     *
     *     LEFT JOIN service_orders so
     *       ON UPPER(so.endereco) LIKE UPPER(CONCAT('%', ip.nome, '%'))
     *
     * Procurava o NOME do ponto dentro do endereco digitado a mao. Um ponto
     * chamado "CENTRO" recebia toda ordem cujo endereco contivesse a palavra;
     * um ponto cujo nome ninguem digitou igual (acento incluido) nao recebia
     * nenhuma; e a MESMA ordem contava para dois pontos se os dois nomes
     * aparecessem no texto.
     *
     * Pior: sendo LEFT JOIN sobre LIKE, ordem nao atribuida simplesmente SUMIA
     * da conta — o relatorio parecia completo. E como `valor_por_instalacao`
     * existe, o ponto e pago por instalacao: era um relatorio de DINHEIRO
     * decidido por semelhanca de texto.
     *
     * ─── Sem retorno a heuristica, nem como reserva ────────────────────
     *
     * Um `COALESCE(coluna, LIKE)` misturaria atribuicao ESCOLHIDA com
     * atribuicao ADIVINHADA e mostraria as duas do mesmo jeito, que e o pior
     * dos mundos. Ordem sem ponto aparece como SEM PONTO, em linha propria:
     * "nao sei" e uma resposta melhor que um palpite bem formatado.
     */
    const por_ponto = await prisma.$queryRaw`
      SELECT ip.id, ip.nome, ip.cidade,
             COUNT(so.id) AS total_os,
             SUM(CASE WHEN so.status = 'concluida' THEN 1 ELSE 0 END) AS concluidas
      FROM installation_points ip
      LEFT JOIN service_orders so ON so.installation_point_id = ip.id
        AND so.tenant_id = ip.tenant_id
        AND so.created_at BETWEEN ${dataDe} AND ${dataAte}
      WHERE ip.tenant_id = ${tenantId} AND ip.status = 'ativo'
      GROUP BY ip.id, ip.nome, ip.cidade
      ORDER BY total_os DESC
    `

    // As ordens que NAO tem ponto. Sem esta linha, a soma das anteriores
    // parece o total do periodo e nao e — foi assim que a heuristica escondeu
    // tudo o que ela nao casou.
    const semPontoRows = await prisma.$queryRaw<Array<{ total: bigint; concluidas: bigint }>>`
      SELECT COUNT(*) AS total,
             SUM(CASE WHEN status = 'concluida' THEN 1 ELSE 0 END) AS concluidas
      FROM service_orders
      WHERE tenant_id = ${tenantId}
        AND installation_point_id IS NULL
        AND created_at BETWEEN ${dataDe} AND ${dataAte}
    `
    const sem_ponto = {
      total_os: Number(semPontoRows[0]?.total ?? 0),
      concluidas: Number(semPontoRows[0]?.concluidas ?? 0),
    }

    // Por VENDEDOR da ordem — quem vendeu ESTE servico, que pode nao ser quem
    // vendeu o cliente. Ver prisma/sql/2026-08-27-os-ponto-e-vendedor.sql.
    const por_vendedor = await prisma.$queryRaw`
      SELECT s.id, s.nome,
             COUNT(so.id) AS total_os,
             SUM(CASE WHEN so.status = 'concluida' THEN 1 ELSE 0 END) AS concluidas,
             COALESCE(SUM(CASE WHEN so.status = 'concluida' THEN so.valor ELSE 0 END), 0) AS valor_concluido
      FROM sellers s
      LEFT JOIN service_orders so ON so.seller_id = s.id
        AND so.tenant_id = s.tenant_id
        AND so.created_at BETWEEN ${dataDe} AND ${dataAte}
      WHERE s.tenant_id = ${tenantId} AND s.status = 'ativo'
      GROUP BY s.id, s.nome
      ORDER BY total_os DESC
    `

    success(res, { periodo, por_instalador, por_tipo, por_ponto, sem_ponto, por_vendedor })
  } catch (e) { next(e) }
})

// GET /api/reports/clients (admin/financeiro)
reportsRouter.get('/reports/clients', requireProfile('admin', 'financeiro'), async (req, res, next) => {
  try {
    const tenantId = BigInt(tid(req))
    const { dataDe, dataAte, periodo } = monthBounds(monthSchema.parse(req.query).mes)

    const por_status = await prisma.$queryRaw`
      SELECT status, COUNT(*) AS total FROM clients WHERE tenant_id = ${tenantId} GROUP BY status
    `

    const [novos, cancelados, top_inadimplentes] = await prisma.$transaction([
      prisma.clients.count({
        where: { tenant_id: tenantId, created_at: { gte: dataDe, lte: dataAte } },
      }),
      prisma.clients.count({
        where: { tenant_id: tenantId, status: 'cancelado', updated_at: { gte: dataDe, lte: dataAte } },
      }),
      prisma.$queryRaw`
        SELECT c.id, c.nome, c.telefone,
               COUNT(inv.id) AS faturas_atrasadas,
               COALESCE(SUM(inv.valor), 0) AS valor_total_atraso
        FROM clients c
        JOIN invoices inv ON inv.client_id = c.id AND inv.status = 'pendente' AND inv.vencimento < ${hojeComoDia()} AND inv.tenant_id = c.tenant_id
        WHERE c.tenant_id = ${tenantId}
        GROUP BY c.id, c.nome, c.telefone
        ORDER BY valor_total_atraso DESC
        LIMIT 20
      `,
    ])

    success(res, { periodo, por_status, novos_mes: novos, cancelados_mes: cancelados, top_inadimplentes })
  } catch (e) { next(e) }
})

// ============================================================
// GET /api/reports/strategic - Indicadores SaaS (admin/financeiro)
//
// Retorna o quadro estrategico:
//   - MRR atual e ARR
//   - Serie mes-a-mes (mrr_inicio, novos, churn, mrr_fim, churn_rate)
//   - LTV, ARPU, tempo medio de vida (meses)
//   - CAC do ultimo mes (despesas marketing+comissao / novos clientes)
//   - Payback (CAC / ARPU)
//   - Retention cohort: % de clients de cada mes ainda ativos em N meses
//
// Query: ?meses=12 (default 12, max 24)
// ============================================================

reportsRouter.get('/reports/strategic', requireProfile('admin', 'financeiro'), async (req, res, next) => {
  try {
    const tenantId = BigInt(tid(req))
    const mesesParam = z.coerce.number().int().min(3).max(24).default(12).safeParse(req.query.meses)
    const meses = mesesParam.success ? mesesParam.data : 12

    // ────────── MRR atual e ARPU ──────────
    //
    // O calculo vive em `mrr.ts` porque ele TEM de ser o mesmo da cobranca. Era
    // `SUM(clients.valor_mensal)` aqui dentro, e o preco deixou de morar no
    // cliente e passou a morar na PLACA na v6.8.29/36 — o indicador ficou
    // olhando para o campo antigo. Medido em 03/09/2026: RASTOR Demo anunciava
    // R$ 0,00 de MRR com 24 placas ativadas e precificadas.
    //
    // A correcao anterior (v6.8.18, o anual contado doze vezes) foi o mesmo
    // defeito noutro campo: painel e fatura discordando sobre o mesmo cliente.
    // Por isso a regra nao e reescrita aqui — ela e importada.
    const competencia = proximaCompetencia()
    const quadro = await mrrDaEmpresa(tenantId, competencia)
    const mrr_atual = quadro.mrr
    const clientes_ativos = quadro.clientes_ativos
    const arr_atual = mrr_atual * 12
    const arpu = clientes_ativos > 0 ? mrr_atual / clientes_ativos : 0

    // ────────── Serie mes a mes ──────────
    //
    // Era um WITH RECURSIVE que gerava a lista de meses dentro do SQL e, para
    // CADA mes, rodava cinco subconsultas correlacionadas sobre `clients` —
    // usando DATE_FORMAT, LAST_DAY, DATE_SUB e aritmetica de INTERVAL, tudo
    // sintaxe do MySQL. Nao roda no PostgreSQL, e com 12 meses eram 60
    // varreduras da mesma tabela.
    //
    // Agora os clientes sao lidos UMA vez e a serie e montada aqui. Alem de
    // portavel, e menos trabalho para o banco. A contrapartida e trazer as
    // linhas para a aplicacao — aceitavel porque sao 4 colunas e o relatorio
    // e de uso esporadico, nao de tela aberta o tempo todo.
    //
    // A serie usa a MESMA decisao do MRR de hoje (`contribuicaoDoCliente`), e
    // nao `valor_mensal` cru como fazia ate 03/09/2026. Sem isso, o ultimo
    // ponto da curva discordaria do cartao de MRR logo acima dele — dois
    // numeros contraditorios sobre o mesmo mes, na mesma tela.
    //
    // O que a serie NAO consegue reconstruir e o PRECO de cada mes: ela aplica
    // o preco de hoje ao passado. Guardar o historico de preco por placa exigiria
    // uma tabela que nao existe, e `reajustes` so cobre o que ja foi reajustado.
    // O que ela mede com honestidade e QUANDO cada placa entrou e saiu do
    // faturamento — que e o que desenha a forma da curva.
    const clientesDoTenant = await prisma.clients.findMany({
      where: { tenant_id: tenantId },
      select: {
        id: true, nome: true, created_at: true, updated_at: true, status: true,
        periodicidade: true, valor_mensal: true, desconto: true,
      },
    })

    // O MESMO preco do cartao de MRR — buscar de novo com outro corte faria os
    // dois numeros da mesma tela sairem de bases diferentes.
    const placasPorCliente = agruparPorCliente(
      await placasFaturaveis(tenantId, competencia.inicio)
    )

    const paraMrr = clientesDoTenant.map((c) => ({
      created_at: c.created_at,
      updated_at: c.updated_at,
      status: c.status,
      placas: placasPorCliente.get(Number(c.id)) ?? [],
      cadastro: {
        id: Number(c.id),
        nome: c.nome ?? '',
        periodicidade: c.periodicidade ?? null,
        valor_mensal: Number(c.valor_mensal ?? 0),
        desconto: Number(c.desconto ?? 0),
      },
    }))

    const mesesDaSerie: Array<{ ym: string; inicio: Date; fim: Date }> = []
    for (let i = meses - 1; i >= 0; i--) {
      const ref = mesesAtras(i)
      mesesDaSerie.push({
        ym: `${ref.getFullYear()}-${String(ref.getMonth() + 1).padStart(2, '0')}`,
        inicio: inicioDoMes(ref),
        fim: fimDoMes(ref),
      })
    }

    const dentro = (d: Date | null, ini: Date, fim: Date) =>
      d != null && d >= ini && d <= fim

    const series = mesesDaSerie.map((m) => {
      let novos_qtd = 0, novos_mrr = 0, churn_qtd = 0, churn_mrr = 0, mrr_fim = 0

      for (const c of paraMrr) {
        // O que este cliente representava de receita NAQUELE mes — pelas placas
        // que estavam faturaveis no fim dele.
        const valor = contribuicaoDoCliente(c.cadastro, placasEm(c.placas, m.fim)).valor

        if (dentro(c.created_at, m.inicio, m.fim)) {
          novos_qtd++
          novos_mrr += valor
        }
        if (c.status === 'cancelado' && dentro(c.updated_at, m.inicio, m.fim)) {
          churn_qtd++
          churn_mrr += valor
        }
        // MRR no fim do mes: ja existia e ainda nao havia cancelado
        const jaExistia = c.created_at != null && c.created_at <= m.fim
        const aindaAtivo = c.status !== 'cancelado' || (c.updated_at != null && c.updated_at > m.fim)
        if (jaExistia && aindaAtivo) mrr_fim += valor
      }

      return { mes: m.ym, novos_qtd, novos_mrr, churn_qtd, churn_mrr, mrr_fim }
    })

    // Enriquece com mrr_inicio (= mrr_fim do mes anterior) e churn_rate
    const seriesEnriched = series.map((row, i) => {
      const mrr_fim = Number(row.mrr_fim ?? 0)
      const mrr_inicio = i === 0 ? 0 : Number(series[i - 1]?.mrr_fim ?? 0)
      const novos_mrr = Number(row.novos_mrr ?? 0)
      const churn_mrr = Number(row.churn_mrr ?? 0)
      const churn_rate_pct = mrr_inicio > 0 ? (churn_mrr / mrr_inicio) * 100 : 0
      return {
        mes: row.mes,
        novos_qtd: Number(row.novos_qtd),
        novos_mrr: Math.round(novos_mrr * 100) / 100,
        churn_qtd: Number(row.churn_qtd),
        churn_mrr: Math.round(churn_mrr * 100) / 100,
        mrr_inicio: Math.round(mrr_inicio * 100) / 100,
        mrr_fim: Math.round(mrr_fim * 100) / 100,
        churn_rate_pct: Math.round(churn_rate_pct * 100) / 100,
      }
    })

    // ────────── Tempo medio de vida (meses) e LTV ──────────
    // `TIMESTAMPDIFF` e exclusivo do MySQL. Reaproveita os clientes ja lidos
    // acima, entao nao custa nenhuma consulta extra.
    const agora = new Date()
    const mesesDeVida = clientesDoTenant
      .filter((c) => c.created_at != null)
      .map((c) => {
        const fim = c.status === 'cancelado' && c.updated_at ? c.updated_at : agora
        // Meses inteiros completados, como o TIMESTAMPDIFF(MONTH, ...) fazia.
        const bruto = (fim.getFullYear() - c.created_at!.getFullYear()) * 12
          + (fim.getMonth() - c.created_at!.getMonth())
        const fechouOMes = fim.getDate() >= c.created_at!.getDate()
        return Math.max(0, fechouOMes ? bruto : bruto - 1)
      })
    const tempo_medio_meses = mesesDeVida.length
      ? Math.round((mesesDeVida.reduce((s, v) => s + v, 0) / mesesDeVida.length) * 10) / 10
      : 0
    const ltv = Math.round(arpu * tempo_medio_meses * 100) / 100

    // ────────── CAC + Payback (ultimo mes completo) ──────────
    const lastMonth = seriesEnriched[seriesEnriched.length - 1]
    // `LAST_DAY(NOW()) + INTERVAL 1 DAY - INTERVAL 1 SECOND` e aritmetica de
    // data do MySQL. As duas pontas do mes vem de core/dates.ts e a soma sai
    // por agregacao do ORM — portavel e mais direto de ler.
    const mesDe = inicioDoMes()
    const mesAte = fimDoMes()

    const [gastoMarketing, gastoComissao] = await Promise.all([
      prisma.expenses.aggregate({
        where: {
          tenant_id: tenantId,
          status: { not: 'cancelado' },
          categoria: 'marketing',
          data: { gte: mesDe, lte: mesAte },
        },
        _sum: { valor: true },
      }),
      prisma.seller_commissions.aggregate({
        where: { tenant_id: tenantId, created_at: { gte: mesDe, lte: mesAte } },
        _sum: { valor: true },
      }),
    ])
    const investimento_mes =
      Number(gastoMarketing._sum.valor ?? 0) + Number(gastoComissao._sum.valor ?? 0)
    const novos_mes = lastMonth?.novos_qtd ?? 0
    const cac_atual = novos_mes > 0 ? Math.round((investimento_mes / novos_mes) * 100) / 100 : 0
    const payback_meses = arpu > 0 ? Math.round((cac_atual / arpu) * 100) / 100 : 0

    // ────────── Retention cohort (ultimos 12 meses) ──────────
    // Mesma historia da serie: DATE_FORMAT, TIMESTAMPDIFF e DATE_SUB nao
    // existem no PostgreSQL. Os clientes ja estao em memoria, entao a coorte
    // sai de um agrupamento simples, sem nenhuma consulta adicional.
    const limiteCoorte = mesesAtras(12)
    const porCoorte = new Map<string, { size: number; m1: number; m3: number; m6: number; m12: number }>()

    for (const c of clientesDoTenant) {
      if (!c.created_at || c.created_at < limiteCoorte) continue
      const chave = `${c.created_at.getFullYear()}-${String(c.created_at.getMonth() + 1).padStart(2, '0')}`
      const acc = porCoorte.get(chave) ?? { size: 0, m1: 0, m3: 0, m6: 0, m12: 0 }

      const fim = c.status === 'cancelado' && c.updated_at ? c.updated_at : agora
      const bruto = (fim.getFullYear() - c.created_at.getFullYear()) * 12
        + (fim.getMonth() - c.created_at.getMonth())
      const vivoMeses = Math.max(0, fim.getDate() >= c.created_at.getDate() ? bruto : bruto - 1)

      acc.size++
      if (vivoMeses >= 1) acc.m1++
      if (vivoMeses >= 3) acc.m3++
      if (vivoMeses >= 6) acc.m6++
      if (vivoMeses >= 12) acc.m12++
      porCoorte.set(chave, acc)
    }

    const cohorts = [...porCoorte.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([cohort, v]) => ({ cohort, size: v.size, m1: v.m1, m3: v.m3, m6: v.m6, m12: v.m12 }))
    const retention_cohort = cohorts.map((c) => {
      const size = Number(c.size)
      const pct = (n: number) => size > 0 ? Math.round((n / size) * 1000) / 10 : 0
      return {
        cohort: c.cohort,
        size,
        m1: pct(c.m1), m3: pct(c.m3), m6: pct(c.m6), m12: pct(c.m12),
      }
    })

    // ────────── Resumo de churn (medias 3m/6m/12m) ──────────
    const tail = (n: number) => seriesEnriched.slice(-n)
    const avgChurn = (arr: typeof seriesEnriched) =>
      arr.length === 0 ? 0 : Math.round((arr.reduce((s, r) => s + r.churn_rate_pct, 0) / arr.length) * 100) / 100
    const churn_resumo = {
      taxa_3m:  avgChurn(tail(3)),
      taxa_6m:  avgChurn(tail(6)),
      taxa_12m: avgChurn(tail(12)),
    }

    success(res, {
      mrr_atual: Math.round(mrr_atual * 100) / 100,
      arr_atual: Math.round(arr_atual * 100) / 100,
      clientes_ativos,
      // O MRR baixo costuma ter uma causa so, e ela e esta: placa instalada e
      // nunca ATIVADA nao e faturada. Sem estes numeros ao lado, o cartao
      // parece defeito em vez de diagnostico.
      clientes_faturaveis: quadro.clientes_faturaveis,
      placas_ativadas: quadro.placas_ativadas,
      placas_montadas_sem_ativacao: quadro.placas_montadas_sem_ativacao,
      arpu: Math.round(arpu * 100) / 100,
      tempo_medio_meses,
      ltv,
      cac_atual,
      payback_meses,
      meses,
      series: seriesEnriched,
      retention_cohort,
      churn_resumo,
    })
  } catch (e) { next(e) }
})
