import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { prisma } from '../../config/database.js'
import { tenantDeTeste } from '../../test-support/api.js'
import { gravarDispositivos } from './sync.routes.js'

/**
 * A SINCRONIZACAO NAO DESFAZ O ESTOQUE.
 *
 * ─── O defeito que isto impede ───────────────────────────────────────
 *
 * `estoque` e uma afirmacao que so uma PESSOA consegue fazer: a plataforma ve
 * o aparelho, mas nao sabe se ele esta num carro ou numa gaveta. Quando alguem
 * desmonta o conjunto, o rastreador volta para `estoque` e a montagem vira
 * `removido`.
 *
 * Ate 31/08/2026 a rodada seguinte desfazia isso em silencio: nao achava
 * montagem ativa, criava uma nova, e gravava `status: 'instalado'` por cima. O
 * estoque voltava a zero sozinho e a decisao de quem operou era apagada.
 *
 * Medido no dia: a empresa 2 tinha 4 rastreadores de reserva liberados a mao, e
 * eles voltariam a "instalado" na primeira sincronizacao bem sucedida.
 *
 * ─── O que estes testes travam ───────────────────────────────────────
 *
 * Os dois lados, porque errar em qualquer um deles e caro:
 *
 *   estoque    nao vira montagem, nao vira `instalado` — e a recusa e CONTADA;
 *   instalado  continua sendo montado normalmente, senao a sincronizacao
 *              deixaria de consertar o vinculo que ela existe para consertar.
 *
 * O teste entrega o dispositivo CRU, do jeito que a plataforma devolve, e nao
 * o mapeado: `gravarDispositivos` mapeia por dentro, e passar o mapeado
 * pularia justamente a traducao onde a placa e o IMEI sao decididos.
 */

const MARCA = 'TESTE_ESTOQUE_PRESERVADO'
const IMEI_GAVETA = '888000111222333'
const IMEI_NO_CARRO = '888000111222444'
const PLACA_NO_CARRO = 'QZX9K88'

let tenantId: number
const criados = { veiculos: [] as bigint[], devices: [] as bigint[] }

/**
 * O dispositivo como a plataforma devolve em `GET /api/devices`.
 *
 * Aparelho de prateleira nao tem placa no nome — a plataforma o chama de
 * `ID <uniqueId>`, e foi exatamente assim que os 4 de producao apareceram.
 */
function daPlataforma(extId: number, imei: string, placa: string | null): Record<string, unknown> {
  return {
    id: extId,
    name: placa ?? `ID ${imei}`,
    uniqueId: imei,
    status: 'offline',
    disabled: false,
    // Os dois nascem EM SERVICO, num grupo — e o de prateleira so vai para a
    // gaveta quando uma PESSOA desmonta o conjunto, que e o caso que esta
    // suite existe para travar. Aparelho que chega SEM grupo tem suite
    // propria (`sem-dono-nao-vira-veiculo`): la ele nem vira veiculo.
    groupId: 9002,
    model: MARCA,
    lastUpdate: null,
  }
}

async function estadoDo(imei: string) {
  const d = await prisma.devices.findFirst({
    where: { tenant_id: BigInt(tenantId), imei },
    select: { id: true, status: true },
  })
  if (!d) return null
  const montagens = await prisma.device_assignments.count({
    where: { device_id: d.id, status: 'ativo' },
  })
  return { id: d.id, status: d.status, montagens }
}

beforeAll(async () => {
  tenantId = await tenantDeTeste()
  // Primeira rodada: os dois entram como a sincronizacao sempre fez.
  await gravarDispositivos(
    [daPlataforma(910001, IMEI_GAVETA, null), daPlataforma(910002, IMEI_NO_CARRO, PLACA_NO_CARRO)],
    BigInt(tenantId)
  )
  for (const imei of [IMEI_GAVETA, IMEI_NO_CARRO]) {
    const e = await estadoDo(imei)
    if (e) criados.devices.push(e.id)
  }
  const vs = await prisma.vehicles.findMany({
    where: { tenant_id: BigInt(tenantId), id_traccar: { in: [910001, 910002] } },
    select: { id: true },
  })
  criados.veiculos.push(...vs.map((v) => v.id))
})

