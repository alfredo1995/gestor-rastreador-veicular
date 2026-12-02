/**
 * Reativacao do rastreamento quando o cliente PAGA.
 *
 * ─── Por que este arquivo existe ──────────────────────────────────────
 *
 * A regua sabia suspender e nao sabia devolver. `dunning.bloqueio.ts` ja
 * aceitava `suspender: false`, mas o unico caminho que o chamava assim era um
 * passo AGENDADO da regua — isto e, o desbloqueio dependia de o calendario
 * alcancar o cliente, e nao de ele ter pago.
 *
 * O webhook, que e quem descobre o pagamento, marcava a fatura como paga e
 * parava ali. Duas linhas de `webhooks.routes.ts` diziam, em comentario, que
 * o pagamento "pode desbloquear rastreador". Eram comentario: nenhuma chamada
 * existia. Na pratica, o cliente pagava e continuava sem ver o proprio
 * veiculo ate um passo de calendario alcanca-lo — que e o pior desfecho
 * possivel de uma cobranca, porque acontece DEPOIS de a empresa ter recebido.
 *
 * ─── As duas guardas, que sao o que torna isto correto ────────────────
 *
 * 1. SO REATIVA QUEM ESTAVA BLOQUEADO. O bloqueio nao deixa marca local: ele
 *    poe `disabled: true` na plataforma, e nada no RASTOR registra "este
 *    cliente esta suspenso". Sem essa guarda, todo pagamento escreveria na
 *    plataforma uma vez por veiculo do cliente — quarenta chamadas HTTP para
 *    reativar quem nunca foi suspenso. A evidencia do bloqueio esta em
 *    `dunning_executions`, e e de la que ela e lida.
 *
 * 2. NAO REATIVA QUEM AINDA DEVE. Cliente com tres faturas vencidas que paga
 *    UMA continua inadimplente. Reativar no primeiro pagamento ensinaria a
 *    pagar a mais barata para destravar o servico, e a empresa perderia a
 *    unica alavanca que tem.
 *
 * ─── O que NAO esta aqui ──────────────────────────────────────────────
 *
 * Nada de corte de motor. Este modulo mexe no mesmo `disabled` da plataforma
 * que `dunning.bloqueio.ts` — ver o cabecalho de la para a diferenca entre os
 * tres "bloqueios" do sistema.
 *
 * Com `TRACKING_SOMENTE_LEITURA` ligada o bloqueio nunca chega a acontecer
 * (grava `plataforma_somente_leitura`), e por isso a guarda 1 tambem nao
 * dispara a reativacao. As duas pontas ficam coerentes sozinhas.
 */

import { prisma } from '../../config/database.js'
import { logger } from '../../utils/logger.js'
import { blockClientDevices } from './dunning.bloqueio.js'
import type { BloqueadorDeDispositivos } from './dunning.worker.js'

/** Status que `dunning.bloqueio.ts` grava quando a suspensao REALMENTE ocorreu. */
const BLOQUEOU = ['rastreador_bloqueado', 'rastreador_parcial']

/** Status que ele grava quando a reativacao REALMENTE ocorreu. */
const REATIVOU = ['rastreamento_reativado', 'reativacao_parcial']

export interface ResultadoDaReativacao {
  /** O que aconteceu, em uma palavra — vai para o log e para `dunning_executions`. */
  status: string
  /** Legivel, para quem for ler o historico da fatura. */
  detalhe: string
}

/**
 * Reativa o rastreamento do dono desta fatura, se e somente se ele estava
 * suspenso e nao deve mais nada vencido.
 *
 * NAO LANCA. O chamador e sempre um webhook de gateway: derrubar a resposta
 * por causa da reativacao faria o gateway reentregar a notificacao, e a
 * reentrega tentaria gravar o pagamento de novo. Trocar "cliente segue
 * bloqueado" por "pagamento reprocessado em laco" e piorar.
 *
 * `desbloquear` e injetavel pelo mesmo motivo que no worker: deixa o teste
 * rodar sem rede. `hoje` tambem, porque comparar vencimento com
 * `new Date()` implicito ja produziu teste que passa de manha e falha a noite.
 */
export async function reativarAposPagamento(
  tenantId: bigint,
  invoiceId: bigint,
  desbloquear: BloqueadorDeDispositivos = blockClientDevices,
  hoje: Date = new Date()
): Promise<ResultadoDaReativacao> {
  try {
    const decisao = await decidir(tenantId, invoiceId, hoje)

    if (decisao.acao === 'nada') return decisao.resultado

    if (decisao.acao === 'negar') {
      // Fica registrado mesmo negando: quem abrir o historico precisa
      // entender por que o cliente pagou e continuou suspenso.
      await registrar(tenantId, invoiceId, decisao.stepId, 'reativacao_negada', decisao.detalhe)
      return { status: 'reativacao_negada', detalhe: decisao.detalhe }
    }

    const linhas: string[] = []
    const status = await desbloquear(tenantId, decisao.clientId, (m) => linhas.push(m), false)
    const detalhe = `reativado por pagamento da fatura ${invoiceId}. ${linhas.join(' | ')}`.trim()
    await registrar(tenantId, invoiceId, decisao.stepId, status, detalhe)

    logger.info(
      {
        evento: 'reativacao_por_pagamento',
        tenant_id: String(tenantId),
        invoice_id: String(invoiceId),
        client_id: String(decisao.clientId),
        status,
      },
      'rastreamento reativado apos pagamento'
    )
    return { status, detalhe }
  } catch (e: unknown) {
    const err = e as { message?: string }
    logger.error(
      {
        evento: 'reativacao_por_pagamento_falhou',
        tenant_id: String(tenantId),
        invoice_id: String(invoiceId),
        erro: err.message ?? '-',
      },
      'falha ao reativar rastreamento apos pagamento'
    )
    return { status: 'reativacao_falha', detalhe: err.message ?? 'erro desconhecido' }
  }
}

