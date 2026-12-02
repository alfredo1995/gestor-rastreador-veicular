/**
 * A verificacao que teria acusado a perda dos 403 veiculos em 03/09/2026.
 *
 * ─── Por que os testes usam um prisma FALSO ───────────────────────────
 *
 * O que precisa ser provado aqui e a REGRA — os dois limiares, a janela, a
 * ordem entre apurar e gravar. Contra o banco de verdade, montar "uma empresa
 * que tinha 403 veiculos ontem e zero agora" custaria criar e apagar 403 linhas
 * por caso, e o teste passaria a medir o Prisma em vez da decisao.
 *
 * O acesso ao banco esta isolado em tres funcoes (`groupBy` x3 e `findMany` /
 * `createMany` do censo), e sao elas que o falso substitui. A integracao real
 * com a tabela e coberta pela suite do vigia, que roda contra o banco.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  QUEDA_MINIMA,
  REGISTROS_MINIMOS,
  JANELA_HORAS,
  INTERVALO_DE_MEDICAO_MINUTOS,
  acharQuedas,
  registrarCenso,
  descreverQuedas,
  contarQuedaBruscaDeCadastro,
  detalharUltimaQueda,
  _limparUltimasQuedas,
  type Medicao,
} from './queda-brusca-de-cadastro.js'

const AGORA = new Date('2026-09-03T12:00:00.000Z')

/** Uma medicao de agora. */
const medir = (tenantId: number, entidade: string, quantidade: number): Medicao =>
  ({ tenantId: BigInt(tenantId), entidade, quantidade }) as Medicao

/** Um pico gravado na janela, como o `groupBy` do censo devolve. */
const pico = (tenantId: number, entidade: string, quantidade: number) => ({
  tenant_id: BigInt(tenantId),
  entidade,
  _max: { quantidade },
})

