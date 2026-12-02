/**
 * A CONFERENCIA DIARIA PREENCHE A COBRANCA QUE NASCEU SEM COMO PAGAR.
 *
 * ─── O defeito, medido em producao em 30/08/2026 ──────────────────────
 *
 * Emitir sao tres idas ao gateway — criar, buscar o PIX, buscar a linha
 * digitavel. As duas ultimas sao tolerantes a falha de proposito: derrubar a
 * emissao porque o QR Code nao veio trocaria cobranca incompleta por cobranca
 * nenhuma. O preco e que a fatura pode nascer sem PIX e sem linha.
 *
 * Ate aqui, NADA a preencheria depois. Aconteceu duas vezes no mesmo dia, por
 * motivos diferentes: a chave PIX da conta foi criada as 13:05 e tres cobrancas
 * ja emitidas ficaram do lado errado do minuto; e o WAF do Asaas bloqueou a
 * rajada, deixando a fatura 96 com cobranca criada e nenhum dos dois campos.
 *
 * `sincronizar` passou a preencher no mesmo dia, mas ele e um BOTAO: depende de
 * alguem suspeitar de uma fatura especifica. O sintoma deste defeito e o
 * cliente abrir o portal e nao achar como pagar — nao chega a ninguem.
 *
 * ─── O que estes testes cobram ────────────────────────────────────────
 *
 * Que o worker preencha o que falta, que NAO apague o que ja existe, e — a
 * metade que costuma faltar — que ele nao escreva quando nao ha nada a fazer.
 * Um `update` incondicional carimbaria `updated_at` em 200 faturas por dia, e
 * a coluna deixaria de responder "quando esta fatura mexeu pela ultima vez".
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

const faturasEmAberto = vi.fn()
const gravado = vi.fn()
const pagamento = vi.fn()
vi.mock('../config/database.js', () => ({
  prisma: {
    tenants: {
      findUnique: async () => ({ integ_billing_tipo: 'asaas' }),
      findMany: async () => [{ id: 2n }],
    },
    invoices: {
      findMany: () => faturasEmAberto(),
      update: (a: unknown) => { gravado(a); return Promise.resolve({}) },
    },
    payments: {
      create: (a: unknown) => { pagamento(a); return Promise.resolve({}) },
      updateMany: async () => ({ count: 0 }),
    },
  },
}))

const reativar = vi.fn()
vi.mock('../modules/dunning/dunning.reativacao.js', () => ({
  reativarAposPagamento: (t: bigint, i: bigint) => { reativar(t, i); return Promise.resolve({}) },
}))

const consulta = vi.fn()
vi.mock('../services/billing/registro.js', () => ({
  gatewayDaEmpresa: async () => ({
    gateway: { chave: 'asaas', consultarCobranca: (id: string, o?: unknown) => consulta(id, o) },
    registro: { capacidades: { consulta: true } },
  }),
}))

const { conferirCobrancasDoTenant, PAUSA_POR_CHAMADA_MS, somarConferencia } =
  await import('./conferir-cobrancas.js')

/** Nos testes a pausa e zero: o que se afirma e o comportamento, nao o relogio. */
const SEM_PAUSA = 0

/** O que o gateway devolve para uma cobranca completa e ainda pendente. */
const NO_GATEWAY = {
  ok: true,
  dados: {
    id: 'pay_x', status: 'pendente', meio: 'indefinido', valor: 79.9,
    vencimento: '2026-09-10', pagoEm: null,
    linkPagamento: 'https://asaas/i/x', linkBoleto: 'https://asaas/b/x',
    linhaDigitavel: '46191110000000000004',
    pix: { copiaECola: '00020101021226800014br.gov.bcb.pix', qrcodeBase64: 'iVBORw0KGgo=' },
  },
}

/** A fatura como ela esta no banco antes da rodada. */
const FATURA_COMPLETA = {
  id: 96n, provider_id: 'pay_x', status: 'pendente', valor: 79.9, provider: 'asaas',
  qr_code: '00020101021226800014br.gov.bcb.pix',
  linha_digitavel: '46191110000000000004',
  link_boleto: 'https://asaas/b/x',
}

