/**
 * As quatro leituras que o tecnico e a operacao veem: localizacao, ignicao,
 * corte de motor e suspensao do rastreamento.
 *
 * O que estes casos defendem, em uma frase: **ausencia nunca vira negativa.**
 * Todo defeito ja visto nesta area teve a mesma forma — um campo que o
 * protocolo nao mandou virando `false`/`0` e aparecendo na tela com cara de
 * medicao. A ignicao ficou meses assim (400 posicoes, zero com ignicao, a
 * frota inteira "desligada"), e este arquivo existe para que bloqueio e
 * suspensao nao repitam a historia.
 */

import { describe, it, expect } from 'vitest'
import {
  tresValores,
  ignicaoDaPosicao,
  bloqueioDaPosicao,
  localizacaoDaPosicao,
  suspensaoDoDispositivo,
  decodificarEntidades,
} from './estado-do-aparelho.js'

describe('tresValores: sim, nao e NAO SEI', () => {
  it('a string "false" e FALSO, e nao verdadeiro', () => {
    // O caso que `Boolean(v)` erra: string nao vazia e truthy, entao um
    // protocolo que mande "false" faria o carro desligado aparecer ligado.
    expect(tresValores('false')).toBe(false)
    expect(tresValores('0')).toBe(false)
    expect(tresValores('true')).toBe(true)
    expect(tresValores(' TRUE ')).toBe(true)
  })

  it('numero: zero e nao, qualquer outro e sim', () => {
    expect(tresValores(0)).toBe(false)
    expect(tresValores(1)).toBe(true)
    expect(tresValores(-1)).toBe(true)
  })

  it('o que nao significa nada vira null, e nao false', () => {
    expect(tresValores(undefined)).toBeNull()
    expect(tresValores(null)).toBeNull()
    expect(tresValores('talvez')).toBeNull()
    expect(tresValores(NaN)).toBeNull()
    expect(tresValores(Infinity)).toBeNull()
    expect(tresValores({})).toBeNull()
  })
})

describe('corte de motor', () => {
  it('le attributes.blocked nos tres valores', () => {
    expect(bloqueioDaPosicao({ attributes: { blocked: true } })).toBe(true)
    expect(bloqueioDaPosicao({ attributes: { blocked: false } })).toBe(false)
    expect(bloqueioDaPosicao({ attributes: { blocked: 'true' } })).toBe(true)
  })

  it('aparelho que nao informa e null — nunca "liberado"', () => {
    // Dizer "nao bloqueado" sobre um aparelho que nao respondeu e garantir ao
    // cliente que o carro esta livre sem ter medido nada.
    expect(bloqueioDaPosicao({ attributes: { ignition: true } })).toBeNull()
    expect(bloqueioDaPosicao({ attributes: {} })).toBeNull()
    expect(bloqueioDaPosicao({})).toBeNull()
    expect(bloqueioDaPosicao({ attributes: null })).toBeNull()
  })

  it('nao confunde saida digital com corte de motor', () => {
    // `out1` e a sirene num aparelho e o corte em outro, conforme o instalador
    // ligou o rele. Ler isso produziria "motor bloqueado" em carro rodando.
    expect(bloqueioDaPosicao({ attributes: { out1: true, output: 1 } })).toBeNull()
  })
})

describe('ignicao', () => {
  it('continua respondendo 1 / 0 / null depois da mudanca de casa', () => {
    expect(ignicaoDaPosicao({ attributes: { ignition: true } })).toBe(1)
    expect(ignicaoDaPosicao({ attributes: { ignition: false } })).toBe(0)
    expect(ignicaoDaPosicao({ attributes: { ignition: 'false' } })).toBe(0)
    expect(ignicaoDaPosicao({ attributes: {} })).toBeNull()
  })
})

