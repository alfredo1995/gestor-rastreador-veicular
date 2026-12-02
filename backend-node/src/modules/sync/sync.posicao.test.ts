import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { prisma } from '../../config/database.js'
import { gravarPosicoes, ignicaoDaPosicao } from './sync.posicao.js'

/**
 * Gravacao das posicoes.
 *
 * O que estes testes travam:
 *   - a posicao cai no veiculo certo, pelo `id_traccar`
 *   - gravar duas vezes ATUALIZA, nao duplica — e o que o job automatico faz
 *     o dia inteiro, e sem o indice unico o mapa mostraria o mesmo veiculo
 *     em dois lugares
 *   - `created_at` nao se mexe na atualizacao: e quando o veiculo apareceu no
 *     mapa, nao a hora da ultima posicao
 *   - velocidade converte de no para km/h (a plataforma manda em no)
 *   - posicao de aparelho que nao existe aqui e contada, nao gravada
 *   - o veiculo de outra empresa nao e tocado
 *   - a ignicao sai de `attributes.ignition` e e GRAVADA — ela existia na
 *     coluna, na API e no mapa, e so a gravacao faltava; a frota inteira
 *     aparecia desligada
 *   - aparelho que nao informa ignicao fica NULO, e nao zero
 *
 * Uma empresa propria e criada e removida ao final.
 */

const MARCA = 'TESTE_POSICOES'

let tenantId: bigint
let vizinhoId: bigint
let veiculoA: bigint
let veiculoB: bigint
let veiculoVizinho: bigint

async function criarEmpresa(ordem: number): Promise<bigint> {
  const sufixo = String(Date.now()).slice(-8)
  const agora = new Date()
  const t = await prisma.tenants.create({
    data: {
      empresa_nome: `${MARCA} ${sufixo}-${ordem}`,
      cnpj: `95.${sufixo.slice(0, 3)}.${sufixo.slice(3, 6)}/000${ordem}-95`,
      email: `pos.${sufixo}.${ordem}@posicoes-teste.local`,
      status: 'ativo', plano: 'basico', created_at: agora, updated_at: agora,
    },
  })
  return t.id
}

async function criarVeiculo(tenant: bigint, placa: string, idTraccar: number): Promise<bigint> {
  const agora = new Date()
  const v = await prisma.vehicles.create({
    data: {
      tenant_id: tenant, placa, marca: MARCA, modelo: 'TESTE',
      id_traccar: BigInt(idTraccar), status: 'ativo', created_at: agora, updated_at: agora,
    },
  })
  return v.id
}

/** Posicao no formato que a plataforma devolve. */
function posicao(deviceId: number, extra: Record<string, unknown> = {}) {
  return {
    deviceId,
    latitude: -22.13,
    longitude: -51.43,
    speed: 0,
    course: 90,
    address: 'Rua Teste, 100',
    deviceTime: '2026-08-19T12:00:00Z',
    ...extra,
  }
}

const lerPosicao = (veiculo: bigint) =>
  prisma.last_positions.findFirstOrThrow({ where: { vehicle_id: veiculo } })

beforeAll(async () => {
  tenantId = await criarEmpresa(1)
  vizinhoId = await criarEmpresa(2)
  veiculoA = await criarVeiculo(tenantId, 'TST0A01', 900001)
  veiculoB = await criarVeiculo(tenantId, 'TST0B02', 900002)
  veiculoVizinho = await criarVeiculo(vizinhoId, 'TST0V03', 900003)
})

beforeEach(async () => {
  await prisma.last_positions.deleteMany({ where: { tenant_id: { in: [tenantId, vizinhoId] } } })
  await prisma.position_history.deleteMany({ where: { tenant_id: { in: [tenantId, vizinhoId] } } })
})

afterAll(async () => {
  await prisma.last_positions.deleteMany({ where: { tenant_id: { in: [tenantId, vizinhoId] } } })
  await prisma.position_history.deleteMany({ where: { tenant_id: { in: [tenantId, vizinhoId] } } })
  await prisma.vehicles.deleteMany({ where: { tenant_id: { in: [tenantId, vizinhoId] } } })
  await prisma.tenants.deleteMany({ where: { id: { in: [tenantId, vizinhoId] } } })
})

