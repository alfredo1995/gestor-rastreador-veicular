import { Router } from 'express'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { success, errors } from '../../core/response.js'
import { snapshot } from './dashboard.service.js'

export const dashboardRouter = Router()

/**
 * Quem ve o bloco FINANCEIRO do painel inicial.
 *
 * `/dashboard` e a primeira tela de TODO perfil, entao a rota continua aberta
 * a todos. O que nao pode ser aberto a todos e o que vem dentro: receita,
 * despesa e lucro do mes, o faturamento dos ultimos meses, as faturas recentes
 * com nome de cliente e o ranking de vendedores com a comissao de cada um.
 * Ate 16/09/2026 o instalador e o suporte recebiam tudo isso — as mesmas
 * informacoes que `/reports/financial` e `/cashflow` restringem a admin e
 * financeiro. A tela ja trata campo ausente (mostra R$ 0,00 e lista vazia).
 */
const VE_FINANCEIRO = new Set(['admin', 'financeiro'])
const VE_RANKING = new Set(['admin', 'financeiro', 'supervisor'])

type Painel = Awaited<ReturnType<typeof snapshot>>

export function recortarPorPerfil(painel: Painel, perfil: string): Painel {
  const recortado = { ...painel }
  if (!VE_FINANCEIRO.has(perfil)) {
    Object.assign(recortado, {
      receita_mensal: null,
      despesas_mensal: null,
      lucro_mensal: null,
      faturas_atrasadas: null,
      faturamento_por_mes: [],
      faturas_recentes: [],
    })
  }
  if (!VE_RANKING.has(perfil)) {
    Object.assign(recortado, {
      ranking_vendedores: [],
      meta_total: null,
      resultado_total: null,
      meta_atingida_percent: null,
    })
  }
  return recortado
}

dashboardRouter.get('/dashboard', requireAuth, requireTenant, async (req, res, next) => {
  try {
    if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
    const data = await snapshot(req.auth.tenantId)
    success(res, recortarPorPerfil(data, req.auth.perfil))
  } catch (err) {
    next(err)
  }
})
