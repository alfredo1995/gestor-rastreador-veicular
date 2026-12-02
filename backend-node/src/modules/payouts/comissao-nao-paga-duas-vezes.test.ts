import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'

/**
 * A MESMA COMISSAO NAO SAI DUAS VEZES.
 *
 * Havia dois caminhos de pagamento de comissao que nao se enxergavam:
 *
 *   1. o botao "$" da tela de Vendedores
 *      (`POST /sellers/:id/commissions/pay`), que marcava as pendentes como
 *      pagas;
 *   2. o fechamento do mes, que somava `seller_commissions` **sem olhar o
 *      status** — o comentario no codigo dizia, com todas as letras, "pagas +
 *      pendentes".
 *
 * Em 04/09/2026 as duas foram usadas para a mesma comissao e o vendedor
 * recebeu duas vezes. Em 17/09/2026 os dois caminhos passaram a escrever na
 * mesma coluna, o que resolveu UMA ordem: pagar pelo "$" e depois GERAR o
 * fechamento. A outra ordem continuava aberta — gerar o fechamento primeiro
 * (ele congela `valor_total` e fica `pendente`), clicar no "$", e entao clicar
 * em "Pagar": o "$" nao mexe no fechamento ja gerado, a tela segue dizendo
 * "PENDENTE / R$ x a pagar" e o segundo pagamento sai calado.
 *
 * Em 09/10/2026 a segunda porta deixou de existir. Estes testes cobram as tres
 * metades: a porta fechada continua fechada, o que ja foi pago nao volta a ser
 * apurado, e quitar o fechamento marca as comissoes do periodo.
 */

let api: ApiDeTeste
let tenant: bigint
let sellerId: bigint
const comissoes: bigint[] = []
const fechamentos: bigint[] = []

/** Julho de 2026: periodo fechado, sem colisao com o que o seed gera. */
const PERIODO = '2026-07'
const DENTRO_DO_PERIODO = new Date(2026, 6, 15, 12, 0, 0)
/** Outro mes: o unico de `payouts` impede dois fechamentos do mesmo periodo. */
const PERIODO_2 = '2026-06'
const DENTRO_DO_PERIODO_2 = new Date(2026, 5, 15, 12, 0, 0)

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenant = BigInt(await tenantDeTeste())
  const s = await prisma.sellers.create({
    data: {
      tenant_id: tenant, nome: 'COMISSAO DOBRADA vendedor', status: 'ativo',
      created_at: new Date(), updated_at: new Date(),
    },
    select: { id: true },
  })
  sellerId = s.id
}, 60_000)

afterAll(async () => {
  if (fechamentos.length) await prisma.payouts.deleteMany({ where: { id: { in: fechamentos } } })
  if (comissoes.length) await prisma.seller_commissions.deleteMany({ where: { id: { in: comissoes } } })
  await prisma.sellers.deleteMany({ where: { id: sellerId } })
  await api.encerrar()
})

async function comissao(valor: number, status = 'pendente', quando = DENTRO_DO_PERIODO): Promise<bigint> {
  const c = await prisma.seller_commissions.create({
    data: {
      tenant_id: tenant, seller_id: sellerId, valor, status,
      created_at: quando, updated_at: quando,
    },
    select: { id: true },
  })
  comissoes.push(c.id)
  return c.id
}

/** O que o fechamento apuraria para este vendedor no periodo. */
async function apurado(periodo = PERIODO): Promise<number> {
  const r = await api.get(`/api/payouts/preview?tipo=vendedor&periodo=${periodo}`)
  expect(r.status, r.texto.slice(0, 200)).toBe(200)
  const linhas = (r.json.data?.items ?? []) as Array<Record<string, unknown>>
  const minha = linhas.find((l) => Number(l.pessoa_id) === Number(sellerId))
  return Number(minha?.valor_total ?? 0)
}

const statusDa = async (id: bigint) =>
  (await prisma.seller_commissions.findUniqueOrThrow({ where: { id }, select: { status: true } })).status

describe('so existe uma porta de pagamento', () => {
  it('a rota do botao "$" nao existe mais', async () => {
    const pendente = await comissao(40)

    // A rota vivia aqui ate 09/10/2026. Se ela voltar — por um merge, ou por
    // alguem "restaurando" o botao da tela de Vendedores —, este teste e o que
    // avisa, porque o defeito que ela traz de volta nao aparece em nenhuma
    // tela: o fechamento ja gerado continua dizendo "a pagar".
    const r = await api.post(`/api/sellers/${Number(sellerId)}/commissions/pay`, {})
    expect(r.status, 'a segunda porta de pagamento de comissao voltou').toBe(404)

    // E o mais importante: ela nao mexeu no dado.
    expect(await statusDa(pendente)).toBe('pendente')

    await prisma.seller_commissions.update({
      where: { id: pendente }, data: { status: 'cancelada' },
    })
  })
})