describe('gravacao', () => {
  it('casa a posicao com o veiculo pelo id_traccar', async () => {
    const r = await gravarPosicoes([posicao(900001), posicao(900002)], tenantId)

    expect(r.recebidas).toBe(2)
    expect(r.gravadas).toBe(2)
    expect(r.sem_veiculo).toBe(0)
    expect(Number((await lerPosicao(veiculoA)).latitude)).toBeCloseTo(-22.13, 4)
    expect(await lerPosicao(veiculoB)).toBeTruthy()
  })

  it('converte a velocidade de no para km/h', async () => {
    // 10 nos = 18,52 km/h -> 19 arredondado.
    await gravarPosicoes([posicao(900001, { speed: 10 })], tenantId)
    expect((await lerPosicao(veiculoA)).velocidade).toBe(19)
  })

  it('guarda a hora do APARELHO, nao a da gravacao', async () => {
    await gravarPosicoes([posicao(900001, { deviceTime: '2026-08-19T10:30:00Z' })], tenantId)
    const p = await lerPosicao(veiculoA)
    expect(p.data_hora?.toISOString()).toBe('2026-08-19T10:30:00.000Z')
  })

  /**
   * O teste de traducao (`ignicaoDaPosicao`) passaria mesmo se a coluna nao
   * fosse gravada — foi exatamente essa a falha original: a leitura existia
   * na cabeca de quem escreveu, e o INSERT nao levava a coluna. Este afirma
   * sobre o BANCO.
   */
  it('grava a ignicao que veio da plataforma', async () => {
    await gravarPosicoes([
      posicao(900001, { attributes: { ignition: true } }),
      posicao(900002, { attributes: { ignition: false } }),
    ], tenantId)

    expect((await lerPosicao(veiculoA)).ignicao).toBe(1)
    expect((await lerPosicao(veiculoB)).ignicao).toBe(0)
  })

  it('grava NULO para o aparelho que nao informa ignicao', async () => {
    await gravarPosicoes([posicao(900001, { attributes: { sat: 12 } })], tenantId)
    expect((await lerPosicao(veiculoA)).ignicao).toBeNull()
  })

  it('a ignicao acompanha a posicao nova ao regravar', async () => {
    // Ligada, depois desligada: se a coluna ficasse de fora da parte do
    // UPDATE, o veiculo apareceria ligado para sempre depois do primeiro
    // giro de chave — e o mapa mentiria com dado que um dia foi verdade.
    await gravarPosicoes([posicao(900001, { attributes: { ignition: true } })], tenantId)
    expect((await lerPosicao(veiculoA)).ignicao).toBe(1)

    await gravarPosicoes([posicao(900001, { attributes: { ignition: false } })], tenantId)
    expect((await lerPosicao(veiculoA)).ignicao).toBe(0)
  })

  /**
   * O gemeo do teste da ignicao, pelo mesmo motivo e com a mesma historia.
   *
   * `bloqueioDaPosicao` ja existia e ja era testada em
   * `estado-do-aparelho.test.ts` — e nada disso prova que a coluna chega ao
   * banco. Em 01/10/2026 o bloqueio veio para `last_positions` porque a LISTA
   * do mapa precisa dele; se o INSERT esquecer a coluna, o cartao mostra
   * "Bloqueio —" na frota inteira, que e indistinguivel de "nenhum aparelho
   * sabe responder". Erro silencioso de novo, no mesmo lugar.
   */
  it('grava o bloqueio do motor que veio da plataforma', async () => {
    await gravarPosicoes([
      posicao(900001, { attributes: { blocked: true } }),
      posicao(900002, { attributes: { blocked: false } }),
    ], tenantId)

    expect((await lerPosicao(veiculoA)).bloqueio).toBe(1)
    expect((await lerPosicao(veiculoB)).bloqueio).toBe(0)
  })

  it('grava NULO para o aparelho que nao sabe responder sobre bloqueio', async () => {
    // NAO e "livre": o cartao precisa poder dizer "o aparelho nao informa",
    // e zero ali afirmaria que o motor esta destravado a partir de silencio.
    await gravarPosicoes([posicao(900001, { attributes: { ignition: true } })], tenantId)
    expect((await lerPosicao(veiculoA)).bloqueio).toBeNull()
  })

  it('o bloqueio acompanha a posicao nova ao regravar', async () => {
    await gravarPosicoes([posicao(900001, { attributes: { blocked: true } })], tenantId)
    expect((await lerPosicao(veiculoA)).bloqueio).toBe(1)

    await gravarPosicoes([posicao(900001, { attributes: { blocked: false } })], tenantId)
    expect((await lerPosicao(veiculoA)).bloqueio).toBe(0)
  })

  it('conta, sem gravar, a posicao de aparelho que nao existe aqui', async () => {
    const r = await gravarPosicoes([posicao(900001), posicao(777777)], tenantId)

    expect(r.gravadas).toBe(1)
    expect(r.sem_veiculo).toBe(1)
    const total = await prisma.last_positions.count({ where: { tenant_id: tenantId } })
    expect(total).toBe(1)
  })

  it('aguenta lote maior que o bloco de gravacao', async () => {
    // Repete os dois veiculos varias vezes: o ultimo valor e que vale, e o
    // caminho de mais de um bloco fica exercitado.
    const muitas = Array.from({ length: 250 }, (_, i) => posicao(i % 2 === 0 ? 900001 : 900002))
    const r = await gravarPosicoes(muitas, tenantId)

    expect(r.gravadas).toBe(250)
    const total = await prisma.last_positions.count({ where: { tenant_id: tenantId } })
    expect(total).toBe(2)
  })
})

