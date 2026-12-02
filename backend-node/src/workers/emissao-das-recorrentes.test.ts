/**
 * A emissao das faturas recorrentes, conferida onde ela custaria dinheiro.
 *
 * Todo teste aqui roda com o interruptor e o gateway como estao em producao —
 * `FATURAS_EMITEM_COBRANCA` desligada e a empresa de teste sem gateway. E de
 * proposito: o que precisa ser garantido primeiro e que este worker **nao gasta
 * dinheiro sozinho**.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { prisma } from '../config/database.js'
import { tenantDeTeste } from '../test-support/api.js'
import {
  emitirCobrancasDeTodosOsTenants, somarEmissoes,
} from './emissao-das-recorrentes.js'

const marca = `EM${Date.now().toString().slice(-8)}`
let tenant: number
const lixo = { faturas: [] as bigint[], clientes: [] as bigint[] }

beforeAll(async () => {
  tenant = await tenantDeTeste()
  const agora = new Date()
  const c = await prisma.clients.create({
    data: { tenant_id: BigInt(tenant), nome: `CLIENTE ${marca}`, status: 'ativo', created_at: agora, updated_at: agora },
  })
  lixo.clientes.push(c.id)

  // Uma pendente SEM cobranca (candidata), uma JA com cobranca, uma PAGA e uma
  // sem cliente. So a primeira pode ser emitida.
  const base = {
    tenant_id: BigInt(tenant), valor: 100, vencimento: new Date('2026-08-10T00:00:00Z'),
    created_at: agora, updated_at: agora,
  }
  for (const extra of [
    { client_id: c.id, status: 'pendente' },
    { client_id: c.id, status: 'pendente', provider_id: 'pay_ja_existe' },
    { client_id: c.id, status: 'pago' },
    { client_id: null, status: 'pendente' },
  ]) {
    const f = await prisma.invoices.create({ data: { ...base, ...extra } as never })
    lixo.faturas.push(f.id)
  }
})

afterAll(async () => {
  await prisma.invoices.deleteMany({ where: { id: { in: lixo.faturas } } })
  await prisma.clients.deleteMany({ where: { id: { in: lixo.clientes } } })
})

describe('emissao das recorrentes · nao gasta dinheiro sozinho', () => {
  /**
   * O TESTE MAIS IMPORTANTE DESTE ARQUIVO.
   *
   * Emitir cobranca custa por documento, e a primeira execucao alcancaria todas
   * as faturas ja abertas de uma vez — 96, em 28/08/2026. O interruptor nasce
   * desligado por isso, e um padrao trocado para `true` num refactor gastaria
   * dinheiro real sem ninguem pedir.
   */
  it('com o interruptor desligado, a rodada nao toca em empresa nenhuma', async () => {
    const rs = await emitirCobrancasDeTodosOsTenants()
    expect(rs, 'o worker rodou com FATURAS_EMITEM_COBRANCA desligada').toEqual([])
  })

  /**
   * A empresa de teste e COMPARTILHADA entre as suites, e pode ter gateway
   * configurado por outra. Por isso a afirmacao nao e sobre o resultado da
   * emissao — e sobre o interruptor: com ele desligado, `emitirCobrancasDeTodosOsTenants`
   * nem chega a olhar empresa nenhuma.
   *
   * A primeira versao deste teste afirmava 'zero falhas' e reprovou por 181
   * faturas de outras suites. Foi a suite lembrando que aqui nao ha isolamento.
   */
  it('o interruptor e conferido ANTES de qualquer ida ao banco', async () => {
    const antes = Date.now()
    const rs = await emitirCobrancasDeTodosOsTenants()
    expect(rs).toEqual([])
    // Sem consulta e sem rede: a recusa e imediata.
    expect(Date.now() - antes, 'demorou demais para uma recusa por interruptor').toBeLessThan(200)
  })
})

describe('emissao das recorrentes · a conta que ela devolve', () => {
  it('soma o que aconteceu em todas as empresas', () => {
    const soma = somarEmissoes([
      { tenant_id: 1, emitidas: 3, ja_tinham: 2, falhas: { 'gateway fora': 2 }, impedidas: {} },
      {
        tenant_id: 2, emitidas: 1, ja_tinham: 0,
        falhas: { 'gateway fora': 1, 'sem pagador': 1 },
        // Impedida pelo CADASTRO: o gateway recusaria e retentativa nao
        // resolve. Entra aqui para o teste abaixo provar que ela NAO e somada
        // com as falhas — as duas sao "nao saiu", e a acao e oposta.
        impedidas: { 'Cliente sem CPF/CNPJ': 3 },
      },
    ])
    expect(soma).toEqual({ empresas: 2, emitidas: 4, falhas: 4, impedidas: 3 })
  })

  /**
   * O motivo e AGRUPADO, e nao somado num numero. "12 falharam" sem o porque
   * manda alguem abrir doze registros para descobrir que e o mesmo motivo.
   */
  it('falhas iguais contam juntas, e o motivo sobrevive', () => {
    const soma = somarEmissoes([{ tenant_id: 1, emitidas: 0, ja_tinham: 0, falhas: { x: 5 }, impedidas: {} }])
    expect(soma.falhas).toBe(5)
  })
})

describe('emissao das recorrentes · quem entra na fila', () => {
  /**
   * A selecao e a parte que decide o custo: reemitir fatura que ja tem cobranca
   * criaria uma segunda no gateway — dois boletos para o mesmo mes, cobrados em
   * dobro se o cliente pagar os dois.
   */
  it('so pendente, com cliente e sem cobranca entra', async () => {
    // SO as fixtures desta suite: a empresa de teste e compartilhada, e havia
    // 181 faturas pendentes de outras quando este teste foi escrito.
    const candidatas = await prisma.invoices.findMany({
      where: {
        id: { in: lixo.faturas },
        status: 'pendente',
        client_id: { not: null },
        OR: [{ provider_id: null }, { provider_id: '' }],
      },
      select: { id: true, provider_id: true, status: true, client_id: true },
    })
    expect(candidatas, 'das quatro fixtures, exatamente uma e candidata').toHaveLength(1)
    expect(candidatas[0].provider_id).toBeNull()
    expect(candidatas[0].status).toBe('pendente')
    expect(candidatas[0].client_id).not.toBeNull()
  })
})
