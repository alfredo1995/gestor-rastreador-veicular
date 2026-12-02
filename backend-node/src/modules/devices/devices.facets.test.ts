import { describe, it, expect } from 'vitest'
import { agruparLinhas, chaveDoGrupo, GRUPO_VAZIO, type LinhaContada } from './devices.service.js'

/**
 * O agrupamento de fabricante e modelo e a peca que pode errar CALADA: se
 * juntar de menos, o filtro esconde aparelho sem avisar; se juntar demais,
 * mistura equipamento diferente. Nos dois casos a tela parece certa.
 *
 * Os casos abaixo sao o parque real de producao em 18/08/2026 — foi ele que
 * motivou o filtro, e e contra ele que a regra precisa valer.
 */

const FABRICANTES_REAIS: LinhaContada[] = [
  { valor: 'TRACKMAX', total: 336 },
  { valor: 'TRACK MAX', total: 36 },
  { valor: null, total: 20 },
  { valor: 'TRACMAX', total: 3 },
  { valor: 'TRACKMAX 4G', total: 2 },
  { valor: 'TRCACKMAX', total: 1 },
  { valor: 'TRACK MAZ', total: 1 },
  { valor: 'TRANCKMAX', total: 1 },
  { valor: '89553202100059315636', total: 1 },
]

const grupoDe = (grupos: ReturnType<typeof agruparLinhas>, rotulo: string) =>
  grupos.find((g) => g.rotulo === rotulo)

const totalDoFabricante = (valor: string | null) =>
  FABRICANTES_REAIS.find((l) => l.valor === valor)?.total ?? 0

const somar = (ns: number[]) => ns.reduce((s, n) => s + n, 0)

describe('chaveDoGrupo', () => {
  it('ignora caixa, espaco, pontuacao e acento', () => {
    const esperada = chaveDoGrupo('TRACKMAX')
    for (const grafia of ['track max', 'Track-Max', ' TRACKMAX ', 'TRÁCKMÁX', 'track.max']) {
      expect(chaveDoGrupo(grafia), grafia).toBe(esperada)
    }
  })

  it('NAO junta grafias que diferem por letra', () => {
    // O limite deliberado da regra: adivinhar que TRACMAX e TRACKMAX seriam a
    // mesma coisa e chute, e chute aqui esconde registro do mesmo jeito.
    expect(chaveDoGrupo('TRACMAX')).not.toBe(chaveDoGrupo('TRACKMAX'))
    expect(chaveDoGrupo('TRACK MAZ')).not.toBe(chaveDoGrupo('TRACK MAX'))
  })

  it('trata nulo, vazio e so-espacos como ausencia de valor', () => {
    for (const v of [null, undefined, '', '   ', '  -  ']) {
      expect(chaveDoGrupo(v)).toBe('')
    }
  })
})

describe('agruparLinhas — parque real', () => {
  const grupos = agruparLinhas(FABRICANTES_REAIS)

  it('junta TRACKMAX e TRACK MAX num grupo so', () => {
    const trackmax = grupoDe(grupos, 'TRACKMAX')
    expect(trackmax).toBeDefined()
    expect(trackmax!.total).toBe(372) // 336 + 36
    expect(trackmax!.variantes).toEqual(expect.arrayContaining(['TRACKMAX', 'TRACK MAX']))
  })

  it('nao perde nem duplica registro nenhum', () => {
    const somaOriginal = FABRICANTES_REAIS.reduce((s, l) => s + l.total, 0)
    const somaAgrupada = grupos.reduce((s, g) => s + g.total, 0)
    expect(somaAgrupada).toBe(somaOriginal)
  })

  it('mantem separados os erros de digitacao, com sua contagem visivel', () => {
    for (const rotulo of ['TRACMAX', 'TRCACKMAX', 'TRACK MAZ', 'TRANCKMAX']) {
      expect(grupoDe(grupos, rotulo), rotulo).toBeDefined()
    }
  })

  it('nao mistura TRACKMAX com TRACKMAX 4G', () => {
    // O sufixo e informacao, nao ruido de digitacao: 4G distingue produto.
    expect(grupoDe(grupos, 'TRACKMAX 4G')!.total).toBe(2)
    expect(grupoDe(grupos, 'TRACKMAX')!.total).toBe(372)
  })

  it('reune os sem fabricante num grupo proprio marcado como nulo', () => {
    const vazio = grupos.find((g) => g.chave === GRUPO_VAZIO)
    expect(vazio).toBeDefined()
    expect(vazio!.total).toBe(20)
    expect(vazio!.temNulo).toBe(true)
    expect(vazio!.variantes).toEqual([])
  })

  it('rotula o grupo pela grafia mais usada, nao pela primeira encontrada', () => {
    const fora_de_ordem = agruparLinhas([
      { valor: 'track max', total: 3 },
      { valor: 'TRACKMAX', total: 300 },
    ])
    expect(fora_de_ordem).toHaveLength(1)
    expect(fora_de_ordem[0]!.rotulo).toBe('TRACKMAX')
    expect(fora_de_ordem[0]!.total).toBe(303)
  })

  it('ordena do maior para o menor', () => {
    const totais = grupos.map((g) => g.total)
    expect(totais).toEqual([...totais].sort((a, b) => b - a))
  })

  /* Fora do `it` de proposito: ali dentro, o `.map().reduce()` encadeado era o
     quarto nivel de callback aninhado — e a conta que o teste afirma ficava
     escondida no meio da cadeia. */
  it('lista toda variante do grupo — e por elas que a consulta filtra', () => {
    // Se uma variante nao entrar aqui, o filtro devolve menos do que a
    // contagem que ele mesmo mostrou: o defeito que este filtro existe para
    // nao ter.
    for (const g of grupos) {
      const doNulo = g.temNulo ? totalDoFabricante(null) : 0
      expect(somar(g.variantes.map(totalDoFabricante)) + doNulo, g.rotulo).toBe(g.total)
    }
  })
})

describe('agruparLinhas — casos de borda', () => {
  it('devolve lista vazia para entrada vazia', () => {
    expect(agruparLinhas([])).toEqual([])
  })

  it('junta nulo e string vazia no mesmo grupo de ausencia', () => {
    const grupos = agruparLinhas([
      { valor: null, total: 5 },
      { valor: '', total: 2 },
      { valor: '   ', total: 1 },
    ])
    expect(grupos).toHaveLength(1)
    expect(grupos[0]!.chave).toBe(GRUPO_VAZIO)
    expect(grupos[0]!.total).toBe(8)
    expect(grupos[0]!.temNulo).toBe(true)
    // A string vazia e a de espacos precisam constar: sao valores que existem
    // no banco e a consulta so as alcanca pela lista de variantes.
    expect(grupos[0]!.variantes).toEqual(['', '   '])
  })

  it('desempata pelo rotulo quando os totais sao iguais', () => {
    const grupos = agruparLinhas([
      { valor: 'ZETA', total: 4 },
      { valor: 'ALFA', total: 4 },
    ])
    expect(grupos.map((g) => g.rotulo)).toEqual(['ALFA', 'ZETA'])
  })
})
