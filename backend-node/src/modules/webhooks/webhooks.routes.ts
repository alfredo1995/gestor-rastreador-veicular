import { Router, type Response } from 'express'
import crypto from 'node:crypto'
import { prisma } from '../../config/database.js'
import { success } from '../../core/response.js'
import { logger } from '../../utils/logger.js'
import { env } from '../../config/env.js'
import { maybeDecrypt, constantTimeEquals } from '../../core/crypto.js'
import { limitarRotaPublica, LIMITES } from '../../middleware/public-rate-limit.js'
import { registrarPagamento } from '../../services/billing/asaas-gateway.js'
import type { AsaasInvoice } from '../../services/billing/asaas-service.js'
import { aplicarEventoWebhook } from '../../services/fiscal/nfse-service.js'
import { processarWebhookDeGateway } from './webhook-de-gateway.js'
import { ehGatewayConhecido, gatewayDaEmpresa } from '../../services/billing/registro.js'
import { aplicarEstadoDoGateway } from '../cobrancas/baixa-pelo-gateway.js'
import { reativarAposPagamento } from '../dunning/dunning.reativacao.js'

/**
 * Webhooks PUBLICOS (sem JWT) — chamados por Asaas/MercadoPago/PayTrackMax.
 * Detecta o provedor pelo formato do payload e atualiza invoice.status.
 *
 * ATENCAO — esta rota move dinheiro no sistema: um POST aceito marca fatura
 * como paga, o que tira o cliente da regua de cobranca e pode desbloquear
 * rastreador. Duas defesas foram acrescentadas:
 *
 *   1. AUTENTICACAO, para os TRES provedores. Cada empresa cadastra o token
 *      do webhook em `tenant_integrations` (tipo do provedor, campo
 *      `api_secret`, cifrado); a notificacao so e aceita se o header conferir,
 *      comparado em tempo constante. **Sem token cadastrado, recusa** — antes
 *      o Asaas deixava passar e os outros dois nao conferiam nada. A
 *      escapatoria e `WEBHOOK_PAGAMENTO_SEM_TOKEN`, para quem precisa de tempo
 *      para cadastrar, e ela avisa no log a cada chamada.
 *
 *   1b. RATE LIMIT. Sem freio, o `provider_id` e enumeravel a partir da
 *      internet e cada tentativa consulta `invoices`.
 *
 *   2. IDEMPOTENCIA. O Asaas reenvia a notificacao ate receber 200. O
 *      pagamento e gravado com chave unica (provider, provider_id), entao a
 *      reentrega nao vira um segundo pagamento da mesma fatura.
 *
 * A resposta e sempre 200 quando o payload e legitimo mas nao casa com
 * nenhuma fatura: devolver erro faria o Asaas reenviar para sempre uma
 * notificacao que nunca vai ser processada.
 */

export const webhooksRouter = Router()

// Rota publica que MOVE DINHEIRO no sistema. Sem freio, o `provider_id` e
// enumeravel a partir da internet, e cada tentativa consulta `invoices`.
webhooksRouter.use('/webhooks', limitarRotaPublica(LIMITES.webhookPagamento))

/**
 * O token que o provedor manda — para quem manda o SEGREDO no header.
 *
 * `x-signature` saiu desta lista em 23/08/2026. Ele e do Mercado Pago e nao e
 * token: e uma assinatura derivada do segredo (`ts=...,v1=...`). Enquanto
 * esteve aqui, era comparado byte a byte com o segredo cadastrado e nunca
 * podia bater — ver `assinaturaMercadoPagoConfere`. Deixa-lo tambem permitia
 * que um webhook de OUTRO provedor mandasse `x-signature` e fosse conferido
 * pelo caminho errado.
 */
function tokenDoHeader(req: { headers: Record<string, unknown> }): string | null {
  for (const h of ['asaas-access-token', 'x-webhook-token']) {
    const v = req.headers[h]
    if (typeof v === 'string' && v.trim()) return v.trim()
  }
  return null
}

