import { describe, it, expect } from 'vitest'
import { lerArea, dadosDaCerca, coordenadasEmJson } from './sync.geocerca.js'

/**
 * Os casos sao as 21 geocercas reais da COMERCIAL J PERES: 18 circulos, 1
 * poligono e 2 linhas, com as coordenadas de Presidente Prudente (lat ~ -22,
 * lng ~ -51).
 *
 * O que se protege aqui e a cerca no lugar errado. Trocar lat com lng nao
 * quebra nada: gera coordenada valida, o mapa abre, e a cerca aparece no
 * oceano Indico. So um teste com numeros de verdade pega isso.
 */

describe('lerArea', () => {
  it('le o circulo na ordem do Traccar: latitude primeiro', () => {
    const r = lerArea('CIRCLE (-22.121518 -51.382118, 100)')
    expect(r).toEqual({
      tipo: 'circle',
      pontos: [{ lat: -22.121518, lng: -51.382118 }],
      raio: 100,
    })
  })

  it('aceita raio fracionado', () => {
    const r = lerArea('CIRCLE (-22.124583172646467 -51.428439617156975, 15.5)')
    expect(r?.raio).toBe(15.5)
    expect(r?.pontos[0]).toEqual({ lat: -22.124583172646467, lng: -51.428439617156975 })
  })

  it('le o poligono inteiro', () => {
    const r = lerArea('POLYGON((-22.1212 -51.4375, -22.1198 -51.4342, -22.1150 -51.4400))')
    expect(r?.tipo).toBe('polygon')
    expect(r?.pontos).toHaveLength(3)
    expect(r?.pontos[0]).toEqual({ lat: -22.1212, lng: -51.4375 })
    expect(r?.raio).toBeNull()
  })

  it('le a linha', () => {
    const r = lerArea('LINESTRING(-22.12 -51.43, -22.13 -51.44)')
    expect(r?.tipo).toBe('linestring')
    expect(r?.pontos).toHaveLength(2)
  })

  it('recusa o que nao da para desenhar', () => {
    // Poligono com menos de tres pontos nao fecha area; circulo sem raio nao e
    // circulo. Virar cerca de raio zero seria pior do que nao existir.
    expect(lerArea('POLYGON((-22.12 -51.43, -22.13 -51.44))')).toBeNull()
    expect(lerArea('CIRCLE (-22.12 -51.43)')).toBeNull()
    expect(lerArea('CIRCLE (-22.12 -51.43, 0)')).toBeNull()
    expect(lerArea('LINESTRING(-22.12 -51.43)')).toBeNull()
    expect(lerArea('QUALQUER COISA')).toBeNull()
    expect(lerArea('')).toBeNull()
    expect(lerArea(null)).toBeNull()
  })

  it('recusa numero fora da faixa de coordenada', () => {
    // 500 nao e latitude. Passar isso adiante poria a cerca em lugar nenhum.
    expect(lerArea('CIRCLE (500 -51.43, 100)')).toBeNull()
    expect(lerArea('CIRCLE (-22.12 -900, 100)')).toBeNull()
  })

  it('nao se confunde com espaco a mais', () => {
    expect(lerArea('CIRCLE  ( -22.12   -51.43 , 100 )')?.pontos[0]).toEqual({ lat: -22.12, lng: -51.43 })
  })
})

describe('dadosDaCerca', () => {
  const cerca = {
    id: 12736,
    name: 'Estacionamento Seguro: STD8GOO',
    description: 'Estacionamento Seguro',
    area: 'CIRCLE (-22.121518 -51.382118, 100)',
    attributes: {},
  }

  it('monta a cerca inteira', () => {
    expect(dadosDaCerca(cerca)).toEqual({
      id_externo: 12736,
      nome: 'Estacionamento Seguro: STD8GOO',
      tipo: 'circle',
      pontos: [{ lat: -22.121518, lng: -51.382118 }],
      raio: 100,
      cor: '#FF0000',
      area_plataforma: 'CIRCLE (-22.121518 -51.382118, 100)',
      descricao: 'Estacionamento Seguro',
    })
  })

  it('usa a cor definida na plataforma', () => {
    const r = dadosDaCerca({ ...cerca, attributes: { color: '#00ff00' } })
    expect(r?.cor).toBe('#00FF00')
  })

  it('ignora cor invalida em vez de gravar lixo', () => {
    for (const ruim of ['vermelho', '#GGG', '', null, 123]) {
      expect(dadosDaCerca({ ...cerca, attributes: { color: ruim } })?.cor).toBe('#FF0000')
    }
  })

  it('arredonda o raio, que a coluna guarda inteiro', () => {
    const r = dadosDaCerca({ ...cerca, area: 'CIRCLE (-22.12 -51.43, 15.5)' })
    expect(r?.raio).toBe(16)
  })

  it('cerca ilegivel devolve null em vez de entrar torta', () => {
    expect(dadosDaCerca({ ...cerca, area: 'CIRCLE (sem sentido)' })).toBeNull()
  })

  it('guarda o WKT original junto com o que foi lido', () => {
    // Converter sem guardar o original ja custou uma correcao no sync de
    // veiculos: sem o texto de origem nao ha como conferir a traducao.
    const r = dadosDaCerca(cerca)
    expect(r?.area_plataforma).toBe(cerca.area)
    expect(coordenadasEmJson(r!)).toBe('[{"lat":-22.121518,"lng":-51.382118}]')
  })

  it('cerca sem nome nao entra vazia', () => {
    expect(dadosDaCerca({ ...cerca, name: '   ' })?.nome).toBe('Sem nome')
  })
})
