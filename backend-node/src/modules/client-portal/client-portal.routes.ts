import { Router } from 'express'
import { z } from 'zod'
import { createHash } from 'node:crypto'
import { Prisma } from '@prisma/client'
import { prisma } from '../../config/database.js'
import { success, paginated, errors, HttpError } from '../../core/response.js'
import { rateLimit } from '../../core/security.js'
import { hojeComoDia, estaVencida, diasDeAtraso } from '../../core/dates.js'
import { encargosDeAtraso } from '../invoices/invoices.service.js'
import { servicoAsaas } from '../../services/billing/asaas-gateway.js'
import { logger } from '../../utils/logger.js'
import { ipDoCliente } from '../../core/ip-do-cliente.js'

/**
 * API publica para app de rastreamento.
 * Auth via headers X-Tenant-Token (hash SHA-256 vs portal_api_token_hash)
 *      + X-Client-Doc (CPF/CNPJ - normalizado para so digitos)
 */

export const clientPortalRouter = Router()

interface AuthCtx {
  tenantId: bigint
  client: { id: bigint; nome: string; cpf_cnpj: string | null; email: string | null; telefone: string | null; status: string }
}

async function authenticate(req: Parameters<Parameters<typeof clientPortalRouter.get>[1]>[0]): Promise<AuthCtx> {
  const ip = ipDoCliente(req)
  if (!(await rateLimit('portal_auth_ip', ip, 60, 300))) {
    throw new HttpError(429, 'Muitas tentativas. Tente novamente em 5 minutos.')
  }

  const tenantToken = req.headers['x-tenant-token']
  const clientDoc = req.headers['x-client-doc']

  if (!tenantToken || !clientDoc || Array.isArray(tenantToken) || Array.isArray(clientDoc)) {
    throw errors.unauthorized('Token e documento do cliente são obrigatórios.')
  }

  if (!(await rateLimit('portal_auth_token', String(tenantToken), 200, 300))) {
    throw new HttpError(429, 'Muitas tentativas para este token. Tente novamente em 5 minutos.')
  }

  const tokenHash = createHash('sha256').update(String(tenantToken)).digest('hex')
  const tenant = await prisma.tenants.findFirst({
    where: { portal_api_token_hash: tokenHash, status: 'ativo' },
    select: { id: true },
  })
  if (!tenant) throw errors.unauthorized('Token inválido ou empresa inativa.')

  const doc = String(clientDoc).replace(/\D/g, '')
  const rows = await prisma.$queryRaw<Array<{ id: bigint; nome: string; cpf_cnpj: string | null; email: string | null; telefone: string | null; status: string }>>`
    SELECT id, nome, cpf_cnpj, email, telefone, status
    FROM clients
    WHERE tenant_id = ${tenant.id}
      AND REPLACE(REPLACE(REPLACE(cpf_cnpj, '.', ''), '-', ''), '/', '') = ${doc}
      AND status IN ('ativo', 'inadimplente', 'suspenso')
    LIMIT 1
  `
  const client = rows[0]
  // `ativo` APENAS barrava justamente quem mais precisa entrar: o cliente
  // marcado `inadimplente` ou `suspenso` abria o portal para pegar a segunda
  // via e recebia "cliente nao encontrado" (analise de 17/09/2026). Quem
  // encerrou o contrato (`cancelado`, `excluido`) continua fora.
  if (!client) throw errors.notFound('Cliente não encontrado ou inativo.')

  return { tenantId: tenant.id, client }
}

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(50).default(15),
  status: z.string().optional(),
})

