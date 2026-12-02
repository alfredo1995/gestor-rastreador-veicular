/**
 * O DOCUMENTO ERRADO E RECUSADO NA PORTA, E NAO MESES DEPOIS PELO GATEWAY.
 *
 * ─── O defeito ────────────────────────────────────────────────────────
 *
 * Ate 31/08/2026 o cadastro declarava `cpf_cnpj: z.string().max(20)` — qualquer
 * texto. Dois clientes reais da empresa 2 entraram assim (`28643674880` e
 * `07795190000101`, digito verificador errado nos dois) e so foram recusados
 * meses depois, pelo Asaas, na hora de criar o pagador — recusa permanente, que
 * nenhuma retentativa conserta.
 *
 * ─── Por que este arquivo passa pela ROTA ─────────────────────────────
 *
 * `core/documento.test.ts` ja prova a aritmetica do digito verificador. Isso
 * nao prova que ela esta LIGADA no cadastro — e foi exatamente essa a licao da
 * v6.8.34, quando 17 testes verdes cobriam um modulo cujas cinco rotas
 * respondiam 403 para todo mundo. O que o usuario abre e a rota.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'

const marca = `DOC${Date.now().toString().slice(-8)}`

/** Os dois documentos reais que travaram a cobranca. Clientes 64 e 41. */
const CPF_QUE_NAO_FECHA = '28643674880'
const CNPJ_QUE_NAO_FECHA = '07795190000101'
const CPF_BOM = '529.982.247-25'

describe('cadastro de cliente · CPF/CNPJ', () => {
  let api: ApiDeTeste
  const criados: bigint[] = []

  beforeAll(async () => {
    api = await subirApi()
    await api.autenticar()
  })

  afterAll(async () => {
    if (criados.length) await prisma.clients.deleteMany({ where: { id: { in: criados } } })
    api.encerrar()
  })

  async function criar(cpf_cnpj: unknown, sufixo: string) {
    const r = await api.post('/api/clients', { nome: `${marca} ${sufixo}`, cpf_cnpj })
    const id = (r.json as { data?: { id?: number | string } })?.data?.id
    if (id) criados.push(BigInt(id))
    return r
  }

  it('recusa o CPF real cujo digito verificador nao fecha', async () => {
    const r = await criar(CPF_QUE_NAO_FECHA, 'CPF RUIM')
    expect(r.status, 'o cadastro aceitou o CPF que o gateway recusa').toBe(422)
    expect(JSON.stringify(r.json)).toMatch(/CPF/i)
  })

  it('recusa o CNPJ real cujo digito verificador nao fecha', async () => {
    const r = await criar(CNPJ_QUE_NAO_FECHA, 'CNPJ RUIM')
    expect(r.status, 'o cadastro aceitou o CNPJ que o gateway recusa').toBe(422)
    expect(JSON.stringify(r.json)).toMatch(/CNPJ/i)
  })

  it('recusa documento de tamanho impossivel', async () => {
    expect((await criar('12345', 'CURTO')).status).toBe(422)
  })

  /**
   * VAZIO PASSA, E ISSO E DECISAO.
   *
   * Seis dos oito clientes cujo documento impedia a cobranca tinham o campo em
   * BRANCO, e a sincronizacao traz cliente da plataforma sem documento. Exigir
   * o campo faria uma edicao de telefone ser recusada por causa de um dado que
   * ninguem tem a mao — trocaria um problema de cobranca por um de cadastro.
   */
  it('aceita o campo vazio, nulo e ausente', async () => {
    expect((await criar('', 'VAZIO')).status, 'recusou string vazia').toBe(201)
    expect((await criar(null, 'NULO')).status, 'recusou nulo').toBe(201)

    const r = await api.post('/api/clients', { nome: `${marca} SEM CAMPO` })
    const id = (r.json as { data?: { id?: number | string } })?.data?.id
    if (id) criados.push(BigInt(id))
    expect(r.status, 'recusou payload sem o campo').toBe(201)
  })

  it('aceita documento bom, com e sem pontuacao', async () => {
    expect((await criar(CPF_BOM, 'CPF BOM')).status).toBe(201)
    expect((await criar('11222333000181', 'CNPJ BOM')).status).toBe(201)
  })

  /**
   * A EDICAO TAMBEM, e nao so a criacao.
   *
   * `updateSchema` deriva de `createSchema` por `.partial()`, entao herda a
   * conferencia — mas herdar por construcao e uma coisa, e continuar herdando
   * depois de alguem reescrever o schema e outra. O PUT e por onde o documento
   * de um cliente ja cadastrado seria estragado.
   */
  it('recusa o documento errado tambem na edicao', async () => {
    // Nasce SEM documento de proposito. Criar com um CPF valido esbarraria no
    // indice unico por empresa da v6.8.20 contra o cliente do teste anterior —
    // a suite acusaria duplicidade e nao a regra que este teste afirma.
    const novo = await criar(null, 'PARA EDITAR')
    const id = (novo.json as { data: { id: number } }).data.id

    // Um invalido DIFERENTE dos usados acima, e nao o mesmo.
    //
    // Exercitando este arquivo contra o defeito replantado, ele passou pelo
    // motivo ERRADO: sem validacao os testes anteriores gravam
    // `28643674880`, e o PUT do mesmo numero batia no indice unico por empresa
    // — 422 por duplicidade, que e indistinguivel de 422 pela regra. Teste que
    // fica verde por acidente e teste que nao viu nada.
    const r = await api.put(`/api/clients/${id}`, { cpf_cnpj: '28643674881' })
    expect(r.status, 'o PUT aceitou o documento que o POST recusa').toBe(422)
    expect(JSON.stringify(r.json), 'recusou por outro motivo que nao o documento').toMatch(/CPF/i)
  })
})
