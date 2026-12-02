import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'

/**
 * `devices.com_chip` E ESPELHO, NAO CADASTRO.
 *
 * Quem sabe se o aparelho tem chip e `chips.device_id`, com unico no banco
 * (`uk_chips_device`): um chip por rastreador. `devices.com_chip` repete esse
 * fato para a listagem, e quem o mantem e o vinculo
 * (`chips/chips.vinculo.ts`) e a sincronizacao.
 *
 * Ate 18/09/2026 ele tambem era EDITAVEL: estava em `FILLABLE`, no zod da
 * rota, e havia um select "Com Chip" no formulario da tela de Rastreadores.
 * Duas fontes da verdade para o mesmo fato, e a segunda escrita a mao — dava
 * para marcar "Sim" num aparelho sem chip nenhum, e "Nao" num que tinha. Quem
 * conferisse estoque pela coluna veria uma conta que nao fecha com a lista de
 * chips, e as duas telas estariam "certas", cada uma lendo a sua fonte.
 */

const MARCA = 'COM_CHIP_ESPELHO'

let api: ApiDeTeste
let tenantId: number
const criados: bigint[] = []

async function criarRastreador(corpo: Record<string, unknown>) {
  const r = await api.post('/api/devices', {
    imei: `86${String(Date.now()).slice(-13)}`,
    modelo: MARCA,
    ...corpo,
  })
  if (r.status === 201) criados.push(BigInt(Number(r.json.data.id)))
  return r
}

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantId = await tenantDeTeste()
})

afterAll(async () => {
  if (criados.length > 0) {
    await prisma.devices.deleteMany({ where: { id: { in: criados } } })
  }
  await api.encerrar()
})

describe('com_chip nao e preenchido pelo formulario', () => {
  it('nasce em 0 mesmo quando o cadastro pede 1', async () => {
    const r = await criarRastreador({ com_chip: 1 })
    expect(r.status, r.texto).toBe(201)

    const d = await prisma.devices.findUniqueOrThrow({
      where: { id: BigInt(Number(r.json.data.id)) },
      select: { com_chip: true, tenant_id: true },
    })
    expect(d.com_chip, 'o formulario marcou "com chip" num aparelho sem chip').toBe(0)
    expect(Number(d.tenant_id)).toBe(tenantId)
  })

  it('a edicao tambem nao muda a marca', async () => {
    const criado = await criarRastreador({})
    expect(criado.status, criado.texto).toBe(201)
    const id = Number(criado.json.data.id)

    const r = await api.put(`/api/devices/${id}`, { com_chip: 1, modelo: `${MARCA} editado` })
    expect(r.status, r.texto).toBe(200)

    const d = await prisma.devices.findUniqueOrThrow({
      where: { id: BigInt(id) },
      select: { com_chip: true, modelo: true },
    })
    expect(d.com_chip, 'a edicao conseguiu marcar "com chip" sem vincular chip').toBe(0)
    // O resto da edicao continua valendo: o campo recusado nao derruba a rota.
    expect(d.modelo).toBe(`${MARCA} editado`)
  })
})
