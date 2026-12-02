import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'
import { CHAVES_DE_GATEWAY, ehGatewayConhecido } from '../../services/billing/registro.js'

/**
 * O WEBHOOK DE GATEWAY, POR CONTRATO.
 *
 * `porta.ts` define `interpretarWebhook` e `resolverWebhook` desde 21/08/2026,
 * e ate 23/08 **nada em producao os chamava**. Um gateway novo emitia cobranca
 * e nunca ficava sabendo que ela tinha sido paga — a fatura ficava pendente
 * para sempre, com a regua perseguindo quem ja pagou.
 *
 * O que estes testes protegem, em ordem de quanto custa errar:
 *
 *  1. **Fatura virar paga sem pagamento.** Nenhum destes gateways tem
 *     assinatura de webhook verificavel, entao o tratador NUNCA acredita no
 *     corpo: ele consulta o gateway antes de mexer em dinheiro. Sem credencial
 *     configurada, a consulta nao acontece e nada muda — que e o que os testes
 *     abaixo exercitam.
 *  2. **Reentrega virar pagamento em duplicidade.**
 *  3. **Endereco invalido derrubar a rota.**
 */

let api: ApiDeTeste
let tenantA: number
const faturasCriadas: bigint[] = []

beforeAll(async () => {
  api = await subirApi()
  tenantA = await tenantDeTeste()
})

afterAll(async () => {
  if (faturasCriadas.length) {
    await prisma.payments.deleteMany({ where: { invoice_id: { in: faturasCriadas } } })
    await prisma.invoices.deleteMany({ where: { id: { in: faturasCriadas } } })
  }
  await api.encerrar()
})

async function criarFatura(provider: string, providerId: string): Promise<bigint> {
  const agora = new Date()
  const inv = await prisma.invoices.create({
    data: {
      tenant_id: BigInt(tenantA),
      valor: 150,
      status: 'pendente',
      vencimento: agora,
      provider,
      provider_id: providerId,
      created_at: agora,
      updated_at: agora,
    },
    select: { id: true },
  })
  faturasCriadas.push(inv.id)
  return inv.id
}

const statusDa = async (id: bigint): Promise<string> =>
  (await prisma.invoices.findUniqueOrThrow({ where: { id }, select: { status: true } })).status

// ────────────────────────────────────────────────────────────

describe('endereço do webhook de gateway', () => {
  /**
   * Gateway inexistente devolve 404, e nao 400: um gateway que recebe 400
   * tende a reenviar; 404 costuma desligar a reentrega, que e o desejado para
   * um endereco que nunca vai funcionar.
   */
  it('gateway desconhecido devolve 404', async () => {
    const r = await api.post('/api/webhooks/cobranca/banco-inventado/1', {}, { token: null })
    expect(r.status).toBe(404)
  })

  it('tenant que não é número devolve 404', async () => {
    const r = await api.post('/api/webhooks/cobranca/cora/abc', {}, { token: null })
    expect(r.status).toBe(404)
  })

  /** Todo gateway do registro tem endereco valido — inclusive os novos. */
  it('todo gateway do registro é aceito no endereço', async () => {
    for (const chave of CHAVES_DE_GATEWAY) {
      expect(ehGatewayConhecido(chave), chave).toBe(true)
      const r = await api.post(`/api/webhooks/cobranca/${chave}/${tenantA}`, {}, { token: null })
      expect(r.status, `${chave} deveria ser um endereco valido`).not.toBe(404)
    }
  })
})

describe('webhook de gateway não move dinheiro sozinho', () => {
  /**
   * O DEFEITO QUE ESTE TRATADOR EXISTE PARA NAO REPETIR.
   *
   * Em 19/08/2026 a revisao encontrou MercadoPago e PayTrackMax aceitando
   * qualquer POST com o `provider_id` certo: a fatura virava paga sem
   * pagamento nenhum, o cliente saia da regua de cobranca e o rastreador podia
   * ser desbloqueado.
   *
   * Aqui a protecao nao e um token: e a CONSULTA. Sem credencial configurada
   * nao ha o que consultar, e nada muda. Com credencial, o que vale e o que o
   * gateway responde — nao o que o remetente afirmou.
   */
  it('POST forjado dizendo "pago" NÃO marca a fatura como paga', async () => {
    const id = await criarFatura('cora', `inv-forjado-${Date.now()}`)
    const inv = await prisma.invoices.findUniqueOrThrow({ where: { id } })

    const r = await api.post(
      `/api/webhooks/cobranca/cora/${tenantA}`,
      { status: 'PAID', paid: true, total_paid: 15000 },
      {
        token: null,
        headers: { 'webhook-event-type': 'invoice.paid', 'webhook-resource-id': String(inv.provider_id) },
      }
    )

    expect(r.status, 'responde 200 para o gateway nao reenviar para sempre').toBe(200)
    expect(await statusDa(id), 'a fatura tem que continuar pendente').toBe('pendente')
    expect(
      await prisma.payments.count({ where: { invoice_id: id } }),
      'nao pode ter nascido pagamento nenhum'
    ).toBe(0)
  })

  /** O mesmo para a Efi, cujo webhook e so um token opaco. */
  it('token de notificação inventado da Efí não faz nada', async () => {
    const id = await criarFatura('efi', `chg-${Date.now()}`)

    const r = await api.post(
      `/api/webhooks/cobranca/efi/${tenantA}`,
      { notification: 'token-que-nao-existe' },
      { token: null }
    )

    expect(r.status).toBe(200)
    expect(await statusDa(id)).toBe('pendente')
  })

  /** E para o Inter, que manda o status no corpo — e por isso e o mais tentador. */
  it('evento do Inter dizendo RECEBIDO não é acreditado sem consulta', async () => {
    const id = await criarFatura('inter', `cs-${Date.now()}`)
    const inv = await prisma.invoices.findUniqueOrThrow({ where: { id } })

    const r = await api.post(
      `/api/webhooks/cobranca/inter/${tenantA}`,
      { cobranca: { codigoSolicitacao: inv.provider_id, situacao: 'RECEBIDO', valorTotalRecebido: 150 } },
      { token: null }
    )

    expect(r.status).toBe(200)
    expect(await statusDa(id), 'o corpo dizia RECEBIDO; sem consulta, nao vale').toBe('pendente')
  })

  /**
   * Empresa sem o gateway configurado responde 200 e nao faz nada. Devolver
   * erro faria o gateway reenviar para sempre uma notificacao que nunca vai
   * ser processada.
   */
  it('empresa sem credencial responde 200 sem agir', async () => {
    const r = await api.post(`/api/webhooks/cobranca/efi/${tenantA}`, { notification: 'x' }, { token: null })
    expect(r.status).toBe(200)
    expect(r.json?.data?.tratado).toBe(false)
    // O motivo distingue "empresa nao configurou" de "consultei e nao mudou
    // nada" — as duas coisas respondem 200 e pedem acoes diferentes de quem
    // for investigar por que a fatura nao baixou.
    expect(r.json?.data?.motivo).toBeTruthy()
  })
})