/** Resposta unica para notificacao nao autorizada, com registro. */
function recusar(res: Response, provedor: string, ip?: string): void {
  logger.warn({ evento: 'webhook_negado', provedor, ip }, 'notificacao de pagamento recusada')
  res.status(401).json({ success: false, message: 'Notificação não autorizada.' })
}

const ASAAS_STATUS_MAP: Record<string, string> = {
  PAYMENT_RECEIVED: 'pago',
  PAYMENT_CONFIRMED: 'pago',
  PAYMENT_RECEIVED_IN_CASH: 'pago',
  // `pendente`, e nao `atrasado`: a fatura nao grava atraso, ela o calcula pelo
  // vencimento. Gravado, tirava a fatura da tela de Faturas e da regua. Ver
  // services/billing/status-da-fatura.ts.
  PAYMENT_OVERDUE: 'pendente',
  PAYMENT_DELETED: 'cancelado',
  PAYMENT_REFUNDED: 'cancelado',
  PAYMENT_CHARGEBACK_REQUESTED: 'cancelado',
}

/** Eventos que representam dinheiro efetivamente recebido. */
const ASAAS_EVENTOS_PAGOS = new Set([
  'PAYMENT_RECEIVED', 'PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED_IN_CASH',
])

const PAYTRACKMAX_STATUS_MAP: Record<string, string> = {
  paid: 'pago',
  approved: 'pago',
  overdue: 'pendente', // ver PAYMENT_OVERDUE acima
  cancelled: 'cancelado',
  refunded: 'cancelado',
}

/**
 * Webhook de gateway, por contrato — Efi, Cora, Inter e quem vier depois.
 *
 * Rota separada de `/webhooks/payments` de proposito: aquela detecta o
 * provedor pelo FORMATO do corpo, e a Cora manda o corpo VAZIO. Nao ha como
 * distinguir "Cora" de "requisicao malformada" olhando um POST sem conteudo.
 *
 * O tenant vai na URL porque o corpo nao diz de quem e a credencial — e na
 * Efi o que chega e um token opaco, que so vira id de cobranca depois de uma
 * chamada autenticada. Ver `webhook-de-gateway.ts` para por que isso nao
 * enfraquece a seguranca: nada e aceito sem consultar o gateway.
 */
webhooksRouter.post('/webhooks/cobranca/:gateway/:tenantId', async (req, res, next) => {
  try {
    const chave = String(req.params.gateway ?? '')
    const tenantId = String(req.params.tenantId ?? '')

    if (!ehGatewayConhecido(chave) || !/^\d+$/.test(tenantId)) {
      logger.warn(
        { evento: 'webhook_gateway_invalido', gateway: chave, tenant: tenantId, ip: req.ip },
        'notificacao de gateway com endereco invalido'
      )
      // 404 e nao 400: endereco inexistente. Um gateway que receba 400 tende a
      // reenviar; 404 costuma desligar a reentrega, que e o desejado aqui.
      res.status(404).json({ success: false, message: 'Endereço de webhook desconhecido.' })
      return
    }

    const r = await processarWebhookDeGateway(
      chave,
      BigInt(tenantId),
      (req.body ?? {}) as Record<string, unknown>,
      req.headers as Record<string, unknown>
    )

    if (!r.autorizado) { recusar(res, chave, req.ip); return }
    success(res, { tratado: r.tratado, motivo: r.motivo ?? null }, 'Webhook processado.')
  } catch (e) { next(e) }
})

