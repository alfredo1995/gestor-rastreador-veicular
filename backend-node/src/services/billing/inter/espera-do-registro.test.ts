import { describe, it, expect } from 'vitest'
import { adaptadorInterCom, ESPERAS_DO_REGISTRO_MS } from './inter.adaptador.js'
import { InterCliente } from './inter-cliente.js'

/**
 * A EMISSAO DO INTER E ASSINCRONA — E O ADAPTADOR PRECISA ESPERAR.
 *
 * ─── O defeito que isto impede ───────────────────────────────────────
 *
 * `POST /cobranca/v3/cobrancas` devolve SO o `codigoSolicitacao`. A propria
 * documentacao avisa: *"A inclusao e assincrona (...) devera ser utilizado
 * para atualizar a cobranca em seu sistema de forma ativa, atraves de consulta,
 * ou de forma passiva, via Webhook."* Linha digitavel, codigo de barras e
 * copia-e-cola so existem depois que o registro termina.
 *
 * Ate 16/09/2026 o adaptador consultava UMA vez, imediatamente. O resultado
 * quase certo e `EM_PROCESSAMENTO`, sem nada pagavel — e nao ha erro: a
 * cobranca e gravada, `emitir()` manda e-mail e WhatsApp na sequencia, e o
 * cliente recebe a cobranca de uma fatura **que nao da para quitar**. A regua
 * segue contando os dias.
 *
 * ─── Por que estes testes, e nao "emitiu, entao esta bom" ────────────
 *
 * Porque a emissao devolve `ok` nos DOIS casos. O que separa o certo do errado
 * e ter, na resposta, o que o cliente usa para pagar — e isso so aparece se
 * alguem perguntar por ele. A guarda que so olha `ok` aprovaria o defeito.
 */

/**
 * Um Inter falso cujas respostas de consulta mudam a cada chamada — que e a
 * unica forma de representar "ainda processando, agora registrado".
 */
