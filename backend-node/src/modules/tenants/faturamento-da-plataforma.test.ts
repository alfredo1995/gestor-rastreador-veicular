import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, type ApiDeTeste } from '../../test-support/api.js'
import { criarTenantVizinho, removerTenantVizinho, type TenantVizinho } from '../../test-support/dois-tenants.js'
import { prisma } from '../../config/database.js'
import { encode } from '../../core/jwt.js'

/**
 * O DIA DE FATURAMENTO DA PLATAFORMA — e as duas armadilhas que ele traz.
 *
 * Os campos nasceram em 28/09/2026 com a ficha da DRIVE RASTREAMENTO, que
 * trazia "DIA DE FATURAMENTO: 15" e "PRECISA DE NOTA FISCAL: Sim" sem nenhuma
 * coluna correspondente. Duas coisas podem dar errado, e nenhuma das duas
 * aparece como erro na tela:
 *
 *   1. `PUT /admin/tenants/:id` NAO passa por zod — o controller entrega
 *      `req.body` cru ao service. O <select> manda STRING ('15', ou '' quando
 *      ninguem escolheu), e string em coluna Int faz o Prisma estourar 500,
 *      que a tela mostra como "instabilidade" ao salvar QUALQUER campo da
 *      empresa. O 422 educado nao existe nesta rota.
 *
 *   2. O campo parecido `dia_vencimento_padrao` (tenant_parametros, grupo
 *      `cobranca`) e o dia em que a EMPRESA cobra os CLIENTES dela. Escrever
 *      um no lugar do outro mudaria o vencimento das faturas de quem nao
 *      pediu nada — e nada acusaria, porque os dois guardam "15".
 */

let api: ApiDeTeste
let tokenSuper: string
let vizinho: TenantVizinho

beforeAll(async () => {
  api = await subirApi()

  const su = await prisma.users.findFirst({ where: { perfil: 'super_admin' }, select: { id: true } })
  if (!su) throw new Error('sem super_admin no banco — rode o seed')
  tokenSuper = await encode({ sub: Number(su.id), tenant_id: null, perfil: 'super_admin' })

  vizinho = await criarTenantVizinho()
})

afterAll(async () => {
  await removerTenantVizinho(vizinho)
  await api.encerrar()
})

const lerEmpresa = () =>
  prisma.tenants.findUnique({
    where: { id: vizinho.tenantId },
    select: { faturamento_dia: true, faturamento_emite_nota: true },
  })

describe('faturamento da plataforma: o que a tela manda chega inteiro', () => {
  it('a guarda enxerga a empresa antes de afirmar qualquer coisa', async () => {
    // Sem isto, uma empresa inexistente daria o mesmo verde de "nada gravado".
    expect(await lerEmpresa(), 'o vizinho de teste nao existe').not.toBeNull()
  })

  it('o <select> manda texto, e a coluna guarda numero', async () => {
    const r = await api.put(
      `/api/admin/tenants/${vizinho.tenantId}`,
      { faturamento_dia: '15', faturamento_emite_nota: '1' },
      { token: tokenSuper },
    )

    expect(r.status, 'PUT com string recusado — o 500 do Prisma aparece na tela como instabilidade').toBe(200)
    expect(await lerEmpresa()).toEqual({ faturamento_dia: 15, faturamento_emite_nota: 1 })
  })

  it('"nao informado" apaga o combinado, e nao grava zero', async () => {
    // Zero em `faturamento_emite_nota` significa "combinado que NAO emite
    // nota". Quem limpa o campo esta dizendo que nao sabe, o que e outra
    // coisa — e a tela mostraria "Nao" para uma empresa sem combinado nenhum.
    const r = await api.put(
      `/api/admin/tenants/${vizinho.tenantId}`,
      { faturamento_dia: '', faturamento_emite_nota: '' },
      { token: tokenSuper },
    )

    expect(r.status).toBe(200)
    expect(await lerEmpresa()).toEqual({ faturamento_dia: null, faturamento_emite_nota: null })
  })

  it('a empresa volta com os campos, senao a tela reabre vazia', async () => {
    await api.put(
      `/api/admin/tenants/${vizinho.tenantId}`,
      { faturamento_dia: 20, faturamento_emite_nota: 0 },
      { token: tokenSuper },
    )

    const r = await api.get(`/api/admin/tenants/${vizinho.tenantId}`, { token: tokenSuper })
    expect(r.status).toBe(200)
    // `faturamento_emite_nota` e ZERO aqui — comparar por verdade/falsidade
    // faria o campo "combinado que nao emite" parecer "nao informado".
    expect(r.json.data.faturamento_dia).toBe(20)
    expect(r.json.data.faturamento_emite_nota).toBe(0)
  })
})

describe('faturamento da plataforma nao e o vencimento dos clientes da empresa', () => {
  it('gravar o dia da plataforma nao encosta em tenant_parametros', async () => {
    const antes = await prisma.tenant_parametros.findMany({ where: { tenant_id: vizinho.tenantId } })

    await api.put(
      `/api/admin/tenants/${vizinho.tenantId}`,
      { faturamento_dia: 15 },
      { token: tokenSuper },
    )

    const depois = await prisma.tenant_parametros.findMany({ where: { tenant_id: vizinho.tenantId } })
    expect(
      depois,
      'o dia em que a PLATAFORMA fatura a empresa vazou para os parametros da ' +
      'empresa — e la `dia_vencimento_padrao` e o dia em que ela cobra os ' +
      'CLIENTES dela. Os clientes passariam a vencer noutro dia sem ninguem pedir.',
    ).toEqual(antes)
  })
})
