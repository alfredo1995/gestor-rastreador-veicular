/**
 * Gateway de SMS — rotas administrativas.
 *
 * O envio em si vive em services/sms/sms-service.ts; aqui ficam a validacao
 * de entrada, o escopo por tenant e a leitura do historico local.
 *
 * O historico local (sms_queue) e o do gateway sao coisas diferentes e as
 * duas aparecem: sms_queue sabe a qual cliente/fatura a mensagem se refere,
 * o gateway sabe o que a operadora respondeu.
 */

import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../../config/database.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'
import { success, paginated, errors } from '../../core/response.js'
import {
  getSmsService, loadSmsConfig, enviarSms,
  normalizarNumero, normalizarTexto, numeroValido, numerosComFalha,
  SMS_MAX_CARACTERES, SMS_MAX_DESTINATARIOS,
} from '../../services/sms/sms-service.js'

export const smsRouter = Router()
smsRouter.use('/sms', requireAuth, requireTenant, requireProfile('admin', 'financeiro', 'suporte'))

function tid(req: { auth?: { tenantId: number | null } }): bigint {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return BigInt(req.auth.tenantId)
}

// ────────────────────────────────────────────────────────────
// Status e saldo
// ────────────────────────────────────────────────────────────

// GET /sms/status — configurado? saldo? quanto ja saiu?
smsRouter.get('/sms/status', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const cfg = await loadSmsConfig(tenantId)
    if (!cfg) {
      success(res, {
        configurado: false,
        message: 'SMS nao configurado. Cadastre a integracao tipo "sms" em Integracoes.',
        creditos: null,
        enviados: 0,
        falhas: 0,
      })
      return
    }

    const svc = await getSmsService(tenantId)
    const [saldo, enviados, falhas] = await Promise.all([
      svc!.balance(),
      prisma.sms_queue.count({ where: { tenant_id: tenantId, status: 'enviado' } }),
      prisma.sms_queue.count({ where: { tenant_id: tenantId, status: 'falha' } }),
    ])

    success(res, {
      configurado: true,
      gateway: cfg.baseUrl,
      remetente: cfg.remetente,
      creditos: saldo.credits,
      // Saldo indisponivel nao invalida a configuracao: o token pode estar
      // certo e o gateway fora do ar. Quem le precisa distinguir os dois.
      saldo_ok: saldo.success,
      saldo_erro: saldo.success ? null : (saldo.error ?? null),
      enviados,
      falhas,
      limite_caracteres: SMS_MAX_CARACTERES,
    })
  } catch (e) { next(e) }
})

// `GET /sms/balance` foi REMOVIDA em 25/08/2026.
//
// Ela devolvia `{ creditos }` e nada mais — exatamente o que `/sms/status`
// (acima) ja devolve, porque aquele tambem chama `svc.balance()`. Duas rotas
// para a mesma pergunta significam duas chances de responderem diferente, e a
// tela de SMS sempre usou a de cima. Achada pela guarda de contrato de rotas,
// que a acusou por nao ter tela — e a resposta certa aqui era apagar, nao
// construir tela.

// ────────────────────────────────────────────────────────────
// Envio
// ────────────────────────────────────────────────────────────

const sendSchema = z.object({
  numero: z.string().min(1),
  mensagem: z.string().min(1),
  client_id: z.coerce.number().int().positive().optional().nullable(),
  invoice_id: z.coerce.number().int().positive().optional().nullable(),
  cliente_nome: z.string().optional().nullable(),
})

// POST /sms/send
smsRouter.post('/sms/send', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const input = sendSchema.parse(req.body)

    if (!numeroValido(input.numero)) throw errors.unprocessable('Número de telefone inválido.')

    // client_id/invoice_id vem do painel: conferir o dono antes de gravar,
    // senao a linha de SMS vira um jeito de apontar para registro alheio.
    if (input.client_id) {
      const c = await prisma.clients.findFirst({
        where: { id: BigInt(input.client_id), tenant_id: tenantId }, select: { id: true },
      })
      if (!c) throw errors.notFound('Cliente não encontrado.')
    }
    if (input.invoice_id) {
      const f = await prisma.invoices.findFirst({
        where: { id: BigInt(input.invoice_id), tenant_id: tenantId }, select: { id: true },
      })
      if (!f) throw errors.notFound('Fatura não encontrada.')
    }

    const r = await enviarSms(tenantId, input.numero, input.mensagem, {
      clientId: input.client_id ? BigInt(input.client_id) : null,
      invoiceId: input.invoice_id ? BigInt(input.invoice_id) : null,
      clienteNome: input.cliente_nome ?? null,
    })

    if (!r.success) throw errors.unprocessable('Falha no envio: ' + (r.error ?? 'erro desconhecido'))

    success(res, {
      id: r.queueId,
      numero: r.numero,
      texto: r.texto,
      provider_id: r.id ?? null,
      mt_id: r.mtId ?? null,
      truncada: r.texto.endsWith('...') && r.texto.length === SMS_MAX_CARACTERES,
    }, 'SMS enviado.')
  } catch (e) { next(e) }
})

const bulkSchema = z.object({
  numeros: z.array(z.string().min(1)).min(1).max(SMS_MAX_DESTINATARIOS),
  mensagem: z.string().min(1),
})

