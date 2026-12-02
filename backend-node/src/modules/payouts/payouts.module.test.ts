import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { criarTenantVizinho, removerTenantVizinho, type TenantVizinho } from '../../test-support/dois-tenants.js'
import { itensDa } from '../../test-support/contrato-crud.js'
import { prisma } from '../../config/database.js'

/**
 * Fechamentos (payouts) — repasse de comissao a vendedores e tecnicos.
 *
 * Modulo que movimenta dinheiro e ate aqui nao tinha teste, com a rota de
 * atualizacao em complexidade 26 — a segunda mais complexa do sistema. O que
 * da prejuizo aqui: valor pago maior que o devido, fechamento de outra empresa
 * alterado, ou geracao duplicada no mesmo periodo criando repasse em dobro.
 */

let api: ApiDeTeste
let tenantA: bigint
let vizinho: TenantVizinho
const criados: bigint[] = []

const PERIODO = '2026-07'

/**
 * A tabela tem UNIQUE em (tenant_id, tipo, pessoa_id, periodo) — a trava que
 * impede pagar a mesma pessoa duas vezes pelo mesmo mes. Cada caso usa uma
 * pessoa propria para nao esbarrar nela.
 *
 * ─── A pessoa e um VENDEDOR DE VERDADE, e nao um numero ───────────────
 *
 * Isto era `pessoa_id: ++proximaPessoa` — 9001, 9002, 9003 —, ids que nao
 * correspondiam a vendedor nenhum. A fixture codificava um estado que o
 * sistema nao deve permitir: uma ordem de PAGAMENTO em nome de alguem que nao
 * existe.
 *
 * Passou a reprovar em 10/09/2026, quando `exigirPessoaDoFechamento` passou a
 * conferir o dono — `payouts.pessoa_id` e polimorfico e nao tem chave
 * estrangeira que o proteja, entao a unica defesa e no codigo. Corrigida a
 * PREPARACAO, e nao a regra: o que estes testes afirmam (nasce pendente, aceita
 * parcial, recusa duplicado) nao depende de a pessoa ser ficticia.
 */
let vendedoresDaFixture: bigint[] = []
async function pessoaDeTeste(): Promise<number> {
  const v = await prisma.sellers.create({
    data: {
      tenant_id: BigInt(tenantA),
      nome: 'VENDEDOR DE FECHAMENTO ' + vendedoresDaFixture.length,
      status: 'ativo',
      created_at: new Date(),
      updated_at: new Date(),
    },
    select: { id: true },
  })
  vendedoresDaFixture.push(v.id)
  return Number(v.id)
}

async function criarFechamento(valor = 500, periodo = PERIODO): Promise<number> {
  const r = await api.post('/api/payouts', {
    tipo: 'vendedor',
    pessoa_id: await pessoaDeTeste(),
    pessoa_origem: 'sellers',
    pessoa_nome: 'Teste de Fechamento',
    periodo,
    valor_total: valor,
  })
  expect(r.status, `criar devolveu ${r.status}: ${JSON.stringify(r.json)?.slice(0, 200)}`).toBe(201)
  const id = r.json.data.id ?? r.json.data.payout_id
  criados.push(BigInt(id))
  return Number(id)
}

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantA = BigInt(await tenantDeTeste())
  vizinho = await criarTenantVizinho()
})

afterAll(async () => {
  if (criados.length) await prisma.payouts.deleteMany({ where: { id: { in: criados } } })
  await prisma.payouts.deleteMany({ where: { pessoa_nome: 'Teste de Fechamento' } })
  // Os vendedores da fixture saem DEPOIS dos fechamentos: a ordem importa
  // porque o fechamento aponta para eles.
  if (vendedoresDaFixture.length) {
    await prisma.sellers.deleteMany({ where: { id: { in: vendedoresDaFixture } } })
  }
  await removerTenantVizinho(vizinho)
  await api.encerrar()
})

describe('fechamentos — listagem e criacao', () => {
  it('lista fechamentos do tenant', async () => {
    const r = await api.get(`/api/payouts?tipo=vendedor&periodo=${PERIODO}`)
    expect(r.status).toBe(200)
    expect(r.json.success).toBe(true)
  })

  it('nasce como pendente e com nada pago', async () => {
    const id = await criarFechamento(750)
    const p = await prisma.payouts.findUnique({ where: { id: BigInt(id) } })
    expect(p!.status).toBe('pendente')
    expect(Number(p!.valor_pago)).toBe(0)
    expect(Number(p!.valor_total)).toBe(750)
    expect(Number(p!.tenant_id)).toBe(Number(tenantA))
  })

  it('recusa periodo em formato invalido', async () => {
    const r = await api.post('/api/payouts', {
      tipo: 'vendedor', pessoa_id: 1, pessoa_nome: 'X',
      periodo: 'julho/2026', valor_total: 100,
    })
    expect(r.status).toBeGreaterThanOrEqual(400)
    expect(r.json.success).toBe(false)
  })

  it('recusa tipo fora de vendedor/tecnico', async () => {
    const r = await api.post('/api/payouts', {
      tipo: 'diretor', pessoa_id: 1, pessoa_nome: 'X',
      periodo: PERIODO, valor_total: 100,
    })
    expect(r.status).toBeGreaterThanOrEqual(400)
  })

  it('recusa fechamento duplicado com mensagem clara, nao com erro interno', async () => {
    // A trava de banco impede pagar a mesma pessoa duas vezes pelo mesmo mes.
    // O usuario precisa entender o motivo — antes via "Erro interno do servidor".
    const pessoa = await pessoaDeTeste()
    const corpo = {
      tipo: 'vendedor', pessoa_id: pessoa, pessoa_origem: 'sellers',
      pessoa_nome: 'Teste de Fechamento', periodo: PERIODO, valor_total: 300,
    }
    const primeiro = await api.post('/api/payouts', corpo)
    expect(primeiro.status).toBe(201)
    criados.push(BigInt(primeiro.json.data.id))

    const repetido = await api.post('/api/payouts', corpo)
    expect(repetido.status, 'duplicata deveria dar conflito, nao erro interno').toBe(409)
    expect(repetido.json.message).toMatch(/j[áa] existe/i)
  })

  it('a previa nao grava nada', async () => {
    const antes = await prisma.payouts.count({ where: { tenant_id: tenantA } })
    const r = await api.get(`/api/payouts/preview?tipo=vendedor&periodo=${PERIODO}`)
    expect(r.status).toBe(200)
    const depois = await prisma.payouts.count({ where: { tenant_id: tenantA } })
    expect(depois, 'preview criou registro').toBe(antes)
  })

  it('exige autenticacao', async () => {
    const r = await api.get('/api/payouts', { token: null })
    expect(r.status).toBe(401)
  })
})

