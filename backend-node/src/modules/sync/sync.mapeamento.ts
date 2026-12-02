/**
 * Traducao do dispositivo da plataforma para os campos do RASTOR.
 *
 * Tudo aqui e funcao pura: entra o objeto JSON que a TrackMax devolve em
 * GET /api/devices, sai o que vai para `vehicles`, `devices` e `chips`. Sem
 * banco, sem rede — o que permite testar a traducao contra registros reais da
 * base do cliente sem subir nada.
 *
 * A regra que vale para o arquivo inteiro: campo que a plataforma nao souber
 * responder vira NULO, nunca lixo. Um veiculo sem placa, uma instalacao sem
 * data e um rastreador sem tecnico sao fatos comuns nesta operacao; inventar
 * valor para eles e pior do que deixar em branco, porque o vazio o operador
 * enxerga e corrige.
 */

/** Corta no limite da coluna. Rotulo longo nao pode abortar a importacao. */
export function ate(valor: string | null, limite: number): string | null {
  if (valor === null) return null
  return valor.length > limite ? valor.slice(0, limite) : valor
}

/**
 * Texto aproveitavel, ja no limite da coluna. Vazio, espaco em branco e
 * tracinho solto — que e como o operador escreve "nao tem" — viram nulo.
 */
export function texto(valor: unknown, limite: number): string | null {
  const s = String(valor ?? '').replace(/\s+/g, ' ').trim()
  if (!s || s === '-' || s === '--' || s === 'N/A') return null
  return ate(s, limite)
}

/**
 * O valor como a plataforma o devolveu, sem tocar em nada.
 *
 * Diferente de `texto()` de proposito: aqui NAO se colapsa espaco duplo, nao
 * se apara a borda e nao se traduz. "BRANCA  2023 ITUMBIARA" tem que chegar ao
 * relatorio com os dois espacos, senao a conferencia lado a lado com a tela da
 * plataforma acusa diferenca onde nao ha.
 *
 * So duas coisas mudam: valor vazio ou so espaco vira nulo (a coluna fica em
 * branco, e nao com uma string de nada), e o excedente do limite e cortado,
 * porque um rotulo comprido nao pode abortar a importacao inteira.
 */
export function espelho(valor: unknown, limite: number): string | null {
  const s = String(valor ?? '')
  if (!s.trim()) return null
  return ate(s, limite)
}

/**
 * Momento da ultima comunicacao, como a plataforma envia em `lastUpdate`:
 * ISO 8601 com fuso ("2026-08-17T12:28:51.597+00:00"). Data ilegivel vira
 * nulo — a coluna em branco diz "nunca comunicou", e uma data invalida nao
 * diria nada.
 */
export function dataHoraDaPlataforma(valor: unknown): Date | null {
  const s = String(valor ?? '').trim()
  if (!s) return null
  const d = new Date(s)
  return Number.isNaN(d.getTime()) ? null : d
}

/**
 * As cercas do dispositivo viram uma lista legivel ("7396,7401").
 *
 * E espelho, nao vinculo: o RASTOR tem `geofence_vehicles` para o vinculo de
 * verdade, e sobrescrever aquilo com o que a plataforma acha seria a
 * sincronizacao mandando em cadastro que nao e dela. Aqui e so para o operador
 * conferir se os dois lados combinam.
 */
export function idsDeCerca(valor: unknown): string | null {
  if (!Array.isArray(valor) || !valor.length) return null
  const ids = valor.map((v) => String(v ?? '').trim()).filter(Boolean)
  return ids.length ? ate(ids.join(','), 255) : null
}

/**
 * O mapa `attributes`, cru, quando ele traz alguma coisa.
 *
 * O fork da TrackMax promoveu os campos de frota a colunas nativas (docs/13,
 * 4.1), entao na pratica este mapa chega vazio — mas quando nao chega, o que
 * esta la dentro e dado que ninguem mais guarda. Vale o JSON inteiro: inventar
 * colunas para chaves que variam por instalacao seria pior.
 */
export function atributosCrus(valor: unknown): string | null {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return null
  if (!Object.keys(valor as Record<string, unknown>).length) return null
  try {
    return ate(JSON.stringify(valor), 65535)
  } catch {
    return null
  }
}

