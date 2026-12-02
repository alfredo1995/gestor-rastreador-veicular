/**
 * O MRR DO PAINEL E A MENSALIDADE DA FATURA TEM DE DAR O MESMO NUMERO.
 *
 * ─── Por que esta guarda existe ───────────────────────────────────────
 *
 * A regra de quanto um cliente paga esta escrita DUAS vezes:
 *
 *     calcularMensalidade   uma consulta por cliente, com pro rata
 *     mrrDaEmpresa          uma consulta por empresa, sem pro rata
 *
 * A duplicacao e deliberada — a empresa 2 tem 111 clientes ativos, e chamar a
 * primeira uma vez por cliente seriam 111 idas ao banco a cada abertura do
 * painel. O preco de escolher assim e este arquivo: sem ele, as duas escritas
 * divergem no primeiro ajuste que alguem fizer em uma so, e o painel passa a
 * anunciar uma receita que a cobranca nao emite.
 *
 * Nao e hipotese. Ja aconteceu duas vezes: o anual contado doze vezes
 * (v6.8.18) e o MRR lendo `valor_mensal` depois que o preco mudou para a placa
 * (03/09/2026). Nos dois casos o painel e a fatura falavam do mesmo cliente e
 * discordavam, e nada quebrou.
 *
 * ─── A UNICA diferenca que e correta: o cliente ANUAL ─────────────────
 *
 * A fatura do anual sai UMA vez por ano, pelo valor do ANO — decisao da
 * v6.8.18. O MRR e mensal por definicao, entao ele divide por doze. Os dois
 * estao certos, e a relacao entre eles e exatamente `mrr * 12 = fatura`.
 *
 * Afirmar igualdade cega aqui obrigaria, mais tarde, a "consertar" um dos dois
 * lados — e o lado consertado seria o certo.
 *
 * ─── Por que contra o banco, e nao com um prisma falso ────────────────
 *
 * O que pode divergir e o SQL: um `LEFT JOIN` a mais aqui, um filtro de status
 * ali. Um falso devolveria as linhas que eu mandasse devolver, e as duas
 * consultas concordariam com a minha imaginacao em vez de concordarem entre si.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { tenantDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'
import { mrrDaEmpresa, proximaCompetencia } from './mrr.js'
import { calcularMensalidade, ehAnual } from '../invoices/mensalidade.js'

let tenantId: number
const marca = String(Date.now()).slice(-9)

interface Caso {
  nome: string
  clientId: bigint
  /** O caminho de preco que este caso existe para exercitar. */
  origem: 'planos' | 'valor_do_cliente' | 'sem_cobranca'
}

const casos: Caso[] = []
const lixo = { montagens: [] as bigint[], veiculos: [] as bigint[], rastreadores: [] as bigint[] }
const planos: bigint[] = []
const clientes: bigint[] = []

const agora = new Date()
const ontem = new Date(agora.getTime() - 86_400_000)

