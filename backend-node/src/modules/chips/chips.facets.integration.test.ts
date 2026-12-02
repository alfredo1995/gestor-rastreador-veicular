import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { itensDa } from '../../test-support/contrato-crud.js'
import { chaveDoGrupo, GRUPO_VAZIO, type Grupo } from '../../core/facetas.js'
import { prisma } from '../../config/database.js'

/**
 * O agrupamento em memoria ja tem teste de unidade (devices.facets.test).
 * O que ele nao alcanca e a traducao do grupo em consulta — `AND` de
 * condicoes, `in` com as variantes, ramo do vazio. Ali um erro nao quebra
 * nada: apenas devolve MENOS chips do que a propria contagem prometeu, em
 * silencio.
 *
 * Entao a verificacao aqui e sempre a mesma: o numero que o seletor exibe tem
 * de ser o numero de linhas que a listagem devolve ao escolher aquela opcao.
 */

type Facetas = { operadoras: Grupo[]; fornecedores: Grupo[]; status: Grupo[] }
const TEXTO_LIVRE = ['operadora', 'fornecedor'] as const

const listaDe = (f: Facetas, campo: 'operadora' | 'fornecedor') =>
  campo === 'operadora' ? f.operadoras : f.fornecedores

describe('chips — filtro por operadora, fornecedor e status', () => {
  let api: ApiDeTeste
  let tenantId: number

  beforeAll(async () => {
    api = await subirApi()
    await api.autenticar()
    tenantId = await tenantDeTeste()
  })
  afterAll(() => api.encerrar())

  async function facets(query = ''): Promise<Facetas> {
    const r = await api.get(`/api/chips/facets${query}`)
    expect(r.status).toBe(200)
    return r.json.data
  }

  it('responde as opcoes dos tres seletores', async () => {
    const f = await facets()
    for (const campo of ['operadoras', 'fornecedores', 'status'] as const) {
      expect(Array.isArray(f[campo]), campo).toBe(true)
    }
  })

  it('as opcoes somam o total de chips do tenant', async () => {
    // Nenhum chip pode ficar de fora de todo grupo: o que nao aparece em
    // nenhuma opcao e invisivel para quem so usa o filtro.
    const noBanco = await prisma.chips.count({ where: { tenant_id: BigInt(tenantId) } })
    const f = await facets()
    for (const campo of ['operadoras', 'fornecedores', 'status'] as const) {
      expect(
        f[campo].reduce((s, g) => s + g.total, 0),
        campo
      ).toBe(noBanco)
    }
  })

  it('filtrar por um grupo devolve exatamente a contagem que ele anunciou', async () => {
    const f = await facets()
    const casos: Array<[string, Grupo[]]> = [
      ['operadora', f.operadoras],
      ['fornecedor', f.fornecedores],
      ['status', f.status],
    ]
    for (const [campo, grupos] of casos) {
      for (const g of grupos) {
        const r = await api.get(`/api/chips?${campo}=${encodeURIComponent(g.chave)}&per_page=1`)
        expect(r.status, `${campo}=${g.chave}`).toBe(200)
        expect(r.json.meta?.total, `${campo}=${g.rotulo}`).toBe(g.total)
      }
    }
  })

  it('so devolve chip que pertence mesmo ao grupo escolhido', async () => {
    const f = await facets()
    for (const campo of TEXTO_LIVRE) {
      const alvo = listaDe(f, campo).find((g) => g.chave !== GRUPO_VAZIO && g.total > 0)
      if (!alvo) continue
      const r = await api.get(`/api/chips?${campo}=${encodeURIComponent(alvo.chave)}&per_page=100`)
      const itens = itensDa(r.json) as Array<Record<string, string | null>>
      expect(itens.length, campo).toBeGreaterThan(0)
      for (const c of itens) {
        expect(chaveDoGrupo(c[campo]), `${campo}=${c[campo]}`).toBe(alvo.chave)
      }
    }
  })

  it('junta as grafias do mesmo nome num grupo so', async () => {
    // TRACK MAX e TRACKMAX sao o mesmo fornecedor digitado de dois jeitos.
    // Sem isto o filtro esconderia parte dos chips sem avisar — que e pior do
    // que nao ter filtro, porque parece uma resposta.
    const f = await facets()
    const comVariantes = [...f.operadoras, ...f.fornecedores].find((g) => g.variantes.length > 1)
    if (!comVariantes) return
    for (const grafia of comVariantes.variantes) {
      expect(chaveDoGrupo(grafia), grafia).toBe(comVariantes.chave)
    }
  })

  it('o grupo dos sem valor traz so os sem valor', async () => {
    const f = await facets()
    for (const campo of TEXTO_LIVRE) {
      const vazio = listaDe(f, campo).find((g) => g.chave === GRUPO_VAZIO)
      if (!vazio) continue
      const r = await api.get(`/api/chips?${campo}=${GRUPO_VAZIO}&per_page=100`)
      expect(r.json.meta?.total, campo).toBe(vazio.total)
      for (const c of itensDa(r.json) as Array<Record<string, string | null>>) {
        expect(chaveDoGrupo(c[campo]), campo).toBe('')
      }
    }
  })

  it('combina os seletores em vez de um anular o outro', async () => {
    const f = await facets()
    const op = f.operadoras.find((g) => g.chave !== GRUPO_VAZIO)
    if (!op) return

    // Fornecedores JA no recorte da operadora escolhida: e o que a tela mostra
    // depois de escolher a operadora.
    const dentro = await facets(`?operadora=${encodeURIComponent(op.chave)}`)
    expect(dentro.fornecedores.reduce((s, g) => s + g.total, 0)).toBe(op.total)

    const forn = dentro.fornecedores[0]
    if (!forn) return
    const r = await api.get(
      `/api/chips?operadora=${encodeURIComponent(op.chave)}&fornecedor=${encodeURIComponent(forn.chave)}&per_page=100`
    )
    expect(r.json.meta?.total).toBe(forn.total)
    for (const c of itensDa(r.json) as Array<Record<string, string | null>>) {
      expect(chaveDoGrupo(c.operadora)).toBe(op.chave)
      expect(chaveDoGrupo(c.fornecedor)).toBe(forn.chave)
    }
  })

  it('a lista de operadoras nao encolhe ao escolher uma operadora', async () => {
    // Sem isto o seletor viraria uma armadilha: escolhido um valor, os demais
    // sumiriam da lista e nao haveria como trocar sem limpar o filtro.
    const todos = await facets()
    const op = todos.operadoras.find((g) => g.chave !== GRUPO_VAZIO)
    if (!op) return
    const depois = await facets(`?operadora=${encodeURIComponent(op.chave)}`)
    expect(depois.operadoras.map((g) => g.chave).sort()).toEqual(
      todos.operadoras.map((g) => g.chave).sort()
    )
  })

  it('o seletor de status fala a mesma lingua dos cartoes contadores', async () => {
    // Os dois escrevem o parametro `status`. Se a chave do seletor nao fosse o
    // valor do banco, escolher pelo cartao e escolher pela lista dariam
    // recortes diferentes com o mesmo nome na tela.
    const r = await api.get('/api/chips?per_page=1')
    const counts = r.json.meta?.counts as Record<string, number> | undefined
    if (!counts) return
    const f = await facets()
    for (const g of f.status) {
      if (g.chave === GRUPO_VAZIO || !(g.chave in counts)) continue
      expect(counts[g.chave], g.chave).toBe(g.total)
    }
  })

  it('grupo inexistente devolve vazio, e nao a lista inteira', async () => {
    for (const campo of [...TEXTO_LIVRE, 'status']) {
      const r = await api.get(`/api/chips?${campo}=NAOEXISTEESTEGRUPO123&per_page=10`)
      expect(r.status, campo).toBe(200)
      expect(r.json.meta?.total, campo).toBe(0)
      expect(itensDa(r.json), campo).toHaveLength(0)
    }
  })

  it('o filtro convive com a busca em vez de substitui-la', async () => {
    const f = await facets()
    const op = f.operadoras.find((g) => g.chave !== GRUPO_VAZIO)
    if (!op) return
    const primeiro = await api.get(`/api/chips?operadora=${encodeURIComponent(op.chave)}&per_page=1`)
    const item = (itensDa(primeiro.json) as Array<{ iccid: string | null }>)[0]
    if (!item?.iccid) return

    const r = await api.get(
      `/api/chips?operadora=${encodeURIComponent(op.chave)}&search=${encodeURIComponent(item.iccid)}&per_page=10`
    )
    expect(r.status).toBe(200)
    const itens = itensDa(r.json) as Array<Record<string, string | null>>
    expect(itens.length).toBeGreaterThan(0)
    for (const c of itens) {
      expect(chaveDoGrupo(c.operadora)).toBe(op.chave)
    }
  })

  it('nao vaza chip de outro tenant para as opcoes', async () => {
    const f = await facets()
    const soma = f.operadoras.reduce((s, g) => s + g.total, 0)
    const doTenant = await prisma.chips.count({ where: { tenant_id: BigInt(tenantId) } })
    const total = await prisma.chips.count()
    expect(soma).toBe(doTenant)
    if (total > doTenant) expect(soma).toBeLessThan(total)
  })
})
