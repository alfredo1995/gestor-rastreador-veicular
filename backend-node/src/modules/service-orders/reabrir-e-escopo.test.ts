import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { randomBytes } from 'node:crypto'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'
import { encode } from '../../core/jwt.js'

/**
 * REABRIR ORDEM ENCERRADA, E O TECNICO VENDO SO AS ORDENS DELE (17/09/2026).
 *
 * Duas decisoes tomadas junto com as travas de estado:
 *
 *  1. Reabrir voltou a existir, mas so para o ADMIN e com MOTIVO gravado em
 *     `motivos_de_acao`. Antes, qualquer perfil reabria pelo PUT
 *     (`status: 'aberta'`) sem deixar rastro. Reabrir NAO desfaz a ativacao da
 *     placa nem a comissao: isso e decisao do financeiro, nas telas de
 *     Cobrancas e Fechamentos.
 *
 *  2. O perfil instalador listava TODAS as ordens da empresa, com endereco e
 *     telefone de todos os clientes. Agora a lista e filtrada pelo vinculo
 *     `installers.user_id` — o mesmo que a agenda do app usa, e que so hoje
 *     ganhou campo na tela de Instaladores. Sem vinculo, nada muda: cegar o
 *     tecnico de uma empresa que ainda nao preencheu seria pior.
 */

let api: ApiDeTeste
let tenant: bigint
let clienteId: number
let tokenInstalador: string
let tokenOutroInstalador: string
let installerId: bigint
const ordens: bigint[] = []
const usuarios: bigint[] = []
const instaladores: bigint[] = []

