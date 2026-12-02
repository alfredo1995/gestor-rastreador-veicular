import { describe, it, expect } from 'vitest'
import { catalogoDosDispositivos, chaveDoModeloLocal } from './device-models.catalogo.js'

/**
 * A leitura do catalogo e a peca que decide o que vira cadastro. Errar aqui
 * nao quebra nada visivelmente: cadastra o mesmo modelo duas vezes com grafias
 * diferentes, ou cadastra o nome do veiculo como se fosse modelo de
 * rastreador. Nos dois casos a tela parece certa e o cadastro apodrece.
 *
 * Os casos abaixo seguem o formato real do Device do fork (docs/13, 4.1):
 * `hardware` e o modelo, `vendor` o fabricante.
 */

const dispositivo = (over: Record<string, unknown> = {}) => ({
  id: 1,
  name: 'ABC1D23',
  uniqueId: '860000000000001',
  hardware: 'GT06N',
  vendor: 'Concox',
  ...over,
})

describe('catalogoDosDispositivos', () => {
  it('junta as grafias do mesmo modelo num cadastro so', () => {
    const r = catalogoDosDispositivos([
      dispositivo({ hardware: 'GT06N' }),
      dispositivo({ hardware: 'gt06n' }),
      dispositivo({ hardware: 'GT-06 N' }),
    ])
    expect(r.modelos).toHaveLength(1)
    expect(r.modelos[0]!.total).toBe(3)
    expect(r.modelos[0]!.variantes.sort()).toEqual(['GT-06 N', 'GT06N', 'gt06n'])
  })

  it('separa o mesmo modelo de fabricantes diferentes', () => {
    // Nao e sutileza: GT06N da Concox e GT06N da Coban sao equipamentos
    // distintos, com estoque e garantia distintos.
    const r = catalogoDosDispositivos([
      dispositivo({ hardware: 'GT06N', vendor: 'Concox' }),
      dispositivo({ hardware: 'GT06N', vendor: 'Coban' }),
    ])
    expect(r.modelos).toHaveLength(2)
  })

  it('NAO junta modelos que diferem por letra', () => {
    // O limite deliberado da regra: adivinhar que FMB120 e FMB130 sao a mesma
    // coisa juntaria dois equipamentos diferentes num cadastro so.
    const r = catalogoDosDispositivos([
      dispositivo({ hardware: 'FMB120', vendor: 'Teltonika' }),
      dispositivo({ hardware: 'FMB130', vendor: 'Teltonika' }),
    ])
    expect(r.modelos).toHaveLength(2)
  })

  it('rotula pela grafia mais usada, nao pela primeira que aparecer', () => {
    const r = catalogoDosDispositivos([
      dispositivo({ hardware: 'gt06n' }),
      dispositivo({ hardware: 'GT06N' }),
      dispositivo({ hardware: 'GT06N' }),
      dispositivo({ hardware: 'GT06N' }),
    ])
    expect(r.modelos[0]!.nome).toBe('GT06N')
  })

  it('nao inventa modelo para dispositivo sem hardware', () => {
    // Sem `hardware` a plataforma nao diz qual e o modelo. Cair para o nome do
    // dispositivo cadastraria "Fiat PALIO FIRE" como modelo de rastreador.
    const r = catalogoDosDispositivos([
      dispositivo({ hardware: null, name: 'Fiat PALIO FIRE' }),
      dispositivo({ hardware: '   ' }),
      dispositivo(),
    ])
    expect(r.modelos).toHaveLength(1)
    expect(r.sem_modelo).toBe(2)
    expect(r.total).toBe(3)
    expect(r.modelos.some((m) => m.nome.includes('PALIO'))).toBe(false)
  })

  it('aproveita o protocolo quando a instalacao devolve o campo', () => {
    const comProtocolo = catalogoDosDispositivos([dispositivo({ protocol: 'gt06' })])
    expect(comProtocolo.modelos[0]!.protocolo).toBe('gt06')

    // E nao chuta quando ela nao devolve.
    const sem = catalogoDosDispositivos([dispositivo()])
    expect(sem.modelos[0]!.protocolo).toBeNull()
  })

  it('le a tecnologia quando o proprio nome do modelo diz', () => {
    const r = catalogoDosDispositivos([
      dispositivo({ hardware: 'ST4315U 4G', vendor: 'Suntech' }),
      dispositivo({ hardware: 'TK-103', vendor: 'Coban' }),
    ])
    const quatroG = r.modelos.find((m) => m.nome.includes('4G'))
    expect(quatroG?.tecnologia).toBe('4G')
    expect(r.modelos.find((m) => m.nome === 'TK-103')?.tecnologia).toBeNull()
  })

  it('ordena pelo que domina a frota', () => {
    const r = catalogoDosDispositivos([
      dispositivo({ hardware: 'RARO' }),
      ...Array.from({ length: 5 }, () => dispositivo({ hardware: 'COMUM' })),
    ])
    expect(r.modelos.map((m) => m.nome)).toEqual(['COMUM', 'RARO'])
  })

  it('lista vazia nao vira catalogo vazio por engano', () => {
    const r = catalogoDosDispositivos([])
    expect(r).toEqual({ modelos: [], total: 0, sem_modelo: 0 })
  })
})

describe('chaveDoModeloLocal', () => {
  it('casa o cadastro do RASTOR com o que veio da plataforma', () => {
    const daPlataforma = catalogoDosDispositivos([
      dispositivo({ hardware: 'GT06N', vendor: 'Concox' }),
    ]).modelos[0]!
    // Mesmo modelo, grafias diferentes dos dois lados.
    expect(chaveDoModeloLocal('CONCOX', 'gt-06n')).toBe(daPlataforma.chave)
    expect(chaveDoModeloLocal('Coban', 'GT06N')).not.toBe(daPlataforma.chave)
  })

  it('trata o fabricante ausente dos dois lados do mesmo jeito', () => {
    const daPlataforma = catalogoDosDispositivos([
      dispositivo({ hardware: 'TK-103', vendor: null }),
    ]).modelos[0]!
    expect(chaveDoModeloLocal(null, 'TK103')).toBe(daPlataforma.chave)
  })
})
