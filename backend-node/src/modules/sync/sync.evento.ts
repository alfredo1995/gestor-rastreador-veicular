/**
 * Ingestao dos EVENTOS da plataforma — a leitura que nao se conserta sozinha.
 *
 * ─── O que a vistoria de 27/08/2026 encontrou ─────────────────────────
 * `tracking_events` existe desde o schema V2, tem tela que a le
 * (`GET /tracking/events`, entregue na v6.8.6) e **nunca recebeu uma linha**.
 * Nao era defeito de gravacao: nao havia gravacao nenhuma. `TraccarService`
 * nem tinha metodo de eventos.
 *
 * Por isso a frase do check-list — "o reprocessamento funciona para posicao,
 * nao para evento perdido" — era verdadeira de um jeito pior do que parecia:
 * o evento nao se perdia na retentativa, ele nunca entrava.
 *
 * ─── Por que evento e diferente de posicao ────────────────────────────
 * Posicao e ESTADO: "onde o veiculo esta". Perder uma rodada nao custa nada,
 * porque a proxima pergunta a mesma coisa e recebe a resposta atual. Foi essa
 * auto-cura que fez a falta de repique parecer inexistente por meses.
 *
 * Evento e OCORRENCIA: "as 03:14 alguem cortou a energia do rastreador". Nao
 * ha pergunta futura que traga isso de volta — quem so pergunta "como esta
 * agora" nunca mais fica sabendo. E o `powerCut` e exatamente o evento que
 * antecede um furto.
 *
 * Dai a marca d'agua: a leitura retoma de onde parou, e nao do presente.
 *
 * ─── A LISTA DE PERMISSAO, e o volume que ela evita ───────────────────
 * Medido em producao (40 aparelhos, 24h): 3.644 eventos. Extrapolando para os
 * 403 da frota, **~36.700 por dia** — 13 milhoes por ano numa tabela sem
 * retencao, numa VPS compartilhada com outros sites.
 *
 * E a composicao explica tudo:
 *
 *     deviceOnline + deviceOffline   2.766   76%
 *     ignitionOn + ignitionOff         501   14%
 *     deviceStopped + deviceMoving     348    9,5%
 *     alarm                             25    0,7%
 *     commandResult                      2
 *     deviceOverspeed                    2
 *
 * Tres em cada quatro eventos sao o aparelho entrando e saindo da conexao —
 * oscilacao de sinal de celular, nao fato do negocio. O RASTOR ja sabe quando
 * um rastreador parou de falar, e sabe melhor: o vigia mede a idade da ultima
 * posicao, que e a pergunta que importa. Guardar o par online/offline seria
 * pagar 76% do custo para duplicar, pior, algo que ja existe.
 *
 * ─── Por que PERMISSAO e nao bloqueio ─────────────────────────────────
 * A lista diz o que ENTRA. Um tipo novo que a plataforma comece a emitir fica
 * de fora e **aparece na contagem de descartados**, em vez de entrar sozinho
 * e inundar a tabela. E a mesma escolha de `faturas-recorrentes` com a
 * periodicidade: o que o sistema nao conhece nao e tratado como o caso comum.
 *
 * Por isso `descartados_por_tipo` sai no resultado da rodada e vai para o log.
 * Um corte silencioso se leria como "cobrimos tudo".
 */

import { prisma } from '../../config/database.js'
import { logger } from '../../utils/logger.js'
import { utcIso8601 } from '../../services/http-client.js'
import type { PlatformaDeRastreamento } from '../../services/tracking/tracking-platform.js'
import { mapaDeVeiculos } from './sync.posicao.js'

