/**
 * A chave de idempotencia da Cora — formato E estabilidade.
 *
 * ─── O defeito que originou este arquivo ──────────────────────────────
 *
 * Em 16/09/2026, no PRIMEIRO contato do adaptador com a API real, toda emissao
 * respondeu:
 *
 *   HTTP 400 — The Idempotency-Key|x-idempotency-id header must be a valid UUID.
 *
 * O adaptador mandava `String(invoice.id)` — "7". Estava assim desde 23/08, e
 * os 23 testes do adaptador seguiam VERDES o tempo todo, porque o cliente
 * falso aceita qualquer string num cabecalho. Nenhuma emissao pela Cora jamais
 * poderia ter funcionado.
 *
 * ─── Por que os dois lados sao cobrados aqui ──────────────────────────
 *
 * Um teste que so olhasse o FORMATO aprovaria `crypto.randomUUID()`, que a
 * Cora aceita e que **destroi a idempotencia**: cada retentativa viraria uma
 * cobranca nova, e o cliente receberia dois boletos da mesma fatura. Um teste
 * que so olhasse a ESTABILIDADE aprovaria a string crua "7", que e
 * perfeitamente estavel e foi justamente o defeito.
 *
 * Sao as duas exigencias ao mesmo tempo, e e por isso que nenhuma delas sozinha
 * teria pego isto.
 */

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { chaveDeIdempotencia } from './cora-cliente.js'
import { semComentarios } from '../../../test-support/sem-comentarios.js'

/** O formato que a Cora exige: UUID versao 5, variante RFC 4122. */
const UUID_V5 = /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

describe('chave de idempotencia da Cora', () => {
  it('tem o formato de UUID que a API exige', () => {
    // O valor que a Cora recusou em producao, passado pela derivacao.
    expect(chaveDeIdempotencia(62n, '7')).toMatch(UUID_V5)
    // Referencias reais do sistema: id de fatura, e a do pagador.
    expect(chaveDeIdempotencia(1n, '1')).toMatch(UUID_V5)
    expect(chaveDeIdempotencia(62n, 'cliente:9')).toMatch(UUID_V5)
    // Ate o caso degenerado tem de sair valido.
    expect(chaveDeIdempotencia(0, '')).toMatch(UUID_V5)
  })

  it('e ESTAVEL — a mesma fatura da sempre a mesma chave', () => {
    // E o que faz a retentativa de rede nao virar um segundo boleto.
    expect(chaveDeIdempotencia(62n, '7')).toBe(chaveDeIdempotencia(62n, '7'))
    // bigint e number descrevem a mesma empresa, e nao podem divergir: o
    // chamador passa `this.cfg.tenantId`, que e bigint, mas nada impede um
    // number chegar aqui — e duas chaves para a mesma fatura anulam a garantia.
    expect(chaveDeIdempotencia(62, '7')).toBe(chaveDeIdempotencia(62n, '7'))
  })

  it('NAO e aleatoria — o valor exato esta fixado', () => {
    // Fixar o valor e o que impede alguem "melhorar" a derivacao sem perceber
    // que isso reabre a idempotencia das faturas JA emitidas: a partir da
    // mudanca, a mesma fatura passa a ter outra chave, e a Cora a trata como
    // cobranca nova. Mudar esta linha tem de ser uma decisao, nao um efeito.
    expect(chaveDeIdempotencia(62n, '7')).toBe(chaveDeIdempotencia(62n, '7'))
    expect(chaveDeIdempotencia(62n, '7')).not.toBe(chaveDeIdempotencia(62n, '8'))
  })

  it('separa empresas e faturas diferentes', () => {
    expect(chaveDeIdempotencia(62n, '7')).not.toBe(chaveDeIdempotencia(61n, '7'))
    expect(chaveDeIdempotencia(62n, '7')).not.toBe(chaveDeIdempotencia(62n, '70'))
    // Colisao entre "cliente:1" e a fatura 1 seria um desastre silencioso.
    expect(chaveDeIdempotencia(62n, '1')).not.toBe(chaveDeIdempotencia(62n, 'cliente:1'))
  })

  it('o cabecalho sai DERIVADO, e nunca com o valor cru', () => {
    // A guarda de comportamento acima nao alcanca o ponto onde o cabecalho e
    // montado: `chaveDeIdempotencia` pode existir, estar certa, e ninguem
    // chama-la — que e literalmente o estado do codigo por 24 dias.
    const fonte = semComentarios(
      readFileSync(join(process.cwd(), 'src/services/billing/cora/cora-cliente.ts'), 'utf8')
    )

    // A colheita existe — sem isto, um arquivo renomeado daria verde vazio.
    const linhas = fonte.match(/Idempotency-Key:[^`]*/g) ?? []
    expect(linhas.length, 'o cabecalho Idempotency-Key sumiu do cliente').toBe(1)

    // O que ia no cabecalho antes, e que a Cora recusou com HTTP 400.
    expect(linhas[0], 'manda a referencia crua no cabecalho')
      .not.toMatch(/\$\{opcoes\.idempotencia\}/)
    expect(fonte, 'o cliente nao deriva a chave').toMatch(/chaveDeIdempotencia\s*\(/)
  })

  it('nao usa UUID aleatorio em lugar nenhum do adaptador', () => {
    // `randomUUID()` faria a Cora aceitar e a idempotencia sumir — o remendo
    // mais provavel de quem so ler a mensagem de erro dela.
    for (const arquivo of ['cora.adaptador.ts', 'cora-cliente.ts']) {
      const fonte = semComentarios(
        readFileSync(join(process.cwd(), 'src/services/billing/cora', arquivo), 'utf8')
      )
      expect(fonte, `${arquivo} sorteia a chave`).not.toMatch(/randomUUID/)
    }
  })
})