beforeEach(() => {
  faturasEmAberto.mockReset()
  gravado.mockReset()
  pagamento.mockReset()
  reativar.mockReset()
  consulta.mockReset()
  consulta.mockResolvedValue(NO_GATEWAY)
})

function ultimoData(): Record<string, unknown> {
  const chamada = gravado.mock.calls.at(-1)?.[0] as { data: Record<string, unknown> }
  return chamada.data
}

describe('conferencia diaria: o meio de pagamento que faltou', () => {
  it('preenche o PIX e a linha que a cobranca nao tinha', async () => {
    // Exatamente a fatura 96 de producao: cobranca criada, e nenhum dos dois
    // campos, porque o gateway recusou as duas chamadas seguintes.
    faturasEmAberto.mockResolvedValue([
      { ...FATURA_COMPLETA, qr_code: null, linha_digitavel: null },
    ])

    const r = await conferirCobrancasDoTenant(2n, SEM_PAUSA)

    expect(r.completadas).toBe(1)
    const d = ultimoData()
    expect(d.qr_code).toBe('00020101021226800014br.gov.bcb.pix')
    expect(d.linha_digitavel).toBe('46191110000000000004')
  })

  it('nao conta como mudanca de status — sao coisas diferentes', async () => {
    // `mudaram` e dinheiro que se moveu sem o webhook avisar. Somar a isso a
    // cobranca que so estava incompleta faria o numero de webhooks perdidos
    // parecer maior do que e, e e por ele que se decide investigar o gateway.
    faturasEmAberto.mockResolvedValue([{ ...FATURA_COMPLETA, qr_code: null }])

    const r = await conferirCobrancasDoTenant(2n, SEM_PAUSA)

    expect(r.completadas).toBe(1)
    expect(r.mudaram).toBe(0)
    expect(ultimoData().status).toBeUndefined()
  })

  it('nao escreve nada quando a fatura ja esta completa', async () => {
    faturasEmAberto.mockResolvedValue([FATURA_COMPLETA])

    const r = await conferirCobrancasDoTenant(2n, SEM_PAUSA)

    expect(gravado).not.toHaveBeenCalled()
    expect(r.completadas).toBe(0)
    expect(r.conferidas).toBe(1)
  })

  it('o que o gateway nao devolveu nao apaga o que a fatura tem', async () => {
    // Consulta que volta sem PIX, numa fatura que TEM PIX e nao tem linha.
    // Preencher a linha nao pode ser a forma de perder o PIX.
    consulta.mockResolvedValue({
      ok: true,
      dados: { ...NO_GATEWAY.dados, pix: undefined },
    })
    faturasEmAberto.mockResolvedValue([{ ...FATURA_COMPLETA, linha_digitavel: null }])

    await conferirCobrancasDoTenant(2n, SEM_PAUSA)

    const d = ultimoData()
    expect(d.linha_digitavel).toBe('46191110000000000004')
    expect('qr_code' in d).toBe(false)
  })

  it('status mudou E faltava meio: uma escrita so, com as duas coisas', async () => {
    // Duas escritas deixariam a fatura, por um instante, paga e sem como pagar
    // — e dobrariam a ida ao banco por fatura numa rodada de ate 200.
    consulta.mockResolvedValue({
      ok: true,
      dados: { ...NO_GATEWAY.dados, status: 'cancelado' },
    })
    faturasEmAberto.mockResolvedValue([{ ...FATURA_COMPLETA, qr_code: null }])

    const r = await conferirCobrancasDoTenant(2n, SEM_PAUSA)

    expect(gravado).toHaveBeenCalledTimes(1)
    expect(r.mudaram).toBe(1)
    expect(r.completadas).toBe(1)
    const d = ultimoData()
    expect(d.status).toBe('cancelado')
    expect(d.qr_code).toBe('00020101021226800014br.gov.bcb.pix')
  })

  it('cobranca que o gateway nao encontra nao vira escrita', async () => {
    consulta.mockResolvedValue({ ok: false, erro: 'Cobranca nao encontrada no Asaas.' })
    faturasEmAberto.mockResolvedValue([{ ...FATURA_COMPLETA, qr_code: null }])

    const r = await conferirCobrancasDoTenant(2n, SEM_PAUSA)

    expect(gravado).not.toHaveBeenCalled()
    expect(r.erros).toBe(1)
    expect(r.completadas).toBe(0)
  })
})

