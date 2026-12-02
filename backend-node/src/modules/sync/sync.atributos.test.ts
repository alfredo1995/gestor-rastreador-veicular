import { describe, it, expect } from 'vitest'
import {
  dadosDoDispositivo,
  dataDeInstalacao,
  consumoKmL,
  corDoTexto,
  anosDoTexto,
  municipioDoTexto,
  tecnologiaDoHardware,
  somenteOPreenchido,
  combinaComTermo,
  espelho,
  texto,
  dataHoraDaPlataforma,
  idsDeCerca,
  atributosCrus,
} from './sync.mapeamento.js'

/**
 * Os objetos abaixo sao registros REAIS de GET /api/devices da base do
 * cliente, copiados campo a campo. Servem de amarra: a traducao muda quando
 * alguem quiser, mas nao sem que estes casos concordem.
 */

/**
 * O exemplo que originou a mudanca: informacao espalhada por seis campos.
 * Copiado inteiro de GET /api/devices, com os campos somente-leitura
 * (`attributes`, `lastUpdate`, `positionId`, `geofenceIds`) que a resposta
 * sempre traz e a traducao ignorava.
 */
const SHI4E74 = {
  id: 40960, attributes: {}, groupId: 7396, name: 'SHI4E74',
  uniqueId: '865209075248675', status: 'offline',
  lastUpdate: '2026-08-17T12:28:51.597+00:00', positionId: 5488511643,
  geofenceIds: [], phone: '5516999516775', model: 'BRANCA  2023 ITUMBIARA',
  contact: 'MMC/ L200 TRITON SPO GL', category: 'car', disabled: false, photo: '',
  icc: '89553202100071539346', vendor: 'TRACKMAX', operator: 'ALGAR',
  hardware: 'TRACKMAX 4G', chassi: '', imeiequipamento: '', infoinstalacao: '',
  tech: 'DADOS PERDIDOS APOLLO', localInstall: '', dateInstall: '11-03-2025',
  central: '', contatocentral: '', acionarpr: '', infocomplementar: '',
  fuelconsumption: '9',
}

/** Rastreador sem veiculo identificado: nome e o proprio id do equipamento. */
const SEM_PLACA = {
  id: 49155, groupId: 0, name: 'ID 019808301380', uniqueId: '019808301380',
  status: 'offline', phone: '5511935612457', model: '', contact: '',
  category: null, disabled: false, icc: '89883030000105296732',
  vendor: 'TRACKMAX', operator: 'MAX', hardware: 'TRACKMAX 4G BUTTON',
  chassi: '', imeiequipamento: '86655083598559', infoinstalacao: '',
  tech: '', localInstall: '', dateInstall: '', central: '', contatocentral: '',
  acionarpr: '', infocomplementar: '', fuelconsumption: '1',
}

/** Trator: sem placa, sem chip e com a cidade escrita no fim do nome. */
const TRATOR = {
  id: 32805, groupId: 6472, name: 'JD 6125J 02 2024 SANTA MARIA',
  uniqueId: '031053866281', status: 'offline', phone: '5516989176017',
  model: 'JD 6125J 02 2024 SANTA MARIA', contact: 'JD 6125J 02 2024 SANTA MARIA',
  category: 'tractor', disabled: false, photo: '32805.jpeg', icc: '',
  vendor: '', operator: '', hardware: '', chassi: '', imeiequipamento: '',
  infoinstalacao: '', tech: '', localInstall: '', dateInstall: '',
  central: '', contatocentral: '', acionarpr: '', infocomplementar: '',
}

