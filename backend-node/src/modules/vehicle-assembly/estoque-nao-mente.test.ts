import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'

/**
 * O ESTOQUE NAO PODE MENTIR (17/09/2026).
 *
 * Dois caminhos devolviam ao estoque equipamento que continuava em campo, e um
 * terceiro fazia o contrario — sumia com ele:
 *
 *  1. DESMONTAR DUAS VEZES. `destroy` buscava a montagem sem filtrar status e
 *     devolvia o rastreador ao estoque de forma incondicional. Depois de o
 *     aparelho ter sido remontado em outro veiculo, um segundo DELETE na
 *     montagem ANTIGA (duplo clique, requisicao repetida) o marcava `estoque`
 *     estando instalado — e a sincronizacao deixava de remonta-lo.
 *
 *  2. EXCLUIR O VEICULO apagava as montagens e nao mexia no equipamento: o
 *     rastreador ficava `instalado` apontando para um veiculo inexistente.
 *     Como a lista de disponiveis so oferece `estoque`/`ativo`, ele sumia do
 *     estoque sem estar em lugar nenhum.
 *
 *  3. Nada garantia UMA montagem ativa por rastreador: a checagem era antes e
 *     fora da transacao. Agora ha indice unico parcial
 *     (`repetiveis/09-uma-montagem-ativa.sql`).
 */

let api: ApiDeTeste
let tenant: bigint
let clienteId: bigint
let deviceId: bigint
let chipId: bigint
let veiculoA: bigint
let veiculoB: bigint
const montagens: bigint[] = []