webhooksRouter.post('/webhooks/payments', async (req, res, next) => {
  try {
    const payload = (req.body ?? {}) as Record<string, unknown>
    const event = payload.event as string | undefined
    const action = payload.action as string | undefined
    const provider = (payload.provider as string | undefined) ?? (req.headers['x-provider'] as string | undefined)

    if (event && event.startsWith('PAYMENT')) {
      const r = await handleAsaas(payload, event, tokenDoHeader(req), req.ip)
      if (!r.autorizado) { recusar(res, 'asaas', req.ip); return }
      success(res, null, 'Webhook Asaas processado.')
      return
    }
    // INVOICE_* sao os eventos de nota fiscal. Chegam pela mesma URL dos
    // eventos de cobranca, com o objeto `invoice` no lugar de `payment`.
    //
    // ─── Por que agora confere o token (16/09/2026) ───────────────────
    // Ate esta data este ramo nao conferia nada, com o argumento de que nota
    // fiscal "nao muda dinheiro". Mas o evento REESCREVE a nota: status, numero,
    // codigo de verificacao, links de PDF/XML e motivo de cancelamento. Com o
    // `provider_id` de uma nota real — que aparece no PDF e no e-mail do
    // cliente — um POST forjado marcava nota autorizada como cancelada, ou
    // trocava o link do PDF por outro. O Asaas manda o MESMO
    // `asaas-access-token` em todos os eventos do webhook, entao a regra passa
    // a ser a do pagamento: sem token certo da empresa dona da nota, recusa.
    if (event && event.startsWith('INVOICE')) {
      const nf = payload.invoice as Record<string, unknown> | undefined
      const r = await handleNotaFiscalAsaas(nf, tokenDoHeader(req), req.ip)
      if (!r.autorizado) { recusar(res, 'asaas-nfse', req.ip); return }
      logger.info(
        { evento: 'webhook_nfse', event, provider_id: nf?.id ?? null, atualizada: r.atualizada },
        'evento de nota fiscal recebido'
      )
      success(res, null, 'Webhook de nota fiscal processado.')
      return
    }

    const data = payload.data as Record<string, unknown> | undefined
    if (action && data && data.id) {
      // Cabecalhos crus: o Mercado Pago prova por ASSINATURA, e nao por token,
      // entao `tokenDoHeader` (que devolve o valor bruto) nao serve aqui.
      const cabecalho = (n: string): string | null => {
        const v = req.headers[n]
        return typeof v === 'string' && v.trim() ? v.trim() : null
      }
      const r = await handleMercadoPago(
        action,
        String(data.id),
        { xSignature: cabecalho('x-signature'), xRequestId: cabecalho('x-request-id') },
        req.ip
      )
      if (!r.autorizado) { recusar(res, 'mercadopago', req.ip); return }
      success(res, null, 'Webhook MercadoPago processado.')
      return
    }
    if (provider === 'paytrackmax') {
      const r = await handlePayTrackMax(payload, tokenDoHeader(req), req.ip)
      if (!r.autorizado) { recusar(res, 'paytrackmax', req.ip); return }
      success(res, null, 'Webhook PayTrackMax processado.')
      return
    }

    success(res, null, 'Webhook recebido.')
  } catch (e) { next(e) }
})

/**
 * Token de webhook que a empresa cadastrou para um provedor.
 *
 * Fica em `tenant_integrations` (tipo = nome do provedor, campo `api_secret`),
 * cifrado. E o mesmo lugar de onde o Asaas ja lia o seu — os outros dois
 * provedores passaram a usar a mesma convencao em vez de nao conferir nada.
 */
async function tokenDoWebhook(tenantId: bigint, provedor: string): Promise<string | null> {
  const integ = await prisma.tenant_integrations.findFirst({
    where: { tenant_id: tenantId, tipo: provedor, status: 'ativo' },
    select: { api_secret: true },
  })
  if (!integ?.api_secret) return null
  const valor = maybeDecrypt(integ.api_secret, env.APP_KEY)
  return valor.trim() || null
}

