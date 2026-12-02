import { describe, it, expect } from 'vitest'
import { adaptadorMercadoPagoCom } from './mercadopago.adaptador.js'
import { MercadoPagoCliente, pareceCredencialDeTeste } from './mercadopago-cliente.js'
import { precisaConsultar, type ConsultaNecessaria } from '../porta.js'

/**
 * O QUE ESTES TESTES PROVAM — E O QUE ELES NAO PROVAM.
 *
 * Provam a TRADUCAO: status, meio, o vencimento com fuso, a exigencia de
 * pagador completo, e o webhook que avisa sem contar. **Nao provam** que os
 * nomes de campo estao certos — nao ha conta Mercado Pago, entao o cliente e
 * falso e responde o que a documentacao diz. `registro.ts` marca
 * `exercitado: false` por isso.
 */

function mpFalso(respostas: Record<string, unknown>) {
  const chamadas: Array<{ metodo: string; caminho: string; corpo?: Record<string, unknown>; idem?: string }> = []
  const api = new MercadoPagoCliente({ accessToken: 'TEST-123' })

  // @ts-expect-error substituicao proposital para teste
  api.chamar = async (metodo: string, caminho: string, corpo?: Record<string, unknown>, idem?: string) => {
    chamadas.push({ metodo, caminho, corpo, idem })
    for (const [padrao, resposta] of Object.entries(respostas)) {
      const [m, c] = padrao.split(' ')
      if (m === metodo && caminho.startsWith(c)) return { success: true, http_code: 200, data: resposta }
    }
    return { success: false, http_code: 404, data: null, error: 'sem resposta falsa' }
  }
  return { api, chamadas }
}

const COMPLETO = {
  nome: 'MARIA DA SILVA', documento: '12345678901', email: 'maria@exemplo.com',
  telefone: '11988887777', cep: '01310100', endereco: 'AV PAULISTA', numero: '1000',
  bairro: 'BELA VISTA', cidade: 'SAO PAULO', uf: 'SP',
}

const PEDIDO = {
  valor: 150.5, vencimento: new Date('2026-09-10T00:00:00Z'), descricao: 'Mensalidade',
  referenciaExterna: 'fat-42', meio: 'boleto' as const, pagador: COMPLETO,
}

// ────────────────────────────────────────────────────────────

describe('Mercado Pago — ambiente', () => {
  /**
   * Nao existe host de sandbox: producao e teste sao a MESMA URL, e o que
   * separa e a credencial. Isso quebra a convencao de Asaas e Efi, onde olhar
   * a URL diz em que ambiente se esta — e significa que trocar a credencial
   * de teste pela de producao comeca a cobrar clientes reais sem que nada na
   * tela mude.
   */
  it('reconhece credencial de teste pelo prefixo TEST-', () => {
    expect(pareceCredencialDeTeste('TEST-1234567890')).toBe(true)
    expect(pareceCredencialDeTeste('  test-abc  ')).toBe(true)
    expect(pareceCredencialDeTeste('APP_USR-1234567890')).toBe(false)
  })
})

describe('Mercado Pago — status', () => {
  const casos: Array<[string, string]> = [
    ['pending', 'pendente'], ['in_process', 'pendente'], ['authorized', 'pendente'],
    ['approved', 'pago'], ['accredited', 'pago'],
    ['rejected', 'cancelado'], ['cancelled', 'cancelado'],
  ]

  for (const [doMp, doRastor] of casos) {
    it(`${doMp} vira ${doRastor}`, async () => {
      const { api } = mpFalso({ 'GET /v1/payments': { id: 1, status: doMp, transaction_amount: 10 } })
      const r = await adaptadorMercadoPagoCom(api).consultarCobranca('1')
      expect(r.ok && r.dados.status).toBe(doRastor)
    })
  }

  /**
   * `charged_back` e onde o Mercado Pago mais se distingue dos outros: ele
   * tem cartao, e chargeback e comum. Somar com `cancelado` esconderia
   * exatamente o numero que alguem precisa acompanhar.
   */
  it('refunded e charged_back viram estornado, nao cancelado', async () => {
    for (const s of ['refunded', 'charged_back']) {
      const { api } = mpFalso({ 'GET /v1/payments': { id: 1, status: s, transaction_amount: 10 } })
      const r = await adaptadorMercadoPagoCom(api).consultarCobranca('1')
      expect(r.ok && r.dados.status, `${s}`).toBe('estornado')
    }
  })
})

