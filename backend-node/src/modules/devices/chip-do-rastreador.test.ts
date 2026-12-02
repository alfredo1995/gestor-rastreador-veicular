import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'

/**
 * O CHIP QUE VEIO DENTRO DA CAIXA — pela ROTA.
 *
 * Medido em producao em 09/10/2026: 408 dos 579 chips estao dentro de um
 * rastreador. O aparelho quase sempre chega do fornecedor com o chip, e ainda
 * assim eram tres passos — cadastrar o rastreador, ir a Chips, cadastrar o
 * chip, voltar e usar "vincular".
 *
 * As duas afirmacoes que nao podem cair:
 *
 *  - `devices.com_chip` continua sendo ESPELHO de `chips.device_id`. Ele nao
 *    e editavel por formulario (`com-chip-nao-e-editavel.test.ts`), e quem o
 *    escreve e o vinculo — agora tambem este caminho, pelo mesmo codigo;
 *  - ICCID repetido RECUSA e nao deixa o rastreador para tras. Sem isso, quem
 *    corrigisse o ICCID e salvasse de novo criaria o segundo cadastro do mesmo
 *    aparelho.
 */
describe('o chip que nasce com o rastreador', () => {
  let api: ApiDeTeste
  let tenantId: number
  const sufixo = String(Date.now()).slice(-7)
  const aparelhos: bigint[] = []

  const imei = (n: number) => `86${String(Date.now()).slice(-12)}${n}`

  beforeAll(async () => {
    api = await subirApi()
    await api.autenticar()
    tenantId = await tenantDeTeste()
  })

  afterAll(async () => {
    if (aparelhos.length) {
      await prisma.chips.deleteMany({ where: { device_id: { in: aparelhos } } })
      await prisma.devices.deleteMany({ where: { id: { in: aparelhos } } })
    }
    await api.encerrar()
  })

  async function cadastrar(corpo: Record<string, unknown>) {
    const r = await api.post('/api/devices', corpo)
    if (r.json?.data?.id) aparelhos.push(BigInt(r.json.data.id))
    return r
  }

  it('o ICCID informado vira um chip dentro do rastreador', async () => {
    const iccid = `8955${sufixo}0001`
    const r = await cadastrar({
      imei: imei(1), modelo: 'ENSAIO CHIP',
      chip: { iccid, linha: '5543999112233', operadora: 'VIVO', apn: 'zap.vivo.com.br' },
    })
    expect(r.status, r.texto).toBe(201)
    const deviceId = BigInt(r.json.data.id)

    const chips = await prisma.chips.findMany({ where: { device_id: deviceId } })
    expect(chips, 'o cadastro trouxe ICCID e nenhum chip nasceu').toHaveLength(1)
    expect(chips[0]!.iccid).toBe(iccid)
    expect(chips[0]!.operadora).toBe('VIVO')
    expect(Number(chips[0]!.tenant_id)).toBe(tenantId)
    // Chip dentro de aparelho NAO esta mais em estoque — o mesmo que
    // `chips.vinculo.ts` escreve.
    expect(chips[0]!.status).toBe('em_uso')

    const device = await prisma.devices.findUniqueOrThrow({ where: { id: deviceId } })
    expect(device.com_chip, 'o espelho `com_chip` nao acompanhou o vinculo').toBe(1)

    expect(String(r.json.message)).toContain(iccid)
  })

  it('rastreador sem chip continua nascendo sozinho, e sem a marca', async () => {
    const r = await cadastrar({ imei: imei(2), modelo: 'ENSAIO SEM CHIP' })
    expect(r.status, r.texto).toBe(201)
    const deviceId = BigInt(r.json.data.id)

    expect(await prisma.chips.count({ where: { device_id: deviceId } })).toBe(0)
    expect((await prisma.devices.findUniqueOrThrow({ where: { id: deviceId } })).com_chip).toBe(0)
  })

  it('ICCID ja cadastrado recusa e NAO deixa o rastreador para tras', async () => {
    const iccid = `8955${sufixo}0002`
    const primeiro = await cadastrar({ imei: imei(3), modelo: 'ENSAIO DONO', chip: { iccid } })
    expect(primeiro.status, primeiro.texto).toBe(201)

    const imeiSegundo = imei(4)
    const r = await cadastrar({ imei: imeiSegundo, modelo: 'ENSAIO REPETIDO', chip: { iccid } })
    expect(r.status, r.texto).toBe(409)
    expect(String(r.json?.message)).toContain(iccid)

    const sobrou = await prisma.devices.findMany({ where: { tenant_id: BigInt(tenantId), imei: imeiSegundo } })
    expect(sobrou, 'o ICCID foi recusado mas o rastreador ficou gravado').toHaveLength(0)
  })

  it('a edicao do rastreador nao cria chip', async () => {
    const r = await cadastrar({ imei: imei(5), modelo: 'ENSAIO EDICAO' })
    expect(r.status, r.texto).toBe(201)
    const deviceId = BigInt(r.json.data.id)

    const edicao = await api.put(`/api/devices/${deviceId}`, {
      modelo: 'ENSAIO EDITADO', chip: { iccid: `8955${sufixo}0003` },
    })
    expect(edicao.status, edicao.texto).toBe(200)
    expect(
      await prisma.chips.count({ where: { device_id: deviceId } }),
      'o PUT passou a criar chip — acrescentar chip a aparelho que ja existe e o "vincular" da tela de Chips',
    ).toBe(0)
  })
})