/**
 * Decide se uma notificacao pode agir sobre a fatura.
 *
 * Regra: **sem token cadastrado, a notificacao e recusada.** Antes, MercadoPago
 * e PayTrackMax nao conferiam absolutamente nada — um `POST` com o
 * `provider_id` certo marcava fatura como paga sem pagamento nenhum, tirava o
 * cliente da regua de cobranca e podia desbloquear rastreador. O Asaas
 * conferia, mas deixava passar quando o tenant nao tinha cadastrado token
 * ("fail open"), o que dava no mesmo para quem nao configurou.
 *
 * A escapatoria `WEBHOOK_PAGAMENTO_SEM_TOKEN=true` existe para quem ja estava
 * em producao recebendo notificacao sem token e precisa de tempo para
 * cadastrar — e nao para ficar ligada. Ela registra aviso em toda chamada.
 */
async function notificacaoAutorizada(
  tenantId: bigint,
  provedor: string,
  /**
   * Como conferir, dado o segredo cadastrado pela empresa.
   *
   * E funcao, e nao o token recebido, porque os provedores nao provam a mesma
   * coisa: Asaas e PayTrackMax mandam o SEGREDO no header, enquanto o Mercado
   * Pago manda uma ASSINATURA derivada dele. Comparar os dois do mesmo jeito
   * foi exatamente o defeito corrigido em 23/08/2026 — ver
   * `assinaturaMercadoPagoConfere`.
   */
  conferir: (segredoEsperado: string) => boolean,
  ip?: string
): Promise<boolean> {
  const esperado = await tokenDoWebhook(tenantId, provedor)

  if (!esperado) {
    if (env.WEBHOOK_PAGAMENTO_SEM_TOKEN) {
      logger.warn(
        { evento: 'webhook_sem_token', provedor, tenant_id: String(tenantId), ip },
        'notificacao de pagamento aceita SEM autenticacao — cadastre api_secret na integracao'
      )
      return true
    }
    logger.warn(
      { evento: 'webhook_sem_token_recusado', provedor, tenant_id: String(tenantId), ip },
      'notificacao de pagamento recusada: a empresa nao cadastrou o token do webhook'
    )
    return false
  }

  return conferir(esperado)
}

/**
 * Comparacao em tempo constante — evita descobrir o token byte a byte.
 * Era uma copia local de `constantTimeEquals`; o webhook do bot precisava da
 * mesma coisa e ganharia a terceira copia.
 */
const tokensConferem = constantTimeEquals

/**
 * A assinatura do Mercado Pago — que NAO e um token compartilhado.
 *
 * ─── O defeito que isto corrige (23/08/2026) ──────────────────────────
 *
 * O header `x-signature` do Mercado Pago vale algo como
 * `ts=1704908010,v1=618c8534...`. Ate esta data ele era lido por
 * `tokenDoHeader` e comparado, byte a byte, com o segredo cadastrado pela
 * empresa. **Nunca poderia bater**: um e a assinatura, o outro e a chave que a
 * gera. O resultado era o pior dos dois mundos — com segredo cadastrado, todo
 * webhook legitimo do Mercado Pago era RECUSADO; sem segredo, e com
 * `WEBHOOK_PAGAMENTO_SEM_TOKEN` ligada, qualquer POST era aceito sem
 * conferencia nenhuma.
 *
 * ─── Como o Mercado Pago manda provar ─────────────────────────────────
 *
 * Monta-se o manifesto `id:<data.id>;request-id:<x-request-id>;ts:<ts>;`,
 * calcula-se HMAC-SHA256 dele com o segredo, e o resultado tem de ser igual a
 * `v1`.
 *
 * **`data.id` vai em MINUSCULAS.** A documentacao avisa que ele pode chegar
 * com maiusculas, e o calculo do Mercado Pago usa a forma minuscula — quem
 * esquece isso ve a conferencia falhar SEMPRE, com sintoma de "segredo
 * errado", e troca a credencial sem resolver.
 */