afterAll(async () => {
  if (criados.devices.length) {
    await prisma.device_assignments.deleteMany({ where: { device_id: { in: criados.devices } } })
    await prisma.devices.deleteMany({ where: { id: { in: criados.devices } } })
  }
  if (criados.veiculos.length) {
    await prisma.vehicles.deleteMany({ where: { id: { in: criados.veiculos } } })
  }
})

describe('a primeira rodada monta os dois, como sempre fez', () => {
  it('rastreador novo entra instalado e montado', async () => {
    const gaveta = await estadoDo(IMEI_GAVETA)
    const carro = await estadoDo(IMEI_NO_CARRO)
    expect(gaveta?.status).toBe('instalado')
    expect(gaveta?.montagens).toBe(1)
    expect(carro?.status).toBe('instalado')
    expect(carro?.montagens).toBe(1)
  })
})

describe('depois que uma PESSOA devolve o rastreador ao estoque', () => {
  it('a rodada seguinte NAO o remonta e NAO o marca como instalado', async () => {
    const antes = await estadoDo(IMEI_GAVETA)
    // O que `vehicle-assembly.destroy` faz quando alguem desmonta o conjunto.
    await prisma.device_assignments.updateMany({
      where: { device_id: antes!.id, status: 'ativo' },
      data: { status: 'removido', data_remocao: new Date(), updated_at: new Date() },
    })
    await prisma.devices.update({
      where: { id: antes!.id },
      data: { status: 'estoque', updated_at: new Date() },
    })

    const r = await gravarDispositivos(
      [daPlataforma(910001, IMEI_GAVETA, null)],
      BigInt(tenantId)
    )

    const depois = await estadoDo(IMEI_GAVETA)
    expect(depois?.status, 'a plataforma nao pode dizer que ele saiu da gaveta').toBe('estoque')
    expect(depois?.montagens, 'a montagem nao pode ser recriada').toBe(0)
    expect(r.rastreadores_em_estoque, 'a recusa tem de ser CONTADA, e nao silenciosa').toBe(1)
  })

  it('o rastreador que continua no carro segue sendo montado', async () => {
    // O outro lado. Sem este teste, uma guarda invertida — ou larga demais —
    // faria a sincronizacao parar de consertar vinculo nenhum, e isso e o
    // defeito de 20/08 de volta: 403 aparelhos com uma montagem so.
    const antes = await estadoDo(IMEI_NO_CARRO)
    await prisma.device_assignments.deleteMany({ where: { device_id: antes!.id } })

    const r = await gravarDispositivos(
      [daPlataforma(910002, IMEI_NO_CARRO, PLACA_NO_CARRO)],
      BigInt(tenantId)
    )

    const depois = await estadoDo(IMEI_NO_CARRO)
    expect(depois?.status).toBe('instalado')
    expect(depois?.montagens, 'a sincronizacao continua preenchendo lacuna').toBe(1)
    expect(r.rastreadores_em_estoque).toBe(0)
  })

  it('o resto do cadastro do aparelho continua sendo atualizado', async () => {
    // A recusa e SO sobre o status e a montagem. O que a plataforma sabe de
    // verdade — ultima comunicacao, modelo, identificador — nao esta em
    // disputa, e congelar isso junto seria trocar um defeito por outro.
    const alvo = await estadoDo(IMEI_GAVETA)
    const d = daPlataforma(910001, IMEI_GAVETA, null)
    d.status = 'online'

    await gravarDispositivos([d], BigInt(tenantId))

    const linha = await prisma.devices.findUnique({
      where: { id: alvo!.id },
      select: { status: true, status_plataforma: true },
    })
    expect(linha?.status, 'o status do RASTOR continua sendo do RASTOR').toBe('estoque')
    expect(linha?.status_plataforma, 'o espelho da plataforma continua acompanhando').toBe('online')
  })
})