describe('o dispositivo inteiro, distribuido pelos campos do RASTOR', () => {
  it('SHI4E74: marca vem das observacoes, cor/ano/cidade do modelo, tudo em campo proprio', () => {
    const m = dadosDoDispositivo(SHI4E74)

    expect(m.veiculo).toEqual({
      placa: 'SHI4E74',
      // A marca estava escrita como codigo nas observacoes; o modelo vem junto
      // com ela, e nao do outro campo.
      marca: 'MITSUBISHI',
      modelo: 'L200 TRITON SPO GL',
      cor: 'BRANCO',
      ano: '2023',
      ano_fabricacao: '2023',
      ano_modelo: null,
      municipio: 'ITUMBIARA',
      chassi: null,
      tipo: 'CARRO',
      // O espelho, ao lado dos derivados. Os dois espacos de "BRANCA  2023"
      // sao os da plataforma e ficam onde estao: e conferindo esta coluna com
      // a tela dela que o operador sabe se as duas bases combinam.
      nome_plataforma: 'SHI4E74',
      descricao_plataforma: 'BRANCA  2023 ITUMBIARA',
      contato_plataforma: 'MMC/ L200 TRITON SPO GL',
      categoria: 'car',
    })

    // Os nove campos tecnicos que a sincronizacao descartava.
    expect(m.rastreador).toEqual({
      imei: '865209075248675',       // sem imeiequipamento, vale o uniqueId
      identificador: '865209075248675',
      modelo: 'TRACKMAX 4G',
      fabricante: 'TRACKMAX',
      tecnologia: '4G',
      tecnico: 'DADOS PERDIDOS APOLLO', // e o que o operador escreveu; nao e nosso papel corrigir
      local_instalacao: null,
      data_instalacao: new Date(Date.UTC(2025, 2, 11)),
      info_instalacao: null,
      central: null,
      contato_central: null,
      acionar_pr: null,
      info_complementar: null,
      consumo_km_l: 9,
      // O bloco que a plataforma so deixa ler.
      status_plataforma: 'offline',
      ultima_comunicacao: new Date('2026-08-17T12:28:51.597+00:00'),
      foto: null,                    // veio "", que e ausencia de foto
      position_id: 5488511643n,
      geofence_ids: null,            // veio [], que e nenhuma cerca
      atributos_plataforma: null,    // veio {}, que e o normal neste fork
    })

    expect(m.chip).toEqual({
      iccid: '89553202100071539346',
      numero: '5516999516775',
      telefone: '5516999516775',
      linha: '5516999516775',
      operadora: 'ALGAR',
      fornecedor: 'TRACKMAX',
    })
  })

  it('sem placa continua sem placa, e o IMEI real prevalece sobre o uniqueId', () => {
    const m = dadosDoDispositivo(SEM_PLACA)

    expect(m.veiculo.placa).toBeNull()
    expect(m.veiculo.modelo).toBeNull()
    expect(m.rastreador?.imei).toBe('86655083598559')
    expect(m.rastreador?.identificador).toBe('019808301380')
    expect(m.rastreador?.tecnico).toBeNull()
    expect(m.rastreador?.data_instalacao).toBeNull()
    expect(m.chip?.operadora).toBe('MAX')
  })

  it('trator: cidade no fim do nome, sem chip, e o equipamento sem hardware nao ganha modelo inventado', () => {
    const m = dadosDoDispositivo(TRATOR)

    expect(m.veiculo.marca).toBe('JOHN DEERE')
    expect(m.veiculo.modelo).toBe('6125J 02')
    expect(m.veiculo.ano).toBe('2024')
    expect(m.veiculo.municipio).toBe('SANTA MARIA')
    expect(m.veiculo.tipo).toBe('TRATOR')
    expect(m.chip).toBeNull()
    // Antes, sem hardware, o cadastro do rastreador herdava a descricao do
    // veiculo e o equipamento passava a se chamar "JD 6125J 02 2024 SANTA MARIA".
    expect(m.rastreador?.modelo).toBeNull()
    expect(m.rastreador?.tecnologia).toBeNull()
  })

  it('cor e ano tambem sao lidos das observacoes quando o modelo nao os traz', () => {
    const m = dadosDoDispositivo({
      id: 46091, groupId: 11016, name: 'EDQ3D69', uniqueId: '862667080051553',
      model: 'Fiat PALIO FIRE', contact: 'Vermelho 2011', category: 'car',
      icc: '89883030000105340969', operator: 'CHIP MAX', vendor: 'TRACKMAX',
      hardware: 'TRACKMAX 4G SPEED', tech: 'ADRIANO', dateInstall: '19-1-26',
      fuelconsumption: '9', phone: '5511935616880',
    })

    expect(m.veiculo.marca).toBe('FIAT')
    expect(m.veiculo.modelo).toBe('PALIO FIRE')
    expect(m.veiculo.cor).toBe('VERMELHO')
    expect(m.veiculo.ano).toBe('2011')
    expect(m.veiculo.municipio).toBeNull()
    expect(m.rastreador?.data_instalacao).toEqual(new Date(Date.UTC(2026, 0, 19)))
    expect(m.rastreador?.tecnologia).toBe('4G')
  })

  it('ano de fabricacao e de modelo separados quando vem no formato 2026/2027', () => {
    const m = dadosDoDispositivo({
      id: 50206, name: 'URX2C60', uniqueId: '862667083003486',
      model: 'FIAT/ FIORINO ENDURANCE', contact: 'BRANCA MODELO 2026/2027',
      category: 'pickup', hardware: 'TRACK MAX 4G SPEED', tech: 'ADRIANO',
      dateInstall: '03/08/2026', icc: '89883030000105328790', operator: 'CHIP MAX',
    })

    expect(m.veiculo.modelo).toBe('FIORINO ENDURANCE')
    expect(m.veiculo.cor).toBe('BRANCO')
    expect(m.veiculo.ano_fabricacao).toBe('2026')
    expect(m.veiculo.ano_modelo).toBe('2027')
    // "MODELO" e palavra de preenchimento, nao cidade.
    expect(m.veiculo.municipio).toBeNull()
  })

  it('a informacao da instalacao chega ao cadastro do rastreador', () => {
    const m = dadosDoDispositivo({
      id: 48140, name: 'BWC8F54', uniqueId: '861768077637684',
      model: 'FORD F4000', contact: '1981', category: 'pickup',
      icc: '89883030000105275769', operator: 'CHIP MAX', vendor: 'TRACKMAX',
      hardware: 'TRACKMAX 4G SPEED', infoinstalacao: 'DEBAIXO DO PAINEL',
      tech: 'ADRIANO', dateInstall: '06-05-026', fuelconsumption: '9',
      phone: '5511935620360',
    })

    expect(m.rastreador?.info_instalacao).toBe('DEBAIXO DO PAINEL')
    expect(m.rastreador?.tecnico).toBe('ADRIANO')
    // "026" e o 2026 que perdeu um digito na digitacao.
    expect(m.rastreador?.data_instalacao).toEqual(new Date(Date.UTC(2026, 4, 6)))
    expect(m.veiculo.ano).toBe('1981')
  })

  it('desativado na plataforma chega desativado aqui', () => {
    expect(dadosDoDispositivo({ ...SHI4E74, disabled: true }).ativo).toBe(false)
    expect(dadosDoDispositivo(SHI4E74).ativo).toBe(true)
  })
})

