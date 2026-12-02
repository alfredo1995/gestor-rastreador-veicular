/**
 * "Ele esta transmitindo DE ONDE?" — a metade que faltava no teste de
 * transmissao.
 *
 * ─── O defeito que passa pelo teste atual com luz verde ───────────────
 *
 * `transmissao.ts` pergunta a plataforma se o rastreador falou, e ha quanto
 * tempo. Um aparelho que reportou dois minutos atras recebe "Transmitindo",
 * verde, e a instalacao e encerrada.
 *
 * So que essa pergunta nao distingue O APARELHO INSTALADO de QUALQUER OUTRO
 * aparelho da frota. O caminho do defeito e curto e comum:
 *
 *   o tecnico monta o conjunto e digita o IMEI errado (um digito, ou o
 *   aparelho de cima da caixa em vez do de baixo) -> a montagem aponta para um
 *   rastreador que esta noutro carro, ou ainda na prateleira do escritorio ->
 *   esse rastreador ESTA transmitindo, porque esta ligado -> o teste fica
 *   verde -> a OS e concluida, a placa e ativada, a fatura sai.
 *
 * O cliente descobre semanas depois, quando abre o mapa e ve o carro de outra
 * pessoa — ou o proprio escritorio da empresa, parado. Nada nesse caminho
 * emite um erro; a unica pista disponivel no momento da instalacao e que a
 * posicao reportada nao fica onde o tecnico esta.
 *
 * ─── A pergunta que este arquivo responde ─────────────────────────────
 *
 * "A posicao que chegou na plataforma fica perto do lugar onde o servico foi
 * prestado?" Perto = dentro de um raio generoso, somado as duas imprecisoes
 * conhecidas. Longe = quase sempre aparelho trocado.
 *
 * ─── Por que a referencia e a EVIDENCIA GRAVADA, e nao o GPS de quem
 *     aperta o botao ─────────────────────────────────────────────────
 *
 * Seria tentador mandar a coordenada do celular no momento da conferencia. E o
 * dado mais fresco possivel, e esta literalmente onde o tecnico esta.
 *
 * E e uma armadilha: a mesma tela abre no navegador do ESCRITORIO. Um
 * supervisor que reconfere a ordem no dia seguinte mandaria a coordenada do
 * escritorio, a comparacao daria dez quilometros, e o sistema acusaria
 * aparelho trocado numa instalacao perfeita. Alarme falso desse tipo nao e
 * neutro: ele ensina a operacao a ignorar o aviso ([[alarme-repetido-desliga-o-verdadeiro]]).
 *
 * Por isso a referencia sai do que a PROPRIA ORDEM guarda sobre onde o servico
 * aconteceu — a coordenada da assinatura e a das fotos, gravadas pelo aparelho
 * do tecnico em campo (ver `geolocalizacao.ts`). A conferencia passa a ser
 * repetivel: roda hoje no celular e amanha no escritorio, e responde o mesmo.
 *
 * Quando a ordem ainda nao tem nenhuma coordenada, a resposta nao e verde nem
 * vermelho: e `sem_referencia`, dizendo o que fazer para poder comparar. Tirar
 * a foto da instalacao com o GPS ligado custa dez segundos e e trabalho que o
 * tecnico ja faz.
 */

import { prisma } from '../../config/database.js'
import { distanciaEmMetros, distanciaEmTexto } from '../../core/distancia.js'

export const LOCAL = {
  /** A posicao reportada cai dentro da tolerancia. E o verde. */
  CONFERE: 'confere',
  /** Reportou de longe demais. Suspeita principal: IMEI trocado na montagem. */
  DIVERGENTE: 'divergente',
  /** A ordem nao tem nenhuma coordenada do tecnico para comparar. */
  SEM_REFERENCIA: 'sem_referencia',
  /** A posicao veio sem latitude/longitude utilizavel. */
  SEM_COORDENADA: 'sem_coordenada',
  /** Nao houve posicao para comparar — a transmissao nem foi medida. */
  NAO_MEDIDO: 'nao_medido',
} as const

export type StatusDoLocal = (typeof LOCAL)[keyof typeof LOCAL]