describe('rodar de novo', () => {
  it('atualiza a posicao em vez de criar outra linha', async () => {
    await gravarPosicoes([posicao(900001, { latitude: -20.0 })], tenantId)
    await gravarPosicoes([posicao(900001, { latitude: -25.5 })], tenantId)

    const linhas = await prisma.last_positions.findMany({ where: { vehicle_id: veiculoA } })
    // O ponto do teste: UMA linha. Sem o indice unico seriam duas, e o mapa
    // mostraria o veiculo em dois lugares.
    expect(linhas).toHaveLength(1)
    expect(Number(linhas[0]!.latitude)).toBeCloseTo(-25.5, 4)
  })

  it('nao mexe em created_at ao atualizar', async () => {
    await gravarPosicoes([posicao(900001)], tenantId)
    const antes = await lerPosicao(veiculoA)

    await gravarPosicoes([posicao(900001, { latitude: -30 })], tenantId)
    const depois = await lerPosicao(veiculoA)

    expect(depois.created_at?.getTime()).toBe(antes.created_at?.getTime())
    expect(depois.updated_at!.getTime()).toBeGreaterThanOrEqual(antes.updated_at!.getTime())
  })
})

describe('isolamento entre empresas', () => {
  it('nao grava no veiculo de outra empresa, nem com o mesmo id_traccar', async () => {
    await gravarPosicoes([posicao(900003)], vizinhoId)
    const doVizinho = await lerPosicao(veiculoVizinho)

    // A nossa empresa nao tem veiculo com id_traccar 900003.
    const r = await gravarPosicoes([posicao(900003, { latitude: -1 })], tenantId)

    expect(r.gravadas).toBe(0)
    expect(r.sem_veiculo).toBe(1)
    expect(Number((await lerPosicao(veiculoVizinho)).latitude)).toBeCloseTo(Number(doVizinho.latitude), 4)
  })
})


/**
 * A ignicao, traduzida.
 *
 * As entradas abaixo sao as que a plataforma da APOLLOSAT devolveu de fato em
 * 27/08/2026 (booleano, e ausente em 9 dos 400). As demais existem porque
 * `attributes` e um mapa aberto: o dia em que um protocolo mandar a string
 * "false", `Boolean` diria VERDADEIRO e o pino ficaria verde com o carro
 * desligado.
 */
describe('leitura da ignicao', () => {
  it('le o booleano que a plataforma manda', () => {
    expect(ignicaoDaPosicao({ attributes: { ignition: true } })).toBe(1)
    expect(ignicaoDaPosicao({ attributes: { ignition: false } })).toBe(0)
  })

  it('devolve NULO quando o aparelho nao informa — nunca zero', () => {
    // Zero seria afirmar "desligado" a partir de silencio.
    expect(ignicaoDaPosicao({ attributes: { sat: 15, motion: true } })).toBeNull()
    expect(ignicaoDaPosicao({ attributes: {} })).toBeNull()
    expect(ignicaoDaPosicao({})).toBeNull()
    expect(ignicaoDaPosicao({ attributes: null })).toBeNull()
  })

  it('nao confunde a string "false" com verdadeiro', () => {
    expect(ignicaoDaPosicao({ attributes: { ignition: 'false' } })).toBe(0)
    expect(ignicaoDaPosicao({ attributes: { ignition: 'true' } })).toBe(1)
    expect(ignicaoDaPosicao({ attributes: { ignition: '0' } })).toBe(0)
    expect(ignicaoDaPosicao({ attributes: { ignition: '1' } })).toBe(1)
  })

  it('aceita numero, e recusa o que nao sabe ler', () => {
    expect(ignicaoDaPosicao({ attributes: { ignition: 1 } })).toBe(1)
    expect(ignicaoDaPosicao({ attributes: { ignition: 0 } })).toBe(0)
    expect(ignicaoDaPosicao({ attributes: { ignition: 'talvez' } })).toBeNull()
    expect(ignicaoDaPosicao({ attributes: { ignition: {} } })).toBeNull()
  })

  it('a posicao REAL da plataforma, copiada campo a campo', () => {
    // Recorte de GET /api/positions da APOLLOSAT em 27/08/2026.
    const real = {
      id: 5562397308,
      deviceId: 40960,
      attributes: {
        sat: 15, operator: 'TIM', ignition: true, event: 0, archive: false,
        odometer: 57250, distance: 20.32, totalDistance: 127253646.73,
        motion: true, blocked: false, hours: 12664679000,
      },
      latitude: -18.463285555555554, longitude: -49.09411111111111,
      speed: 12.419011000000001, course: 83,
      deviceTime: '2026-08-27T12:06:43.000+00:00',
    }
    expect(ignicaoDaPosicao(real)).toBe(1)
  })
})