const HOJE = new Date().toISOString().slice(0, 10)

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenant = BigInt(await tenantDeTeste())
  const agora = new Date()
  const sufixo = String(Date.now()).slice(-7)

  const c = await prisma.clients.findFirst({ where: { tenant_id: tenant }, select: { id: true } })
  if (!c) throw new Error('semente sem cliente')
  clienteId = c.id

  const d = await prisma.devices.create({
    data: {
      tenant_id: tenant, imei: `86${sufixo}00001`, status: 'estoque',
      created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  deviceId = d.id

  const ch = await prisma.chips.create({
    data: {
      tenant_id: tenant, iccid: `89${sufixo}000011`, linha: `11${sufixo}`,
      status: 'disponivel', created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  chipId = ch.id

  const [a, b] = await Promise.all([
    prisma.vehicles.create({
      data: {
        tenant_id: tenant, placa: `EST${sufixo.slice(-4)}`, client_id: clienteId,
        status: 'ativo', created_at: agora, updated_at: agora,
      },
      select: { id: true },
    }),
    prisma.vehicles.create({
      data: {
        tenant_id: tenant, placa: `MNT${sufixo.slice(-4)}`, client_id: clienteId,
        status: 'ativo', created_at: agora, updated_at: agora,
      },
      select: { id: true },
    }),
  ])
  veiculoA = a.id
  veiculoB = b.id
}, 60_000)

afterAll(async () => {
  await prisma.device_assignments.deleteMany({ where: { tenant_id: tenant, device_id: deviceId } })
  await prisma.vehicles.deleteMany({ where: { id: { in: [veiculoA, veiculoB] } } })
  await prisma.chips.deleteMany({ where: { id: chipId } })
  await prisma.devices.deleteMany({ where: { id: deviceId } })
  await api.encerrar()
})

async function montar(vehicleId: bigint, comChip = true): Promise<number> {
  const r = await api.post('/api/vehicle-assembly', {
    device_id: Number(deviceId),
    vehicle_id: Number(vehicleId),
    ...(comChip ? { chip_id: Number(chipId) } : {}),
    data_instalacao: HOJE,
  })
  expect(r.status, r.texto.slice(0, 250)).toBe(201)
  const id = Number(r.json.data.id)
  montagens.push(BigInt(id))
  return id
}

const statusDoDevice = async () =>
  (await prisma.devices.findUniqueOrThrow({ where: { id: deviceId }, select: { status: true } })).status
const statusDoChip = async () =>
  (await prisma.chips.findUniqueOrThrow({ where: { id: chipId }, select: { status: true } })).status

describe('ativacao comercial e ato de GESTAO, nunca efeito do sync', () => {
  // A invariante que este bloco trava: MONTAR (aqui e no sync) nao inicia
  // cobranca; ATIVAR inicia. Ate 28/09/2026 sincronizar a DRIVE deixou placas
  // faturaveis sem ninguem decidir, porque `ativado_em` foi setado a mao.

  it('montagem nasce SEM ativacao comercial (ativado_em nulo)', async () => {
    const id = await montar(veiculoA)
    const da = await prisma.device_assignments.findUniqueOrThrow({
      where: { id: BigInt(id) }, select: { ativado_em: true, status: true },
    })
    expect(da.status).toBe('ativo')
    expect(da.ativado_em, 'montar/sincronizar NAO pode ativar comercialmente').toBeNull()
    await api.delete(`/api/vehicle-assembly/${id}`)
  })

  it('o gestor ativa a placa, e ativar de novo nao move a data (idempotente)', async () => {
    const id = await montar(veiculoA)
    const r = await api.post('/api/vehicle-assembly/ativar', { ids: [id] })
    expect(r.status, r.texto.slice(0, 200)).toBe(200)
    const da = await prisma.device_assignments.findUniqueOrThrow({
      where: { id: BigInt(id) }, select: { ativado_em: true },
    })
    expect(da.ativado_em, 'ativar precisa gravar ativado_em').not.toBeNull()

    const antes = da.ativado_em!.getTime()
    const r2 = await api.post('/api/vehicle-assembly/ativar', { ids: [id] })
    expect(r2.status).toBe(200)
    const depois = await prisma.device_assignments.findUniqueOrThrow({
      where: { id: BigInt(id) }, select: { ativado_em: true },
    })
    expect(depois.ativado_em!.getTime(), 'a data que a fatura usa nao pode mover').toBe(antes)
    await api.delete(`/api/vehicle-assembly/${id}`)
  })

  it('recusa ativar com data no FUTURO (cobraria servico que nao comecou)', async () => {
    const id = await montar(veiculoA)
    const amanha = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)
    const r = await api.post('/api/vehicle-assembly/ativar', { ids: [id], ativar_em: amanha })
    expect(r.status).toBe(422)
    const da = await prisma.device_assignments.findUniqueOrThrow({
      where: { id: BigInt(id) }, select: { ativado_em: true },
    })
    expect(da.ativado_em, 'data futura nao pode ativar').toBeNull()
    await api.delete(`/api/vehicle-assembly/${id}`)
  })
})

describe('desmontar', () => {
  it('a segunda remocao da mesma montagem e recusada', async () => {
    const id = await montar(veiculoA)
    expect(await statusDoDevice()).toBe('instalado')

    expect((await api.delete(`/api/vehicle-assembly/${id}`)).status).toBe(200)
    expect(await statusDoDevice()).toBe('estoque')
    expect(await statusDoChip()).toBe('disponivel')

    const segunda = await api.delete(`/api/vehicle-assembly/${id}`)
    expect(segunda.status).toBe(422)
    expect(String(segunda.json?.message)).toMatch(/j[áa] foi removida/)
  })

  it('remover a montagem ANTIGA nao devolve ao estoque um rastreador ja remontado', async () => {
    const antiga = await montar(veiculoA)
    await api.delete(`/api/vehicle-assembly/${antiga}`)
    const nova = await montar(veiculoB)
    expect(await statusDoDevice()).toBe('instalado')

    // Duplo clique no DELETE da montagem antiga: antes de 17/09/2026 isto
    // marcava o rastreador como `estoque` — com ele instalado no veiculo B.
    await api.delete(`/api/vehicle-assembly/${antiga}`)
    expect(await statusDoDevice(), 'o aparelho continua instalado no veiculo novo').toBe('instalado')

    await api.delete(`/api/vehicle-assembly/${nova}`)
    expect(await statusDoDevice()).toBe('estoque')
  })
})

describe('excluir o veiculo', () => {
  it('devolve o rastreador e o chip ao estoque', async () => {
    await montar(veiculoA)
    expect(await statusDoDevice()).toBe('instalado')
    expect(await statusDoChip()).toBe('em_uso')

    const r = await api.delete(`/api/vehicles/${Number(veiculoA)}?action=excluir`)
    expect(r.status, r.texto.slice(0, 200)).toBe(200)

    // Antes: o rastreador ficava `instalado` apontando para um veiculo que nao
    // existe mais, e sumia da lista de disponiveis para montar.
    expect(await statusDoDevice()).toBe('estoque')
    expect(await statusDoChip()).toBe('disponivel')
    expect(await prisma.vehicles.count({ where: { id: veiculoA } })).toBe(0)
  })
})
