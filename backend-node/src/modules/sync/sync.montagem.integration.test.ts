import { describe, it, expect, afterAll } from 'vitest'
import { prisma } from '../../config/database.js'
import { gravarDispositivos } from './sync.routes.js'
import { available } from '../vehicle-assembly/vehicle-assembly.service.js'

/**
 * A sincronizacao tem de anotar QUAL RASTREADOR ESTA EM QUAL VEICULO.
 *
 * Ela ja gravava veiculo, rastreador e chip, e ja ligava chip -> rastreador.
 * So o vinculo rastreador -> VEICULO ficava de fora — e como `devices` nao tem
 * coluna de veiculo, `device_assignments` e a unica fonte dele: sem a linha, o
 * vinculo nao existe em lugar nenhum.
 *
 * Em producao isso deu 403 veiculos, 403 rastreadores `instalado` (boa parte
 * comunicando naquele momento) e UMA montagem — a unica feita a mao na tela.
 * Quem olhava "Montar Veiculo" via 1 de 403 e concluia que a tela nao estava
 * carregando. A tela estava certa; o dado e que nunca foi gravado.
 *
 * O caso 4 e o que o usuario reclamou, escrito como teste.
 */

const TENANT = 1n

function dispositivoDaPlataforma(n: number, imei: string) {
  return {
    id: 910000 + n,
    name: `TESTEMONTAGEM${n}`,
    uniqueId: `TESTEMONTAGEM${n}`,
    // O grupo e o CLIENTE na plataforma, e desde 31/08/2026 aparelho sem
    // grupo nao vira veiculo — ele e rastreador de prateleira. Um aparelho
    // EM SERVICO sempre pertence a um grupo; sem isto a fixture representava
    // um estado que a plataforma nao produz para veiculo em uso.
    groupId: 9001,
    imeiequipamento: imei,
    hardware: 'TRACKMAX 4G',
    vendor: 'TRACKMAX',
    icc: `8988000000000000${n}`,
    operator: 'CHIP MAX',
    disabled: false,
  }
}

const IMEI_ORIGINAL = '869880000000001'
const IMEI_TROCADO = '869880000000002'
const EXT_IDS = [910001n]
const IMEIS = [IMEI_ORIGINAL, IMEI_TROCADO]
const ICCIDS = ['89880000000000001']

async function idsDoVeiculo() {
  const v = await prisma.vehicles.findFirst({
    where: { tenant_id: TENANT, id_traccar: EXT_IDS[0] },
    select: { id: true },
  })
  return v
}

async function montagensDoVeiculo() {
  const v = await idsDoVeiculo()
  if (!v) return []
  return prisma.device_assignments.findMany({
    where: { tenant_id: TENANT, vehicle_id: v.id },
    orderBy: { id: 'asc' },
  })
}

afterAll(async () => {
  const devices = await prisma.devices.findMany({
    where: { tenant_id: TENANT, imei: { in: IMEIS } },
    select: { id: true },
  })
  await prisma.device_assignments.deleteMany({
    where: { device_id: { in: devices.map((d) => d.id) } },
  })
  await prisma.chips.deleteMany({ where: { tenant_id: TENANT, iccid: { in: ICCIDS } } })
  await prisma.devices.deleteMany({ where: { tenant_id: TENANT, imei: { in: IMEIS } } })
  await prisma.vehicles.deleteMany({ where: { tenant_id: TENANT, id_traccar: { in: EXT_IDS } } })
})

describe('sync — a montagem veiculo x rastreador', () => {
  it('1) cria o vinculo, com o chip que a plataforma diz estar no aparelho', async () => {
    const c = await gravarDispositivos([dispositivoDaPlataforma(1, IMEI_ORIGINAL)], TENANT)
    expect(c.montagens_criadas).toBe(1)

    const montagens = await montagensDoVeiculo()
    expect(montagens).toHaveLength(1)
    expect(montagens[0].status).toBe('ativo')
    expect(montagens[0].chip_id).not.toBeNull()

    const device = await prisma.devices.findFirst({
      where: { tenant_id: TENANT, imei: IMEI_ORIGINAL },
      select: { id: true },
    })
    expect(montagens[0].device_id).toBe(device?.id)
  })

  it('2) rodar de novo nao empilha montagem repetida', async () => {
    // A sincronizacao roda todo dia. Sem a busca por vinculo ja existente,
    // cada rodada criaria uma linha nova para o mesmo par e em um mes o
    // veiculo teria 30 montagens ativas.
    const c = await gravarDispositivos([dispositivoDaPlataforma(1, IMEI_ORIGINAL)], TENANT)
    expect(c.montagens_criadas).toBe(0)

    const montagens = await montagensDoVeiculo()
    expect(montagens.filter((m) => m.status === 'ativo')).toHaveLength(1)
  })

  it('3) troca de rastreador em campo encerra o vinculo antigo e abre o novo', async () => {
    await gravarDispositivos([dispositivoDaPlataforma(1, IMEI_TROCADO)], TENANT)

    const montagens = await montagensDoVeiculo()
    const ativas = montagens.filter((m) => m.status === 'ativo')
    const removidas = montagens.filter((m) => m.status === 'removido')

    // Um vinculo ativo de cada vez: dois ativos significariam o veiculo com
    // dois rastreadores, e a tela nao teria como saber qual esta valendo.
    expect(ativas).toHaveLength(1)
    expect(removidas).toHaveLength(1)
    expect(removidas[0].data_remocao).not.toBeNull()

    const novo = await prisma.devices.findFirst({
      where: { tenant_id: TENANT, imei: IMEI_TROCADO },
      select: { id: true },
    })
    expect(ativas[0].device_id).toBe(novo?.id)
  })

  it('4) veiculo ja montado para de ser oferecido para montar', async () => {
    // A reclamacao que originou este arquivo tinha duas metades. A visivel era
    // "Montar Veiculo" mostrando 1 de 403. A silenciosa, e pior, era esta:
    // `available` oferece todo veiculo SEM vinculo ativo, entao os 402 com
    // rastreador instalado apareciam como disponiveis. Montar um deles de novo
    // poria o mesmo IMEI em duas montagens.
    const v = await idsDoVeiculo()
    expect(v).not.toBeNull()

    const { vehicles } = (await available(Number(TENANT))) as { vehicles: Array<{ id: bigint }> }
    expect(vehicles.some((x) => x.id === v!.id)).toBe(false)
  })
})