/**
 * O raio, em metros, dentro do qual a posicao "confere".
 *
 * Um quilometro, e nao cem metros. O numero e generoso de proposito, porque os
 * dois lados da conta sao imprecisos e porque os dois erros custam coisas bem
 * diferentes:
 *
 * - Apertado demais acusa aparelho trocado em instalacao correta. O tecnico
 *   desmonta o painel, confere o IMEI que ja estava certo, e na terceira vez
 *   para de ler o aviso.
 * - Frouxo demais deixa passar o aparelho da prateleira do escritorio — que
 *   fica, tipicamente, a quilometros do cliente.
 *
 * Um quilometro pega o caso real (outro bairro, outra cidade, o proprio
 * escritorio) e absorve o caso chato: rastreador cuja ultima fixacao de GPS
 * foi na rua, antes de o carro entrar na oficina coberta; celular que resolveu
 * a posicao por antena em vez de satelite.
 *
 * As imprecisoes conhecidas ENTRAM na tolerancia em vez de serem ignoradas:
 * coordenada de celular vinda de triangulacao vem com `precisao_m` de
 * quilometros, e comparar isso contra um raio fixo produziria divergencia
 * inventada pelo metodo de medicao, nao pelo aparelho.
 */
export const RAIO_DE_TOLERANCIA_M = 1000

export interface PontoGeo {
  latitude: number
  longitude: number
  /** Erro declarado da medicao, em metros. Nulo quando o aparelho nao informou. */
  precisao_m: number | null
}

/** De onde saiu a coordenada usada como referencia do local do servico. */
export type OrigemDaReferencia = 'assinatura' | 'foto'

export interface ResultadoDoLocal {
  status: StatusDoLocal
  /** `null` sempre que nao deu para comparar — nunca `false` por falta de dado. */
  confere: boolean | null
  mensagem: string
  distancia_m: number | null
  /** O raio efetivamente usado, ja somado as imprecisoes. */
  tolerancia_m: number | null
  origem_da_referencia: OrigemDaReferencia | null
  /** Onde o tecnico estava, segundo a evidencia da ordem. */
  referencia: PontoGeo | null
  /** Onde o rastreador disse que estava. */
  posicao: PontoGeo | null
}

function semComparar(status: StatusDoLocal, mensagem: string, extra: Partial<ResultadoDoLocal> = {}): ResultadoDoLocal {
  return {
    status,
    confere: null,
    mensagem,
    distancia_m: null,
    tolerancia_m: null,
    origem_da_referencia: null,
    referencia: null,
    posicao: null,
    ...extra,
  }
}

/** O que sai quando a transmissao nem chegou a ser medida. */
export function localNaoMedido(): ResultadoDoLocal {
  return semComparar(
    LOCAL.NAO_MEDIDO,
    'Sem posicao na plataforma, nao ha de onde comparar o local da instalacao.'
  )
}

/** Converte o que o Prisma devolve (Decimal) ou o Traccar manda (string|number). */
function numeroOuNulo(bruto: unknown): number | null {
  if (bruto === null || bruto === undefined || bruto === '') return null
  const n = Number(bruto)
  return Number.isFinite(n) ? n : null
}

/**
 * Le latitude, longitude e precisao de uma posicao crua da plataforma.
 *
 * `(0, 0)` e recusado pelo mesmo motivo que em `geolocalizacao.ts`: e o valor
 * que aparelho sem sinal costuma mandar, fica no Golfo da Guine, e aceitar
 * poria toda instalacao a 5.000 km do tecnico — uma divergencia gritante
 * causada por dado vazio, nao por aparelho trocado.
 */
export function coordenadaDaPosicao(bruta: Record<string, unknown>): PontoGeo | null {
  const lat = numeroOuNulo(bruta.latitude ?? bruta.lat)
  const lon = numeroOuNulo(bruta.longitude ?? bruta.lon ?? bruta.lng)
  if (lat === null || lon === null) return null
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null
  if (lat === 0 && lon === 0) return null

  // `accuracy` e opcional no Traccar e vem em metros. Negativo ou absurdo entra
  // como desconhecido: somar isso a tolerancia seria inventar folga.
  const prec = numeroOuNulo(bruta.accuracy)
  return {
    latitude: lat,
    longitude: lon,
    precisao_m: prec !== null && prec >= 0 && prec <= 100_000 ? Math.round(prec) : null,
  }
}

