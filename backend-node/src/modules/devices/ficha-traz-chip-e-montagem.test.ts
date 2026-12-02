import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'

/**
 * O QUE A FICHA DO RASTREADOR PRECISA DE `GET /devices/:id`.
 *
 * A ficha de leitura (09/10/2026, `components/FichaDoRastreador.jsx`) existe
 * porque o cartao da listagem nao cabe o que importa: ONDE o aparelho esta
 * montado e QUAL chip esta dentro dele. As duas coisas vem de outras tabelas
 * — `device_assignments` e `chips` —, e e so esta rota que as junta.
 *
 * O que esta guarda impede e um tipo especifico de regressao silenciosa: a
 * ficha trata campo ausente como "nao tem" (`chip: null` vira "nenhum chip
 * montado"). Entao o dia em que o `select` do service perder o `chip`, a tela
 * NAO quebra — ela passa a afirmar, com cara de resposta, que um rastreador
 * com chip nao tem chip. Erro que se parece com dado e o que ninguem ve.
 *
 * O ICCID nao e so enfeite de ficha: e o numero que se confere contra o SIM na
 * bancada quando o veiculo some do mapa.
 */

const MARCA = 'FICHA_CHIP_MONTAGEM'

let api: ApiDeTeste
let tenantId: number
const devices: bigint[] = []
const chips: bigint[] = []

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantId = await tenantDeTeste()
})

afterAll(async () => {
  if (chips.length > 0) await prisma.chips.deleteMany({ where: { id: { in: chips } } })
  if (devices.length > 0) await prisma.devices.deleteMany({ where: { id: { in: devices } } })
  await api.encerrar()
})

async function criarRastreador() {
  const r = await api.post('/api/devices', {
    imei: `86${String(Date.now()).slice(-13)}`,
    modelo: MARCA,
  })
  expect(r.status, r.texto).toBe(201)
  const id = BigInt(Number(r.json.data.id))
  devices.push(id)
  return id
}

describe('GET /devices/:id — a ficha de leitura', () => {
  it('traz o chip que esta dentro do aparelho', async () => {
    const deviceId = await criarRastreador()
    // ICCID unico por empresa (`uk_chips_tenant_iccid`): o relogio evita que
    // duas rodadas da suite colidam e uma delas falhe por motivo errado.
    const iccid = `8955${String(Date.now()).slice(-15)}`
    const chip = await prisma.chips.create({
      data: {
        tenant_id: BigInt(tenantId),
        device_id: deviceId,
        iccid,
        linha: '43999990000',
        operadora: 'VIVO',
        apn: 'zap.vivo.com.br',
        status: 'ativo',
        created_at: new Date(),
        updated_at: new Date(),
      },
    })
    chips.push(chip.id)

    const r = await api.get(`/api/devices/${deviceId}`)
    expect(r.status, r.texto).toBe(200)
    expect(r.json.data.chip, 'a ficha diria "nenhum chip montado" num aparelho com chip').not.toBeNull()
    expect(r.json.data.chip.iccid).toBe(iccid)
    expect(r.json.data.chip.operadora).toBe('VIVO')
    expect(r.json.data.chip.apn).toBe('zap.vivo.com.br')
  })

  it('devolve chip nulo quando nao ha nenhum — e nao omite o campo', async () => {
    const deviceId = await criarRastreador()
    const r = await api.get(`/api/devices/${deviceId}`)
    expect(r.status, r.texto).toBe(200)
    // `null` e resposta; chave ausente obrigaria a tela a adivinhar se a rota
    // nao sabe ou se nao ha chip.
    expect('chip' in r.json.data, 'o campo `chip` sumiu da resposta').toBe(true)
    expect(r.json.data.chip).toBeNull()
    expect(Array.isArray(r.json.data.assignments)).toBe(true)
  })

  it('nao mostra o chip de OUTRA empresa montado no mesmo id', async () => {
    const deviceId = await criarRastreador()
    /* FK nao protege multi-empresa: ela diz que a linha existe, nao de quem
       ela e. Um chip de outro tenant apontando para este `device_id` nao pode
       aparecer na ficha — seria ICCID alheio na tela de quem nao tem direito a
       ele. O unico `uk_chips_device` e global, entao este e o unico chip
       apontando para o aparelho. */
    const chip = await prisma.chips.create({
      data: {
        tenant_id: BigInt(tenantId) + 999_000n,
        device_id: deviceId,
        iccid: `8955${String(Date.now()).slice(-15)}`,
        operadora: 'ALHEIA',
        status: 'ativo',
        created_at: new Date(),
        updated_at: new Date(),
      },
    })
    chips.push(chip.id)

    const r = await api.get(`/api/devices/${deviceId}`)
    expect(r.status, r.texto).toBe(200)
    expect(r.json.data.chip, 'a ficha mostrou o chip de outra empresa').toBeNull()
  })
})
