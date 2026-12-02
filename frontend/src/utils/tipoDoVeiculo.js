/**
 * O ÍCONE DE CADA TIPO DE VEÍCULO.
 *
 * Até 05/10/2026 o painel inteiro usava um 🚗 só, em 28 lugares, para carro,
 * caminhão, moto, trator e barco igualmente. Pedido do dono: cada veículo com
 * o seu.
 *
 * ─── Qual coluna manda, e por que isso não é detalhe ──────────────────
 *
 * O cadastro guarda o tipo em DUAS colunas, e elas discordam. Medido no banco
 * de produção em 05/10/2026, cruzando as duas:
 *
 *   tipo       tipo_veiculo    veículos
 *   CAMINHAO   (nulo)            133
 *   CARRO      (nulo)            114
 *   TRATOR     (nulo)             75
 *   CARRO      CAMINHONETE        33   <- não é carro
 *   CARRO      MOTO               23   <- não é carro
 *   CARRO      CAMINHAO           22   <- não é carro
 *   CARRO      ONIBUS             10   <- não é carro
 *   CARRO      VAN                10   <- não é carro
 *
 * Quando `tipo_veiculo` está preenchido, `tipo` está SEMPRE em "CARRO" — que é
 * o `@default("carro")` da coluna, e não uma informação. Ou seja: `tipo` sozinho
 * poria 98 veículos com o ícone errado, as 23 motos entre eles.
 *
 * Por isso `tipo_veiculo` vem primeiro, e `tipo` é o reserva de quem não o tem.
 *
 * ─── Este arquivo só diz QUAL é o tipo ────────────────────────────────
 *
 * O desenho mora em `components/IconeDoVeiculo.jsx`. Foi emoji por algumas
 * horas em 05/10 e não sobreviveu ao dia: o 🛻 não existe na fonte do Windows
 * 10 (medido: retângulo vazio) e emoji não aceita cor, que o dono pediu em
 * seguida. Separar "qual é o tipo" de "como ele se desenha" foi o que permitiu
 * trocar o segundo sem mexer no primeiro.
 */

/**
 * Os tipos que o sistema reconhece, nas grafias que o banco realmente tem.
 *
 * É esta lista que decide se `tipo_veiculo` vale ou se o reserva entra: um
 * valor fora dela é tratado como "não declarado", e não como tipo novo.
 */
const CONHECIDOS = new Set([
  'CARRO', 'CAMINHAO', 'MOTO', 'TRATOR', 'PICAPE', 'CAMINHONETE',
  'VAN', 'ONIBUS', 'OFFROAD', 'BARCO', 'PESSOA',
])

/** Nome por extenso, para o `title` e para a leitura de quem usa leitor de tela. */
const ROTULO = {
  CARRO: 'Carro',
  CAMINHAO: 'Caminhão',
  MOTO: 'Moto',
  TRATOR: 'Trator',
  PICAPE: 'Picape',
  CAMINHONETE: 'Caminhonete',
  VAN: 'Van',
  ONIBUS: 'Ônibus',
  OFFROAD: 'Off-road',
  BARCO: 'Barco',
  PESSOA: 'Pessoa',
}

/**
 * Normaliza a bagunça do cadastro: `carro`, `CARRO`, `Caminhão`, `CAMINHAO`.
 *
 * O acento entra na conta porque o banco tem as duas formas — a importação de
 * planilha gravou sem, e a tela grava com.
 */
function normalizar(v) {
  if (!v) return null
  return String(v)
    .normalize('NFD')
    // Faixa dos acentos combinantes, escrita por CÓDIGO e não pelo caractere:
    // colado literalmente, o acento solto some em qualquer editor ou diff que
    // normalize o arquivo, e a regra passa a não tirar acento nenhum.
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase()
}

/** O tipo que vale, de um veículo (ou de qualquer objeto que carregue os campos). */
export function tipoDoVeiculo(veiculo) {
  if (!veiculo) return null
  // Os TRES nomes com que o campo chega, porque cada endpoint apelida do seu
  // jeito: `tipo_veiculo` (vehicles, clients), `veiculo_tipo_veiculo` e
  // `vehicle_tipo_veiculo` (service-orders, NPS, reajustes). Faltando um, a
  // tela cai no reserva e desenha carro para tudo — sem erro nenhum na tela,
  // que e o jeito mais facil de isto passar despercebido.
  const especifico = normalizar(
    veiculo.tipo_veiculo ?? veiculo.veiculo_tipo_veiculo ?? veiculo.vehicle_tipo_veiculo
  )
  if (especifico && CONHECIDOS.has(especifico)) return especifico
  const generico = normalizar(veiculo.tipo ?? veiculo.veiculo_tipo ?? veiculo.vehicle_tipo)
  if (generico && CONHECIDOS.has(generico)) return generico
  return null
}

