import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'

/**
 * O QUE A FICHA DO CHIP PRECISA DE `GET /chips/:id`.
 *
 * A ficha de leitura (09/10/2026, `components/FichaDoChip.jsx`) existe para
 * responder numa tela o que custava tres: esta linha esta em qual rastreador,
 * montado em qual carro, de qual cliente. A cadeia e montada so aqui.
 *
 * Duas regressoes silenciosas sao possiveis, e nenhuma quebra a tela:
 *
 *   · perder `rastreador` → a ficha diz "nao esta em nenhum rastreador" para
 *     um chip vinculado, com cara de resposta
 *   · trocar a montagem ATIVA pela mais recente → a ficha mostra o carro
 *     ANTERIOR de um rastreador que ja trocou de veiculo, que e pior do que
 *     nao mostrar nenhum: alguem liga para o cliente errado
 *
 * O terceiro caso e multi-tenant: a chave estrangeira diz que a linha existe,
 * nao de quem ela e.
 */

let api: ApiDeTeste
let tenantId: number
const chips: bigint[] = []
const devices: bigint[] = []
const vehicles: bigint[] = []
const clients: bigint[] = []
const montagens: bigint[] = []

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantId = await tenantDeTeste()
})

afterAll(async () => {
  if (montagens.length > 0) await prisma.device_assignments.deleteMany({ where: { id: { in: montagens } } })
  if (chips.length > 0) await prisma.chips.deleteMany({ where: { id: { in: chips } } })
  if (vehicles.length > 0) await prisma.vehicles.deleteMany({ where: { id: { in: vehicles } } })
  if (clients.length > 0) await prisma.clients.deleteMany({ where: { id: { in: clients } } })
  if (devices.length > 0) await prisma.devices.deleteMany({ where: { id: { in: devices } } })
  await api.encerrar()
})

/** Sufixo unico por chamada: os unicos de ICCID e de placa sao por empresa. */
let sequencia = 0
const unico = () => `${String(Date.now()).slice(-9)}${String(sequencia++).padStart(2, '0')}`

async function criarChip(deviceId: bigint | null) {
  const c = await prisma.chips.create({
    data: {
      tenant_id: BigInt(tenantId),
      device_id: deviceId,
      iccid: `8955${unico()}0000000`.slice(0, 20),
      // A LINHA tambem e unica por empresa, por um indice funcional sobre os
      // digitos (`uk_chips_tenant_linha`) — repeti-la entre os casos fazia o
      // segundo falhar por colisao, e nao pelo que ele mede.
      linha: `55${unico()}00`.slice(0, 13),
      operadora: 'VIVO',
      apn: 'zap.vivo.com.br',
      status: 'em_uso',
      created_at: new Date(),
      updated_at: new Date(),
    },
  })
  chips.push(c.id)
  return c
}

async function criarRastreador() {
  const d = await prisma.devices.create({
    data: {
      tenant_id: BigInt(tenantId),
      imei: `86${unico()}0000`.slice(0, 15),
      modelo: 'FICHA_CHIP_CADEIA',
      status: 'instalado',
      created_at: new Date(),
      updated_at: new Date(),
    },
  })
  devices.push(d.id)
  return d
}

async function criarVeiculoDeCliente(placa: string, nomeDoCliente: string) {
  const cliente = await prisma.clients.create({
    data: {
      tenant_id: BigInt(tenantId),
      nome: nomeDoCliente,
      status: 'ativo',
      created_at: new Date(),
      updated_at: new Date(),
    },
  })
  clients.push(cliente.id)
  const veiculo = await prisma.vehicles.create({
    data: {
      tenant_id: BigInt(tenantId),
      client_id: cliente.id,
      placa,
      marca: 'FIAT',
      modelo: 'STRADA',
      status: 'ativo',
      created_at: new Date(),
      updated_at: new Date(),
    },
  })
  vehicles.push(veiculo.id)
  return { cliente, veiculo }
}

