/**
 * A DATA DO PAGAMENTO, que a consulta jogava fora.
 *
 * ─── O defeito, achado em 30/08/2026 ──────────────────────────────────
 *
 * `CobrancaNoGateway` nao tinha campo para "quando foi pago", e
 * `conferirNoGateway` devolvia `pagoEm: null` fixo. Quem gravava caia no
 * `new Date()` do momento — a hora em que a notificacao chegou.
 *
 * Enquanto o webhook chega na hora isso quase nao aparece. O caminho que
 * expoe e o outro: `conferir-cobrancas` roda todo dia as 07:00 justamente
 * para recuperar notificacao PERDIDA, e ali o pagamento pode ter acontecido
 * dias antes. Registrado com a data de hoje, ele entra no mes errado — e na
 * virada do mes isso muda de qual competencia e a receita.
 *
 * O adaptador SEMPRE soube a data: `dataDoPagamento` existe desde a v6.6.0 e
 * era usada so no caminho do webhook. Ela nao estava faltando; estava sendo
 * descartada uma funcao adiante.
 */

import { describe, it, expect } from 'vitest'
import { adaptadorAsaasCom } from './asaas.adaptador.js'
import type { AsaasService } from '../asaas-service.js'

/** Um AsaasService que devolve a cobranca pedida e nada mais. */
function asaasQueDevolve(charge: Record<string, unknown>): AsaasService {
  return {
    getCharge: async () => ({ success: true, data: charge }),
    // Sem PIX e sem boleto: `montarCobranca` tolera falha nas duas, e o que
    // se mede aqui e a data.
    getPixQrCode: async () => ({ success: false, data: null }),
    getBoletoLine: async () => ({ success: false, data: null }),
  } as unknown as AsaasService
}

type WebhookDoAsaas = { id?: string; url?: string; enabled?: boolean; interrupted?: boolean }

/** Um AsaasService que so sabe listar webhooks. */
function asaasComWebhooks(lista: WebhookDoAsaas[] | null): AsaasService {
  return {
    listWebhooks: async () =>
      lista === null
        ? { success: false, data: null, error: 'HTTP 401' }
        : { success: true, data: { data: lista } },
  } as unknown as AsaasService
}

const LIGADO: WebhookDoAsaas = { id: 'w1', url: 'https://painel/api/webhooks/cobranca/asaas/2', enabled: true, interrupted: false }

const BASE = {
  id: 'pay_x1',
  billingType: 'BOLETO',
  value: 5,
  dueDate: '2026-08-31',
  invoiceUrl: 'https://www.asaas.com/i/x1',
  bankSlipUrl: 'https://www.asaas.com/b/pdf/x1',
}

describe('consulta ao Asaas: a data do pagamento vem junto', () => {
  it('cobranca paga devolve a data que o Asaas informou', async () => {
    const g = adaptadorAsaasCom(asaasQueDevolve({ ...BASE, status: 'RECEIVED', paymentDate: '2026-08-28' }))
    const r = await g.consultarCobranca('pay_x1')

    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.dados.status).toBe('pago')
    // O dia importa mais que a hora: e ele que decide a competencia.
    expect(r.dados.pagoEm?.toISOString().slice(0, 10)).toBe('2026-08-28')
  })

  it('`clientPaymentDate` ganha de `paymentDate`', async () => {
    // O Asaas manda as duas: `paymentDate` e quando o dinheiro caiu na conta,
    // `clientPaymentDate` e quando o CLIENTE pagou. Para dizer se ele pagou
    // dentro do prazo, quem vale e a segunda.
    const g = adaptadorAsaasCom(asaasQueDevolve({
      ...BASE, status: 'RECEIVED', paymentDate: '2026-08-30', clientPaymentDate: '2026-08-28',
    }))
    const r = await g.consultarCobranca('pay_x1')

    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.dados.pagoEm?.toISOString().slice(0, 10)).toBe('2026-08-28')
  })

  it('recebida em dinheiro tambem e pagamento, e tambem tem data', async () => {
    const g = adaptadorAsaasCom(asaasQueDevolve({
      ...BASE, status: 'RECEIVED_IN_CASH', paymentDate: '2026-08-30',
    }))
    const r = await g.consultarCobranca('pay_x1')

    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.dados.status).toBe('pago')
    expect(r.dados.pagoEm).not.toBeNull()
  })

  it('cobranca PENDENTE nao inventa data', async () => {
    // Sem isto, um `new Date()` de conveniencia faria toda cobranca em aberto
    // parecer paga hoje para quem le so o campo.
    const g = adaptadorAsaasCom(asaasQueDevolve({ ...BASE, status: 'PENDING' }))
    const r = await g.consultarCobranca('pay_x1')

    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.dados.status).toBe('pendente')
    expect(r.dados.pagoEm).toBeNull()
  })
})

describe('o gateway ainda vai avisar quando alguem pagar?', () => {
  it('webhook ligado e nao interrompido esta ATIVO', async () => {
    const r = await adaptadorAsaasCom(asaasComWebhooks([LIGADO])).estadoDoWebhook!()
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.dados.ativo).toBe(true)
    expect(r.dados.url).toContain('/webhooks/cobranca/asaas/2')
  })

  it('DESLIGADO conta como mudo, e diz que esta desligado', async () => {
    const r = await adaptadorAsaasCom(asaasComWebhooks([{ ...LIGADO, enabled: false }])).estadoDoWebhook!()
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.dados.ativo).toBe(false)
    expect(r.dados.motivo).toContain('desligado')
  })

  it('INTERROMPIDO conta como mudo mesmo estando ligado', async () => {
    // Este e o caso que uma leitura so de `enabled` deixaria passar: o Asaas
    // desiste de entregar depois de falhas seguidas e marca `interrupted`,
    // sem mexer em `enabled`. O estado achado em 30/08/2026 tinha os dois
    // errados, mas poderia ter so este.
    const r = await adaptadorAsaasCom(asaasComWebhooks([{ ...LIGADO, interrupted: true }])).estadoDoWebhook!()
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.dados.ativo).toBe(false)
    expect(r.dados.motivo).toContain('interrompido')
  })

  it('nenhum webhook cadastrado tambem e mudo', async () => {
    // Sem erro e sem quem avise. Ler lista vazia como "esta tudo bem" seria o
    // mesmo defeito que custou 42 horas de mapa congelado noutro modulo.
    const r = await adaptadorAsaasCom(asaasComWebhooks([])).estadoDoWebhook!()
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.dados.ativo).toBe(false)
    expect(r.dados.motivo).toContain('nenhum webhook cadastrado')
  })

  it('basta UM entregando — conta com webhook de nota fiscal ao lado nao e acusada', async () => {
    const r = await adaptadorAsaasCom(asaasComWebhooks([
      { id: 'nf', url: 'https://outro', enabled: false },
      LIGADO,
    ])).estadoDoWebhook!()
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.dados.ativo).toBe(true)
  })

  it('consulta que falha NAO vira "ativo" nem "mudo" — vira erro', async () => {
    // A diferenca importa: `ok: false` cai em `naoVerificaveis` no verificador,
    // e nao no contador que o vigia usa. "Nao consegui perguntar" nao pode
    // acusar ninguem nem absolver ninguem.
    const r = await adaptadorAsaasCom(asaasComWebhooks(null)).estadoDoWebhook!()
    expect(r.ok).toBe(false)
  })
})