/**
 * Os tipos que o negocio guarda.
 *
 *   alarm            corte de energia, bateria removida, botao de panico,
 *                    reboque. O evento de maior valor da lista, e o mais raro.
 *   ignitionOn/Off   quando o veiculo foi ligado e desligado. E o que sustenta
 *                    relatorio de jornada e contestacao de uso.
 *   deviceOverspeed  excesso de velocidade.
 *   geofenceEnter/   entrada e saida de cerca. O RASTOR tem geocercas e
 *   geofenceExit     `geofence_vehicles`; sem estes, cerca vinculada nao deixa
 *                    rastro nenhum deste lado.
 *   commandResult    a resposta do rastreador a um comando. E a UNICA prova de
 *                    que um bloqueio chegou ao aparelho: a plataforma aceitar o
 *                    pedido nao e o aparelho ter obedecido.
 *   maintenance      manutencao programada vencida.
 */
export const TIPOS_GUARDADOS = new Set([
  'alarm',
  'ignitionOn',
  'ignitionOff',
  'deviceOverspeed',
  'geofenceEnter',
  'geofenceExit',
  'commandResult',
  'maintenance',
])

/**
 * Aparelhos por pedido.
 *
 * Cada um vira um `deviceId=` na URL. Com 403 aparelhos a URL passaria de 6 KB
 * — e nenhum proxy garante isso; o limite comum e 8 KB e o do nginx padrao,
 * 4 KB por linha de cabecalho. Estourar nao daria erro claro: daria 414 ou
 * uma resposta truncada. Oitenta cabem com folga e a frota inteira sai em
 * seis pedidos.
 */
const APARELHOS_POR_PEDIDO = 80

/**
 * Maior janela que uma rodada consulta.
 *
 * Existe para o caso da volta: a plataforma ficou tres dias fora, a marca
 * d'agua ficou para tras, e o primeiro pedido pediria 72h de eventos de 403
 * aparelhos de uma vez — dezenas de milhares de linhas num JSON so, contra um
 * servidor que acabou de voltar. A recuperacao acontece em varias rodadas,
 * avancando seis horas de cada vez.
 */
const JANELA_MAXIMA_HORAS = 6

/**
 * De quanto tempo atras a PRIMEIRA rodada comeca.
 *
 * Sem marca d'agua nao ha "de onde parou", e as duas alternativas erram: ler
 * tudo o que a plataforma guarda alcancaria de uma vez todo o passado — a
 * armadilha do "primeira execucao alcanca o passivo inteiro" que este projeto
 * ja pagou com o worker de faturas —, e comecar de AGORA perderia a madrugada
 * de quem ligou a ingestao pela manha.
 *
 * Uma hora e o meio-termo honesto: o suficiente para nao nascer cego, pouco o
 * bastante para nao inundar.
 */
const JANELA_INICIAL_HORAS = 1

/**
 * Quanto a janela recua sobre o que ja foi lido.
 *
 * Evento pode ser gravado na plataforma DEPOIS do instante que ele carrega
 * (aparelho que estava sem sinal e despeja o acumulado ao reconectar). Sem a
 * sobreposicao, tudo que chegasse com atraso maior que o intervalo entre
 * rodadas cairia atras da marca e nunca seria lido.
 *
 * A sobreposicao e de GRACA por causa da dedupe: reler o que ja entrou nao
 * grava nada, porque o indice unico em (tenant_id, id_externo) recusa. Sem
 * aquele indice, esta linha aqui seria uma fabrica de duplicatas.
 */
const SOBREPOSICAO_MINUTOS = 10

export interface ResultadoDosEventos {
  tenant_id: number
  /** Quantos a plataforma devolveu na janela. */
  recebidos: number
  /** Quantos entraram de fato (novos, de tipo guardado, com veiculo conhecido). */
  gravados: number
  /** Chegaram mas o tipo nao esta na lista de permissao. */
  descartados: number
  /** Por tipo, para um tipo novo aparecer em vez de sumir. */
  descartados_por_tipo: Record<string, number>
  /** Vieram de aparelho que nao tem veiculo correspondente aqui. */
  sem_veiculo: number
  /** Ja estavam gravados: e a sobreposicao funcionando, nao um problema. */
  repetidos: number
  /** Ate quando esta rodada leu. */
  ate: Date | null
  /** A janela pedida foi limitada por JANELA_MAXIMA_HORAS: ainda ha atraso. */
  alcancou_o_presente: boolean
  erro?: string
}

