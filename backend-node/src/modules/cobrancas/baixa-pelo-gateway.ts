/**
 * Aplica a uma fatura o estado que o GATEWAY informou — com todos os efeitos.
 *
 * ─── Por que existe ───────────────────────────────────────────────────
 *
 * Tres caminhos descobrem que uma cobranca foi paga: o webhook do gateway, a
 * conferencia diaria (`workers/conferir-cobrancas.ts`) e o botao "Conferir"
 * (`cobrancas.service.sincronizar`). Ate 17/09/2026 so o webhook fazia a baixa
 * inteira. Os outros dois so trocavam o status:
 *
 *   - nao gravavam `payments` — o portal e o historico nao mostravam o pagamento;
 *   - nao reativavam o cliente suspenso — ele pagava e seguia bloqueado;
 *   - gravavam `data_pagamento` como HOJE (ou nem gravavam), ignorando a data
 *     que o proprio gateway informou — na virada do mes, receita no mes errado.
 *
 * E o webhook atrasado nao consertava depois: encontrava a fatura ja paga e
 * respondia `sem_mudanca` antes de gravar o pagamento. O caminho que existe
 * justamente para quando o webhook se perde era o que deixava o dinheiro sem
 * registro.
 *
 * O motivo declarado para nao gravar `payments` fora do webhook era "o mesmo
 * dinheiro entraria duas vezes quando o webhook chegasse". Nao entra: a chave
 * unica `(provider, provider_id)` barra a segunda linha, e a violacao (P2002) e
 * tratada como reentrega — o mesmo mecanismo que o webhook ja usa contra a
 * reentrega do proprio gateway. Por isso a baixa e UMA funcao, e os tres
 * caminhos passam por ela.
 */

import { prisma } from '../../config/database.js'
import { logger } from '../../utils/logger.js'
import { statusDaFatura } from '../../services/billing/status-da-fatura.js'
import { reativarAposPagamento } from '../dunning/dunning.reativacao.js'
import { emitirNotaSeAutomatico } from './nota-automatica.js'

export interface FaturaNaBaixa {
  id: bigint
  status: string
  valor: unknown
  /** Dono da fatura — a NFS-e automatica precisa dele. */
  client_id?: bigint | null
}

export interface EstadoNoGateway {
  /** Id da cobranca no gateway — e o `provider_id` do pagamento. */
  chargeId: string
  /** Status da COBRANCA (`atrasado`, `estornado`...), traduzido aqui. */
  status: string
  valorPago: number | null
  pagoEm: Date | null
}

export interface ResultadoDaBaixa {
  mudou: boolean
  de: string
  para: string
}

/**
 * @param provider chave do gateway que responde pela cobranca (`asaas`, `efi`...)
 * @param extras   colunas a gravar na MESMA escrita (ex.: PIX que faltava). Uma
 *                 escrita so evita a fatura ficar, por um instante, paga e sem
 *                 como pagar.
 */
export async function aplicarEstadoDoGateway(
  tenantId: bigint,
  fatura: FaturaNaBaixa,
  provider: string,
  estado: EstadoNoGateway,
  extras: Record<string, unknown> = {}
): Promise<ResultadoDaBaixa> {
  const para = statusDaFatura(estado.status)
  const mudou = para !== fatura.status
  const resultado = { mudou, de: fatura.status, para }

  if (!mudou && !Object.keys(extras).length) return resultado

  await prisma.invoices.update({
    where: { id: fatura.id },
    data: {
      ...extras,
      // `data_pagamento` acompanha o status, nos DOIS sentidos: fatura paga diz
      // quando, e fatura que deixou de estar paga nao carrega a data de um
      // pagamento desfeito. So entra quando o status muda — sobrescrever a
      // data de uma fatura ja paga apagaria a que a baixa gravou.
      ...(mudou ? { status: para, data_pagamento: para === 'pago' ? (estado.pagoEm ?? new Date()) : null } : {}),
      updated_at: new Date(),
    },
  })

  if (!mudou) return resultado

  if (para === 'pago') {
    await registrarPagamentoDeGateway({
      tenantId,
      invoiceId: fatura.id,
      provider,
      providerId: estado.chargeId,
      valor: estado.valorPago ?? Number(fatura.valor),
      pagoEm: estado.pagoEm ?? new Date(),
    })
    await reativarAposPagamento(tenantId, fatura.id)
    // A nota automatica saia SO na baixa manual: pagamento confirmado por
    // webhook ou pela conferencia diaria nunca emitia nota, mesmo com a opcao
    // ligada. Nao derruba a baixa se falhar.
    await emitirNotaSeAutomatico(
      tenantId, fatura.id, fatura.client_id ?? null, estado.valorPago ?? Number(fatura.valor))
  } else if (fatura.status === 'pago') {
    await estornarPagamentosDaFatura(tenantId, fatura.id, provider)
  }

  return resultado
}

