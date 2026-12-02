import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { tenantDeTeste } from '../../test-support/api.js'
import { criarTenantVizinho, removerTenantVizinho, type TenantVizinho } from '../../test-support/dois-tenants.js'
import { prisma } from '../../config/database.js'
import { coordenadasDoAtendimento, coordenadaJaConhecida } from './mapa-do-atendimento.js'

/**
 * O MAPA DO ATENDIMENTO — o que estes testes seguram.
 *
 * Nenhum deles fala com o geocodificador, e isso e proposital: teste que
 * depende do Nominatim fica vermelho quando um servico de terceiro cai, e um
 * vermelho que nao e defeito ensina a ignorar a suite. Os tres casos aqui ou
 * param ANTES da rede (endereco ja conhecido, nada mudou) ou caem no caminho
 * em que `enderecoParaBusca` recusa a consulta por falta de cidade.
 *
 * 1. **Endereco repetido custa uma consulta so.** Dez ordens no mesmo cliente
 *    tem o mesmo endereco; sem o reaproveitamento, a carga das ordens antigas
 *    seria uma consulta por ordem contra um servico que permite uma por
 *    segundo — e o preco do abuso e o IP da VPS bloqueado, que tira o mapa de
 *    todo mundo.
 *
 * 2. **O reaproveitamento NAO atravessa empresa.** Endereco e dado de cliente.
 *    Buscar a coordenada "ja conhecida" em qualquer empresa seria vazamento
 *    por um caminho que nem parece um — e ainda cravaria o pino do cliente de
 *    outra empresa na ordem desta. Ver `fk-nao-protege-multi-empresa`.
 *
 * 3. **Editar o que nao e endereco nao mexe no mapa.** A funcao devolve `{}`,
 *    e isso importa: espalhar `latitude: null` num update de status apagaria o
 *    mapa de uma ordem que ja o tinha, sem erro nenhum e sem ninguem notar.
 *
 * 4. **Ordem SEM mapa tenta de novo ao ser regravada.** A tela diz, em letras
 *    grandes, "salve o cadastro de novo para tentar outra vez" — e ate
 *    08/10/2026 isso era mentira: a reconsulta so acontecia quando o endereco
 *    MUDAVA, entao regravar o mesmo endereco nao fazia nada e a ordem ficava
 *    sem mapa para sempre. Era o caso de TODAS as 17 ordens da empresa 63, e
 *    foi o print que o dono mandou. Ordem que JA TEM mapa continua intocada:
 *    sem isso, toda edicao de status gastaria consulta num servico de cortesia
 *    que permite uma por segundo.
 */

const COORD = { latitude: -23.5505199, longitude: -46.6333094 }
const ENDERECO = 'AV. PAULISTA, 1000 — TESTE DO MAPA'

let tenantA: number
let vizinho: TenantVizinho
const ordens: bigint[] = []

async function clienteDaCasa(tenantId: number): Promise<bigint> {
  const c = await prisma.clients.findFirst({
    where: { tenant_id: BigInt(tenantId) }, select: { id: true },
  })
  if (!c) throw new Error(`empresa ${tenantId} sem cliente na semente`)
  return c.id
}

/** Uma ordem JA resolvida, que e o que o reaproveitamento procura. */
async function ordemComMapa(tenantId: number, endereco: string): Promise<bigint> {
  const o = await prisma.service_orders.create({
    data: {
      tenant_id: BigInt(tenantId),
      numero_os: `MAPA-${Date.now()}-${ordens.length}`,
      tipo_servico: 'manutencao',
      client_id: await clienteDaCasa(tenantId),
      endereco,
      status: 'aberta',
      latitude: COORD.latitude,
      longitude: COORD.longitude,
      geocodificado_em: new Date(),
      created_at: new Date(),
      updated_at: new Date(),
    },
    select: { id: true },
  })
  ordens.push(o.id)
  return o.id
}

beforeAll(async () => {
  tenantA = await tenantDeTeste()
  vizinho = await criarTenantVizinho()
})

afterAll(async () => {
  if (ordens.length) await prisma.service_orders.deleteMany({ where: { id: { in: ordens } } })
  await removerTenantVizinho(vizinho)
})

describe('a coordenada do atendimento', () => {
  it('reaproveita o endereco que a propria empresa ja resolveu', async () => {
    await ordemComMapa(tenantA, ENDERECO)

    const achada = await coordenadaJaConhecida(ENDERECO, tenantA)
    expect(achada, 'a ordem irma devia ter sido encontrada').not.toBeNull()

    const campos = await coordenadasDoAtendimento(
      { endereco: ENDERECO, client_id: await clienteDaCasa(tenantA) }, tenantA
    )
    expect(Number(campos.latitude)).toBeCloseTo(COORD.latitude, 6)
    expect(Number(campos.longitude)).toBeCloseTo(COORD.longitude, 6)
    expect(campos.geocodificado_em).toBeInstanceOf(Date)
  })

  it('NAO usa a coordenada de outra empresa para o mesmo endereco', async () => {
    const soDoVizinho = 'RUA EXCLUSIVA DO VIZINHO, 77 — TESTE DO MAPA'
    await ordemComMapa(vizinho.tenantId, soDoVizinho)

    // A empresa A nunca resolveu este endereco: para ela, ele e desconhecido.
    expect(await coordenadaJaConhecida(soDoVizinho, tenantA)).toBeNull()
    // E o vizinho continua enxergando o dele — a busca filtra, nao esconde.
    expect(await coordenadaJaConhecida(soDoVizinho, vizinho.tenantId)).not.toBeNull()
  })

  it('nao mexe no mapa quando a edicao nao tocou no endereco', async () => {
    const atual = { endereco: ENDERECO, client_id: await clienteDaCasa(tenantA), latitude: null }
    const campos = await coordenadasDoAtendimento({ status: 'em_andamento' }, tenantA, atual)
    expect(campos, 'editar o status nao pode apagar a coordenada').toEqual({})
  })

  it('tenta de novo quando a ordem NAO tem mapa e o endereco e regravado igual', async () => {
    // A irma ja resolvida e o que permite provar isto sem falar com a rede: o
    // reaproveitamento responde antes de qualquer consulta.
    await ordemComMapa(tenantA, ENDERECO)
    const atual = { endereco: ENDERECO, client_id: await clienteDaCasa(tenantA), latitude: null }

    const campos = await coordenadasDoAtendimento({ endereco: ENDERECO }, tenantA, atual)

    expect(campos, 'regravar o mesmo endereco numa ordem sem mapa tem de tentar de novo').not.toEqual({})
    expect(Number(campos.latitude)).toBeCloseTo(COORD.latitude, 6)
  })

  it('NAO reconsulta quando a ordem ja tem mapa e o endereco veio igual', async () => {
    const atual = {
      endereco: ENDERECO, client_id: await clienteDaCasa(tenantA), latitude: COORD.latitude,
    }
    const campos = await coordenadasDoAtendimento({ endereco: ENDERECO }, tenantA, atual)
    expect(campos, 'ordem com mapa nao pode gastar consulta a cada gravacao').toEqual({})
  })

  it('limpa a coordenada quando o endereco e apagado', async () => {
    const atual = { endereco: ENDERECO, client_id: await clienteDaCasa(tenantA), latitude: null }
    const campos = await coordenadasDoAtendimento({ endereco: '' }, tenantA, atual)
    expect(campos.latitude).toBeNull()
    expect(campos.longitude).toBeNull()
    // A marca FICA: "tentamos e nao ha o que achar" nao e "nunca tentamos".
    expect(campos.geocodificado_em).toBeInstanceOf(Date)
  })
})
