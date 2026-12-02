import { describe, it, expect } from 'vitest'
import { adaptadorCoraCom } from './cora.adaptador.js'
import { CoraCliente, emCentavos, emReais } from './cora-cliente.js'
import { precisaConsultar, type ConsultaNecessaria } from '../porta.js'

/**
 * O QUE ESTES TESTES PROVAM — E O QUE ELES NAO PROVAM.
 *
 * Provam a TRADUCAO: centavos, status, o carne, o webhook que vem SEM CORPO e
 * o `emv` sem imagem de QR Code.
 *
 * **Nao provam os nomes de campo**, porque o cliente aqui e falso — e foi
 * exatamente por isso que estes 23 testes conviveram, por 24 dias, com um
 * adaptador em que NENHUMA emissao podia dar certo: a Cora exige UUID no
 * `Idempotency-Key` e ele mandava `String(invoice.id)`, e um cliente falso
 * aceita qualquer string num cabecalho.
 *
 * Quem prova a porta e `scripts/exercicio-cora.mjs`, contra a API real em
 * stage. Desde 16/09/2026 `registro.ts` marca `exercitado: true`.
 */

function coraFalso(respostas: Record<string, unknown>) {
  const chamadas: Array<{
    metodo: string; caminho: string; corpo?: Record<string, unknown>
    opcoes?: { idempotencia?: string; timeoutSegundos?: number }
  }> = []

  const api = new CoraCliente({
    clientId: 'id', certificado: 'cert', chavePrivada: 'key',
    baseUrl: '', stage: true, tenantId: BigInt(1),
  })

  // @ts-expect-error substituicao proposital para teste
  api.chamar = async (metodo, caminho, corpo, opcoes) => {
    chamadas.push({ metodo, caminho, corpo, opcoes })
    for (const [padrao, resposta] of Object.entries(respostas)) {
      const [m, c] = padrao.split(' ')
      if (m === metodo && caminho.startsWith(c)) {
        const r = resposta as Record<string, unknown>
        if (r.__erro) return { success: false, http_code: 422, data: null, error: 'erro', codigo: r.__erro }
        return { success: true, http_code: 200, data: resposta }
      }
    }
    return { success: false, http_code: 404, data: null, error: 'sem resposta falsa' }
  }

  return { api, chamadas }
}

const PAGADOR = {
  nome: 'MARIA SILVA', documento: '12345678901', email: 'maria@exemplo.com',
  telefone: '11988887777', cep: '01310100', endereco: 'AV PAULISTA', numero: '1000',
  bairro: 'BELA VISTA', cidade: 'SAO PAULO', uf: 'SP',
}

const PEDIDO = {
  valor: 10.01, vencimento: new Date('2026-09-10T00:00:00Z'), descricao: 'Mensalidade',
  referenciaExterna: 'fat-42', meio: 'boleto' as const, pagador: PAGADOR,
}

// ────────────────────────────────────────────────────────────

describe('Cora — centavos', () => {
  /**
   * A Cora conta em CENTAVOS INTEIROS e o Mercado Pago, na pasta ao lado,
   * conta em REAIS. Confundir os dois cobra cem vezes o valor — ou um
   * centesimo dele — e o erro nao aparece com numeros redondos.
   */
  it('converte sem perder centavo', () => {
    expect(emCentavos(10.01)).toBe(1001)
    expect(emCentavos(19.99)).toBe(1999)
    expect(emReais(1001)).toBe(10.01)
  })

  it('manda o valor em centavos no corpo da fatura', async () => {
    const { api, chamadas } = coraFalso({ 'POST /v2/invoices': { id: 'inv_1', status: 'OPEN', total_amount: 1001 } })
    await adaptadorCoraCom(api).criarCobranca(PEDIDO, '12345678901')

    const servicos = (chamadas[0].corpo as Record<string, unknown>).services as Array<Record<string, unknown>>
    expect(servicos[0].amount).toBe(1001)
  })
})

describe('Cora — status', () => {
  const casos: Array<[string, string]> = [
    ['OPEN', 'pendente'], ['DRAFT', 'pendente'],
    ['PAID', 'pago'],
    ['LATE', 'atrasado'], ['OVERDUE', 'atrasado'],
    ['CANCELLED', 'cancelado'],
  ]

  for (const [daCora, doRastor] of casos) {
    it(`${daCora} vira ${doRastor}`, async () => {
      const { api } = coraFalso({ 'GET /v2/invoices': { id: 'inv_1', status: daCora, total_amount: 100 } })
      const r = await adaptadorCoraCom(api).consultarCobranca('inv_1')
      expect(r.ok && r.dados.status).toBe(doRastor)
    })
  }
})

