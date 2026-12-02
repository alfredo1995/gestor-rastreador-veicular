/**
 * O cliente que paga volta a ser rastreado — e so ele.
 *
 * Estes testes existem porque a Ruptura 3 da vistoria de 26/08/2026 era
 * exatamente isto: o webhook marcava a fatura como paga e parava. As duas
 * linhas que prometiam desbloqueio eram comentario.
 *
 * O que cada teste protege esta escrito nele. Os dois que mais importam sao
 * os das guardas: sem elas, a funcao ou escreve na plataforma sem motivo, ou
 * devolve o servico para quem ainda deve.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

const prismaFalso = {
  invoices: { findFirst: vi.fn() },
  dunning_executions: { create: vi.fn() },
  $queryRaw: vi.fn(),
}

vi.mock('../../config/database.js', () => ({ prisma: prismaFalso }))
vi.mock('../../utils/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}))

const { reativarAposPagamento } = await import('./dunning.reativacao.js')

const TENANT = 1n
const FATURA = 10n
const CLIENTE = 55n
const PASSO = 8n

/** Um desbloqueador falso que anota como foi chamado. */
function bloqueadorFalso(status = 'rastreamento_reativado') {
  const chamadas: Array<{ clientId: bigint | null; suspender: boolean }> = []
  const fn = vi.fn(
    async (_t: bigint, clientId: bigint | null, log: (m: string) => void, suspender = true) => {
      chamadas.push({ clientId, suspender })
      log('device 99 disabled=false')
      return status
    }
  )
  return { fn, chamadas }
}

beforeEach(() => {
  vi.clearAllMocks()
  prismaFalso.invoices.findFirst.mockReset()
  prismaFalso.dunning_executions.create.mockReset().mockResolvedValue({ id: 1n })
  prismaFalso.$queryRaw.mockReset()
})

/** Fatura paga, do cliente 55. */
function faturaDoCliente(clientId: bigint | null = CLIENTE) {
  prismaFalso.invoices.findFirst.mockImplementation(async (args: Record<string, unknown>) => {
    const where = args.where as Record<string, unknown>
    // Primeira chamada: a propria fatura. Segunda: a busca por outra vencida.
    if (where.id && !(where.id as Record<string, unknown>).not) {
      return { id: FATURA, client_id: clientId }
    }
    return null
  })
}

