import { describe, it, expect, beforeEach } from 'vitest'
import { adaptadorEfiCom } from './efi.adaptador.js'
import { EfiCliente, emCentavos, emReais } from './efi-cliente.js'
import { limparTokens } from '../cache-de-token.js'
import { precisaConsultar, type ConsultaNecessaria } from '../porta.js'

/**
 * O QUE ESTES TESTES PROVAM — E O QUE ELES NAO PROVAM.
 *
 * Provam a TRADUCAO, que e o que o adaptador acrescenta: status da Efi virando
 * status do RASTOR, reais virando centavos, data sem hora nao andando um dia
 * para tras, carne montando as parcelas, webhook lendo a ULTIMA entrada do
 * historico e nao a primeira.
 *
 * **Nao provam que os nomes de campo estao certos.** Nao havia conta Efi
 * quando isto foi escrito, entao o cliente e falso e responde o que a
 * documentacao diz que a Efi responde. Se a Efi chamar `charge_id` de outra
 * coisa, estes testes continuam verdes e a emissao falha em producao — e por
 * isso que `registro.ts` marca `exercitado: false` e a tela avisa.
 *
 * Essa distincao e o ponto: um teste sobre cliente falso nao vira "o gateway
 * funciona". Ele vira "a traducao esta certa SE a resposta for esta".
 */

/** Cliente falso: responde por (metodo, caminho) e registra o que recebeu. */
function efiFalso(respostas: Record<string, unknown>) {
  const chamadas: Array<{ metodo: string; caminho: string; corpo?: Record<string, unknown> }> = []

  const api = new EfiCliente({
    clientId: 'id', clientSecret: 'segredo', baseUrl: '', homologacao: true, tenantId: BigInt(1),
  })

  // @ts-expect-error substituicao proposital para teste
  api.chamar = async (metodo: string, caminho: string, corpo?: Record<string, unknown>) => {
    chamadas.push({ metodo, caminho, corpo })
    for (const [padrao, resposta] of Object.entries(respostas)) {
      const [m, c] = padrao.split(' ')
      if (m === metodo && caminho.startsWith(c)) {
        return { success: true, http_code: 200, data: resposta }
      }
    }
    return { success: false, http_code: 404, data: null, error: 'sem resposta falsa para ' + padraoDe(metodo, caminho) }
  }

  return { api, chamadas }
}

const padraoDe = (m: string, c: string): string => `${m} ${c}`

const PAGADOR = {
  nome: 'MARIA SILVA', documento: '12345678901', email: 'maria@exemplo.com',
  telefone: '11988887777', cep: null, endereco: null, numero: null,
  bairro: null, cidade: null, uf: null,
}

beforeEach(() => { limparTokens() })

// ────────────────────────────────────────────────────────────

describe('Efí — centavos', () => {
  /**
   * A Efi conta em CENTAVOS INTEIROS. Errar isto cobra cem vezes o valor, e o
   * erro NAO aparece em teste que use numeros redondos — por isso os casos
   * abaixo tem centavos de verdade.
   */
  it('converte reais para centavos sem perder centavo', () => {
    expect(emCentavos(10.01)).toBe(1001)
    expect(emCentavos(0.1)).toBe(10)
    expect(emCentavos(1234.56)).toBe(123456)
    // 19.99 * 100 da 1998.9999999999998 em ponto flutuante. Sem arredondar,
    // truncar daria 1998 — um centavo a menos em toda fatura.
    expect(emCentavos(19.99)).toBe(1999)
  })

  it('volta de centavos para reais', () => {
    expect(emReais(1001)).toBe(10.01)
    expect(emReais(123456)).toBe(1234.56)
  })
})

