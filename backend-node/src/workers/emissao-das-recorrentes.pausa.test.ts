/**
 * A EMISSAO EM LOTE PRECISA RESPIRAR ENTRE UMA COBRANCA E OUTRA.
 *
 * ─── O defeito, medido em producao em 30/08/2026 ──────────────────────
 *
 * O laco de emissao ja era sequencial, com o comentario "o gateway limita
 * requisicoes por minuto". **Sequencial nao bastou.** Cada emissao sao ate
 * quatro idas ao Asaas, e sem pausa elas saem tao rapido quanto a rede
 * permite.
 *
 * Emitindo 91 faturas de verdade, a nona levou **HTTP 403 do CloudFront** — o
 * WAF do Asaas, nao a API: `Request blocked`. As 82 restantes falharam todas.
 * O bloqueio soltou sozinho em menos de um minuto, o que confirma limite de
 * taxa e nao credencial.
 *
 * O que engana quem for investigar: o erro NAO se parece com excesso. Vem em
 * HTML, sem o corpo `{errors:[...]}` que o Asaas usa, e "403" faz pensar em
 * permissao — a pessoa vai conferir a chave, que esta certa.
 *
 * ─── Por que medir TEMPO, e nao contar chamadas ───────────────────────
 *
 * Contar chamadas provaria que `esperar()` foi invocada; nao prova que alguem
 * esperou. Um `esperar` que devolvesse promessa ja resolvida passaria — e o
 * WAF bloquearia igual. O que o gateway sente e o intervalo, entao e o
 * intervalo que o teste afere.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

const faturas = vi.fn()
vi.mock('../config/database.js', () => ({
  prisma: {
    invoices: { findMany: () => faturas() },
    // Desde 31/08/2026 a rodada consulta o cadastro antes de tentar, para nao
    // gastar requisicao em fatura que o gateway recusaria pelo documento do
    // cliente. Lista vazia deixa TODAS passarem — o que este arquivo afirma e
    // o RITMO (pausa e encerramento no bloqueio de taxa), e nao a triagem, que
    // tem suite propria em `emissao-nao-insiste-no-impossivel.test.ts`.
    clients: { findMany: async () => [] },
  },
}))

const emitirMock = vi.fn()
vi.mock('../modules/cobrancas/cobrancas.service.js', () => ({
  gatewayDoTenant: async () => ({ chave: 'asaas' }),
  emitir: (...a: unknown[]) => emitirMock(...a),
}))

const { emitirCobrancasPendentes, PAUSA_ENTRE_COBRANCAS_MS } =
  await import('./emissao-das-recorrentes.js')

// O reconhecedor do bloqueio saiu deste worker: ele descreve o GATEWAY, e a
// conferencia diaria precisa do mesmo. Mora em `ritmo-do-asaas.ts`.
const { ehBloqueioDeTaxa } = await import('../services/billing/ritmo-do-asaas.js')

/**
 * Pausa curta SO para medir o mecanismo. O valor de producao tem afirmacao
 * propria mais abaixo — usa-lo aqui faria cada teste levar 10 segundos para
 * provar a mesma coisa.
 */
const PAUSA_MS = 60

beforeEach(() => {
  faturas.mockReset()
  emitirMock.mockReset()
  emitirMock.mockResolvedValue({ invoice_id: 1n })
})