describe('reativacao apos pagamento', () => {
  it('reativa o rastreamento de quem estava bloqueado e nao deve mais nada', async () => {
    faturaDoCliente()
    prismaFalso.$queryRaw.mockResolvedValue([{ dunning_step_id: PASSO, status: 'rastreador_bloqueado' }])
    const { fn, chamadas } = bloqueadorFalso()

    const r = await reativarAposPagamento(TENANT, FATURA, fn)

    expect(r.status).toBe('rastreamento_reativado')
    // `suspender: false` e o ponto inteiro: chamar com `true` bloquearia
    // quem acabou de pagar.
    expect(chamadas).toEqual([{ clientId: CLIENTE, suspender: false }])
  })

  it('GUARDA 1 — nao escreve na plataforma se o cliente nunca foi bloqueado', async () => {
    faturaDoCliente()
    prismaFalso.$queryRaw.mockResolvedValue([]) // nenhuma suspensao no historico
    const { fn } = bloqueadorFalso()

    const r = await reativarAposPagamento(TENANT, FATURA, fn)

    expect(r.status).toBe('nao_estava_bloqueado')
    // Sem esta guarda, cada pagamento faria uma chamada HTTP por veiculo do
    // cliente para reativar quem nunca foi suspenso.
    expect(fn).not.toHaveBeenCalled()
    expect(prismaFalso.dunning_executions.create).not.toHaveBeenCalled()
  })

  it('GUARDA 1 — nao reativa duas vezes se a ultima acao ja foi reativacao', async () => {
    faturaDoCliente()
    prismaFalso.$queryRaw.mockResolvedValue([{ dunning_step_id: PASSO, status: 'rastreamento_reativado' }])
    const { fn } = bloqueadorFalso()

    const r = await reativarAposPagamento(TENANT, FATURA, fn)

    expect(r.status).toBe('ja_reativado')
    expect(fn).not.toHaveBeenCalled()
  })

  it('GUARDA 2 — mantem suspenso quem tem OUTRA fatura vencida', async () => {
    // A fatura paga existe; e existe outra, pendente e vencida.
    prismaFalso.invoices.findFirst.mockImplementation(async (args: Record<string, unknown>) => {
      const where = args.where as Record<string, unknown>
      if (where.status === 'pendente') return { id: 77n }
      return { id: FATURA, client_id: CLIENTE }
    })
    prismaFalso.$queryRaw.mockResolvedValue([{ dunning_step_id: PASSO, status: 'rastreador_bloqueado' }])
    const { fn } = bloqueadorFalso()

    const r = await reativarAposPagamento(TENANT, FATURA, fn)

    expect(r.status).toBe('reativacao_negada')
    expect(r.detalhe).toContain('77')
    // Pagar a fatura mais barata nao pode destravar o servico de quem tem
    // tres vencidas.
    expect(fn).not.toHaveBeenCalled()
    // Mas FICA REGISTRADO: quem abrir o historico precisa entender por que o
    // cliente pagou e continuou suspenso.
    expect(prismaFalso.dunning_executions.create).toHaveBeenCalledTimes(1)
  })

  it('grava a reativacao no mesmo passo que suspendeu', async () => {
    faturaDoCliente()
    prismaFalso.$queryRaw.mockResolvedValue([{ dunning_step_id: PASSO, status: 'rastreador_bloqueado' }])
    const { fn } = bloqueadorFalso()

    await reativarAposPagamento(TENANT, FATURA, fn)

    const gravado = prismaFalso.dunning_executions.create.mock.calls[0][0].data
    expect(gravado.dunning_step_id).toBe(PASSO)
    expect(gravado.invoice_id).toBe(FATURA)
    expect(gravado.status).toBe('rastreamento_reativado')
    expect(gravado.detalhes).toContain('device 99 disabled=false')
  })

  it('NAO LANCA quando a reativacao falha — o webhook nao pode cair', async () => {
    faturaDoCliente()
    prismaFalso.$queryRaw.mockRejectedValue(new Error('banco fora'))

    // Se isto lancasse, o gateway reentregaria a notificacao e o pagamento
    // seria reprocessado em laco. Cliente suspenso e ruim; pagamento em laco
    // e pior.
    const r = await reativarAposPagamento(TENANT, FATURA, bloqueadorFalso().fn)

    expect(r.status).toBe('reativacao_falha')
    expect(r.detalhe).toContain('banco fora')
  })

  it('fatura sem cliente nao tenta reativar ninguem', async () => {
    faturaDoCliente(null)
    const { fn } = bloqueadorFalso()

    const r = await reativarAposPagamento(TENANT, FATURA, fn)

    expect(r.status).toBe('sem_cliente')
    expect(fn).not.toHaveBeenCalled()
  })

  it('usa a data injetada para decidir o que esta vencido', async () => {
    faturaDoCliente()
    prismaFalso.$queryRaw.mockResolvedValue([{ dunning_step_id: PASSO, status: 'rastreador_bloqueado' }])
    const hoje = new Date('2026-08-26T12:00:00Z')

    await reativarAposPagamento(TENANT, FATURA, bloqueadorFalso().fn, hoje)

    // Comparar vencimento com `new Date()` implicito ja produziu, neste
    // projeto, teste que passa de manha e falha a noite.
    const buscaPorVencida = prismaFalso.invoices.findFirst.mock.calls
      .map((c) => c[0].where)
      .find((w: Record<string, unknown>) => w.status === 'pendente')
    expect(buscaPorVencida.vencimento).toEqual({ lt: hoje })
  })
})