describe('data da instalacao, escrita como o operador quis', () => {
  it('aceita os formatos que a base real tem', () => {
    expect(dataDeInstalacao('11-03-2025')).toEqual(new Date(Date.UTC(2025, 2, 11)))
    expect(dataDeInstalacao('19/08/2024')).toEqual(new Date(Date.UTC(2024, 7, 19)))
    expect(dataDeInstalacao('12/09/25')).toEqual(new Date(Date.UTC(2025, 8, 12)))
    expect(dataDeInstalacao('19-1-26')).toEqual(new Date(Date.UTC(2026, 0, 19)))
    expect(dataDeInstalacao('06-05-026')).toEqual(new Date(Date.UTC(2026, 4, 6)))
  })

  it('o que nao e data vira nulo, sem chute', () => {
    expect(dataDeInstalacao('DADOS PERDIDOS')).toBeNull()
    expect(dataDeInstalacao('')).toBeNull()
    expect(dataDeInstalacao(null)).toBeNull()
    expect(dataDeInstalacao('31/02/2025')).toBeNull()  // dia que nao existe
    expect(dataDeInstalacao('13/13/2025')).toBeNull()
    expect(dataDeInstalacao('2025')).toBeNull()
  })
})

describe('consumo, cor, ano, cidade e tecnologia', () => {
  it('consumo so aceita numero dentro do que a coluna comporta', () => {
    expect(consumoKmL('9')).toBe(9)
    expect(consumoKmL('3,5')).toBe(3.5)
    expect(consumoKmL('')).toBeNull()
    expect(consumoKmL('SEM MEDIR')).toBeNull()
    expect(consumoKmL('0')).toBeNull()
    expect(consumoKmL('999999')).toBeNull()   // estouraria DECIMAL(6,2)
  })

  it('cor tem dicionario fechado e forma unica', () => {
    expect(corDoTexto('BRANCA  2023 ITUMBIARA')).toBe('BRANCO')
    expect(corDoTexto('Vermelho 2011')).toBe('VERMELHO')
    expect(corDoTexto('CINZA 2008')).toBe('CINZA')
    expect(corDoTexto('MERCEDES 1113 AZUL')).toBe('AZUL')
    expect(corDoTexto('PALIO FIRE')).toBeNull()
  })

  it('ano so na faixa plausivel — numero de modelo nao vira ano', () => {
    expect(anosDoTexto('MERCEDES 1113 AZUL').ano).toBeNull()
    expect(anosDoTexto('MF 275  1990').ano).toBe('1990')
    expect(anosDoTexto('BRANCA MODELO 2026/2027'))
      .toEqual({ ano: '2026', ano_fabricacao: '2026', ano_modelo: '2027' })
  })

  it('cidade so quando vem depois do ano e nao e cor, marca ou enfeite', () => {
    expect(municipioDoTexto('BRANCA 2023 ITUMBIARA', '2023')).toBe('ITUMBIARA')
    expect(municipioDoTexto('JD 6125J 02 2024 SANTA MARIA', '2024')).toBe('SANTA MARIA')
    expect(municipioDoTexto('FLH2237 HR 2013 BRANCA', '2013')).toBeNull()   // cor
    expect(municipioDoTexto('BRANCA MODELO 2026/2027', '2026')).toBeNull()  // enfeite
    expect(municipioDoTexto('CAMINHAO 2019 FORD', '2019')).toBeNull()       // marca
    expect(municipioDoTexto('PALIO FIRE', null)).toBeNull()                 // sem ano, sem cidade
  })

  it('tecnologia sai do nome do hardware, que e o unico lugar onde ela aparece', () => {
    expect(tecnologiaDoHardware('TRACKMAX 4G')).toBe('4G')
    expect(tecnologiaDoHardware('TRACK MAX 4G SPEED')).toBe('4G')
    expect(tecnologiaDoHardware('TRACKMAX 4G BUTTON')).toBe('4G')
    expect(tecnologiaDoHardware('')).toBeNull()
  })
})

