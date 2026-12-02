/**
 * Onde o tecnico estava quando fotografou e quando colheu a assinatura.
 *
 * ─── Por que a OS precisa disso ───────────────────────────────────────
 *
 * A vistoria de 26/08/2026 apontou que as evidencias da ordem de servico —
 * foto e assinatura — nao tinham ancora nenhuma de lugar. Uma foto de painel
 * de carro e igual a qualquer outra foto de painel de carro; provava que
 * ALGUEM fotografou ALGO, e nada mais. No dia em que o cliente contesta a
 * instalacao, a empresa nao tem o que mostrar.
 *
 * ─── O que estes numeros SAO, e o que nao sao ─────────────────────────
 *
 * Sao o que o APARELHO DO TECNICO informou. Nao sao prova: o servidor nao tem
 * como verificar, e qualquer celular com modo de desenvolvedor sabe mentir uma
 * coordenada. Servem para o caso honesto — reconstruir o atendimento — e para
 * o caso desatento, que e o comum: OS fechada do escritorio, sem ninguem ter
 * ido ao veiculo.
 *
 * Por isso o campo se chama o que e, e o codigo nao promete mais do que tem.
 *
 * ─── Por que a PRECISAO e obrigatoria junto ───────────────────────────
 *
 * Coordenada sem precisao nao vale nada. O mesmo par de numeros pode ter vindo
 * do GPS, com 5 metros de erro, ou da triangulacao de antena, com CINCO
 * QUILOMETROS. Os dois entram na mesma coluna e parecem igualmente exatos.
 *
 * Guardando `precisao_m`, quem for julgar a evidencia consegue dizer "isto
 * situa o tecnico no quarteirao" ou "isto situa o tecnico na cidade" — que sao
 * conclusoes muito diferentes sobre o mesmo registro.
 *
 * ─── Por que tudo e OPCIONAL ──────────────────────────────────────────
 *
 * O aparelho pode negar a permissao, estar em subsolo, ou rodar uma versao
 * antiga do app. Recusar a foto nesses casos trocaria "evidencia fraca" por
 * "evidencia nenhuma" — e a foto sem coordenada continua sendo a foto da
 * instalacao. O que NAO se aceita e coordenada invalida: essa e pior que a
 * ausencia, porque parece dado.
 */

import { errors } from '../../core/response.js'

export interface Geolocalizacao {
  latitude: number | null
  longitude: number | null
  precisao_m: number | null
}

const VAZIO: Geolocalizacao = { latitude: null, longitude: null, precisao_m: null }

/** Converte o que veio no corpo (multipart manda tudo como texto). */
function numero(bruto: unknown): number | null {
  if (bruto === undefined || bruto === null || bruto === '') return null
  const n = typeof bruto === 'number' ? bruto : Number(String(bruto).trim())
  return Number.isFinite(n) ? n : NaN
}

/**
 * Le latitude, longitude e precisao do corpo da requisicao.
 *
 * Lanca 422 quando o que veio nao e coordenada de verdade. Silenciar aqui —
 * gravando nulo e seguindo — produziria fotos que parecem sem GPS quando na
 * verdade o app esta mandando errado, e ninguem iria investigar.
 */
export function lerGeolocalizacao(corpo: Record<string, unknown> | undefined): Geolocalizacao {
  if (!corpo) return VAZIO

  const lat = numero(corpo.latitude)
  const lon = numero(corpo.longitude)
  const prec = numero(corpo.precisao_m)

  if (Number.isNaN(lat) || Number.isNaN(lon) || Number.isNaN(prec)) {
    throw errors.unprocessable('Latitude, longitude e precisão precisam ser números.')
  }

  // Um sem o outro nao localiza nada. Aceitar metade gravaria uma coluna
  // preenchida e outra vazia, e a evidencia ficaria inutil parecendo completa.
  if ((lat === null) !== (lon === null)) {
    throw errors.unprocessable('Envie latitude e longitude juntas, ou nenhuma das duas.')
  }
  if (lat === null || lon === null) return VAZIO

  conferirCoordenada(lat, lon)
  conferirPrecisao(prec)

  return { latitude: lat, longitude: lon, precisao_m: prec === null ? null : Math.round(prec) }
}

/**
 * As recusas de coordenada, separadas de quem le.
 *
 * Ficam juntas aqui porque sao a mesma pergunta — "isto e um lugar de
 * verdade?" — e porque a funcao de leitura passava do teto de complexidade do
 * lint com elas dentro. Subir o teto esconderia que ha muita decisao num lugar
 * so; separar deixa as regras legiveis em bloco.
 */
function conferirCoordenada(lat: number, lon: number): void {
  if (lat < -90 || lat > 90) throw errors.unprocessable('Latitude fora da faixa (-90 a 90).')
  if (lon < -180 || lon > 180) throw errors.unprocessable('Longitude fora da faixa (-180 a 180).')

  // O par (0, 0) fica no Golfo da Guine e e o valor que aparelho sem sinal
  // costuma devolver. Aceita-lo poria metade da frota no meio do Atlantico.
  if (lat === 0 && lon === 0) {
    throw errors.unprocessable('Coordenada (0, 0) não e uma posição válida — o aparelho estava sem sinal.')
  }
}

function conferirPrecisao(prec: number | null): void {
  if (prec !== null && (prec < 0 || prec > 100_000)) {
    throw errors.unprocessable('Precisão fora da faixa (0 a 100000 metros).')
  }
}
