/**
 * O gateway de cobranca ainda vai nos avisar quando alguem pagar?
 *
 * ─── O defeito que originou este arquivo (30/08/2026) ─────────────────
 *
 * O webhook do Asaas desta instalacao estava, na conta DELES,
 * `enabled: false, interrupted: true` — o gateway tinha desistido de entregar
 * em algum momento e ficado desligado desde entao. Ninguem soube.
 *
 * O estrago desse estado e o pior possivel numa cobranca, porque acontece
 * DEPOIS de a empresa receber: o cliente paga, o RASTOR nao fica sabendo, a
 * fatura segue pendente para sempre e a regua continua perseguindo quem ja
 * pagou. Nao ha erro em lugar nenhum — nao ha nem requisicao.
 *
 * ─── Por que testar o proprio endpoint nao respondia isto ─────────────
 *
 * O aceite de 28/08 deu a protecao do webhook como provada, e estava: um POST
 * forjado nao consegue marcar fatura como paga. Mas esse teste foi feito por
 * MIM, batendo no endpoint. Ele prova que o ENDERECO funciona. O que estava
 * desligado era o REMETENTE, e isso so a conta do gateway sabe.
 *
 * ─── Uma consulta por dia, e por que nao a cada rodada ────────────────
 *
 * O vigia acorda a cada 10 min. Perguntar ali seriam 144 chamadas diarias por
 * empresa a um gateway de pagamento, para responder algo que muda por acao
 * humana e quase nunca. Uma vez por dia e o mesmo criterio — e o mesmo
 * desenho — de `conferir-email.ts`, que abre conexao SMTP de verdade.
 *
 * O intervalo vive em memoria e zera no restart de proposito: deploy e quando
 * a configuracao muda, e e exatamente quando se quer reconferir.
 */

import { prisma } from '../config/database.js'
import { gatewayDaEmpresa } from '../services/billing/registro.js'
import { logger } from '../utils/logger.js'

const INTERVALO_MS = 24 * 60 * 60 * 1000

export interface WebhookConferido {
  tenantId: string
  gateway: string
  /** `false` = o gateway confirmou que nao vai entregar. */
  ativo: boolean
  url: string | null
  motivo?: string
}

export interface ResultadoDaConferenciaDeWebhook {
  /** Gateways que responderam e estao MUDOS. E o que precisa de acao. */
  desligados: WebhookConferido[]
  /**
   * Gateways que nao sabem responder (`estadoDoWebhook` nao implementado) ou
   * cuja consulta falhou.
   *
   * Existe como lista PROPRIA, e nao somado aos ativos, porque "nao consegui
   * verificar" e "verifiquei e esta bom" sao coisas diferentes. Trata-las
   * igual e o defeito que custou 42 horas de mapa congelado em 30/08/2026,
   * noutro modulo: `listar()` devolvia o mesmo `null` para "recusado" e para
   * "vazio", e o relatorio saia identico nos dois casos.
   */
  naoVerificaveis: Array<{ tenantId: string; gateway: string; motivo: string }>
  /** Quantos responderam e estao entregando. */
  ativos: number
}

interface Memoria {
  em: number
  resultado: ResultadoDaConferenciaDeWebhook
}

let ultima: Memoria | null = null
let emAndamento: Promise<ResultadoDaConferenciaDeWebhook> | null = null

/** So para teste: esquece a conferencia do dia. */
export function _esquecerConferenciaDeWebhook(): void {
  ultima = null
  emAndamento = null
}

function vazio(): ResultadoDaConferenciaDeWebhook {
  return { desligados: [], naoVerificaveis: [], ativos: 0 }
}

/**
 * Pergunta a cada gateway configurado se ele ainda entrega.
 *
 * Nao lanca: gateway fora do ar e ocorrencia normal, e derrubar a rodada por
 * causa de uma empresa deixaria as outras sem conferir.
 */
export function conferirWebhooksDeCobranca(
  opts: { agora?: number; forcar?: boolean } = {}
): Promise<ResultadoDaConferenciaDeWebhook> {
  const agora = opts.agora ?? Date.now()
  if (!opts.forcar && ultima && agora - ultima.em < INTERVALO_MS) {
    return Promise.resolve(ultima.resultado)
  }
  // Ja ha uma rodada aberta: espera aquela. Sem isto, duas chamadas quase
  // simultaneas passariam as duas pela guarda de 24h e consultariam o gateway
  // as duas — anulando exatamente o que o intervalo existe para garantir. A
  // rota de saude e o vigia chamam a mesma funcao, e o vigia acorda a cada
  // 10 min.
  if (emAndamento) return emAndamento

  emAndamento = rodar(agora)
  // Limpa ganhando ou perdendo: rodada que falhou e deixou a marca de pe
  // travaria a verificacao para sempre, com sintoma de silencio.
  return emAndamento.finally(() => { emAndamento = null })
}

/** O trabalho de fato. Sempre chamada por `conferirWebhooksDeCobranca`. */
async function rodar(agora: number): Promise<ResultadoDaConferenciaDeWebhook> {
  const empresas = await prisma.tenants.findMany({
    where: { status: 'ativo', integ_billing_tipo: { not: null } },
    select: { id: true, integ_billing_tipo: true },
  })

  const resultado = vazio()

  for (const e of empresas) {
    const chave = e.integ_billing_tipo ?? ''
    const tenantId = String(e.id)
    const item = await conferirUma(e.id, chave)
    if (item.tipo === 'desligado') resultado.desligados.push(item.dados)
    else if (item.tipo === 'ativo') resultado.ativos += 1
    else resultado.naoVerificaveis.push({ tenantId, gateway: chave, motivo: item.motivo })
  }

  ultima = { em: agora, resultado }
  return resultado
}

type Desfecho =
  | { tipo: 'ativo' }
  | { tipo: 'desligado'; dados: WebhookConferido }
  | { tipo: 'nao_verificavel'; motivo: string }

async function conferirUma(tenantId: bigint, chave: string): Promise<Desfecho> {
  try {
    const { gateway, motivo } = await gatewayDaEmpresa(tenantId, chave)
    if (!gateway) return { tipo: 'nao_verificavel', motivo: motivo ?? 'sem_gateway' }

    // Gateway que nao sabe responder NAO conta como ativo. Ver o comentario de
    // `naoVerificaveis`.
    if (!gateway.estadoDoWebhook) {
      return { tipo: 'nao_verificavel', motivo: 'este gateway nao sabe informar o estado do webhook' }
    }

    const r = await gateway.estadoDoWebhook()
    if (!r.ok) return { tipo: 'nao_verificavel', motivo: r.erro }
    if (r.dados.ativo) return { tipo: 'ativo' }

    const dados: WebhookConferido = {
      tenantId: String(tenantId),
      gateway: chave,
      ativo: false,
      url: r.dados.url,
      motivo: r.dados.motivo,
    }
    logger.warn(
      { evento: 'webhook_de_cobranca_mudo', tenant_id: String(tenantId), gateway: chave, motivo: r.dados.motivo },
      'o gateway nao vai avisar quando o cliente pagar'
    )
    return { tipo: 'desligado', dados }
  } catch (e) {
    return { tipo: 'nao_verificavel', motivo: e instanceof Error ? e.message : String(e) }
  }
}

/** Quantos gateways configurados estao mudos. Consumido pelo vigia. */
export async function webhooksDeCobrancaMudos(): Promise<number> {
  const r = await conferirWebhooksDeCobranca()
  return r.desligados.length
}
