import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { randomBytes } from 'node:crypto'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'
import { encode } from '../../core/jwt.js'
import { hojeComoDia, somarDias } from '../../core/dates.js'

/**
 * A DATA EM QUE A COBRANCA COMECA (28/09/2026).
 *
 * ─── O que nao existia ───────────────────────────────────────────────
 *
 * `ativado_em` so era escrito por `ativacao-comercial.ts`, sempre com
 * `new Date()`. A prestacao comecava no instante em que alguem clicou
 * "Concluir" — e nao havia parametro nenhum para dizer outra coisa.
 *
 * Isso tornava impossivel RECEBER uma base que ja existia. Medido na primeira
 * empresa migrada (DRIVE, empresa 65, 28/09/2026): dois carros instalados em
 * 19/09, cadastro importado da plataforma nove dias depois. Concluir a OS de
 * migracao naquele dia comecaria a cobrar de 28/09, enquanto a clausula 12.2
 * do contrato manda cobrar "pro rata die a contar da data de ativacao" — nove
 * dias de mensalidade perdidos em cada placa, e o contrato desmentido.
 *
 * ─── Por que os testes sao pela ROTA ─────────────────────────────────
 *
 * Porque o que pode dar errado aqui mora na porta, e nao na regra: quem pode
 * mandar a data, o formato aceito, e se a OS fica concluida quando a data e
 * recusada. Testar so a funcao deixaria tudo isso sem cobertura e verde.
 */

let api: ApiDeTeste
let tenant: bigint
let tokenTecnico: string
let clienteId: bigint
let instaladorId: bigint

const HOJE = hojeComoDia()
const iso = (d: Date): string => d.toISOString().slice(0, 10)

/** As linhas criadas por estes testes, para o `afterAll` levar embora. */
const limpar = {
  ordens: [] as bigint[],
  veiculos: [] as bigint[],
  devices: [] as bigint[],
  usuarios: [] as bigint[],
  instaladores: [] as bigint[],
}

/**
 * Uma placa montada, com a data de instalacao que o caso pedir, e a OS aberta
 * para ela.
 *
 * Cada teste ganha a SUA — montagem e ativacao sao idempotentes de proposito
 * (a v6.8.14 recusa mover uma data ja gravada), entao reaproveitar a mesma
 * placa faria o segundo teste medir o resultado do primeiro.
 */