describe('Efí — status', () => {
  const casos: Array<[string, string]> = [
    ['new', 'pendente'], ['waiting', 'pendente'],
    ['paid', 'pago'], ['approved', 'pago'],
    ['unpaid', 'atrasado'],
    ['canceled', 'cancelado'], ['expired', 'cancelado'],
  ]

  for (const [daEfi, doRastor] of casos) {
    it(`${daEfi} vira ${doRastor}`, async () => {
      const { api } = efiFalso({ 'GET /v1/charge': { charge_id: 1, status: daEfi, total: 5000 } })
      const r = await adaptadorEfiCom(api).consultarCobranca('1')
      expect(r.ok && r.dados.status).toBe(doRastor)
    })
  }

  /**
   * `refunded` e `contested` sao ESTORNO, nao cancelamento: cancelado nunca
   * foi pago, estornado foi pago e o dinheiro voltou. Somar os dois esconderia
   * chargeback no relatorio de recebimento — a mesma regra do Asaas.
   */
  it('refunded e contested viram estornado, nao cancelado', async () => {
    for (const s of ['refunded', 'contested']) {
      const { api } = efiFalso({ 'GET /v1/charge': { charge_id: 1, status: s, total: 100 } })
      const r = await adaptadorEfiCom(api).consultarCobranca('1')
      expect(r.ok && r.dados.status, `${s} deveria ser estornado`).toBe('estornado')
    }
  })

  /**
   * `settled` e baixa manual feita no painel da Efi. E dinheiro reconhecido:
   * trata-lo como pendente deixaria a regua perseguindo quem ja acertou.
   */
  it('settled (baixa manual no painel da Efí) vira pago', async () => {
    const { api } = efiFalso({ 'GET /v1/charge': { charge_id: 1, status: 'settled', total: 100 } })
    const r = await adaptadorEfiCom(api).consultarCobranca('1')
    expect(r.ok && r.dados.status).toBe('pago')
  })
})

describe('Efí — pagador', () => {
  it('recusa cliente sem documento antes de chamar a API', async () => {
    const { api, chamadas } = efiFalso({})
    const r = await adaptadorEfiCom(api).garantirPagador({ ...PAGADOR, documento: null })
    expect(r.ok).toBe(false)
    expect(chamadas.length, 'nao deveria ter chamado a Efí').toBe(0)
  })

  it('recusa documento com tamanho invalido, dizendo quantos digitos vieram', async () => {
    const r = await adaptadorEfiCom(efiFalso({}).api).garantirPagador({ ...PAGADOR, documento: '123' })
    expect(r.ok).toBe(false)
    expect(!r.ok && r.erro).toContain('3 dígitos')
  })

  /**
   * `cpf` e `cnpj` sao campos DIFERENTES na Efi. CNPJ mandado no campo `cpf`
   * volta como erro de validacao generico, que nao diz qual campo errou.
   */
  it('CNPJ vai no campo de pessoa juridica, nao no de CPF', async () => {
    const { api, chamadas } = efiFalso({ 'POST /v1/charge/one-step': { charge_id: 9, status: 'waiting', total: 100 } })

    await adaptadorEfiCom(api).criarCobranca({
      valor: 1, vencimento: new Date('2026-09-10T00:00:00Z'), descricao: 'X',
      referenciaExterna: 'fat-1', meio: 'boleto',
      pagador: { ...PAGADOR, documento: '12345678000199' },
    }, '12345678000199')

    const cliente = (chamadas[0].corpo as Record<string, Record<string, Record<string, unknown>>>)
      .payment.banking_billet.customer as Record<string, unknown>
    expect(cliente.cpf).toBeUndefined()
    expect(cliente.juridical_person).toEqual({ corporate_name: 'MARIA SILVA', cnpj: '12345678000199' })
  })
})

