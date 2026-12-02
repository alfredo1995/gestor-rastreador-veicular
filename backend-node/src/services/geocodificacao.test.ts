import { describe, it, expect } from 'vitest'
import {
  cidadeNoEndereco, enderecoParaBusca, ondeFicaOAtendimento, semComplemento, semTipoDeLogradouro,
} from './geocodificacao.js'

/**
 * O RECORTE DO ENDERECO — onde o mapa se ganha ou se perde.
 *
 * Nenhum teste aqui fala com o Nominatim: o que se mede e a STRING que vai na
 * consulta. Isso nao e timidez — e o que torna a guarda util. Medido contra o
 * servico real em 07/10/2026, com enderecos da empresa 66:
 *
 *   "AV. DUQUE DE CAXIAS, 455 - EM FRENTE AO POSTO"  ->  sem resultado
 *   "AV. DUQUE DE CAXIAS, 455"                       ->  achou
 *   "TRAV. SAO JOAO, 15"                             ->  sem resultado
 *   "SAO JOAO, 15"                                   ->  achou
 *
 * Ou seja: a diferenca entre ter mapa e nao ter esta nestas duas funcoes de
 * texto. Se alguem "simplificar" o recorte, o sintoma em producao e o pior
 * possivel — nao da erro, nao reprova build, so para de aparecer mapa.
 */

describe('semComplemento', () => {
  it('corta a instrucao de campo depois do travessao', () => {
    expect(semComplemento('AV. DUQUE DE CAXIAS, 455 - EM FRENTE AO POSTO'))
      .toBe('AV. DUQUE DE CAXIAS, 455')
    expect(semComplemento('RUA PROFESSOR SAMUEL MOURA, 2210 — ZONA 7'))
      .toBe('RUA PROFESSOR SAMUEL MOURA, 2210')
  })

  it('guarda so logradouro e numero quando o resto vem por virgula', () => {
    expect(semComplemento('AV. COLOMBO, 9727 - PARQUE INDUSTRIAL, GALPAO 4, PROCURAR O ENCARREGADO'))
      .toBe('AV. COLOMBO, 9727')
    expect(semComplemento('RUA DAS FLORES, 12, FUNDOS, PORTAO AZUL'))
      .toBe('RUA DAS FLORES, 12')
  })

  it('deixa de fora o bairro quando o numero vem colado na rua', () => {
    // Medido contra o Nominatim em 08/10/2026, endereco real da OS-000022:
    //   "RUA SALVADOR DISI 311, JARDIM SONIA MARIA, TAUBATE, SP" -> sem resultado
    //   "RUA SALVADOR DISI 311, TAUBATE, SP"                     -> achou
    // O segundo pedaco so e numero quando tem algarismo.
    expect(semComplemento('RUA SALVADOR DISI 311, JARDIM SONIA MARIA'))
      .toBe('RUA SALVADOR DISI 311')
    expect(semComplemento('RUA SALVADOR DISI 311, JARDIM SONIA MARIA - TAUBATE/SP 12081-410'))
      .toBe('RUA SALVADOR DISI 311')
  })

  it('guarda o numero sem algarismo — "S/N" e "KM" sao numero', () => {
    // "ROD. BR-376, KM, 178" tem mapa hoje; cortar o "KM" apagaria ordens que
    // ja funcionam, e e por isso que a excecao existe.
    expect(semComplemento('ROD. BR-376, KM, 178')).toBe('ROD. BR-376, KM')
    expect(semComplemento('RODOVIA RAPOSO TAVARES KM 561, S/N')).toBe('RODOVIA RAPOSO TAVARES KM 561, S/N')
  })

  it('devolve o endereco inteiro quando nao ha complemento', () => {
    expect(semComplemento('TRAV. SAO JOAO, 15')).toBe('TRAV. SAO JOAO, 15')
  })

  it('nao confunde o hifen DENTRO do nome com o separador do complemento', () => {
    // "PRESIDENTE CASTELO-BRANCO" e um nome so; o separador tem espaco dos
    // dois lados, e e isso que a expressao exige.
    expect(semComplemento('AV. PRESIDENTE CASTELO-BRANCO, 300'))
      .toBe('AV. PRESIDENTE CASTELO-BRANCO, 300')
  })
})

describe('semTipoDeLogradouro', () => {
  it('tira a abreviacao que a base do OpenStreetMap nao usa', () => {
    expect(semTipoDeLogradouro('TRAV. SAO JOAO, 15')).toBe('SAO JOAO, 15')
    expect(semTipoDeLogradouro('R. XV DE NOVEMBRO, 88')).toBe('XV DE NOVEMBRO, 88')
    expect(semTipoDeLogradouro('AVENIDA BRASIL, 3455')).toBe('BRASIL, 3455')
  })

  it('nao come o comeco de um nome que PARECE tipo de logradouro', () => {
    // Sem o ponto e sem o espaco, "RUARTE" nao e "RUA ARTE".
    expect(semTipoDeLogradouro('RUARTE DOS SANTOS, 10')).toBe('RUARTE DOS SANTOS, 10')
  })
})

