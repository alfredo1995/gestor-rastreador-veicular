import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../../config/database.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'
import { success, errors } from '../../core/response.js'

export const cashflowRouter = Router()
cashflowRouter.use('/cashflow', requireAuth, requireTenant, requireProfile('admin', 'financeiro'))

const querySchema = z.object({
  mes: z.string().regex(/^\d{4}-\d{2}$/).optional(),
  data_de: z.string().optional(),
  data_ate: z.string().optional(),
})

cashflowRouter.get('/cashflow', async (req, res, next) => {
  try {
    if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
    const tid = BigInt(req.auth.tenantId)
    const params = querySchema.parse(req.query)

    const today = new Date()
    const mesPad = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`
    const mes = params.mes ?? mesPad
    const parts = mes.split('-').map(Number)
    const yy = parts[0] ?? today.getFullYear()
    const mm = parts[1] ?? today.getMonth() + 1

    const dataDe = params.data_de ?? `${mes}-01`
    const lastDay = new Date(yy, mm, 0).getDate()
    const dataAte = params.data_ate ?? `${mes}-${String(lastDay).padStart(2, '0')}`

    const startDt = new Date(`${dataDe}T00:00:00`)
    const endDt = new Date(`${dataAte}T23:59:59.999`)
    const dataDeDate = new Date(`${dataDe}T00:00:00`)
    const dataAteDate = new Date(`${dataAte}T23:59:59.999`)

    // Receitas: faturas pagas NO periodo — pela data do PAGAMENTO.
    //
    // Ate 17/09/2026 o filtro era `updated_at`: qualquer edicao numa fatura
    // paga (uma observacao, a nota fiscal chegando) movia a receita de mes, e
    // um estorno a apagava do mes em que o dinheiro entrou. `data_pagamento` e
    // gravada por todas as baixas desde hoje; `updated_at` fica de reserva para
    // as faturas antigas, que nao a tem.
    const receitas = await prisma.$queryRaw`
      SELECT id, client_id, valor, COALESCE(data_pagamento, vencimento) AS data, 'fatura' AS origem,
             CONCAT('Fatura #', id) AS descricao
      FROM invoices
      WHERE tenant_id = ${tid} AND status = 'pago'
        AND COALESCE(data_pagamento, updated_at) BETWEEN ${startDt} AND ${endDt}
      ORDER BY COALESCE(data_pagamento, updated_at)
    `

    const despesas = await prisma.$queryRaw`
      SELECT id, descricao, categoria AS origem, valor, data
      FROM expenses
      WHERE tenant_id = ${tid} AND status = 'pago'
        AND data BETWEEN ${dataDeDate} AND ${dataAteDate}
      ORDER BY data
    `

    const totalReceitas = (receitas as Array<{ valor: unknown }>).reduce((s, r) => s + Number(r.valor ?? 0), 0)
    const totalDespesas = (despesas as Array<{ valor: unknown }>).reduce((s, d) => s + Number(d.valor ?? 0), 0)

    // `status = 'pago'`, igual ao total de despesas logo acima. Com
    // `!= 'cancelado'` a soma por categoria incluia conta a PAGAR, e nao
    // fechava com o total do periodo — a primeira coisa que alguem confere
    // quando desconfia do numero (17/09/2026).
    const despesasPorCategoria = await prisma.$queryRaw`
      SELECT categoria, COUNT(*) AS qtd, COALESCE(SUM(valor), 0) AS total
      FROM expenses
      WHERE tenant_id = ${tid} AND status = 'pago'
        AND data BETWEEN ${dataDeDate} AND ${dataAteDate}
      GROUP BY categoria
      ORDER BY total DESC
    `

    success(res, {
      periodo: { de: dataDe, ate: dataAte },
      receitas: Math.round(totalReceitas * 100) / 100,
      despesas: Math.round(totalDespesas * 100) / 100,
      saldo: Math.round((totalReceitas - totalDespesas) * 100) / 100,
      despesas_por_categoria: despesasPorCategoria,
      movimentacoes: { receitas, despesas },
    })
  } catch (err) {
    next(err)
  }
})