/** O nome do tipo por extenso, ou null quando não há tipo declarado. */
export function rotuloDoTipo(veiculo) {
  const t = tipoDoVeiculo(veiculo)
  return t ? ROTULO[t] : null
}

/**
 * O VOCABULARIO DO DENATRAN, traduzido para a lista acima.
 *
 * A consulta de placa (wdapi2 -> `extra.tipo_veiculo`) nao devolve "CARRO" nem
 * "MOTO": devolve "AUTOMOVEL", "MOTOCICLETA", "CAMIONETA", "MICRO-ONIBUS". Sao
 * os nomes do documento do veiculo, e NENHUM deles esta em `CONHECIDOS` — ou
 * seja, jogar o valor cru no cadastro grava um tipo que `tipoDoVeiculo()`
 * rejeita, e o veiculo volta a desenhar carro cinza. A tela nao acusa nada:
 * o campo fica preenchido, parece certo, e o icone e que esta errado.
 *
 * Por isso a traducao mora aqui e nao na tela que consulta: quem consultar
 * placa na proxima tela herda o mesmo mapa, em vez de recria-lo pela metade.
 */
const TIPO_DO_DENATRAN = {
  AUTOMOVEL: 'CARRO',
  CAMIONETA: 'CAMINHONETE',
  CAMINHONETE: 'CAMINHONETE',
  PICAPE: 'PICAPE',
  'PICK UP': 'PICAPE',
  'PICK-UP': 'PICAPE',
  UTILITARIO: 'VAN',
  'MOTOR CASA': 'VAN',
  'MOTOR-CASA': 'VAN',
  CAMINHAO: 'CAMINHAO',
  'CAMINHAO TRATOR': 'CAMINHAO',
  'CAMINHAO-TRATOR': 'CAMINHAO',
  MOTOCICLETA: 'MOTO',
  MOTOCICLO: 'MOTO',
  MOTONETA: 'MOTO',
  CICLOMOTOR: 'MOTO',
  TRICICLO: 'MOTO',
  QUADRICICLO: 'OFFROAD',
  ONIBUS: 'ONIBUS',
  MICROONIBUS: 'ONIBUS',
  'MICRO ONIBUS': 'ONIBUS',
  'MICRO-ONIBUS': 'ONIBUS',
  TRATOR: 'TRATOR',
  'TRATOR RODAS': 'TRATOR',
  'TRATOR DE RODAS': 'TRATOR',
  'TRATOR ESTEIRAS': 'TRATOR',
  'TRATOR MISTO': 'TRATOR',
  EMBARCACAO: 'BARCO',
  LANCHA: 'BARCO',
  'JET SKI': 'BARCO',
}

/**
 * Aproximacoes, para o que o mapa acima nao previu.
 *
 * A ordem IMPORTA e e por isso que isto e uma lista, e nao um objeto: o teste
 * e por "contem", e "CAMINHONETE/FURGAO" contem... bem, nao contem "CAMINHAO"
 * (letras diferentes), mas "CAMINHAO BASCULANTE" contem "CAMINHAO" e tambem
 * nao pode cair antes numa regra mais larga. Quem for mexer aqui: do termo
 * mais especifico para o mais generico, sempre.
 */
const PEDACO_DO_DENATRAN = [
  ['MOTOR CASA', 'VAN'],
  ['CAMINHONETE', 'CAMINHONETE'],
  ['CAMIONETA', 'CAMINHONETE'],
  ['CAMINHAO', 'CAMINHAO'],
  ['ONIBUS', 'ONIBUS'],
  ['MOTO', 'MOTO'],
  ['TRATOR', 'TRATOR'],
  ['REBOQUE', 'CAMINHAO'],
]

/**
 * O tipo do sistema a partir do que a CONSULTA DE PLACA devolveu.
 *
 * Devolve `''` — e nao um palpite — quando nao reconhece: campo em branco diz
 * "ninguem sabe" e deixa a pessoa escolher, enquanto um palpite errado e
 * gravado como se fosse informacao do documento.
 */
export function tipoDaConsultaDePlaca(valor) {
  const v = normalizar(valor)
  if (!v) return ''
  if (CONHECIDOS.has(v)) return v
  if (TIPO_DO_DENATRAN[v]) return TIPO_DO_DENATRAN[v]
  for (const [pedaco, tipo] of PEDACO_DO_DENATRAN) {
    if (v.includes(pedaco)) return tipo
  }
  return ''
}

export const TIPOS_CONHECIDOS = [...CONHECIDOS]

/** O nome por extenso de cada codigo, para montar seletor de tipo. */
export const ROTULO_DO_TIPO = ROTULO