function interQueRegistraNaTentativa(n: number, opcoes: { comPix?: boolean } = {}) {
  let consultas = 0
  const api = new InterCliente({
    clientId: 'id', clientSecret: 'seg', certificado: 'c', chavePrivada: 'k',
    baseUrl: '', sandbox: true, tenantId: BigInt(1),
  })

  // @ts-expect-error substituicao proposital para teste
  api.chamar = async (metodo: string, caminho: string) => {
    if (metodo === 'POST') return { success: true, http_code: 200, data: { codigoSolicitacao: 'cs-1' } }
    if (metodo !== 'GET' || !caminho.startsWith('/cobranca/v3/cobrancas')) {
      return { success: false, http_code: 404, data: null, error: 'sem resposta falsa' }
    }

    consultas++
    const registrado = consultas >= n
    return {
      success: true,
      http_code: 200,
      data: {
        cobranca: {
          codigoSolicitacao: 'cs-1',
          situacao: registrado ? 'A_RECEBER' : 'EM_PROCESSAMENTO',
          valorNominal: 150.5,
        },
        ...(registrado ? { boleto: { linhaDigitavel: '34191...', codigoBarras: '341...' } } : {}),
        ...(registrado && opcoes.comPix !== false ? { pix: { pixCopiaECola: '00020101...' } } : {}),
      },
    }
  }

  return { api, consultas: () => consultas }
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

/** Pausas de 1ms: exercita o LACO sem dormir os ~8s de producao. */
const SEM_DORMIR = [1, 1, 1, 1]

describe('Inter — a espera do registro do boleto', () => {
  it('insiste ate o boleto ficar registrado, e so entao responde', async () => {
    const { api, consultas } = interQueRegistraNaTentativa(3)

    const r = await adaptadorInterCom(api, SEM_DORMIR).criarCobranca(PEDIDO, 'x')

    expect(r.ok).toBe(true)
    // O que importa nao e "emitiu": e o cliente ter COMO pagar.
    expect(r.ok && r.dados.linhaDigitavel).toBe('34191...')
    expect(consultas()).toBe(3)
  })

  it('para na PRIMEIRA resposta util — nao gasta consulta a toa', async () => {
    // O limite do Inter e de 120 consultas/minuto, compartilhado com a rodada
    // diaria de faturamento. Insistir depois de ter a resposta queimaria cota
    // de todo mundo para nao descobrir nada.
    const { api, consultas } = interQueRegistraNaTentativa(1)

    const r = await adaptadorInterCom(api, SEM_DORMIR).criarCobranca(PEDIDO, 'x')

    expect(r.ok && r.dados.linhaDigitavel).toBe('34191...')
    expect(consultas()).toBe(1)
  })

  it('quem pediu BOLETO nao espera pelo PIX que talvez nunca venha', async () => {
    // Conta sem chave Pix cadastrada nunca devolve o copia-e-cola — medido na
    // Cora em 16/09/2026 (`emv` nulo), e nao era defeito do adaptador. Esperar
    // pelos dois faria TODA emissao dessa conta gastar o orcamento inteiro, em
    // silencio, para terminar exatamente onde ja estava.
    const { api, consultas } = interQueRegistraNaTentativa(1, { comPix: false })

    const r = await adaptadorInterCom(api, SEM_DORMIR).criarCobranca(PEDIDO, 'x')

    expect(r.ok && r.dados.linhaDigitavel).toBe('34191...')
    expect(r.ok && r.dados.pix).toBeNull()
    expect(consultas()).toBe(1)
  })

  it('quem pediu PIX espera pelo copia-e-cola, e nao se contenta com o boleto', async () => {
    const { api } = interQueRegistraNaTentativa(2)

    const r = await adaptadorInterCom(api, SEM_DORMIR).criarCobranca(
      { ...PEDIDO, meio: 'pix' }, 'x'
    )

    expect(r.ok && r.dados.pix?.copiaECola).toBe('00020101...')
  })

  it('esgotado o orcamento, devolve a cobranca com o id — e NUNCA falha', async () => {
    // A cobranca JA EXISTE no banco desde o POST. Recusar aqui deixaria um
    // boleto registrado no Inter sem `provider_id` gravado deste lado, e a
    // reemissao criaria um SEGUNDO boleto da mesma fatura — a cobranca v3 do
    // Inter nao tem chave de idempotencia. Boleto orfao e pior que boleto sem
    // linha digitavel: o segundo se conserta consultando; o primeiro ninguem
    // acha.
    const { api, consultas } = interQueRegistraNaTentativa(99)

    const r = await adaptadorInterCom(api, SEM_DORMIR).criarCobranca(PEDIDO, 'x')

    expect(r.ok).toBe(true)
    expect(r.ok && r.dados.id).toBe('cs-1')
    expect(r.ok && r.dados.status).toBe('pendente')
    expect(r.ok && r.dados.linhaDigitavel).toBeNull()
    // Tentou o orcamento inteiro (uma consulta a mais que as pausas) e parou.
    expect(consultas()).toBe(SEM_DORMIR.length + 1)
  })

  // ─── A PROVA DE QUE ELA REPROVA ──────────────────────────────────
  it('reprova o comportamento anterior: uma consulta so, imediata', async () => {
    // `[]` reproduz exatamente o que o adaptador fazia ate 16/09/2026 — uma
    // unica consulta, sem esperar. Com o boleto registrando na 3a, ele devolve
    // uma cobranca sem nada pagavel, e com `ok: true`.
    const { api } = interQueRegistraNaTentativa(3)

    const r = await adaptadorInterCom(api, []).criarCobranca(PEDIDO, 'x')

    expect(r.ok).toBe(true)
    expect(r.ok && r.dados.linhaDigitavel).toBeNull()
  })

  it('a espera de PRODUCAO nao pode ser zero', async () => {
    // A injecao existe para a suite nao dormir 8s por teste. O risco que ela
    // cria e alguem "acelerar" zerando o padrao — e ai a espera some para o
    // cliente, sem nenhum teste ficar vermelho, porque todos injetam o proprio.
    expect(ESPERAS_DO_REGISTRO_MS.length).toBeGreaterThanOrEqual(3)
    const total = ESPERAS_DO_REGISTRO_MS.reduce((a, b) => a + b, 0)
    expect(total).toBeGreaterThanOrEqual(5000)
    // E nem tao grande que a emissao pela tela pareca travada.
    expect(total).toBeLessThanOrEqual(15_000)
  })
})