describe('emissao em lote', () => {
  it('a pausa de producao respeita o limite que o Asaas publica', () => {
    // Medido no cabecalho de toda resposta do Asaas:
    //
    //     ratelimit-limit: 10    ratelimit-reset: 9
    //
    // Dez requisicoes a cada ~9s, ou seja ~1,11 por segundo.
    //
    // DUAS tentativas com numero escolhido a dedo foram bloqueadas: 1,5s e
    // depois 5s. A segunda falhou porque eu contei QUATRO chamadas por
    // emissao, e sao ate CINCO — procurar o pagador, cria-lo quando nao
    // existe, criar a cobranca, buscar o PIX e buscar a linha digitavel.
    //
    // Esta afirmacao existe para que ninguem "otimize" o intervalo para baixo
    // sem refazer a conta, e para que mudar o numero de chamadas obrigue a
    // revisitar a pausa.
    const CHAMADAS_POR_EMISSAO = 5
    const REQ_POR_SEGUNDO_PERMITIDO = 10 / 9

    const reqPorSegundo = CHAMADAS_POR_EMISSAO / (PAUSA_ENTRE_COBRANCAS_MS / 1000)

    // Metade do teto, e nao "abaixo dele": o limite e por IP, a VPS e
    // compartilhada, e margem de 10% ja se mostrou insuficiente na pratica.
    expect(reqPorSegundo).toBeLessThanOrEqual(REQ_POR_SEGUNDO_PERMITIDO * 0.5)
  })

  it('espera entre uma cobranca e a seguinte', async () => {
    faturas.mockResolvedValue([{ id: 1n }, { id: 2n }, { id: 3n }])

    const t0 = Date.now()
    const r = await emitirCobrancasPendentes(2, PAUSA_MS)
    const gasto = Date.now() - t0

    expect(r.emitidas).toBe(3)
    // Tres cobrancas = duas pausas. Sem elas isto fecharia em milissegundos, e
    // e exatamente assim que o WAF do Asaas foi acionado em producao.
    expect(gasto).toBeGreaterThanOrEqual(PAUSA_MS * 2 * 0.9)
  })

  it('UMA cobranca nao espera por nada', async () => {
    // O clique na tela emite uma so. Fazer o operador esperar 1,5s para nada
    // seria pagar o preco da protecao no caso que nao a precisa.
    faturas.mockResolvedValue([{ id: 1n }])

    const t0 = Date.now()
    await emitirCobrancasPendentes(2, PAUSA_MS)

    expect(Date.now() - t0).toBeLessThan(PAUSA_MS)
  })

  it('cobranca que falha nao pula a pausa da seguinte', async () => {
    // Se a pausa ficasse so no caminho de sucesso, uma rodada cheia de falhas
    // percorreria a fila na velocidade da rede — e falha tambem custa
    // requisicao ao gateway.
    //
    // A falha aqui e de CADASTRO (documento faltando), e nao de taxa: 403
    // encerra a rodada desde 30/08, entao usa-lo aqui mediria outra coisa. O
    // teste envelheceu quando a regra mudou; o corrigido foi a preparacao.
    faturas.mockResolvedValue([{ id: 1n }, { id: 2n }, { id: 3n }])
    emitirMock.mockRejectedValue(new Error('Cliente sem CPF/CNPJ — o Asaas exige o documento.'))

    const t0 = Date.now()
    const r = await emitirCobrancasPendentes(2, PAUSA_MS)
    const gasto = Date.now() - t0

    expect(r.emitidas).toBe(0)
    expect(r.falhas['Cliente sem CPF/CNPJ — o Asaas exige o documento.']).toBe(3)
    expect(gasto).toBeGreaterThanOrEqual(PAUSA_MS * 2 * 0.9)
  })
})

describe('bloqueio por limite de taxa', () => {
  it('encerra a rodada em vez de queimar a fila', async () => {
    // Em producao o laco continuou depois do primeiro 403 e tentou as outras
    // 82, todas recusadas. Alem de perder a fila, cada tentativa e uma batida
    // no WAF de um terceiro — e o bloqueio se mostrou CUMULATIVO.
    faturas.mockResolvedValue([{ id: 1n }, { id: 2n }, { id: 3n }, { id: 4n }, { id: 5n }])
    emitirMock
      .mockResolvedValueOnce({ invoice_id: 1n })
      .mockRejectedValue(new Error('HTTP 403'))

    const r = await emitirCobrancasPendentes(2, PAUSA_MS)

    expect(r.emitidas).toBe(1)
    // Uma tentativa apos a que deu certo, e para. Sem isto seriam quatro.
    expect(r.falhas['HTTP 403']).toBe(1)
    expect(r.interrompida_por_limite).toBe(true)
    expect(emitirMock).toHaveBeenCalledTimes(2)
  })

  it('falha COMUM nao encerra — ela e da fatura, e nao do gateway', async () => {
    // Cliente sem CPF/CNPJ recusa aquela cobranca e nao diz nada sobre as
    // outras. Parar aqui deixaria de emitir para quem esta em ordem.
    faturas.mockResolvedValue([{ id: 1n }, { id: 2n }, { id: 3n }])
    emitirMock.mockRejectedValue(new Error('Cliente sem CPF/CNPJ — o Asaas exige o documento.'))

    const r = await emitirCobrancasPendentes(2, PAUSA_MS)

    expect(emitirMock).toHaveBeenCalledTimes(3)
    expect(r.interrompida_por_limite).toBeUndefined()
  })

  it('reconhece as varias caras que o limite tem', () => {
    // O Asaas devolve 403 do CloudFront, em HTML, sem o corpo de erro da API.
    // Outros gateways usam 429. A frase do CloudFront e "Request blocked".
    expect(ehBloqueioDeTaxa('HTTP 403')).toBe(true)
    expect(ehBloqueioDeTaxa('HTTP 429 Too Many Requests')).toBe(true)
    expect(ehBloqueioDeTaxa('403 ERROR Request blocked')).toBe(true)
    expect(ehBloqueioDeTaxa('Rate limit exceeded')).toBe(true)

    // E nao confunde com o que e da fatura.
    expect(ehBloqueioDeTaxa('Cliente sem CPF/CNPJ — o Asaas exige o documento.')).toBe(false)
    expect(ehBloqueioDeTaxa('O CPF/CNPJ informado e invalido.')).toBe(false)
    expect(ehBloqueioDeTaxa('Nao e permitido data de vencimento inferior a hoje.')).toBe(false)
  })
})