function vazio(tenantId: number): ResultadoDosEventos {
  return {
    tenant_id: tenantId, recebidos: 0, gravados: 0, descartados: 0, descartados_por_tipo: {},
    sem_veiculo: 0, repetidos: 0, ate: null, alcancou_o_presente: true,
  }
}

/** A marca d'agua da empresa, ou null na primeira vez. */
export async function lerMarca(tenantId: bigint): Promise<{ ate: Date | null; ultimo_id: bigint | null } | null> {
  const m = await prisma.sync_marcas.findUnique({
    where: { tenant_id_recurso: { tenant_id: tenantId, recurso: 'eventos' } },
    select: { ate: true, ultimo_id: true },
  })
  return m ?? null
}

/**
 * Avanca a marca d'agua.
 *
 * So e chamada DEPOIS de a gravacao ter dado certo. Se a marca avancasse
 * antes, uma falha no INSERT deixaria a janela para tras e os eventos dela
 * nunca mais seriam pedidos — e o sintoma seria silencio, que e o pior
 * sintoma possivel para uma tabela que ninguem olha todo dia.
 */
export async function avancarMarca(tenantId: bigint, ate: Date, ultimoId: bigint | null): Promise<void> {
  const agora = new Date()
  await prisma.sync_marcas.upsert({
    where: { tenant_id_recurso: { tenant_id: tenantId, recurso: 'eventos' } },
    create: { tenant_id: tenantId, recurso: 'eventos', ate, ultimo_id: ultimoId, atualizado_em: agora },
    update: { ate, ultimo_id: ultimoId, atualizado_em: agora },
  })
}

/**
 * A janela desta rodada: de onde parou (menos a sobreposicao) ate agora, com
 * teto de JANELA_MAXIMA_HORAS.
 */
export function janelaDaRodada(marcaAte: Date | null, agora: Date): { de: Date; ate: Date; alcancouOPresente: boolean } {
  const de = marcaAte
    ? new Date(marcaAte.getTime() - SOBREPOSICAO_MINUTOS * 60_000)
    : new Date(agora.getTime() - JANELA_INICIAL_HORAS * 3600_000)

  const teto = new Date(de.getTime() + JANELA_MAXIMA_HORAS * 3600_000)
  if (teto < agora) return { de, ate: teto, alcancouOPresente: false }
  return { de, ate: agora, alcancouOPresente: true }
}

interface EventoBruto {
  id?: unknown
  deviceId?: unknown
  type?: unknown
  serverTime?: unknown
  eventTime?: unknown
  attributes?: unknown
  geofenceId?: unknown
}

/**
 * O texto que vai para a tela.
 *
 * O tipo sozinho nao basta no caso que mais importa: `alarm` pode ser corte de
 * energia, bateria removida, botao de panico ou reboque, e a diferenca esta em
 * `attributes.alarm`. Duas linhas dizendo so "alarm" seriam indistinguiveis, e
 * a mais grave se perderia entre as outras.
 */
type Detalhador = (e: EventoBruto, attrs: Record<string, unknown>) => string | null

/**
 * Um detalhador por tipo, em vez de uma escada de `if`.
 *
 * Cada um devolve `null` quando o dado que o tornaria util nao veio, e ai a
 * descricao cai para o tipo puro — que e a informacao honesta disponivel.
 */
