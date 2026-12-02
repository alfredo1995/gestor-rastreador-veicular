/**
 * Gate de cobranca Asaas — rotas administrativas.
 *
 * O que estas rotas resolvem no dia a dia:
 *   - saber se a credencial esta viva (status/saldo) sem abrir o painel do Asaas
 *   - emitir cobranca de uma fatura que nasceu sem ela
 *   - buscar PIX e boleto na hora de cobrar o cliente
 *   - reconciliar: perguntar ao Asaas o que ele sabe sobre as faturas em
 *     aberto, para o caso de o webhook ter se perdido
 *
 * Regras de negocio ficam em services/billing/asaas-gateway.ts.
 */

import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../../config/database.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'
import { success, errors } from '../../core/response.js'
import { AsaasService } from '../../services/billing/asaas-service.js'
import {
  carregarConfigAsaas, servicoAsaas, emitirCobranca,
  sincronizarCobranca, resolverCustomer,
} from '../../services/billing/asaas-gateway.js'

export const asaasRouter = Router()
asaasRouter.use('/billing/asaas', requireAuth, requireTenant, requireProfile('admin', 'financeiro'))

function tid(req: { auth?: { tenantId: number | null } }): bigint {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return BigInt(req.auth.tenantId)
}

/** Id vindo da URL, validado antes de virar BigInt (que lanca em lixo). */
function idDaRota(valor: string | undefined, rotulo = 'registro'): bigint {
  const n = Number(valor)
  if (!Number.isInteger(n) || n <= 0) throw errors.badRequest(`Id de ${rotulo} inválido.`)
  return BigInt(n)
}

// ────────────────────────────────────────────────────────────
// Status
// ────────────────────────────────────────────────────────────

asaasRouter.get('/billing/asaas/status', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const cfg = await carregarConfigAsaas(tenantId)
    if (!cfg) {
      success(res, {
        configurado: false,
        message: 'Asaas nao configurado. Cadastre a integracao tipo "asaas" em Integracoes.',
        saldo: null, webhook_autenticado: false,
      })
      return
    }

    // Monta o servico a partir da config ja carregada — chamar servicoAsaas
    // aqui repetiria a consulta e ainda exigiria tratar um null impossivel.
    const asaas = new AsaasService(cfg.apiKey, cfg.baseUrl || cfg.sandbox)
    const [saldo, faturas] = await Promise.all([
      asaas.balance(),
      contarFaturas(tenantId),
    ])

    success(res, {
      configurado: true,
      // Vem do servico, nao da config: e a URL efetivamente usada que diz
      // se a cobranca vai para producao ou para o ambiente de testes.
      ambiente: asaas.sandbox ? 'sandbox' : 'producao',
      gateway: asaas.url,
      origem_credencial: cfg.origem,
      saldo: saldo.success ? (saldo.data?.balance ?? saldo.data?.totalBalance ?? null) : null,
      // Credencial pode estar certa e o Asaas fora do ar: quem le precisa
      // distinguir "chave invalida" de "gateway indisponivel".
      saldo_ok: saldo.success,
      saldo_erro: saldo.success ? null : (saldo.error ?? null),
      // A pendencia mais importante desta tela: sem token de webhook a rota
      // publica de pagamento aceita notificacao de qualquer origem.
      webhook_autenticado: cfg.webhookToken != null,
      ...faturas,
    })
  } catch (e) { next(e) }
})

async function contarFaturas(tenantId: bigint) {
  const [comCobranca, semCobranca, pendentes] = await prisma.$transaction([
    prisma.invoices.count({ where: { tenant_id: tenantId, provider: 'asaas', NOT: { provider_id: null } } }),
    prisma.invoices.count({
      where: { tenant_id: tenantId, status: { in: ['pendente', 'atrasado'] }, provider_id: null },
    }),
    prisma.invoices.count({ where: { tenant_id: tenantId, status: { in: ['pendente', 'atrasado'] } } }),
  ])
  return {
    faturas_com_cobranca: comCobranca,
    faturas_sem_cobranca: semCobranca,
    faturas_em_aberto: pendentes,
  }
}

