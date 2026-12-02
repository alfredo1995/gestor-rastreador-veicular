import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { itensDa } from '../../test-support/contrato-crud.js'
import { prisma } from '../../config/database.js'

/**
 * Excluir modelo do catalogo padrao.
 *
 * A tela recusava excluir qualquer linha global, e a recusa protegia algo real:
 * `tenant_id IS NULL` e a MESMA linha para todas as empresas, entao um DELETE
 * tiraria o modelo de quem nem soube que alguem clicou.
 *
 * A exclusao passou a significar "tirar da minha lista". O que estes testes
 * garantem e justamente o par: some para quem pediu, permanece para o resto.
 * Sem o segundo, a funcionalidade nova vira perda de dado de outra empresa —
 * e num SaaS isso nao aparece em desenvolvimento, so em producao.
 */
describe('modelos de rastreador — exclusao', () => {
  let api: ApiDeTeste
  let tenantId: number
  let modeloGlobalId: bigint
  let modeloProprioId: bigint
  const criados: bigint[] = []

  beforeAll(async () => {
    api = await subirApi()
    await api.autenticar()
    tenantId = await tenantDeTeste()

    const agora = new Date()
    const global = await prisma.device_models.create({
      data: { tenant_id: null, nome: `ZZ-GLOBAL-${Date.now()}`, status: 'ativo', created_at: agora, updated_at: agora },
    })
    modeloGlobalId = global.id
    criados.push(global.id)

    const proprio = await prisma.device_models.create({
      data: { tenant_id: BigInt(tenantId), nome: `ZZ-PROPRIO-${Date.now()}`, status: 'ativo', created_at: agora, updated_at: agora },
    })
    modeloProprioId = proprio.id
    criados.push(proprio.id)
  })

  afterAll(async () => {
    await prisma.device_models_ocultos.deleteMany({ where: { device_model_id: { in: criados } } })
    await prisma.device_models.deleteMany({ where: { id: { in: criados } } })
    await api.encerrar()
  })

  async function idsListados(): Promise<string[]> {
    const r = await api.get('/api/device-models?per_page=500')
    expect(r.status).toBe(200)
    return (itensDa(r.json) as Array<{ id: unknown }>).map((m) => String(m.id))
  }

  it('modelo do catalogo padrao pode ser excluido — antes a tela recusava', async () => {
    expect(await idsListados()).toContain(String(modeloGlobalId))

    const r = await api.delete(`/api/device-models/${modeloGlobalId}`)
    expect(r.status).toBe(200)
    // A mensagem precisa dizer que foi so desta lista: "removido" puro faria
    // acreditar que apagou o catalogo de todo mundo.
    expect(String(r.json.message)).toMatch(/sua lista/i)
  })

  it('e some da lista de quem excluiu', async () => {
    expect(await idsListados()).not.toContain(String(modeloGlobalId))
  })

  it('mas continua no banco, porque serve as outras empresas', async () => {
    const aindaExiste = await prisma.device_models.findUnique({ where: { id: modeloGlobalId } })
    expect(aindaExiste).not.toBeNull()
    expect(aindaExiste?.tenant_id).toBeNull()
  })

  it('e a outra empresa continua enxergando o modelo', async () => {
    // Vale pelo escopo, sem subir uma segunda sessao: o que esconde e uma
    // linha em device_models_ocultos com o tenant de quem excluiu. Se ela
    // tivesse o tenant errado — ou nao tivesse tenant — esconderia de todos.
    const ocultos = await prisma.device_models_ocultos.findMany({
      where: { device_model_id: modeloGlobalId },
    })
    expect(ocultos).toHaveLength(1)
    expect(String(ocultos[0].tenant_id)).toBe(String(tenantId))
  })

  it('excluir de novo nao estoura no indice unico', async () => {
    const r = await api.delete(`/api/device-models/${modeloGlobalId}`)
    expect(r.status).toBe(200)
    const ocultos = await prisma.device_models_ocultos.count({
      where: { device_model_id: modeloGlobalId },
    })
    expect(ocultos).toBe(1)
  })

  it('os cartoes contadores acompanham: o oculto nao e contado', async () => {
    // O defeito simetrico do que ja existia nesta tela: se o modelo sumisse so
    // da tabela, o cartao continuaria contando o que ninguem ve.
    const r = await api.get('/api/device-models?per_page=500')
    expect(r.json.meta.counts.todos).toBe((itensDa(r.json) as unknown[]).length)
  })

  it('modelo proprio da empresa e apagado de verdade, nao escondido', async () => {
    const r = await api.delete(`/api/device-models/${modeloProprioId}`)
    expect(r.status).toBe(200)
    expect(String(r.json.message)).not.toMatch(/sua lista/i)

    const sumiu = await prisma.device_models.findUnique({ where: { id: modeloProprioId } })
    expect(sumiu).toBeNull()
  })

  it('editar modelo do catalogo padrao continua recusado', async () => {
    // A trava de EDICAO nao caiu junto: editar mudaria o modelo para todas as
    // empresas, e isso nao tem versao "so na minha lista".
    const r = await api.put(`/api/device-models/${modeloGlobalId}`, { nome: 'NAO DEVE GRAVAR' })
    expect(r.status).toBe(403)
  })
})