describe('gravacao nao apaga o que a plataforma nao respondeu', () => {
  it('descarta nulo e vazio antes de escrever', () => {
    // Conta de perfil comum le tech, localInstall, icc e imeiequipamento como
    // null (guia de integracao, 4.5). Gravar esse null por cima apagaria o
    // cadastro bom a cada sincronizacao.
    expect(somenteOPreenchido({ tecnico: null, local_instalacao: '', modelo: 'TRACKMAX 4G' }))
      .toEqual({ modelo: 'TRACKMAX 4G' })
    expect(somenteOPreenchido({ consumo_km_l: 0 })).toEqual({ consumo_km_l: 0 })
  })
})

describe('o espelho: o valor exato da plataforma, para o relatorio bater', () => {
  it('nao colapsa espaco, nao apara borda e nao traduz', () => {
    // `texto()` normalizaria as tres coisas; aqui o ponto e o contrario.
    expect(espelho('BRANCA  2023 ITUMBIARA', 255)).toBe('BRANCA  2023 ITUMBIARA')
    expect(espelho(' com borda ', 255)).toBe(' com borda ')
    expect(espelho('car', 30)).toBe('car')
  })

  it('vazio e so-espaco viram nulo, e o excedente da coluna e cortado', () => {
    expect(espelho('', 255)).toBeNull()
    expect(espelho('   ', 255)).toBeNull()
    expect(espelho(null, 255)).toBeNull()
    expect(espelho('abcdef', 3)).toBe('abc')
  })

  it('nao "conserta" o que o derivado consertaria', () => {
    // O derivado le "-" como ausencia; o espelho nao opina — se a plataforma
    // mostra um tracinho na tela, a conferencia tem que mostrar o tracinho.
    expect(texto('-', 255)).toBeNull()
    expect(espelho('-', 255)).toBe('-')
  })

  it('a categoria fica no vocabulario da plataforma, e o tipo no nosso', () => {
    const m = dadosDoDispositivo(SHI4E74)
    expect(m.veiculo.categoria).toBe('car')
    expect(m.veiculo.tipo).toBe('CARRO')
  })

  it('foto vazia e nulo, foto de verdade e guardada', () => {
    expect(dadosDoDispositivo(SHI4E74).rastreador?.foto).toBeNull()
    expect(dadosDoDispositivo(TRATOR).rastreador?.foto).toBe('32805.jpeg')
  })

  it('lastUpdate ilegivel vira nulo em vez de data invalida', () => {
    expect(dataHoraDaPlataforma('2026-08-17T12:28:51.597+00:00'))
      .toEqual(new Date('2026-08-17T12:28:51.597+00:00'))
    expect(dataHoraDaPlataforma('')).toBeNull()
    expect(dataHoraDaPlataforma('nunca')).toBeNull()
    expect(dataHoraDaPlataforma(null)).toBeNull()
  })

  it('as cercas viram lista legivel; nenhuma cerca vira nulo', () => {
    expect(idsDeCerca([])).toBeNull()
    expect(idsDeCerca(null)).toBeNull()
    expect(idsDeCerca([7396, 7401])).toBe('7396,7401')
  })

  it('attributes so e guardado quando traz alguma coisa', () => {
    expect(atributosCrus({})).toBeNull()
    expect(atributosCrus(null)).toBeNull()
    expect(atributosCrus([1, 2])).toBeNull()
    expect(atributosCrus({ rg: '12345' })).toBe('{"rg":"12345"}')
  })

  it('o veiculo sem placa continua achavel pelo nome da plataforma', () => {
    // Sem esta coluna, "ID 019808301380" nao existia em lugar nenhum do
    // RASTOR: a placa e nula e o modelo tambem.
    const m = dadosDoDispositivo(SEM_PLACA)
    expect(m.veiculo.placa).toBeNull()
    expect(m.veiculo.nome_plataforma).toBe('ID 019808301380')
  })
})