/**
 * A placa do veiculo, quando o nome do dispositivo carrega uma.
 *
 * Na plataforma, `uniqueId` e o identificador do RASTREADOR (IMEI na maioria
 * dos casos) e `name` e o rotulo que o operador digitou — que normalmente e a
 * placa, mas nem sempre: quando o veiculo nao tem placa cadastrada, o nome vem
 * como "ID 019808301380".
 *
 * Gravar `uniqueId` em `placa` era o que a sincronizacao fazia, e alem de
 * errado no significado nao cabia: `placa` e VARCHAR(10) e 328 dos 401
 * dispositivos da primeira base real tinham IMEI de 15 caracteres. Como a
 * importacao roda em transacao, UM registro grande derrubava os 401 — e o erro
 * ("value too long for column placa") nao dizia que o campo de origem estava
 * trocado.
 *
 * Nome que nao e placa vira NULO em vez de virar lixo truncado: veiculo sem
 * placa e um fato, e o IMEI continua guardado no dispositivo.
 */
export function placaDoNome(nome: string): string | null {
  const texto = String(nome ?? '').toUpperCase()

  // A placa raramente vem sozinha. O operador escreve "JEEP  EVW4D94
  // COMMANDER", "BPB-8406 D20", "GBW7E89  VOLVO TRUCK" — e a primeira versao
  // desta funcao exigia que o nome INTEIRO fosse a placa, entao descartava
  // todos esses. Procurar a placa DENTRO do texto recuperou dezenas de
  // veiculos que apareciam sem placa no painel.
  //
  // Mercosul primeiro por ser o padrao mais especifico: ABC1D23 tambem casaria
  // parcialmente com a regra antiga se ela fosse testada antes.
  const MERCOSUL = /\b([A-Z]{3})[- ]?(\d)([A-Z])(\d{2})\b/
  const ANTIGA = /\b([A-Z]{3})[- ]?(\d{4})\b/

  const m = texto.match(MERCOSUL) ?? texto.match(ANTIGA)
  if (!m) return null

  return m.slice(1).join('')
}

/**
 * Tipo do veiculo. A plataforma usa o vocabulario do Traccar, em ingles.
 */
const CATEGORIA_PT: Record<string, string> = {
  car: 'CARRO', truck: 'CAMINHAO', bus: 'ONIBUS', motorcycle: 'MOTO',
  scooter: 'MOTO', van: 'VAN', pickup: 'PICAPE', tractor: 'TRATOR',
  offroad: 'OFFROAD', boat: 'BARCO', trailer: 'REBOQUE', bicycle: 'BICICLETA',
  person: 'PESSOA', animal: 'ANIMAL', helicopter: 'HELICOPTERO', plane: 'AVIAO',
  crane: 'GUINDASTE', train: 'TREM', tram: 'BONDE', ship: 'NAVIO',
}

export function tipoDoVeiculo(categoria: unknown): string | null {
  const c = String(categoria ?? '').trim().toLowerCase()
  return c ? (CATEGORIA_PT[c] ?? c.toUpperCase()) : null
}

/**
 * Marcas reconhecidas no inicio da descricao. Lista de prefixos, ordenada por
 * tamanho na comparacao para que "M BENZ" ganhe de "M" e "VW/" de "VW".
 */
const MARCAS: Array<[RegExp, string]> = [
  [/^(VOLKSWAGEN|VW)\b\/?/, 'VOLKSWAGEN'],
  // "M BENS" e "MERCEDS" nao sao outra marca: sao Mercedes escrito com a mao
  // que digitou. Sao os erros vistos na base real, nao correcao especulativa.
  [/^(MERCEDES(-| )?BEN[ZS]|MERCEDS|M\.? ?BEN[ZS]|MBEN[ZS]|MERCEDES)\b/, 'MERCEDES-BENZ'],
  [/^(CHEVROLET|GM)\b/, 'CHEVROLET'],
  [/^(MASSEY ?FERG[UO]N?SON|MASSEY)\b/, 'MASSEY FERGUSON'],
  // HOLAND com um L so e como metade da frota agricola desta base esta escrita.
  [/^(NEW ?HOLL?AND)\b/, 'NEW HOLLAND'],
  [/^(JOHN ?DEERE)\b/, 'JOHN DEERE'],
  [/^(MARCOPOLO)\b/, 'MARCOPOLO'],
  // Codigos e abreviacoes que aparecem escritos a mao nesta operacao.
  [/^(MMC)\b\/?/, 'MITSUBISHI'],
  [/^(JD)\b/, 'JOHN DEERE'],
  [/^(M ?F)\b/, 'MASSEY FERGUSON'],
  [/^(MB)\b\/?/, 'MERCEDES-BENZ'],
  [/^(NH)\b/, 'NEW HOLLAND'],
  [/^(FIAT|FORD|TOYOTA|HONDA|HYUNDAI|RENAULT|NISSAN|VOLVO|SCANIA|IVECO|MAN|JEEP|PEUGEOT|CITROEN|KIA|MITSUBISHI|YAMAHA|SUZUKI|AUDI|BMW|JAC|CHERY|CAOA|RAM|DAF|AGRALE|VALTRA|SHINERAY|DAFRA|TRAXX|LAND ?ROVER|MERCEDES)\b/, ''],
]

