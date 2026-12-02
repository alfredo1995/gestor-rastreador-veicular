/**
 * O pro rata die da clausula 12.2 — a conta que vira dinheiro.
 *
 * O contrato que o cliente assina promete, em texto:
 *
 *   12.2  "A primeira mensalidade sera calculada PRO RATA DIE a contar da
 *          data de ativacao"
 *
 * Ate 26/08/2026 o sistema emitia valor cheio. A diferenca nao e cosmetica:
 * quem ativa no dia 25 de um mes de 31 dias e cobrado por 6 dias e nao por 31,
 * e cobrar cheio e cobrar diferente do que esta escrito no documento assinado.
 *
 * Estes testes usam datas FIXAS de proposito. Um teste de proporcionalidade
 * ancorado em `new Date()` mede um numero diferente a cada dia — e este projeto
 * ja teve teste que era cara ou coroa por depender do relogio do momento.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

const prismaFalso = { $queryRaw: vi.fn() }
vi.mock('../../config/database.js', () => ({ prisma: prismaFalso }))

const { calcularMensalidade, diasEntre } = await import('./mensalidade.js')

/** Agosto de 2026: 31 dias. */
const AGOSTO = {
  inicio: new Date(Date.UTC(2026, 7, 1)),
  fim: new Date(Date.UTC(2026, 8, 1)),
}

function placa(
  vehicleId: bigint, placaTexto: string, ativadoEm: string,
  plano: { nome: string; valor: number } | null = null
) {
  return {
    vehicle_id: vehicleId,
    placa: placaTexto,
    ativado_em: new Date(`${ativadoEm}T00:00:00.000Z`),
    plano_nome: plano?.nome ?? null,
    plano_valor: plano?.valor ?? null,
  }
}

function cliente(valorMensal: number, desconto = 0, periodicidade: string | null = 'mensal') {
  return { id: 1n, valor_mensal: valorMensal, desconto, periodicidade }
}

function comPlacas(...placas: ReturnType<typeof placa>[]) {
  prismaFalso.$queryRaw.mockResolvedValue(placas)
}

beforeEach(() => { vi.clearAllMocks() })

describe('dias do periodo', () => {
  it('conta pelo dia CIVIL em UTC, nao pelo fuso do processo', () => {
    // Este projeto tem tres relogios (VPS em Berlim, processo em Sao Paulo,
    // colunas naive em UTC). Uma ativacao gravada as 01:00 UTC viraria o dia
    // ANTERIOR se lida pelos componentes locais no Brasil — um dia a menos
    // numa conta de pro rata e dinheiro cobrado errado.
    const deMadrugada = new Date('2026-08-10T01:00:00.000Z')
    const fim = new Date(Date.UTC(2026, 8, 1))
    expect(diasEntre(deMadrugada, fim)).toBe(22)
  })

  it('nunca e negativo', () => {
    expect(diasEntre(new Date(Date.UTC(2026, 8, 5)), new Date(Date.UTC(2026, 7, 1)))).toBe(0)
  })
})