clientPortalRouter.post('/portal/auth', async (req, res, next) => {
  try {
    const auth = await authenticate(req)
    const tenant = await prisma.tenants.findUnique({
      where: { id: auth.tenantId },
      select: { empresa_nome: true, nome_fantasia: true, telefone: true, email: true, logo: true },
    })
    const resumo = await prisma.$queryRaw<Array<{ pendentes: bigint; atrasadas: bigint; pagas: bigint; total_pendente: unknown; total_atrasado: unknown }>>`
      SELECT
        COUNT(CASE WHEN status = 'pendente' THEN 1 END) AS pendentes,
        COUNT(CASE WHEN status = 'atrasado' OR (status = 'pendente' AND vencimento < ${hojeComoDia()}) THEN 1 END) AS atrasadas,
        COUNT(CASE WHEN status = 'pago' THEN 1 END) AS pagas,
        COALESCE(SUM(CASE WHEN status = 'pendente' AND vencimento >= ${hojeComoDia()} THEN valor END), 0) AS total_pendente,
        COALESCE(SUM(CASE WHEN status = 'pendente' AND vencimento < ${hojeComoDia()} THEN valor END), 0) AS total_atrasado
      FROM invoices WHERE tenant_id = ${auth.tenantId} AND client_id = ${auth.client.id}
    `
    const r = resumo[0]
    success(res, {
      cliente: {
        id: Number(auth.client.id),
        nome: auth.client.nome,
        documento: auth.client.cpf_cnpj,
        email: auth.client.email,
        telefone: auth.client.telefone,
      },
      empresa: {
        nome: tenant?.nome_fantasia || tenant?.empresa_nome,
        telefone: tenant?.telefone,
        email: tenant?.email,
        logo: tenant?.logo,
      },
      resumo_financeiro: {
        faturas_pendentes: Number(r?.pendentes ?? 0),
        faturas_atrasadas: Number(r?.atrasadas ?? 0),
        faturas_pagas: Number(r?.pagas ?? 0),
        total_pendente: Number(r?.total_pendente ?? 0),
        total_atrasado: Number(r?.total_atrasado ?? 0),
      },
    })
  } catch (e) { next(e) }
})

clientPortalRouter.get('/portal/invoices', async (req, res, next) => {
  try {
    const auth = await authenticate(req)
    const params = listSchema.parse(req.query)

    const where: Prisma.invoicesWhereInput = { tenant_id: auth.tenantId, client_id: auth.client.id }
    if (params.status) where.status = params.status

    const [total, rows] = await prisma.$transaction([
      prisma.invoices.count({ where }),
      prisma.invoices.findMany({
        where, orderBy: { vencimento: 'desc' },
        skip: (params.page - 1) * params.per_page, take: params.per_page,
        select: {
          id: true, valor: true, vencimento: true, status: true,
          link_boleto: true, qr_code: true, pdf: true, provider: true,
          recorrente: true, created_at: true,
          // O que o cliente precisa para PAGAR sem abrir outra tela: a imagem
          // do QR Code (quem esta no celular aponta a camera, nao seleciona um
          // texto de 200 caracteres) e a linha digitavel do boleto.
          pix_qrcode_imagem: true, pix_expira_em: true, linha_digitavel: true,
          descricao: true, parcela: true, total_parcelas: true,
        },
      }),
    ])

    const hoje = hojeComoDia()
    const items = rows.map((inv) => ({
      ...inv,
      valor: Number(inv.valor),
      // `vencimento` e coluna DATE: comparar com meia-noite LOCAL marcava como
      // atrasada a fatura que vence no proprio dia.
      status_real: (inv.status === 'pendente' && estaVencida(inv.vencimento, hoje))
        ? 'atrasado' : inv.status,
    }))

    paginated(res, items, total, params.page, params.per_page)
  } catch (e) { next(e) }
})