/**
 * Modelos que dizem a marca sem escreve-la.
 *
 * Boa parte desta frota esta cadastrada so pelo modelo: "SAVEIRO", "HILUX",
 * "CARGO 815", "CONST 24250". Nao ha marca no texto de origem, e a regra
 * conservadora acima devolvia marca vazia para 173 dos 401 veiculos — o que e
 * honesto, mas deixa a coluna inutil para filtrar.
 *
 * Aqui a marca e DEDUZIDA do modelo, e por isso duas cautelas:
 *
 * 1. So entram nomes de uma marca so no mercado brasileiro. "CARGO" e Ford e
 *    mais nada; "RANGER" ficou de fora porque a Ford e a Polaris usam o nome.
 * 2. O texto NAO e consumido. Marca de prefixo tira a palavra do modelo
 *    ("FORD F4000" -> FORD + "F4000"); aqui ela fica, senao "CARGO 815"
 *    viraria "FORD 815" e o operador perderia o nome da linha.
 *
 * O espelho guarda o texto original de qualquer forma, entao um palpite errado
 * aqui nao destroi informacao — some do filtro, nao do cadastro.
 */
const MARCA_PELO_MODELO: Array<[RegExp, string]> = [
  [/\b(SAVEIRO|GOL|KOMBI|PARATI|VOYAGE|CONSTELLATION|CONST|WORKER|DELIVERY)\b/, 'VOLKSWAGEN'],
  [/\b(CARGO|F ?-? ?4000|F ?-? ?1000|FIESTA|KA)\b/, 'FORD'],
  [/\b(L ?200|PAJERO|OUTLANDER)\b/, 'MITSUBISHI'],
  [/\b(HILUX|COROLLA|ETIOS|BANDEIRANTE)\b/, 'TOYOTA'],
  [/\b(STRADA|DOBLO|UNO|PALIO|FIORINO|TORO|DUCATO|SIENA)\b/, 'FIAT'],
  [/\b(S ?-? ?10|D ?-? ?20|ONIX|MONTANA|CELTA|CORSA|BLAZER)\b/, 'CHEVROLET'],
  [/\b(DUSTER|SANDERO|MASTER|LOGAN|KANGOO)\b/, 'RENAULT'],
  [/\b(HR|HB ?20|CRETA|TUCSON)\b/, 'HYUNDAI'],
  [/\b(ATEGO|AXOR|ACCELO|SPRINTER)\b/, 'MERCEDES-BENZ'],
]

export function marcaPeloModelo(texto: string): string | null {
  const t = String(texto ?? '').toUpperCase()
  for (const [padrao, marca] of MARCA_PELO_MODELO) {
    if (padrao.test(t)) return marca
  }
  return null
}

/**
 * Separa marca e modelo da descricao livre que a plataforma guarda em `model`.
 *
 * Ali cabe tudo o que o operador digitou: "Fiat PALIO FIRE", "Toyota corolla",
 * "BZT8E51 MERCEDES 1113 AZUL", "BRANCA 2023 ITUMBIARA". Nao ha campo separado
 * de marca do outro lado.
 *
 * O que o RASTOR mostrava antes nao vinha daqui: a sincronizacao gravava o
 * NOME DO DISPOSITIVO no campo modelo, entao a coluna Marca/Modelo exibia
 * "ID 019808301380" — o identificador do equipamento no lugar do veiculo.
 *
 * A separacao e conservadora de proposito: so reconhece marca quando a
 * descricao COMECA com uma conhecida. Sem correspondencia, a marca fica vazia
 * e a descricao inteira vai para o modelo — melhor um campo em branco do que
 * uma marca inventada a partir de "BRANCA 2023 ITUMBIARA", que e cor, ano e
 * cidade.
 */