describe('pro rata pela ativacao', () => {
  it('ativou no meio do mes: cobra so os dias em que esteve no ar', async () => {
    // Ativada em 21/08, o periodo termina em 01/09: 11 dias de 31.
    comPlacas(placa(1n, 'ABC1D23', '2026-08-21', { nome: 'Basico', valor: 310 }))

    const m = await calcularMensalidade(2, cliente(0), AGOSTO)

    expect(m.origem).toBe('plano_por_placa')
    expect(m.linhas[0]?.dias_cobrados).toBe(11)
    expect(m.dias_do_periodo).toBe(31)
    expect(m.valor).toBe(110) // 310 * 11 / 31
  })

  it('ativou ANTES do periodo: valor cheio, sem passar pela divisao', async () => {
    // Do segundo mes em diante o valor volta inteiro sozinho — sem nenhum
    // `if` de "esta e a primeira fatura". E o que faz a regra ser uma so.
    comPlacas(placa(1n, 'ABC1D23', '2025-01-15', { nome: 'Basico', valor: 39.9 }))

    const m = await calcularMensalidade(2, cliente(0), AGOSTO)

    expect(m.linhas[0]?.dias_cobrados).toBe(31)
    expect(m.valor).toBe(39.9)
  })

  it('ativou no primeiro dia do periodo: tambem e cheio', async () => {
    comPlacas(placa(1n, 'ABC1D23', '2026-08-01', { nome: 'Basico', valor: 100 }))

    const m = await calcularMensalidade(2, cliente(0), AGOSTO)

    expect(m.valor).toBe(100)
  })

  it('ativou DEPOIS do fim do periodo: nao entra nesta competencia', async () => {
    comPlacas(placa(1n, 'ABC1D23', '2026-09-10', { nome: 'Basico', valor: 100 }))

    const m = await calcularMensalidade(2, cliente(500), AGOSTO)

    expect(m.origem).toBe('sem_cobranca')
    expect(m.valor).toBe(0)
    expect(m.motivo).toContain('depois do fim')
  })

  it('cada placa tem o SEU pro rata — era a duvida que travava a clausula 12.2', async () => {
    // O changelog da v6.8.14 registrou o impasse: "um cliente com dez placas
    // ativadas em datas diferentes nao tem uma data de ativacao". Nao tem
    // mesmo — e nao precisa ter: a fatura e a soma das placas, cada uma pelos
    // dias dela.
    comPlacas(
      placa(1n, 'AAA1A11', '2025-03-01', { nome: 'Basico', valor: 100 }),  // cheia
      placa(2n, 'BBB2B22', '2026-08-21', { nome: 'Basico', valor: 310 }),  // 11/31
    )

    const m = await calcularMensalidade(2, cliente(0), AGOSTO)

    expect(m.linhas.map((l) => l.dias_cobrados)).toEqual([31, 11])
    expect(m.valor).toBe(210) // 100 + 110
  })
})

describe('de onde sai o preco', () => {
  it('todas as placas com plano: soma os planos e ignora o valor do cadastro', async () => {
    comPlacas(
      placa(1n, 'AAA1A11', '2025-01-01', { nome: 'Basico', valor: 39.9 }),
      placa(2n, 'BBB2B22', '2025-01-01', { nome: 'Premium', valor: 119.9 }),
    )

    const m = await calcularMensalidade(2, cliente(9999), AGOSTO)

    expect(m.origem).toBe('plano_por_placa')
    expect(m.valor).toBe(159.8)
  })

  it('UMA placa sem plano derruba tudo para o cadastro, e DIZ quais faltam', async () => {
    // Somar so as que tem plano cobraria a MENOS, em silencio. Ninguem confere
    // uma fatura que chegou — o defeito viveria meses.
    comPlacas(
      placa(1n, 'AAA1A11', '2025-01-01', { nome: 'Basico', valor: 39.9 }),
      placa(2n, 'BBB2B22', '2025-01-01', null),
    )

    const m = await calcularMensalidade(2, cliente(280), AGOSTO)

    expect(m.origem).toBe('valor_do_cliente')
    expect(m.valor).toBe(280)
    expect(m.placas_sem_plano).toEqual(['BBB2B22'])
    expect(m.motivo).toContain('sem plano')
  })

  it('sem plano e sem valor no cadastro: nao cobra, e diz o porque', async () => {
    // Placa no ar sem preco em lugar nenhum. Antes nem chegava a ser
    // considerada, porque a selecao do worker exigia valor.
    comPlacas(placa(1n, 'AAA1A11', '2025-01-01', null))

    const m = await calcularMensalidade(2, cliente(0), AGOSTO)

    expect(m.origem).toBe('sem_cobranca')
    expect(m.motivo).toContain('sem valor mensal')
  })

  it('nenhuma placa ativada: nao cobra — o elo que faltava', async () => {
    comPlacas()

    const m = await calcularMensalidade(2, cliente(500), AGOSTO)

    expect(m.valor).toBe(0)
    expect(m.motivo).toBe('nenhuma placa comercialmente ativada')
  })

  it('cliente ANUAL nao usa plano por placa, mesmo com todas as placas com plano', async () => {
    // Os planos cadastrados sao todos mensais. Virar preco anual exige saber
    // se e vezes doze e se ha desconto de anuidade — decisao comercial que
    // nao esta em lugar nenhum do sistema. Inventar erraria um contrato
    // inteiro de uma vez.
    comPlacas(
      placa(1n, 'AAA1A11', '2025-01-01', { nome: 'Basico', valor: 39.9 }),
      placa(2n, 'BBB2B22', '2025-01-01', { nome: 'Basico', valor: 39.9 }),
    )

    const m = await calcularMensalidade(2, cliente(28000, 0, 'anual'), AGOSTO)

    expect(m.origem).toBe('valor_do_cliente')
    expect(m.valor).toBe(28000)
    // E nao reclama de plano faltando: nao falta nenhum.
    expect(m.placas_sem_plano).toBeUndefined()
  })

  it('o fallback por cliente usa a ativacao MAIS ANTIGA', async () => {
    // Com um valor unico para o conjunto, a unica data que corresponde ao
    // inicio do servico que esse valor paga e a primeira.
    comPlacas(
      placa(1n, 'AAA1A11', '2026-08-21', null),
      placa(2n, 'BBB2B22', '2026-08-11', null),
    )

    const m = await calcularMensalidade(2, cliente(310), AGOSTO)

    expect(m.linhas[0]?.dias_cobrados).toBe(21) // de 11/08 ate 01/09
    expect(m.valor).toBe(210) // 310 * 21 / 31
  })
})