type Decisao =
  | { acao: 'nada'; resultado: ResultadoDaReativacao }
  | { acao: 'negar'; stepId: bigint; detalhe: string }
  | { acao: 'reativar'; stepId: bigint; clientId: bigint }

/**
 * As duas guardas, separadas de quem age.
 *
 * Ficam aqui para que a decisao possa ser lida — e testada — sem passar pelo
 * desbloqueio. Quem le esta funcao ve, em ordem, TODAS as razoes para nao
 * reativar; na versao anterior elas estavam intercaladas com a acao, e a
 * ultima delas ficava a trinta linhas da primeira.
 */
async function decidir(tenantId: bigint, invoiceId: bigint, hoje: Date): Promise<Decisao> {
  const fatura = await prisma.invoices.findFirst({
    where: { id: invoiceId, tenant_id: tenantId },
    select: { id: true, client_id: true },
  })
  if (!fatura?.client_id) {
    return { acao: 'nada', resultado: { status: 'sem_cliente', detalhe: 'fatura sem cliente vinculado' } }
  }
  const clientId = fatura.client_id

  // ── Guarda 1: estava bloqueado?
  const ultima = await ultimoEventoDeSuspensao(tenantId, clientId)
  if (!ultima) {
    return {
      acao: 'nada',
      resultado: { status: 'nao_estava_bloqueado', detalhe: 'nenhuma suspensao registrada para o cliente' },
    }
  }
  if (REATIVOU.includes(ultima.status)) {
    return {
      acao: 'nada',
      resultado: { status: 'ja_reativado', detalhe: 'a ultima acao de suspensao ja havia sido revertida' },
    }
  }

  // ── Guarda 2: ainda deve alguma coisa?
  const vencida = await outraFaturaVencida(tenantId, clientId, invoiceId, hoje)
  if (vencida) {
    return {
      acao: 'negar',
      stepId: ultima.dunning_step_id,
      detalhe: `mantido suspenso: fatura ${vencida} continua vencida`,
    }
  }

  return { acao: 'reativar', stepId: ultima.dunning_step_id, clientId }
}

/**
 * O evento de suspensao mais recente do CLIENTE — bloqueio ou reativacao,
 * o que tiver vindo por ultimo.
 *
 * Uma consulta so, e nao duas: perguntar "houve bloqueio?" e depois "houve
 * reativacao depois dele?" abre a janela em que as duas respostas descrevem
 * momentos diferentes. Ordenando por `id` alem de `executado_em` porque duas
 * execucoes da mesma rodada compartilham o timestamp ate o segundo.
 *
 * `dunning_executions` nao tem relacao declarada no schema, entao o join e
 * escrito a mao — mesmo caminho que `dunning.worker.ts` usa.
 */
async function ultimoEventoDeSuspensao(
  tenantId: bigint,
  clientId: bigint
): Promise<{ dunning_step_id: bigint; status: string } | null> {
  const rows = await prisma.$queryRaw<Array<{ dunning_step_id: bigint; status: string }>>`
    SELECT e.dunning_step_id, e.status
      FROM dunning_executions e
      JOIN dunning_steps s ON s.id = e.dunning_step_id AND s.tenant_id = e.tenant_id
      JOIN invoices i      ON i.id = e.invoice_id AND i.tenant_id = e.tenant_id
     WHERE e.tenant_id = ${tenantId}
       AND i.client_id = ${clientId}
       AND s.acao IN ('bloquear', 'desbloquear')
       AND e.status IN (${BLOQUEOU[0]}, ${BLOQUEOU[1]}, ${REATIVOU[0]}, ${REATIVOU[1]})
     ORDER BY e.executado_em DESC, e.id DESC
     LIMIT 1
  `
  return rows[0] ?? null
}

/** Outra fatura do mesmo cliente, ainda pendente e ja vencida. Devolve o id. */
async function outraFaturaVencida(
  tenantId: bigint,
  clientId: bigint,
  exceto: bigint,
  hoje: Date
): Promise<string | null> {
  const outra = await prisma.invoices.findFirst({
    where: {
      tenant_id: tenantId,
      client_id: clientId,
      id: { not: exceto },
      status: 'pendente',
      vencimento: { lt: hoje },
    },
    select: { id: true },
    orderBy: { vencimento: 'asc' },
  })
  return outra ? String(outra.id) : null
}

/**
 * Grava a reativacao no MESMO historico do bloqueio.
 *
 * Reaproveita o `dunning_step_id` do passo que suspendeu porque a coluna e
 * obrigatoria e porque e isso que a linha significa: aquele passo foi
 * revertido. Quem abrir o historico da fatura ve a suspensao e, embaixo, o
 * que a desfez — sem precisar cruzar duas tabelas.
 */
async function registrar(
  tenantId: bigint,
  invoiceId: bigint,
  stepId: bigint,
  status: string,
  detalhes: string
): Promise<void> {
  await prisma.dunning_executions.create({
    data: {
      tenant_id: tenantId,
      invoice_id: invoiceId,
      dunning_step_id: stepId,
      executado_em: new Date(),
      status,
      detalhes,
    },
  })
}