export function marcaEModelo(descricao: string, placa: string | null): { marca: string | null; modelo: string | null } {
  let texto = String(descricao ?? '').replace(/\s+/g, ' ').trim().toUpperCase()
  if (!texto) return { marca: null, modelo: null }

  // A placa as vezes vem repetida no comeco da descricao.
  if (placa && texto.startsWith(placa)) texto = texto.slice(placa.length).trim()
  if (!texto) return { marca: null, modelo: null }

  for (const [padrao, canonico] of MARCAS) {
    const m = texto.match(padrao)
    if (!m) continue
    const marca = canonico || m[1]!.replace(/\s+/g, ' ')
    const resto = texto.slice(m[0].length).trim()
    return { marca, modelo: resto || null }
  }

  return { marca: null, modelo: texto }
}

/**
 * Cores reconhecidas, com a forma canonica gravada.
 *
 * O operador escreve "BRANCA", "Branco", "BRANCA MODELO 2026/2027" — a coluna
 * `cor` so serve para filtrar se as variacoes convergirem, entao o feminino e
 * o plural caem na mesma palavra.
 *
 * Dicionario fechado de proposito: so vira cor o que esta nesta lista. "ROSA"
 * ficou de fora por ser nome de pessoa e de cidade com frequencia maior do que
 * cor de veiculo nesta base.
 */
const CORES: Array<[RegExp, string]> = [
  [/\bBRANC[OA]S?\b/, 'BRANCO'],
  [/\bPRET[OA]S?\b/, 'PRETO'],
  [/\bPRATA\b/, 'PRATA'],
  [/\bCINZ[AO]\b/, 'CINZA'],
  [/\bVERMELH[OA]S?\b/, 'VERMELHO'],
  [/\bAZUL\b/, 'AZUL'],
  [/\bVERDE\b/, 'VERDE'],
  [/\bAMAREL[OA]S?\b/, 'AMARELO'],
  [/\bMARROM\b/, 'MARROM'],
  [/\bBEGE\b/, 'BEGE'],
  [/\bDOURAD[OA]S?\b/, 'DOURADO'],
  [/\bLARANJA\b/, 'LARANJA'],
  [/\bVINHO\b/, 'VINHO'],
  [/\bGRAFITE\b/, 'GRAFITE'],
  [/\bCHUMBO\b/, 'CHUMBO'],
  [/\bBRONZE\b/, 'BRONZE'],
]

export function corDoTexto(descricao: string): string | null {
  const t = String(descricao ?? '').toUpperCase()
  for (const [padrao, canonica] of CORES) {
    if (padrao.test(t)) return canonica
  }
  return null
}

/** Ano solto (1950-2049). Fora dessa faixa e numero de modelo, nao ano. */
const ANO = /\b(19[5-9]\d|20[0-4]\d)\b/
/** Par fabricacao/modelo, como o operador escreve: "MODELO 2026/2027". */
const PAR_ANOS = /\b(19[5-9]\d|20[0-4]\d)\s*[/-]\s*(19[5-9]\d|20[0-4]\d)\b/

export interface Anos {
  ano: string | null
  ano_fabricacao: string | null
  ano_modelo: string | null
}

/**
 * Ano de fabricacao e de modelo a partir do texto livre.
 *
 * "1113 AZUL" nao produz ano: 1113 e o modelo do caminhao Mercedes, e a faixa
 * fechada em 1950-2049 e justamente o que separa um do outro.
 */
export function anosDoTexto(descricao: string): Anos {
  const t = String(descricao ?? '').toUpperCase()

  const par = t.match(PAR_ANOS)
  if (par) {
    return { ano: par[1]!, ano_fabricacao: par[1]!, ano_modelo: par[2]! }
  }

  const um = t.match(ANO)
  if (um) return { ano: um[1]!, ano_fabricacao: um[1]!, ano_modelo: null }

  return { ano: null, ano_fabricacao: null, ano_modelo: null }
}

/**
 * Palavras que aparecem no texto sem serem nome de cidade. Sem esta lista,
 * "BRANCA MODELO 2026/2027" cadastraria um veiculo no municipio de "MODELO".
 */
