import { describe, it, expect } from 'vitest'
import {
  dadosDoCliente,
  cpfCnpjValido,
  telefoneValido,
  cepValido,
  ufNormalizada,
  paisNormalizado,
  valorEmReais,
  diaDeVencimento,
  formaDePagamento,
  periodicidadeDe,
} from './sync.cliente.js'

/**
 * Os casos abaixo sao a base real da COMERCIAL J PERES em 18/08/2026, lida em
 * `GET /api/groups`: 109 grupos, com as grafias que estao la. Foi ela que
 * mostrou que o campo nao pode ser gravado como vem — e e contra ela que a
 * leitura precisa valer.
 *
 * O que se protege aqui e o silencio: gravar "SA" como UF, o numero da casa no
 * campo do CEP ou a palavra "anuidade" como valor nao quebra nada visivelmente.
 * A tela abre, o cadastro parece cheio, e o dado esta errado.
 */

describe('cpfCnpjValido', () => {
  it('aceita CPF e CNPJ, com ou sem mascara', () => {
    expect(cpfCnpjValido('529.982.247-25')).toBe('52998224725')
    expect(cpfCnpjValido('52998224725')).toBe('52998224725')
    expect(cpfCnpjValido('11.222.333/0001-81')).toBe('11222333000181')
  })

  it('recusa documento pela metade em vez de grava-lo torto', () => {
    // "##.###.###/######" existe uma vez na base: CNPJ truncado. Gravado, ele
    // passaria por identificacao e nao identifica ninguem.
    expect(cpfCnpjValido('12.345.678/9012')).toBeNull()
    expect(cpfCnpjValido('123')).toBeNull()
    expect(cpfCnpjValido('ABC')).toBeNull()
    expect(cpfCnpjValido('')).toBeNull()
  })

  /**
   * O DOCUMENTO QUE NAO FECHA A CONTA, E POR QUE ELE E PIOR AQUI.
   *
   * `07795190000101` e o CNPJ real do cliente 41 em producao: quatorze digitos,
   * digito verificador errado. Ate 31/08/2026 esta funcao so media COMPRIMENTO,
   * entao ele passava — e a sincronizacao SOBRESCREVE o cadastro.
   *
   * O estrago nao e gravar um numero torto: e que, corrigido a mao na tela, a
   * primeira sincronizacao bem sucedida **grava o errado por cima**. Consertar
   * a credencial da plataforma desfaria a correcao, e ninguem ligaria uma coisa
   * a outra. Devolver `null` aqui e o que torna a correcao duravel, porque
   * `somenteOPreenchido` descarta nulo.
   */
  it('recusa documento cujo digito verificador nao fecha', () => {
    expect(cpfCnpjValido('07795190000101'), 'o CNPJ real do cliente 41 passou').toBeNull()
    expect(cpfCnpjValido('28643674880'), 'o CPF real do cliente 64 passou').toBeNull()
    // Todos iguais tem o tamanho certo e passa na conta — e e placeholder.
    expect(cpfCnpjValido('11111111111')).toBeNull()
  })
})

describe('telefoneValido', () => {
  it('aceita fixo e celular em qualquer grafia', () => {
    expect(telefoneValido('11 98765-4321')).toBe('11987654321')
    expect(telefoneValido('1133334444')).toBe('1133334444')
    expect(telefoneValido('11 9876 5432')).toBe('1198765432')
  })

  it('tira o 55 do comeco', () => {
    expect(telefoneValido('5511987654321')).toBe('11987654321')
  })

  it('recusa o que nao tem cara de telefone', () => {
    expect(telefoneValido('123')).toBeNull()
    expect(telefoneValido('nao tem')).toBeNull()
  })
})

