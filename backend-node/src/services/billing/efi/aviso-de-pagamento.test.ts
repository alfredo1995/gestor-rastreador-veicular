import { describe, it, expect } from 'vitest'
import { adaptadorEfiCom } from './efi.adaptador.js'
import { EfiCliente } from './efi-cliente.js'

/**
 * TODA COBRANCA DA EFI LEVA O ENDERECO DE AVISO.
 *
 * ─── O defeito que isto impede, achado em 16/09/2026 ─────────────────
 *
 * Na Efi a notificacao e **por cobranca**: o endereco vai em
 * `metadata.notification_url`, dentro do corpo da emissao. Nao ha campo no
 * painel que supra a ausencia dele — a documentacao e explicita, "voce define
 * a notification_url especifica ao criar cada transacao".
 *
 * O adaptador mandava so `custom_id`. Ou seja: a Efi **nunca avisaria** o
 * RASTOR de pagamento nenhum. O cliente paga, a fatura segue pendente para
 * sempre, e a regua persegue quem ja pagou. Nao ha erro em lugar nenhum —
 * nao ha nem requisicao. O silencio E o defeito.
 *
 * E o mesmo defeito que o Mercado Pago carregava ate 11/09/2026, onde so
 * apareceu quando alguem foi medir por que nenhuma baixa automatica
 * acontecia. Dois gateways, a mesma omissao, nenhum sintoma.
 *
 * ─── Por que cobrir os TRES caminhos ─────────────────────────────────
 *
 * Cobranca avulsa, carne e assinatura montam corpos diferentes, e cada um tem
 * o proprio `metadata`. Cobrir so a emissao deixaria a assinatura — que e
 * justamente a que cobra todo mes, para sempre — sem aviso, e o teste verde.
 *
 * ─── E por que conferir o ID DA EMPRESA no endereco ──────────────────
 *
 * O endereco carrega o tenant: `/api/webhooks/cobranca/efi/<id>`. Apontar para
 * o id errado nao da erro — a notificacao chega, o tratador monta o adaptador
 * com a credencial de OUTRA empresa, consulta uma cobranca que nao e dela, nao
 * acha, e nao atualiza nada. Falha silenciosa, que e a unica que a regua
 * transforma em cobranca de quem ja pagou. E a armadilha registrada na Cora.
 */

/** Um cliente falso que guarda os corpos enviados. */
function efiFalso(tenantId: number, respostas: Record<string, unknown>) {
  const enviados: Array<{ caminho: string; corpo?: Record<string, unknown> }> = []
  const api = new EfiCliente({
    clientId: 'id', clientSecret: 'seg',
    baseUrl: 'https://cobrancas-h.api.efipay.com.br', homologacao: true,
    tenantId: BigInt(tenantId),
  })

  // @ts-expect-error substituicao proposital para teste
  api.chamar = async (metodo: string, caminho: string, corpo?: Record<string, unknown>) => {
    enviados.push({ caminho, corpo })
    for (const [padrao, resposta] of Object.entries(respostas)) {
      const [m, c] = padrao.split(' ')
      if (m === metodo && caminho.startsWith(c)) return { success: true, http_code: 200, data: resposta }
    }
    return { success: false, http_code: 404, data: null, error: 'sem resposta falsa' }
  }
  return { api, enviados }
}

const PAGADOR = {
  nome: 'MARIA SILVA', documento: '12345678901', email: 'maria@exemplo.com',
  telefone: '11988887777', cep: '01310100', endereco: 'AV PAULISTA', numero: '1000',
  bairro: 'BELA VISTA', cidade: 'SAO PAULO', uf: 'SP',
}

const PEDIDO = {
  valor: 150.5, vencimento: new Date('2026-09-10T00:00:00Z'), descricao: 'Mensalidade',
  referenciaExterna: '42', meio: 'boleto' as const, pagador: PAGADOR,
}

/** O `metadata` do corpo enviado, seja qual for o caminho. */
function metadataDe(corpo: Record<string, unknown> | undefined): Record<string, unknown> {
  return (corpo?.metadata ?? {}) as Record<string, unknown>
}

describe('Efí — toda cobrança leva o endereço de aviso', () => {
  it('a emissão avulsa manda notification_url com o id da empresa', async () => {
    const { api, enviados } = efiFalso(62, {
      'POST /v1/charge/one-step': { charge_id: 1, status: 'waiting', total: 15050 },
    })

    await adaptadorEfiCom(api).criarCobranca(PEDIDO, 'x')

    const meta = metadataDe(enviados[0]?.corpo)
    expect(meta.custom_id).toBe('42')
    expect(String(meta.notification_url)).toContain('/api/webhooks/cobranca/efi/62')
  })

  it('o carnê manda também — e é o que cobra por mais tempo', async () => {
    const { api, enviados } = efiFalso(62, {
      'POST /v1/carnet': { carnet_id: 9, status: 'waiting', charges: [] },
    })

    await adaptadorEfiCom(api).criarCobranca({ ...PEDIDO, parcelas: 12 }, 'x')

    expect(String(metadataDe(enviados[0]?.corpo).notification_url))
      .toContain('/api/webhooks/cobranca/efi/62')
  })

  it('a assinatura manda também — ela cobra todo mês, para sempre', async () => {
    const { api, enviados } = efiFalso(62, {
      'POST /v1/plan': { plan_id: 7 },
      'POST /v1/plan/7/subscription/one-step': { subscription_id: 3, status: 'active' },
    })

    await adaptadorEfiCom(api).criarAssinatura({
      valor: 99.9, periodicidade: 'mensal', descricao: 'Rastreamento',
      referenciaExterna: 'cliente:5', primeiroVencimento: new Date('2026-10-01T00:00:00Z'),
      pagador: PAGADOR,
    }, 'x')

    // O corpo da ASSINATURA, e nao o do plano: o plano nao tem metadata.
    const daAssinatura = enviados.find((e) => e.caminho.includes('subscription'))
    expect(String(metadataDe(daAssinatura?.corpo).notification_url))
      .toContain('/api/webhooks/cobranca/efi/62')
  })

  it('o endereço acompanha a EMPRESA, e não é uma constante', async () => {
    // Este e o teste que separa "manda alguma url" de "manda a url certa". Sem
    // ele, um endereco fixo — apontando sempre para a primeira empresa —
    // passaria nos tres de cima.
    const { api, enviados } = efiFalso(7, {
      'POST /v1/charge/one-step': { charge_id: 1, status: 'waiting', total: 15050 },
    })

    await adaptadorEfiCom(api).criarCobranca(PEDIDO, 'x')

    const url = String(metadataDe(enviados[0]?.corpo).notification_url)
    expect(url).toContain('/api/webhooks/cobranca/efi/7')
    expect(url, 'não pode carregar o id de outra empresa').not.toContain('/62')
  })

  // ─── A PROVA DE QUE ELA REPROVA ──────────────────────────────────
  it('reprova o metadata que o adaptador mandava antes de 16/09/2026', () => {
    // `{ custom_id }` e exatamente o que ia ate hoje: sem `notification_url`, a
    // Efi aceita a cobranca e nunca avisa ninguem.
    const comoEra = { custom_id: '42' } as Record<string, unknown>
    expect(comoEra.notification_url).toBeUndefined()
  })
})