const DETALHE: Record<string, Detalhador> = {
  alarm: (_e, a) => (a.alarm ? `alarme: ${String(a.alarm)}` : null),
  commandResult: (_e, a) => (a.result ? `resposta do rastreador: ${String(a.result)}` : null),
  geofenceEnter: (e) => (e.geofenceId ? `entrou na cerca ${String(e.geofenceId)}` : null),
  geofenceExit: (e) => (e.geofenceId ? `saiu da cerca ${String(e.geofenceId)}` : null),
  deviceOverspeed: (_e, a) => (a.speedLimit ? `acima do limite de ${String(a.speedLimit)}` : null),
}

export function descricaoDoEvento(e: EventoBruto): string {
  const tipo = String(e.type ?? 'desconhecido')
  const attrs = (e.attributes && typeof e.attributes === 'object' ? e.attributes : {}) as Record<string, unknown>
  return DETALHE[tipo]?.(e, attrs) ?? tipo
}

interface LinhaDeEvento {
  tenant_id: bigint
  vehicle_id: bigint
  tipo: string
  descricao: string
  data_hora: Date
  id_externo: bigint
  created_at: Date
}

/**
 * Traduz um evento bruto, ou diz por que ele nao entra.
 *
 * Devolve o motivo em vez de so `null` porque cada descarte tem significado
 * diferente na contagem: tipo fora da lista e decisao nossa, aparelho
 * desconhecido e cadastro faltando, e evento sem id nao pode ser deduplicado —
 * grava-lo seria criar a duplicata que o resto do arquivo existe para evitar.
 */
export function prepararEvento(
  e: EventoBruto,
  tenantId: bigint,
  veiculos: Map<string, bigint>,
  agora: Date
): { linha: LinhaDeEvento } | { descarte: 'tipo' | 'sem_veiculo' | 'sem_id'; tipo: string } {
  const tipo = String(e.type ?? '')
  if (!TIPOS_GUARDADOS.has(tipo)) return { descarte: 'tipo', tipo: tipo || '(sem tipo)' }

  // A conferencia vem ANTES da conversao, e a ordem nao e estilo: `BigInt(NaN)`
  // LANCA `RangeError`, e a excecao subiria pela rodada inteira. Um unico
  // evento com id estranho derrubaria a leitura de toda a frota.
  const numero = Number(e.id)
  if (e.id === null || e.id === undefined || !Number.isFinite(numero)) {
    return { descarte: 'sem_id', tipo }
  }
  const idExterno = BigInt(Math.trunc(numero))

  const vehicleId = veiculos.get(String(e.deviceId))
  if (!vehicleId) return { descarte: 'sem_veiculo', tipo }

  // `eventTime` e a hora do fato quando a plataforma a informa; `serverTime` e
  // quando ela registrou. A da APOLLOSAT so manda `serverTime` (conferido em
  // 27/08), e o fallback existe para os forks que mandam os dois.
  const quando = e.eventTime ?? e.serverTime
  return {
    linha: {
      tenant_id: tenantId,
      vehicle_id: vehicleId,
      tipo,
      descricao: descricaoDoEvento(e),
      data_hora: quando ? new Date(utcIso8601(String(quando))) : agora,
      id_externo: idExterno,
      created_at: agora,
    },
  }
}

/**
 * Grava os eventos de uma janela ja consultada.
 *
 * `skipDuplicates` faz o trabalho da sobreposicao: o que ja entrou e recusado
 * pelo indice unico e nao vira erro. E o que torna a releitura — que toda
 * retentativa faz — barata e segura.
 */
async function gravar(linhas: LinhaDeEvento[]): Promise<number> {
  if (linhas.length === 0) return 0
  const r = await prisma.tracking_events.createMany({ data: linhas, skipDuplicates: true })
  return r.count
}

/** Divide os aparelhos em blocos que cabem na URL. Ver APARELHOS_POR_PEDIDO. */
function blocos<T>(itens: T[], tamanho: number): T[][] {
  const saida: T[][] = []
  for (let i = 0; i < itens.length; i += tamanho) saida.push(itens.slice(i, i + tamanho))
  return saida
}