export function assinaturaMercadoPagoConfere(
  segredo: string,
  xSignature: string | null,
  xRequestId: string | null,
  dataId: string
): boolean {
  if (!xSignature) return false

  // `ts=...,v1=...` — em qualquer ordem, com espacos tolerados.
  const partes = new Map<string, string>()
  for (const item of xSignature.split(',')) {
    const idx = item.indexOf('=')
    if (idx > 0) partes.set(item.slice(0, idx).trim(), item.slice(idx + 1).trim())
  }

  const ts = partes.get('ts')
  const v1 = partes.get('v1')
  if (!ts || !v1) return false

  const manifesto = `id:${dataId.toLowerCase()};request-id:${xRequestId ?? ''};ts:${ts};`
  const calculado = crypto.createHmac('sha256', segredo).update(manifesto).digest('hex')

  return tokensConferem(calculado, v1)
}

async function handleAsaas(
  payload: Record<string, unknown>,
  event: string,
  tokenRecebido: string | null,
  ip?: string
): Promise<{ autorizado: boolean }> {
  const payment = payload.payment as Record<string, unknown> | undefined
  const providerId = payment?.id ? String(payment.id) : null
  if (!providerId) return { autorizado: true }

  const inv = await prisma.invoices.findFirst({
    where: { provider: 'asaas', provider_id: providerId },
    select: { id: true, tenant_id: true, status: true, valor: true },
  })
  // Fatura desconhecida: nada a fazer e nada a proteger. Responder OK evita
  // reentrega infinita de uma notificacao que nunca vai casar.
  if (!inv) return { autorizado: true }

  const confereToken = (esperado: string) => !!tokenRecebido && tokensConferem(esperado, tokenRecebido)
  if (!(await notificacaoAutorizada(inv.tenant_id, 'asaas', confereToken, ip))) {
    return { autorizado: false }
  }

  const newStatus = ASAAS_STATUS_MAP[event]
  if (!newStatus) return { autorizado: true }

  if (newStatus !== inv.status) {
    await prisma.invoices.update({
      where: { id: inv.id }, data: { status: newStatus, updated_at: new Date() },
    })
  }

  if (ASAAS_EVENTOS_PAGOS.has(event)) {
    await registrarPagamento({
      tenantId: inv.tenant_id,
      invoiceId: inv.id,
      valor: Number(payment?.value ?? inv.valor),
      metodo: typeof payment?.billingType === 'string' ? payment.billingType : null,
      providerId,
      dataPagamento: dataDoPagamento(payment),
    })
    await reativarAposPagamento(inv.tenant_id, inv.id)
  }

  return { autorizado: true }
}

/**
 * Evento de nota fiscal do Asaas, com a mesma autenticacao do pagamento.
 *
 * A empresa dona da nota sai do BANCO (pelo id do provedor), nunca do corpo:
 * o corpo e justamente o que um atacante controla. Nota desconhecida responde
 * 200 sem agir, pelo mesmo motivo da fatura desconhecida — erro faria o Asaas
 * reenviar para sempre um evento que nunca vai casar.
 */
async function handleNotaFiscalAsaas(
  nf: Record<string, unknown> | undefined,
  tokenRecebido: string | null,
  ip?: string
): Promise<{ autorizado: boolean; atualizada: boolean }> {
  const providerId = nf?.id ? String(nf.id) : null
  if (!providerId) return { autorizado: true, atualizada: false }

  const nota = await prisma.fiscal_notes.findFirst({
    where: { provider: 'asaas', provider_id: providerId },
    select: { tenant_id: true },
  })
  if (!nota) return { autorizado: true, atualizada: false }

  const confereToken = (esperado: string) => !!tokenRecebido && tokensConferem(esperado, tokenRecebido)
  if (!(await notificacaoAutorizada(nota.tenant_id, 'asaas', confereToken, ip))) {
    return { autorizado: false, atualizada: false }
  }

  const r = await aplicarEventoWebhook(nf as unknown as AsaasInvoice)
  return { autorizado: true, atualizada: r.atualizada }
}

