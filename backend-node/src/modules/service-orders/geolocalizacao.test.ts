/**
 * A coordenada da evidencia da OS.
 *
 * A vistoria de 26/08/2026 apontou que foto e assinatura da ordem de servico
 * nao tinham ancora de lugar nenhuma. Estes testes fixam o que se aceita — e,
 * principalmente, o que NAO se aceita: coordenada invalida gravada e pior que
 * coordenada ausente, porque parece dado.
 */

import { describe, it, expect } from 'vitest'
import { lerGeolocalizacao } from './geolocalizacao.js'

const vazio = { latitude: null, longitude: null, precisao_m: null }

describe('leitura da geolocalizacao', () => {
  it('aceita coordenada valida vinda como TEXTO (multipart manda assim)', () => {
    // O upload da foto e multipart: todo campo chega string. Tratar so numero
    // faria a coordenada do app real ser ignorada em silencio.
    expect(lerGeolocalizacao({ latitude: '-22.1256', longitude: '-51.3889', precisao_m: '12' }))
      .toEqual({ latitude: -22.1256, longitude: -51.3889, precisao_m: 12 })
  })

  it('sem coordenada nenhuma e valido — a foto vale mesmo sem GPS', () => {
    // Aparelho em subsolo, permissao negada, app antigo. Recusar a foto
    // trocaria evidencia fraca por evidencia nenhuma.
    expect(lerGeolocalizacao({})).toEqual(vazio)
    expect(lerGeolocalizacao(undefined)).toEqual(vazio)
    expect(lerGeolocalizacao({ latitude: '', longitude: '' })).toEqual(vazio)
  })

  it('RECUSA (0, 0) — e o que aparelho sem sinal devolve', () => {
    // Fica no Golfo da Guine. Aceitar poria metade da frota no Atlantico, e o
    // registro pareceria uma localizacao de verdade.
    expect(() => lerGeolocalizacao({ latitude: '0', longitude: '0' }))
      .toThrowError(/sem sinal/i)
  })

  it('RECUSA metade do par — uma coluna cheia e outra vazia nao localiza nada', () => {
    expect(() => lerGeolocalizacao({ latitude: '-22.1' })).toThrowError(/juntas/i)
    expect(() => lerGeolocalizacao({ longitude: '-51.3' })).toThrowError(/juntas/i)
  })

  it('RECUSA faixa impossivel', () => {
    expect(() => lerGeolocalizacao({ latitude: '91', longitude: '0' })).toThrowError(/Latitude/i)
    expect(() => lerGeolocalizacao({ latitude: '0', longitude: '181' })).toThrowError(/Longitude/i)
  })

  it('RECUSA texto que nao e numero, em vez de gravar nulo', () => {
    // Silenciar aqui produziria fotos que parecem sem GPS quando o app esta
    // mandando errado — e ninguem iria investigar.
    expect(() => lerGeolocalizacao({ latitude: 'abc', longitude: '-51.3' }))
      .toThrowError(/números/i)
  })

  it('precisao e opcional, e arredondada para metro inteiro', () => {
    const r = lerGeolocalizacao({ latitude: '-22.1', longitude: '-51.3', precisao_m: '8.7' })
    expect(r.precisao_m).toBe(9)
    const sem = lerGeolocalizacao({ latitude: '-22.1', longitude: '-51.3' })
    expect(sem.precisao_m).toBeNull()
  })

  it('RECUSA precisao absurda', () => {
    expect(() => lerGeolocalizacao({ latitude: '-22.1', longitude: '-51.3', precisao_m: '-1' }))
      .toThrowError(/Precisão/i)
  })

  it('aceita coordenada real de Presidente Prudente', () => {
    // A cidade do foro do contrato da APOLLOSAT. Serve de caso concreto:
    // numero negativo nos dois eixos, que e onde erro de sinal aparece.
    const r = lerGeolocalizacao({ latitude: -22.1207, longitude: -51.3889, precisao_m: 5 })
    expect(r.latitude).toBeLessThan(0)
    expect(r.longitude).toBeLessThan(0)
  })
})