const NAO_E_CIDADE = new Set([
  'MODELO', 'ANO', 'COR', 'PLACA', 'VEICULO', 'CARRO', 'MOTO', 'CAMINHAO',
  'ONIBUS', 'TRATOR', 'CAMINHONETE', 'PICAPE', 'CAVALO', 'CARRETA', 'MAQUINA',
  'DADOS', 'PERDIDOS', 'SEM', 'INFO', 'PORTAS', 'NOVO', 'NOVA', 'USADO',
  'TESTE', 'DIESEL', 'FLEX', 'GNV', 'ALCOOL', 'GASOLINA', 'TON', 'CV',
])

/**
 * O municipio, quando ele vem depois do ano.
 *
 * Nao existe campo de cidade do outro lado; quando ela aparece e no fim da
 * descricao, depois do ano: "BRANCA 2023 ITUMBIARA", "JD 6125J 02 2024 SANTA
 * MARIA". A posicao e o unico sinal confiavel — sem ela, qualquer palavra
 * desconhecida viraria cidade, e "PALIO FIRE" cadastraria o municipio de FIRE.
 *
 * Por isso a regra e estreita: so olha o que sobra DEPOIS do ano, descarta cor,
 * marca e palavra de preenchimento, e desiste se sobrar mais de tres palavras
 * (a essa altura ja nao e um nome de cidade, e sim descricao solta).
 */
export function municipioDoTexto(descricao: string, ano: string | null): string | null {
  if (!ano) return null
  const t = String(descricao ?? '').toUpperCase()

  const i = t.lastIndexOf(ano)
  if (i < 0) return null

  let resto = t.slice(i + ano.length)
  // Descarta a segunda metade do par "2026/2027".
  resto = resto.replace(/^\s*[/-]\s*\d{4}/, '')
  for (const [padrao] of CORES) {
    resto = resto.replace(new RegExp(padrao.source, 'g'), ' ')
  }

  const palavras = resto.split(/[^A-Z]+/).filter((p) => p.length >= 3 && !NAO_E_CIDADE.has(p))
  if (!palavras.length || palavras.length > 3) return null

  const nome = palavras.join(' ')
  // "2019 FORD" nao e cidade nenhuma.
  if (MARCAS.some(([padrao]) => padrao.test(nome))) return null

  return ate(nome, 100)
}

/**
 * Tira do modelo o que ja virou campo proprio.
 *
 * Sem isto, "BRANCA 2023 ITUMBIARA" ficaria repetido inteiro na coluna modelo
 * ao mesmo tempo em que cor, ano e municipio ganham suas colunas — e a tela
 * mostraria a mesma informacao quatro vezes.
 */
export function modeloSemOsCamposProprios(
  modelo: string | null,
  extras: { cor: string | null; anos: Anos; municipio: string | null }
): string | null {
  if (!modelo) return null
  let t = modelo.toUpperCase()

  if (extras.cor) {
    for (const [padrao, canonica] of CORES) {
      if (canonica === extras.cor) t = t.replace(new RegExp(padrao.source, 'g'), ' ')
    }
  }
  if (extras.municipio) t = t.replace(extras.municipio, ' ')
  for (const ano of [extras.anos.ano_fabricacao, extras.anos.ano_modelo, extras.anos.ano]) {
    if (ano) t = t.replace(new RegExp(`\\b${ano}\\b`, 'g'), ' ')
  }

  // Sobra do par de anos ("/", "-") e pontuacao solta nas bordas.
  t = t.replace(/\s+/g, ' ').replace(/^[\s/,.-]+|[\s/,.-]+$/g, '').trim()
  return t || null
}

/**
 * Data da instalacao a partir do que o operador digitou.
 *
 * A plataforma guarda `dateInstall` como TEXTO LIVRE, e a base real traz de
 * tudo: "11-03-2025", "19/08/2024", "12/09/25", "19-1-26", "06-05-026" e
 * "DADOS PERDIDOS". Dia primeiro sempre — e escrita brasileira.
 *
 * Ano de dois ou tres digitos vira 20xx ("026" e o "2026" que perdeu um
 * digito no caminho). O que nao for data vira nulo, sem tentativa de adivinhar.
 */
