import { describe, it, expect } from 'vitest'
import { contarBancoSemUsuarios } from './vigia.js'

/**
 * A garantia contra o "deploy zerou os acessos".
 *
 * O modo de falha era SILENCIOSO: a API conectava no banco errado/vazio
 * (MariaDB legado por DB_PROVIDER) e o painel mostrava zero acessos sem
 * ninguem saber por que. Esta checagem do vigia torna o sintoma BARULHENTO —
 * `critico`, 503, Telegram/e-mail. Aqui provamos os dois caminhos sem banco.
 */
describe('vigia: banco ativo sem usuarios', () => {
  it('banco VAZIO (0 usuarios) conta como 1 caso quebrado -> alarme critico', async () => {
    const n = await contarBancoSemUsuarios({ users: { count: async () => 0 } })
    expect(n).toBe(1)
  })

  it('banco com usuarios conta 0 -> saudavel', async () => {
    expect(await contarBancoSemUsuarios({ users: { count: async () => 1 } })).toBe(0)
    expect(await contarBancoSemUsuarios({ users: { count: async () => 25 } })).toBe(0)
  })
})