function dataDoPagamento(payment: Record<string, unknown> | undefined): Date {
  const bruta = payment?.clientPaymentDate ?? payment?.paymentDate
  if (typeof bruta === 'string') {
    const d = new Date(bruta)
    if (!isNaN(d.getTime())) return d
  }
  return new Date()
}

async function handleMercadoPago(
  action: string,
  providerId: string,
  /** `x-signature` e `x-request-id` crus — a assinatura precisa dos dois. */
  assinatura: { xSignature: string | null; xRequestId: string | null },
  ip?: string
): Promise<{ autorizado: boolean }> {
  const inv = await prisma.invoices.findFirst({
    where: { provider: 'mercadopago', provider_id: providerId },
    select: { id: true, tenant_id: true, status: true, valor: true, client_id: true },
  })
  // Fatura desconhecida: nada a fazer e nada a proteger.
  if (!inv) return { autorizado: true }

  const confere = (segredo: string): boolean =>
    assinaturaMercadoPagoConfere(segredo, assinatura.xSignature, assinatura.xRequestId, providerId)

  if (!(await notificacaoAutorizada(inv.tenant_id, 'mercadopago', confere, ip))) {
    return { autorizado: false }
  }

  if (action === 'payment.updated' || action === 'payment.created') {
    // O Mercado Pago avisa que o pagamento MUDOU, nao que foi aprovado.
    //
    // Ate 17/09/2026 este ramo gravava `status: 'pago'` para qualquer um dos
    // dois eventos. `payment.created` sai no instante em que o PIX e GERADO:
    // toda cobranca emitida virava paga no mesmo segundo, saia da regua e
    // desbloqueava o cliente — sem um centavo recebido. A assinatura HMAC
    // conferida acima nao protege disso: o evento e legitimo, so nao diz
    // "pago". O webhook por gateway (`webhook-de-gateway.ts`) sempre consultou;
    // este caminho antigo passa a consultar tambem, e a baixa e a mesma.
    const { gateway } = await gatewayDaEmpresa(inv.tenant_id, 'mercadopago')
    if (!gateway) return { autorizado: true }
    const r = await gateway.consultarCobranca(providerId)
    if (!r.ok) {
      logger.warn(
        { evento: 'webhook_mp_sem_consulta', invoice_id: String(inv.id), erro: r.erro },
        'notificacao do Mercado Pago nao pode ser conferida — fatura nao alterada'
      )
      return { autorizado: true }
    }
    await aplicarEstadoDoGateway(inv.tenant_id, inv, 'mercadopago', {
      chargeId: providerId,
      status: r.dados.status,
      valorPago: r.dados.status === 'pago' ? r.dados.valor : null,
      pagoEm: r.dados.pagoEm,
    })
  }
  return { autorizado: true }
}

async function handlePayTrackMax(
  payload: Record<string, unknown>,
  tokenRecebido: string | null,
  ip?: string
): Promise<{ autorizado: boolean }> {
  const status = String(payload.status ?? '')
  const providerId = (payload.payment_id ?? payload.id) ? String(payload.payment_id ?? payload.id) : null
  if (!providerId) return { autorizado: true }

  const inv = await prisma.invoices.findFirst({
    where: { provider: 'paytrackmax', provider_id: providerId },
    select: { id: true, tenant_id: true },
  })
  if (!inv) return { autorizado: true }

  const confereToken = (esperado: string) => !!tokenRecebido && tokensConferem(esperado, tokenRecebido)
  if (!(await notificacaoAutorizada(inv.tenant_id, 'paytrackmax', confereToken, ip))) {
    return { autorizado: false }
  }

  const newStatus = PAYTRACKMAX_STATUS_MAP[status]
  if (newStatus) {
    await prisma.invoices.update({
      where: { id: inv.id }, data: { status: newStatus, updated_at: new Date() },
    })
    if (newStatus === 'pago') await reativarAposPagamento(inv.tenant_id, inv.id)
  }
  return { autorizado: true }
}
