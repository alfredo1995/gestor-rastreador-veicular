import { prisma } from '../../config/database.js'
import { maybeDecrypt } from '../../core/crypto.js'
import { env } from '../../config/env.js'
import { DemoTrackingService } from './demo-tracking-service.js'
import type { PlatformaDeRastreamento } from './tracking-platform.js'

/**
 * Factory de plataforma de rastreamento por tenant.
 *
 * APENAS modo Demo — não há mais suporte a Traccar/TrackMax.
 * O lookup agora tem uma única fonte:
 *   1. tenant_integrations (tipo 'demo', status='ativo')  -> DemoTrackingService
 *   2. Se nada configurado: retorna null (modo manual — cadastro/money/operação
 *      continuam funcionando, apenas sem posições/eventos de rastreamento).
 *
 * Cache por tenant com prazo de 60 s.
 */

const VALIDADE_MS = 60_000
const cache = new Map<number, { svc: PlatformaDeRastreamento; ate: number }>()

export class TrackingClientFactory {
  static async forTenant(tenantId: number): Promise<PlatformaDeRastreamento | null> {
    const guardado = cache.get(tenantId)
    if (guardado && guardado.ate > Date.now()) return guardado.svc

    const svc = await tryFromIntegrations(tenantId)

    if (svc) cache.set(tenantId, { svc, ate: Date.now() + VALIDADE_MS })
    else cache.delete(tenantId)
    return svc
  }

  static invalidar(tenantId: number | bigint): void {
    cache.delete(Number(tenantId))
  }

  static reset(): void {
    cache.clear()
  }
}

async function tryFromIntegrations(tenantId: number): Promise<PlatformaDeRastreamento | null> {
  const i = await prisma.tenant_integrations.findFirst({
    where: { tenant_id: BigInt(tenantId), status: 'ativo' },
    orderBy: { id: 'desc' },
  })
  if (!i) return null

  const tipo = String(i.tipo ?? '').toLowerCase()

  // --- APENAS Demo: simulado, sem API externa ---
  if (tipo === 'demo' || tipo.includes('demo')) {
    return new DemoTrackingService({
      url: i.url ?? undefined,
      token: i.api_key ?? undefined,
      usuario: undefined,
    })
  }

  // Qualquer outro tipo (incluindo 'traccar', 'trackmax', etc.) retorna null
  // para Forçar o modo Demo ou manual.
  return null
}