/**
 * O HISTORICO DE ROTA, que ate 18/09/2026 nunca foi escrito.
 *
 * `position_history` existia no schema, a tela de Historico consultava, a
 * retencao sabia apagar dela e a LGPD a listava como dado pessoal — e a tabela
 * tinha ZERO linhas em producao, porque nada escrevia. A tela nunca teve como
 * parecer errada: ela sempre respondeu "nenhum ponto no periodo".
 */
describe('historico de rota', () => {
  const historico = (veiculo: bigint) =>
    prisma.position_history.findMany({
      where: { vehicle_id: veiculo }, orderBy: { data_hora: 'asc' },
    })

  it('cada posicao sincronizada vira um ponto do trajeto', async () => {
    await gravarPosicoes([posicao(900001), posicao(900002)], tenantId)

    const pontos = await historico(veiculoA)
    expect(pontos.length, 'a posicao nao virou ponto do historico').toBe(1)
    expect(Number(pontos[0]!.latitude)).toBeCloseTo(-22.13, 4)
    expect((await historico(veiculoB)).length).toBe(1)
  })

  /**
   * O TRAJETO SAO TODAS AS POSICOES, e nao a ultima de cada veiculo.
   *
   * `last_positions` recebe uma por veiculo porque e um retrato. Guardar so a
   * ultima aqui transformaria a rota numa reta entre dois pontos distantes —
   * exatamente o que o operador abre a tela para NAO ver.
   */
  it('guarda todos os momentos da leva, nao so o ultimo', async () => {
    await gravarPosicoes([
      posicao(900001, { deviceTime: '2026-08-19T12:00:00Z', latitude: -22.10 }),
      posicao(900001, { deviceTime: '2026-08-19T12:05:00Z', latitude: -22.11 }),
      posicao(900001, { deviceTime: '2026-08-19T12:10:00Z', latitude: -22.12 }),
    ], tenantId)

    const pontos = await historico(veiculoA)
    expect(pontos.length, 'o trajeto perdeu pontos pelo caminho').toBe(3)
    expect(Number(pontos[0]!.latitude)).toBeCloseTo(-22.10, 4)
    expect(Number(pontos[2]!.latitude)).toBeCloseTo(-22.12, 4)
  })

  /**
   * O JOB RODA A CADA 120s, E O CARRO PARADO DEVOLVE A MESMA POSICAO.
   *
   * Sem a unicidade (empresa, veiculo, momento), um veiculo parado gravaria a
   * mesma linha 30 vezes por hora e o historico viraria uma pilha de
   * repeticoes — com a retencao apagando trajeto de verdade para dar lugar a
   * elas.
   */
  it('sincronizar de novo NAO repete o mesmo ponto', async () => {
    await gravarPosicoes([posicao(900001)], tenantId)
    await gravarPosicoes([posicao(900001)], tenantId)
    await gravarPosicoes([posicao(900001)], tenantId)

    expect((await historico(veiculoA)).length, 'o carro parado duplicou o historico').toBe(1)
  })

  /**
   * Repetido DENTRO da mesma leva tambem precisa ser tratado: no PostgreSQL um
   * `ON CONFLICT` nao pode atingir a mesma linha duas vezes no mesmo comando, e
   * o INSERT inteiro falharia — a leva toda se perderia, e so no PostgreSQL.
   */
  it('aguenta a mesma posicao repetida dentro de uma leva', async () => {
    await gravarPosicoes([posicao(900001), posicao(900001), posicao(900001)], tenantId)

    expect((await historico(veiculoA)).length).toBe(1)
  })

  it('o veiculo de outra empresa nao entra neste historico', async () => {
    await gravarPosicoes([posicao(900001)], tenantId)

    expect((await historico(veiculoVizinho)).length).toBe(0)
  })
})