describe('Cora — emissão', () => {
  it('pede as duas formas de pagamento e manda idempotência', async () => {
    const { api, chamadas } = coraFalso({ 'POST /v2/invoices': { id: 'inv_1', status: 'OPEN', total_amount: 1001 } })
    await adaptadorCoraCom(api).criarCobranca(PEDIDO, '12345678901')

    const corpo = chamadas[0].corpo as Record<string, unknown>
    expect(corpo.payment_forms).toEqual(['BANK_SLIP', 'PIX'])
    expect(chamadas[0].opcoes?.idempotencia, 'sem isso, retentativa vira 2o boleto').toBe('fat-42')
  })

  /**
   * A Cora nao devolve a imagem do QR Code, so o `emv` (copia-e-cola). A porta
   * ja nasceu com `qrcodeBase64` anulavel prevendo isto — `null` aqui e o
   * comportamento correto, e nao dado faltando.
   */
  it('lê o emv do Pix e deixa a imagem nula', async () => {
    const { api } = coraFalso({
      'POST /v2/invoices': {
        id: 'inv_9', status: 'OPEN', total_amount: 1001,
        payment_terms: { due_date: '2026-09-10' },
        payment_options: {
          bank_slip: { digitable: '34191.79001 01043.510047', url: 'https://cora/boleto.pdf' },
          pix: { emv: '00020126...5204' },
        },
      },
    })

    const r = await adaptadorCoraCom(api).criarCobranca(PEDIDO, '12345678901')
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.dados.pix?.copiaECola).toBe('00020126...5204')
    expect(r.dados.pix?.qrcodeBase64, 'a Cora nao manda imagem').toBeNull()
    expect(r.dados.linhaDigitavel).toContain('34191')
    expect(r.dados.vencimento).toBe('2026-09-10')
  })

  it('cartão devolve naoSuportado', async () => {
    const r = await adaptadorCoraCom(coraFalso({}).api).criarCobranca({ ...PEDIDO, meio: 'cartao' }, 'x')
    expect(r.ok).toBe(false)
    expect(!r.ok && r.naoSuportado).toBe(true)
  })

  /**
   * Endereco pela metade e recusado pela Cora com erro de validacao que nao
   * diz qual metade faltou. Mandar so quando esta completo evita a recusa.
   */
  it('só manda endereço quando está completo', async () => {
    const { api, chamadas } = coraFalso({ 'POST /v2/invoices': { id: 'i', status: 'OPEN' } })
    await adaptadorCoraCom(api).criarCobranca(
      { ...PEDIDO, pagador: { ...PAGADOR, cidade: null } }, 'x')

    const cliente = (chamadas[0].corpo as Record<string, Record<string, unknown>>).customer
    expect(cliente.address).toBeUndefined()
  })
})

describe('Cora — carnê', () => {
  it('usa /installments e devolve a PRIMEIRA parcela como a cobrança', async () => {
    const { api, chamadas } = coraFalso({
      'POST /v2/invoices/installments': {
        document_url: 'https://cora/carne.pdf',
        result: [
          { id: 'p1', status: 'OPEN', total_amount: 3333, payment_options: { bank_slip: { digitable: '111' } } },
          { id: 'p2', status: 'DRAFT', total_amount: 3333 },
          { id: 'p3', status: 'DRAFT', total_amount: 3333 },
        ],
      },
    })

    const r = await adaptadorCoraCom(api).criarCobranca({ ...PEDIDO, valor: 100, parcelas: 3 }, 'x')
    expect(chamadas[0].caminho).toBe('/v2/invoices/installments')
    expect(r.ok && r.dados.id, 'a 1a parcela e a unica registrada na hora').toBe('p1')
    expect(r.ok && r.dados.parcelas).toEqual(['p1', 'p2', 'p3'])
    expect(r.ok && r.dados.linkBoleto).toBe('https://cora/carne.pdf')
  })

  /**
   * A Cora leva ate ~40s no carne: so a primeira parcela e registrada na hora.
   * Com o timeout padrao de 30s, um carne que DEU CERTO seria marcado como
   * falha — e a retentativa criaria um segundo carne.
   */
  it('pede timeout folgado, porque o carnê demora', async () => {
    const { api, chamadas } = coraFalso({
      'POST /v2/invoices/installments': { result: [{ id: 'p1', status: 'OPEN' }] },
    })
    await adaptadorCoraCom(api).criarCobranca({ ...PEDIDO, parcelas: 3 }, 'x')
    expect(chamadas[0].opcoes?.timeoutSegundos).toBeGreaterThanOrEqual(60)
  })

  it('recusa acima de 24 parcelas antes de chamar', async () => {
    const { api, chamadas } = coraFalso({})
    const r = await adaptadorCoraCom(api).criarCobranca({ ...PEDIDO, parcelas: 36 }, 'x')
    expect(r.ok).toBe(false)
    expect(!r.ok && r.erro).toContain('24')
    expect(chamadas.length).toBe(0)
  })
})

