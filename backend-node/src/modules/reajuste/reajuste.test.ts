/**
 * O reajuste anual, conferido onde ele erra dinheiro.
 *
 * As contas puras (acumulo, janela, aniversario) rodam sem banco. A previsao e
 * a aplicacao rodam CONTRA O BANCO, de proposito: a selecao de quem esta
 * vencido e SQL cru com `LEFT JOIN LATERAL`, e um `prisma` falso provaria que o
 * TypeScript compila, nao que a consulta escolhe as placas certas.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { prisma } from '../../config/database.js'
import { tenantDeTeste } from '../../test-support/api.js'
import {
  acumular, janelaDoAniversario, proximoAniversario, acumuladoDaJanela,
  preverReajuste, aplicarReajuste,
} from './reajuste.js'

const marca = `RJ${Date.now().toString().slice(-8)}`

/**
 * A SERIE DESTA SUITE, e nao a de producao.
 *
 * Estes 13 meses sao INVENTADOS (0,50% em cada) para provar que o acumulo e
 * composto. Enquanto ninguem mais escrevia em `indices_economicos`, guarda-los
 * sob o nome `ipca` funcionava por acidente. Desde que o importador do IBGE
 * passou a alimentar a serie real, os dois disputariam as MESMAS competencias:
 * quem gravasse por ultimo decidiria o acumulado, e este teste passaria a
 * medir a inflacao de verdade em vez da conta que ele existe para conferir -
 * reprovando ou aprovando conforme a ordem da suite.
 *
 * Nome derivado da marca: duas rodadas simultaneas tambem nao se cruzam.
 */
const INDICE = `ipca-${marca.slice(2)}`
let tenant: number

/** Data fixa: reajuste depende de "hoje", e teste com relogio real e sorteio. */
const AGORA = new Date('2026-08-27T12:00:00Z')

const lixo = {
  reajustes: [] as bigint[],
  montagens: [] as bigint[],
  planoDaPlaca: [] as bigint[],
  veiculos: [] as bigint[],
  dispositivos: [] as bigint[],
  clientes: [] as bigint[],
  planos: [] as bigint[],
  indices: [] as bigint[],
}

/** A placa com plano — a que PODE ser reajustada. */
let comPlano = 0
/** A placa cujo preco ainda sai do cadastro do cliente. */
let semPlano = 0

beforeAll(async () => {
  tenant = await tenantDeTeste()
  const t = BigInt(tenant)
  const agoraDb = new Date()

  // IPCA de 0,50% em todo mes de 2025-07 a 2026-07: 13 meses, o suficiente
  // para cobrir a janela de um aniversario em 2026-08. Doze meses a 0,50%
  // acumulam 6,1678%, e nao 6% — e essa diferenca e o teste.
  for (let i = 0; i < 13; i++) {
    const comp = new Date(Date.UTC(2025, 6 + i, 1))
    const linha = await prisma.indices_economicos.create({
      data: {
        indice: INDICE, competencia: comp, variacao_pct: 0.5,
        fonte: `teste ${marca}`, created_at: agoraDb, updated_at: agoraDb,
      },
    })
    lixo.indices.push(linha.id)
  }

  const cliente = await prisma.clients.create({
    data: {
      tenant_id: t, nome: `CLIENTE ${marca}`, cpf_cnpj: `77${marca.slice(-9)}`,
      valor_mensal: 280, status: 'ativo', created_at: agoraDb, updated_at: agoraDb,
    },
  })
  lixo.clientes.push(cliente.id)

  const plano = await prisma.plans.create({
    data: {
      tenant_id: t, nome: `PLANO ${marca}`, valor: 100, periodicidade: 'mensal',
      status: 'ativo', created_at: agoraDb, updated_at: agoraDb,
    },
  })
  lixo.planos.push(plano.id)

  // Ativada em 2025-08-10: um aniversario (2026-08-10) ja venceu em 27/08/2026.
  comPlano = await criarPlaca(`A${marca.slice(-6)}`, cliente.id, new Date('2025-08-10T00:00:00Z'))
  const pv = await prisma.plan_vehicle.create({
    data: {
      tenant_id: t, vehicle_id: BigInt(comPlano), plan_id: plano.id,
      client_id: cliente.id, created_at: agoraDb, updated_at: agoraDb,
    },
  })
  lixo.planoDaPlaca.push(pv.id)

  semPlano = await criarPlaca(`B${marca.slice(-6)}`, cliente.id, new Date('2025-08-10T00:00:00Z'))
}, 60_000)

async function criarPlaca(placa: string, clientId: bigint, ativadoEm: Date): Promise<number> {
  const t = BigInt(tenant)
  const agoraDb = new Date()
  const v = await prisma.vehicles.create({
    data: { tenant_id: t, placa, client_id: clientId, created_at: agoraDb, updated_at: agoraDb },
  })
  lixo.veiculos.push(v.id)
  const d = await prisma.devices.create({
    data: {
      tenant_id: t, imei: `9${placa}${Date.now().toString().slice(-6)}`.slice(0, 20),
      status: 'instalado', created_at: agoraDb, updated_at: agoraDb,
    },
  })
  lixo.dispositivos.push(d.id)
  const m = await prisma.device_assignments.create({
    data: {
      tenant_id: t, device_id: d.id, vehicle_id: v.id, status: 'ativo',
      ativado_em: ativadoEm, created_at: agoraDb, updated_at: agoraDb,
    },
  })
  lixo.montagens.push(m.id)
  return Number(v.id)
}