export function dataDeInstalacao(valor: unknown): Date | null {
  const s = String(valor ?? '').trim()
  const m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{1,4})$/)
  if (!m) return null

  const dia = Number(m[1])
  const mes = Number(m[2])
  const ano = m[3]!.length <= 3 ? 2000 + (Number(m[3]) % 100) : Number(m[3])

  if (dia < 1 || dia > 31 || mes < 1 || mes > 12) return null
  if (ano < 1990 || ano > 2100) return null

  const d = new Date(Date.UTC(ano, mes - 1, dia))
  // Recusa 31/02 e afins, que o Date aceitaria virando 03/03.
  if (d.getUTCMonth() !== mes - 1 || d.getUTCDate() !== dia) return null
  return d
}

/**
 * Consumo em km/l. A plataforma guarda como string ("9", "10", "3,5") e a
 * coluna e DECIMAL(6,2) — o que nao for numero positivo dentro do limite da
 * coluna vira nulo em vez de derrubar a importacao inteira.
 */
export function consumoKmL(valor: unknown): number | null {
  const s = String(valor ?? '').trim().replace(',', '.')
  if (!/^\d{1,4}(\.\d{1,2})?$/.test(s)) return null
  const n = Number(s)
  return n > 0 && n < 10000 ? n : null
}

/**
 * A tecnologia do rastreador sai do nome do hardware: "TRACKMAX 4G",
 * "TRACK MAX 4G SPEED". E o unico lugar onde ela aparece — a coluna
 * `tecnologia` do RASTOR estava vazia em toda a base importada.
 */
export function tecnologiaDoHardware(hardware: unknown): string | null {
  const m = String(hardware ?? '').toUpperCase().match(/\b(2G|3G|4G|5G|LTE|CAT ?M1|NB-?IOT|SATELITE)\b/)
  return m ? m[1]!.replace(/\s+/g, '') : null
}

/**
 * O veiculo em duas camadas.
 *
 * Os primeiros campos sao DERIVADOS — o que a leitura do texto livre da
 * plataforma conseguiu separar, e e por eles que se filtra e se busca.
 *
 * Os quatro ultimos sao o ESPELHO: o valor exato que a plataforma devolveu,
 * intocado. E por eles que o relatorio do RASTOR bate com a tela da
 * plataforma. Um nao substitui o outro; derivar sem guardar o original foi
 * justamente o que fazia as duas listas nao casarem.
 */
export interface VeiculoMapeado {
  placa: string | null
  marca: string | null
  modelo: string | null
  cor: string | null
  ano: string | null
  ano_fabricacao: string | null
  ano_modelo: string | null
  municipio: string | null
  chassi: string | null
  tipo: string | null
  /** `name` — como o dispositivo se chama la. */
  nome_plataforma: string | null
  /** `model` — a descricao livre, inteira. */
  descricao_plataforma: string | null
  /** `contact` — as observacoes, inteiras. */
  contato_plataforma: string | null
  /** `category` — no vocabulario da plataforma ("car"), nao no nosso. */
  categoria: string | null
}

export interface RastreadorMapeado {
  imei: string
  identificador: string | null
  modelo: string | null
  fabricante: string | null
  tecnologia: string | null
  tecnico: string | null
  local_instalacao: string | null
  data_instalacao: Date | null
  info_instalacao: string | null
  central: string | null
  contato_central: string | null
  acionar_pr: string | null
  info_complementar: string | null
  consumo_km_l: number | null
  /**
   * Espelho do que a plataforma so deixa LER (docs/13, 4.1). Nada aqui e
   * editavel no painel: a fonte da verdade e o outro lado, e a proxima
   * sincronizacao sobrescreveria qualquer correcao feita a mao.
   */
  status_plataforma: string | null
  ultima_comunicacao: Date | null
  foto: string | null
  position_id: bigint | null
  geofence_ids: string | null
  atributos_plataforma: string | null
}

export interface ChipMapeado {
  iccid: string
  numero: string | null
  telefone: string | null
  linha: string | null
  operadora: string | null
  fornecedor: string | null
}

export interface DispositivoMapeado {
  ext_id: number
  nome: string
  unique_id: string
  group_id: number | null
  ativo: boolean
  veiculo: VeiculoMapeado
  rastreador: RastreadorMapeado | null
  chip: ChipMapeado | null
}

