/**
 * O VIGIA CONTA A FATURA QUE NUNCA VAI SAIR — E SO ELA.
 *
 * ─── Por que esta verificacao existe ──────────────────────────────────
 *
 * Em 31/08/2026 a emissao passou a PULAR as faturas cujo cliente tem documento
 * que o gateway recusa, para nao gastar requisicao com o impossivel. Pular
 * resolve o desperdicio e **nao avisa ninguem**: sem esta verificacao, a fatura
 * sai da fila em silencio e o efeito e o mesmo de antes — dinheiro que nao
 * entra sem que nada acuse.
 *
 * ─── O que estes testes cobram ────────────────────────────────────────
 *
 * Que ela conte pelo MESMO criterio da emissao (incluindo o digito
 * verificador), que respeite a isencao de quem ja tem pagador no gateway, e —
 * a metade que costuma faltar — que ela fique em ZERO quando esta tudo bem.
 * Alarme que grita a toa e alarme que sera desligado.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

/** Os dois documentos reais que travaram a cobranca. Clientes 64 e 41. */
const CPF_QUE_NAO_FECHA = '28643674880'
const CNPJ_QUE_NAO_FECHA = '07795190000101'
const CPF_BOM = '529.982.247-25'

const faturas = vi.fn()
const clientes = vi.fn()

vi.mock('../config/database.js', () => ({
  prisma: {
    invoices: { findMany: async () => faturas() },
    clients: { findMany: async () => clientes() },
  },
}))

const { contarFaturasBloqueadasPeloCadastro } = await import('./vigia.js')

/** A base do caso real: um de cada situacao. */
const CENARIO = {
  faturas: [
    { client_id: 26n },  // documento ausente        -> conta
    { client_id: 64n },  // CPF nao fecha            -> conta
    { client_id: 41n },  // CNPJ nao fecha           -> conta
    { client_id: 15n },  // documento bom            -> nao conta
    { client_id: 56n },  // ruim, mas pagador existe -> nao conta
  ],
  clientes: [
    { id: 26n, cpf_cnpj: null, provider_customer_id: null },
    { id: 64n, cpf_cnpj: CPF_QUE_NAO_FECHA, provider_customer_id: null },
    { id: 41n, cpf_cnpj: CNPJ_QUE_NAO_FECHA, provider_customer_id: null },
    { id: 15n, cpf_cnpj: CPF_BOM, provider_customer_id: null },
    { id: 56n, cpf_cnpj: CPF_QUE_NAO_FECHA, provider_customer_id: 'cus_000196777914' },
  ],
}

beforeEach(() => {
  faturas.mockReturnValue(CENARIO.faturas)
  clientes.mockReturnValue(CENARIO.clientes)
})

describe('vigia · cobranca bloqueada pelo cadastro', () => {
  it('conta ausente e digito errado, e ignora o documento bom', async () => {
    expect(await contarFaturasBloqueadasPeloCadastro()).toBe(3)
  })

  /**
   * A ISENCAO, e ela e metade do trabalho.
   *
   * O cliente 56 tem o MESMO CPF quebrado do 64 — e `provider_customer_id`
   * gravado. `garantirPagador` devolve o id existente e o documento nem chega
   * ao gateway: a cobranca dele SAI. Conta-lo faria o vigia acusar uma fatura
   * que o gateway aceita, e alarme que nao corresponde a risco e o que ensina a
   * ignorar os outros doze.
   */
  it('nao conta quem ja tem pagador no gateway, mesmo com documento ruim', async () => {
    clientes.mockReturnValue([
      { id: 56n, cpf_cnpj: CPF_QUE_NAO_FECHA, provider_customer_id: 'cus_000196777914' },
    ])
    faturas.mockReturnValue([{ client_id: 56n }])

    expect(await contarFaturasBloqueadasPeloCadastro()).toBe(0)
  })

  it('conta uma vez por FATURA, e nao por cliente', async () => {
    // Um cliente com documento ruim e tres faturas em aberto sao tres cobrancas
    // que nao saem. Contar clientes esconderia duas.
    faturas.mockReturnValue([{ client_id: 64n }, { client_id: 64n }, { client_id: 64n }])
    clientes.mockReturnValue([{ id: 64n, cpf_cnpj: CPF_QUE_NAO_FECHA, provider_customer_id: null }])

    expect(await contarFaturasBloqueadasPeloCadastro()).toBe(3)
  })

  it('fica em zero quando todo mundo tem documento bom', async () => {
    faturas.mockReturnValue([{ client_id: 15n }, { client_id: 15n }])
    clientes.mockReturnValue([{ id: 15n, cpf_cnpj: CPF_BOM, provider_customer_id: null }])

    expect(await contarFaturasBloqueadasPeloCadastro()).toBe(0)
  })

  it('sem fatura em aberto nao vai ao banco procurar cliente', async () => {
    faturas.mockReturnValue([])
    clientes.mockClear()

    expect(await contarFaturasBloqueadasPeloCadastro()).toBe(0)
    expect(clientes, 'consultou clientes sem ter fatura nenhuma').not.toHaveBeenCalled()
  })

  /**
   * A prova de que a contagem usa o DIGITO VERIFICADOR, e nao so o tamanho.
   *
   * `07795190000101` tem quatorze digitos: uma verificacao que medisse apenas o
   * comprimento o daria por bom e ficaria muda sobre o caso real do cliente 41.
   */
  it('nao se contenta com o tamanho certo', async () => {
    faturas.mockReturnValue([{ client_id: 41n }])
    clientes.mockReturnValue([{ id: 41n, cpf_cnpj: CNPJ_QUE_NAO_FECHA, provider_customer_id: null }])

    expect(
      await contarFaturasBloqueadasPeloCadastro(),
      'aceitou um CNPJ de 14 digitos cujo digito verificador nao fecha'
    ).toBe(1)
  })
})
