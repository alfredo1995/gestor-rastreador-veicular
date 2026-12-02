import { prisma } from '../../config/database.js'
import { maybeDecrypt } from '../../core/crypto.js'
import { env } from '../../config/env.js'
import { DemoTrackingService } from './demo-tracking-service.js'
import { TraccarService } from './traccar-service.js'
import { TraccarPlatformAdapter } from './traccar-platform-adapter.js'
import type { PlatformaDeRastreamento } from './tracking-platform.js'

/**
 * Factory de plataforma de rastreamento por tenant.
 *
 * Lookup em ordem de prioridade:
 *   1. tenant_integrations (tipo 'demo' ou 'traccar%', status='ativo')  -> demo ou Traccar
 *   2. tenants.api_* (modo_operacao='api')                              -> Traccar
 *   3. tracking_accounts (legacy, status='ativo')                       -> Traccar
 *
 * Quando nenhuma integracao esta configurada, o tenant opera em MODO MANUAL:
 * nao ha plataforma de rastreamento conectada. O sistema continua funcionando
 * para cadastro, dinheiro e operacao; apenas nao ha posicoes nem eventos.
 *
 * Cache por tenant com prazo de 60 s (mesmo comportamento do factory antigo).
 */

const VALIDADE_MS = 60_000
const cache = new Map<number, { svc: PlatformaDeRastreamento; ate: number }>()

export class TrackingClientFactory {
  static async forTenant(tenantId: number): Promise<PlatformaDeRastreamento | null> {
    const guardado = cache.get(tenantId)
    if (guardado && guardado.ate > Date.now()) return guardado.svc

    const svc =
      (await tryFromIntegrations(tenantId)) ??
      (await tryFromTenants(tenantId)) ??
      (await tryFromTrackingAccounts(tenantId))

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

  // --- Demo: simulado, sem API externa ---
  if (tipo === 'demo' || tipo.includes('demo')) {
    return new DemoTrackingService({
      url: i.url ?? undefined,
      token: i.api_key ?? undefined,
      usuario: undefined,
    })
  }

  // --- Traccar / TrackMax ---
  if (tipo.includes('traccar') || tipo.includes('trackmax')) {
    let version: 'v5' | 'v6' = 'v6'
    try {
      const cfg = i.config_extra ? JSON.parse(i.config_extra) : null
      if (cfg && typeof cfg === 'object' && (cfg as { version?: string }).version) {
        version = (cfg as { version: string }).version === 'v5' ? 'v5' : 'v6'
      }
    } catch { /* default v6 */ }

    const apiKey = maybeDecrypt(i.api_key ?? '', env.APP_KEY)
    const svc = new TraccarService(i.url ?? '', apiKey, version)
    return new TraccarPlatformAdapter(svc, tenantId)
  }

  return null
}

async function tryFromTenants(tenantId: number): Promise<PlatformaDeRastreamento | null> {
  const t = await prisma.tenants.findUnique({
    where: { id: BigInt(tenantId) },
    select: {
      modo_operacao: true,
      api_plataforma: true,
      api_url: true,
      api_porta: true,
      api_email: true,
      api_senha: true,
      api_token: true,
      api_verify_tls: true,
    },
  })
  if (!t || t.modo_operacao !== 'api' || !t.api_url) return null

  const baseUrl = buildBaseUrl(t.api_url, t.api_porta ?? '')
  const version: 'v5' | 'v6' = (t.api_plataforma ?? '').includes('v5') ? 'v5' : 'v6'

  const email = maybeDecrypt(t.api_email ?? '', env.APP_KEY)
  const senha = maybeDecrypt(t.api_senha ?? '', env.APP_KEY)
  const token = maybeDecrypt(t.api_token ?? '', env.APP_KEY)
  const basicAuth = email && senha ? Buffer.from(`${email}:${senha}`).toString('base64') : ''

  const svc = new TraccarService(baseUrl, basicAuth, version)
  if (token) svc.setBearerToken(token)
  if (t.api_verify_tls !== null && t.api_verify_tls !== undefined) {
    svc.setVerifyTls(t.api_verify_tls === 1)
  }
  return new TraccarPlatformAdapter(svc, tenantId)
}

async function tryFromTrackingAccounts(tenantId: number): Promise<PlatformaDeRastreamento | null> {
  try {
    const a = await prisma.tracking_accounts.findFirst({
      where: { tenant_id: BigInt(tenantId), status: 'ativo' },
      orderBy: { id: 'desc' },
    })
    if (!a) return null
    const authBasic = maybeDecrypt(a.auth_basic ?? '', env.APP_KEY)
    const v: 'v5' | 'v6' = a.versao === 'v5' ? 'v5' : 'v6'
    const svc = new TraccarService(a.url ?? '', authBasic, v)
    return new TraccarPlatformAdapter(svc, tenantId)
  } catch {
    return null
  }
}

function buildBaseUrl(url: string, port: string): string {
  let cleaned = url.replace(/\/$/, '')
  let scheme = 'http'
  let host = cleaned

  const m = cleaned.match(/^(https?):\/\/(.+)$/i)
  if (m) {
    scheme = m[1]?.toLowerCase() ?? 'http'
    host = m[2] ?? cleaned
  }
  host = host.replace(/:\\d+$/, '').split('/')[0] ?? host
  return port ? `${scheme}://${host}:${port}` : `${scheme}://${host}`
}