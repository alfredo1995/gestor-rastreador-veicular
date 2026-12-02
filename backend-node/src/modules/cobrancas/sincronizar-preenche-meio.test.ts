/**
 * SINCRONIZAR TAMBEM TRAZ DE VOLTA O MEIO DE PAGAMENTO.
 *
 * ─── O defeito, medido em producao em 30/08/2026 ──────────────────────
 *
 * `sincronizar` consultava a cobranca no gateway — que devolve PIX, linha
 * digitavel e links — e usava SO o status. Todo o resto era descartado.
 *
 * O caso sem saida que isso criava: cobranca emitida numa janela em que a
 * conta ainda nao tinha chave PIX nasce SEM PIX, e nada jamais a preencheria.
 * O cliente abriria o portal e nao encontraria como pagar, para sempre, mesmo
 * depois de a conta ser aprovada.
 *
 * Aconteceu neste mesmo dia: a chave PIX da conta foi criada as 13:05, e 3 das
 * 16 cobrancas ja emitidas ficaram do lado errado desse minuto.
 *
 * ─── O que os testes cobram ───────────────────────────────────────────
 *
 * Que o que o gateway devolve seja GRAVADO, e que gravar nao APAGUE o que a
 * fatura ja tinha. As duas metades importam: a primeira e o conserto, a
 * segunda impede que o conserto vire um estrago maior — reemitir por PIX
 * apagando o boleto de quem so consegue pagar por boleto.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

const faturaAtual = vi.fn()
const gravado = vi.fn()
const pagamento = vi.fn()
vi.mock('../../config/database.js', () => ({
  prisma: {
    // `gatewayDoTenant` le a empresa antes de montar o gateway.
    tenants: { findUnique: async () => ({ integ_billing_tipo: 'asaas' }) },
    invoices: {
      findFirst: () => faturaAtual(),
      update: (a: unknown) => { gravado(a); return Promise.resolve({}) },
    },
    payments: {
      create: (a: unknown) => { pagamento(a); return Promise.resolve({}) },
      updateMany: async () => ({ count: 0 }),
    },
  },
}))

const reativar = vi.fn()
vi.mock('../dunning/dunning.reativacao.js', () => ({
  reativarAposPagamento: (t: bigint, i: bigint) => { reativar(t, i); return Promise.resolve({}) },
}))

const consulta = vi.fn()
vi.mock('../../services/billing/registro.js', () => ({
  gatewayDaEmpresa: async () => ({
    gateway: { chave: 'asaas', consultarCobranca: () => consulta() },
  }),
}))

const { sincronizar } = await import('./cobrancas.service.js')

const COBRANCA_COM_PIX = {
  ok: true,
  dados: {
    id: 'pay_x', status: 'pendente', meio: 'indefinido', valor: 69.9,
    vencimento: '2026-09-10', pagoEm: null,
    linkPagamento: 'https://asaas/i/x', linkBoleto: 'https://asaas/b/x',
    linhaDigitavel: '46191110000000000004',
    pix: { copiaECola: '00020126580014BR.GOV.BCB.PIX', qrcodeBase64: 'iVBORw0KGgo=', expiraEm: '2027-09-10T23:59:59Z' },
  },
}

beforeEach(() => {
  faturaAtual.mockReset()
  gravado.mockReset()
  pagamento.mockReset()
  reativar.mockReset()
  consulta.mockReset()
  faturaAtual.mockResolvedValue({
    id: 1n, provider_id: 'pay_x', status: 'pendente', provider_customer_id: 'cus_1',
    valor: 69.9, provider: 'asaas',
  })
})

/** O `data:` da ultima gravacao. */
function ultimoData(): Record<string, unknown> {
  const chamada = gravado.mock.calls.at(-1)?.[0] as { data: Record<string, unknown> }
  return chamada.data
}

