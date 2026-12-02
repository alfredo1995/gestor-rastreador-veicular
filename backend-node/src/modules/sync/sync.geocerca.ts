/**
 * A geocerca a partir do que a plataforma devolve em `GET /api/geofences`.
 *
 * A area vem em WKT, o formato de texto do Traccar:
 *
 *   CIRCLE (-22.121518 -51.382118, 100)
 *   POLYGON((-22.12122 -51.43756, -22.11988 -51.43423, ...))
 *   LINESTRING(-22.12 -51.43, -22.13 -51.44)
 *
 * Duas armadilhas, e as duas produzem cerca no lugar errado sem erro nenhum:
 *
 * 1. A ORDEM. No WKT da OGC o par e `longitude latitude`; no Traccar e
 *    `latitude longitude`. Ler na ordem do padrao poe as cercas de Presidente
 *    Prudente no meio do oceano Indico — coordenada valida, lugar errado.
 *    Aqui se le como o Traccar escreve, que e a origem do dado.
 * 2. O SEPARADOR. Dentro do par, espaco; entre pares, virgula. No CIRCLE a
 *    virgula tambem separa o raio, entao o ultimo numero depois da virgula e
 *    raio, nao coordenada.
 *
 * O que nao der para ler com seguranca devolve `null` e a cerca e ignorada com
 * aviso, em vez de virar um circulo de raio zero em algum lugar.
 */

export type TipoDeCerca = 'circle' | 'polygon' | 'linestring'

export interface Ponto {
  lat: number
  lng: number
}

export interface CercaMapeada {
  id_externo: number
  nome: string
  tipo: TipoDeCerca
  /** Pontos do contorno; no circulo, o centro (um ponto so). */
  pontos: Ponto[]
  /** Metros. So no circulo. */
  raio: number | null
  cor: string
  /** O WKT exato da origem, guardado para nao se perder na traducao. */
  area_plataforma: string
  descricao: string | null
}

const COR_PADRAO = '#FF0000'

function numero(v: string): number | null {
  const n = Number(String(v).trim())
  return Number.isFinite(n) ? n : null
}

/** Um par "lat lng" do WKT do Traccar. */
function ponto(bruto: string): Ponto | null {
  const partes = bruto.trim().split(/\s+/)
  if (partes.length < 2) return null
  const lat = numero(partes[0]!)
  const lng = numero(partes[1]!)
  if (lat === null || lng === null) return null
  // Fora da faixa de coordenada geografica nao e ponto: e campo trocado.
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null
  return { lat, lng }
}

/**
 * Le a area WKT. Devolve null quando o texto nao descreve uma forma que se
 * possa desenhar — melhor uma cerca a menos, e avisada, do que uma cerca em
 * lugar nenhum.
 */
export function lerArea(area: unknown): { tipo: TipoDeCerca; pontos: Ponto[]; raio: number | null } | null {
  const texto = String(area ?? '').trim()
  if (!texto) return null

  const circulo = texto.match(/^CIRCLE\s*\(([^)]*)\)$/i)
  if (circulo) {
    // "lat lng, raio"
    const [parteCentro, parteRaio] = circulo[1]!.split(',')
    const centro = ponto(parteCentro ?? '')
    const raio = parteRaio === undefined ? null : numero(parteRaio)
    if (!centro || raio === null || raio <= 0) return null
    return { tipo: 'circle', pontos: [centro], raio }
  }

  const poligono = texto.match(/^POLYGON\s*\(\((.*)\)\)$/is)
  if (poligono) {
    const pontos = poligono[1]!.split(',').map((p) => ponto(p)).filter((p): p is Ponto => p !== null)
    // Menos de tres pontos nao fecha area.
    if (pontos.length < 3) return null
    return { tipo: 'polygon', pontos, raio: null }
  }

  const linha = texto.match(/^LINESTRING\s*\((.*)\)$/is)
  if (linha) {
    const pontos = linha[1]!.split(',').map((p) => ponto(p)).filter((p): p is Ponto => p !== null)
    if (pontos.length < 2) return null
    return { tipo: 'linestring', pontos, raio: null }
  }

  return null
}

/** Cor definida na plataforma (attributes.color), quando houver. */
function cor(atributos: unknown): string {
  if (!atributos || typeof atributos !== 'object') return COR_PADRAO
  const valor = (atributos as Record<string, unknown>).color
  const texto = String(valor ?? '').trim()
  return /^#[0-9a-f]{6}$/i.test(texto) ? texto.toUpperCase() : COR_PADRAO
}

function texto(v: unknown, max: number): string | null {
  const s = String(v ?? '').trim().replace(/\s+/g, ' ')
  return s ? s.slice(0, max) : null
}

export function dadosDaCerca(g: Record<string, unknown>): CercaMapeada | null {
  const lida = lerArea(g.area)
  if (!lida) return null

  return {
    id_externo: Number(g.id ?? 0),
    nome: texto(g.name, 255) ?? 'Sem nome',
    tipo: lida.tipo,
    pontos: lida.pontos,
    // O raio vem em metros e a coluna e inteira; 15.5 vira 16, e nao 15.
    raio: lida.raio === null ? null : Math.round(lida.raio),
    cor: cor(g.attributes),
    area_plataforma: String(g.area ?? ''),
    descricao: texto(g.description, 255),
  }
}

/**
 * As coordenadas no formato que a tela do RASTOR consome: JSON de pontos
 * {lat, lng}. O WKT original vai junto, em `area_plataforma`, porque converter
 * sem guardar o original foi o erro que a sincronizacao de veiculos ja teve de
 * desfazer uma vez.
 */
export function coordenadasEmJson(c: CercaMapeada): string {
  return JSON.stringify(c.pontos)
}