/**
 * Marca como estornados os pagamentos de uma fatura que DEIXOU de estar paga.
 *
 * ─── O que acontecia antes ────────────────────────────────────────────
 *
 * Medido em producao em 30/08/2026, exercitando o estorno de ponta a ponta:
 * a notificacao `PAYMENT_RECEIVED_IN_CASH_UNDONE` devolvia a fatura para
 * `pendente` e o pagamento continuava la, com `status: 'confirmado'`. Ficava
 * uma fatura em aberto com um pagamento confirmado pendurado nela.
 *
 * O fluxo de caixa nao mente por causa disso — ele soma `invoices`, e nao
 * `payments`. Quem mostra a linha errada e o portal do cliente e a ficha da
 * fatura, que leem `payments`: o cliente veria "pago" numa cobranca que o
 * gateway desfez, e ligaria para perguntar por que estao cobrando de novo.
 *
 * `updateMany` porque uma fatura pode ter mais de um pagamento (parcial, ou
 * reentrega que criou dois): estornar so o ultimo deixaria os outros de pe.
 * Restrito ao provedor que notificou — baixa MANUAL nao e desfeita por
 * notificacao de gateway, ela e ato de uma pessoa e se desfaz na tela.
 */
async function estornarPagamentosDaFatura(
  tenantId: bigint,
  invoiceId: bigint,
  provider: string
): Promise<void> {
  const r = await prisma.payments.updateMany({
    where: { tenant_id: tenantId, invoice_id: invoiceId, provider, status: 'confirmado' },
    data: { status: 'estornado' },
  })
  if (r.count) {
    logger.info(
      { evento: 'pagamento_estornado', tenant_id: String(tenantId), invoice_id: String(invoiceId), quantos: r.count },
      'pagamentos marcados como estornados porque a fatura deixou de estar paga'
    )
  }
}

interface PagamentoDeGateway {
  tenantId: bigint
  invoiceId: bigint
  provider: string
  providerId: string
  valor: number
  pagoEm: Date
}

/**
 * Grava o pagamento — com o PROVEDOR certo.
 *
 * `registrarPagamento` em `asaas-gateway.ts` grava `provider: 'asaas'` fixo, o
 * que estava certo enquanto so havia um gateway. Reaproveita-la aqui gravaria
 * pagamento da Cora como se fosse do Asaas, e a chave unica
 * `(provider, provider_id)` deixaria de proteger contra duplicata entre
 * gateways diferentes.
 *
 * A violacao de chave unica (P2002) NAO e erro: e a reentrega do gateway
 * chegando duas vezes, ou a conferencia e o webhook achando o mesmo pagamento.
 * Tratar como falha faria o gateway reenviar para sempre.
 */
async function registrarPagamentoDeGateway(dados: PagamentoDeGateway): Promise<boolean> {
  try {
    await prisma.payments.create({
      data: {
        tenant_id: dados.tenantId,
        invoice_id: dados.invoiceId,
        valor: dados.valor,
        metodo: 'gateway',
        status: 'confirmado',
        data_pagamento: dados.pagoEm,
        provider: dados.provider,
        provider_id: dados.providerId,
        created_at: new Date(),
      },
    })
    return true
  } catch (err) {
    if (typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2002') {
      return false
    }
    logger.warn(
      { err, invoice_id: String(dados.invoiceId), gateway: dados.provider },
      'falha ao registrar pagamento de gateway'
    )
    throw err
  }
}
