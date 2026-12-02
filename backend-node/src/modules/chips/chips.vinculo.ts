import type { Prisma } from '@prisma/client'
import { prisma } from '../../config/database.js'
import { errors } from '../../core/response.js'

/**
 * Vinculo entre chip e rastreador, sem veiculo no meio.
 *
 * O chip entra no aparelho ANTES de o aparelho ir para um carro: chega o lote
 * de chips, chega o lote de rastreadores, alguem casa os dois na bancada, e a
 * montagem com o veiculo vem depois — as vezes semanas depois. Ate aqui esse
 * intervalo nao tinha onde ser registrado, porque `device_assignments` exige
 * veiculo.
 *
 * Isto NAO substitui a montagem: `device_assignments` continua sendo o
 * registro de veiculo + rastreador + chip, com data de instalacao, remocao e
 * historico. Aqui e so "este chip esta dentro deste aparelho".
 */

export interface Par {
  chip_id: number
  device_id: number
}

export interface Resultado {
  vinculados: number
  detalhes: Array<{ chip_id: number; device_id: number; iccid: string | null; imei: string }>
}

/**
 * Os dois lados disponiveis para parear.
 *
 * "Disponivel" aqui e o que ainda nao tem par: chip sem rastreador e
 * rastreador sem chip. Mostrar o que ja esta vinculado so daria a chance de
 * desfazer sem querer o que alguem ja montou.
 */
export async function paraVincular(tenantId: number) {
  const tid = BigInt(tenantId)

  const [chips, rastreadores] = await Promise.all([
    prisma.chips.findMany({
      where: { tenant_id: tid, device_id: null },
      select: { id: true, iccid: true, linha: true, numero: true, operadora: true, status: true },
      orderBy: [{ iccid: 'asc' }],
    }),
    prisma.$queryRaw<Array<{ id: bigint; imei: string; modelo: string | null; fabricante: string | null; status: string }>>`
      SELECT d.id, d.imei, d.modelo, d.fabricante, d.status
      FROM devices d
      WHERE d.tenant_id = ${tid}
        AND d.id NOT IN (SELECT device_id FROM chips WHERE tenant_id = ${tid} AND device_id IS NOT NULL)
      ORDER BY d.imei ASC
    `,
  ])

  return {
    chips: chips.map((c) => ({ ...c, id: Number(c.id) })),
    rastreadores: rastreadores.map((d) => ({ ...d, id: Number(d.id) })),
  }
}

/**
 * Grava os pares.
 *
 * Tudo numa transacao: um lote pela metade e pior do que um lote recusado —
 * quem esta na bancada nao tem como saber quais dos vinte foram gravados.
 *
 * As recusas acontecem ANTES de escrever qualquer coisa, e dizem qual par tem
 * problema. O chip ja vinculado e o rastreador ja com chip sao os dois casos
 * que aparecem na pratica: duas pessoas montando o mesmo lote, ou a mesma
 * pessoa clicando duas vezes.
 */
export async function vincular(tenantId: number, pares: Par[]): Promise<Resultado> {
  const tid = BigInt(tenantId)
  if (!pares.length) throw errors.unprocessable('Nenhum par informado.')

  const chipIds = pares.map((p) => BigInt(p.chip_id))
  const deviceIds = pares.map((p) => BigInt(p.device_id))
  if (new Set(pares.map((p) => p.chip_id)).size !== pares.length) {
    throw errors.unprocessable('O mesmo chip aparece em mais de um par.')
  }
  if (new Set(pares.map((p) => p.device_id)).size !== pares.length) {
    throw errors.unprocessable('O mesmo rastreador aparece em mais de um par.')
  }

  const [chips, devices] = await Promise.all([
    prisma.chips.findMany({
      where: { id: { in: chipIds }, tenant_id: tid },
      select: { id: true, iccid: true, device_id: true },
    }),
    prisma.devices.findMany({
      where: { id: { in: deviceIds }, tenant_id: tid },
      select: { id: true, imei: true },
    }),
  ])

  const chipPorId = new Map(chips.map((c) => [String(c.id), c]))
  const devicePorId = new Map(devices.map((d) => [String(d.id), d]))

  // Rastreadores que ja tem chip — inclusive um que nao esta neste lote.
  const ocupados = await prisma.chips.findMany({
    where: { tenant_id: tid, device_id: { in: deviceIds } },
    select: { id: true, device_id: true, iccid: true },
  })
  const ocupadoPorDevice = new Map(ocupados.map((c) => [String(c.device_id), c]))

  for (const par of pares) {
    const chip = chipPorId.get(String(par.chip_id))
    const device = devicePorId.get(String(par.device_id))
    if (!chip) throw errors.notFound(`Chip ${par.chip_id} não encontrado nesta empresa.`)
    if (!device) throw errors.notFound(`Rastreador ${par.device_id} não encontrado nesta empresa.`)
    if (chip.device_id !== null && String(chip.device_id) !== String(par.device_id)) {
      throw errors.unprocessable(`O chip ${chip.iccid ?? par.chip_id} já esta em outro rastreador.`)
    }
    const jaTem = ocupadoPorDevice.get(String(par.device_id))
    if (jaTem && String(jaTem.id) !== String(par.chip_id)) {
      throw errors.unprocessable(`O rastreador ${device.imei} já tem o chip ${jaTem.iccid ?? jaTem.id}.`)
    }
  }

  const agora = new Date()
  await prisma.$transaction(async (tx) => {
    for (const par of pares) {
      await tx.chips.update({
        where: { id: BigInt(par.chip_id) },
        data: {
          device_id: BigInt(par.device_id),
          // Chip dentro de aparelho nao esta mais em estoque.
          status: 'em_uso',
          updated_at: agora,
        } as Prisma.chipsUncheckedUpdateInput,
      })
      await tx.devices.update({
        where: { id: BigInt(par.device_id) },
        data: { com_chip: 1, updated_at: agora },
      })
    }
  })

  return {
    vinculados: pares.length,
    detalhes: pares.map((p) => ({
      chip_id: p.chip_id,
      device_id: p.device_id,
      iccid: chipPorId.get(String(p.chip_id))?.iccid ?? null,
      imei: devicePorId.get(String(p.device_id))?.imei ?? '',
    })),
  }
}

/**
 * Desfaz o vinculo de um chip.
 *
 * O chip volta para `disponivel` — ele saiu do aparelho e pode ir para outro.
 * O rastreador perde a marca `com_chip`, a menos que outro chip aponte para
 * ele, o que o UNIQUE nao permite mas a leitura confere assim mesmo.
 */
export async function desvincular(tenantId: number, chipId: number) {
  const tid = BigInt(tenantId)
  const chip = await prisma.chips.findFirst({
    where: { id: BigInt(chipId), tenant_id: tid },
    select: { id: true, device_id: true, iccid: true },
  })
  if (!chip) throw errors.notFound('Chip não encontrado.')
  if (chip.device_id === null) throw errors.unprocessable('Este chip não está vinculado a nenhum rastreador.')

  const agora = new Date()
  await prisma.$transaction(async (tx) => {
    await tx.chips.update({
      where: { id: chip.id },
      data: { device_id: null, status: 'disponivel', updated_at: agora } as Prisma.chipsUncheckedUpdateInput,
    })
    const aindaTem = await tx.chips.count({ where: { tenant_id: tid, device_id: chip.device_id } })
    if (!aindaTem) {
      await tx.devices.update({ where: { id: chip.device_id! }, data: { com_chip: 0, updated_at: agora } })
    }
  })

  return { chip_id: chipId, iccid: chip.iccid }
}