describe('Cora — cancelamento', () => {
  it('cancela por DELETE', async () => {
    const { api, chamadas } = coraFalso({ 'DELETE /v2/invoices': {} })
    const r = await adaptadorCoraCom(api).cancelarCobranca('inv_1')
    expect(r.ok).toBe(true)
    expect(chamadas[0].metodo).toBe('DELETE')
  })

  /**
   * `REC-0006` e "ja foi pago" — nao e falha de comunicacao. A acao de quem
   * opera e completamente diferente nos dois casos, e "erro ao cancelar"
   * mandaria a pessoa tentar de novo para sempre.
   */
  it('boleto já pago vira mensagem própria, não erro genérico', async () => {
    const { api } = coraFalso({ 'DELETE /v2/invoices': { __erro: 'REC-0006' } })
    const r = await adaptadorCoraCom(api).cancelarCobranca('inv_1')
    expect(r.ok).toBe(false)
    expect(!r.ok && r.erro).toContain('já foi pago')
  })
})

describe('Cora — webhook sem corpo', () => {
  /**
   * O POST da Cora chega com `content-length: 0`. Tudo vem em cabecalho. Um
   * adaptador que so olhasse o corpo veria `{}` e concluiria "nao e meu" — e a
   * notificacao de pagamento seria descartada em silencio.
   */
  it('lê os CABEÇALHOS, porque o corpo vem vazio', () => {
    const leitura = adaptadorCoraCom(coraFalso({}).api).interpretarWebhook({}, {
      'webhook-event-type': 'invoice.paid',
      'webhook-resource-id': 'inv_77',
    })
    expect(precisaConsultar(leitura)).toBe(true)
    expect((leitura as ConsultaNecessaria).referencia).toBe('inv_77')
    expect((leitura as ConsultaNecessaria).eventoOriginal).toBe('invoice.paid')
  })

  it('evento que não é de fatura não é lido', () => {
    const a = adaptadorCoraCom(coraFalso({}).api)
    expect(a.interpretarWebhook({}, { 'webhook-event-type': 'transfer.completed', 'webhook-resource-id': 'x' })).toBeNull()
    expect(a.interpretarWebhook({}, { 'webhook-event-type': 'invoice.paid' })).toBeNull()
    expect(a.interpretarWebhook({}, {})).toBeNull()
  })

  /**
   * O valor NAO vem no webhook — so consultando a fatura. E o motivo de
   * `resolverWebhook` existir: sem a consulta, `valorPago` seria sempre nulo e
   * a conciliacao nao teria com o que comparar.
   */
  it('consulta a fatura para saber quanto entrou', async () => {
    const { api } = coraFalso({
      'GET /v2/invoices': {
        id: 'inv_77', status: 'PAID', total_amount: 15000, total_paid: 15000,
        payments: [{ amount: 15000, paid_at: '2026-09-05' }],
      },
    })

    const evento = await adaptadorCoraCom(api).resolverWebhook!({
      referencia: 'inv_77', eventoOriginal: 'invoice.paid',
    })

    expect(evento?.status).toBe('pago')
    expect(evento?.valorPago, 'centavos voltam a reais').toBe(150)
    expect(evento?.pagoEm?.toISOString(), 'data sem hora vira meio-dia UTC').toBe('2026-09-05T12:00:00.000Z')
  })

  /**
   * O status da FATURA manda sobre o evento: se a Cora avisou `invoice.paid`
   * mas a fatura consultada esta cancelada, quem tem razao e a consulta.
   */
  it('o status consultado vence o evento do cabeçalho', async () => {
    const { api } = coraFalso({ 'GET /v2/invoices': { id: 'inv_77', status: 'CANCELLED', total_amount: 100 } })
    const evento = await adaptadorCoraCom(api).resolverWebhook!({
      referencia: 'inv_77', eventoOriginal: 'invoice.paid',
    })
    expect(evento?.status).toBe('cancelado')
    expect(evento?.valorPago).toBeNull()
  })
})

