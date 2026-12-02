/**
 * Adaptador: envolve o TraccarService existente e o expande como
 * PlatformaDeRastreamento.
 */

import type { TraccarService } from './traccar-service.js'
import type {
  PlatformaDeRastreamento,
  DispositivoNaPlataforma,
  PosicaoDoAparelho,
  EventoDaPlataforma,
  GeocercaDaPlataforma,
  GrupoDaPlataforma,
  StatusConexao,
  ComandoResultado,
} from './tracking-platform.js'
import { logger } from '../../utils/logger.js'

export class TraccarPlatformAdapter implements PlatformaDeRastreamento {
  readonly nome = 'Traccar v6'

  constructor(private readonly svc: TraccarService, private readonly tenantId: number) {}

  async testarConexao(): Promise<StatusConexao> {
    try {
      const r = await this.svc.getAllDevices()
      return {
        connected: r.success,
        message: r.success
          ? `Conectado ao Traccar: ${(r.data as unknown[]).length} dispositivo(s).`
          : `Falha no Traccar: HTTP ${r.http_code}`,
        plataforma: 'Traccar',
      }
    } catch (e) {
      return {
        connected: false,
        message: e instanceof Error ? e.message : 'Erro desconhecido ao consultar Traccar.',
        plataforma: 'Traccar',
      }
    }
  }

  async listarDispositivos(): Promise<DispositivoNaPlataforma[]> {
    const r = await this.svc.getAllDevices()
    if (!r.success || !Array.isArray(r.data)) return []
    return (r.data as unknown[]).map((d: Record<string, unknown>) => ({
      id: String(d.id ?? d.uniqueId ?? ''),
      nome: String(d.name ?? d.uniqueId ?? ''),
      imei: d.imei ?? d.imeiEquipamento ?? d.imei_equipamento ?? null,
      status: d.status ?? null,
      atributos: d.attributes && typeof d.attributes === 'object' ? (d.attributes as Record<string, unknown>) : {},
    }))
  }

  async buscarDispositivo(id: string): Promise<DispositivoNaPlataforma | null> {
    const r = await this.svc.getDevice(id)
    if (!r.success || !r.data || typeof r.data !== 'object') return null
    const d = r.data as Record<string, unknown>
    return {
      id: String(d.id ?? id),
      nome: String(d.name ?? ''),
      imei: d.imei ?? d.imeiEquipamento ?? d.imei_equipamento ?? null,
      status: d.status ?? null,
      atributos: d.attributes && typeof d.attributes === 'object' ? (d.attributes as Record<string, unknown>) : {},
    }
  }

  async ultimaPosicao(deviceId: string): Promise<PosicaoDoAparelho | null> {
    const r = await this.svc.getPosition(deviceId)
    if (!r.success || !r.data) return null
    const lista = Array.isArray(r.data) ? r.data : [r.data]
    if (lista.length === 0) return null
    const p = lista[0] as Record<string, unknown>
    return {
      deviceId,
      latitude: p.latitude != null ? Number(p.latitude) : null,
      longitude: p.longitude != null ? Number(p.longitude) : null,
      velocidade: p.speed != null ? Math.round(Number(p.speed) * 1.852) : null,
      curso: p.course != null ? Number(p.course) : null,
      endereco: p.address != null ? String(p.address) : null,
      precisao_m: p.accuracy != null ? Number(p.accuracy) : null,
      dataHora: p.deviceTime ?? p.fixTime ?? p.serverTime ? new Date(String(p.deviceTime ?? p.fixTime ?? p.serverTime)) : null,
      bruto: p,
    }
  }

  async posicoes(deviceIds?: string[]): Promise<PosicaoDoAparelho[]> {
    if (deviceIds && deviceIds.length === 0) return []
    const r = await this.svc.getPositions(deviceIds ?? [])
    if (!r.success || !Array.isArray(r.data)) return []
    return (r.data as unknown[]).map((p: Record<string, unknown>) => {
      const id = String(p.deviceId ?? '')
      return {
        deviceId: id,
        latitude: p.latitude != null ? Number(p.latitude) : null,
        longitude: p.longitude != null ? Number(p.longitude) : null,
        velocidade: p.speed != null ? Math.round(Number(p.speed) * 1.852) : null,
        curso: p.course != null ? Number(p.course) : null,
        endereco: p.address != null ? String(p.address) : null,
        precisao_m: p.accuracy != null ? Number(p.accuracy) : null,
        dataHora: p.deviceTime ?? p.fixTime ?? p.serverTime ? new Date(String(p.deviceTime ?? p.fixTime ?? p.serverTime)) : null,
        bruto: p,
      }
    })
  }

  async eventos(deviceIds: string[], de: Date, ate: Date): Promise<EventoDaPlataforma[]> {
    if (deviceIds.length === 0) return []
    const r = await this.svc.getEvents(deviceIds, de.toISOString(), ate.toISOString())
    if (!r.success || !Array.isArray(r.data)) return []
    return (r.data as unknown[]).map((e: Record<string, unknown>) => ({
      id: String(e.id ?? ''),
      deviceId: String(e.deviceId ?? ''),
      tipo: String(e.type ?? 'desconhecido'),
      descricao: String(e.type ?? 'desconhecido'),
      dataHora: e.eventTime ?? e.serverTime ? new Date(String(e.eventTime ?? e.serverTime)) : new Date(),
      bruto: e,
    }))
  }

  async enviarComando(deviceId: string, comando: string, parametros?: Record<string, unknown>): Promise<ComandoResultado> {
    const r = await this.svc.sendCommand(deviceId, comando, parametros ?? {})
    return { success: r.success, http_code: r.http_code ?? 0, data: r.data, error: r.error }
  }

  async atualizarAtributos(deviceId: string, atributos: Record<string, unknown>): Promise<ComandoResultado> {
    const r = await this.svc.safeUpdateDeviceAttrs(deviceId, atributos)
    return { success: r.success, http_code: r.http_code ?? 0, data: r.data, error: r.error }
  }

  async listarGeocercas(): Promise<GeocercaDaPlataforma[]> {
    const r = await this.svc.getGeofences()
    if (!r.success || !Array.isArray(r.data)) return []
    return (r.data as unknown[]).map((g: Record<string, unknown>) => ({
      id_externo: String(g.id ?? g.id_externo ?? ''),
      nome: String(g.name ?? g.nome ?? ''),
      descricao: g.description ?? g.descricao ?? null,
      tipo: g.geometry ?? g.tipo ?? null,
      coordenadas: g.geofenceAreas ?? g.coordenadas ?? null,
      area_plataforma: g.area ?? g.area_plataforma ?? null,
      raio: g.radius ?? g.raio ?? null,
      cor: g.color ?? g.cor ?? null,
    }))
  }

  async listarGrupos(): Promise<GrupoDaPlataforma[]> {
    const r = await this.svc.getGroups()
    if (!r.success || !Array.isArray(r.data)) return []
    return (r.data as unknown[]).map((g: Record<string, unknown>) => ({
      id: g.id ?? '',
      nome: String(g.name ?? g.nome ?? ''),
      ...g,
    }))
  }

  async vincularUsuarioDispositivo(userId: string, deviceId: string): Promise<ComandoResultado> {
    const r = await this.svc.linkDeviceToUser(userId, deviceId)
    return { success: r.success, http_code: r.http_code ?? 0, data: r.data, error: r.error }
  }

  get traccarService(): TraccarService {
    return this.svc
  }

  invalidarFactory(): void {
    logger.warn({ tenantId: this.tenantId, evento: 'plataforma_invalidada' }, 'invalido cache da plataforma')
  }
}