describe('Mercado Pago — data do pagamento', () => {
  /**
   * A consulta devolvia `pagoEm: null` FIXO, com o motivo escrito: o adaptador
   * nunca tinha falado com a API, e inventar o nome do campo produziria data
   * errada. Exercitar contra a API de teste em 11/09/2026 mostrou que o campo
   * e `date_approved`, e que `resolverWebhook` ja o lia — eram duas leituras da
   * mesma resposta, e so uma sabia a data.
   *
   * Onde isso custa: `conferir-cobrancas` roda todo dia as 07:00 justamente
   * para recuperar notificacao perdida, e ali o pagamento pode ter acontecido
   * dias antes. Sem a data, quem grava cai no relogio do momento e a receita
   * entra no mes errado.
   */
  it('a consulta traz a data que o Mercado Pago informou, e nao a de hoje', async () => {
    const { api } = mpFalso({
      'GET /v1/payments': {
        id: 1, status: 'approved', transaction_amount: 10,
        date_approved: '2026-09-11T10:30:40.762-04:00',
      },
    })
    const r = await adaptadorMercadoPagoCom(api).consultarCobranca('1')
    expect(r.ok && r.dados.pagoEm?.toISOString()).toBe('2026-09-11T14:30:40.762Z')
  })

  it('cobranca ainda nao paga nao ganha data', async () => {
    const { api } = mpFalso({ 'GET /v1/payments': { id: 1, status: 'pending', transaction_amount: 10 } })
    const r = await adaptadorMercadoPagoCom(api).consultarCobranca('1')
    expect(r.ok && r.dados.pagoEm).toBeNull()
  })
})

describe('Mercado Pago — vencimento', () => {
  /**
   * Duas armadilhas de fuso numa linha so. Meia-noite faria o boleto vencer
   * no comeco do dia do vencimento; `Z` em vez de `-03:00` encurtaria o prazo
   * em tres horas, e quem pagasse as 22h do ultimo dia pagaria vencido.
   */
  it('vence no FIM do dia, com fuso de São Paulo explícito', async () => {
    const { api, chamadas } = mpFalso({ 'POST /v1/payments': { id: 1, status: 'pending', transaction_amount: 150.5 } })
    await adaptadorMercadoPagoCom(api).criarCobranca(PEDIDO, 'cli-1')

    const venc = (chamadas[0].corpo as Record<string, unknown>).date_of_expiration
    expect(venc).toBe('2026-09-10T23:59:59.000-03:00')
  })
})

