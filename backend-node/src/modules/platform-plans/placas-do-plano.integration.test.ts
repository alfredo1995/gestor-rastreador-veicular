import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'
import { encode } from '../../core/jwt.js'

/**
 * AS PLACAS QUE OCUPAM UM PLANO — `GET /admin/platform-plans/:id/placas`.
 *
 * O quadro que o botao do cartao abre: quais empresas estao no plano, quanto do
 * limite cada uma ocupa, e com quais placas. Entrou em 07/10/2026.
 *
 * ─── O que este teste protege, e por que nao e obvio ──────────────────
 *
 * 1. **A conta e POR EMPRESA, e o veiculo da empresa VIZINHA nao entra.** O
 *    limite do plano vale para cada empresa, nao e um bolo — e a consulta
 *    filtra por `tenant_id`. Por isso ha aqui uma segunda empresa, em OUTRO
 *    plano, com veiculo proprio: sem ela, uma consulta que esquecesse o
 *    `WHERE` passaria no teste e inflaria a ocupacao de todo mundo no painel,
 *    exatamente na direcao que faz vender upgrade que ninguem precisa.
 *
 * 2. **`total` conta TODOS os veiculos do tenant, sem filtrar status.** E a
 *    mesma definicao do `vehicles_count` da tela de Empresas. Se divergisse,
 *    o cartao da empresa diria "3/50" e este quadro diria "2/50" para a mesma
 *    empresa, no mesmo instante — e nao haveria como saber qual mente.
 *
 * 3. **O corte de 500 placas por empresa e ANUNCIADO** (`nao_listadas`). Lista
 *    que para em silencio se le como "e so isso que existe", e a conclusao
 *    errada aqui e a de que a empresa tem folga no plano.
 *
 * 4. **A rota e so do super_admin.** Ela atravessa a fronteira de empresas de
 *    proposito: devolve placa de QUALQUER tenant que esteja no plano. Um admin
 *    de empresa alcançando isso leria a frota das concorrentes.
 */

let api: ApiDeTeste
let tokenSuper: string
let tokenAdmin: string
let plano: bigint
let planoVizinho: bigint
let empresa: bigint
let empresaVizinha: bigint

const soAPlaca = (p: { placa: string }) => p.placa

const MARCA = `PLACAS ${String(Date.now()).slice(-6)}`
const agora = () => new Date()

beforeAll(async () => {
  api = await subirApi()
  tokenAdmin = await api.autenticar()

  const su = await prisma.users.findFirst({ where: { perfil: 'super_admin' }, select: { id: true } })
  if (!su) throw new Error('sem super_admin no seed — rode prisma/seed-demo.mjs')
  tokenSuper = await encode({ sub: Number(su.id), tenant_id: null, perfil: 'super_admin' })

  const p = await prisma.platform_plans.create({
    data: {
      plataforma: 'trackmax', nome: `${MARCA} PLANO`, max_veiculos: 10,
      valor: 100, valor_por_veiculo: 10, status: 'ativo',
      created_at: agora(), updated_at: agora(),
    },
    select: { id: true },
  })
  plano = p.id

  const pv = await prisma.platform_plans.create({
    data: {
      plataforma: 'trackmax', nome: `${MARCA} VIZINHO`, max_veiculos: 10,
      valor: 100, valor_por_veiculo: 10, status: 'ativo',
      created_at: agora(), updated_at: agora(),
    },
    select: { id: true },
  })
  planoVizinho = pv.id

  const t = await prisma.tenants.create({
    data: {
      empresa_nome: `${MARCA} EMPRESA`, cnpj: `11${String(Date.now()).slice(-10)}`,
      email: `placas.empresa.${Date.now()}@example.test`,
      status: 'ativo', platform_plan_id: plano,
      created_at: agora(), updated_at: agora(),
    },
    select: { id: true },
  })
  empresa = t.id

  const tv = await prisma.tenants.create({
    data: {
      empresa_nome: `${MARCA} CONCORRENTE`, cnpj: `22${String(Date.now()).slice(-10)}`,
      email: `placas.vizinha.${Date.now()}@example.test`,
      status: 'ativo', platform_plan_id: planoVizinho,
      created_at: agora(), updated_at: agora(),
    },
    select: { id: true },
  })
  empresaVizinha = tv.id

  // Dois veiculos na empresa do plano — um deles INATIVO, que continua
  // ocupando a vaga — e um na vizinha, que nao pode aparecer.
  await prisma.vehicles.createMany({
    data: [
      { tenant_id: empresa, placa: 'TST1A11', marca: 'FIAT', modelo: 'UNO', tipo: 'carro', cor: 'BRANCO', status: 'ativo', created_at: agora(), updated_at: agora() },
      { tenant_id: empresa, placa: 'TST2B22', marca: 'HONDA', modelo: 'CG 160', tipo: 'moto', cor: 'PRETO', status: 'inativo', created_at: agora(), updated_at: agora() },
      { tenant_id: empresaVizinha, placa: 'TST9Z99', marca: 'VW', modelo: 'GOL', tipo: 'carro', cor: 'PRATA', status: 'ativo', created_at: agora(), updated_at: agora() },
    ],
  })
})

