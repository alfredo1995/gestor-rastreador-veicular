/**
 * O webhook de QUALQUER gateway, tratado pelo contrato da porta.
 *
 * ─── Por que existe ───────────────────────────────────────────────────
 *
 * `porta.ts` define `interpretarWebhook` e `resolverWebhook` desde 21/08/2026,
 * e ate 23/08 **nada em producao os chamava** — so os testes. Os webhooks
 * eram tratados por tres funcoes escritas a mao em `webhooks.routes.ts`, uma
 * por provedor, e um gateway novo nao ganhava webhook nenhum: emitia cobranca
 * e nunca ficava sabendo que ela foi paga.
 *
 * Aqui o tratamento e UM so, dirigido pelo adaptador. Gateway novo passa a
 * receber webhook sem nada ser escrito neste arquivo.
 *
 * ─── A decisao de seguranca: SEMPRE consultar ─────────────────────────
 *
 * Este tratador **nunca acredita no status que veio no corpo**. Mesmo quando o
 * gateway manda o evento completo (o Inter manda), ele consulta a cobranca
 * antes de mexer em dinheiro.
 *
 * O motivo e que os tres gateways aqui NAO tem assinatura de webhook
 * verificavel: a Cora nao documenta nenhuma, a Efi manda um token opaco, e o
 * Inter nao publica esquema de assinatura. Sem assinatura, acreditar no corpo
 * significa que qualquer POST bem formado marca fatura como paga — o defeito
 * exato que a revisao de 19/08/2026 encontrou em MercadoPago e PayTrackMax.
 *
 * Consultando, a notificacao forjada nao consegue nada: ou o id nao existe na
 * conta da empresa, ou a consulta devolve o estado REAL, que e a verdade de
 * qualquer forma. O webhook vira um "acorda e confere", e nao uma ordem.
 *
 * Custa uma chamada HTTP por notificacao. E o preco de nao ter assinatura.
 *
 * ─── Por que o tenant vai na URL ──────────────────────────────────────
 *
 * Para montar o adaptador e preciso saber de QUAL empresa e a credencial, e o
 * corpo nao diz. Pior: na Efi o que chega e um token de notificacao, que so
 * vira id de cobranca DEPOIS de uma chamada autenticada — nao da para achar a
 * fatura primeiro e deduzir a empresa dela.
 *
 * O id do tenant na URL nao e segredo, e nao precisa ser: ele nao autoriza
 * nada sozinho, porque toda acao passa pela consulta ao gateway com a
 * credencial daquela empresa.
 */

import { prisma } from '../../config/database.js'
import { logger } from '../../utils/logger.js'
import { gatewayDaEmpresa } from '../../services/billing/registro.js'
import { precisaConsultar, type EventoDeCobranca, type GatewayDeCobranca } from '../../services/billing/porta.js'
import { aplicarEstadoDoGateway } from '../cobrancas/baixa-pelo-gateway.js'

export interface ResultadoDoWebhook {
  /** A notificacao pode agir? `false` vira 401. */
  autorizado: boolean
  /** Alguma fatura mudou? `false` nao e erro — pode ser evento de outra coisa. */
  tratado: boolean
  motivo?: string
}

/**
 * Processa a notificacao de um gateway.
 *
 * Responde `autorizado: true` mesmo quando nada casa: devolver erro faria o
 * gateway reenviar para sempre uma notificacao que nunca vai ser processada.
 */