clientPortalRouter.get('/portal/invoices/:id', async (req, res, next) => {
  try {
    const auth = await authenticate(req)
    const invoiceId = BigInt(Number(req.params.id))

    const invoice = await prisma.invoices.findFirst({
      where: { id: invoiceId, tenant_id: auth.tenantId, client_id: auth.client.id },
    })
    if (!invoice) throw errors.notFound('Fatura não encontrada.')

    const [payments, links] = await prisma.$transaction([
      prisma.payments.findMany({
        where: { invoice_id: invoiceId, tenant_id: auth.tenantId },
        orderBy: { created_at: 'desc' },
        select: { id: true, valor: true, metodo: true, status: true, data_pagamento: true, created_at: true },
      }),
      prisma.payment_links.findMany({
        where: { invoice_id: invoiceId, tenant_id: auth.tenantId, status: 'ativo' },
        orderBy: { created_at: 'desc' },
        select: { id: true, url: true, status: true, expires_at: true, created_at: true },
      }),
    ])

    let multa_juros: Record<string, number> | null = null
    const hoje = hojeComoDia()
    // Comparar coluna DATE com meia-noite LOCAL fazia a fatura que vence HOJE
    // ser tratada como atrasada — e o cliente via multa e juros indevidos.
    if (invoice.status === 'pendente' && estaVencida(invoice.vencimento, hoje)) {
      // A MESMA conta do painel (`encargosDeAtraso`): juros por mes, com a
      // carencia da empresa. A formula propria daqui cobrava juros por DIA e
      // ignorava a tolerancia — com 1% ao mes, o cliente via trinta vezes o
      // valor que a empresa cobra (17/09/2026).
      const valor = Number(invoice.valor)
      const diasAtraso = diasDeAtraso(invoice.vencimento!, hoje)
      const e = await encargosDeAtraso(Number(auth.tenantId), valor, diasAtraso)
      multa_juros = {
        dias_atraso: diasAtraso,
        multa_percent: e.multa_percent,
        juros_percent: e.juros_percent,
        valor_original: valor,
        valor_multa: Math.round(e.multa * 100) / 100,
        valor_juros: Math.round(e.juros * 100) / 100,
        total_atualizado: Math.round((valor + e.multa + e.juros) * 100) / 100,
      }
    }

    // Remove campos sensiveis
    const { provider_id: _pid, provider_customer_id: _pcid, notification_id: _nid, ...rest } = invoice as Record<string, unknown> & {
      provider_id?: string | null; provider_customer_id?: string | null; notification_id?: string | null
    }

    success(res, {
      fatura: { ...rest, valor: Number(invoice.valor) },
      pagamentos: payments,
      links,
      multa_juros,
    })
  } catch (e) { next(e) }
})

/**
 * A segunda via RECONSULTADA no Asaas, por cima do que esta gravado aqui.
 *
 * O boleto do Asaas tem link que muda (reemissao, vencimento novo), e o que
 * esta em `invoices.link_boleto` pode ser o de ontem. Por isso a consulta — e
 * por isso ela e tolerante: se o gateway nao responder, o cliente recebe os
 * dados LOCAIS em vez de um erro. Segunda via que falha porque o Asaas esta
 * fora e uma fatura que o cliente nao consegue pagar.
 *
 * Em funcao propria desde 07/10/2026: dentro da rota eram seis niveis de
 * bloco aninhado (`if` > `try` > `if` > `if` > `if`), e o `max-depth`
 * acusava. O caminho feliz da rota agora se le em uma linha.
 */
async function refrescarPeloAsaas(
  tenantId: bigint,
  invoiceId: bigint,
  providerId: string,
  linkGravado: string | null,
  result: Record<string, unknown>
): Promise<void> {
  try {
    // Credencial vem do gate, que aceita tanto a integracao nova quanto as
    // colunas antigas em `tenants` — antes so estas eram lidas aqui, e quem
    // configurou pela tela de Integracoes ficava sem segunda via.
    const asaas = await servicoAsaas(tenantId)
    if (!asaas) return
    const charge = await asaas.getCharge(providerId)
    if (!charge.success || !charge.data) return

    const c = charge.data
    if (c.bankSlipUrl) result.link_boleto = c.bankSlipUrl
    if (c.invoiceUrl) result.link_pagamento = c.invoiceUrl
    // Grava so quando MUDOU: um update por abertura de segunda via seria
    // escrita em toda consulta de leitura.
    if (c.bankSlipUrl && c.bankSlipUrl !== linkGravado) {
      await prisma.invoices.update({
        where: { id: invoiceId }, data: { link_boleto: c.bankSlipUrl, updated_at: new Date() },
      })
    }
  } catch (err) {
    logger.warn({ err }, 'asaas getCharge falhou - retornando dados locais')
  }
}

