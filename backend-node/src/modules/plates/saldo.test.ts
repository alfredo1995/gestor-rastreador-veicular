import { describe, it, expect } from 'vitest'
import { saldoParaTela } from './plates.routes.js'

/**
 * O SALDO DE PLACAS NAO PODE DEVOLVER A CREDENCIAL.
 *
 * ─── O defeito, com o corpo real ──────────────────────────────────────
 * `/plates/saldo` repassava a resposta do fornecedor inteira. Esta e a
 * resposta de verdade do wdapi2, capturada contra producao em 25/08/2026:
 *
 *     {"qtdConsultas":1396,"token":"ee8f94047982f92136092ac128c3e3a6"}
 *
 * O fornecedor ecoa o token. Qualquer admin de qualquer empresa levava embora
 * a credencial — que nao e da empresa dele: `PLATE_API_TOKEN` e UMA variavel
 * de ambiente da plataforma, compartilhada por todos os tenants. Quem a
 * copiasse consultaria placas na conta do dono ate acabar o credito, e o
 * unico rastro seria o saldo caindo sem consulta correspondente no sistema.
 *
 * ─── Por que o teste usa o corpo real, e nao um inventado ─────────────
 * Um corpo inventado prova a funcao contra a expectativa de quem a escreveu.
 * O corpo acima e o que o fornecedor manda de fato — e foi ele que revelou o
 * problema, porque ninguem tinha olhado a resposta.
 */

/** A resposta de verdade do wdapi2, com o token que ele devolve sozinho. */
const RESPOSTA_REAL = {
  qtdConsultas: 1396,
  token: 'ee8f94047982f92136092ac128c3e3a6',
}

describe('saldo de consultas de placa', () => {
  it('devolve a quantidade', () => {
    expect(saldoParaTela(RESPOSTA_REAL).qtdConsultas).toBe(1396)
  })

  it('NAO devolve o token do fornecedor', () => {
    const saida = saldoParaTela(RESPOSTA_REAL)
    expect(JSON.stringify(saida)).not.toContain('ee8f94047982f92136092ac128c3e3a6')
    expect(Object.keys(saida)).not.toContain('token')
  })

  /**
   * Lista de permissao, e nao remocao do campo conhecido.
   *
   * `delete corpo.token` resolveria hoje e falharia no dia em que o fornecedor
   * acrescentasse `apiKey`, `secret`, ou repetisse o token com outro nome.
   * Campo novo do fornecedor nao pode vazar por omissao.
   */
  it('campo novo e desconhecido do fornecedor nao passa', () => {
    const comCampoNovo = { ...RESPOSTA_REAL, apiKey: 'segredo-que-ainda-nao-existe', plano: 'ouro' }
    expect(Object.keys(saldoParaTela(comCampoNovo))).toEqual(['qtdConsultas'])
  })

  it('resposta vazia ou fora do formato nao quebra a tela', () => {
    expect(saldoParaTela(null).qtdConsultas).toBe(0)
    expect(saldoParaTela('erro do fornecedor').qtdConsultas).toBe(0)
    expect(saldoParaTela({}).qtdConsultas).toBe(0)
  })
})