describe('Mercado Pago — emissão', () => {
  /**
   * O Mercado Pago conta em REAIS DECIMAIS, ao contrario de Efi e Cora, que
   * contam em centavos inteiros. Converter aqui cobraria cem vezes o valor —
   * e o adaptador ao lado faz exatamente o contrario, o que torna o engano
   * facil para quem escrever o terceiro.
   */
  it('manda valor em REAIS, não em centavos', async () => {
    const { api, chamadas } = mpFalso({ 'POST /v1/payments': { id: 1, status: 'pending', transaction_amount: 150.5 } })
    await adaptadorMercadoPagoCom(api).criarCobranca(PEDIDO, 'cli-1')
    expect((chamadas[0].corpo as Record<string, unknown>).transaction_amount).toBe(150.5)
  })

  /**
   * Sem `X-Idempotency-Key`, uma retentativa de rede cria uma SEGUNDA cobranca
   * para a mesma fatura, e o cliente recebe dois boletos do mesmo valor.
   */
  it('manda chave de idempotência na criação', async () => {
    const { api, chamadas } = mpFalso({ 'POST /v1/payments': { id: 1, status: 'pending' } })
    await adaptadorMercadoPagoCom(api).criarCobranca(PEDIDO, 'cli-1')
    expect(chamadas[0].idem).toBe('fat-42')
  })

  it('boleto usa bolbradesco e pix usa pix', async () => {
    for (const [meio, esperado] of [['boleto', 'bolbradesco'], ['pix', 'pix']] as const) {
      const { api, chamadas } = mpFalso({ 'POST /v1/payments': { id: 1, status: 'pending' } })
      await adaptadorMercadoPagoCom(api).criarCobranca({ ...PEDIDO, meio }, 'cli-1')
      expect((chamadas[0].corpo as Record<string, unknown>).payment_method_id).toBe(esperado)
    }
  })

  /**
   * O Mercado Pago exige MAIS do pagador que os outros gateways. Na porta
   * esses campos sao opcionais, porque Asaas e Efi se viram sem eles. Recusar
   * dizendo QUAL campo falta e melhor que deixar o gateway responder 400 com
   * mensagem generica que ninguem consegue agir sobre.
   */
  it('recusa antes de chamar, dizendo qual campo falta', async () => {
    const faltando: Array<[Partial<typeof COMPLETO>, string]> = [
      [{ cep: null }, 'CEP'],
      [{ cidade: null }, 'cidade'],
      [{ uf: null }, 'UF'],
      [{ endereco: null }, 'endereço'],
    ]

    for (const [remocao, esperado] of faltando) {
      const { api, chamadas } = mpFalso({})
      const r = await adaptadorMercadoPagoCom(api).criarCobranca(
        { ...PEDIDO, pagador: { ...COMPLETO, ...remocao } }, 'cli-1')
      expect(r.ok, `deveria recusar sem ${esperado}`).toBe(false)
      expect(!r.ok && r.erro).toContain(esperado)
      expect(chamadas.length, 'nao deveria ter chamado o gateway').toBe(0)
    }
  })

  /** PIX nao imprime boleto, entao nao precisa de endereco. */
  it('PIX não exige endereço', async () => {
    const { api } = mpFalso({ 'POST /v1/payments': { id: 1, status: 'pending' } })
    const r = await adaptadorMercadoPagoCom(api).criarCobranca(
      { ...PEDIDO, meio: 'pix', pagador: { ...COMPLETO, cep: null, endereco: null, cidade: null, uf: null } },
      'cli-1')
    expect(r.ok).toBe(true)
  })

  it('lê QR Code, link e linha digitável da resposta', async () => {
    const { api } = mpFalso({
      'POST /v1/payments': {
        id: 987, status: 'pending', transaction_amount: 150.5, payment_method_id: 'pix',
        date_of_expiration: '2026-09-10T23:59:59.000-03:00',
        point_of_interaction: { transaction_data: {
          qr_code: '00020126...', qr_code_base64: 'QUJD', ticket_url: 'https://mp/pix/987',
        } },
        transaction_details: { external_resource_url: 'https://mp/boleto/987' },
        barcode: { content: '23793.38128 60007.827136 04000.063305 5 96550000015050' },
      },
    })

    const r = await adaptadorMercadoPagoCom(api).criarCobranca({ ...PEDIDO, meio: 'pix' }, 'cli-1')
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.dados.id).toBe('987')
    expect(r.dados.pix?.copiaECola).toBe('00020126...')
    expect(r.dados.pix?.qrcodeBase64, 'o MP já manda base64 puro').toBe('QUJD')
    expect(r.dados.linhaDigitavel).toContain('23793')
    expect(r.dados.vencimento, 'a porta quer só o dia').toBe('2026-09-10')
  })

  /**
   * Carne nao existe no Mercado Pago. `naoSuportado` deixa a tela dizer isso;
   * um erro generico faria parecer indisponibilidade momentanea.
   */
  it('carnê devolve naoSuportado', async () => {
    const r = await adaptadorMercadoPagoCom(mpFalso({}).api).criarCobranca({ ...PEDIDO, parcelas: 3 }, 'cli-1')
    expect(r.ok).toBe(false)
    expect(!r.ok && r.naoSuportado).toBe(true)
  })
})