describe('Efí — emissão', () => {
  it('manda valor em centavos e vencimento em AAAA-MM-DD', async () => {
    const { api, chamadas } = efiFalso({
      'POST /v1/charge/one-step': { charge_id: 77, status: 'waiting', total: 1001, payment: 'banking_billet' },
    })

    const r = await adaptadorEfiCom(api).criarCobranca({
      valor: 10.01, vencimento: new Date('2026-09-10T15:30:00Z'), descricao: 'Mensalidade',
      referenciaExterna: 'fat-42', meio: 'boleto', pagador: PAGADOR,
    }, '12345678901')

    const corpo = chamadas[0].corpo as Record<string, unknown>
    const itens = corpo.items as Array<Record<string, unknown>>
    expect(itens[0].value, 'valor tem que ir em centavos').toBe(1001)

    const boleto = (corpo.payment as Record<string, Record<string, unknown>>).banking_billet
    expect(boleto.expire_at, 'so a data, sem hora').toBe('2026-09-10')
    expect((corpo.metadata as Record<string, unknown>).custom_id).toBe('fat-42')

    expect(r.ok && r.dados.id).toBe('77')
    expect(r.ok && r.dados.valor, 'volta em reais').toBe(10.01)
  })

  /**
   * A Efi entrega linha digitavel, PDF e QR Code Pix na MESMA resposta. E a
   * diferenca dela para o Asaas (dois endpoints a mais) e para a Cora (que
   * nao manda a imagem do QR Code).
   */
  it('lê linha digitável, PDF e Pix da mesma resposta', async () => {
    const { api } = efiFalso({
      'POST /v1/charge/one-step': {
        charge_id: 5, status: 'waiting', total: 5000, payment: 'banking_billet',
        barcode: '34191.79001 01043.510047 91020.150008 5 96550000005000',
        link: 'https://efi/pagar/5', pdf: { charge: 'https://efi/boleto/5.pdf' },
        pix: { qrcode: '00020126...5204', qrcode_image: 'data:image/png;base64,AAAA' },
        expire_at: '2026-09-10',
      },
    })

    const r = await adaptadorEfiCom(api).criarCobranca({
      valor: 50, vencimento: new Date('2026-09-10T00:00:00Z'), descricao: 'X',
      referenciaExterna: 'f1', meio: 'boleto', pagador: PAGADOR,
    }, '12345678901')

    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.dados.linhaDigitavel).toContain('34191')
    expect(r.dados.linkBoleto).toBe('https://efi/boleto/5.pdf')
    expect(r.dados.pix?.copiaECola).toBe('00020126...5204')
    // A imagem passa INTEIRA, prefixo e tudo. Ate 17/09/2026 este teste exigia
    // `'AAAA'` — o adaptador tentava tirar o `data:`. Em producao a Efi manda
    // `data:image/svg+xml;base64,...`, e o tipo so existe dentro do prefixo:
    // tira-lo perde a informacao de que aquilo NAO e um PNG. Quem monta a
    // imagem e que pergunta (ver `qrcode-do-pix.test.ts`).
    expect(r.dados.pix?.qrcodeBase64).toBe('data:image/png;base64,AAAA')
  })

  /**
   * Cartao exige o `payment_token` gerado no navegador do pagador, que o
   * RASTOR nao coleta. Dizer agora o que falta e melhor que falhar no uso.
   */
  it('cartão devolve naoSuportado, e não erro genérico', async () => {
    const r = await adaptadorEfiCom(efiFalso({}).api).criarCobranca({
      valor: 10, vencimento: new Date('2026-09-10T00:00:00Z'), descricao: 'X',
      referenciaExterna: 'f1', meio: 'cartao', pagador: PAGADOR,
    }, '12345678901')

    expect(r.ok).toBe(false)
    expect(!r.ok && r.naoSuportado).toBe(true)
  })
})

describe('Efí — carnê', () => {
  it('usa /v1/carnet com repeats e devolve os ids das parcelas', async () => {
    const { api, chamadas } = efiFalso({
      'POST /v1/carnet': {
        carnet_id: 100, status: 'waiting', link: 'https://efi/carne/100',
        charges: [{ charge_id: 1, parcel: 1 }, { charge_id: 2, parcel: 2 }, { charge_id: 3, parcel: 3 }],
      },
    })

    const r = await adaptadorEfiCom(api).criarCobranca({
      valor: 300, vencimento: new Date('2026-09-05T00:00:00Z'), descricao: 'Plano anual',
      referenciaExterna: 'fat-9', meio: 'boleto', parcelas: 3, pagador: PAGADOR,
    }, '12345678901')

    expect(chamadas[0].caminho).toBe('/v1/carnet')
    expect((chamadas[0].corpo as Record<string, unknown>).repeats).toBe(3)
    expect(r.ok && r.dados.parcelas).toEqual(['1', '2', '3'])
  })

  /**
   * Os centavos da divisao vao na PRIMEIRA parcela, e nao na ultima: o cliente
   * descobre a diferenca agora, e nao doze meses depois. Aqui R$ 100,00 em 3
   * da 33,33 por parcela — a sobra fica com a primeira.
   */
  it('divide sem criar centavo do nada', async () => {
    const { api, chamadas } = efiFalso({ 'POST /v1/carnet': { carnet_id: 1, status: 'waiting', charges: [] } })

    await adaptadorEfiCom(api).criarCobranca({
      valor: 100, vencimento: new Date('2026-09-05T00:00:00Z'), descricao: 'X',
      referenciaExterna: 'f', meio: 'boleto', parcelas: 3, pagador: PAGADOR,
    }, '12345678901')

    const itens = (chamadas[0].corpo as Record<string, unknown>).items as Array<Record<string, unknown>>
    // 10000 centavos / 3 = 3333 (e nao 3333.33). A sobra e tratada fora daqui.
    expect(itens[0].value).toBe(3333)
  })

  it('uma parcela não vira carnê', async () => {
    const { api, chamadas } = efiFalso({
      'POST /v1/charge/one-step': { charge_id: 1, status: 'waiting', total: 100 },
    })
    await adaptadorEfiCom(api).criarCobranca({
      valor: 1, vencimento: new Date('2026-09-05T00:00:00Z'), descricao: 'X',
      referenciaExterna: 'f', meio: 'boleto', parcelas: 1, pagador: PAGADOR,
    }, '12345678901')
    expect(chamadas[0].caminho).toBe('/v1/charge/one-step')
  })
})

