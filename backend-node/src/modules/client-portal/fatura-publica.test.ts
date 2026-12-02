import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'
import { hojeComoDia, somarDias } from '../../core/dates.js'
import { tokenPublicoDaFatura, novoTokenPublico } from '../invoices/token-publico.js'
import { montarVariaveis } from '../dunning/dunning.worker.js'
import { env } from '../../config/env.js'

/**
 * A fatura que o cliente abre pelo link da regua — a quarta rota publica.
 *
 * O que estes testes travam, na ordem em que os defeitos apareceram:
 *
 *   1. O link nao pode carregar o `id` da fatura. Ele e sequencial, e um
 *      endereco adivinhavel para dado financeiro e a falha inteira, nao um
 *      detalhe. Ha teste explicito de que o id NAO abre a pagina.
 *   2. Fatura paga responde 200 dizendo que esta paga — e nao 422. Quem clica
 *      no link antigo depois de pagar nao errou nada.
 *   3. Fatura paga nao devolve PIX nem boleto. Mostrar meio de pagamento a
 *      quem ja pagou e convite a pagar duas vezes.
 *   4. A SIMULACAO da regua nao pode gravar token. `montarVariaveis` roda antes
 *      do `if (!ctx.dryRun)`, entao a versao ingenua criaria porta publica em
 *      toda fatura que a simulacao apenas examinou.
 */

const MARCA = 'TESTE_FATURA_PUBLICA'

let api: ApiDeTeste
let tenantId: bigint
let clienteId: bigint
const criadas: bigint[] = []

async function criarFatura(status: string, valor = 199.9): Promise<bigint> {
  const f = await prisma.invoices.create({
    data: {
      tenant_id: tenantId, client_id: clienteId, valor,
      status, vencimento: somarDias(hojeComoDia(), -3),
      descricao: MARCA,
      qr_code: '00020126BR.GOV.BCB.PIX-TESTE',
      linha_digitavel: '00190500954014481606906809350314337370000000100',
      created_at: new Date(), updated_at: new Date(),
    },
  })
  criadas.push(f.id)
  return f.id
}

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantId = BigInt(await tenantDeTeste())

  const c = await prisma.clients.create({
    data: {
      tenant_id: tenantId, nome: `${MARCA} JOAO DA SILVA SAURO`,
      status: 'ativo', created_at: new Date(), updated_at: new Date(),
    },
  })
  clienteId = c.id
})

afterAll(async () => {
  if (criadas.length) await prisma.invoices.deleteMany({ where: { id: { in: criadas } } })
  if (clienteId) await prisma.clients.deleteMany({ where: { id: clienteId } })
  await prisma.rate_limits.deleteMany({ where: { action: 'pub_fatura' } })
  await api.encerrar()
})

describe('fatura publica', () => {
  it('abre pelo token e mostra valor, vencimento e empresa', async () => {
    const id = await criarFatura('pendente')
    const token = await tokenPublicoDaFatura(id)

    const r = await api.get(`/api/portal/fatura/${token}`, { token: null })
    expect(r.status).toBe(200)

    const d = r.json.data
    expect(d.numero).toBe(Number(id))
    expect(d.valor).toBe(199.9)
    expect(d.paga).toBe(false)
    expect(d.pix_copia_e_cola).toBe('00020126BR.GOV.BCB.PIX-TESTE')
    expect(d.empresa).toBeTruthy()
  })

  /**
   * O defeito original, no formato de teste.
   *
   * Ate 25/08/2026 o link era `/portal/faturas/{id}`. Se algum dia alguem
   * "simplificar" a rota aceitando o id de novo, isto reprova.
   */
  it('NAO abre pelo id sequencial da fatura', async () => {
    const id = await criarFatura('pendente')
    const r = await api.get(`/api/portal/fatura/${id}`, { token: null })
    expect(r.status).not.toBe(200)
  })

  it('recusa token curto demais para ser real, sem ir ao banco', async () => {
    const r = await api.get('/api/portal/fatura/abc', { token: null })
    expect(r.status).toBe(400)
  })

  it('token inexistente responde igual a token malformado, sem vazar dado', async () => {
    const r = await api.get(`/api/portal/fatura/${novoTokenPublico()}`, { token: null })
    expect(r.status).toBe(404)
    expect(r.texto).not.toMatch(/select|from |cpf|cnpj/i)
  })

  it('so o primeiro nome do cliente aparece', async () => {
    const id = await criarFatura('pendente')
    const token = await tokenPublicoDaFatura(id)
    const r = await api.get(`/api/portal/fatura/${token}`, { token: null })

    expect(r.json.data.cliente_nome).toBe(MARCA)
    expect(r.texto).not.toMatch(/SAURO/)
  })

  it('fatura paga responde 200 dizendo que esta paga, e nao erro', async () => {
    const id = await criarFatura('pago')
    const token = await tokenPublicoDaFatura(id)

    const r = await api.get(`/api/portal/fatura/${token}`, { token: null })
    expect(r.status).toBe(200)
    expect(r.json.data.paga).toBe(true)
  })

  it('fatura paga nao oferece PIX nem boleto', async () => {
    const id = await criarFatura('pago')
    const token = await tokenPublicoDaFatura(id)

    const r = await api.get(`/api/portal/fatura/${token}`, { token: null })
    expect(r.json.data.pix_copia_e_cola).toBeUndefined()
    expect(r.json.data.linha_digitavel).toBeUndefined()
    // A cobranca existe e o valor continua visivel — o que sumiu e a forma de
    // pagar, nao a informacao.
    expect(r.json.data.valor).toBe(199.9)
  })

  it('o mesmo token vale nas varias cobrancas da mesma fatura', async () => {
    const id = await criarFatura('pendente')
    const primeiro = await tokenPublicoDaFatura(id)
    const segundo = await tokenPublicoDaFatura(id)

    // A regua cobra a mesma fatura varias vezes (aviso, vencimento, atraso).
    // Token novo a cada disparo mataria o link do aviso anterior, e o cliente
    // que guardou a mensagem antiga cairia num "fatura nao encontrada".
    expect(segundo).toBe(primeiro)
  })
})

describe('a simulacao da regua nao abre porta publica', () => {
  it('dry run nao grava token na fatura', async () => {
    const id = await criarFatura('pendente')

    const vars = await montarVariaveis(
      {
        id,
        valor: 199.9,
        vencimento: somarDias(hojeComoDia(), -3),
        client_nome: 'FULANO',
      } as Parameters<typeof montarVariaveis>[0],
      env.APP_URL,
      true
    )

    expect(vars.link).not.toMatch(/portal\/fatura/)

    const depois = await prisma.invoices.findUnique({
      where: { id }, select: { token_publico: true },
    })
    expect(depois?.token_publico, 'simulacao gravou token — deixou de ser simulacao').toBeNull()
  })

  it('execucao de verdade gera o token e o link aponta para a pagina', async () => {
    const id = await criarFatura('pendente')

    const vars = await montarVariaveis(
      {
        id,
        valor: 199.9,
        vencimento: somarDias(hojeComoDia(), -3),
        client_nome: 'FULANO',
      } as Parameters<typeof montarVariaveis>[0],
      env.APP_URL,
      false
    )

    expect(vars.link).toMatch(/\/portal\/fatura\/[0-9a-f]{64}$/)

    const depois = await prisma.invoices.findUnique({
      where: { id }, select: { token_publico: true },
    })
    expect(depois?.token_publico).toBeTruthy()
  })
})