describe('Mercado Pago — pagador', () => {
  it('procura por e-mail antes de criar', async () => {
    const { api, chamadas } = mpFalso({ 'GET /v1/customers/search': { results: [{ id: 'cus_1' }] } })
    const r = await adaptadorMercadoPagoCom(api).garantirPagador(COMPLETO)
    expect(r.ok && r.dados).toBe('cus_1')
    expect(chamadas.length, 'nao deveria criar quando ja existe').toBe(1)
  })

  it('cria quando não achou', async () => {
    const { api, chamadas } = mpFalso({
      'GET /v1/customers/search': { results: [] },
      'POST /v1/customers': { id: 'cus_novo' },
    })
    const r = await adaptadorMercadoPagoCom(api).garantirPagador(COMPLETO)
    expect(r.ok && r.dados).toBe('cus_novo')
    expect(chamadas.map((c) => c.metodo)).toEqual(['GET', 'POST'])
  })

  /**
   * O MP separa nome em `first_name` e `last_name`, e recusa o segundo vazio.
   * Cliente cadastrado so com o primeiro nome e comum demais para derrubar a
   * emissao por isso.
   */
  it('nome de uma palavra não quebra a separação', async () => {
    const { api, chamadas } = mpFalso({ 'POST /v1/payments': { id: 1, status: 'pending' } })
    await adaptadorMercadoPagoCom(api).criarCobranca(
      { ...PEDIDO, pagador: { ...COMPLETO, nome: 'MARIA' } }, 'cli-1')

    const pagador = (chamadas[0].corpo as Record<string, Record<string, unknown>>).payer
    expect(pagador.first_name).toBe('MARIA')
    expect(pagador.last_name, 'vazio seria recusado pelo MP').toBe('MARIA')
  })

  it('recusa cliente sem e-mail', async () => {
    const r = await adaptadorMercadoPagoCom(mpFalso({}).api).garantirPagador({ ...COMPLETO, email: null })
    expect(r.ok).toBe(false)
  })

  /**
   * O NOME QUE O MERCADO PAGO RECUSA — medido contra a API em 11/09/2026.
   *
   * `POST /v1/customers` devolve `400 invalid parameters` com
   * `cause: [{ code: 108, description: 'the last_name is invalid' }]` para
   * acento, digito, ponto, barra e e-comercial. Aceita letra, espaco, hifen e
   * apostrofo.
   *
   * O caso caro e o ACENTO: `JOSÉ` e recusado, e metade dos clientes
   * brasileiros tem um. Sem a limpeza, a emissao falha para eles com uma
   * mensagem que nao cita nome, campo nem caractere.
   *
   * Estes sao os valores EXATOS que a API respondeu — nao exemplos inventados.
   */
  const NOMES_QUE_O_MP_RECUSA: Array<[string, string, string]> = [
    ['JOSÉ DA SILVA', 'JOSE', 'DA SILVA'],
    ['André Gonçalves', 'Andre', 'Goncalves'],
    ['ALFREDO TESTE 10/09/2026', 'ALFREDO', 'TESTE'],
    ['TRANSPORTES 3 IRMAOS LTDA', 'TRANSPORTES', 'IRMAOS LTDA'],
    ['JOAO SILVA JR.', 'JOAO', 'SILVA JR'],
    ['COMERCIAL J PERES & CIA', 'COMERCIAL', 'J PERES CIA'],
  ]

  for (const [nome, primeiro, resto] of NOMES_QUE_O_MP_RECUSA) {
    it(`limpa "${nome}" antes de mandar ao Mercado Pago`, async () => {
      const { api, chamadas } = mpFalso({
        'GET /v1/customers/search': { results: [] },
        'POST /v1/customers': { id: 'cus_novo' },
        'POST /v1/payments': { id: 1, status: 'pending' },
      })
      const adaptador = adaptadorMercadoPagoCom(api)

      await adaptador.garantirPagador({ ...COMPLETO, nome })
      const cadastro = chamadas[1].corpo as Record<string, unknown>
      expect(cadastro.first_name, 'o cadastro e o endpoint mais rigoroso').toBe(primeiro)
      expect(cadastro.last_name).toBe(resto)

      await adaptador.criarCobranca({ ...PEDIDO, pagador: { ...COMPLETO, nome } }, 'cli-1')
      const pagador = (chamadas[2].corpo as Record<string, Record<string, unknown>>).payer
      expect(pagador.first_name, 'o pagamento leva a MESMA grafia do cadastro').toBe(primeiro)
      expect(pagador.last_name).toBe(resto)
    })
  }

  /** Hifen e apostrofo o Mercado Pago ACEITA — limpar demais estragaria o nome. */
  it('preserva hifen e apostrofo', async () => {
    const { api, chamadas } = mpFalso({ 'POST /v1/payments': { id: 1, status: 'pending' } })
    await adaptadorMercadoPagoCom(api).criarCobranca(
      { ...PEDIDO, pagador: { ...COMPLETO, nome: "MARIA D'ARC TESTE-SILVA" } }, 'cli-1')

    const pagador = (chamadas[0].corpo as Record<string, Record<string, unknown>>).payer
    expect(pagador.first_name).toBe('MARIA')
    expect(pagador.last_name).toBe("D'ARC TESTE-SILVA")
  })

  /**
   * Nome que nao sobrevive a limpeza — so digitos ou simbolos. A cobranca sai
   * com rotulo generico em vez de nao sair: quem paga esta identificado pelo
   * CPF e pelo e-mail, que sao os campos que o gateway usa para achar gente.
   */
  it('nome so de digitos vira rotulo generico, e nao derruba a emissao', async () => {
    const { api, chamadas } = mpFalso({ 'POST /v1/payments': { id: 1, status: 'pending' } })
    const r = await adaptadorMercadoPagoCom(api).criarCobranca(
      { ...PEDIDO, pagador: { ...COMPLETO, nome: '12345 / 67' } }, 'cli-1')

    expect(r.ok).toBe(true)
    const pagador = (chamadas[0].corpo as Record<string, Record<string, unknown>>).payer
    expect(pagador.first_name).toBe('CLIENTE')
    expect(pagador.last_name).toBe('CLIENTE')
  })
})