describe('Efí — webhook', () => {
  /**
   * A Efi manda um TOKEN, nao o evento. `interpretarWebhook` e sincrona e sem
   * I/O de proposito, entao ela diz "preciso consultar" e quem completa e
   * `resolverWebhook`.
   */
  it('a leitura devolve pendência de consulta, não o evento', () => {
    const leitura = adaptadorEfiCom(efiFalso({}).api).interpretarWebhook({ notification: 'tok-abc' }, {})
    expect(precisaConsultar(leitura)).toBe(true)
    expect((leitura as ConsultaNecessaria).referencia).toBe('tok-abc')
  })

  it('payload sem token não é evento nem erro', () => {
    const a = adaptadorEfiCom(efiFalso({}).api)
    expect(a.interpretarWebhook({}, {})).toBeNull()
    expect(a.interpretarWebhook({ notification: '' }, {})).toBeNull()
  })

  /**
   * A Efi devolve o HISTORICO da cobranca, em ordem. Ler a PRIMEIRA entrada
   * daria o status de quando a cobranca nasceu — uma cobranca paga seria
   * processada como pendente, e o cliente continuaria na regua de cobranca.
   */
  it('lê a ÚLTIMA entrada do histórico, não a primeira', async () => {
    const { api } = efiFalso({
      'GET /v1/notification': [
        { status: 'new', identifiers: { charge_id: 42 }, created_at: '2026-09-01 10:00:00' },
        { status: 'waiting', identifiers: { charge_id: 42 }, created_at: '2026-09-01 10:01:00' },
        { status: 'paid', identifiers: { charge_id: 42 }, value: 5000, created_at: '2026-09-05 14:20:00' },
      ],
    })

    const evento = await adaptadorEfiCom(api).resolverWebhook!({ referencia: 'tok', eventoOriginal: 'x' })

    expect(evento?.status).toBe('pago')
    expect(evento?.chargeId).toBe('42')
    expect(evento?.valorPago, 'centavos voltam a reais').toBe(50)
  })

  it('histórico vazio não é erro — é "nada que mude dinheiro"', async () => {
    const { api } = efiFalso({ 'GET /v1/notification': [] })
    const evento = await adaptadorEfiCom(api).resolverWebhook!({ referencia: 'tok', eventoOriginal: 'x' })
    expect(evento).toBeNull()
  })

  /**
   * Data sem hora vira meio-dia UTC, e nao meia-noite: meia-noite UTC cai no
   * dia anterior em qualquer fuso a oeste — inclusive o do Brasil.
   */
  it('data sem hora não anda um dia para trás', async () => {
    const { api } = efiFalso({
      'GET /v1/notification': [{ status: 'paid', identifiers: { charge_id: 1 }, value: 100, created_at: '2026-09-05' }],
    })
    const evento = await adaptadorEfiCom(api).resolverWebhook!({ referencia: 'tok', eventoOriginal: 'x' })
    expect(evento?.pagoEm?.toISOString()).toBe('2026-09-05T12:00:00.000Z')
  })
})

describe('Efí — capacidades', () => {
  it('declara o que a Efí realmente faz', () => {
    const cap = adaptadorEfiCom(efiFalso({}).api).capacidades
    expect(cap.boleto).toBe(true)
    expect(cap.pix, 'o boleto da Efí já nasce com QR Code Pix').toBe(true)
    expect(cap.carne).toBe(true)
    expect(cap.assinatura).toBe(true)
  })
})