/**
 * Consulta a janela, em blocos de aparelhos.
 *
 * Um bloco que falha aborta a rodada INTEIRA, de proposito: gravar os outros e
 * avancar a marca daria a janela por lida, e os eventos do bloco que falhou
 * nunca mais seriam pedidos. Melhor nao avancar e reler tudo — a releitura e
 * barata porque a dedupe existe.
 */
async function buscarJanela(
  svc: TraccarService, aparelhos: string[], de: Date, ate: Date
): Promise<{ brutos: EventoBruto[] } | { erro: string }> {
  const brutos: EventoBruto[] = []
  for (const bloco of blocos(aparelhos, APARELHOS_POR_PEDIDO)) {
    // Sequencial: sao poucos pedidos e cada um fala com uma plataforma que ja
    // se mostrou saturada. Dispara-los juntos so aumenta a chance de timeout.
    const r = await svc.getEvents(bloco, utcIso8601(de), utcIso8601(ate))
    if (!r.success || !Array.isArray(r.data)) return { erro: r.error ?? `HTTP ${r.http_code}` }
    brutos.push(...(r.data as EventoBruto[]))
  }
  return { brutos }
}

/** Separa o que entra do que e descartado, contando cada motivo. */
function classificar(
  brutos: EventoBruto[], tenantId: bigint, veiculos: Map<string, bigint>,
  agora: Date, resultado: ResultadoDosEventos, maiorIdConhecido: bigint | null
): { linhas: LinhaDeEvento[]; maiorId: bigint | null } {
  const linhas: LinhaDeEvento[] = []
  let maiorId = maiorIdConhecido

  for (const e of brutos) {
    const p = prepararEvento(e, tenantId, veiculos, agora)
    if ('linha' in p) {
      linhas.push(p.linha)
      if (maiorId === null || p.linha.id_externo > maiorId) maiorId = p.linha.id_externo
    } else if (p.descarte === 'sem_veiculo') {
      resultado.sem_veiculo++
    } else {
      resultado.descartados++
      resultado.descartados_por_tipo[p.tipo] = (resultado.descartados_por_tipo[p.tipo] ?? 0) + 1
    }
  }
  return { linhas, maiorId }
}

/**
 * Le e grava os eventos de UMA empresa, retomando de onde parou.
 *
 * Nao lanca: plataforma fora do ar e ocorrencia normal, e derrubar a rodada
 * por causa de uma empresa deixaria as outras sem ler. Quem chama decide se
 * enfileira repique.
 */
export async function sincronizarEventosDoTenant(
  tenantId: number,
  svc: TraccarService,
  agora: Date = new Date()
): Promise<ResultadoDosEventos> {
  const id = BigInt(tenantId)
  const resultado = vazio(tenantId)

  const veiculos = await mapaDeVeiculos(id)
  if (veiculos.size === 0) return resultado

  const marca = await lerMarca(id)
  const janela = janelaDaRodada(marca?.ate ?? null, agora)
  resultado.alcancou_o_presente = janela.alcancouOPresente

  const busca = await buscarJanela(svc, [...veiculos.keys()], janela.de, janela.ate)
  if ('erro' in busca) return { ...resultado, erro: busca.erro }

  resultado.recebidos = busca.brutos.length
  const { linhas, maiorId } = classificar(busca.brutos, id, veiculos, agora, resultado, marca?.ultimo_id ?? null)

  resultado.gravados = await gravar(linhas)
  resultado.repetidos = linhas.length - resultado.gravados

  // So agora. Ver `avancarMarca`.
  await avancarMarca(id, janela.ate, maiorId)
  resultado.ate = janela.ate

  if (resultado.descartados > 0) {
    logger.debug(
      { tenant_id: tenantId, por_tipo: resultado.descartados_por_tipo },
      'eventos: descartados por tipo fora da lista de permissao'
    )
  }
  return resultado
}