describe('Mercado Pago — o endereço que o boleto exige', () => {
  /**
   * O Mercado Pago exige os SEIS campos do endereco para boleto registrado, e
   * a recusa dele lista os seis sempre — faltando um ou faltando todos. Quem
   * le nao descobre qual falta, e por isso a conferencia e daqui.
   *
   * Medido em 11/09/2026 emitindo para um cliente real de teste sem numero:
   * a conferencia deixou passar e o MP respondeu a lista inteira.
   */
  const OBRIGATORIOS: Array<[keyof typeof COMPLETO, string]> = [
    ['cep', 'CEP'],
    ['endereco', 'endereço'],
    ['numero', 'número do endereço'],
    ['bairro', 'bairro'],
    ['cidade', 'cidade'],
    ['uf', 'UF'],
  ]

  for (const [campo, rotulo] of OBRIGATORIOS) {
    it(`recusa boleto sem ${rotulo}, dizendo o nome do campo`, async () => {
      const { api, chamadas } = mpFalso({ 'POST /v1/payments': { id: 1, status: 'pending' } })
      const r = await adaptadorMercadoPagoCom(api).criarCobranca(
        { ...PEDIDO, meio: 'boleto', pagador: { ...COMPLETO, [campo]: null } }, 'cli-1')

      expect(r.ok).toBe(false)
      expect(!r.ok && r.erro).toContain(rotulo)
      expect(chamadas.length, 'nem chega a chamar o gateway').toBe(0)
    })
  }

  /** PIX nao imprime boleto nenhum: exigir endereco ali barraria cobranca que sai. */
  it('PIX não exige endereço', async () => {
    const { api } = mpFalso({ 'POST /v1/payments': { id: 1, status: 'pending' } })
    const r = await adaptadorMercadoPagoCom(api).criarCobranca(
      { ...PEDIDO, meio: 'pix', pagador: { ...COMPLETO, cep: null, endereco: null, numero: null, bairro: null } },
      'cli-1')
    expect(r.ok).toBe(true)
  })
})