describe('o ritmo que o gateway aceita', () => {
  it('a pausa de producao respeita o limite que o Asaas publica', () => {
    // Medido no cabecalho de toda resposta do Asaas:
    //
    //     ratelimit-limit: 10    ratelimit-reset: 10
    //
    // Dez requisicoes a cada ~10s, ou seja ~1,11 por segundo no pior caso
    // medido. A pausa e POR CHAMADA porque as voltas custam diferente: uma
    // requisicao quando a fatura ja sabe como ser paga, tres quando nao.
    //
    // Esta afirmacao existe para que ninguem "otimize" o intervalo para baixo
    // sem refazer a conta -- que foi como a emissao apanhou duas vezes no
    // mesmo dia, com 1,5s e depois 5s escolhidos a dedo.
    const REQ_POR_SEGUNDO_PERMITIDO = 10 / 9

    const reqPorSegundo = 1 / (PAUSA_POR_CHAMADA_MS / 1000)

    // Metade do teto, e nao "abaixo dele": o limite e por IP e a VPS e
    // compartilhada com outros sistemas.
    expect(reqPorSegundo).toBeLessThanOrEqual(REQ_POR_SEGUNDO_PERMITIDO * 0.5)
  })

  it('espera entre uma fatura e a seguinte', async () => {
    // Sem a pausa isto fecha em milissegundos -- e foi assim que o WAF do
    // Asaas bloqueou a emissao em producao, com as 82 cobrancas seguintes
    // falhando junto.
    const PAUSA = 40
    faturasEmAberto.mockResolvedValue([
      FATURA_COMPLETA,
      { ...FATURA_COMPLETA, id: 97n },
      { ...FATURA_COMPLETA, id: 98n },
    ])

    const t0 = Date.now()
    const r = await conferirCobrancasDoTenant(2n, PAUSA)

    expect(r.conferidas).toBe(3)
    // Tres faturas COMPLETAS = uma chamada cada = duas pausas de uma unidade.
    // Nunca tres: esperar depois da ultima so soma tempo a rodada.
    const gasto = Date.now() - t0
    expect(gasto).toBeGreaterThanOrEqual(PAUSA * 2 * 0.9)
    expect(gasto).toBeLessThan(PAUSA * 3)
  })

  it('a espera e proporcional ao que a volta custou', async () => {
    // A fatura sem PIX gasta TRES requisicoes; a completa, uma. Pausar igual
    // nos dois casos seria cobrar da rodada um preco que nao foi pago -- e,
    // pior, dar ao gateway menos folga justamente depois da volta mais cara.
    const PAUSA = 40
    faturasEmAberto.mockResolvedValue([
      { ...FATURA_COMPLETA, qr_code: null, linha_digitavel: null },
      { ...FATURA_COMPLETA, id: 97n },
    ])

    const t0 = Date.now()
    await conferirCobrancasDoTenant(2n, PAUSA)

    expect(Date.now() - t0).toBeGreaterThanOrEqual(PAUSA * 3 * 0.9)
  })

  it('fatura que falha nao pula a pausa da seguinte', async () => {
    // Se a pausa ficasse so no caminho de sucesso, uma rodada cheia de falhas
    // percorreria a fila na velocidade da rede -- e falha tambem custa
    // requisicao ao gateway, que e o que o limite conta.
    const PAUSA = 40
    consulta.mockResolvedValue({ ok: false, erro: 'Cobranca nao encontrada no Asaas.' })
    faturasEmAberto.mockResolvedValue([FATURA_COMPLETA, { ...FATURA_COMPLETA, id: 97n }])

    const t0 = Date.now()
    const r = await conferirCobrancasDoTenant(2n, PAUSA)

    expect(r.erros).toBe(2)
    expect(Date.now() - t0).toBeGreaterThanOrEqual(PAUSA * 0.9)
  })
})

