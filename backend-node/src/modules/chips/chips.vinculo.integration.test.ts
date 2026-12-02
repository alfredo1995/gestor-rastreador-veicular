import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'

/**
 * O vinculo chip <-> rastreador e uma operacao de LOTE que grava em duas
 * tabelas. Os modos de falhar sao todos silenciosos:
 *
 *  - gravar metade do lote e devolver sucesso;
 *  - deixar dois chips no mesmo rastreador;
 *  - deixar o rastreador marcado como "com chip" depois de tirar o chip.
 *
 * Nenhum deles quebra a tela. Por isso cada um tem um teste.
 */

interface ParaVincular {
  chips: Array<{ id: number; iccid: string | null }>
  rastreadores: Array<{ id: number; imei: string }>
}

describe('chips — vinculo com rastreador', () => {
  let api: ApiDeTeste
  let tenantId: number
  const criados: { chips: bigint[]; devices: bigint[] } = { chips: [], devices: [] }

  beforeAll(async () => {
    api = await subirApi()
    await api.autenticar()
    tenantId = await tenantDeTeste()

    // Material proprio, para nao mexer no cadastro de quem roda os testes.
    const agora = new Date()
    for (const n of [1, 2, 3]) {
      const chip = await prisma.chips.create({
        data: {
          tenant_id: BigInt(tenantId), iccid: `TESTEVINC${n}`, status: 'disponivel',
          created_at: agora, updated_at: agora,
        },
      })
      const device = await prisma.devices.create({
        data: {
          tenant_id: BigInt(tenantId), imei: `TESTEVINCDEV${n}`, status: 'estoque',
          com_chip: 0, created_at: agora, updated_at: agora,
        },
      })
      criados.chips.push(chip.id)
      criados.devices.push(device.id)
    }
  })

  afterAll(async () => {
    await prisma.chips.deleteMany({ where: { id: { in: criados.chips } } })
    await prisma.devices.deleteMany({ where: { id: { in: criados.devices } } })
    await api.encerrar()
  })

  async function paraVincular(): Promise<ParaVincular> {
    const r = await api.get('/api/chips/para-vincular')
    expect(r.status).toBe(200)
    return r.json.data
  }

  it('oferece para parear so o que ainda nao tem par', async () => {
    const d = await paraVincular()
    expect(d.chips.some((c) => c.iccid === 'TESTEVINC1')).toBe(true)
    expect(d.rastreadores.some((x) => x.imei === 'TESTEVINCDEV1')).toBe(true)
  })

  it('vincula o lote e marca os dois lados', async () => {
    const pares = [
      { chip_id: Number(criados.chips[0]), device_id: Number(criados.devices[0]) },
      { chip_id: Number(criados.chips[1]), device_id: Number(criados.devices[1]) },
    ]
    const r = await api.post('/api/chips/vinculos', { pares })
    expect(r.status).toBe(201)
    expect(r.json.data.vinculados).toBe(2)

    for (const par of pares) {
      const chip = await prisma.chips.findUnique({ where: { id: BigInt(par.chip_id) } })
      const dev = await prisma.devices.findUnique({ where: { id: BigInt(par.device_id) } })
      expect(Number(chip!.device_id)).toBe(par.device_id)
      // Chip dentro de aparelho nao esta mais em estoque.
      expect(chip!.status).toBe('em_uso')
      expect(dev!.com_chip).toBe(1)
    }
  })

  it('some da lista de disponiveis depois de vinculado', async () => {
    const d = await paraVincular()
    expect(d.chips.some((c) => c.iccid === 'TESTEVINC1')).toBe(false)
    expect(d.rastreadores.some((x) => x.imei === 'TESTEVINCDEV1')).toBe(false)
  })

  it('a listagem mostra em que rastreador o chip esta', async () => {
    // Sem isto o vinculo ficaria gravado e mudo: a tela nao teria como
    // mostrar o que foi feito.
    const r = await api.get('/api/chips?search=TESTEVINC1&per_page=5')
    expect(r.status).toBe(200)
    const chip = (r.json.data as Array<Record<string, unknown>>).find((c) => c.iccid === 'TESTEVINC1')
    expect(chip?.rastreador_imei).toBe('TESTEVINCDEV1')
  })

  it('recusa rastreador que ja tem chip, sem gravar nada do lote', async () => {
    const pares = [
      // este seria valido...
      { chip_id: Number(criados.chips[2]), device_id: Number(criados.devices[2]) },
      // ...e este nao, porque o rastreador 0 ja tem chip.
      { chip_id: Number(criados.chips[2]), device_id: Number(criados.devices[0]) },
    ]
    const r = await api.post('/api/chips/vinculos', { pares })
    expect(r.status).toBe(422)

    // O par valido NAO pode ter sido gravado: lote e tudo ou nada.
    const chip = await prisma.chips.findUnique({ where: { id: criados.chips[2]! } })
    expect(chip!.device_id).toBeNull()
  })

  it('recusa o mesmo chip duas vezes no mesmo lote', async () => {
    const r = await api.post('/api/chips/vinculos', {
      pares: [
        { chip_id: Number(criados.chips[2]), device_id: Number(criados.devices[2]) },
        { chip_id: Number(criados.chips[2]), device_id: Number(criados.devices[2]) },
      ],
    })
    expect(r.status).toBe(422)
    expect(String(r.json.message)).toMatch(/mesmo chip/i)
  })

  it('recusa chip ou rastreador de outra empresa', async () => {
    const deOutroTenant = await prisma.chips.findFirst({
      where: { tenant_id: { not: BigInt(tenantId) } }, select: { id: true },
    })
    if (!deOutroTenant) return
    const r = await api.post('/api/chips/vinculos', {
      pares: [{ chip_id: Number(deOutroTenant.id), device_id: Number(criados.devices[2]) }],
    })
    expect([404, 422]).toContain(r.status)
  })

  it('desvincular devolve o chip para disponivel e limpa o rastreador', async () => {
    const chipId = Number(criados.chips[0])
    const r = await api.delete(`/api/chips/${chipId}/vinculo`)
    expect(r.status).toBe(200)

    const chip = await prisma.chips.findUnique({ where: { id: BigInt(chipId) } })
    const dev = await prisma.devices.findUnique({ where: { id: criados.devices[0]! } })
    expect(chip!.device_id).toBeNull()
    expect(chip!.status).toBe('disponivel')
    expect(dev!.com_chip).toBe(0)
  })

  it('desvincular o que nao esta vinculado explica, em vez de estourar', async () => {
    const r = await api.delete(`/api/chips/${Number(criados.chips[2])}/vinculo`)
    expect(r.status).toBe(422)
    expect(String(r.json.message)).toMatch(/não está vinculado/i)
  })
})
