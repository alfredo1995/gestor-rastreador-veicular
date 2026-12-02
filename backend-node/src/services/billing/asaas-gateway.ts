/**
 * Gate de cobranca Asaas — configuracao por tenant e as operacoes que o
 * resto do sistema usa (emitir, sincronizar, cancelar, PIX).
 *
 * Por que existe: antes, o Asaas era chamado de tres lugares com regras
 * diferentes. `invoices.service` lia a credencial de `tenant_integrations`,
 * o portal do cliente lia de `tenants.integ_billing_token`, e o webhook nao
 * lia de lugar nenhum. Um tenant configurado num lugar nao funcionava no
 * outro. `carregarConfigAsaas` e a fonte unica, e aceita as duas origens
 * para nao quebrar quem ja esta configurado.
 *
 * Configuracao em tenant_integrations (tipo='asaas', status='ativo'):
 *   api_key      chave de API do Asaas (cifrada)
 *   api_secret   token do webhook — o valor que o Asaas manda no header
 *                `asaas-access-token`. Cifrado, e o que autentica a
 *                notificacao de pagamento (ver webhooks.routes.ts).
 *   url          URL base; se em branco, produção. Contendo "sandbox",
 *                aponta para o ambiente de testes.
 *
 * Fallback legado: `tenants.integ_billing_*`, que o portal do cliente ja
 * usava.
 */

import { prisma } from '../../config/database.js'
import { maybeDecrypt } from '../../core/crypto.js'
import { env } from '../../config/env.js'
import { logger } from '../../utils/logger.js'
import { AsaasService, type AsaasCharge, type AsaasBillingType } from './asaas-service.js'

export interface AsaasConfig {
  apiKey: string
  /** URL base explicita do tenant, quando houver. */
  baseUrl: string
  sandbox: boolean
  /** Token esperado no header `asaas-access-token` do webhook. */
  webhookToken: string | null
  /** De onde a credencial veio — aparece no /billing/asaas/status. */
  origem: 'tenant_integrations' | 'tenants'
}

export async function carregarConfigAsaas(tenantId: bigint): Promise<AsaasConfig | null> {
  const integ = await prisma.tenant_integrations.findFirst({
    where: { tenant_id: tenantId, tipo: 'asaas', status: 'ativo' },
  })

  if (integ?.api_key) {
    const apiKey = maybeDecrypt(integ.api_key, env.APP_KEY).trim()
    if (apiKey) {
      const url = (integ.url ?? '').trim()
      const webhookToken = maybeDecrypt(integ.api_secret ?? '', env.APP_KEY).trim()
      return {
        apiKey,
        baseUrl: url,
        sandbox: url.includes('sandbox'),
        webhookToken: webhookToken || null,
        origem: 'tenant_integrations',
      }
    }
  }

  // Fallback: colunas antigas em `tenants`, usadas pelo portal do cliente.
  const tenant = await prisma.tenants.findUnique({
    where: { id: tenantId },
    select: { integ_billing_token: true, integ_billing_url: true, integ_billing_tipo: true },
  })
  if (!tenant) return null
  if (tenant.integ_billing_tipo && tenant.integ_billing_tipo.toLowerCase() !== 'asaas') return null

  const apiKey = maybeDecrypt(tenant.integ_billing_token ?? '', env.APP_KEY).trim()
  if (!apiKey) return null

  const url = (tenant.integ_billing_url ?? '').trim()
  return {
    apiKey,
    baseUrl: url,
    sandbox: url.includes('sandbox'),
    webhookToken: null,
    origem: 'tenants',
  }
}

export async function asaasConfigurado(tenantId: bigint): Promise<boolean> {
  return (await carregarConfigAsaas(tenantId)) != null
}

export async function servicoAsaas(tenantId: bigint): Promise<AsaasService | null> {
  const cfg = await carregarConfigAsaas(tenantId)
  if (!cfg) return null
  return new AsaasService(cfg.apiKey, cfg.baseUrl || cfg.sandbox)
}

// ────────────────────────────────────────────────────────────
// Cliente no gateway
// ────────────────────────────────────────────────────────────

export interface ResultadoCustomer {
  customerId: string | null
  criado: boolean
  error?: string
}

