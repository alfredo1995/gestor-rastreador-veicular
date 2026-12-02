import { describe, it, expect } from 'vitest'
import { statusDaFatura } from './status-da-fatura.js'

/**
 * O status da COBRANCA nao e o status da FATURA (17/09/2026).
 *
 * `atrasado` gravado na fatura a tirava da tela de Faturas, dos contadores, de
 * `/invoices/overdue` e da regua — todos calculam o atraso pelo vencimento a
 * partir de `pendente`. Webhook, conferencia diaria e botao "Conferir" copiavam
 * o status do gateway sem traduzir.
 */
describe('status da cobranca -> status da fatura', () => {
  it.each([
    ['pendente', 'pendente'],
    ['atrasado', 'pendente'],
    ['pago', 'pago'],
    ['cancelado', 'cancelado'],
    ['estornado', 'cancelado'],
  ])('%s vira %s', (cobranca, fatura) => {
    expect(statusDaFatura(cobranca)).toBe(fatura)
  })

  it('nenhum status de cobranca vira `atrasado` na fatura', () => {
    for (const s of ['pendente', 'atrasado', 'pago', 'cancelado', 'estornado', 'desconhecido']) {
      expect(statusDaFatura(s)).not.toBe('atrasado')
    }
  })

  it('status desconhecido nao vira pagamento', () => {
    expect(statusDaFatura('qualquer-coisa')).toBe('pendente')
  })
})