// POST /sms/send-bulk — uma chamada ao gateway para ate 1000 numeros
// So admin: ate 1000 numeros digitados, pagos com o credito da empresa. O
// envio em massa por WhatsApp (`/whatsapp/massa`) ja era so do admin; ate
// 16/09/2026 o SMS em massa ficava aberto a financeiro e suporte.
smsRouter.post('/sms/send-bulk', requireProfile('admin'), async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const input = bulkSchema.parse(req.body)

    const svc = await getSmsService(tenantId)
    if (!svc) throw errors.unprocessable('SMS não configurado para este tenant.')

    const texto = normalizarTexto(input.mensagem)
    if (!texto) throw errors.unprocessable('Mensagem vazia.')

    // Numeros repetidos custariam credito duas vezes pela mesma mensagem.
    const validos = [...new Set(input.numeros.map(normalizarNumero).filter(numeroValido))]
    const invalidos = input.numeros.length - validos.length
    if (validos.length === 0) throw errors.unprocessable('Nenhum número válido na lista.')

    const r = await svc.sendBulk(validos, texto)
    if (!r.success) throw errors.unprocessable('Falha no envio em lote: ' + (r.error ?? 'erro desconhecido'))

    // Registro local: sem isso o envio em massa sumiria do historico do
    // painel. O gateway devolve totais do lote, nao um id por numero — os
    // numeros que aparecem em `errors` entram como falha e o resto como
    // enviado. Quando ha falha que o gateway nao atribui a nenhum numero,
    // `nao_atribuidas` avisa que a contagem local ficou otimista.
    const comFalha = numerosComFalha(r.errors)
    const naoAtribuidas = Math.max(0, r.failed - validos.filter((n) => comFalha.has(n)).length)

    const agora = new Date()
    await prisma.sms_queue.createMany({
      data: validos.map((numero) => ({
        tenant_id: tenantId,
        numero,
        texto,
        status: comFalha.has(numero) ? 'falha' : 'enviado',
        erro: comFalha.has(numero) ? 'Recusado pelo gateway no envio em lote.' : null,
        enviado_em: comFalha.has(numero) ? null : agora,
        created_at: agora,
        updated_at: agora,
      })),
    })

    success(res, {
      enviados: r.sent,
      falhas: r.failed,
      falhas_nao_atribuidas: naoAtribuidas,
      descartados_invalidos: invalidos,
      erros: r.errors,
      texto,
    }, `Lote processado: ${r.sent} enviado(s).`)
  } catch (e) { next(e) }
})

// ────────────────────────────────────────────────────────────
// Historico e entrega
// ────────────────────────────────────────────────────────────

const historySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(['pendente', 'enviado', 'falha']).optional(),
})

// GET /sms/history — historico local (sabe cliente e fatura)
smsRouter.get('/sms/history', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const params = historySchema.parse(req.query)
    const where = {
      tenant_id: tenantId,
      ...(params.status ? { status: params.status } : {}),
    }

    const [total, items] = await prisma.$transaction([
      prisma.sms_queue.count({ where }),
      prisma.sms_queue.findMany({
        where,
        orderBy: { created_at: 'desc' },
        skip: (params.page - 1) * params.per_page,
        take: params.per_page,
      }),
    ])
    paginated(res, items, total, params.page, params.per_page)
  } catch (e) { next(e) }
})

// GET /sms/gateway-history — o que o proprio gateway registrou
smsRouter.get('/sms/gateway-history', async (req, res, next) => {
  try {
    const svc = await getSmsService(tid(req))
    if (!svc) throw errors.unprocessable('SMS não configurado para este tenant.')
    const limit = Math.min(Number(req.query.limit ?? 20) || 20, 100)
    const offset = Math.max(Number(req.query.offset ?? 0) || 0, 0)
    const r = await svc.history(limit, offset)
    if (!r.success) throw errors.unprocessable('Gateway de SMS: ' + (r.error ?? 'erro ao ler histórico.'))
    success(res, { items: r.items, total: r.total, limit, offset })
  } catch (e) { next(e) }
})

// GET /sms/:id/delivery — consulta a entrega e atualiza a linha local
smsRouter.get('/sms/:id/delivery', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const id = BigInt(Number(req.params.id))
    const linha = await prisma.sms_queue.findFirst({ where: { id, tenant_id: tenantId } })
    if (!linha) throw errors.notFound('SMS não encontrado.')
    if (!linha.provider_id) throw errors.unprocessable('Este envio não tem id do gateway para consultar.')

    const svc = await getSmsService(tenantId)
    if (!svc) throw errors.unprocessable('SMS não configurado para este tenant.')

    const r = await svc.deliveryStatus(linha.provider_id)
    if (!r.success || !r.data) throw errors.unprocessable('Gateway de SMS: ' + (r.error ?? 'erro ao consultar entrega.'))

    const atualizada = await prisma.sms_queue.update({
      where: { id: linha.id },
      data: {
        entrega_status: r.data.deliveryStatus != null ? String(r.data.deliveryStatus) : null,
        operadora: r.data.carrierName ?? null,
        provider_mt_id: r.data.mtId != null ? String(r.data.mtId) : linha.provider_mt_id,
        updated_at: new Date(),
      },
    })

    success(res, { ...atualizada, gateway: r.data })
  } catch (e) { next(e) }
})