describe('Cora — capacidades', () => {
  it('declara carnê sim, cartão e assinatura não', () => {
    const cap = adaptadorCoraCom(coraFalso({}).api).capacidades
    expect(cap.carne, 'a Cora faz carne de ate 24 parcelas').toBe(true)
    expect(cap.cartao).toBe(false)
    expect(cap.assinatura).toBe(false)
  })

  it('assinatura devolve naoSuportado, e não erro', async () => {
    const a = adaptadorCoraCom(coraFalso({}).api)
    const r = await a.criarAssinatura({
      valor: 100, primeiroVencimento: new Date(), periodicidade: 'mensal',
      descricao: 'x', referenciaExterna: 'y', meio: 'boleto', pagador: PAGADOR,
    }, 'x')
    expect(!r.ok && r.naoSuportado).toBe(true)
  })
})

// ────────────────────────────────────────────────────────────

describe('Cora — o webhook esta cadastrado?', () => {
  const ENDPOINT_BOM = {
    id: 'end_1', url: 'https://painel.rastor.com.br/api/webhooks/cobranca/cora/62',
    resource: 'invoice', trigger: '*', active: true,
  }

  it('reconhece o endpoint que cobre invoice/paid', async () => {
    const { api } = coraFalso({ 'GET /endpoints': [ENDPOINT_BOM] })
    const r = await adaptadorCoraCom(api).estadoDoWebhook!()
    expect(r.ok).toBe(true)
    expect(r.ok && r.dados.ativo).toBe(true)
    // A url volta para quem confere se aponta para ESTA instalacao, e nao
    // para o painel de outra empresa.
    expect(r.ok && r.dados.url).toContain('/webhooks/cobranca/cora/62')
  })

  it('aceita o gatilho `paid` explicito, e nao so o `*`', async () => {
    const { api } = coraFalso({ 'GET /endpoints': [{ ...ENDPOINT_BOM, trigger: 'paid' }] })
    const r = await adaptadorCoraCom(api).estadoDoWebhook!()
    expect(r.ok && r.dados.ativo).toBe(true)
  })

  it('conta vazia e MUDA, e diz isso', async () => {
    const { api } = coraFalso({ 'GET /endpoints': [] })
    const r = await adaptadorCoraCom(api).estadoDoWebhook!()
    expect(r.ok && r.dados.ativo).toBe(false)
    expect(r.ok && r.dados.motivo).toContain('nenhum endpoint')
  })

  it('endpoint de OUTRO RECURSO nao conta como ativo', async () => {
    // O caso que a logica do Asaas ("basta um ativo") aprovaria: a conta tem
    // webhook vivo, e ele nunca vai disparar num pagamento. Esta e a razao de
    // o metodo existir separado, e nao copiado.
    const { api } = coraFalso({
      'GET /endpoints': [{ ...ENDPOINT_BOM, resource: 'transfer', trigger: '*' }],
    })
    const r = await adaptadorCoraCom(api).estadoDoWebhook!()
    expect(r.ok && r.dados.ativo).toBe(false)
    expect(r.ok && r.dados.motivo).toContain('transfer/*')
  })

  it('endpoint de invoice com gatilho que NAO cobre pagamento e mudo', async () => {
    // `created` dispara quando a fatura nasce e nunca quando ela e paga —
    // que e o unico evento capaz de dar baixa.
    const { api } = coraFalso({
      'GET /endpoints': [{ ...ENDPOINT_BOM, trigger: 'created' }],
    })
    const r = await adaptadorCoraCom(api).estadoDoWebhook!()
    expect(r.ok && r.dados.ativo).toBe(false)
    expect(r.ok && r.dados.motivo).toContain('invoice/created')
  })

  it('endpoint certo porem INATIVO e mudo', async () => {
    const { api } = coraFalso({ 'GET /endpoints': [{ ...ENDPOINT_BOM, active: false }] })
    const r = await adaptadorCoraCom(api).estadoDoWebhook!()
    expect(r.ok && r.dados.ativo).toBe(false)
    expect(r.ok && r.dados.motivo).toContain('inativo')
  })

  it('falha de rede NAO vira "mudo" — vira "nao sei"', async () => {
    // A diferenca importa: `conferir-webhook-de-cobranca` conta separado quem
    // esta desligado e quem nao soube responder. Confundir os dois foi o que
    // deixou a sincronizacao 42 horas quebrada com todo alarme verde.
    const { api } = coraFalso({})
    const r = await adaptadorCoraCom(api).estadoDoWebhook!()
    expect(r.ok).toBe(false)
  })
})
