/**
 * "NAO CONSEGUI VERIFICAR" NAO PODE VIRAR "ESTA TUDO BEM".
 *
 * ─── O que este arquivo protege ───────────────────────────────────────
 *
 * O verificador existe por causa do webhook do Asaas que passou dias
 * `enabled: false, interrupted: true` sem ninguem saber (30/08/2026). Mas ele
 * so tem valor se a resposta dele distinguir tres coisas que se parecem:
 *
 *   ativo            perguntei, e o gateway vai avisar
 *   desligado        perguntei, e o gateway NAO vai avisar   <- acusa
 *   nao verificavel  nao consegui perguntar                  <- nao acusa,
 *                                                               e nao absolve
 *
 * Somar o terceiro ao primeiro seria repetir, na cobranca, o defeito que este
 * mesmo dia corrigiu na sincronizacao: `listar()` devolvia o mesmo `null` para
 * "a plataforma recusou" e para "a plataforma nao tem nada", e o relatorio
 * saia identico — `0 registros, 0 falhas` — nos dois casos. Custou 42 horas de
 * mapa congelado com todo alarme verde.
 *
 * Os dubles substituem o banco e o registro de gateways. O que se testa aqui e
 * a CLASSIFICACAO, que e onde o defeito moraria.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

const empresas = vi.fn()
vi.mock('../config/database.js', () => ({
  prisma: { tenants: { findMany: () => empresas() } },
}))

const gateway = vi.fn()
vi.mock('../services/billing/registro.js', () => ({
  gatewayDaEmpresa: (...a: unknown[]) => gateway(...a),
}))

const { conferirWebhooksDeCobranca, webhooksDeCobrancaMudos, _esquecerConferenciaDeWebhook } =
  await import('./conferir-webhook-de-cobranca.js')

const UMA_EMPRESA = [{ id: 2n, integ_billing_tipo: 'asaas' }]

/** Um gateway que responde o estado pedido. */
function respondendo(estado: { ativo: boolean; url?: string | null; motivo?: string }) {
  return { gateway: { estadoDoWebhook: async () => ({ ok: true, dados: { url: null, ...estado } }) } }
}

beforeEach(() => {
  _esquecerConferenciaDeWebhook()
  empresas.mockReset()
  gateway.mockReset()
  empresas.mockResolvedValue(UMA_EMPRESA)
})

describe('conferencia do webhook de cobranca', () => {
  it('gateway que vai avisar conta como ativo e nao acusa ninguem', async () => {
    gateway.mockResolvedValue(respondendo({ ativo: true, url: 'https://painel/api/webhooks/cobranca/asaas/2' }))

    const r = await conferirWebhooksDeCobranca({ forcar: true })

    expect(r.ativos).toBe(1)
    expect(r.desligados).toEqual([])
    expect(r.naoVerificaveis).toEqual([])
  })

  it('gateway mudo e acusado, com o motivo e a empresa', async () => {
    gateway.mockResolvedValue(respondendo({
      ativo: false,
      url: 'https://painel/api/webhooks/cobranca/asaas/2',
      motivo: 'desligado e interrompido pelo Asaas apos falhas de entrega',
    }))

    const r = await conferirWebhooksDeCobranca({ forcar: true })

    expect(r.desligados).toHaveLength(1)
    expect(r.desligados[0]?.tenantId).toBe('2')
    expect(r.desligados[0]?.gateway).toBe('asaas')
    // O motivo tem de chegar a quem vai consertar: "desligado" se resolve na
    // tela, "interrompido" quer dizer que o endpoint esteve fora e precisa ser
    // reativado. Sem ele, a pessoa vai para o lugar errado.
    expect(r.desligados[0]?.motivo).toContain('interrompido')
    expect(r.ativos).toBe(0)
    expect(await webhooksDeCobrancaMudos()).toBe(1)
  })

  it('gateway que NAO SABE responder nao conta como ativo nem como mudo', async () => {
    // O caso central. Os quatro gateways nao exercitados caem aqui, e se
    // fossem somados aos ativos o vigia diria "tudo certo" sobre uma cobranca
    // que ninguem verificou.
    gateway.mockResolvedValue({ gateway: { /* sem estadoDoWebhook */ } })

    const r = await conferirWebhooksDeCobranca({ forcar: true })

    expect(r.ativos).toBe(0)
    expect(r.desligados).toEqual([])
    expect(r.naoVerificaveis).toHaveLength(1)
    expect(r.naoVerificaveis[0]?.motivo).toContain('nao sabe informar')
    // E o vigia nao acusa: nao ha o que consertar, ha o que implementar.
    expect(await webhooksDeCobrancaMudos()).toBe(0)
  })

  it('consulta que falha tambem e "nao verificavel", e nao mudo', async () => {
    gateway.mockResolvedValue({
      gateway: { estadoDoWebhook: async () => ({ ok: false, erro: 'HTTP 401' }) },
    })

    const r = await conferirWebhooksDeCobranca({ forcar: true })

    expect(r.desligados).toEqual([])
    expect(r.naoVerificaveis[0]?.motivo).toBe('HTTP 401')
  })

  it('empresa sem gateway montavel nao vira acusacao', async () => {
    gateway.mockResolvedValue({ gateway: null, motivo: 'sem_credencial' })

    const r = await conferirWebhooksDeCobranca({ forcar: true })

    expect(r.desligados).toEqual([])
    expect(r.naoVerificaveis[0]?.motivo).toBe('sem_credencial')
  })

  it('uma empresa que estoura nao derruba a conferencia das outras', async () => {
    empresas.mockResolvedValue([
      { id: 1n, integ_billing_tipo: 'asaas' },
      { id: 2n, integ_billing_tipo: 'asaas' },
    ])
    gateway
      .mockRejectedValueOnce(new Error('credencial ilegivel'))
      .mockResolvedValueOnce(respondendo({ ativo: true }))

    const r = await conferirWebhooksDeCobranca({ forcar: true })

    expect(r.naoVerificaveis).toHaveLength(1)
    expect(r.ativos).toBe(1)
  })

  it('pergunta UMA vez por dia, e nao a cada rodada do vigia', async () => {
    gateway.mockResolvedValue(respondendo({ ativo: true }))

    await conferirWebhooksDeCobranca({ agora: 1_000 })
    await conferirWebhooksDeCobranca({ agora: 1_000 + 60_000 })

    // O vigia acorda a cada 10 min. Sem o intervalo seriam 144 consultas
    // diarias por empresa a um gateway de pagamento, para responder algo que
    // muda por acao humana.
    expect(gateway).toHaveBeenCalledTimes(1)

    await conferirWebhooksDeCobranca({ agora: 1_000 + 25 * 60 * 60 * 1000 })
    expect(gateway).toHaveBeenCalledTimes(2)
  })

  it('duas chamadas ao mesmo tempo abrem UMA consulta so', async () => {
    // A rota de saude e o vigia chamam a mesma funcao. Sem a rodada
    // compartilhada, as duas passariam pela guarda de 24h e consultariam o
    // gateway as duas — anulando o que o intervalo existe para garantir.
    gateway.mockResolvedValue(respondendo({ ativo: true }))

    await Promise.all([
      conferirWebhooksDeCobranca({ forcar: true }),
      conferirWebhooksDeCobranca({ forcar: true }),
    ])

    expect(gateway).toHaveBeenCalledTimes(1)
  })
})