describe('sincronizar uma cobranca', () => {
  it('grava o PIX que a fatura ainda nao tinha', async () => {
    consulta.mockResolvedValue(COBRANCA_COM_PIX)

    await sincronizar(2n, 1n)

    const d = ultimoData()
    expect(d.qr_code).toBe('00020126580014BR.GOV.BCB.PIX')
    expect(d.pix_qrcode_imagem).toBe('iVBORw0KGgo=')
    expect(d.linha_digitavel).toBe('46191110000000000004')
    expect(d.link_boleto).toBe('https://asaas/b/x')
  })

  it('o que o gateway NAO devolveu nao e apagado', async () => {
    // Uma consulta que volta sem PIX nao pode zerar o PIX que a fatura tem.
    // Sem esta regra, sincronizar viraria uma forma de perder o meio de
    // pagamento — pior que o defeito que ela conserta.
    consulta.mockResolvedValue({
      ok: true,
      dados: { ...COBRANCA_COM_PIX.dados, pix: null, linhaDigitavel: null, linkBoleto: null },
    })

    await sincronizar(2n, 1n)

    const d = ultimoData()
    expect(d).not.toHaveProperty('qr_code')
    expect(d).not.toHaveProperty('linha_digitavel')
    expect(d).not.toHaveProperty('link_boleto')
  })

  it('fatura SEM pagador nao recebe um vazio no lugar', async () => {
    // `sincronizar` nao vai buscar o pagador — ela so consulta a cobranca — e
    // repassa o que a fatura ja tinha. Quando a fatura NAO tem, o que chega e
    // string vazia, e grava-la cortaria o vinculo com o cliente cadastrado no
    // gateway: a proxima emissao criaria um cliente duplicado la.
    faturaAtual.mockResolvedValue({
      id: 1n, provider_id: 'pay_x', status: 'pendente', provider_customer_id: null,
      valor: 69.9, provider: 'asaas',
    })
    consulta.mockResolvedValue(COBRANCA_COM_PIX)

    await sincronizar(2n, 1n)

    expect(ultimoData()).not.toHaveProperty('provider_customer_id')
  })

  it('fatura COM pagador mantem o mesmo, e nao o perde', async () => {
    consulta.mockResolvedValue(COBRANCA_COM_PIX)

    await sincronizar(2n, 1n)

    expect(ultimoData().provider_customer_id).toBe('cus_1')
  })

  it('o status continua sendo atualizado', async () => {
    consulta.mockResolvedValue({ ...COBRANCA_COM_PIX, dados: { ...COBRANCA_COM_PIX.dados, status: 'pago' } })

    const r = await sincronizar(2n, 1n)

    expect(r.mudou).toBe(true)
    expect(r.status).toBe('pago')
    // Duas gravacoes: a do meio de pagamento e a do status.
    expect(gravado.mock.calls.length).toBeGreaterThanOrEqual(2)
  })

  /**
   * Ate 17/09/2026 o botao "Conferir" so trocava o status: a fatura ficava paga
   * sem `payments`, sem data e com o cliente suspenso.
   */
  it('pagamento conferido vira baixa inteira: data, pagamento e reativacao', async () => {
    const pagoEm = new Date('2026-09-01T12:00:00Z')
    consulta.mockResolvedValue({
      ...COBRANCA_COM_PIX, dados: { ...COBRANCA_COM_PIX.dados, status: 'pago', pagoEm },
    })

    await sincronizar(2n, 1n)

    expect(ultimoData().data_pagamento).toEqual(pagoEm)
    expect(pagamento).toHaveBeenCalledTimes(1)
    expect(reativar).toHaveBeenCalledWith(2n, 1n)
  })

  it('cobranca vencida no gateway nao grava `atrasado` na fatura', async () => {
    consulta.mockResolvedValue({ ...COBRANCA_COM_PIX, dados: { ...COBRANCA_COM_PIX.dados, status: 'atrasado' } })

    const r = await sincronizar(2n, 1n)

    expect(r.mudou).toBe(false)
    expect(r.status).toBe('pendente')
    for (const [chamada] of gravado.mock.calls as Array<[{ data: Record<string, unknown> }]>) {
      expect(chamada.data.status).not.toBe('atrasado')
    }
  })
})
