import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { itensDa } from '../../test-support/contrato-crud.js'
import { chaveDoGrupo, GRUPO_VAZIO, type Grupo } from '../../core/facetas.js'
import { prisma } from '../../config/database.js'

/**
 * Esta tela mistura duas fontes: os modelos da empresa e o catalogo global
 * (`tenant_id IS NULL`), que serve a todas. Foi ai que os cartoes contadores
 * quebraram — contavam so a empresa enquanto a tabela listava as duas, e a
 * tela mostrava "TODOS 0" com doze linhas logo abaixo.
 *
 * Entao o que se verifica aqui e sempre a mesma promessa: o numero que o
 * cartao ou o seletor exibe tem de ser o numero de linhas que a listagem
 * devolve ao escolher aquela opcao.
 */

type Facetas = { fabricantes: Grupo[]; protocolos: Grupo[]; tipos: Grupo[] }
const TEXTO_LIVRE = ['fabricante', 'protocolo'] as const

const listaDe = (f: Facetas, campo: 'fabricante' | 'protocolo') =>
  campo === 'fabricante' ? f.fabricantes : f.protocolos

describe('modelos de rastreador — filtros e contadores', () => {
  let api: ApiDeTeste
  let tenantId: number

  beforeAll(async () => {
    api = await subirApi()
    await api.autenticar()
    tenantId = await tenantDeTeste()
  })
  afterAll(() => api.encerrar())

  async function facets(query = ''): Promise<Facetas> {
    const r = await api.get(`/api/device-models/facets${query}`)
    expect(r.status).toBe(200)
    return r.json.data
  }

  async function listar(query = ''): Promise<{ itens: Array<Record<string, unknown>>; meta: any }> {
    const r = await api.get(`/api/device-models${query}`)
    expect(r.status).toBe(200)
    return { itens: itensDa(r.json) as Array<Record<string, unknown>>, meta: r.json.meta }
  }

  it('responde as opcoes dos tres seletores', async () => {
    const f = await facets()
    for (const campo of ['fabricantes', 'protocolos', 'tipos'] as const) {
      expect(Array.isArray(f[campo]), campo).toBe(true)
    }
  })

  it('o cartao "Todos" conta o que a tabela lista, e nao so o da empresa', async () => {
    // O bug que motivou o teste: a lista traz tenant + catalogo global, os
    // contadores traziam so o tenant, e os cartoes ficavam em zero.
    const { itens, meta } = await listar()
    expect(meta.counts.todos).toBe(itens.length)
    expect(meta.typeCounts.todos).toBe(itens.length)
    expect(meta.techCounts.todos).toBe(itens.length)
  })

  it('inclui o catalogo global no que conta', async () => {
    const globais = await prisma.device_models.count({ where: { tenant_id: null } })
    if (!globais) return
    const { meta } = await listar()
    expect(meta.counts.todos).toBeGreaterThanOrEqual(globais)
  })

  it('as opcoes somam o total listado', async () => {
    // Nenhum modelo pode ficar de fora de todo grupo: o que nao aparece em
    // nenhuma opcao e invisivel para quem so usa o filtro.
    const { itens } = await listar()
    const f = await facets()
    for (const campo of ['fabricantes', 'protocolos', 'tipos'] as const) {
      expect(
        f[campo].reduce((s, g) => s + g.total, 0),
        campo
      ).toBe(itens.length)
    }
  })

  it('filtrar por um grupo devolve exatamente a contagem que ele anunciou', async () => {
    const f = await facets()
    const casos: Array<[string, Grupo[]]> = [
      ['fabricante', f.fabricantes],
      ['protocolo', f.protocolos],
      ['tipo', f.tipos],
    ]
    for (const [campo, grupos] of casos) {
      for (const g of grupos) {
        const { itens } = await listar(`?${campo}=${encodeURIComponent(g.chave)}`)
        expect(itens.length, `${campo}=${g.rotulo}`).toBe(g.total)
      }
    }
  })

  it('so devolve modelo que pertence mesmo ao grupo escolhido', async () => {
    const f = await facets()
    for (const campo of TEXTO_LIVRE) {
      const alvo = listaDe(f, campo).find((g) => g.chave !== GRUPO_VAZIO && g.total > 0)
      if (!alvo) continue
      const { itens } = await listar(`?${campo}=${encodeURIComponent(alvo.chave)}`)
      expect(itens.length, campo).toBeGreaterThan(0)
      for (const m of itens) {
        expect(chaveDoGrupo(m[campo]), `${campo}=${m[campo]}`).toBe(alvo.chave)
      }
    }
  })

  it('o grupo dos sem valor traz so os sem valor', async () => {
    const f = await facets()
    for (const campo of TEXTO_LIVRE) {
      const vazio = listaDe(f, campo).find((g) => g.chave === GRUPO_VAZIO)
      if (!vazio) continue
      const { itens } = await listar(`?${campo}=${GRUPO_VAZIO}`)
      expect(itens.length, campo).toBe(vazio.total)
      for (const m of itens) expect(chaveDoGrupo(m[campo]), campo).toBe('')
    }
  })

  it('combina os seletores em vez de um anular o outro', async () => {
    const f = await facets()
    const fab = f.fabricantes.find((g) => g.chave !== GRUPO_VAZIO)
    if (!fab) return

    const dentro = await facets(`?fabricante=${encodeURIComponent(fab.chave)}`)
    expect(dentro.protocolos.reduce((s, g) => s + g.total, 0)).toBe(fab.total)

    const proto = dentro.protocolos[0]
    if (!proto) return
    const { itens } = await listar(
      `?fabricante=${encodeURIComponent(fab.chave)}&protocolo=${encodeURIComponent(proto.chave)}`
    )
    expect(itens.length).toBe(proto.total)
    for (const m of itens) expect(chaveDoGrupo(m.fabricante)).toBe(fab.chave)
  })

  it('a lista de fabricantes nao encolhe ao escolher um fabricante', async () => {
    // Sem isto o seletor viraria uma armadilha: escolhido um valor, os demais
    // sumiriam e nao haveria como trocar sem limpar o filtro.
    const todos = await facets()
    const fab = todos.fabricantes.find((g) => g.chave !== GRUPO_VAZIO)
    if (!fab) return
    const depois = await facets(`?fabricante=${encodeURIComponent(fab.chave)}`)
    expect(depois.fabricantes.map((g) => g.chave).sort()).toEqual(
      todos.fabricantes.map((g) => g.chave).sort()
    )
  })

  it('grupo inexistente devolve vazio, e nao a lista inteira', async () => {
    for (const campo of TEXTO_LIVRE) {
      const { itens } = await listar(`?${campo}=NAOEXISTEESTEGRUPO123`)
      expect(itens, campo).toHaveLength(0)
    }
  })

  it('o seletor de tipo fala a mesma lingua dos cartoes contadores', async () => {
    const { meta } = await listar()
    const f = await facets()
    for (const g of f.tipos) {
      if (g.chave === GRUPO_VAZIO || !(g.chave in meta.typeCounts)) continue
      expect(meta.typeCounts[g.chave], g.chave).toBe(g.total)
    }
  })

  it('sincronizar em empresa no modo manual explica o motivo, e nao estoura', async () => {
    // Sem integracao configurada nao ha de onde ler; a resposta precisa dizer
    // isso, porque "erro interno" mandaria o operador procurar defeito onde
    // nao ha.
    const tenant = await prisma.tenants.findUnique({ where: { id: BigInt(tenantId) } })
    if (tenant?.modo_operacao === 'api') return
    const r = await api.post('/api/device-models/sync', {})
    expect(r.status).toBe(422)
    expect(String(r.json.message)).toMatch(/manual/i)
  })
})