describe('a marca, quando a origem nao a escreve por extenso', () => {
  const marcaDe = (model: string, contact = '') =>
    dadosDoDispositivo({ id: 1, name: 'ABC1234', uniqueId: '1', model, contact }).veiculo

  it('abreviacao e erro de digitacao da base real viram a marca certa', () => {
    // Cinco caminhoes vinham sem marca so por estarem escritos "MB".
    expect(marcaDe('MB 1620').marca).toBe('MERCEDES-BENZ')
    expect(marcaDe('MB ATEGO 2425').marca).toBe('MERCEDES-BENZ')
    expect(marcaDe('M BENS /1723').marca).toBe('MERCEDES-BENZ')
    expect(marcaDe('NEW HOLAND 6125J CONF').marca).toBe('NEW HOLLAND')  // um L so
    expect(marcaDe('M F 275').marca).toBe('MASSEY FERGUSON')
    expect(marcaDe('MARCOPOLO PARADISO').marca).toBe('MARCOPOLO')
  })

  it('a abreviacao e consumida, como qualquer marca de prefixo', () => {
    expect(marcaDe('MB 1620').modelo).toBe('1620')
    expect(marcaDe('M F 275').modelo).toBe('275')
  })

  it('o modelo revela a marca sem que o texto do modelo seja tocado', () => {
    // Aqui o texto FICA: "CARGO 815" virar "FORD 815" perderia o nome da linha.
    expect(marcaDe('CARGO 815 BRANCO').marca).toBe('FORD')
    expect(marcaDe('CARGO 815 BRANCO').modelo).toBe('CARGO 815')
    expect(marcaDe('CONST 24250').marca).toBe('VOLKSWAGEN')
    expect(marcaDe('CONST 24250').modelo).toBe('CONST 24250')
    expect(marcaDe('SAVEIRO').marca).toBe('VOLKSWAGEN')
    expect(marcaDe('HILUX SW4').marca).toBe('TOYOTA')
    expect(marcaDe('STRADA WORKING').marca).toBe('FIAT')
    expect(marcaDe('S10 LTZ').marca).toBe('CHEVROLET')
    expect(marcaDe('DUSTER 1.6').marca).toBe('RENAULT')
  })

  it('marca escrita ganha da deduzida', () => {
    // "FIAT DUSTER" nao existe, mas se a origem disser FIAT, e FIAT que vale:
    // o palpite nunca sobrepoe o que a plataforma afirmou.
    expect(marcaDe('FIAT DUSTER').marca).toBe('FIAT')
    expect(marcaDe('MMC/ L200 TRITON').marca).toBe('MITSUBISHI')
  })

  it('modelo que nao identifica marca continua sem marca', () => {
    // Inventar marca para "TRATOR" ou "ESCAVADEIRA" seria pior que deixar vazio.
    expect(marcaDe('TRATOR').marca).toBeNull()
    expect(marcaDe('ESCAVADEIRA HIDRAULICA').marca).toBeNull()
    expect(marcaDe('MICRO ONIBUS').marca).toBeNull()
    expect(marcaDe('PA CARREGADEIRA').marca).toBeNull()
  })
})

describe('achar um rastreador pelo nome que o operador usa', () => {
  it('acha pela placa, pelo IMEI e pelo identificador, ignorando caixa e separador', () => {
    expect(combinaComTermo(SHI4E74, 'SHI4E74')).toBe('exato')
    expect(combinaComTermo(SHI4E74, 'shi4e74')).toBe('exato')
    expect(combinaComTermo(SHI4E74, 'SHI-4E74')).toBe('exato')
    expect(combinaComTermo(SHI4E74, '865209075248675')).toBe('exato')
    expect(combinaComTermo(SHI4E74, '89553202100071539346')).toBe('exato')
  })

  it('acha a placa dentro de um nome composto', () => {
    const composto = { name: 'JEEP  EVW4D94  COMMANDER', uniqueId: '123' }
    expect(combinaComTermo(composto, 'EVW4D94')).toBe('exato')
    expect(combinaComTermo(composto, 'COMMANDER')).toBe('parcial')
  })

  it('nao combina com quem nao e', () => {
    expect(combinaComTermo(SHI4E74, 'ABC1234')).toBeNull()
    expect(combinaComTermo(SHI4E74, '')).toBeNull()
  })
})