asaasRouter.get('/billing/asaas/balance', async (req, res, next) => {
  try {
    const asaas = await servicoAsaas(tid(req))
    if (!asaas) throw errors.unprocessable('Asaas não configurado para este tenant.')
    const r = await asaas.balance()
    if (!r.success) throw errors.unprocessable('Asaas: ' + (r.error ?? 'erro ao consultar saldo.'))
    success(res, { saldo: r.data?.balance ?? r.data?.totalBalance ?? null })
  } catch (e) { next(e) }
})

// ────────────────────────────────────────────────────────────
// Cobranca de uma fatura
// ────────────────────────────────────────────────────────────

const emitirSchema = z.object({
  billing_type: z.enum(['UNDEFINED', 'BOLETO', 'PIX', 'CREDIT_CARD']).optional(),
  descricao: z.string().max(500).optional(),
})

asaasRouter.post('/billing/asaas/invoices/:id/charge', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const invoiceId = idDaRota(req.params.id, 'fatura')
    const input = emitirSchema.parse(req.body ?? {})

    const existente = await prisma.invoices.findFirst({
      where: { id: invoiceId, tenant_id: tenantId },
      select: { provider: true, provider_id: true },
    })
    if (!existente) throw errors.notFound('Fatura não encontrada.')
    if (existente.provider === 'asaas' && existente.provider_id) {
      throw errors.conflict('Fatura já tem cobrança no Asaas. Use sincronizar ou cancele a cobrança antes.')
    }

    const r = await emitirCobranca(tenantId, invoiceId, {
      ...(input.billing_type ? { billingType: input.billing_type } : {}),
      ...(input.descricao ? { descricao: input.descricao } : {}),
    })
    if (!r.success) throw errors.unprocessable(r.error ?? 'Falha ao emitir cobrança.')
    success(res, r, 'Cobrança emitida no Asaas.')
  } catch (e) { next(e) }
})

asaasRouter.delete('/billing/asaas/invoices/:id/charge', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const invoiceId = idDaRota(req.params.id, 'fatura')

    const invoice = await prisma.invoices.findFirst({
      where: { id: invoiceId, tenant_id: tenantId },
      select: { id: true, provider: true, provider_id: true },
    })
    if (!invoice) throw errors.notFound('Fatura não encontrada.')
    if (invoice.provider !== 'asaas' || !invoice.provider_id) {
      throw errors.unprocessable('Fatura sem cobrança Asaas.')
    }

    const asaas = await servicoAsaas(tenantId)
    if (!asaas) throw errors.unprocessable('Asaas não configurado para este tenant.')

    const r = await asaas.cancelCharge(invoice.provider_id)
    if (!r.success) throw errors.unprocessable('Asaas: ' + (r.error ?? 'falha ao cancelar cobrança.'))

    // A fatura continua existindo no RASTOR — o que se cancela aqui e a
    // cobranca no gateway. Limpar o vinculo permite emitir outra.
    await prisma.invoices.update({
      where: { id: invoice.id },
      data: { provider_id: null, link_boleto: null, qr_code: null, pdf: null, updated_at: new Date() },
    })
    success(res, { invoice_id: Number(invoice.id) }, 'Cobrança cancelada no Asaas.')
  } catch (e) { next(e) }
})

asaasRouter.get('/billing/asaas/invoices/:id/pix', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const invoiceId = idDaRota(req.params.id, 'fatura')

    const invoice = await prisma.invoices.findFirst({
      where: { id: invoiceId, tenant_id: tenantId },
      select: { id: true, provider: true, provider_id: true },
    })
    if (!invoice) throw errors.notFound('Fatura não encontrada.')
    if (invoice.provider !== 'asaas' || !invoice.provider_id) {
      throw errors.unprocessable('Fatura sem cobrança Asaas. Emita a cobrança antes.')
    }

    const asaas = await servicoAsaas(tenantId)
    if (!asaas) throw errors.unprocessable('Asaas não configurado para este tenant.')

    const r = await asaas.getPixQrCode(invoice.provider_id)
    if (!r.success || !r.data) throw errors.unprocessable('Asaas: ' + (r.error ?? 'falha ao obter PIX.'))

    // O payload copia-e-cola fica guardado: e o que a regua de cobranca e o
    // portal mandam para o cliente sem precisar bater no Asaas de novo.
    if (r.data.payload) {
      await prisma.invoices.update({
        where: { id: invoice.id },
        data: { qr_code: r.data.payload, updated_at: new Date() },
      })
    }
    success(res, {
      invoice_id: Number(invoice.id),
      payload: r.data.payload ?? null,
      imagem_base64: r.data.encodedImage ?? null,
      expira_em: r.data.expirationDate ?? null,
    })
  } catch (e) { next(e) }
})

