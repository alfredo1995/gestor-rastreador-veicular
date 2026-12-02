import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'
import { encode } from '../../core/jwt.js'

/**
 * QUEM DÁ BAIXA NUMA FATURA.
 *
 * Achado em 07/10/2026, percorrendo a tela com a conta do financeiro: o botão
 * ✅ ("Dar baixa") aparece em todo cartão pendente, e o clique respondia
 * **"Perfil sem permissão"** num aviso vermelho no alto da lista.
 *
 * O módulo `/invoices` inteiro é `admin, financeiro` — ele cria, edita, cancela
 * e exclui fatura. Só a rota que FECHA a conta pedia admin. E, do outro lado do
 * mesmo trabalho, `POST /expenses/:id/pay` sempre aceitou o financeiro: ele
 * podia marcar uma conta A PAGAR como paga e não podia dar baixa numa conta A
 * RECEBER. O perfil cuja definição é "contas a receber e a pagar" não conseguia
 * receber.
 *
 * O teste fixa os dois lados: o financeiro DÁ baixa, e quem não cuida de
 * dinheiro continua de fora. Sem a segunda metade, "resolver" um chamado
 * acrescentando mais um perfil à lista passaria despercebido.
 */

let api: ApiDeTeste
let tenantA: number
let tokenFinanceiro: string
let tokenVendedor: string
const usuarios: bigint[] = []
const faturas: bigint[] = []
let clienteId: bigint

const agora = () => new Date()
const MARCA = `BAIXA ${String(Date.now()).slice(-6)}`

async function criarFatura(): Promise<number> {
  const f = await prisma.invoices.create({
    data: {
      tenant_id: BigInt(tenantA), client_id: clienteId,
      valor: 100, status: 'pendente',
      vencimento: new Date(), created_at: agora(), updated_at: agora(),
    } as never,
    select: { id: true },
  })
  faturas.push(f.id)
  return Number(f.id)
}

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantA = await tenantDeTeste()
  const t = BigInt(tenantA)

  const c = await prisma.clients.findFirst({ where: { tenant_id: t }, select: { id: true } })
  if (!c) throw new Error('semente sem cliente para a empresa de teste')
  clienteId = c.id

  for (const perfil of ['financeiro', 'vendedor'] as const) {
    const u = await prisma.users.create({
      data: {
        tenant_id: t, nome: `${MARCA} ${perfil.toUpperCase()}`,
        email: `${perfil}.baixa.${Date.now()}@teste.local`,
        senha: 'nao-usada', perfil, status: 'ativo', created_at: agora(), updated_at: agora(),
      },
      select: { id: true },
    })
    usuarios.push(u.id)
    const token = await encode({ sub: Number(u.id), tenant_id: tenantA, perfil })
    if (perfil === 'financeiro') tokenFinanceiro = token
    else tokenVendedor = token
  }
}, 60_000)

afterAll(async () => {
  if (faturas.length) {
    await prisma.payments.deleteMany({ where: { invoice_id: { in: faturas } } })
    await prisma.invoices.deleteMany({ where: { id: { in: faturas } } })
  }
  if (usuarios.length) await prisma.users.deleteMany({ where: { id: { in: usuarios } } })
  await api.encerrar()
})

describe('dar baixa numa fatura', () => {
  it('o FINANCEIRO da baixa — e a fatura fica paga', async () => {
    const id = await criarFatura()
    const r = await api.post(`/api/invoices/${id}/pay`, {}, { token: tokenFinanceiro })
    expect(r.status, `o financeiro levou ${r.status}: ${r.texto.slice(0, 160)}`).toBe(200)

    const depois = await prisma.invoices.findUnique({ where: { id: BigInt(id) }, select: { status: true } })
    expect(depois?.status, 'respondeu 200 e a fatura continuou pendente').toBe('pago')
  })

  it('quem nao cuida do dinheiro NAO da baixa', async () => {
    const id = await criarFatura()
    const r = await api.post(`/api/invoices/${id}/pay`, {}, { token: tokenVendedor })
    expect(r.status, 'o vendedor deu a fatura por paga').toBe(403)

    const depois = await prisma.invoices.findUnique({ where: { id: BigInt(id) }, select: { status: true } })
    expect(depois?.status).toBe('pendente')
  })
})