export async function processarWebhookDeGateway(
  chave: string,
  tenantId: bigint,
  payload: Record<string, unknown>,
  cabecalhos: Record<string, unknown>
): Promise<ResultadoDoWebhook> {
  const { gateway, motivo } = await gatewayDaEmpresa(tenantId, chave)
  if (!gateway) {
    // Empresa sem este gateway configurado. Nao e erro do remetente — e
    // configuracao que falta ou notificacao que chegou no endereco errado.
    logger.warn(
      { evento: 'webhook_gateway_sem_credencial', gateway: chave, tenant_id: String(tenantId), motivo },
      'notificacao de gateway sem credencial configurada'
    )
    return { autorizado: true, tratado: false, motivo: motivo ?? 'sem_gateway' }
  }

  const leitura = gateway.interpretarWebhook(payload, cabecalhos)
  if (!leitura) return { autorizado: true, tratado: false, motivo: 'evento_ignorado' }

  const referencia = precisaConsultar(leitura) ? leitura.referencia : leitura.chargeId
  const evento = precisaConsultar(leitura)
    ? await gateway.resolverWebhook?.(leitura) ?? null
    // Evento completo, e ainda assim confere: ver "SEMPRE consultar" acima.
    : await conferirNoGateway(gateway, leitura.chargeId, leitura.eventoOriginal)

  if (!evento) {
    logger.info(
      { evento: 'webhook_gateway_sem_efeito', gateway: chave, tenant_id: String(tenantId), referencia },
      'notificacao consultada e sem mudanca de dinheiro'
    )
    return { autorizado: true, tratado: false, motivo: 'sem_efeito' }
  }

  return aplicarEvento(chave, tenantId, evento)
}

/**
 * Consulta a cobranca e traduz o estado atual.
 *
 * Existe para o caso em que o gateway mandou tudo: a consulta e o que impede
 * uma notificacao forjada de marcar fatura como paga.
 */
async function conferirNoGateway(
  gateway: GatewayDeCobranca,
  chargeId: string,
  eventoOriginal: string
): Promise<EventoDeCobranca | null> {
  const r = await gateway.consultarCobranca(chargeId)
  if (!r.ok) return null
  return {
    chargeId: r.dados.id,
    status: r.dados.status,
    valorPago: r.dados.status === 'pago' ? r.dados.valor : null,
    // Ate 30/08/2026 esta linha era `pagoEm: null`, e jogava fora a data que
    // o proprio gateway acabara de informar. Quem gravava caia no relogio do
    // momento, entao um pagamento recuperado dias depois por
    // `conferir-cobrancas` entrava com a data de HOJE — e na virada do mes
    // isso muda de qual mes a receita e.
    pagoEm: r.dados.pagoEm,
    eventoOriginal,
  }
}

/**
 * Aplica o evento a fatura.
 *
 * A fatura e procurada por `(tenant_id, provider, provider_id)`. O `tenant_id`
 * NAO e decorativo: sem ele, uma empresa poderia mexer na fatura de outra
 * mandando a notificacao para o endereco dela — e o id de cobranca de um
 * gateway nao e globalmente unico entre contas.
 */
async function aplicarEvento(
  chave: string,
  tenantId: bigint,
  evento: EventoDeCobranca
): Promise<ResultadoDoWebhook> {
  const fatura = await prisma.invoices.findFirst({
    where: { tenant_id: tenantId, provider: chave, provider_id: evento.chargeId },
    select: { id: true, status: true, valor: true, client_id: true },
  })
  if (!fatura) return { autorizado: true, tratado: false, motivo: 'fatura_desconhecida' }

  // A baixa inteira — status, data, pagamento, reativacao, estorno — mora em
  // `cobrancas/baixa-pelo-gateway.ts`, a mesma que a conferencia diaria e o
  // botao "Conferir" usam. Ver o cabecalho de la.
  const { mudou, para } = await aplicarEstadoDoGateway(tenantId, fatura, chave, evento)
  if (!mudou) return { autorizado: true, tratado: false, motivo: 'sem_mudanca' }

  logger.info(
    {
      evento: 'webhook_gateway_aplicado', gateway: chave, tenant_id: String(tenantId),
      invoice_id: String(fatura.id), de: fatura.status, para, origem: evento.eventoOriginal,
    },
    'fatura atualizada por notificacao de gateway'
  )
  return { autorizado: true, tratado: true }
}
