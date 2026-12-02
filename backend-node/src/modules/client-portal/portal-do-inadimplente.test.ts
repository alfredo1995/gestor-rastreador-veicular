import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createHash, randomBytes } from 'node:crypto'
import { subirApi, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'

/**
 * O PORTAL BLOQUEAVA QUEM MAIS PRECISA DELE (17/09/2026).
 *
 * `authenticate` exigia `clients.status = 'ativo'`. O cliente marcado
 * `inadimplente` ou `suspenso` — que e exatamente quem abre o portal para pegar
 * a segunda via e pagar — recebia "Cliente nao encontrado ou inativo". A regua
 * de cobranca manda o link, o cliente clica, e o sistema diz que ele nao existe.
 *
 * Quem encerrou o contrato (`cancelado`, `excluido`) continua fora: ali nao ha
 * o que pagar nem o que mostrar.
 */

const MARCA = 'PORTAL_INADIMPLENTE'
const TOKEN = 'token-do-portal-' + randomBytes(6).toString('hex')

let api: ApiDeTeste
let tenantId: bigint
let doc: string
let clienteId: bigint

const cabecalhos = (documento = doc) => ({
  token: null as string | null,
  headers: { 'x-tenant-token': TOKEN, 'x-client-doc': documento },
})

beforeAll(async () => {
  api = await subirApi()
  const sufixo = String(Date.now()).slice(-8)
  doc = `911${sufixo}`
  const agora = new Date()

  const t = await prisma.tenants.create({
    data: {
      empresa_nome: `${MARCA} ${sufixo}`, cnpj: `91.${sufixo.slice(0, 3)}.${sufixo.slice(3, 6)}/0001-91`,
      email: `portal.${sufixo}@inadimplente-teste.local`, status: 'ativo', plano: 'basico',
      portal_api_token_hash: createHash('sha256').update(TOKEN).digest('hex'),
      created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  tenantId = t.id

  const c = await prisma.clients.create({
    data: {
      tenant_id: tenantId, nome: `Cliente ${MARCA}`, cpf_cnpj: doc,
      status: 'ativo', created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  clienteId = c.id
}, 60_000)

afterAll(async () => {
  if (tenantId) {
    await prisma.clients.deleteMany({ where: { tenant_id: tenantId } })
    await prisma.tenants.deleteMany({ where: { id: tenantId } })
  }
  await api.encerrar()
})

const comStatus = async (status: string) => {
  await prisma.clients.update({ where: { id: clienteId }, data: { status } })
  return api.post('/api/portal/auth', {}, cabecalhos())
}

describe('quem entra no portal do cliente', () => {
  it('cliente ativo entra', async () => {
    const r = await comStatus('ativo')
    expect(r.status, r.texto.slice(0, 200)).toBe(200)
  })

  it('INADIMPLENTE entra — e o que ele quer e a segunda via', async () => {
    const r = await comStatus('inadimplente')
    expect(r.status, 'ate 17/09/2026 isto era 404').toBe(200)
  })

  it('SUSPENSO entra — o rastreador esta bloqueado, a fatura nao', async () => {
    const r = await comStatus('suspenso')
    expect(r.status).toBe(200)
  })

  it('cancelado continua fora', async () => {
    const r = await comStatus('cancelado')
    expect(r.status).toBe(404)
  })

  it('documento de quem nao e cliente continua fora', async () => {
    await prisma.clients.update({ where: { id: clienteId }, data: { status: 'ativo' } })
    const r = await api.post('/api/portal/auth', {}, cabecalhos('00000000000'))
    expect(r.status).toBe(404)
  })

  it('token de portal errado nao entra', async () => {
    const r = await api.post('/api/portal/auth', {},
      { token: null, headers: { 'x-tenant-token': 'chute', 'x-client-doc': doc } })
    expect(r.status).toBe(401)
  })
})