afterAll(async () => {
  if (lixo.reajustes.length) await prisma.reajustes.deleteMany({ where: { id: { in: lixo.reajustes } } })
  await prisma.reajustes.deleteMany({ where: { vehicle_id: { in: lixo.veiculos } } })
  if (lixo.montagens.length) await prisma.device_assignments.deleteMany({ where: { id: { in: lixo.montagens } } })
  if (lixo.planoDaPlaca.length) await prisma.plan_vehicle.deleteMany({ where: { id: { in: lixo.planoDaPlaca } } })
  if (lixo.veiculos.length) await prisma.vehicles.deleteMany({ where: { id: { in: lixo.veiculos } } })
  if (lixo.dispositivos.length) await prisma.devices.deleteMany({ where: { id: { in: lixo.dispositivos } } })
  if (lixo.planos.length) await prisma.plans.deleteMany({ where: { id: { in: lixo.planos } } })
  if (lixo.clientes.length) await prisma.clients.deleteMany({ where: { id: { in: lixo.clientes } } })
  if (lixo.indices.length) await prisma.indices_economicos.deleteMany({ where: { id: { in: lixo.indices } } })
}, 60_000)

describe('a conta do acumulado', () => {
  it('compoe, e nao soma', () => {
    // 1% ao mes por 12 meses da 12,6825%. Somar daria 12% — menos do que o
    // contrato autoriza, sempre a favor de quem paga, e por isso um defeito
    // que nunca gera reclamacao e nunca e descoberto.
    const doze = Array.from({ length: 12 }, () => 1)
    expect(acumular(doze)).toBeCloseTo(12.6825, 3)
    expect(acumular(doze)).toBeGreaterThan(12)
  })

  it('aceita deflacao', () => {
    // Mes negativo existe e o contrato nao o exclui. Descartar os negativos
    // faria o acumulado so subir, o que nao e "variacao do IPCA".
    expect(acumular([1, -1])).toBeCloseTo(-0.01, 4)
    expect(acumular([-0.5, -0.5])).toBeLessThan(0)
  })

  it('janela vazia nao reajusta nada', () => {
    expect(acumular([])).toBe(0)
  })
})

describe('a janela do aniversario', () => {
  it('termina no mes ANTERIOR ao aniversario', () => {
    // O IPCA de agosto so sai em setembro. Incluir o mes do aniversario faria
    // a mesma placa dar resultado diferente conforme o dia em que se rodasse.
    const j = janelaDoAniversario(new Date('2026-08-10T00:00:00Z'))
    expect(j.fim.toISOString().slice(0, 10)).toBe('2026-07-01')
    expect(j.inicio.toISOString().slice(0, 10)).toBe('2025-08-01')
  })

  it('cobre exatamente 12 meses', () => {
    const j = janelaDoAniversario(new Date('2026-03-05T00:00:00Z'))
    const meses = (j.fim.getUTCFullYear() - j.inicio.getUTCFullYear()) * 12
      + (j.fim.getUTCMonth() - j.inicio.getUTCMonth()) + 1
    expect(meses).toBe(12)
  })
})

describe('qual aniversario reajustar', () => {
  const ativado = new Date('2023-12-18T00:00:00Z')

  it('sem reajuste anterior, e o PRIMEIRO aniversario', () => {
    const r = proximoAniversario(ativado, null, AGORA)
    expect(r?.vigencia.toISOString().slice(0, 10)).toBe('2024-12-18')
  })

  it('conta quantos ficaram vencidos', () => {
    // Ativada em 12/2023: venceram 12/2024 e 12/2025. Duas.
    expect(proximoAniversario(ativado, null, AGORA)?.vencidos).toBe(2)
  })

  it('com o primeiro aplicado, propoe o SEGUNDO — e nao um salto', () => {
    // Cada aniversario tem a sua janela de indice e o seu valor de partida.
    // Juntar os dois num pulo so daria um numero que nao corresponde a
    // clausula nenhuma.
    const r = proximoAniversario(ativado, new Date('2024-12-18T00:00:00Z'), AGORA)
    expect(r?.vigencia.toISOString().slice(0, 10)).toBe('2025-12-18')
  })

  it('devolve nulo quando o proximo ainda nao chegou', () => {
    const recente = new Date('2026-06-01T00:00:00Z')
    expect(proximoAniversario(recente, null, AGORA)).toBeNull()
  })
})

describe('o indice incompleto', () => {
  it('nao acumula, e diz quais meses faltam', async () => {
    // Janela de 2020: o banco nao tem nenhum mes dela.
    const j = janelaDoAniversario(new Date('2021-01-10T00:00:00Z'))
    const r = await acumuladoDaJanela(INDICE, j)
    expect(r.variacao_pct, 'indice incompleto NAO pode virar numero').toBeNull()
    expect(r.faltando).toHaveLength(12)
  })
})