clientPortalRouter.get('/portal/invoices/:id/segunda-via', async (req, res, next) => {
  try {
    const auth = await authenticate(req)
    const invoiceId = BigInt(Number(req.params.id))

    const invoice = await prisma.invoices.findFirst({
      where: { id: invoiceId, tenant_id: auth.tenantId, client_id: auth.client.id },
      select: {
        id: true, valor: true, vencimento: true, status: true, provider: true, provider_id: true,
        link_boleto: true, qr_code: true, pdf: true,
        pix_qrcode_imagem: true, pix_expira_em: true, linha_digitavel: true,
        descricao: true, parcela: true, total_parcelas: true,
      },
    })
    if (!invoice) throw errors.notFound('Fatura não encontrada.')
    if (invoice.status === 'pago') throw errors.unprocessable('Esta fatura já foi paga.')
    if (invoice.status === 'cancelado') throw errors.unprocessable('Esta fatura foi cancelada.')

    const result: Record<string, unknown> = {
      fatura_id: Number(invoice.id),
      valor: Number(invoice.valor),
      vencimento: invoice.vencimento,
      descricao: invoice.descricao,
      // "3 de 12" quando a fatura e parcela de um carne. Sem isso o cliente ve
      // doze cobrancas do mesmo valor e nao sabe se sao repetidas.
      parcela: invoice.parcela,
      total_parcelas: invoice.total_parcelas,
      link_boleto: invoice.link_boleto,
      linha_digitavel: invoice.linha_digitavel,
      // `qr_code_pix` e o COPIA-E-COLA (o nome vem da coluna, e fica por
      // compatibilidade — o app e o painel ja o leem assim).
      qr_code_pix: invoice.qr_code,
      // A IMAGEM, que e outra coisa — e vem em DUAS formas, conforme o
      // gateway: base64 puro de um PNG (Asaas, Mercado Pago) ou o data URI
      // inteiro (Efi: `data:image/svg+xml;base64,...`, medido em producao em
      // 16/09/2026). Esta rota e consumida por sistema de FORA, entao a regra
      // vai escrita: prefixe com `data:image/png;base64,` **somente** se o
      // valor ainda nao comecar com `data:`. Prefixar por cima produz o
      // prefixo duas vezes e a imagem nao aparece.
      qr_code_imagem: invoice.pix_qrcode_imagem,
      pix_expira_em: invoice.pix_expira_em,
      pdf: invoice.pdf,
    }

    if (invoice.provider === 'asaas' && invoice.provider_id) {
      await refrescarPeloAsaas(auth.tenantId, invoiceId, invoice.provider_id, invoice.link_boleto, result)
    }

    const link = await prisma.payment_links.findFirst({
      where: { invoice_id: invoiceId, tenant_id: auth.tenantId, status: 'ativo' },
      orderBy: { created_at: 'desc' },
      select: { url: true, expires_at: true },
    })
    if (link) {
      result.link_pagamento = link.url
      result.link_expira_em = link.expires_at
    }

    success(res, result)
  } catch (e) { next(e) }
})

clientPortalRouter.get('/portal/payments', async (req, res, next) => {
  try {
    const auth = await authenticate(req)
    const params = listSchema.parse(req.query)

    const totalRows = await prisma.$queryRaw<Array<{ total: bigint }>>`
      SELECT COUNT(*) AS total
      FROM payments p JOIN invoices i ON i.id = p.invoice_id AND i.tenant_id = p.tenant_id
      WHERE p.tenant_id = ${auth.tenantId} AND i.client_id = ${auth.client.id}
    `
    const total = Number(totalRows[0]?.total ?? 0)

    const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT p.id, p.valor, p.metodo, p.status, p.data_pagamento, p.created_at,
             i.id AS fatura_id, i.vencimento AS fatura_vencimento, i.valor AS fatura_valor
      FROM payments p JOIN invoices i ON i.id = p.invoice_id AND i.tenant_id = p.tenant_id
      WHERE p.tenant_id = ${auth.tenantId} AND i.client_id = ${auth.client.id}
      ORDER BY p.data_pagamento DESC, p.created_at DESC
      LIMIT ${params.per_page} OFFSET ${(params.page - 1) * params.per_page}
    `
    const items = rows.map((p) => ({
      ...p,
      valor: Number(p.valor ?? 0),
      fatura_valor: Number(p.fatura_valor ?? 0),
    }))

    paginated(res, items, total, params.page, params.per_page)
  } catch (e) { next(e) }
})

clientPortalRouter.get('/portal/subscription', async (req, res, next) => {
  try {
    const auth = await authenticate(req)
    const sub = await prisma.subscriptions.findFirst({
      where: { tenant_id: auth.tenantId, client_id: auth.client.id, status: 'ativa' },
      orderBy: { created_at: 'desc' },
      select: { id: true, valor: true, periodo: true, status: true, proximo_vencimento: true, created_at: true },
    })
    if (!sub) {
      success(res, null, 'Nenhuma assinatura ativa.')
      return
    }
    success(res, { ...sub, valor: Number(sub.valor) })
  } catch (e) { next(e) }
})
