import { describe, it, expect } from 'vitest'
import { placaDoNome, marcaEModelo, tipoDoVeiculo } from './sync.mapeamento.js'

/**
 * De onde sai a placa na importacao da plataforma.
 *
 * A sincronizacao gravava `uniqueId` — o identificador do RASTREADOR — na
 * coluna `placa`. Alem de errado no significado, nao cabia: `placa` e
 * VARCHAR(10) e, na primeira base real conectada, 328 dos 401 dispositivos
 * tinham IMEI de 15 caracteres. Como a importacao roda em transacao, UM
 * registro grande derrubou os 401 e nada entrou.
 *
 * Os casos abaixo sao nomes reais lidos daquela base.
 */
describe('placa a partir do nome do dispositivo', () => {
  it('reconhece placa antiga e Mercosul', () => {
    expect(placaDoNome('SHI4E74')).toBe('SHI4E74')   // Mercosul, real
    expect(placaDoNome('BZT8E51 ')).toBe('BZT8E51')  // real, com espaco a direita
    expect(placaDoNome('abc1234')).toBe('ABC1234')   // antiga, minuscula
    expect(placaDoNome('ABC-1234')).toBe('ABC1234')  // com separador
  })

  it('acha a placa dentro do nome, nao so quando ela vem sozinha', () => {
    // Nomes reais: o operador escreve a placa junto com marca e modelo.
    expect(placaDoNome('JEEP  EVW4D94  COMMANDER')).toBe('EVW4D94')
    expect(placaDoNome('CVI9J89 JUMPY')).toBe('CVI9J89')
    expect(placaDoNome('GBW7E89  VOLVO TRUCK')).toBe('GBW7E89')
    expect(placaDoNome('BPB-8406 D20')).toBe('BPB8406')
    expect(placaDoNome('EBO 2065')).toBe('EBO2065')
  })

  it('maquina sem placa continua sem placa — nao inventa a partir do modelo', () => {
    // Todos reais. Nenhum tem placa, e nenhum pode ganhar uma por engano.
    expect(placaDoNome('TRATOR NH TT75')).toBeNull()
    expect(placaDoNome('PA CARREGADEIRA')).toBeNull()
    expect(placaDoNome('MINI ESCAVADEIRA')).toBeNull()
    expect(placaDoNome('JOHN DEERE 3520')).toBeNull()
    expect(placaDoNome('MF 275  1990')).toBeNull()
    expect(placaDoNome('QUAD TERROX 400')).toBeNull()
    expect(placaDoNome('TRATOR MASSEY FERGUSON 290 VERMELHO 2287200643')).toBeNull()
  })

  it('nome que nao e placa vira nulo, nao lixo truncado', () => {
    // Quando o veiculo nao tem placa, o operador nomeia pelo id do rastreador.
    expect(placaDoNome('ID 019808301380')).toBeNull()
    expect(placaDoNome('865209075248675')).toBeNull()
    expect(placaDoNome('CAMINHAO DA OBRA')).toBeNull()
    expect(placaDoNome('')).toBeNull()
  })

  it('nunca devolve mais do que a coluna aceita', () => {
    const amostras = ['SHI4E74', 'ID 019808301380', '865209075248675', 'X'.repeat(200)]
    for (const a of amostras) {
      const p = placaDoNome(a)
      if (p !== null) expect(p.length).toBeLessThanOrEqual(10)
    }
  })
})

/**
 * Marca, modelo e tipo do veiculo vindos da plataforma.
 *
 * Do outro lado nao existe campo separado de marca: tudo cai num texto livre
 * em `model`, onde o operador escreve o que quer. E a sincronizacao nem usava
 * esse campo — gravava o NOME DO DISPOSITIVO como modelo, e a coluna
 * Marca/Modelo do painel exibia "ID 019808301380", o identificador do
 * equipamento no lugar do veiculo.
 *
 * Os exemplos abaixo sao descricoes reais lidas da base do cliente.
 */
describe('marca e modelo a partir da descricao da plataforma', () => {
  it('separa a marca quando a descricao comeca com uma conhecida', () => {
    expect(marcaEModelo('Fiat PALIO FIRE', null)).toEqual({ marca: 'FIAT', modelo: 'PALIO FIRE' })
    expect(marcaEModelo('Toyota corolla', null)).toEqual({ marca: 'TOYOTA', modelo: 'COROLLA' })
    expect(marcaEModelo('HONDA CG 160 START', null)).toEqual({ marca: 'HONDA', modelo: 'CG 160 START' })
  })

  it('normaliza as variacoes que o operador digita', () => {
    expect(marcaEModelo('VW/ 24.250 CNC 6X2', null).marca).toBe('VOLKSWAGEN')
    expect(marcaEModelo('M BENZ L 1620', null).marca).toBe('MERCEDES-BENZ')
    expect(marcaEModelo('MASSEY FERGUNSON', null).marca).toBe('MASSEY FERGUSON')
  })

  it('descarta a placa repetida no comeco da descricao', () => {
    expect(marcaEModelo('BZT8E51 MERCEDES 1113 AZUL', 'BZT8E51'))
      .toEqual({ marca: 'MERCEDES-BENZ', modelo: '1113 AZUL' })
  })

  it('nao inventa marca quando a descricao nao tem uma', () => {
    // Cor, ano e cidade — real, e nao ha marca nenhuma ali.
    expect(marcaEModelo('BRANCA  2023 ITUMBIARA', null))
      .toEqual({ marca: null, modelo: 'BRANCA 2023 ITUMBIARA' })
    expect(marcaEModelo('', null)).toEqual({ marca: null, modelo: null })
  })

  it('traduz o tipo do veiculo, que vinha ignorado', () => {
    expect(tipoDoVeiculo('car')).toBe('CARRO')
    expect(tipoDoVeiculo('truck')).toBe('CAMINHAO')
    expect(tipoDoVeiculo('motorcycle')).toBe('MOTO')
    expect(tipoDoVeiculo('boat')).toBe('BARCO')
    expect(tipoDoVeiculo(null)).toBeNull()
    // Categoria desconhecida passa adiante em vez de sumir.
    expect(tipoDoVeiculo('quadbike')).toBe('QUADBIKE')
  })
})
