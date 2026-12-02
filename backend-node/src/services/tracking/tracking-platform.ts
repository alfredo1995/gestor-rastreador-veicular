/**
 * Contrato de qualquer plataforma de rastreamento conectada ao Gestor Rastreador Veicular.
 *
 * O negocio (cadastro, dinheiro, operacao) nao conhece Traccar, TrackMax nem
 * nenhuma plataforma concreta. Ele conhece so esta interface. Qualquer
 * implementacao nova (OutraPlataformaService, DemoTrackingService, etc.)
 * preenche este contrato e fica disponivel para todos os tenants.
 *
 * Tres respostas para tudo que vem do aparelho: sim, nao e NAO SEI (null).
 * Nunca transforma ausencia em `false`.
 */

import type { HttpClientResult } from '../http-client.js'

export interface DeviceBruto {
  id?: unknown
  uniqueId?: unknown
  name?: unknown
  imei?: unknown
  status?: unknown
  attributes?: unknown
  [key: string]: unknown
}

export interface PosicaoBruta {
  deviceId?: unknown
  latitude?: unknown
  longitude?: unknown
  speed?: unknown
  course?: unknown
  address?: unknown
  accuracy?: unknown
  deviceTime?: unknown
  fixTime?: unknown
  serverTime?: unknown
  attributes?: unknown
  [key: string]: unknown
}

export interface EventoBruto {
  id?: unknown
  deviceId?: unknown
  type?: unknown
  serverTime?: unknown
  eventTime?: unknown
  attributes?: unknown
  geofenceId?: unknown
  [key: string]: unknown
}

export interface ComandoResultado {
  success: boolean
  http_code: number
  data: unknown
  error?: string
}

export interface DispositivoNaPlataforma {
  id: string
  nome: string
  imei: string | null
  status: string | null
  atributos: Record<string, unknown>
}

export interface PosicaoDoAparelho {
  deviceId: string
  latitude: number | null
  longitude: number | null
  velocidade: number | null
  curso: number | null
  endereco: string | null
  precisao_m: number | null
  dataHora: Date | null
  bruto: Record<string, unknown>
}

export interface EventoDaPlataforma {
  id: string
  deviceId: string
  tipo: string
  descricao: string
  dataHora: Date
  bruto: Record<string, unknown>
}

export interface GeocercaDaPlataforma {
  id_externo: string
  nome: string
  descricao: string | null
  tipo: string | null
  coordenadas: string | null
  area_plataforma: number | null
  raio: number | null
  cor: string | null
}

export interface GrupoDaPlataforma {
  id: number | string
  nome: string
  [key: string]: unknown
}

export interface StatusConexao {
  connected: boolean
  message: string
  plataforma: string
}

export interface PlatformaDeRastreamento {
  /** Nome exibido na tela de Integracoes (ex. "Demo", "Traccar v6"). */
  readonly nome: string

  /** Testa se a plataforma responde e as credenciais estao validas. */
  testarConexao(): Promise<StatusConexao>

  /** Lista todos os dispositivos cadastrados na plataforma. */
  listarDispositivos(): Promise<DispositivoNaPlataforma[]>

  /** Busca UM dispositivo pelo id na plataforma. */
  buscarDispositivo(id: string): Promise<DispositivoNaPlataforma | null>

  /** Ultima posicao conhecida de um dispositivo. */
  ultimaPosicao(deviceId: string): Promise<PosicaoDoAparelho | null>

  /** Posicoes de varios dispositivos (lista vazia = todos). */
  posicoes(deviceIds?: string[]): Promise<PosicaoDoAparelho[]>

  /** Eventos de uma lista de aparelhos num intervalo. */
  eventos(deviceIds: string[], de: Date, ate: Date): Promise<EventoDaPlataforma[]>

  /** Envia comando ao aparelho (engineStop, positionSingle, rebootDevice, etc.). */
  enviarComando(deviceId: string, comando: string, parametros?: Record<string, unknown>): Promise<ComandoResultado>

  /** Atualiza atributos do aparelho (GET-merge-PUT, nao sobrescreve o que nao veio). */
  atualizarAtributos(deviceId: string, atributos: Record<string, unknown>): Promise<ComandoResultado>

  /** Lista geocercas da plataforma. */
  listarGeocercas(): Promise<GeocercaDaPlataforma[]>

  /** Lista grupos/clientes da plataforma. */
  listarGrupos(): Promise<GrupoDaPlataforma[]>

  /** Vincula UM usuario a UM dispositivo (permissao de visualizacao). */
  vincularUsuarioDispositivo(userId: string, deviceId: string): Promise<ComandoResultado>
}

export { utcIso8601 } from '../http-client.js'