/**
 * O dispositivo da plataforma, inteiro, distribuido pelos campos do RASTOR.
 *
 * O fork da TrackMax promoveu 16 campos de frota a colunas nativas (guia de
 * integracao, secao 4.1) e a sincronizacao aproveitava sete deles. O resto —
 * tecnico, local e data da instalacao, central, pronta-resposta, consumo —
 * chegava em toda resposta e era descartado, entao o painel exigia redigitar a
 * mao o que a plataforma ja sabia.
 *
 * Um cuidado que vale para tudo que sai daqui: campo ausente e NULO, e quem
 * grava trata nulo como "nao mexe". Contas de perfil comum recebem `tech`,
 * `localInstall`, `icc`, `imeiequipamento` e mais sete campos como null na
 * LEITURA (secao 4.5 do guia) — gravar esse nulo por cima apagaria dado bom a
 * cada sincronizacao rodada com a credencial errada.
 */
export function dadosDoDispositivo(d: Record<string, unknown>): DispositivoMapeado {
  const uniqueId = String(d.uniqueId ?? '')
  const nome = String(d.name ?? uniqueId)
  const descricao = texto(d.model, 255) ?? ''
  const contato = texto(d.contact, 255) ?? ''

  const placa = placaDoNome(nome)

  // `model` e o campo de modelo do veiculo, mas nesta base ele costuma trazer
  // cor, ano e cidade ("BRANCA 2023 ITUMBIARA"), enquanto a marca real ficou
  // nas observacoes ("MMC/ L200 TRITON SPO GL"). Entao: tenta o campo proprio
  // e, se ele nao revelar marca, tenta as observacoes antes de desistir.
  const doModelo = marcaEModelo(descricao, placa)
  const doContato = doModelo.marca ? null : marcaEModelo(contato, placa)

  // O modelo acompanha a marca. No SHI4E74 real, `model` traz "BRANCA 2023
  // ITUMBIARA" e `contact` traz "MMC/ L200 TRITON SPO GL": pegar a marca de um
  // texto e o modelo do outro cadastrava uma Mitsubishi modelo "BRANCA 2023
  // ITUMBIARA". Quando nenhum dos dois tem marca, vale o campo proprio.
  const fonte = doModelo.marca ? doModelo : (doContato?.marca ? doContato : doModelo)
  const modeloBruto = fonte.modelo ?? doContato?.modelo ?? null

  // Marca escrita ganha da deduzida, sempre. So quando nenhum dos dois textos
  // nomeia a marca e que o modelo responde por ela ("SAVEIRO" -> VOLKSWAGEN) —
  // e essa deducao nao mexe no texto do modelo.
  const marca = fonte.marca ?? marcaPeloModelo(modeloBruto ?? '') ?? marcaPeloModelo(contato)

  // Cor e ano tanto podem estar na descricao quanto nas observacoes
  // ("Vermelho 2011", "CINZA 2008" vem em `contact`). Municipio so sai do
  // texto de onde o ano veio — misturar as duas origens produziria cidade de
  // uma frase com ano de outra.
  const cor = corDoTexto(descricao) ?? corDoTexto(contato)
  const anosDescricao = anosDoTexto(descricao)
  const anos = anosDescricao.ano ? anosDescricao : anosDoTexto(contato)
  const origemDoAno = anosDescricao.ano ? descricao : contato
  const municipio = municipioDoTexto(origemDoAno, anos.ano)

  const veiculo: VeiculoMapeado = {
    placa,
    marca: ate(marca, 100),
    modelo: ate(modeloSemOsCamposProprios(modeloBruto, { cor, anos, municipio }), 100),
    cor: ate(cor, 30),
    ano: anos.ano,
    ano_fabricacao: anos.ano_fabricacao,
    ano_modelo: anos.ano_modelo,
    municipio,
    chassi: texto(d.chassi, 50),
    tipo: ate(tipoDoVeiculo(d.category), 50),
    // Daqui para baixo, o valor cru. `d.name` e nao `nome` porque `nome` ja
    // caiu para uniqueId quando o dispositivo nao tem nome — e o espelho tem
    // que mostrar o campo vazio que a plataforma mostra.
    nome_plataforma: espelho(d.name, 255),
    descricao_plataforma: espelho(d.model, 255),
    contato_plataforma: espelho(d.contact, 255),
    categoria: espelho(d.category, 30),
  }

  // O RASTREADOR e o CHIP. A plataforma guarda os dois no mesmo objeto, em
  // colunas nativas do fork:
  //   imeiequipamento  IMEI real do rastreador
  //   hardware         modelo do rastreador
  //   icc / operator / phone / vendor   dados do chip
  //
  // `uniqueId` NAO e o IMEI em todos os casos: 66 dispositivos da primeira
  // base real usavam um id de 12 digitos, com o IMEI de verdade em
  // `imeiequipamento`. Gravar uniqueId como IMEI deixava o cadastro com um
  // numero que nao existe no aparelho.
  const imei = texto(d.imeiequipamento, 20) ?? ate(uniqueId, 20)
  const hardware = texto(d.hardware, 50)
  const fornecedor = texto(d.vendor, 100)

  const rastreador: RastreadorMapeado | null = imei
    ? {
        imei,
        identificador: ate(uniqueId, 50),
        // So `hardware` descreve o rastreador. A versao anterior caia para
        // `model` e depois para o nome do dispositivo quando hardware vinha
        // vazio, e o cadastro do equipamento acabava chamado "Fiat PALIO FIRE"
        // ou "ID 019808301380".
        modelo: hardware,
        fabricante: ate(fornecedor, 50),
        tecnologia: tecnologiaDoHardware(hardware),
        tecnico: texto(d.tech, 100),
        local_instalacao: texto(d.localInstall, 255),
        data_instalacao: dataDeInstalacao(d.dateInstall),
        info_instalacao: texto(d.infoinstalacao, 65535),
        central: texto(d.central, 100),
        contato_central: texto(d.contatocentral, 100),
        acionar_pr: texto(d.acionarpr, 255),
        info_complementar: texto(d.infocomplementar, 65535),
        consumo_km_l: consumoKmL(d.fuelconsumption),
        status_plataforma: espelho(d.status, 20),
        ultima_comunicacao: dataHoraDaPlataforma(d.lastUpdate),
        foto: espelho(d.photo, 255),
        position_id: d.positionId ? BigInt(Number(d.positionId)) : null,
        geofence_ids: idsDeCerca(d.geofenceIds),
        atributos_plataforma: atributosCrus(d.attributes),
      }
    : null

  const iccid = texto(d.icc, 30)
  const linha = String(d.phone ?? '').replace(/\D/g, '')
  const chip: ChipMapeado | null = iccid
    ? {
        iccid,
        numero: ate(linha, 20) || null,
        telefone: ate(linha, 20) || null,
        linha: ate(linha, 20) || null,
        operadora: texto(d.operator, 50),
        fornecedor,
      }
    : null

  return {
    ext_id: Number(d.id ?? 0),
    nome,
    unique_id: uniqueId,
    group_id: d.groupId ? Number(d.groupId) : null,
    ativo: !d.disabled,
    veiculo,
    rastreador,
    chip,
  }
}