async function montar(deviceId: bigint, vehicleId: bigint, status: string, dataRemocao: Date | null) {
  const m = await prisma.device_assignments.create({
    data: {
      tenant_id: BigInt(tenantId),
      device_id: deviceId,
      vehicle_id: vehicleId,
      status,
      data_remocao: dataRemocao,
      data_instalacao: new Date(),
      created_at: new Date(),
      updated_at: new Date(),
    },
  })
  montagens.push(m.id)
  return m
}

describe('GET /chips/:id — a cadeia da ficha', () => {
  it('chip solto: rastreador e montagem nulos, sem erro', async () => {
    const chip = await criarChip(null)
    const r = await api.get(`/api/chips/${chip.id}`)
    expect(r.status, r.texto).toBe(200)
    expect(r.json.data.rastreador).toBeNull()
    expect(r.json.data.montagem).toBeNull()
    // O cadastro continua inteiro: a cadeia e um acrescimo, nao uma troca.
    expect(r.json.data.apn).toBe('zap.vivo.com.br')
  })

  it('chip no rastreador montado: traz placa e cliente', async () => {
    const device = await criarRastreador()
    const chip = await criarChip(device.id)
    const { veiculo, cliente } = await criarVeiculoDeCliente(`FCC${unico().slice(-4)}`, 'DONA DA PLACA LTDA')
    await montar(device.id, veiculo.id, 'ativo', null)

    const r = await api.get(`/api/chips/${chip.id}`)
    expect(r.status, r.texto).toBe(200)
    expect(r.json.data.rastreador?.imei, 'a ficha diria "não está em nenhum rastreador"').toBe(device.imei)
    expect(r.json.data.montagem?.placa).toBe(veiculo.placa)
    expect(r.json.data.montagem?.client_nome).toBe(cliente.nome)
  })

  it('rastreador que TROCOU de carro: a placa e a de hoje, nao a anterior', async () => {
    const device = await criarRastreador()
    const chip = await criarChip(device.id)
    const antigo = await criarVeiculoDeCliente(`FCA${unico().slice(-4)}`, 'CLIENTE ANTIGO LTDA')
    const novo = await criarVeiculoDeCliente(`FCN${unico().slice(-4)}`, 'CLIENTE DE HOJE LTDA')
    // A montagem removida e criada DEPOIS, de proposito: assim ela ganha o
    // `created_at` maior e seria a primeira de uma ordenacao por data. Quem
    // esquecer o filtro de `ativo` devolve justamente esta.
    await montar(device.id, novo.veiculo.id, 'ativo', null)
    await montar(device.id, antigo.veiculo.id, 'removido', new Date())

    const r = await api.get(`/api/chips/${chip.id}`)
    expect(r.status, r.texto).toBe(200)
    expect(r.json.data.montagem?.placa, 'a ficha mostrou o carro ANTERIOR').toBe(novo.veiculo.placa)
    expect(r.json.data.montagem?.client_nome).toBe('CLIENTE DE HOJE LTDA')
  })

  it('rastreador de OUTRA empresa nao aparece na ficha', async () => {
    /* FK nao protege multi-empresa ([[fk-nao-protege-multi-empresa]]): o
       `device_id` apontando para aparelho alheio tem de responder "nao ha
       rastreador", e nunca o IMEI de quem nao e desta empresa. */
    const alheio = await prisma.devices.create({
      data: {
        tenant_id: BigInt(tenantId) + 999_000n,
        imei: `86${unico()}0000`.slice(0, 15),
        modelo: 'DE_OUTRA_EMPRESA',
        status: 'instalado',
        created_at: new Date(),
        updated_at: new Date(),
      },
    })
    devices.push(alheio.id)
    const chip = await criarChip(alheio.id)

    const r = await api.get(`/api/chips/${chip.id}`)
    expect(r.status, r.texto).toBe(200)
    expect(r.json.data.rastreador, 'a ficha mostrou rastreador de outra empresa').toBeNull()
    expect(r.json.data.montagem).toBeNull()
  })
})