describe('gastar uma chamada em vez de tres', () => {
  it('fatura que ja sabe como ser paga nao pede PIX nem linha', async () => {
    // Esta e a diferenca entre a rodada alcancar 92 faturas ou parar na
    // decima: o bloqueio do CloudFront conta VOLUME, e no caso comum dois
    // tercos das requisicoes existiam para receber o que ja esta no banco.
    faturasEmAberto.mockResolvedValue([FATURA_COMPLETA])

    await conferirCobrancasDoTenant(2n, SEM_PAUSA)

    expect(consulta).toHaveBeenCalledWith('pay_x', { comoPagar: false })
  })

  it('fatura sem PIX pede o como pagar', async () => {
    // O inverso importa tanto quanto: economizar a chamada aqui devolveria o
    // defeito que este worker existe para consertar.
    faturasEmAberto.mockResolvedValue([{ ...FATURA_COMPLETA, qr_code: null }])

    await conferirCobrancasDoTenant(2n, SEM_PAUSA)

    expect(consulta).toHaveBeenCalledWith('pay_x', { comoPagar: true })
  })

  it('falta so a linha digitavel: tambem pede', async () => {
    faturasEmAberto.mockResolvedValue([{ ...FATURA_COMPLETA, linha_digitavel: null }])

    await conferirCobrancasDoTenant(2n, SEM_PAUSA)

    expect(consulta).toHaveBeenCalledWith('pay_x', { comoPagar: true })
  })
})

describe('bloqueio do gateway encerra a rodada', () => {
  it('para no primeiro 403 em vez de bater no muro nas restantes', async () => {
    // Medido em 30/08: continuar depois do bloqueio queimou as 82 faturas
    // seguintes, e o bloqueio se mostrou CUMULATIVO -- a segunda rajada foi
    // barrada mais cedo que a primeira. Insistir e acelerar exatamente quando
    // era preciso desacelerar.
    consulta
      .mockResolvedValueOnce(NO_GATEWAY)
      .mockResolvedValueOnce({ ok: false, erro: 'HTTP 403' })
      .mockResolvedValue(NO_GATEWAY)
    faturasEmAberto.mockResolvedValue([
      FATURA_COMPLETA,
      { ...FATURA_COMPLETA, id: 97n },
      { ...FATURA_COMPLETA, id: 98n },
      { ...FATURA_COMPLETA, id: 99n },
    ])

    const r = await conferirCobrancasDoTenant(2n, SEM_PAUSA)

    expect(r.interrompida_por_limite).toBe(true)
    expect(r.conferidas).toBe(2)
    expect(consulta).toHaveBeenCalledTimes(2)
  })

  it('falha COMUM nao encerra — ela e da fatura, e nao do gateway', async () => {
    // Uma cobranca apagada no painel do Asaas nao pode fazer a conferencia das
    // outras 91 deixar de acontecer.
    consulta
      .mockResolvedValueOnce({ ok: false, erro: 'Cobranca nao encontrada no Asaas.' })
      .mockResolvedValue(NO_GATEWAY)
    faturasEmAberto.mockResolvedValue([FATURA_COMPLETA, { ...FATURA_COMPLETA, id: 97n }])

    const r = await conferirCobrancasDoTenant(2n, SEM_PAUSA)

    expect(r.interrompida_por_limite).toBeUndefined()
    expect(r.conferidas).toBe(2)
  })

  it('o resumo diz quantas empresas ficaram pela metade', async () => {
    // Sem isto o registro de execucoes mostraria "conferidas: 10" como rodada
    // completa, e "so havia 10" e "10 de 92" pedem acoes diferentes.
    const resumo = somarConferencia([
      { tenant_id: 2, conferidas: 10, mudaram: 0, completadas: 1, erros: 1, interrompida_por_limite: true },
      { tenant_id: 5, conferidas: 3, mudaram: 1, completadas: 0, erros: 0 },
    ])

    expect(resumo.interrompidas).toBe(1)
    expect(resumo.conferidas).toBe(13)
  })
})