async function cenario(p: { tipo: string; instaladaEm: Date | null }): Promise<{
  ordemId: number
  vehicleId: bigint
}> {
  const agora = new Date()
  const sufixo = randomBytes(5).toString('hex').replace(/\D/g, '').padEnd(6, '7').slice(0, 6)

  const v = await prisma.vehicles.create({
    data: {
      tenant_id: tenant, placa: `ATV${sufixo.slice(0, 4)}`, client_id: clienteId,
      status: 'ativo', created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  limpar.veiculos.push(v.id)

  const d = await prisma.devices.create({
    data: {
      tenant_id: tenant, imei: `86${sufixo}${randomBytes(3).toString('hex').replace(/\D/g, '').padEnd(7, '3').slice(0, 7)}`,
      modelo: 'ATV310', status: 'instalado', created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  limpar.devices.push(d.id)

  await prisma.device_assignments.create({
    data: {
      tenant_id: tenant, device_id: d.id, vehicle_id: v.id, status: 'ativo',
      data_instalacao: p.instaladaEm, created_at: agora, updated_at: agora,
    },
  })

  const r = await api.post('/api/service-orders', {
    tipo_servico: p.tipo, client_id: Number(clienteId), vehicle_id: Number(v.id),
    installer_id: Number(instaladorId), observacoes: 'ATIVACAO teste',
  })
  expect(r.status, r.texto.slice(0, 300)).toBe(201)
  const ordemId = Number(r.json.data.id)
  limpar.ordens.push(BigInt(ordemId))
  return { ordemId, vehicleId: v.id }
}

async function montagemDe(vehicleId: bigint) {
  const m = await prisma.device_assignments.findFirst({
    where: { tenant_id: tenant, vehicle_id: vehicleId },
    select: { ativado_em: true, updated_at: true },
  })
  if (!m) throw new Error('montagem sumiu')
  return m
}

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenant = BigInt(await tenantDeTeste())
  const agora = new Date()

  const c = await prisma.clients.findFirst({ where: { tenant_id: tenant }, select: { id: true } })
  if (!c) throw new Error('semente sem cliente para a empresa de teste')
  clienteId = c.id

  const u = await prisma.users.create({
    data: {
      tenant_id: tenant, nome: 'ATIVACAO tecnico',
      email: `ativacao.${randomBytes(4).toString('hex')}@tecnico-teste.local`,
      senha: 'nao-usada', perfil: 'instalador', status: 'ativo', created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  limpar.usuarios.push(u.id)
  tokenTecnico = await encode({ sub: Number(u.id), tenant_id: Number(tenant), perfil: 'instalador' })

  const i = await prisma.installers.create({
    data: { tenant_id: tenant, nome: 'ATIVACAO instalador', status: 'ativo', user_id: u.id, created_at: agora, updated_at: agora },
    select: { id: true },
  })
  limpar.instaladores.push(i.id)
  instaladorId = i.id
}, 60_000)

afterAll(async () => {
  await prisma.service_orders.deleteMany({ where: { id: { in: limpar.ordens } } })
  await prisma.device_assignments.deleteMany({ where: { tenant_id: tenant, vehicle_id: { in: limpar.veiculos } } })
  await prisma.vehicles.deleteMany({ where: { id: { in: limpar.veiculos } } })
  await prisma.devices.deleteMany({ where: { id: { in: limpar.devices } } })
  await prisma.installers.deleteMany({ where: { id: { in: limpar.instaladores } } })
  await prisma.users.deleteMany({ where: { id: { in: limpar.usuarios } } })
  await api.encerrar()
})

describe('receber uma base que ja estava instalada', () => {
  it('a gestao conclui com a data da instalacao, e a placa passa a valer dali', async () => {
    const instalada = somarDias(HOJE, -9)
    const { ordemId, vehicleId } = await cenario({ tipo: 'migracao', instaladaEm: instalada })

    const r = await api.post(`/api/service-orders/${ordemId}/finish`, { ativado_em: iso(instalada) })
    expect(r.status, r.texto.slice(0, 300)).toBe(200)

    const m = await montagemDe(vehicleId)
    expect(iso(m.ativado_em as Date)).toBe(iso(instalada))
  })

  it('a data retroage, mas o rastro de quando a linha foi escrita NAO', async () => {
    const instalada = somarDias(HOJE, -30)
    const { ordemId, vehicleId } = await cenario({ tipo: 'migracao', instaladaEm: instalada })

    await api.post(`/api/service-orders/${ordemId}/finish`, { ativado_em: iso(instalada) })

    // Se `updated_at` tambem voltasse, a auditoria diria que esta linha nao e
    // tocada ha um mes — justamente no dia em que alguem mexeu no dinheiro.
    const m = await montagemDe(vehicleId)
    expect(iso(m.updated_at as Date)).toBe(iso(HOJE))
  })

  it('sem o campo, continua valendo hoje — nada muda para quem conclui no dia', async () => {
    const { ordemId, vehicleId } = await cenario({ tipo: 'instalacao', instaladaEm: HOJE })

    const r = await api.post(`/api/service-orders/${ordemId}/finish`, {})
    expect(r.status, r.texto.slice(0, 300)).toBe(200)

    const m = await montagemDe(vehicleId)
    expect(iso(m.ativado_em as Date)).toBe(iso(HOJE))
  })
})

describe('as datas que o sistema recusa', () => {
  it('recusa data futura, e a ordem NAO fica concluida', async () => {
    const { ordemId, vehicleId } = await cenario({ tipo: 'migracao', instaladaEm: HOJE })

    const r = await api.post(`/api/service-orders/${ordemId}/finish`, { ativado_em: iso(somarDias(HOJE, 1)) })
    expect(r.status).toBe(422)
    expect(r.json.message).toMatch(/futura/i)

    // A conferencia roda ANTES de concluir: recusar depois deixaria a OS
    // fechada e a placa sem ativacao, que e o estado que isto existe para
    // acabar.
    const os = await prisma.service_orders.findFirst({ where: { id: BigInt(ordemId) }, select: { status: true } })
    expect(os?.status).not.toBe('concluida')
    expect((await montagemDe(vehicleId)).ativado_em).toBeNull()
  })

  it('recusa comecar a cobrar antes de o equipamento ter sido instalado', async () => {
    const instalada = somarDias(HOJE, -5)
    const { ordemId } = await cenario({ tipo: 'migracao', instaladaEm: instalada })

    const r = await api.post(`/api/service-orders/${ordemId}/finish`, { ativado_em: iso(somarDias(instalada, -1)) })
    expect(r.status).toBe(422)
    expect(r.json.message).toMatch(/anterior [aà] instala[çc][ãa]o/i)
  })

  it('recusa data em ordem que nao inicia cobranca', async () => {
    const { ordemId } = await cenario({ tipo: 'manutencao', instaladaEm: somarDias(HOJE, -40) })

    const r = await api.post(`/api/service-orders/${ordemId}/finish`, { ativado_em: iso(HOJE) })
    expect(r.status).toBe(422)
    expect(r.json.message).toMatch(/n[ãa]o inicia cobran[çc]a/i)
  })

  it('recusa data na troca de equipamento, que herda a data original', async () => {
    const { ordemId } = await cenario({ tipo: 'troca_equipamento', instaladaEm: somarDias(HOJE, -40) })

    const r = await api.post(`/api/service-orders/${ordemId}/finish`, { ativado_em: iso(HOJE) })
    expect(r.status).toBe(422)
    expect(r.json.message).toMatch(/herda a data original/i)
  })

  it('recusa formato que nao seja AAAA-MM-DD', async () => {
    const { ordemId } = await cenario({ tipo: 'migracao', instaladaEm: somarDias(HOJE, -3) })

    // "19/09/2026" viraria `Date(Invalid)` e gravaria NULL — a placa ficaria
    // sem ativacao com a tela dizendo que deu certo.
    const r = await api.post(`/api/service-orders/${ordemId}/finish`, { ativado_em: '19/09/2026' })
    expect(r.status).toBe(422)
  })
})

describe('quem pode datar a ativacao', () => {
  it('o instalador nao data: ele conclui em campo, no dia', async () => {
    const { ordemId, vehicleId } = await cenario({ tipo: 'migracao', instaladaEm: somarDias(HOJE, -7) })

    const r = await api.post(
      `/api/service-orders/${ordemId}/finish`,
      { ativado_em: iso(somarDias(HOJE, -7)) },
      { token: tokenTecnico }
    )
    expect(r.status).toBe(403)
    expect((await montagemDe(vehicleId)).ativado_em).toBeNull()
  })

  it('a porta da agenda nao aceita o campo: la a conclusao e sempre do dia', async () => {
    const { ordemId, vehicleId } = await cenario({ tipo: 'migracao', instaladaEm: somarDias(HOJE, -7) })

    // O zod da agenda nem declara `ativado_em`: o campo e descartado, a OS
    // conclui, e a ativacao sai HOJE. E a decisao, nao um esquecimento.
    const r = await api.post(
      `/api/agenda/os/${ordemId}/finish`,
      { ativado_em: iso(somarDias(HOJE, -7)) },
      { token: tokenTecnico }
    )
    expect(r.status, r.texto.slice(0, 300)).toBe(200)
    expect(iso((await montagemDe(vehicleId)).ativado_em as Date)).toBe(iso(HOJE))
  })
})
