/**
 * A RODADA DIARIA NAO GASTA REQUISICAO EM FATURA QUE NAO PODE SAIR.
 *
 * ─── O defeito, medido em producao em 31/08/2026 ──────────────────────
 *
 * Das 68 faturas sem cobranca no gateway, OITO tinham cliente com documento que
 * o Asaas recusa: seis com o campo vazio, duas com o digito verificador errado
 * (`28643674880` e `07795190000101`). A recusa dele e PERMANENTE — nenhuma
 * retentativa conserta um CPF que nao fecha.
 *
 * E a fila e ordenada por vencimento. As posicoes **1, 2, 3, 4 e 6** eram
 * justamente essas: toda rodada COMECAVA queimando requisicoes em faturas
 * impossiveis, contra um gateway que corta por volume. Conforme as boas eram
 * emitidas e saiam da fila, a fatia desperdicada crescia — no fim restariam as
 * oito e a rodada diaria seria 100% perdida, todo dia, para sempre.
 *
 * Nada acusava: cada tentativa virava uma linha no agregado `falhas`, misturada
 * com as recusas temporarias, e a fatura voltava para a fila de amanha.
 *
 * ─── O que estes testes cobram ────────────────────────────────────────
 *
 * Que as impossiveis NAO sejam tentadas, que sejam CONTADAS em campo proprio (e
 * nao somadas com as falhas, porque a acao e outra), e — a metade que costuma
 * faltar — que a guarda **nao barre quem o gateway aceita**.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

/** Os dois documentos reais que travaram a cobranca. Clientes 64 e 41. */
const CPF_QUE_NAO_FECHA = '28643674880'
const CNPJ_QUE_NAO_FECHA = '07795190000101'
const CPF_BOM = '529.982.247-25'

/**
 * A fila do teste, na ordem em que a producao a devolveu: as impossiveis na
 * FRENTE. Fosse a ordem inversa, o teste passaria mesmo com a guarda inerte,
 * porque as boas sairiam antes de o desperdicio importar.
 */
const FILA = [
  { id: 25n, client_id: 26n },   // documento ausente
  { id: 40n, client_id: 64n },   // CPF nao fecha
  { id: 93n, client_id: 41n },   // CNPJ nao fecha
  { id: 49n, client_id: 15n },   // boa
  { id: 52n, client_id: 56n },   // documento ruim, mas pagador JA existe la
]

const CLIENTES = [
  { id: 26n, cpf_cnpj: null, provider_customer_id: null },
  { id: 64n, cpf_cnpj: CPF_QUE_NAO_FECHA, provider_customer_id: null },
  { id: 41n, cpf_cnpj: CNPJ_QUE_NAO_FECHA, provider_customer_id: null },
  { id: 15n, cpf_cnpj: CPF_BOM, provider_customer_id: null },
  { id: 56n, cpf_cnpj: CPF_QUE_NAO_FECHA, provider_customer_id: 'cus_000196777914' },
]

const pendentes = vi.fn(() => FILA)
const clientes = vi.fn(() => CLIENTES)

vi.mock('../config/database.js', () => ({
  prisma: {
    invoices: { findMany: async () => pendentes() },
    clients: { findMany: async () => clientes() },
  },
}))

const emitiu = vi.fn()
vi.mock('../modules/cobrancas/cobrancas.service.js', () => ({
  gatewayDoTenant: async () => ({ chave: 'asaas' }),
  emitir: async (_t: bigint, id: bigint) => { emitiu(id.toString()) },
}))

const { emitirCobrancasPendentes, somarEmissoes } = await import('./emissao-das-recorrentes.js')

/** Nos testes a pausa e zero: o que se afirma e o comportamento, nao o relogio. */
const SEM_PAUSA = 0

beforeEach(() => {
  emitiu.mockClear()
})

describe('emissao · nao insiste no impossivel', () => {
  it('nao tenta as faturas cujo cliente o gateway recusaria', async () => {
    await emitirCobrancasPendentes(2, SEM_PAUSA)

    const tentadas = emitiu.mock.calls.map((c) => c[0]).sort()
    expect(
      tentadas,
      'a rodada tentou fatura que o gateway recusa pelo cadastro — ' +
      'ou deixou de tentar uma que ele aceita'
    ).toEqual(['49', '52'])
  })

  /**
   * A GUARDA CONTRA O FALSO POSITIVO, e ela e metade do trabalho.
   *
   * A fatura 52 e de um cliente com o MESMO CPF quebrado — e com
   * `provider_customer_id` gravado. `garantirPagador` devolve o id existente e
   * nao cria pagador nenhum: o documento nem chega ao gateway. Barra-la
   * impediria a cobranca de um cliente que o gateway ACEITA, que e o oposto do
   * trabalho desta funcao.
   */
  it('nao barra quem ja tem pagador no gateway, mesmo com documento ruim', async () => {
    await emitirCobrancasPendentes(2, SEM_PAUSA)
    expect(
      emitiu.mock.calls.map((c) => c[0]),
      'a fatura 52 foi barrada por um documento que o gateway nao vai reenviar'
    ).toContain('52')
  })

  it('conta as impedidas pelo motivo, e diz qual e qual', async () => {
    const r = await emitirCobrancasPendentes(2, SEM_PAUSA)

    const motivos = Object.keys(r.impedidas)
    expect(Object.values(r.impedidas).reduce((a, b) => a + b, 0), 'total de impedidas').toBe(3)
    expect(motivos.some((m) => /sem CPF\/CNPJ/i.test(m)), 'nao separou a ausencia').toBe(true)
    expect(motivos.some((m) => /CPF invalido/i.test(m)), 'nao separou o CPF que nao fecha').toBe(true)
    expect(motivos.some((m) => /CNPJ invalido/i.test(m)), 'nao separou o CNPJ que nao fecha').toBe(true)
  })

  /**
   * `impedidas` NAO pode virar mais uma linha de `falhas`.
   *
   * As duas sao "nao saiu", e a acao e oposta: falha se resolve ESPERANDO — a
   * proxima rodada tenta de novo —, impedimento se resolve CORRIGINDO, e sem
   * alguem corrigir nao sai nunca. Somadas, o relatorio devolveria o silencio
   * que este campo existe para acabar.
   */
  it('impedida nao conta como falha, no resultado nem no resumo', async () => {
    const r = await emitirCobrancasPendentes(2, SEM_PAUSA)
    expect(r.falhas, 'impedimento entrou no balde das falhas').toEqual({})

    const resumo = somarEmissoes([r])
    expect(resumo.impedidas, 'o resumo perdeu as impedidas').toBe(3)
    expect(resumo.falhas, 'o resumo somou impedidas como falhas').toBe(0)
  })

  /**
   * Fila sem nenhum problema nao pode produzir impedimento — guarda que acusa a
   * toa e guarda que sera desligada.
   */
  it('fila limpa passa inteira, sem impedir ninguem', async () => {
    pendentes.mockReturnValueOnce([{ id: 70n, client_id: 15n }, { id: 71n, client_id: 15n }])

    const r = await emitirCobrancasPendentes(2, SEM_PAUSA)
    expect(r.impedidas).toEqual({})
    expect(emitiu.mock.calls.map((c) => c[0]).sort()).toEqual(['70', '71'])
  })
})
