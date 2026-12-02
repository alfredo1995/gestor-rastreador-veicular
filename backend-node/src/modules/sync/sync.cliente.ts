/**
 * O cliente a partir do Group da plataforma.
 *
 * A sincronizacao gravava `nome` e o id externo, e mais nada. Os 109 clientes
 * de producao ficaram com CPF/CNPJ, endereco, telefone e cobranca em branco
 * enquanto `GET /api/groups` devolvia tudo isso preenchido (docs/13, 4.2): 100
 * com cpfcnpj, 108 com endereco, 107 com cidade, 78 com email.
 *
 * O que torna esta leitura menos obvia do que parece e a qualidade do campo na
 * origem. Tudo ali e texto livre digitado por gente diferente ao longo de
 * anos, e tres armadilhas aparecem no parque real:
 *
 * 1. `state` chega "SP", "SAO PAULO", "sp " e "SP ". A coluna tem DOIS
 *    caracteres — gravar direto transformaria "SAO PAULO" em "SA", uma UF que
 *    nao existe, em 5 clientes.
 * 2. `valorplano` as vezes e a palavra "anuidade" em vez de um numero, e as
 *    vezes vem "R$ 300,00" ou "1.200,00" (decimal com virgula).
 * 3. `postalcode` NAO e o CEP: nesta base ele guarda o NUMERO da casa
 *    ("1234 A", "525"). O CEP mora em `cep`. Trocar os dois poria o numero da
 *    casa no campo de CEP em 61 cadastros.
 *
 * A regra geral e a mesma do mapeamento de veiculos: campo que nao da para ler
 * com seguranca fica VAZIO em vez de receber palpite, e o texto original vai
 * para uma coluna espelho quando existir uma. Cadastro em branco quem olha
 * percebe; cadastro errado, nao.
 */

import { documentoUtilizavel } from '../../core/documento.js'

/** Campo de texto aparado e limitado ao tamanho da coluna. */
function texto(valor: unknown, max: number): string | null {
  const s = String(valor ?? '').trim().replace(/\s+/g, ' ')
  if (!s) return null
  return s.slice(0, max)
}

function digitos(valor: unknown): string {
  return String(valor ?? '').replace(/\D/g, '')
}

