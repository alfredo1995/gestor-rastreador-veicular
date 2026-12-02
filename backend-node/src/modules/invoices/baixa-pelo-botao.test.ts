import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'

/**
 * O BOTAO "$" DA TELA DE FATURAS FAZ A BAIXA INTEIRA (17/09/2026).
 *
 * `POST /invoices/:id/pay` gravava so `status: 'pago'`. Faltava tudo o que a
 * baixa da tela de Cobrancas faz:
 *
 *   - `payments` (o portal do cliente e o historico leem de la: para eles, a
 *     fatura ficava paga sem pagamento nenhum);
 *   - `data_pagamento` (a receita entrava sem mes — e o fluxo de caixa tinha
 *     de se virar com `updated_at`);
 *   - reativacao do cliente suspenso;
 *   - nota fiscal automatica.
 *
 * E o `DELETE /invoices/:id`, aberto ao perfil financeiro, cancelava fatura
 * JA PAGA: a receita sumia do mes e o pagamento ficava pendurado. Declarar
 * pago e so do admin; desfazer uma baixa tambem tem de ser.
 */

let api: ApiDeTeste
let tenant: bigint
let clienteId: number
const faturas: bigint[] = []

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenant = BigInt(await tenantDeTeste())
  const c = await prisma.clients.findFirst({ where: { tenant_id: tenant }, select: { id: true } })
  if (!c) throw new Error('semente sem cliente para a empresa de teste')
  clienteId = Number(c.id)
}, 60_000)

afterAll(async () => {
  if (faturas.length) {
    await prisma.payments.deleteMany({ where: { invoice_id: { in: faturas } } })
    await prisma.invoices.deleteMany({ where: { id: { in: faturas } } })
  }
  await api.encerrar()
})

async function novaFatura(valor = 149.9): Promise<number> {
  const r = await api.post('/api/invoices', {
    client_id: clienteId,
    valor,
    vencimento: '2026-09-10',
  })
  expect(r.status, r.texto.slice(0, 200)).toBe(201)
  const id = Number(r.json.data.id)
  faturas.push(BigInt(id))
  return id
}

const lerFatura = (id: number) =>
  prisma.invoices.findUniqueOrThrow({
    where: { id: BigInt(id) },
    select: { status: true, data_pagamento: true },
  })

describe('baixa pelo botao "$"', () => {
  it('grava o pagamento e a data, alem do status', async () => {
    const id = await novaFatura(149.9)

    const r = await api.post(`/api/invoices/${id}/pay`, {})
    expect(r.status, r.texto.slice(0, 200)).toBe(200)

    const f = await lerFatura(id)
    expect(f.status).toBe('pago')
    expect(f.data_pagamento).toBeInstanceOf(Date)

    const pagamentos = await prisma.payments.findMany({ where: { invoice_id: BigInt(id) } })
    expect(pagamentos).toHaveLength(1)
    expect(Number(pagamentos[0]!.valor)).toBe(149.9)
    expect(pagamentos[0]!.metodo).toBe('manual')
    expect(pagamentos[0]!.status).toBe('confirmado')
  })

  it('a mesma fatura nao e baixada duas vezes', async () => {
    const id = await novaFatura()
    expect((await api.post(`/api/invoices/${id}/pay`, {})).status).toBe(200)

    // Antes, o segundo clique gravava `pago` de novo; agora recusa, porque
    // gravaria um segundo pagamento do mesmo dinheiro.
    const segunda = await api.post(`/api/invoices/${id}/pay`, {})
    expect(segunda.status).toBe(422)
    expect(await prisma.payments.count({ where: { invoice_id: BigInt(id) } })).toBe(1)
  })
})

describe('cancelamento de fatura', () => {
  it('fatura PAGA nao pode ser cancelada pelo DELETE', async () => {
    const id = await novaFatura()
    expect((await api.post(`/api/invoices/${id}/pay`, {})).status).toBe(200)

    const r = await api.delete(`/api/invoices/${id}`)
    expect(r.status).toBe(422)
    expect(String(r.json?.message)).toContain('paga')
    expect((await lerFatura(id)).status).toBe('pago')
  })

  it('fatura pendente continua podendo ser cancelada', async () => {
    const id = await novaFatura()
    expect((await api.delete(`/api/invoices/${id}`)).status).toBe(200)
    expect((await lerFatura(id)).status).toBe('cancelado')
  })

  it('fatura cancelada nao recebe baixa', async () => {
    const id = await novaFatura()
    expect((await api.delete(`/api/invoices/${id}`)).status).toBe(200)
    expect((await api.post(`/api/invoices/${id}/pay`, {})).status).toBe(422)
    expect(await prisma.payments.count({ where: { invoice_id: BigInt(id) } })).toBe(0)
  })
})