/**
 * Descarta as chaves nulas antes de gravar.
 *
 * Toda escrita da sincronizacao passa por aqui: o que a plataforma nao mandou
 * fica como esta no RASTOR. E o que impede a rotina de apagar a correcao que o
 * operador fez a mao — e, principalmente, de zerar os onze campos que a API
 * devolve nulos quando lidos por conta de perfil comum.
 */
export function somenteOPreenchido<T extends Record<string, unknown>>(dados: T): Partial<T> {
  const out: Partial<T> = {}
  for (const [k, v] of Object.entries(dados)) {
    if (v !== null && v !== undefined && v !== '') out[k as keyof T] = v as T[keyof T]
  }
  return out
}

/**
 * O dispositivo se reconhece por qualquer um dos seus nomes.
 *
 * Quem opera pensa na placa ("SHI4E74"), quem esta no galpao pensa no IMEI, e
 * o nome na plataforma as vezes traz os dois junto com o modelo. Comparar
 * ignorando espaco, hifen e caixa faz "shi4e74", "SHI-4E74" e
 * "JEEP EVW4D94 COMMANDER" acharem o mesmo registro.
 */
export function combinaComTermo(d: Record<string, unknown>, termo: string): 'exato' | 'parcial' | null {
  const chave = (s: unknown) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  const alvo = chave(termo)
  if (!alvo) return null

  const nome = String(d.name ?? '')
  const candidatos = [nome, placaDoNome(nome) ?? '', d.uniqueId, d.imeiequipamento, d.icc, d.phone]
    .map(chave)
    .filter(Boolean)

  if (candidatos.some((c) => c === alvo)) return 'exato'
  if (candidatos.some((c) => c.includes(alvo))) return 'parcial'
  return null
}