async function criarPlano(nome: string, valor: number): Promise<bigint> {
  const p = await prisma.plans.create({
    data: {
      tenant_id: BigInt(tenantId), nome, valor, status: 'ativo',
      created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  planos.push(p.id)
  return p.id
}

async function criarCliente(
  nome: string,
  dados: { valor_mensal?: number; desconto?: number; periodicidade?: string }
): Promise<bigint> {
  const c = await prisma.clients.create({
    data: {
      tenant_id: BigInt(tenantId), nome, status: 'ativo',
      valor_mensal: dados.valor_mensal ?? 0,
      desconto: dados.desconto ?? 0,
      periodicidade: dados.periodicidade ?? 'mensal',
      created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  clientes.push(c.id)
  return c.id
}

/**
 * Uma placa para o cliente.
 *
 * `ativada` e um parametro, e nao um detalhe: montagem SEM `ativado_em` esta
 * instalada e nao faturada (v6.8.14), e e o caso que separa "no ar" de "sendo
 * cobrado" — a distancia que este painel precisa mostrar.
 */
async function criarPlaca(
  clientId: bigint, n: number, opcoes: { planoId?: bigint; ativada?: boolean }
): Promise<void> {
  const v = await prisma.vehicles.create({
    data: {
      tenant_id: BigInt(tenantId), client_id: clientId,
      placa: `MC${String(n).padStart(2, '0')}${marca.slice(-4)}`,
      status: 'ativo', created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  // Anotado para a limpeza ANTES do proximo passo: uma falha no meio da
  // preparacao deixava veiculo orfao, e o `afterAll` nao sabia dele — foi
  // assim que a primeira execucao deste arquivo travou a suite seguinte.
  lixo.veiculos.push(v.id)

  const d = await prisma.devices.create({
    data: {
      tenant_id: BigInt(tenantId), imei: `8${n}${marca}${marca}`.slice(0, 15),
      status: 'instalado', created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  lixo.rastreadores.push(d.id)

  const m = await prisma.device_assignments.create({
    data: {
      tenant_id: BigInt(tenantId), device_id: d.id, vehicle_id: v.id, status: 'ativo',
      ativado_em: opcoes.ativada === false ? null : ontem,
      created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  lixo.montagens.push(m.id)

  if (opcoes.planoId) {
    await prisma.plan_vehicle.create({
      data: {
        // `client_id` e obrigatorio: plano e o preco acordado com ALGUEM, e a
        // tabela recusa a placa solta (v6.8.29).
        tenant_id: BigInt(tenantId), vehicle_id: v.id, plan_id: opcoes.planoId,
        client_id: clientId, created_at: agora,
      },
    })
  }
}

beforeAll(async () => {
  tenantId = await tenantDeTeste()

  const barato = await criarPlano(`MC BARATO ${marca}`, 30)
  const caro = await criarPlano(`MC CARO ${marca}`, 45)

  // 1. Todas as placas com plano: o preco sai das PLACAS.
  const a = await criarCliente(`MC PLANOS ${marca}`, { valor_mensal: 999 })
  await criarPlaca(a, 1, { planoId: barato })
  await criarPlaca(a, 2, { planoId: caro })
  casos.push({ nome: 'todas com plano', clientId: a, origem: 'planos' })

  // 2. Uma placa sem plano derruba o conjunto para o valor do CADASTRO — e e
  //    o caminho de compatibilidade que a empresa 2 usa inteira hoje.
  const b = await criarCliente(`MC MISTO ${marca}`, { valor_mensal: 200 })
  await criarPlaca(b, 3, { planoId: barato })
  await criarPlaca(b, 4, {})
  casos.push({ nome: 'uma placa sem plano', clientId: b, origem: 'valor_do_cliente' })

  // 3. Anual: nao usa plano por placa nem quando todas tem. A fatura sai pelo
  //    valor do ANO; o MRR, por um doze avos dele.
  const c = await criarCliente(`MC ANUAL ${marca}`, { valor_mensal: 1200, periodicidade: 'anual' })
  await criarPlaca(c, 5, { planoId: caro })
  casos.push({ nome: 'anual com plano', clientId: c, origem: 'valor_do_cliente' })

  // 4. Desconto: e um VALOR, e sai uma vez por cliente.
  const d = await criarCliente(`MC DESCONTO ${marca}`, { valor_mensal: 0, desconto: 10 })
  await criarPlaca(d, 6, { planoId: barato })
  await criarPlaca(d, 7, { planoId: caro })
  casos.push({ nome: 'com desconto', clientId: d, origem: 'planos' })

  // 5. Placa montada e NUNCA ativada: no ar, e nao faturada.
  const e = await criarCliente(`MC SEM ATIVACAO ${marca}`, { valor_mensal: 500 })
  await criarPlaca(e, 8, { planoId: barato, ativada: false })
  casos.push({ nome: 'montada sem ativacao', clientId: e, origem: 'sem_cobranca' })
})

afterAll(async () => {
  // Filho antes do pai: as chaves estrangeiras da v6.8.15 recusam o contrario.
  await prisma.plan_vehicle.deleteMany({ where: { vehicle_id: { in: lixo.veiculos } } })
  await prisma.device_assignments.deleteMany({ where: { id: { in: lixo.montagens } } })
  await prisma.vehicles.deleteMany({ where: { id: { in: lixo.veiculos } } })
  await prisma.devices.deleteMany({ where: { id: { in: lixo.rastreadores } } })
  await prisma.clients.deleteMany({ where: { id: { in: clientes } } })
  await prisma.plans.deleteMany({ where: { id: { in: planos } } })
})

describe('o MRR concorda com a fatura', () => {
  it('cliente a cliente, o painel diz o que a cobranca emitiria', async () => {
    const competencia = proximaCompetencia()
    const quadro = await mrrDaEmpresa(tenantId, competencia)
    const porId = new Map(quadro.por_cliente.map((c) => [c.client_id, c]))

    // A COLHEITA ANTES DO RESULTADO. Uma comparacao que percorre zero clientes
    // tem o mesmo verde de uma comparacao satisfeita — ja aconteceu quatro
    // vezes neste projeto.
    expect(casos.length, 'a preparacao nao criou os casos').toBe(5)
    for (const caso of casos) {
      expect(porId.has(Number(caso.clientId)), `${caso.nome} ficou de fora do MRR`).toBe(true)
    }

    const conferidos: string[] = []

    for (const caso of casos) {
      const doPainel = porId.get(Number(caso.clientId))!
      const cadastro = await prisma.clients.findUniqueOrThrow({
        where: { id: caso.clientId },
        select: { id: true, valor_mensal: true, desconto: true, periodicidade: true },
      })

      const daFatura = await calcularMensalidade(tenantId, cadastro, competencia)

      // O anual e a UNICA diferenca correta: a fatura dele sai uma vez por ano.
      const esperado = ehAnual(cadastro.periodicidade)
        ? Math.round((daFatura.valor / 12) * 100) / 100
        : daFatura.valor

      expect(
        doPainel.valor,
        `${caso.nome}: painel ${doPainel.valor} e fatura ${daFatura.valor} ` +
        `(origem do painel: ${doPainel.origem}, da fatura: ${daFatura.origem})`
      ).toBe(esperado)

      conferidos.push(caso.origem)
    }

    // Os TRES caminhos de preco foram exercitados. Uma fixture que deixasse de
    // cobrir um deles passaria verde sobre a metade da regra.
    expect(new Set(conferidos)).toEqual(new Set(['planos', 'valor_do_cliente', 'sem_cobranca']))
  })

  it('a origem do preco e a mesma dos dois lados', async () => {
    const competencia = proximaCompetencia()
    const quadro = await mrrDaEmpresa(tenantId, competencia)
    const porId = new Map(quadro.por_cliente.map((c) => [c.client_id, c]))

    // Os dois modulos nomeiam o caminho por planos de um jeito diferente
    // (`planos` x `plano_por_placa`), e renomear um deles nao pode ser exigido
    // — o que importa e a DECISAO ser a mesma.
    const mesmo: Record<string, string> = {
      planos: 'plano_por_placa',
      valor_do_cliente: 'valor_do_cliente',
      sem_cobranca: 'sem_cobranca',
    }

    for (const caso of casos) {
      const doPainel = porId.get(Number(caso.clientId))!
      const cadastro = await prisma.clients.findUniqueOrThrow({
        where: { id: caso.clientId },
        select: { id: true, valor_mensal: true, desconto: true, periodicidade: true },
      })
      const daFatura = await calcularMensalidade(tenantId, cadastro, competencia)

      expect(doPainel.origem, `${caso.nome}: o painel decidiu por outro caminho`)
        .toBe(caso.origem)
      expect(daFatura.origem, `${caso.nome}: a fatura decidiu por outro caminho`)
        .toBe(mesmo[caso.origem])
    }
  })

  /**
   * Placa no ar e nao faturada e um problema de DINHEIRO, e o painel precisa
   * dizer quantas sao — senao o MRR baixo parece defeito do indicador em vez de
   * apontar as instalacoes que ninguem comecou a cobrar.
   */
  it('conta as placas montadas que nunca foram ativadas', async () => {
    const quadro = await mrrDaEmpresa(tenantId)
    expect(quadro.placas_montadas_sem_ativacao).toBeGreaterThanOrEqual(1)
  })

  /**
   * A competencia e o proximo mes CHEIO, e nao o corrente: com pro rata, uma
   * placa ativada ontem entraria por um dia so e o MRR anunciaria uma fracao da
   * receita recorrente.
   */
  it('a competencia medida e um mes inteiro, comecando no dia 1', () => {
    const c = proximaCompetencia(new Date(2026, 0, 31))
    expect(c.inicio.getMonth(), 'janeiro 31 + 1 mes pulou fevereiro').toBe(1)
    expect(c.inicio.getDate()).toBe(1)
    expect(c.fim.getMonth()).toBe(1)
    expect(c.fim.getDate(), 'fevereiro de 2026 tem 28 dias').toBe(28)
  })
})