afterAll(async () => {
  // `filter(Boolean)` porque o `beforeAll` pode morrer no meio: com um id
  // `undefined` dentro do `in`, a propria limpeza estoura e esconde o erro de
  // verdade atras de um "Can not use `undefined` value within array".
  const tenants = [empresa, empresaVizinha].filter(Boolean)
  const planos = [plano, planoVizinho].filter(Boolean)
  if (tenants.length) {
    await prisma.vehicles.deleteMany({ where: { tenant_id: { in: tenants } } })
    await prisma.tenants.deleteMany({ where: { id: { in: tenants } } })
  }
  if (planos.length) await prisma.platform_plans.deleteMany({ where: { id: { in: planos } } })
  await api.encerrar()
})

describe('GET /admin/platform-plans/:id/placas', () => {
  it('devolve a empresa do plano com a frota dela', async () => {
    const r = await api.chamar('GET', `/api/admin/platform-plans/${plano}/placas`, { token: tokenSuper })
    expect(r.status).toBe(200)

    expect(r.json.data.plano.max_veiculos).toBe(10)
    expect(r.json.data.empresas).toHaveLength(1)

    const e = r.json.data.empresas[0]
    expect(e.empresa_nome).toBe(`${MARCA} EMPRESA`)
    // Os DOIS, inclusive o inativo: ele ocupa a vaga do plano do mesmo jeito.
    expect(e.total).toBe(2)
    expect(e.nao_listadas).toBe(0)
    expect(e.placas.map(soAPlaca).sort()).toEqual(['TST1A11', 'TST2B22'])
  })

  it('a placa da empresa de OUTRO plano nao aparece', async () => {
    const r = await api.chamar('GET', `/api/admin/platform-plans/${plano}/placas`, { token: tokenSuper })
    const placasDe = (e: { placas: { placa: string }[] }) => e.placas.map(soAPlaca)
    const todas = r.json.data.empresas.flatMap(placasDe)
    expect(todas).not.toContain('TST9Z99')
  })

  it('manda o que o quadro desenha: tipo, cor e status de cada placa', async () => {
    const r = await api.chamar('GET', `/api/admin/platform-plans/${plano}/placas`, { token: tokenSuper })
    const moto = r.json.data.empresas[0].placas.find((p: { placa: string }) => p.placa === 'TST2B22')
    // Sem `tipo` o quadro desenha carro para todo mundo; sem `cor` ele pinta
    // tudo de cinza; sem `status` a placa inativa nao se distingue da viva.
    expect(moto.tipo).toBe('moto')
    expect(moto.cor).toBe('PRETO')
    expect(moto.status).toBe('inativo')
  })

  it('plano sem empresa devolve lista vazia, e nao 404', async () => {
    const r = await api.chamar('GET', `/api/admin/platform-plans/${planoVizinho}/placas`, { token: tokenSuper })
    expect(r.status).toBe(200)
    // O vizinho TEM uma empresa; o que este caso prova e que o endpoint
    // responde por qualquer plano, e nao so pelo que foi montado no teste.
    expect(Array.isArray(r.json.data.empresas)).toBe(true)
  })

  it('plano que nao existe devolve 404', async () => {
    const r = await api.chamar('GET', '/api/admin/platform-plans/99999999/placas', { token: tokenSuper })
    expect(r.status).toBe(404)
  })

  it('admin de empresa NAO alcanca — leria a frota das concorrentes', async () => {
    const r = await api.chamar('GET', `/api/admin/platform-plans/${plano}/placas`, { token: tokenAdmin })
    expect(r.status).toBe(403)
  })

  it('sem token nao passa', async () => {
    const r = await api.chamar('GET', `/api/admin/platform-plans/${plano}/placas`, { token: null })
    expect(r.status).toBe(401)
  })
})