describe('fechamentos — atualizacao (a rota de CC 26)', () => {
  it('registra pagamento e muda o status', async () => {
    const id = await criarFechamento(1000)
    const r = await api.put(`/api/payouts/${id}`, {
      valor_pago: 1000, status: 'pago', forma_pagamento: 'pix',
    })
    expect(r.status).toBe(200)

    const p = await prisma.payouts.findUnique({ where: { id: BigInt(id) } })
    expect(p!.status).toBe('pago')
    expect(Number(p!.valor_pago)).toBe(1000)
  })

  it('aceita pagamento parcial', async () => {
    const id = await criarFechamento(1000)
    const r = await api.put(`/api/payouts/${id}`, { valor_pago: 400, status: 'parcial' })
    expect(r.status).toBe(200)

    const p = await prisma.payouts.findUnique({ where: { id: BigInt(id) } })
    expect(Number(p!.valor_pago)).toBe(400)
    expect(Number(p!.valor_total)).toBe(1000)
  })

  it('recusa status fora do conjunto permitido', async () => {
    const id = await criarFechamento()
    const r = await api.put(`/api/payouts/${id}`, { status: 'quitado' })
    expect(r.status).toBeGreaterThanOrEqual(400)
  })

  it('404 para fechamento inexistente', async () => {
    const r = await api.put('/api/payouts/99999999', { status: 'pago' })
    expect(r.status).toBe(404)
  })
})

describe('fechamentos — isolamento entre empresas', () => {
  it('a listagem nao traz fechamento de outra empresa', async () => {
    const doVizinho = await prisma.payouts.create({
      data: {
        tenant_id: vizinho.tenantId, tipo: 'vendedor', pessoa_id: BigInt(1),
        pessoa_nome: 'Do vizinho', periodo: PERIODO, valor_total: 999,
        status: 'pendente', ciclo: 'mensal',
        created_at: new Date(), updated_at: new Date(),
      },
    })

    const r = await api.get(`/api/payouts?tipo=vendedor&periodo=${PERIODO}`)
    const ids = itensDa(r.json).map((p: any) => String(p?.id))
    expect(ids).not.toContain(String(doVizinho.id))

    await prisma.payouts.delete({ where: { id: doVizinho.id } })
  })

  it('nao altera fechamento de outra empresa', async () => {
    const doVizinho = await prisma.payouts.create({
      data: {
        tenant_id: vizinho.tenantId, tipo: 'vendedor', pessoa_id: BigInt(1),
        pessoa_nome: 'Intocavel', periodo: PERIODO, valor_total: 999,
        status: 'pendente', ciclo: 'mensal',
        created_at: new Date(), updated_at: new Date(),
      },
    })

    const r = await api.put(`/api/payouts/${doVizinho.id}`, { status: 'pago', valor_pago: 999 })
    expect([403, 404], `PUT cruzado devolveu ${r.status}`).toContain(r.status)

    // O que realmente importa: o registro do vizinho segue intacto.
    const depois = await prisma.payouts.findUnique({ where: { id: doVizinho.id } })
    expect(depois!.status, 'fechamento de outra empresa foi marcado como pago').toBe('pendente')
    expect(Number(depois!.valor_pago)).toBe(0)

    await prisma.payouts.delete({ where: { id: doVizinho.id } })
  })

  it('nao apaga fechamento de outra empresa', async () => {
    const doVizinho = await prisma.payouts.create({
      data: {
        tenant_id: vizinho.tenantId, tipo: 'tecnico', pessoa_id: BigInt(1),
        pessoa_nome: 'Nao apagar', periodo: PERIODO, valor_total: 50,
        status: 'pendente', ciclo: 'mensal',
        created_at: new Date(), updated_at: new Date(),
      },
    })

    const r = await api.delete(`/api/payouts/${doVizinho.id}`)
    // O filtro por tenant sempre protegeu o dado. O que mudou e a resposta:
    // antes devolvia 200 "Fechamento removido" sem ter removido nada, e a
    // tela dava baixa de um registro que continuava existindo.
    expect(r.status, `DELETE cruzado devolveu ${r.status}`).toBe(404)

    const aindaExiste = await prisma.payouts.findUnique({ where: { id: doVizinho.id } })
    expect(aindaExiste, 'fechamento de outra empresa foi apagado').not.toBeNull()

    await prisma.payouts.delete({ where: { id: doVizinho.id } })
  })

  it('remover fechamento inexistente devolve 404, nao sucesso', async () => {
    const r = await api.delete('/api/payouts/99999999')
    expect(r.status).toBe(404)
  })
})