describe('localizacao', () => {
  it('converte a velocidade de nos para km/h', () => {
    // A plataforma manda em nos e o painel inteiro mostra km/h. 50 nos = 93.
    const l = localizacaoDaPosicao({ latitude: -23.5, longitude: -46.6, speed: 50 })
    expect(l?.velocidade_kmh).toBe(93)
  })

  it('zero/zero nao e posicao — e um ponto no Atlantico', () => {
    // Protocolo que reporta evento sem fixacao de GPS manda 0,0. Desenhar isso
    // no mapa poe o carro no meio do oceano com cara de posicao boa.
    expect(localizacaoDaPosicao({ latitude: 0, longitude: 0 })).toBeNull()
  })

  it('coordenada ilegivel nao vira coordenada', () => {
    expect(localizacaoDaPosicao({ latitude: 'x', longitude: -46.6 })).toBeNull()
    expect(localizacaoDaPosicao(null)).toBeNull()
  })

  it('o endereco chega sem entidade HTML crua', () => {
    // Caso REAL, medido contra a base da APOLLOSAT em 29/09/2026: o
    // geocodificador do fork Prorrac devolve `D&#39;eu`, e a tela desenha isso
    // como texto — o `&#39;` aparecia literal no nome da rua.
    const l = localizacaoDaPosicao({
      latitude: -22.234, longitude: -50.881,
      address: "Rua Conde D&#39;eu, Rancharia, 19600-000, São Paulo, BR",
    })
    expect(l?.endereco).toBe("Rua Conde D'eu, Rancharia, 19600-000, São Paulo, BR")
  })

  it('endereco e precisao sao opcionais, e ausentes ficam nulos', () => {
    const l = localizacaoDaPosicao({ latitude: -23.55052, longitude: -46.63331 })
    expect(l?.latitude).toBe(-23.55052)
    expect(l?.endereco).toBeNull()
    expect(l?.precisao_m).toBeNull()
  })
})

describe('entidades HTML no texto da plataforma', () => {
  it('decodifica as nomeadas e as numericas', () => {
    expect(decodificarEntidades('D&#39;eu')).toBe("D'eu")
    expect(decodificarEntidades('Tom &amp; Jerry')).toBe('Tom & Jerry')
    expect(decodificarEntidades('&quot;Centro&quot;')).toBe('"Centro"')
    expect(decodificarEntidades('caf&#xe9;')).toBe('café')
  })

  it('o que nao e entidade conhecida fica como veio', () => {
    // Nunca inventar caractere: endereco e texto que alguem le em voz alta
    // para o cliente, e um simbolo trocado e pior que um `&` a mais.
    expect(decodificarEntidades('R&D')).toBe('R&D')
    expect(decodificarEntidades('&naoexiste;')).toBe('&naoexiste;')
    expect(decodificarEntidades('&#99999999999;')).toBe('&#99999999999;')
  })

  it('texto sem entidade nenhuma passa intacto', () => {
    expect(decodificarEntidades('Avenida Brasil, 100')).toBe('Avenida Brasil, 100')
  })
})

describe('suspensao do rastreamento (regua de cobranca)', () => {
  it('pega a suspensao onde a REGUA a escreve: dentro de attributes', () => {
    // Medido contra Traccar 6.16 em 29/09/2026: `safeUpdateDeviceAttrs` mescla
    // `disabled` em `attributes`, e o campo NATIVO continua false. Ler so o
    // nativo diria "nao suspenso" sobre um aparelho que a regua suspendeu.
    const r = suspensaoDoDispositivo({ disabled: false, attributes: { disabled: true } })
    expect(r.suspenso).toBe(true)
    expect(r.origem, 'a origem precisa dizer que veio do atributo').toBe('atributo')
  })

  it('pega tambem a suspensao nativa da plataforma', () => {
    const r = suspensaoDoDispositivo({ disabled: true, attributes: {} })
    expect(r.suspenso).toBe(true)
    expect(r.origem).toBe('nativo')
  })

  it('dispositivo normal responde "nao suspenso" com certeza', () => {
    const r = suspensaoDoDispositivo({ disabled: false, attributes: {} })
    expect(r.suspenso).toBe(false)
  })

  it('dispositivo que nao deu para ler e null — nunca "nao suspenso"', () => {
    expect(suspensaoDoDispositivo(null).suspenso).toBeNull()
    expect(suspensaoDoDispositivo(undefined).suspenso).toBeNull()
    expect(suspensaoDoDispositivo({}).suspenso).toBeNull()
  })
})