async function usuarioInstalador(nome: string): Promise<bigint> {
  const agora = new Date()
  const u = await prisma.users.create({
    data: {
      tenant_id: tenant, nome, email: `reabrir.${randomBytes(4).toString('hex')}@escopo-teste.local`,
      senha: 'nao-usada', perfil: 'instalador', status: 'ativo', created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  usuarios.push(u.id)
  return u.id
}

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenant = BigInt(await tenantDeTeste())
  const c = await prisma.clients.findFirst({ where: { tenant_id: tenant }, select: { id: true } })
  if (!c) throw new Error('semente sem cliente para a empresa de teste')
  clienteId = Number(c.id)

  const agora = new Date()
  const userDoTecnico = await usuarioInstalador('ESCOPO tecnico com vinculo')
  const i = await prisma.installers.create({
    data: {
      tenant_id: tenant, nome: 'ESCOPO instalador', status: 'ativo',
      user_id: userDoTecnico, created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  installerId = i.id
  instaladores.push(i.id)
  tokenInstalador = await encode({ sub: Number(userDoTecnico), tenant_id: Number(tenant), perfil: 'instalador' })

  // Segundo tecnico, SEM vinculo: desde 26/09/2026 ele ve NADA (antes via
  // tudo). Ver `core/escopo-do-dono.ts`.
  const outro = await usuarioInstalador('ESCOPO tecnico sem vinculo')
  tokenOutroInstalador = await encode({ sub: Number(outro), tenant_id: Number(tenant), perfil: 'instalador' })
}, 60_000)

afterAll(async () => {
  if (ordens.length) {
    await prisma.motivos_de_acao.deleteMany({
      where: { tenant_id: tenant, entidade: 'service-orders', registro_id: { in: ordens.map(String) } },
    })
    await prisma.service_orders.deleteMany({ where: { id: { in: ordens } } })
  }
  if (instaladores.length) await prisma.installers.deleteMany({ where: { id: { in: instaladores } } })
  if (usuarios.length) await prisma.users.deleteMany({ where: { id: { in: usuarios } } })
  await api.encerrar()
})

async function novaOrdem(extra: Record<string, unknown> = {}): Promise<number> {
  const r = await api.post('/api/service-orders', {
    tipo_servico: 'manutencao', client_id: clienteId, observacoes: 'ESCOPO teste', ...extra,
  })
  expect(r.status, r.texto.slice(0, 200)).toBe(201)
  const id = Number(r.json.data.id)
  ordens.push(BigInt(id))
  return id
}

const statusDa = async (id: number) =>
  (await prisma.service_orders.findUniqueOrThrow({ where: { id: BigInt(id) }, select: { status: true } })).status

describe('reabrir ordem encerrada', () => {
  it('o admin reabre com motivo, e o motivo fica registrado', async () => {
    const id = await novaOrdem()
    expect((await api.post(`/api/service-orders/${id}/finish`, {})).status).toBe(200)

    const r = await api.post(`/api/service-orders/${id}/reabrir`, { motivo: 'concluida por engano na OS errada' })
    expect(r.status, r.texto.slice(0, 200)).toBe(200)
    expect(await statusDa(id)).toBe('em_andamento')

    const motivos = await prisma.motivos_de_acao.findMany({
      where: { tenant_id: tenant, entidade: 'service-orders', registro_id: String(id) },
    })
    expect(motivos).toHaveLength(1)
    expect(motivos[0]!.acao).toBe('reabrir')
    expect(motivos[0]!.motivo_detalhe).toContain('engano')

    // Reaberta, volta a aceitar trabalho de campo e pode ser concluida de novo.
    expect((await api.put(`/api/service-orders/${id}`, { observacoes: 'refazendo' })).status).toBe(200)
    expect((await api.post(`/api/service-orders/${id}/finish`, {})).status).toBe(200)
  })

  it('sem motivo, nao reabre', async () => {
    const id = await novaOrdem()
    await api.post(`/api/service-orders/${id}/finish`, {})

    expect((await api.post(`/api/service-orders/${id}/reabrir`, {})).status).toBe(422)
    expect((await api.post(`/api/service-orders/${id}/reabrir`, { motivo: 'ops' })).status).toBe(422)
    expect(await statusDa(id)).toBe('concluida')
  })

  it('o instalador nao reabre nem a ordem DELE', async () => {
    // A ordem e dele de proposito. Com uma ordem de outro, quem responde e o
    // escopo (`soODono`, 404 para nao confirmar que a ordem existe) e o teste
    // passaria sem nunca ter encostado no `requireProfile('admin')` — que e a
    // regra que este caso existe para provar. Foi o que aconteceu quando o
    // escopo entrou, em 26/09/2026: o 403 virou 404 e a garantia sumiu junto.
    const id = await novaOrdem({ installer_id: Number(installerId) })
    await api.post(`/api/service-orders/${id}/finish`, {})

    const r = await api.post(`/api/service-orders/${id}/reabrir`,
      { motivo: 'quero refazer o servico' }, { token: tokenInstalador })
    expect(r.status).toBe(403)
    expect(await statusDa(id)).toBe('concluida')
  })

  it('ordem ABERTA nao e "reaberta"', async () => {
    const id = await novaOrdem()
    const r = await api.post(`/api/service-orders/${id}/reabrir`, { motivo: 'nem estava fechada' })
    expect(r.status).toBe(422)
  })
})

describe('o tecnico ve as ordens dele', () => {
  it('com vinculo, a lista traz so as ordens atribuidas a ele', async () => {
    const minha = await novaOrdem({ installer_id: Number(installerId) })
    const deOutro = await novaOrdem()

    const r = await api.get('/api/service-orders?per_page=100', { token: tokenInstalador })
    expect(r.status, r.texto.slice(0, 200)).toBe(200)
    const ids = (r.json.data as Array<{ id: unknown }>).map((o) => Number(o.id))

    expect(ids).toContain(minha)
    expect(ids, 'ordem de outro tecnico nao pode aparecer').not.toContain(deOutro)
  })

  it('sem vinculo cadastrado, o tecnico ve NADA — e nao a empresa inteira', async () => {
    const qualquer = await novaOrdem()
    const r = await api.get('/api/service-orders?per_page=100', { token: tokenOutroInstalador })
    expect(r.status).toBe(200)
    const ids = (r.json.data as Array<{ id: unknown }>).map((o) => Number(o.id))
    expect(ids).not.toContain(qualquer)
    expect((await api.get(`/api/service-orders/${qualquer}`, { token: tokenOutroInstalador })).status).toBe(404)
  })

  it('pelo numero, a ordem de outro tecnico nao abre, nao edita e nao conclui', async () => {
    const deOutro = await novaOrdem()
    const tk = { token: tokenInstalador }
    expect((await api.get(`/api/service-orders/${deOutro}`, tk)).status).toBe(404)
    expect((await api.put(`/api/service-orders/${deOutro}`, { observacoes: 'invadida' }, tk)).status).toBe(404)
    expect((await api.post(`/api/service-orders/${deOutro}/finish`, {}, tk)).status).toBe(404)
    expect((await api.post(`/api/agenda/os/${deOutro}/start`, {}, tk)).status).toBe(404)
  })

  it('a propria ordem continua abrindo', async () => {
    const minha = await novaOrdem({ installer_id: Number(installerId) })
    expect((await api.get(`/api/service-orders/${minha}`, { token: tokenInstalador })).status).toBe(200)
  })

  it('o admin continua vendo todas', async () => {
    const minha = await novaOrdem({ installer_id: Number(installerId) })
    const deOutro = await novaOrdem()
    const r = await api.get('/api/service-orders?per_page=100')
    const ids = (r.json.data as Array<{ id: unknown }>).map((o) => Number(o.id))
    expect(ids).toContain(minha)
    expect(ids).toContain(deOutro)
  })
})
