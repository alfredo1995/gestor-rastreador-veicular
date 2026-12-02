import { describe, it, expect } from 'vitest'
import { motivoDaFalha, descreverFalha } from './http-client.js'

/**
 * O motivo que o provedor mandou nao pode ser descartado.
 *
 * `error` do `HttpClientResult` so e preenchido quando a requisicao NEM
 * CHEGOU (DNS, TLS, timeout). Num 400 ou 422 a explicacao vem no corpo, em
 * `data` — e o codigo antigo, que so olhava `error`, mostrava "HTTP 400" e
 * jogava fora justamente a parte util.
 *
 * Custou uma investigacao em 21/08/2026: ligando o ZapMax, a tela dizia
 * "Falha no zapmax: HTTP 400" e o provedor estava explicando o que faltava.
 * Na fila de WhatsApp era pior — a linha guardava `erro: 'HTTP 400'`, e quem
 * fosse investigar dias depois nao teria nada.
 */

const base = { success: false, http_code: 400, data: null as unknown }

describe('motivo da falha', () => {
  it('prefere `error` quando a requisicao nem chegou', () => {
    expect(motivoDaFalha({ ...base, http_code: 0, error: 'getaddrinfo ENOTFOUND' }))
      .toBe('getaddrinfo ENOTFOUND')
  })

  it('extrai `message` do corpo JSON — o caso comum num 4xx', () => {
    expect(motivoDaFalha({ ...base, data: { message: 'WhatsApp nao conectado' } }))
      .toBe('WhatsApp nao conectado')
  })

  it('aceita as outras chaves que provedores usam', () => {
    expect(motivoDaFalha({ ...base, data: { error: 'token invalido' } })).toBe('token invalido')
    expect(motivoDaFalha({ ...base, data: { erro: 'sessao ausente' } })).toBe('sessao ausente')
    expect(motivoDaFalha({ ...base, data: { detail: 'numero invalido' } })).toBe('numero invalido')
  })

  it('desce um nivel quando vem { error: { message } }', () => {
    expect(motivoDaFalha({ ...base, data: { error: { message: 'sem sessao ativa' } } }))
      .toBe('sem sessao ativa')
  })

  it('corpo em texto puro passa direto', () => {
    expect(motivoDaFalha({ ...base, data: 'Bad Request' })).toBe('Bad Request')
  })

  it('sem chave conhecida, devolve o JSON cru em vez de nada', () => {
    // Melhor um objeto feio do que "HTTP 400" pelado: pelo menos da para ver
    // o que o provedor respondeu.
    expect(motivoDaFalha({ ...base, data: { codigo: 77 } })).toBe('{"codigo":77}')
  })

  it('corta em 300 caracteres — a coluna `erro` da fila tem limite', () => {
    const gigante = 'x'.repeat(5000)
    expect(motivoDaFalha({ ...base, data: { message: gigante } })).toHaveLength(300)
  })

  it('corpo vazio nao inventa motivo', () => {
    expect(motivoDaFalha({ ...base, data: null })).toBe('')
    expect(motivoDaFalha({ ...base, data: '' })).toBe('')
  })

  /**
   * A LISTA DE CAUSAS — o detalhe que estava sendo jogado fora.
   *
   * Estes corpos sao os REAIS, capturados em 11/09/2026 ao emitir a primeira
   * cobranca pelo Mercado Pago. `message` sozinho diz "invalid parameters",
   * que e a unica parte da resposta que nao informa nada: o campo, o motivo e
   * o codigo estavam todos em `cause`.
   */
  it('junta a causa ao generico — sem ela, "invalid parameters" nao aponta para nada', () => {
    expect(motivoDaFalha({
      ...base,
      data: {
        message: 'invalid parameters ',
        error: 'bad_request',
        cause: [{ code: '108', description: 'the last_name is invalid' }],
      },
    })).toBe('invalid parameters: the last_name is invalid')
  })

  it('duas causas saem as duas — o MP acusa um campo de cada vez', () => {
    expect(motivoDaFalha({
      ...base,
      data: {
        message: 'invalid parameters ',
        cause: [
          { code: '108', description: 'the first_name is invalid' },
          { code: '108', description: 'the last_name is invalid' },
        ],
      },
    })).toBe('invalid parameters: the first_name is invalid; the last_name is invalid')
  })

  it('`errors` do Asaas deixa de virar JSON cru', () => {
    expect(motivoDaFalha({
      ...base,
      data: { errors: [{ code: 'invalid_customer', description: 'CPF/CNPJ invalido.' }] },
    })).toBe('CPF/CNPJ invalido.')
  })

  it('causa igual ao generico nao vira a frase repetida', () => {
    expect(motivoDaFalha({
      ...base,
      data: { message: 'token invalido', cause: ['token invalido'] },
    })).toBe('token invalido')
  })

  it('corpo sem lista de causas continua como antes', () => {
    expect(motivoDaFalha({ ...base, data: { message: 'WhatsApp nao conectado', cause: [] } }))
      .toBe('WhatsApp nao conectado')
    expect(motivoDaFalha({ ...base, data: { message: 'x', cause: 'nao e lista' } })).toBe('x')
  })

  it('a descricao junta codigo e motivo, e omite o traco quando nao ha motivo', () => {
    expect(descreverFalha({ ...base, data: { message: 'sem sessao' } })).toBe('HTTP 400 - sem sessao')
    expect(descreverFalha({ ...base, data: null })).toBe('HTTP 400')
  })
})