function semAcento(valor: unknown): string {
  return String(valor ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim()
}

/**
 * CPF ou CNPJ que FECHA A CONTA. Qualquer outra coisa nao vira documento.
 *
 * ─── O que esta funcao ja recusava ────────────────────────────────────
 *
 * Comprimento errado: "12.345.678/9012" aparece uma vez na base, e um CPF/CNPJ
 * truncado nao identifica ninguem — mas passa por identificacao.
 *
 * ─── O que ela passou a recusar em 31/08/2026, e por que ──────────────
 *
 * O MESMO argumento vale para o digito verificador. `07795190000101` tem
 * quatorze digitos e nao e um CNPJ: nao identifica ninguem, e o gateway o
 * recusa de forma permanente na hora de cobrar.
 *
 * O que obrigou a mudanca foi a INTERACAO com o resto do sistema. A
 * sincronizacao SOBRESCREVE o cadastro com o que a plataforma informa
 * (`gravarUmCliente` faz `update` com `somenteOPreenchido`). Entao, com o
 * documento errado vindo de la:
 *
 *   1. alguem corrige o CPF do cliente a mao, na tela;
 *   2. a credencial da plataforma e restabelecida;
 *   3. a primeira sincronizacao bem sucedida **grava o errado por cima**.
 *
 * E ninguem ligaria uma coisa a outra — consertar a plataforma desfaria a
 * correcao. E o mesmo desenho do estoque em 31/08: a sincronizacao nao pode
 * desfazer o que uma pessoa decidiu.
 *
 * Devolver `null` e o que torna a correcao duravel: `somenteOPreenchido`
 * descarta nulo, entao o valor digitado por uma pessoa sobrevive a rodada.
 *
 * **Isto NAO recusa a linha nem aborta a rodada** — apenas nao copia o campo,
 * exatamente como ja fazia com o truncado. O cliente entra sem documento,
 * visivel e corrigivel.
 */
export function cpfCnpjValido(valor: unknown): string | null {
  const d = digitos(valor)
  return documentoUtilizavel(d) ? d : null
}

/** Telefone brasileiro: 10 digitos (fixo) ou 11 (celular). */
export function telefoneValido(valor: unknown): string | null {
  const d = digitos(valor)
  if (d.length === 10 || d.length === 11) return d
  // Com o 55 na frente, ainda e um telefone daqui.
  if ((d.length === 12 || d.length === 13) && d.startsWith('55')) return d.slice(2)
  return null
}

/** CEP tem 8 digitos. Menos que isso e outra coisa escrita no campo errado. */
export function cepValido(valor: unknown): string | null {
  const d = digitos(valor)
  return d.length === 8 ? d : null
}

const UF_POR_NOME: Record<string, string> = {
  ACRE: 'AC', ALAGOAS: 'AL', AMAPA: 'AP', AMAZONAS: 'AM', BAHIA: 'BA',
  CEARA: 'CE', 'DISTRITO FEDERAL': 'DF', 'ESPIRITO SANTO': 'ES', GOIAS: 'GO',
  MARANHAO: 'MA', 'MATO GROSSO': 'MT', 'MATO GROSSO DO SUL': 'MS',
  'MINAS GERAIS': 'MG', PARA: 'PA', PARAIBA: 'PB', PARANA: 'PR',
  PERNAMBUCO: 'PE', PIAUI: 'PI', 'RIO DE JANEIRO': 'RJ',
  'RIO GRANDE DO NORTE': 'RN', 'RIO GRANDE DO SUL': 'RS', RONDONIA: 'RO',
  RORAIMA: 'RR', 'SANTA CATARINA': 'SC', 'SAO PAULO': 'SP', SERGIPE: 'SE',
  TOCANTINS: 'TO',
}
const UFS = new Set(Object.values(UF_POR_NOME))

/** "SAO PAULO", "sp " e "SP" chegam ao mesmo lugar; o que nao for UF, a nada. */
export function ufNormalizada(valor: unknown): string | null {
  const t = semAcento(valor).replace(/\s+/g, ' ').trim()
  if (!t) return null
  if (UFS.has(t)) return t
  return UF_POR_NOME[t] ?? null
}

/** "BRASIL ", "brasil" e "Brasil" sao o mesmo pais. */
export function paisNormalizado(valor: unknown): string | null {
  const t = semAcento(valor).replace(/\s+/g, ' ').trim()
  if (!t) return null
  if (t === 'BRASIL' || t === 'BR') return 'Brasil'
  return texto(valor, 50)
}

/**
 * Valor em reais escrito por gente: "300,00", "1.200,00", "R$ 300,00", "30".
 * Texto que nao tem numero nenhum ("anuidade", em 6 clientes) devolve nulo.
 */
export function valorEmReais(valor: unknown): number | null {
  if (typeof valor === 'number') return Number.isFinite(valor) && valor >= 0 ? valor : null
  const t = String(valor ?? '').replace(/[^\d.,]/g, '')
  if (!t || !/\d/.test(t)) return null
  // Ultimo separador manda: em "1.200,00" a virgula e decimal; em "1,200.00",
  // o ponto. Sem separador decimal, tudo e parte inteira.
  const ultimaVirgula = t.lastIndexOf(',')
  const ultimoPonto = t.lastIndexOf('.')
  let normalizado: string
  if (ultimaVirgula > ultimoPonto) {
    normalizado = t.replace(/\./g, '').replace(',', '.')
  } else if (ultimoPonto > ultimaVirgula) {
    normalizado = t.replace(/,/g, '')
  } else {
    normalizado = t
  }
  const n = Number(normalizado)
  return Number.isFinite(n) && n >= 0 ? n : null
}

const MES_POR_NOME: Record<string, number> = {
  JANEIRO: 1, FEVEREIRO: 2, MARCO: 3, ABRIL: 4, MAIO: 5, JUNHO: 6,
  JULHO: 7, AGOSTO: 8, SETEMBRO: 9, OUTUBRO: 10, NOVEMBRO: 11, DEZEMBRO: 12,
}

/**
 * O DIA do mes em que a cobranca vence, quando o texto livre permite ler.
 *
 * Formatos vistos na base: "25", "27 ", "05/08", "27/12/2024", "20 DE
 * SETEMBRO", "3 MESES". Os tres primeiros grupos dao um dia; "3 MESES" e
 * periodicidade escrita no campo errado e nao vira dia 3 — seria inventar uma
 * data de cobranca a partir de um texto que fala de outra coisa.
 */
export function diaDeVencimento(valor: unknown): number | null {
  const t = semAcento(valor).trim()
  if (!t) return null
  // "3 MESES", "2 ANOS": prazo, nao dia.
  if (/\b(MES|MESES|ANO|ANOS|DIAS?)\b/.test(t)) return null

  // "20 DE SETEMBRO" / "01 NOVEMBRO"
  const comMes = t.match(/^(\d{1,2})\s*(?:DE\s+)?([A-Z]+)$/)
  if (comMes && MES_POR_NOME[comMes[2]!]) {
    const dia = Number(comMes[1])
    return dia >= 1 && dia <= 31 ? dia : null
  }

  // "27/12/2024", "05/08", "25"
  const primeiro = t.match(/^(\d{1,2})(?:[/\-.]|$)/)
  if (primeiro) {
    const dia = Number(primeiro[1])
    return dia >= 1 && dia <= 31 ? dia : null
  }
  return null
}

const FORMAS: Array<[RegExp, string]> = [
  [/\bBOLETO\b/, 'boleto'],
  [/\bPIX\b/, 'pix'],
  [/\bCART(AO|OES)\b|\bCREDITO\b|\bDEBITO\b/, 'cartao'],
  [/\bDINHEIRO\b|\bESPECIE\b/, 'dinheiro'],
  [/\bCORTESIA\b/, 'cortesia'],
  [/\bTESTE\b/, 'em_teste'],
]

const PERIODICIDADES: Array<[RegExp, string]> = [
  [/\bMENSAL\b|\bMENSALIDADE\b/, 'mensal'],
  [/\bBIMESTRAL\b/, 'bimestral'],
  [/\bTRIMESTRAL\b/, 'trimestral'],
  [/\bSEMESTRAL\b/, 'semestral'],
  [/\bANUAL\b|\bANUIDADE\b|\bANUALIDADE\b/, 'anual'],
]

/**
 * `tipocobranca` e `tipoplano` misturam duas perguntas na base real: as vezes
 * dizem COMO se paga ("BOLETO"), as vezes DE QUANTO EM QUANTO TEMPO ("ANUAL",
 * "ANUIDADE"), e as vezes as duas ("ANUAL R$ 30,00"). Por isso cada texto e
 * lido pelas duas chaves, e cada campo do RASTOR recebe so o que lhe diz
 * respeito.
 */
export function formaDePagamento(...textos: unknown[]): string | null {
  for (const bruto of textos) {
    const t = semAcento(bruto)
    if (!t) continue
    for (const [padrao, valor] of FORMAS) if (padrao.test(t)) return valor
  }
  return null
}

export function periodicidadeDe(...textos: unknown[]): string | null {
  for (const bruto of textos) {
    const t = semAcento(bruto)
    if (!t) continue
    for (const [padrao, valor] of PERIODICIDADES) if (padrao.test(t)) return valor
  }
  return null
}

/**
 * O cliente em duas camadas, como o veiculo: os campos DERIVADOS, que e por
 * onde se filtra e se cobra, e os ESPELHO (`vencimento_plataforma`,
 * `plano_plataforma`, `obs_financeiro`), que guardam o texto exato da origem
 * para o que nao coube na leitura continuar visivel.
 */
export interface ClienteMapeado {
  nome: string
  cpf_cnpj: string | null
  email: string | null
  telefone: string | null
  endereco: string | null
  numero_endereco: string | null
  cidade: string | null
  estado: string | null
  cep: string | null
  pais: string | null
  contato_emergencia: string | null
  forma_pagamento: string | null
  periodicidade: string | null
  valor_mensal: number | null
  dia_vencimento: number | null
  vencimento_plataforma: string | null
  plano_plataforma: string | null
  obs_financeiro: string | null
}

export function dadosDoCliente(g: Record<string, unknown>): ClienteMapeado {
  return {
    nome: texto(g.name, 255) ?? 'Sem nome',
    // `document` e o segundo lugar onde o CPF/CNPJ aparece: em 3 cadastros ele
    // esta la e `cpfcnpj` esta vazio. Nos demais e nome ou anotacao, e o teste
    // de comprimento descarta sozinho.
    cpf_cnpj: cpfCnpjValido(g.cpfcnpj) ?? cpfCnpjValido(g.document),
    email: texto(g.email, 255),
    telefone: telefoneValido(g.phone),
    endereco: texto(g.address, 255),
    // Ver a nota do topo: `postalcode` guarda o numero da casa nesta base.
    numero_endereco: texto(g.postalcode, 20),
    cidade: texto(g.city, 100),
    estado: ufNormalizada(g.state),
    cep: cepValido(g.cep),
    pais: paisNormalizado(g.country),
    contato_emergencia: texto(g.contatourgencia, 100),
    forma_pagamento: formaDePagamento(g.tipocobranca, g.tipoplano),
    periodicidade: periodicidadeDe(g.tipoplano, g.tipocobranca),
    valor_mensal: valorEmReais(g.valorplano),
    dia_vencimento: diaDeVencimento(g.datavencimento),
    vencimento_plataforma: texto(g.datavencimento, 50),
    plano_plataforma: texto(g.tipoplano, 50),
    obs_financeiro: texto(g.obsfinanceiro, 65535),
  }
}