describe('Mercado Pago — aviso de pagamento', () => {
  /**
   * A cobranca leva o endereco do aviso, para nao depender do painel do MP.
   *
   * Webhook so no painel do gateway e configuracao que, errada, nao produz
   * erro: o cliente paga, a notificacao vai para um 404 e a fatura fica
   * pendente para sempre — com a regua cobrando quem ja pagou. Aconteceu com o
   * Asaas em 28/08/2026 e passou dois dias sem sintoma.
   */
  it('manda o `notification_url` da empresa na cobrança', async () => {
    const { api, chamadas } = mpFalso({ 'POST /v1/payments': { id: 1, status: 'pending' } })
    await adaptadorMercadoPagoCom(api, 5n).criarCobranca(PEDIDO, 'cli-1')

    const corpo = chamadas[0].corpo as Record<string, unknown>
    // O dominio sai de `APP_URL` e muda por instalacao — cravar um aqui seria
    // o mesmo dominio fixo que a guarda de portabilidade existe para pegar. O
    // que este teste afirma e o CAMINHO: gateway certo, empresa certa.
    const aviso = String(corpo.notification_url)
    expect(aviso.startsWith('http')).toBe(true)
    expect(aviso.endsWith('/api/webhooks/cobranca/mercadopago/5')).toBe(true)
  })

  /**
   * Sem empresa nao ha para onde avisar, e mandar um endereco sem o id faria o
   * tratador nao saber de qual credencial e a notificacao. A cobranca sai
   * igual — o campo simplesmente nao vai.
   */
  it('sem empresa, a cobrança sai sem o campo em vez de sair com endereço quebrado', async () => {
    const { api, chamadas } = mpFalso({ 'POST /v1/payments': { id: 1, status: 'pending' } })
    const r = await adaptadorMercadoPagoCom(api).criarCobranca(PEDIDO, 'cli-1')

    expect(r.ok).toBe(true)
    expect(chamadas[0].corpo).not.toHaveProperty('notification_url')
  })
})

describe('Mercado Pago — webhook', () => {
  /**
   * O corpo e `{ action, data: { id } }` — sem status e sem valor. Dizer
   * "pago" so porque chegou `payment.updated` marcaria como paga uma fatura
   * que acabou de ser REJEITADA.
   */
  it('avisa sem contar: devolve pendência de consulta', () => {
    const leitura = adaptadorMercadoPagoCom(mpFalso({}).api)
      .interpretarWebhook({ action: 'payment.updated', data: { id: '999' } }, {})
    expect(precisaConsultar(leitura)).toBe(true)
    expect((leitura as ConsultaNecessaria).referencia).toBe('999')
  })

  it('evento que não é de pagamento não é lido', () => {
    const a = adaptadorMercadoPagoCom(mpFalso({}).api)
    expect(a.interpretarWebhook({ action: 'plan.updated', data: { id: '1' } }, {})).toBeNull()
    expect(a.interpretarWebhook({ action: 'payment.updated' }, {})).toBeNull()
    expect(a.interpretarWebhook({}, {})).toBeNull()
  })

  it('consulta o pagamento e traduz o que achou', async () => {
    const { api } = mpFalso({
      'GET /v1/payments': {
        id: 999, status: 'approved', transaction_amount: 150.5,
        date_approved: '2026-09-05T14:20:00.000-03:00',
      },
    })
    const evento = await adaptadorMercadoPagoCom(api).resolverWebhook!({
      referencia: '999', eventoOriginal: 'payment.updated',
    })

    expect(evento?.status).toBe('pago')
    expect(evento?.chargeId).toBe('999')
    expect(evento?.valorPago).toBe(150.5)
    expect(evento?.pagoEm?.toISOString()).toBe('2026-09-05T17:20:00.000Z')
  })

  it('pagamento rejeitado NÃO vira pago', async () => {
    const { api } = mpFalso({ 'GET /v1/payments': { id: 999, status: 'rejected', transaction_amount: 150.5 } })
    const evento = await adaptadorMercadoPagoCom(api).resolverWebhook!({
      referencia: '999', eventoOriginal: 'payment.updated',
    })
    expect(evento?.status).toBe('cancelado')
    expect(evento?.valorPago, 'nao pagou, entao nao ha valor pago').toBeNull()
  })
})

describe('Mercado Pago — capacidades', () => {
  it('declara assinatura sim, carnê não', () => {
    const cap = adaptadorMercadoPagoCom(mpFalso({}).api).capacidades
    expect(cap.assinatura).toBe(true)
    expect(cap.carne, 'o Mercado Pago nao tem carne').toBe(false)
    expect(cap.cartao).toBe(true)
  })
})
