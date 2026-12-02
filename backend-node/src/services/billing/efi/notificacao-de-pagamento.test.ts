import { describe, it, expect } from 'vitest'
import { adaptadorEfiCom } from './efi.adaptador.js'
import { EfiCliente } from './efi-cliente.js'

/**
 * A EFI AVISOU O PAGAMENTO — E O RASTOR NAO DEU BAIXA EM NADA.
 *
 * ─── O que aconteceu, em producao, em 17/09/2026 ─────────────────────
 *
 * A fatura 31 (empresa 62) foi emitida na Efi de PRODUCAO as 11:26 e paga por
 * PIX as 11:32. A Efi chamou `POST /api/webhooks/cobranca/efi/62` duas vezes,
 * o RASTOR consultou a notificacao nas duas, respondeu 200 nas duas — e a
 * fatura continuou `pendente`, com `data_pagamento` vazia. O log dizia:
 *
 *     webhook_gateway_sem_efeito — "notificacao consultada e sem mudanca de
 *     dinheiro"
 *
 * Nao havia erro em lugar nenhum. O aviso chegava, a consulta funcionava, e o
 * sistema concluia que nada tinha mudado.
 *
 * ─── A causa: `status` e um OBJETO ───────────────────────────────────
 *
 *     status: { current: 'paid', previous: 'waiting' }
 *
 * `STATUS_PARA_RASTOR[String(ultima.status)]` procurava a chave
 * `'[object Object]'`, nao achava, e `resolverWebhook` devolvia `null`.
 *
 * ─── Por que nenhum teste tinha pego ─────────────────────────────────
 *
 * Os testes de webhook existiam desde 23/08 e montavam o corpo a partir da
 * DOCUMENTACAO, com `status: 'paid'` — string. Eles provavam o casador, e nao
 * o formato. Por isso o corpo abaixo e o REAL, copiado de
 * `GET /v1/notification/3d7729e5-a63c-4b9c-abb7-6bff47c735dc`.
 *
 * E a mesma licao ja registrada em `memory/guarda-de-texto-prova-que-reprova.md`:
 * o teste tem de provar o EXTRATOR, e nao so o casador.
 */

/** `GET /v1/notification/:token` da cobranca 1065310713, paga. */
const NOTIFICACAO_REAL = [
  {
    id: 1, type: 'charge', custom_id: '31',
    status: { current: 'new', previous: null },
    identifiers: { charge_id: 1065310713 },
    created_at: '2026-09-17 11:26:26',
  },
  {
    id: 2, type: 'charge', custom_id: '31',
    status: { current: 'waiting', previous: 'new' },
    identifiers: { charge_id: 1065310713 },
    created_at: '2026-09-17 11:26:26',
  },
  {
    id: 3, type: 'charge', custom_id: '31',
    status: { current: 'paid', previous: 'waiting' },
    identifiers: { charge_id: 1065310713 },
    created_at: '2026-09-17 11:32:40',
    value: 500,
    received_by_bank_at: '2026-09-17',
  },
]

function efiComNotificacao(corpo: unknown) {
  const api = new EfiCliente({
    clientId: 'id', clientSecret: 'seg',
    baseUrl: 'https://cobrancas.api.efipay.com.br', homologacao: false,
    tenantId: BigInt(62),
  })
  // @ts-expect-error substituicao proposital para teste
  api.chamar = async () => ({ success: true, http_code: 200, data: corpo })
  return adaptadorEfiCom(api)
}

/** O que o webhook da Efi traz no corpo: so o token. */
const AVISO = { notification: '3d7729e5-a63c-4b9c-abb7-6bff47c735dc', code: 6 }

describe('Efí — o aviso de pagamento vira baixa', () => {
  it('o webhook pede consulta, e a referência é o token', () => {
    const leitura = efiComNotificacao(NOTIFICACAO_REAL).interpretarWebhook!(AVISO)
    expect(leitura).not.toBeNull()
    expect(leitura!.referencia).toBe('3d7729e5-a63c-4b9c-abb7-6bff47c735dc')
  })

  // ─── A PROVA DO DEFEITO ──────────────────────────────────────────
  it('o corpo REAL vira um evento PAGO', async () => {
    // Com o defeito de volta (`String(ultima.status)`), este teste reprova:
    // `resolverWebhook` devolve `null` e a fatura nunca sai de pendente.
    const evento = await efiComNotificacao(NOTIFICACAO_REAL)
      .resolverWebhook!({ referencia: AVISO.notification, eventoOriginal: 'efi.notification' })

    expect(evento, 'a notificação real precisa virar evento').not.toBeNull()
    expect(evento!.status).toBe('pago')
    expect(evento!.chargeId).toBe('1065310713')
    expect(evento!.valorPago, 'R$ 5,00, e não 500').toBe(5)
    expect(evento!.eventoOriginal, 'sem [object Object]').toBe('efi.paid')
  })

  it('a data do pagamento é a do evento, em Brasília', async () => {
    // 11:32:40 em Sao Paulo e 14:32:40 UTC. Se o fuso vier do container, uma
    // maquina em UTC grava 11:32:40Z — tres horas antes do pagamento.
    const evento = await efiComNotificacao(NOTIFICACAO_REAL)
      .resolverWebhook!({ referencia: AVISO.notification, eventoOriginal: 'efi.notification' })

    expect(evento!.pagoEm?.toISOString()).toBe('2026-09-17T14:32:40.000Z')
  })

  it('lê a ÚLTIMA entrada, e não a primeira', async () => {
    // A primeira entrada desta mesma notificacao e `new`. Ler o comeco do
    // historico diria "pendente" sobre uma cobranca paga — e devolveria o
    // cliente a regua de cobranca depois de ele ter pago.
    const so2 = NOTIFICACAO_REAL.slice(0, 2)
    const evento = await efiComNotificacao(so2)
      .resolverWebhook!({ referencia: AVISO.notification, eventoOriginal: 'efi.notification' })
    expect(evento!.status).toBe('pendente')
    expect(evento!.valorPago, 'sem pagamento, valor nenhum — nem zero').toBeNull()
  })

  it('status em STRING continua funcionando', async () => {
    // Se a Efi simplificar o formato, o adaptador nao pode voltar a ficar mudo.
    const emString = [{
      ...NOTIFICACAO_REAL[2], status: 'paid',
    }]
    const evento = await efiComNotificacao(emString)
      .resolverWebhook!({ referencia: AVISO.notification, eventoOriginal: 'efi.notification' })
    expect(evento!.status).toBe('pago')
  })

  it('status desconhecido não vira baixa', async () => {
    // Inventar um status e melhor recusar: dar `pago` por engano libera um
    // veiculo bloqueado e some com a fatura do relatorio de inadimplencia.
    const estranho = [{ ...NOTIFICACAO_REAL[2], status: { current: 'inventado', previous: 'waiting' } }]
    const evento = await efiComNotificacao(estranho)
      .resolverWebhook!({ referencia: AVISO.notification, eventoOriginal: 'efi.notification' })
    expect(evento).toBeNull()
  })
})