/**
 * Id do cliente no Asaas, criando o cadastro se ainda nao existir.
 *
 * Este e o defeito que o gate corrige: a emissao anterior mandava o CPF no
 * campo `customer`, e o Asaas espera ali o id do cliente ("cus_..."). Toda
 * cobranca voltava 400 e o erro era engolido — a fatura nascia sem cobranca
 * e ninguem via.
 *
 * A ordem (coluna local -> busca por CPF no Asaas -> cria) evita duplicar
 * cadastro de quem ja existe no gateway, inclusive de clientes cadastrados
 * antes deste codigo.
 */
export async function resolverCustomer(
  asaas: AsaasService,
  tenantId: bigint,
  clientId: bigint
): Promise<ResultadoCustomer> {
  const client = await prisma.clients.findFirst({
    where: { id: clientId, tenant_id: tenantId },
    select: {
      id: true, nome: true, cpf_cnpj: true, email: true, telefone: true, whatsapp: true,
      cep: true, endereco: true, numero_endereco: true, complemento: true, bairro: true,
      provider_customer_id: true,
    },
  })
  if (!client) return { customerId: null, criado: false, error: 'Cliente nao encontrado.' }
  if (client.provider_customer_id) return { customerId: client.provider_customer_id, criado: false }

  const doc = (client.cpf_cnpj ?? '').replace(/\D/g, '')
  if (!doc) return { customerId: null, criado: false, error: 'Cliente sem CPF/CNPJ — o Asaas exige o documento.' }

  const busca = await asaas.findCustomerByDoc(doc)
  const jaExiste = busca.success ? busca.data?.data?.find((c) => c.id)?.id : undefined
  if (jaExiste) {
    await gravarCustomerId(clientId, jaExiste)
    return { customerId: jaExiste, criado: false }
  }

  const criacao = await asaas.createCustomer(dadosDoCustomer(client, doc))
  if (!criacao.success || !criacao.data?.id) {
    return { customerId: null, criado: false, error: criacao.error ?? 'Falha ao criar cliente no Asaas.' }
  }

  await gravarCustomerId(clientId, criacao.data.id)
  return { customerId: criacao.data.id, criado: true }
}

/** Cadastro do cliente no formato que o Asaas espera. */
interface ClienteParaCustomer {
  id: bigint
  nome: string
  email: string | null
  telefone: string | null
  whatsapp: string | null
  cep: string | null
  endereco: string | null
  numero_endereco: string | null
  complemento: string | null
  bairro: string | null
}

function dadosDoCustomer(client: ClienteParaCustomer, doc: string): Record<string, unknown> {
  const soDigitos = (v: string | null) => (v ?? '').replace(/\D/g, '') || undefined
  return {
    // O ASAAS NAO AVISA O CLIENTE — QUEM AVISA E O RASTOR.
    //
    // Por padrao o Asaas liga OITO notificacoes por cliente (cobranca criada,
    // vencendo, vencida, recebida, linha digitavel...) e as envia por conta
    // propria. Conferido em 28/08/2026 no cliente que este sistema criou: as
    // oito ativas, todas por e-mail.
    //
    // Dois estragos, e o segundo e o pior:
    //
    //   CUSTO   o Asaas cobra por notificacao enviada. E cobranca recorrente
    //           sobre uma mensagem que a empresa nao pediu.
    //
    //   RUIDO   o RASTOR JA avisa: `envio-da-cobranca.ts` manda na emissao, e a
    //           regua manda nos sete passos. O cliente receberia TUDO EM
    //           DOBRO, com dois textos diferentes sobre a mesma fatura — e o
    //           do Asaas nao passa pela regua, entao chega ate para quem a
    //           empresa decidiu nao cobrar ainda.
    //
    // Desligar aqui, e nao so no painel, e o que faz valer para cliente novo:
    // configuracao de painel se perde em migracao de conta e ninguem lembra.
    notificationDisabled: true,
    name: client.nome,
    cpfCnpj: doc,
    email: client.email ?? undefined,
    mobilePhone: soDigitos(client.whatsapp ?? client.telefone),
    postalCode: soDigitos(client.cep),
    address: client.endereco ?? undefined,
    addressNumber: client.numero_endereco ?? undefined,
    complement: client.complemento ?? undefined,
    province: client.bairro ?? undefined,
    externalReference: String(client.id),
  }
}

async function gravarCustomerId(clientId: bigint, customerId: string): Promise<void> {
  await prisma.clients.update({
    where: { id: clientId },
    data: { provider_customer_id: customerId, updated_at: new Date() },
  })
}

// ────────────────────────────────────────────────────────────
// Cobranca
// ────────────────────────────────────────────────────────────

