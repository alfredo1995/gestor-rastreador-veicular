import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { randomBytes } from 'node:crypto'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'
import { encode } from '../../core/jwt.js'

/**
 * O TECNICO CONFERE O CONJUNTO, E SABE PARA ONDE VAI (22/09/2026).
 *
 * Quem monta rastreador + chip + placa e a gestao; o tecnico recebe a OS e
 * CONFERE, em campo, se o IMEI e o ICCID do cadastro sao os do equipamento que
 * levou. Ate aqui o detalhe da OS nao trazia nem a montagem nem o ponto de
 * instalacao — e as telas que traziam sao fechadas a ele.
 *
 * O que NAO pode vir junto: o que a empresa paga ao ponto
 * (`valor_por_instalacao`) e o custo do equipamento (`valor`). O detalhe da OS
 * e aberto pelo tecnico.
 */

let api: ApiDeTeste
let tenant: bigint
let tokenTecnico: string
let ordemId: number
const limpar = { usuarios: [] as bigint[], instaladores: [] as bigint[], pontos: [] as bigint[], veiculos: [] as bigint[], devices: [] as bigint[], chips: [] as bigint[] }

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenant = BigInt(await tenantDeTeste())
  const agora = new Date()
  const sufixo = String(Date.now()).slice(-7)
  const c = await prisma.clients.findFirst({ where: { tenant_id: tenant }, select: { id: true } })
  if (!c) throw new Error('semente sem cliente para a empresa de teste')

  const u = await prisma.users.create({
    data: {
      tenant_id: tenant, nome: 'CONFERE tecnico', email: `confere.${randomBytes(4).toString('hex')}@tecnico-teste.local`,
      senha: 'nao-usada', perfil: 'instalador', status: 'ativo', created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  limpar.usuarios.push(u.id)
  const i = await prisma.installers.create({
    data: { tenant_id: tenant, nome: 'CONFERE instalador', status: 'ativo', user_id: u.id, created_at: agora, updated_at: agora },
    select: { id: true },
  })
  limpar.instaladores.push(i.id)
  tokenTecnico = await encode({ sub: Number(u.id), tenant_id: Number(tenant), perfil: 'instalador' })

  const p = await prisma.installation_points.create({
    data: {
      tenant_id: tenant, nome: 'CONFERE auto eletrica', responsavel: 'Rogerio', endereco: 'Av. Teste, 1',
      cidade: 'GOIANIA', estado: 'GO', telefone: '6232221100', valor_por_instalacao: 55,
      status: 'ativo', created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  limpar.pontos.push(p.id)

  const v = await prisma.vehicles.create({
    data: { tenant_id: tenant, placa: `CNF${sufixo.slice(-4)}`, client_id: c.id, status: 'ativo', created_at: agora, updated_at: agora },
    select: { id: true },
  })
  limpar.veiculos.push(v.id)
  const d = await prisma.devices.create({
    data: { tenant_id: tenant, imei: `86${sufixo}000077`, modelo: 'ST310U', valor: 300, status: 'instalado', created_at: agora, updated_at: agora },
    select: { id: true },
  })
  limpar.devices.push(d.id)
  const ch = await prisma.chips.create({
    data: { tenant_id: tenant, iccid: `89${sufixo}000000077`, linha: `62${sufixo}`, operadora: 'Vivo', valor: 9, status: 'em_uso', created_at: agora, updated_at: agora },
    select: { id: true },
  })
  limpar.chips.push(ch.id)
  await prisma.device_assignments.create({
    data: { tenant_id: tenant, device_id: d.id, chip_id: ch.id, vehicle_id: v.id, status: 'ativo', created_at: agora, updated_at: agora },
  })

  const r = await api.post('/api/service-orders', {
    tipo_servico: 'instalacao', client_id: Number(c.id), vehicle_id: Number(v.id),
    installer_id: Number(i.id), installation_point_id: Number(p.id), observacoes: 'CONFERE teste',
  })
  expect(r.status, r.texto.slice(0, 200)).toBe(201)
  ordemId = Number(r.json.data.id)
}, 60_000)

afterAll(async () => {
  if (ordemId) await prisma.service_orders.deleteMany({ where: { id: BigInt(ordemId) } })
  await prisma.device_assignments.deleteMany({ where: { tenant_id: tenant, vehicle_id: { in: limpar.veiculos } } })
  await prisma.chips.deleteMany({ where: { id: { in: limpar.chips } } })
  await prisma.devices.deleteMany({ where: { id: { in: limpar.devices } } })
  await prisma.vehicles.deleteMany({ where: { id: { in: limpar.veiculos } } })
  await prisma.installation_points.deleteMany({ where: { id: { in: limpar.pontos } } })
  await prisma.installers.deleteMany({ where: { id: { in: limpar.instaladores } } })
  await prisma.users.deleteMany({ where: { id: { in: limpar.usuarios } } })
  await api.encerrar()
})

describe('o detalhe da OS, aberto pelo tecnico', () => {
  it('traz o ponto de instalacao, sem o que a empresa paga ao ponto', async () => {
    const r = await api.get(`/api/service-orders/${ordemId}`, { token: tokenTecnico })
    expect(r.status, r.texto.slice(0, 200)).toBe(200)
    const ponto = r.json.data.installation_point
    expect(ponto.nome).toBe('CONFERE auto eletrica')
    expect(ponto.telefone).toBe('6232221100')
    expect(ponto).not.toHaveProperty('valor_por_instalacao')
  })

  it('traz o conjunto montado para conferir, sem custo do equipamento', async () => {
    const r = await api.get(`/api/service-orders/${ordemId}`, { token: tokenTecnico })
    const m = r.json.data.montagem
    expect(m.device.imei).toMatch(/000077$/)
    expect(m.chip.iccid).toMatch(/000000077$/)
    expect(m.chip.operadora).toBe('Vivo')
    expect(m.device).not.toHaveProperty('valor')
    expect(m.chip).not.toHaveProperty('valor')
  })

  it('o tecnico continua sem montar: a montagem segue da gestao', async () => {
    const r = await api.get('/api/vehicle-assembly', { token: tokenTecnico })
    expect(r.status).toBe(403)
  })
})