describe('cepValido', () => {
  it('aceita oito digitos, com ou sem mascara', () => {
    expect(cepValido('01310-100')).toBe('01310100')
    expect(cepValido('01310100')).toBe('01310100')
    expect(cepValido('01.310-100')).toBe('01310100')
  })

  it('recusa numero de casa disfarcado de CEP', () => {
    // `postalcode` na base traz "1234 A" e "525". Se isso virasse CEP, 61
    // cadastros ficariam com endereco impossivel de usar.
    expect(cepValido('1234 A')).toBeNull()
    expect(cepValido('525')).toBeNull()
  })
})

describe('ufNormalizada', () => {
  it('resolve as quatro grafias de Sao Paulo vistas na base', () => {
    for (const grafia of ['SP', 'SAO PAULO', 'sp', 'SP ', 'sp ', 'São Paulo']) {
      expect(ufNormalizada(grafia), grafia).toBe('SP')
    }
  })

  it('mantem as demais UFs', () => {
    expect(ufNormalizada('RR')).toBe('RR')
    expect(ufNormalizada('MS')).toBe('MS')
    expect(ufNormalizada('minas gerais')).toBe('MG')
  })

  it('nao trunca o que nao reconhece', () => {
    // A coluna tem 2 caracteres: gravar "SAO PAULO" cru viraria "SA".
    expect(ufNormalizada('QUALQUER COISA')).toBeNull()
    expect(ufNormalizada('')).toBeNull()
  })
})

describe('paisNormalizado', () => {
  it('junta as grafias de Brasil', () => {
    for (const g of ['BRASIL', 'BRASIL ', 'brasil', 'Brasil', 'BR']) {
      expect(paisNormalizado(g), g).toBe('Brasil')
    }
  })
})

describe('valorEmReais', () => {
  it('le os formatos que aparecem na base', () => {
    expect(valorEmReais('300,00')).toBe(300)
    expect(valorEmReais('30,00')).toBe(30)
    expect(valorEmReais('1.200,00')).toBe(1200)
    expect(valorEmReais('R$ 300,00')).toBe(300)
    expect(valorEmReais('30')).toBe(30)
    expect(valorEmReais(45.5)).toBe(45.5)
  })

  it('nao transforma palavra em dinheiro', () => {
    // "anuidade" esta no campo de valor em 6 clientes.
    expect(valorEmReais('anuidade')).toBeNull()
    expect(valorEmReais('')).toBeNull()
    expect(valorEmReais(null)).toBeNull()
  })
})

describe('diaDeVencimento', () => {
  it('le o dia dos formatos que dao dia', () => {
    expect(diaDeVencimento('25')).toBe(25)
    expect(diaDeVencimento('27 ')).toBe(27)
    expect(diaDeVencimento('05/08')).toBe(5)
    expect(diaDeVencimento('27/12/2024')).toBe(27)
    expect(diaDeVencimento('20 DE SETEMBRO')).toBe(20)
    expect(diaDeVencimento('01 NOVEMBRO')).toBe(1)
  })

  it('nao inventa dia a partir de prazo', () => {
    // "3 MESES" e periodicidade escrita no campo de vencimento. Virar dia 3
    // criaria uma data de cobranca que ninguem combinou.
    expect(diaDeVencimento('3 MESES')).toBeNull()
    expect(diaDeVencimento('2 ANOS')).toBeNull()
    expect(diaDeVencimento('todo mes')).toBeNull()
    expect(diaDeVencimento('')).toBeNull()
  })

  it('recusa dia fora do mes', () => {
    expect(diaDeVencimento('45')).toBeNull()
    expect(diaDeVencimento('0')).toBeNull()
  })
})