function prismaFalso(picos: ReturnType<typeof pico>[], censoRecente: unknown[] = []) {
  return {
    censo_de_cadastro: {
      groupBy: vi.fn().mockResolvedValue(picos),
      findMany: vi.fn().mockResolvedValue(censoRecente),
      createMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    vehicles: { groupBy: vi.fn().mockResolvedValue([]) },
    clients: { groupBy: vi.fn().mockResolvedValue([]) },
    devices: { groupBy: vi.fn().mockResolvedValue([]) },
  } as any
}

beforeEach(() => {
  vi.clearAllMocks()
  _limparUltimasQuedas()
})

describe('queda brusca de cadastro', () => {
  it('ACUSA o caso de 03/09/2026: 403 veiculos viram zero', async () => {
    const prisma = prismaFalso([pico(2, 'vehicles', 403)])

    // A empresa 2 sumiu do mapa de medicoes: ela nao tem MAIS NENHUM veiculo,
    // entao o groupBy nao devolve linha para ela. Este e o caso mais grave, e
    // e justamente o que "ausencia de dado" esconderia.
    const quedas = await acharQuedas(prisma, [], AGORA)

    expect(quedas).toHaveLength(1)
    expect(quedas[0]).toMatchObject({ tenantId: 2, entidade: 'vehicles', antes: 403, agora: 0 })
    expect(quedas[0]!.queda).toBe(1)
  })

  it('NAO acusa a empresa pequena que perdeu um contrato', async () => {
    // 3 placas viram 2: sao -33%, acima do limiar percentual — e apenas UM
    // registro. So percentual acenderia alarme para trabalho normal.
    const prisma = prismaFalso([pico(3, 'vehicles', 3)])

    expect(await acharQuedas(prisma, [medir(3, 'vehicles', 2)], AGORA)).toEqual([])
  })

  it('NAO acusa a empresa grande que perdeu uma fatia pequena', async () => {
    // 400 -> 380: sao 20 registros, acima do minimo absoluto — e apenas -5%.
    // So numero absoluto acenderia alarme para rotatividade normal.
    const prisma = prismaFalso([pico(2, 'vehicles', 400)])

    expect(await acharQuedas(prisma, [medir(2, 'vehicles', 380)], AGORA)).toEqual([])
  })

  it('ACUSA quando os DOIS limiares sao cruzados', async () => {
    // 30 -> 15: metade, e 15 registros.
    const prisma = prismaFalso([pico(4, 'clients', 30)])

    const quedas = await acharQuedas(prisma, [medir(4, 'clients', 15)], AGORA)
    expect(quedas).toHaveLength(1)
    expect(quedas[0]!.queda).toBe(0.5)
  })

  it('crescer nao e queda', async () => {
    const prisma = prismaFalso([pico(5, 'vehicles', 60)])

    expect(await acharQuedas(prisma, [medir(5, 'vehicles', 200)], AGORA)).toEqual([])
  })

  it('empresa sem historico na janela nao e acusada', async () => {
    // Sem medicao anterior nao ha o que comparar — e inventar uma referencia
    // faria toda instalacao nova acusar todo mundo na primeira rodada.
    const prisma = prismaFalso([])

    expect(await acharQuedas(prisma, [medir(9, 'vehicles', 0)], AGORA)).toEqual([])
  })

  it('a janela olha para tras o quanto foi declarado', async () => {
    const prisma = prismaFalso([pico(2, 'vehicles', 403)])
    await acharQuedas(prisma, [], AGORA)

    const desde = prisma.censo_de_cadastro.groupBy.mock.calls[0][0].where.medido_em.gte as Date
    expect(AGORA.getTime() - desde.getTime()).toBe(JANELA_HORAS * 3600_000)
  })

  /**
   * A ORDEM ENTRE APURAR E GRAVAR NAO E DETALHE.
   *
   * Gravando a medicao de agora ANTES de apurar, o valor novo entraria no
   * proprio maximo da janela: uma queda para zero seria comparada contra zero,
   * e a verificacao ficaria permanentemente verde — cega do jeito exato que ela
   * existe para nao ser.
   */
  it('apura a queda ANTES de gravar a medicao de agora', async () => {
    const prisma = prismaFalso([pico(2, 'vehicles', 403)])
    const ordem: string[] = []
    prisma.censo_de_cadastro.groupBy.mockImplementation(() => {
      ordem.push('apurou')
      return Promise.resolve([pico(2, 'vehicles', 403)])
    })
    prisma.censo_de_cadastro.createMany.mockImplementation(() => {
      ordem.push('gravou')
      return Promise.resolve({ count: 1 })
    })
    // Uma empresa que CONTINUA com veiculos: sem nenhuma medicao nao haveria o
    // que gravar, e o teste provaria a ordem de duas coisas em que uma nao
    // aconteceu.
    prisma.vehicles.groupBy.mockResolvedValue([{ tenant_id: BigInt(5), _count: { _all: 60 } }])

    await contarQuedaBruscaDeCadastro(prisma, AGORA)

    expect(ordem).toEqual(['apurou', 'gravou'])
  })

  describe('gravacao do censo', () => {
    it('grava quando nao ha medicao recente', async () => {
      const prisma = prismaFalso([], [])
      prisma.censo_de_cadastro.createMany.mockResolvedValue({ count: 2 })

      const n = await registrarCenso(
        prisma,
        [medir(1, 'vehicles', 24), medir(1, 'clients', 12)],
        AGORA
      )

      expect(n).toBe(2)
    })

    it('NAO regrava o que ja foi medido dentro do intervalo', async () => {
      // O vigia acorda a cada 10 min; sem esta guarda seriam 144 linhas por dia
      // por (empresa, entidade) para uma pergunta que muda devagar.
      const prisma = prismaFalso([], [{ tenant_id: BigInt(1), entidade: 'vehicles' }])

      const n = await registrarCenso(prisma, [medir(1, 'vehicles', 24)], AGORA)

      expect(n).toBe(0)
      expect(prisma.censo_de_cadastro.createMany).not.toHaveBeenCalled()
    })

    it('o intervalo olha para tras o quanto foi declarado', async () => {
      const prisma = prismaFalso([], [])
      await registrarCenso(prisma, [medir(1, 'vehicles', 24)], AGORA)

      const desde = prisma.censo_de_cadastro.findMany.mock.calls[0][0].where.medido_em.gte as Date
      expect(AGORA.getTime() - desde.getTime()).toBe(INTERVALO_DE_MEDICAO_MINUTOS * 60_000)
    })
  })

  describe('o texto do alarme', () => {
    it('nomeia a empresa, a entidade e os dois numeros', () => {
      const texto = descreverQuedas([
        { tenantId: 2, entidade: 'vehicles', antes: 403, agora: 0, queda: 1 },
      ])

      expect(texto).toContain('empresa 2')
      expect(texto).toContain('vehicles')
      expect(texto).toContain('403')
      // Sem o "para 0" o alarme nao diz o tamanho do estrago.
      expect(texto).toMatch(/para 0/)
      expect(texto).toContain('-100%')
    })

    it('diz o que fazer nos DOIS casos — combinado e nao combinado', () => {
      const texto = descreverQuedas([
        { tenantId: 2, entidade: 'vehicles', antes: 403, agora: 0, queda: 1 },
      ])

      // Alarme que so acusa, sem dizer o que fazer, vira ruido.
      expect(texto).toMatch(/ignore/i)
      expect(texto).toMatch(/backup/i)
    })

    it('o detalhe fala da contagem que ACABOU de rodar', async () => {
      // O vigia chama `contar()` e, na linha seguinte, `detalhe()`. Se o estado
      // do modulo nao acompanhar, o alarme descreveria uma medicao anterior —
      // pior que nao descrever nada.
      const prisma = prismaFalso([pico(2, 'vehicles', 403)])
      prisma.vehicles.groupBy.mockResolvedValue([])

      const total = await contarQuedaBruscaDeCadastro(prisma, AGORA)

      expect(total).toBe(1)
      expect(detalharUltimaQueda()).toContain('empresa 2')
      expect(detalharUltimaQueda()).toContain('403')
    })
  })

  it('os limiares sao os declarados — mudar um e decisao, nao acidente', () => {
    expect(QUEDA_MINIMA).toBe(0.3)
    expect(REGISTROS_MINIMOS).toBe(10)
    expect(JANELA_HORAS).toBe(24)
  })
})