asaasRouter.post('/billing/asaas/invoices/:id/sync', async (req, res, next) => {
  try {
    const r = await sincronizarCobranca(tid(req), idDaRota(req.params.id, 'fatura'))
    if ('error' in r) throw errors.unprocessable(r.error)
    success(res, r, r.mudou ? `Fatura atualizada para ${r.status_novo}.` : 'Fatura já estava em dia com o Asaas.')
  } catch (e) { next(e) }
})

// ────────────────────────────────────────────────────────────
// Reconciliacao em lote
// ────────────────────────────────────────────────────────────

const syncSchema = z.object({
  limite: z.coerce.number().int().min(1).max(200).default(50),
})

/**
 * Reconciliacao: pergunta ao Asaas o estado das faturas em aberto que tem
 * cobranca emitida.
 *
 * Webhook se perde — deploy no ar, URL trocada, rede. Sem esta rota, uma
 * fatura paga no Asaas fica pendente no RASTOR ate alguem notar, e a regua
 * de cobranca continua cobrando quem ja pagou.
 *
 * O teto de 200 e proposital: o Asaas limita requisicoes e cada fatura e uma
 * chamada. O que ficou de fora volta em `restantes`, para que a chamada
 * seguinte continue de onde parou em vez de o corte passar despercebido.
 */
asaasRouter.post('/billing/asaas/sync', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const { limite } = syncSchema.parse(req.body ?? {})

    const emAberto = await prisma.invoices.findMany({
      where: {
        tenant_id: tenantId,
        status: { in: ['pendente', 'atrasado'] },
        provider: 'asaas',
        NOT: { provider_id: null },
      },
      orderBy: { vencimento: 'asc' },
      select: { id: true },
    })

    const alvo = emAberto.slice(0, limite)
    const resultados = []
    for (const inv of alvo) {
      // Sequencial de proposito: o Asaas limita requisicoes por minuto e
      // disparar 200 chamadas de uma vez derruba a conta inteira.
      const r = await sincronizarCobranca(tenantId, inv.id)
      if (!('error' in r)) resultados.push(r)
    }

    const mudaram = resultados.filter((r) => r.mudou)
    success(res, {
      avaliadas: resultados.length,
      atualizadas: mudaram.length,
      restantes: Math.max(0, emAberto.length - alvo.length),
      detalhes: mudaram,
    }, `${mudaram.length} fatura(s) atualizada(s) de ${resultados.length} consultada(s).`)
  } catch (e) { next(e) }
})

// ────────────────────────────────────────────────────────────
// Cliente no gateway
// ────────────────────────────────────────────────────────────

asaasRouter.post('/billing/asaas/clients/:id/customer', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const clientId = idDaRota(req.params.id, 'cliente')

    const asaas = await servicoAsaas(tenantId)
    if (!asaas) throw errors.unprocessable('Asaas não configurado para este tenant.')

    const r = await resolverCustomer(asaas, tenantId, clientId)
    if (!r.customerId) throw errors.unprocessable(r.error ?? 'Falha ao cadastrar cliente no Asaas.')
    success(res, {
      client_id: Number(clientId),
      customer_id: r.customerId,
      criado: r.criado,
    }, r.criado ? 'Cliente cadastrado no Asaas.' : 'Cliente já existia no Asaas.')
  } catch (e) { next(e) }
})