export interface ResultadoCobranca {
  success: boolean
  charge_id?: string | null
  status?: string | null
  billing_type?: string | null
  link_boleto?: string | null
  link_pagamento?: string | null
  error?: string
}

/**
 * Emite (ou reemite) a cobranca de uma fatura no Asaas e guarda na fatura o
 * que o cliente precisa para pagar.
 *
 * Os links vem da resposta e sao gravados em `link_boleto`/`pdf`: as colunas
 * ja existiam e o portal do cliente ja as lia, mas nada as preenchia — a
 * segunda via dependia de bater no Asaas a cada abertura.
 */
export async function emitirCobranca(
  tenantId: bigint,
  invoiceId: bigint,
  opcoes: { billingType?: AsaasBillingType; descricao?: string } = {}
): Promise<ResultadoCobranca> {
  const asaas = await servicoAsaas(tenantId)
  if (!asaas) return { success: false, error: 'Asaas nao configurado para este tenant.' }

  const invoice = await prisma.invoices.findFirst({
    where: { id: invoiceId, tenant_id: tenantId },
    select: { id: true, client_id: true, valor: true, vencimento: true, status: true, provider_id: true },
  })
  if (!invoice) return { success: false, error: 'Fatura nao encontrada.' }
  if (!invoice.client_id) return { success: false, error: 'Fatura sem cliente — nao ha quem cobrar.' }
  if (invoice.status === 'pago') return { success: false, error: 'Fatura ja paga.' }
  if (invoice.status === 'cancelado') return { success: false, error: 'Fatura cancelada.' }

  const cliente = await resolverCustomer(asaas, tenantId, invoice.client_id)
  if (!cliente.customerId) return { success: false, error: cliente.error ?? 'Cliente sem cadastro no Asaas.' }

  const r = await asaas.createCharge(dadosDaCobranca(invoice, cliente.customerId, opcoes))
  if (!r.success || !r.data?.id) {
    return { success: false, error: r.error ?? 'Falha ao criar cobranca no Asaas.' }
  }

  await gravarDadosDaCobranca(invoiceId, cliente.customerId, r.data)

  return {
    success: true,
    charge_id: r.data.id,
    status: r.data.status ?? null,
    billing_type: r.data.billingType ?? null,
    link_boleto: r.data.bankSlipUrl ?? null,
    link_pagamento: r.data.invoiceUrl ?? null,
  }
}

function dadosDaCobranca(
  invoice: { id: bigint; valor: unknown; vencimento: Date | null },
  customerId: string,
  opcoes: { billingType?: AsaasBillingType; descricao?: string }
): Record<string, unknown> {
  return {
    customer: customerId,
    billingType: opcoes.billingType ?? 'UNDEFINED',
    value: Number(invoice.valor),
    // O Asaas espera a data em YYYY-MM-DD; mandar o ISO completo faz a
    // cobranca nascer com vencimento errado por fuso.
    dueDate: invoice.vencimento ? invoice.vencimento.toISOString().slice(0, 10) : undefined,
    description: opcoes.descricao ?? `Fatura #${invoice.id} - Rastreamento veicular`,
    // Amarra a cobranca a fatura: e por aqui que se reconcilia manualmente
    // quando alguem precisa conferir no painel do Asaas.
    externalReference: String(invoice.id),
  }
}

async function gravarDadosDaCobranca(
  invoiceId: bigint,
  customerId: string,
  charge: AsaasCharge
): Promise<void> {
  await prisma.invoices.update({
    where: { id: invoiceId },
    data: {
      provider: 'asaas',
      provider_id: String(charge.id),
      provider_customer_id: customerId,
      ...(charge.bankSlipUrl ? { link_boleto: charge.bankSlipUrl } : {}),
      ...(charge.invoiceUrl ? { pdf: charge.invoiceUrl } : {}),
      updated_at: new Date(),
    },
  })
}

/** Status do Asaas -> status da fatura no RASTOR. */
export const STATUS_ASAAS_PARA_FATURA: Record<string, string> = {
  PENDING: 'pendente',
  AWAITING_RISK_ANALYSIS: 'pendente',
  RECEIVED: 'pago',
  CONFIRMED: 'pago',
  RECEIVED_IN_CASH: 'pago',
  // `pendente`: a fatura calcula o atraso pelo vencimento e nao o grava. Ver
  // services/billing/status-da-fatura.ts.
  OVERDUE: 'pendente',
  REFUNDED: 'cancelado',
  REFUND_REQUESTED: 'cancelado',
  CHARGEBACK_REQUESTED: 'cancelado',
  CHARGEBACK_DISPUTE: 'cancelado',
  DELETED: 'cancelado',
}