/**
 * A coordenada do local onde o servico foi prestado, segundo a propria ordem.
 *
 * ─── A ordem de preferencia, e por que ela e fixa ─────────────────────
 *
 * 1. a assinatura — o ato que ENCERRA o atendimento, ao lado do veiculo, com o
 *    cliente presente. E a evidencia mais forte que a ordem tem, e mora na
 *    propria linha dela.
 * 2. a foto mais recente que tenha coordenada.
 *
 * Fixa, e nao "a mais precisa" nem "a mais proxima no tempo", porque a
 * conferencia precisa dar a MESMA resposta quando alguem repetir o teste. Uma
 * regra que escolhe pela precisao troca de referencia quando entra uma foto
 * nova, e o veredito do dia seguinte contradiz o de hoje sem nada ter mudado
 * na instalacao.
 */
export async function referenciaDoTecnico(
  ordemId: bigint,
  tenantId: bigint
): Promise<{ ponto: PontoGeo; origem: OrigemDaReferencia } | null> {
  const ordem = await prisma.service_orders.findFirst({
    where: { id: ordemId, tenant_id: tenantId },
    select: { assinatura_latitude: true, assinatura_longitude: true, assinatura_precisao_m: true },
  })

  const lat = numeroOuNulo(ordem?.assinatura_latitude)
  const lon = numeroOuNulo(ordem?.assinatura_longitude)
  if (lat !== null && lon !== null) {
    return {
      ponto: { latitude: lat, longitude: lon, precisao_m: ordem?.assinatura_precisao_m ?? null },
      origem: 'assinatura',
    }
  }

  const foto = await prisma.service_order_photos.findFirst({
    where: {
      tenant_id: tenantId,
      service_order_id: ordemId,
      latitude: { not: null },
      longitude: { not: null },
    },
    select: { latitude: true, longitude: true, precisao_m: true },
    orderBy: { id: 'desc' },
  })
  const fLat = numeroOuNulo(foto?.latitude)
  const fLon = numeroOuNulo(foto?.longitude)
  if (fLat !== null && fLon !== null) {
    return {
      ponto: { latitude: fLat, longitude: fLon, precisao_m: foto?.precisao_m ?? null },
      origem: 'foto',
    }
  }

  return null
}

const ROTULO_DA_ORIGEM: Record<OrigemDaReferencia, string> = {
  assinatura: 'do ponto da assinatura',
  foto: 'do ponto da foto da instalação',
}

/**
 * Compara a posicao reportada com o local do servico.
 *
 * Nao lanca e nao reprova por ausencia: cada elo que falta tem status proprio,
 * pela mesma razao que `transmissao.ts` tem sete estados em vez de um booleano.
 */
export async function conferirLocalDaInstalacao(
  ordem: { id: bigint; tenant_id: bigint },
  posicaoBruta: Record<string, unknown>
): Promise<ResultadoDoLocal> {
  const posicao = coordenadaDaPosicao(posicaoBruta)
  if (!posicao) {
    return semComparar(
      LOCAL.SEM_COORDENADA,
      'A plataforma respondeu sem coordenada utilizavel nesta posicao, entao nao da para conferir o local. '
      + 'O aparelho pode estar reportando so por antena, sem fixacao de GPS.'
    )
  }

  const ref = await referenciaDoTecnico(ordem.id, ordem.tenant_id)
  if (!ref) {
    return semComparar(
      LOCAL.SEM_REFERENCIA,
      'Esta ordem nao tem nenhuma coordenada do atendimento para comparar. '
      + 'Tire a foto da instalacao (ou colha a assinatura) com o GPS do celular ligado e confira de novo.',
      { posicao }
    )
  }

  const metros = distanciaEmMetros(
    ref.ponto.latitude, ref.ponto.longitude, posicao.latitude, posicao.longitude
  )
  const tolerancia = RAIO_DE_TOLERANCIA_M + (ref.ponto.precisao_m ?? 0) + (posicao.precisao_m ?? 0)
  const confere = metros <= tolerancia
  const quanto = distanciaEmTexto(metros)
  const onde = ROTULO_DA_ORIGEM[ref.origem]

  return {
    status: confere ? LOCAL.CONFERE : LOCAL.DIVERGENTE,
    confere,
    mensagem: confere
      ? `A posicao reportada fica a ${quanto} ${onde} — confere com o local da instalacao.`
      : `A posicao reportada fica a ${quanto} ${onde}. `
        + 'Confira se o IMEI montado e o do aparelho que esta neste veiculo: '
        + 'rastreador de outro carro tambem responde "transmitindo".',
    distancia_m: Math.round(metros),
    tolerancia_m: Math.round(tolerancia),
    origem_da_referencia: ref.origem,
    referencia: ref.ponto,
    posicao,
  }
}
