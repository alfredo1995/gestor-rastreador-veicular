import { describe, it, expect } from 'vitest'
import { Writable } from 'node:stream'
import { pino } from 'pino'
import { REDACT, urlSemSegredo } from './logger.js'

/**
 * O token do webhook do bot (16/09/2026) pode chegar no header
 * `x-webhook-token` ou na query `?token=`. Os dois caminhos tem de sair do log
 * de requisicao — a prova e o TEXTO que seria gravado, com a lista REAL de
 * campos ocultos do logger, e nao uma copia dela.
 */

const SEGREDO = 'token-que-nao-pode-ir-para-o-log'

function textoDoLog(req: Record<string, unknown>): string {
  let saida = ''
  const destino = new Writable({ write(chunk, _enc, cb) { saida += String(chunk); cb() } })
  pino({ redact: REDACT }, destino).info({ req }, 'request completed')
  return saida
}

describe('segredo do webhook do bot fora do log', () => {
  it('limpa o token da query dentro da url', () => {
    expect(urlSemSegredo(`/api/bot/webhook/7?token=${SEGREDO}`)).toBe('/api/bot/webhook/7?token=[REDACTED]')
    expect(urlSemSegredo(`/api/x?a=1&token=${SEGREDO}&b=2`)).toBe('/api/x?a=1&token=[REDACTED]&b=2')
    expect(urlSemSegredo(`/api/x?TOKEN=${SEGREDO}`)).not.toContain(SEGREDO)
  })

  it('nao mexe em url sem token nem em parametro que so termina com "token"', () => {
    expect(urlSemSegredo('/api/clients?page=2')).toBe('/api/clients?page=2')
    expect(urlSemSegredo('/api/x?csrftoken=abc')).toBe('/api/x?csrftoken=abc')
  })

  it('o texto gravado nao contem o segredo, por header nem por query', () => {
    const texto = textoDoLog({
      url: urlSemSegredo(`/api/bot/webhook/7?token=${SEGREDO}`),
      query: { token: SEGREDO },
      headers: { 'x-webhook-token': SEGREDO },
    })
    expect(texto).not.toContain(SEGREDO)
    expect(texto).toContain('[REDACTED]')
  })
})