describe('formaDePagamento e periodicidadeDe', () => {
  it('separam as duas perguntas que a origem mistura', () => {
    // O mesmo campo `tipocobranca` traz "BOLETO" (como se paga) e "ANUAL"
    // (de quanto em quanto tempo) — as vezes juntos.
    expect(formaDePagamento('BOLETO')).toBe('boleto')
    expect(formaDePagamento('boleto')).toBe('boleto')
    expect(periodicidadeDe('ANUAL')).toBe('anual')
    expect(periodicidadeDe('ANUIDADE')).toBe('anual')
    expect(periodicidadeDe('MENSAL')).toBe('mensal')

    const misto = 'ANUAL R$ 30,00'
    expect(formaDePagamento(misto)).toBeNull()
    expect(periodicidadeDe(misto)).toBe('anual')
  })

  it('procuram nos dois campos, na ordem que faz sentido para cada um', () => {
    expect(formaDePagamento('caminhao', 'BOLETO')).toBe('boleto')
    expect(periodicidadeDe('caminhao', 'MENSAL')).toBe('mensal')
  })

  it('erro de digitacao nao vira palpite', () => {
    // "AMUAL" esta na base. Virar "anual" seria adivinhar a intencao.
    expect(periodicidadeDe('AMUAL')).toBeNull()
    expect(formaDePagamento('qualquer coisa')).toBeNull()
  })
})

describe('dadosDoCliente', () => {
  const grupo = {
    id: 42,
    name: 'TRANSPORTES EXEMPLO LTDA',
    cpfcnpj: '11.222.333/0001-81',
    document: 'contrato assinado',
    email: 'contato@exemplo.com.br',
    phone: '11987654321',
    address: 'RUA DAS FLORES',
    postalcode: '1234 A',
    city: 'SAO PAULO',
    state: 'SAO PAULO',
    cep: '01310100',
    country: 'BRASIL ',
    contatourgencia: 'JOAO',
    tipocobranca: 'BOLETO',
    tipoplano: 'ANUIDADE',
    valorplano: 'R$ 300,00',
    datavencimento: '20 DE SETEMBRO',
    obsfinanceiro: 'paga adiantado',
  }

  it('preenche o cadastro inteiro a partir do grupo', () => {
    expect(dadosDoCliente(grupo)).toEqual({
      nome: 'TRANSPORTES EXEMPLO LTDA',
      cpf_cnpj: '11222333000181',
      email: 'contato@exemplo.com.br',
      telefone: '11987654321',
      endereco: 'RUA DAS FLORES',
      numero_endereco: '1234 A',
      cidade: 'SAO PAULO',
      estado: 'SP',
      cep: '01310100',
      pais: 'Brasil',
      contato_emergencia: 'JOAO',
      forma_pagamento: 'boleto',
      periodicidade: 'anual',
      valor_mensal: 300,
      dia_vencimento: 20,
      vencimento_plataforma: '20 DE SETEMBRO',
      plano_plataforma: 'ANUIDADE',
      obs_financeiro: 'paga adiantado',
    })
  })

  it('usa `document` como segundo lugar do CPF/CNPJ', () => {
    // Em 3 cadastros o documento esta em `document` e `cpfcnpj` esta vazio.
    const r = dadosDoCliente({ ...grupo, cpfcnpj: '', document: '529.982.247-25' })
    expect(r.cpf_cnpj).toBe('52998224725')
  })

  it('grupo so com nome nao inventa o resto', () => {
    const r = dadosDoCliente({ id: 1, name: 'CLIENTE NOVO' })
    expect(r.nome).toBe('CLIENTE NOVO')
    for (const campo of ['cpf_cnpj', 'email', 'telefone', 'cidade', 'estado', 'cep',
                         'forma_pagamento', 'periodicidade', 'valor_mensal',
                         'dia_vencimento'] as const) {
      expect(r[campo], campo).toBeNull()
    }
  })

  it('guarda o texto que nao deu para ler em vez de descarta-lo', () => {
    const r = dadosDoCliente({ ...grupo, datavencimento: '3 MESES' })
    expect(r.dia_vencimento).toBeNull()
    expect(r.vencimento_plataforma).toBe('3 MESES')
  })

  it('grupo sem nome nao entra vazio no cadastro', () => {
    expect(dadosDoCliente({ id: 9 }).nome).toBe('Sem nome')
  })
})
