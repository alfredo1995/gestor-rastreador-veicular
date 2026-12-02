/**
 * Distancia entre duas coordenadas, num lugar so.
 *
 * ─── Por que virou modulo ─────────────────────────────────────────────
 *
 * Havia UMA copia de haversine no projeto, privada dentro de
 * `tracking.routes.ts`, usada para somar quilometro de rota no playback. Ao
 * escrever a conferencia do local da instalacao (`local-da-instalacao.ts`)
 * apareceria a segunda — e duas contas de distancia em arquivos diferentes e
 * exatamente o arranjo que faz uma delas ser corrigida e a outra nao.
 *
 * ─── Por que haversine, e nao Vincenty ────────────────────────────────
 *
 * Haversine trata a Terra como esfera e erra ate ~0,5% em relacao ao elipsoide.
 * Nas duas perguntas que este projeto faz — "quantos km o veiculo andou" e "o
 * rastreador reportou de perto do local da instalacao?" — meio por cento e
 * ruido: a tolerancia da conferencia e de QUILOMETRO, e a imprecisao do GPS do
 * celular do tecnico ja e maior que o erro do modelo.
 */

/** Raio medio da Terra, em metros. */
const RAIO_DA_TERRA_M = 6_371_000

function emRadianos(graus: number): number {
  return (graus * Math.PI) / 180
}

/**
 * Metros entre dois pontos, em linha reta sobre a superficie.
 *
 * Devolve `NaN` se qualquer coordenada nao for numero finito — quem chama
 * decide o que fazer com isso. Devolver zero seria pior: zero significa
 * "mesmo lugar", que e a conclusao mais errada possivel a partir de dado
 * ausente.
 */
export function distanciaEmMetros(
  lat1: number, lon1: number, lat2: number, lon2: number
): number {
  if (![lat1, lon1, lat2, lon2].every((n) => Number.isFinite(n))) return NaN

  const dLat = emRadianos(lat2 - lat1)
  const dLon = emRadianos(lon2 - lon1)
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(emRadianos(lat1)) * Math.cos(emRadianos(lat2)) * Math.sin(dLon / 2) ** 2

  return RAIO_DA_TERRA_M * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

/** Quilometros entre dois pontos. E a mesma conta de cima, dividida. */
export function distanciaEmKm(
  lat1: number, lon1: number, lat2: number, lon2: number
): number {
  return distanciaEmMetros(lat1, lon1, lat2, lon2) / 1000
}

/** "180 m" / "2,4 km" — para frase de tela, sem casa decimal sobrando. */
export function distanciaEmTexto(metros: number): string {
  if (!Number.isFinite(metros)) return 'distancia desconhecida'
  if (metros < 1000) return `${Math.round(metros)} m`
  return `${(metros / 1000).toFixed(1).replace('.', ',')} km`
}