describe('desconto', () => {
  it('vai inteiro quando o periodo foi cobrado inteiro', async () => {
    comPlacas(placa(1n, 'AAA1A11', '2025-01-01', { nome: 'Basico', valor: 100 }))

    const m = await calcularMensalidade(2, cliente(0, 20), AGOSTO)

    expect(m.bruto).toBe(100)
    expect(m.desconto).toBe(20)
    expect(m.valor).toBe(80)
  })

  it('e PROPORCIONAL quando a fatura veio proporcional', async () => {
    // Um desconto mensal de R$ 50 subtraido inteiro de uma fatura de onze
    // dias zeraria quase tudo — o cliente ganharia mais desconto do que
    // servico contratou.
    comPlacas(placa(1n, 'AAA1A11', '2026-08-21', { nome: 'Basico', valor: 310 }))

    const m = await calcularMensalidade(2, cliente(0, 31), AGOSTO)

    expect(m.bruto).toBe(110)   // 310 * 11 / 31
    expect(m.desconto).toBe(11) //  31 * 11 / 31
    expect(m.valor).toBe(99)
  })

  it('nunca deixa a fatura negativa', async () => {
    comPlacas(placa(1n, 'AAA1A11', '2025-01-01', { nome: 'Basico', valor: 50 }))

    const m = await calcularMensalidade(2, cliente(0, 900), AGOSTO)

    expect(m.valor).toBe(0)
    expect(m.desconto).toBe(50)
  })
})

describe('a consulta so olha placa comercialmente ativa', () => {
  it('exige status ativo E data de ativacao — sao coisas diferentes', async () => {
    comPlacas()
    await calcularMensalidade(2, cliente(100), AGOSTO)

    const sql = (prismaFalso.$queryRaw.mock.calls[0]![0] as TemplateStringsArray).join(' ')
    // Equipamento em comodato aguardando assinatura satisfaz a primeira
    // condicao e nao a segunda: esta montado e nao fatura.
    expect(sql).toContain("da.status = 'ativo'")
    expect(sql).toContain('da.ativado_em IS NOT NULL')
  })
})