describe('a previsao contra o banco', () => {
  it('propoe a placa com plano, pelo acumulado da janela', async () => {
    const p = await preverReajuste(tenant, { indice: INDICE, agora: AGORA })
    const alvo = p.a_reajustar.find((x) => x.vehicle_id === comPlano)

    expect(alvo, 'placa com plano e aniversario vencido tem de entrar').toBeDefined()
    expect(alvo!.valor_atual).toBe(100)
    // 12 meses a 0,50% acumulam 6,1678% — o composto, nao 6%.
    expect(alvo!.variacao_pct).toBeCloseTo(6.1678, 3)
    expect(alvo!.valor_novo).toBeCloseTo(106.17, 2)
    expect(alvo!.vigencia).toBe('2026-08-10')
  })

  it('IMPEDE a placa cujo preco sai do cadastro do cliente', async () => {
    // Um cliente com cinco placas assim geraria cinco propostas do mesmo
    // valor, e aplicar duas subiria o preco dele duas vezes sobre uma
    // mensalidade que a fatura cobra uma vez.
    const p = await preverReajuste(tenant, { indice: INDICE, agora: AGORA })
    const alvo = p.impedidas.find((x) => x.vehicle_id === semPlano)

    expect(alvo, 'placa sem plano nao pode ser proposta').toBeDefined()
    expect(alvo!.motivo).toMatch(/cadastro do cliente/i)
    expect(p.a_reajustar.some((x) => x.vehicle_id === semPlano)).toBe(false)
  })

  it('nao grava nada — prever e so olhar', async () => {
    const antes = await prisma.reajustes.count({ where: { tenant_id: BigInt(tenant) } })
    await preverReajuste(tenant, { indice: INDICE, agora: AGORA })
    const depois = await prisma.reajustes.count({ where: { tenant_id: BigInt(tenant) } })
    expect(depois).toBe(antes)
  })
})

describe('a aplicacao', () => {
  it('so mexe nas placas ESCOLHIDAS', async () => {
    // "Aplicar tudo" tem de ser uma frase que alguem escreveu, e nao o
    // comportamento padrao de um endpoint chamado sem parametro.
    const r = await aplicarReajuste(tenant, [], { indice: INDICE, agora: AGORA })
    expect(r.aplicados).toBe(0)
  })

  it('grava o reajuste com a janela e os dois valores', async () => {
    const r = await aplicarReajuste(tenant, [comPlano], { indice: INDICE, agora: AGORA, observacao: 'teste' })
    expect(r.aplicados).toBe(1)

    const linha = await prisma.reajustes.findFirst({
      where: { tenant_id: BigInt(tenant), vehicle_id: BigInt(comPlano) },
    })
    lixo.reajustes.push(linha!.id)

    // A conta tem de ser refazivel anos depois: de quanto, para quanto, por
    // qual fator, sobre qual janela.
    expect(Number(linha!.valor_anterior)).toBe(100)
    expect(Number(linha!.valor_novo)).toBeCloseTo(106.17, 2)
    expect(Number(linha!.variacao_pct)).toBeCloseTo(6.1678, 3)
    expect(linha!.janela_inicio.toISOString().slice(0, 10)).toBe('2025-08-01')
    expect(linha!.janela_fim.toISOString().slice(0, 10)).toBe('2026-07-01')
  })

  it('o valor reajustado passa a ser o valor VIGENTE', async () => {
    // Aplicado o primeiro aniversario, a placa sai da lista: o proximo so
    // vence daqui a um ano. E o novo valor de partida e 106,17, nao 100.
    const p = await preverReajuste(tenant, { indice: INDICE, agora: AGORA })
    expect(p.a_reajustar.some((x) => x.vehicle_id === comPlano)).toBe(false)

    const daquiAUmAno = new Date('2027-08-27T12:00:00Z')
    const futura = await preverReajuste(tenant, { indice: INDICE, agora: daquiAUmAno })
    const alvo = futura.a_reajustar.concat(futura.impedidas)
      .find((x) => x.vehicle_id === comPlano)
    expect(alvo!.valor_atual, 'o proximo reajuste parte do valor ja reajustado')
      .toBeCloseTo(106.17, 2)
    expect(alvo!.vigencia).toBe('2027-08-10')
  })

  it('o banco recusa aplicar o mesmo aniversario duas vezes', async () => {
    // Sem a chave unica, um clique duplo dobraria o aumento — e o cliente
    // pagaria por um erro de interface.
    await expect(prisma.reajustes.create({
      data: {
        tenant_id: BigInt(tenant), vehicle_id: BigInt(comPlano),
        vigencia: new Date('2026-08-10T00:00:00Z'),
        janela_inicio: new Date('2025-08-01T00:00:00Z'),
        janela_fim: new Date('2026-07-01T00:00:00Z'),
        indice: INDICE, variacao_pct: 6.1678,
        valor_anterior: 100, valor_novo: 106.17, created_at: new Date(),
      },
    })).rejects.toThrow()
  })
})
