import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { testarContratoDeListagem, itensDa } from '../../test-support/contrato-crud.js'
import { prisma } from '../../config/database.js'
import { hojeComoDia, diaDaColunaDate } from '../../core/dates.js'

/**
 * Faturas e o modulo financeiro central e ate agora nao tinha nenhum teste.
 * O foco aqui e o calculo de multa e juros e a definicao de "em atraso" —
 * onde um erro cobra do cliente valor indevido.
 */

testarContratoDeListagem({ nome: 'faturas', rota: '/api/invoices', tabela: 'invoices' })

describe('faturas — regras do modulo', () => {
  let api: ApiDeTeste
  let tenantId: number

  beforeAll(async () => {
    api = await subirApi()
    await api.autenticar()
    tenantId = await tenantDeTeste()
  })
  afterAll(() => api.encerrar())

  it('lista em atraso apenas o que ja venceu', async () => {
    const r = await api.get('/api/invoices/overdue')
    expect(r.status).toBe(200)
    const hoje = hojeComoDia()
    for (const f of itensDa(r.json) as any[]) {
      if (!f.vencimento) continue
      // Fatura que vence HOJE nao pode aparecer como atrasada.
      expect(diaDaColunaDate(f.vencimento).getTime()).toBeLessThan(hoje.getTime())
    }
  })

  it('o cartao "Atrasadas" conta o mesmo que a rota /overdue', async () => {
    // O cartao mostrava ZERO enquanto `/invoices/overdue` devolvia 26, porque
    // ele agrupava pela coluna `status` e NADA no sistema escreve 'atrasado'.
    // O operador lia "nenhuma fatura atrasada" com a base cheia delas.
    const [lista, overdue] = await Promise.all([
      api.get('/api/invoices?per_page=1'),
      api.get('/api/invoices/overdue'),
    ])
    expect(lista.status).toBe(200)
    expect(lista.json.meta.counts.atrasado).toBe((itensDa(overdue.json) as unknown[]).length)
  })

  it('filtrar por atrasado devolve so o que ja venceu', async () => {
    const r = await api.get('/api/invoices?status=atrasado&per_page=100')
    expect(r.status).toBe(200)
    const hoje = hojeComoDia()
    const itens = itensDa(r.json) as Array<{ status: string; vencimento: string | null }>
    expect(itens.length).toBeGreaterThan(0)
    for (const f of itens) {
      expect(f.status).toBe('pendente')
      expect(diaDaColunaDate(f.vencimento!).getTime()).toBeLessThan(hoje.getTime())
    }
  })

  it('os cartoes somam o total, sem contar a mesma fatura duas vezes', async () => {
    // `pendente` passou a excluir as vencidas. Se as duas contassem a mesma
    // linha, a soma estouraria o total — e conferir a soma e a primeira coisa
    // que alguem faz quando desconfia do numero.
    const { json } = await api.get('/api/invoices?per_page=1')
    const c = json.meta.counts
    expect(c.pago + c.pendente + c.atrasado + c.cancelado).toBe(c.todos)
  })

  it('nao cobra multa nem juros de fatura que vence hoje', async () => {
    // Regressao do bug de dia civil: o corte em meia-noite local marcava a
    // fatura do proprio dia como atrasada e aplicava encargos.
    const pendente = await prisma.invoices.findFirst({
      where: { tenant_id: BigInt(tenantId), status: 'pendente' },
      select: { id: true, vencimento: true },
    })
    if (!pendente?.vencimento) return

    const r = await api.get(`/api/invoices/${pendente.id}/calculate`)
    expect(r.status).toBe(200)

    const atraso = Number(r.json?.data?.dias_atraso ?? 0)
    const venceHoje = diaDaColunaDate(pendente.vencimento).getTime() === hojeComoDia().getTime()
    if (venceHoje) expect(atraso).toBe(0)
    expect(atraso).toBeGreaterThanOrEqual(0) // nunca negativo
  })

  it('o calculo devolve valor original e total atualizado coerentes', async () => {
    const f = await prisma.invoices.findFirst({
      where: { tenant_id: BigInt(tenantId), status: 'pendente' },
      select: { id: true, valor: true },
    })
    if (!f) return
    const r = await api.get(`/api/invoices/${f.id}/calculate`)
    expect(r.status).toBe(200)
    const d = r.json?.data ?? {}
    if (d.valor_original != null && d.total_atualizado != null) {
      expect(Number(d.total_atualizado)).toBeGreaterThanOrEqual(Number(d.valor_original))
    }
  })

  it('404 para fatura inexistente', async () => {
    const r = await api.get('/api/invoices/99999999')
    expect(r.status).toBe(404)
  })

  it('nao acessa fatura de outro tenant', async () => {
    const outra = await prisma.invoices.findFirst({
      where: { tenant_id: { not: BigInt(tenantId) } },
      select: { id: true },
    })
    if (!outra) return
    const r = await api.get(`/api/invoices/${outra.id}`)
    expect([403, 404]).toContain(r.status)
  })
})