export interface ResultadoSync {
  invoice_id: number
  charge_id: string
  status_asaas: string | null
  status_anterior: string
  status_novo: string
  mudou: boolean
}

/**
 * Reconsulta a cobranca no Asaas e alinha a fatura ao que o gateway diz.
 *
 * Existe porque webhook se perde: se a notificacao nao chegou (rede, deploy,
 * URL errada), a fatura fica pendente no RASTOR e paga no Asaas. Esta e a
 * rede de seguranca que fecha essa janela sem depender do webhook.
 */
export async function sincronizarCobranca(
  tenantId: bigint,
  invoiceId: bigint
): Promise<ResultadoSync | { error: string }> {
  const asaas = await servicoAsaas(tenantId)
  if (!asaas) return { error: 'Asaas nao configurado para este tenant.' }

  const invoice = await prisma.invoices.findFirst({
    where: { id: invoiceId, tenant_id: tenantId },
    select: { id: true, status: true, provider: true, provider_id: true, valor: true },
  })
  if (!invoice) return { error: 'Fatura nao encontrada.' }
  if (invoice.provider !== 'asaas' || !invoice.provider_id) {
    return { error: 'Fatura sem cobranca Asaas para sincronizar.' }
  }

  const r = await asaas.getCharge(invoice.provider_id)
  if (!r.success || !r.data) return { error: r.error ?? 'Falha ao consultar cobranca.' }

  const statusAsaas = r.data.status ?? null
  const statusNovo = statusAsaas ? (STATUS_ASAAS_PARA_FATURA[statusAsaas] ?? invoice.status) : invoice.status
  const mudou = statusNovo !== invoice.status

  if (mudou) {
    await prisma.invoices.update({
      where: { id: invoice.id },
      data: {
        status: statusNovo,
        ...(r.data.bankSlipUrl ? { link_boleto: r.data.bankSlipUrl } : {}),
        ...(r.data.invoiceUrl ? { pdf: r.data.invoiceUrl } : {}),
        updated_at: new Date(),
      },
    })
    if (statusNovo === 'pago') {
      await registrarPagamento({
        tenantId,
        invoiceId: invoice.id,
        valor: Number(r.data.value ?? invoice.valor),
        metodo: r.data.billingType ?? null,
        providerId: invoice.provider_id,
        dataPagamento: dataDoPagamento(r.data),
      })
    }
  }

  return {
    invoice_id: Number(invoice.id),
    charge_id: invoice.provider_id,
    status_asaas: statusAsaas,
    status_anterior: invoice.status,
    status_novo: statusNovo,
    mudou,
  }
}

function dataDoPagamento(charge: AsaasCharge): Date {
  const bruta = charge.clientPaymentDate ?? charge.paymentDate
  if (bruta) {
    const d = new Date(bruta)
    if (!isNaN(d.getTime())) return d
  }
  return new Date()
}

// ────────────────────────────────────────────────────────────
// Registro de pagamento
// ────────────────────────────────────────────────────────────

export interface DadosPagamento {
  tenantId: bigint
  invoiceId: bigint
  valor: number
  metodo: string | null
  providerId: string
  dataPagamento: Date
}

/**
 * Grava o pagamento em `payments`, uma vez so.
 *
 * O Asaas reenvia o webhook ate receber 200, e a sincronizacao manual pode
 * rodar sobre a mesma cobranca. A chave unica (provider, provider_id) faz o
 * segundo registro falhar no banco; aqui esse erro e tratado como "ja
 * registrado", nao como falha.
 */
export async function registrarPagamento(dados: DadosPagamento): Promise<{ registrado: boolean }> {
  try {
    await prisma.payments.create({
      data: {
        tenant_id: dados.tenantId,
        invoice_id: dados.invoiceId,
        valor: dados.valor,
        metodo: dados.metodo,
        status: 'confirmado',
        data_pagamento: dados.dataPagamento,
        provider: 'asaas',
        provider_id: dados.providerId,
        created_at: new Date(),
      },
    })
    return { registrado: true }
  } catch (err) {
    // P2002 = violacao de chave unica: o pagamento ja estava registrado.
    if (typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2002') {
      return { registrado: false }
    }
    logger.warn({ err, invoice_id: String(dados.invoiceId) }, 'falha ao registrar pagamento Asaas')
    throw err
  }
}