/**
 * A CONFERENCIA FAZ A BAIXA INTEIRA (17/09/2026).
 *
 * Ate aqui ela so trocava o status: a fatura virava paga sem `payments`, sem
 * reativar o cliente suspenso e com a data de HOJE. E o webhook que chegasse
 * depois encontrava a fatura ja paga e nao gravava nada — o caso de webhook
 * perdido, que e a razao deste worker, ficava sem registro do dinheiro.
 */
describe('conferencia diaria: pagamento que o webhook nao trouxe', () => {
  const PAGO_EM = new Date('2026-08-30T15:20:00Z')

  it('grava o pagamento com a data do GATEWAY e reativa o cliente', async () => {
    consulta.mockResolvedValue({
      ok: true,
      dados: { ...NO_GATEWAY.dados, status: 'pago', valor: 79.9, pagoEm: PAGO_EM },
    })
    faturasEmAberto.mockResolvedValue([FATURA_COMPLETA])

    const r = await conferirCobrancasDoTenant(2n, SEM_PAUSA)

    expect(r.mudaram).toBe(1)
    const d = ultimoData()
    expect(d.status).toBe('pago')
    // A data do gateway, e nao a da rodada: pagamento de dia 30 conferido no
    // dia 1 continua sendo receita do mes em que foi pago.
    expect(d.data_pagamento).toEqual(PAGO_EM)

    expect(pagamento).toHaveBeenCalledTimes(1)
    const p = (pagamento.mock.calls[0][0] as { data: Record<string, unknown> }).data
    expect(p.provider).toBe('asaas')
    expect(p.provider_id).toBe('pay_x')
    expect(p.data_pagamento).toEqual(PAGO_EM)
    expect(p.valor).toBe(79.9)

    expect(reativar).toHaveBeenCalledWith(2n, 96n)
  })

  it('o pagamento sai em nome do gateway QUE EMITIU, nao do atual', async () => {
    // Empresa que trocou de gateway: a fatura antiga foi emitida pela Efi. O
    // pagamento em nome do gateway atual furaria a chave unica
    // (provider, provider_id), que e o que impede a duplicata com o webhook.
    consulta.mockResolvedValue({ ok: true, dados: { ...NO_GATEWAY.dados, status: 'pago', pagoEm: PAGO_EM } })
    faturasEmAberto.mockResolvedValue([{ ...FATURA_COMPLETA, provider: 'efi' }])

    await conferirCobrancasDoTenant(2n, SEM_PAUSA)

    const p = (pagamento.mock.calls[0][0] as { data: Record<string, unknown> }).data
    expect(p.provider).toBe('efi')
  })

  it('cobranca VENCIDA no gateway nao muda a fatura pendente', async () => {
    // O Asaas marca OVERDUE no dia seguinte ao vencimento. Copiar `atrasado`
    // para a fatura tirava ela da tela de Faturas, dos contadores e da regua,
    // que calculam o atraso pela data a partir de `pendente`.
    consulta.mockResolvedValue({ ok: true, dados: { ...NO_GATEWAY.dados, status: 'atrasado' } })
    faturasEmAberto.mockResolvedValue([FATURA_COMPLETA])

    const r = await conferirCobrancasDoTenant(2n, SEM_PAUSA)

    expect(gravado).not.toHaveBeenCalled()
    expect(r.mudaram).toBe(0)
    expect(pagamento).not.toHaveBeenCalled()
  })

  it('fatura gravada como `atrasado` no passado volta a `pendente`', async () => {
    consulta.mockResolvedValue({ ok: true, dados: { ...NO_GATEWAY.dados, status: 'atrasado' } })
    faturasEmAberto.mockResolvedValue([{ ...FATURA_COMPLETA, status: 'atrasado' }])

    const r = await conferirCobrancasDoTenant(2n, SEM_PAUSA)

    expect(r.mudaram).toBe(1)
    expect(ultimoData().status).toBe('pendente')
  })
})