describe('enderecoParaBusca', () => {
  it('exige dois pedacos — rua sem cidade existe em meia duzia de municipios', () => {
    expect(enderecoParaBusca('AV. COLOMBO, 9727', null, null)).toBeNull()
    expect(enderecoParaBusca('AV. COLOMBO, 9727', 'MARINGA', 'PR'))
      .toBe('AV. COLOMBO, 9727, MARINGA, PR, Brasil')
  })
})

/**
 * ONDE O SERVICO ACONTECE — e nao onde o cliente mora.
 *
 * Defeito medido em producao em 08/10/2026, OS-000022 da empresa 65: cliente
 * cadastrado em SAO PAULO, servico em Taubate, endereco da ordem dizendo
 * "TAUBATE/SP" por escrito. A consulta ia com "SAO PAULO, SP" e voltava vazia.
 *
 * O sintoma e o pior que existe: nenhum erro, nenhum alarme, so a tela dizendo
 * "Sem mapa para este endereco" e mandando salvar de novo — o que, antes
 * desta correcao, repetiria exatamente a mesma pergunta errada para sempre.
 */
describe('cidadeNoEndereco', () => {
  it('le a cidade escrita no proprio endereco da ordem', () => {
    expect(cidadeNoEndereco('RUA SALVADOR DISI 311, JARDIM SONIA MARIA - TAUBATE/SP 12081-410'))
      .toEqual({ cidade: 'TAUBATE', estado: 'SP' })
    expect(cidadeNoEndereco('RUA DOUTOR JOSE FORIO, 288 - PARQUE SAO MATHEUS - PRESIDENTE PRUDENTE/SP'))
      .toEqual({ cidade: 'PRESIDENTE PRUDENTE', estado: 'SP' })
    expect(cidadeNoEndereco('RUA DOS TESTES, 100 — LONDRINA/PR'))
      .toEqual({ cidade: 'LONDRINA', estado: 'PR' })
  })

  it('nao atravessa virgula, hifen nem digito para montar o nome', () => {
    // Sem esta regra, "JARDIM SONIA MARIA - TAUBATE" viraria um nome so.
    expect(cidadeNoEndereco('AV. BRASIL, 100, CENTRO - MARINGA/PR')?.cidade).toBe('MARINGA')
  })

  it('exige UF de verdade — sigla inventada nao vira cidade', () => {
    // "GALPAO 4/B" tem a mesma forma e nao e endereco de lugar nenhum.
    expect(cidadeNoEndereco('AV. COLOMBO, 9727 - PARQUE INDUSTRIAL, GALPAO 4/B')).toBeNull()
    expect(cidadeNoEndereco('AV. COLOMBO, 9727 - ENTRADA/FUNDOS')).toBeNull()
  })

  it('devolve null quando nao ha cidade escrita', () => {
    expect(cidadeNoEndereco('AV. DUQUE DE CAXIAS, 455 - EM FRENTE AO POSTO')).toBeNull()
    expect(cidadeNoEndereco(null)).toBeNull()
  })
})

describe('ondeFicaOAtendimento', () => {
  it('o endereco da ordem vence o cadastro do cliente', () => {
    expect(ondeFicaOAtendimento(
      'RUA SALVADOR DISI 311, JARDIM SONIA MARIA - TAUBATE/SP 12081-410', 'SAO PAULO', 'SP',
    )).toEqual({ cidade: 'TAUBATE', estado: 'SP' })
  })

  it('o cadastro do cliente completa quando o endereco nao diz a cidade', () => {
    expect(ondeFicaOAtendimento('AV. DUQUE DE CAXIAS, 455 - EM FRENTE AO POSTO', 'CASCAVEL', 'PR'))
      .toEqual({ cidade: 'CASCAVEL', estado: 'PR' })
  })

  it('cidade solta no fim so vale quando o cliente nao tem cidade nenhuma', () => {
    // Com cliente cadastrado, "PORTAO AZUL" nao pode apagar a cidade certa:
    // complemento e cidade tem exatamente a mesma forma depois da virgula.
    expect(ondeFicaOAtendimento('RUA DAS FLORES, 12, FUNDOS, PORTAO AZUL', 'LONDRINA', 'PR'))
      .toEqual({ cidade: 'LONDRINA', estado: 'PR' })
    // Sem cidade no cliente, hoje a consulta nem acontece — aqui nao ha o que
    // perder, e "Av. Morangueira, 1500 - Zona 6, Maringa" ganha mapa.
    expect(ondeFicaOAtendimento('Av. Morangueira, 1500 - Zona 6, Maringa', '', 'PR'))
      .toEqual({ cidade: 'Maringa', estado: 'PR' })
  })

  it('recado longo no fim nao vira cidade', () => {
    expect(ondeFicaOAtendimento(
      'AV. COLOMBO, 9727 - PARQUE INDUSTRIAL, GALPAO 4, PROCURAR O ENCARREGADO DA MANUTENCAO', null, null,
    )).toEqual({ cidade: null, estado: null })
  })
})