describe('comissao ja paga nao volta ao fechamento', () => {
  it('a apuracao soma so o que esta pendente', async () => {
    const pendente = await comissao(100)
    await comissao(70, 'pago')

    // Ate 17/09/2026 isto somava 170: o dinheiro ja pago era apurado de novo.
    expect(await apurado()).toBe(100)

    // Deixa a apuracao zerada para o proximo describe. Quem fazia isto era o
    // teste do botao "$" — ele pagava TODAS as pendentes de passagem —, e ao
    // remove-lo a limpeza foi junto: o teste seguinte apurava 180 e falhava
    // por heranca, nao por defeito.
    await prisma.seller_commissions.update({
      where: { id: pendente }, data: { status: 'cancelada' },
    })
    expect(await apurado()).toBe(0)
  })
})

describe('fechamento quitado marca as comissoes do periodo', () => {
  it('quitar o fechamento paga as comissoes, e elas nao sao apuradas de novo', async () => {
    const c = await comissao(80)
    expect(await apurado()).toBe(80)

    const criado = await api.post('/api/payouts', {
      tipo: 'vendedor',
      pessoa_id: Number(sellerId),
      pessoa_origem: 'sellers',
      pessoa_nome: 'COMISSAO DOBRADA vendedor',
      periodo: PERIODO,
      valor_total: 80,
    })
    expect(criado.status, criado.texto.slice(0, 200)).toBe(201)
    const id = Number(criado.json.data.id)
    fechamentos.push(BigInt(id))

    const quitado = await api.put(`/api/payouts/${id}`, { status: 'pago', valor_pago: 80 })
    expect(quitado.status, quitado.texto.slice(0, 200)).toBe(200)

    // A outra metade do defeito: sem isto, o mes seguinte apuraria de novo a
    // mesma comissao, e o botao "$" a pagaria uma segunda vez.
    expect(await statusDa(c)).toBe('pago')
    expect(await apurado()).toBe(0)
  })

  it('gerar de novo NAO reescreve o valor de um fechamento ja quitado', async () => {
    // O fechamento de julho foi quitado no teste acima, por R$ 80. Uma
    // comissao que nasca depois, no MESMO mes, e apurada em R$ 25 — e ate
    // 09/10/2026 o "Gerar / Atualizar" trocava o `valor_total` de 80 para 25
    // no fechamento ja pago. O registro do que saiu desaparecia, e quem nao
    // sabe quanto saiu paga de novo.
    const tardia = await comissao(25)
    expect(await apurado()).toBe(25)

    const quitado = fechamentos[0]

    // O `generate` varre o TENANT inteiro: qualquer outro vendedor com
    // comissao pendente em julho ganha um fechamento, e ele nao e nosso para
    // deixar para tras. Anota o que existia antes e recolhe a diferenca.
    const chaveDoPeriodo = { tenant_id: tenant, tipo: 'vendedor', periodo: PERIODO }
    const antesDoGenerate = new Set(
      (await prisma.payouts.findMany({ where: chaveDoPeriodo, select: { id: true } }))
        .map((p) => String(p.id))
    )

    const r = await api.post('/api/payouts/generate', { tipo: 'vendedor', periodo: PERIODO })
    expect(r.status, r.texto.slice(0, 200)).toBe(200)

    for (const p of await prisma.payouts.findMany({ where: chaveDoPeriodo, select: { id: true } })) {
      if (!antesDoGenerate.has(String(p.id))) fechamentos.push(p.id)
    }

    const depois = await prisma.payouts.findUniqueOrThrow({
      where: { id: quitado }, select: { valor_total: true, valor_pago: true, status: true },
    })
    expect(Number(depois.valor_total), 'o valor do fechamento pago foi reescrito').toBe(80)
    expect(Number(depois.valor_pago)).toBe(80)
    expect(depois.status).toBe('pago')

    // E o valor que ficou de fora nao some em silencio: volta na resposta,
    // para a tela mostrar.
    const avisados = (r.json.data?.apos_quitacao ?? []) as Array<Record<string, unknown>>
    const meu = avisados.find((a) => Number(a.payout_id) === Number(quitado))
    expect(meu, 'o valor apurado depois da quitacao nao foi avisado').toBeTruthy()
    expect(Number(meu?.valor_apurado_depois)).toBe(25)

    await prisma.seller_commissions.update({
      where: { id: tardia }, data: { status: 'cancelada' },
    })
  })

  it('fechamento ainda pendente nao marca nada', async () => {
    // Outro periodo: `payouts` tem unico por (empresa, tipo, pessoa, periodo),
    // e um segundo fechamento de julho seria recusado — corretamente.
    const c = await comissao(30, 'pendente', DENTRO_DO_PERIODO_2)
    const criado = await api.post('/api/payouts', {
      tipo: 'vendedor', pessoa_id: Number(sellerId), pessoa_origem: 'sellers',
      pessoa_nome: 'COMISSAO DOBRADA vendedor', periodo: PERIODO_2, valor_total: 30,
    })
    expect(criado.status, criado.texto.slice(0, 200)).toBe(201)
    const id = Number(criado.json.data.id)
    fechamentos.push(BigInt(id))

    await api.put(`/api/payouts/${id}`, { observacao: 'aguardando o dia do pagamento' })

    expect(await statusDa(c)).toBe('pendente')
    expect(await apurado(PERIODO_2)).toBe(30)
  })
})
