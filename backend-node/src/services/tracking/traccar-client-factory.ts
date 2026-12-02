import { prisma } from '../../config/database.js'
import { maybeDecrypt } from '../../core/crypto.js'
import { env } from '../../config/env.js'
import { TraccarService } from './traccar-service.js'
import { comecaCom } from '../../core/busca.js'

/**
 * 1 cliente Traccar unico por tenant, cached no escopo do request.
 * Lookup em 3 fontes priorizadas:
 *   1. tenants.api_*           (modo_operacao='api')
 *   2. tenant_integrations     (tipo LIKE 'traccar%' AND status='ativo')
 *   3. tracking_accounts       (legacy)
 *
 * Para cada lookup, decifra api_email/api_senha/api_token/api_key/auth_basic
 * via Crypto.maybeDecrypt (compat com valores ENC: gravados em v5.5.3).
 */

/**
 * Cache POR EMPRESA e com prazo.
 *
 * A chave sempre foi o `tenantId` — um tenant nunca recebe o cliente de outro.
 * O que faltava era validade: ate 16/09/2026 a entrada vivia ate o processo
 * reiniciar. Trocar a URL, a senha ou o token da plataforma (ou passar a
 * empresa para modo manual) nao tinha efeito: sincronizacao, bloqueio da regua,
 * comandos e o proprio "testar conexao" seguiam usando a credencial REVOGADA,
 * contra um servidor que a empresa talvez nem usasse mais. E `null` ("sem
 * plataforma") tambem ficava gravado para sempre, entao configurar a
 * integracao so valia depois de um deploy.
 *
 * Agora a entrada expira em 60 s e `null` nao e guardado. `invalidar(tenant)`
 * existe para quem grava credencial e quer efeito imediato.
 */
const VALIDADE_MS = 60_000
const cache = new Map<number, { svc: TraccarService; ate: number }>()

export class TraccarClientFactory {
  static async forTenant(tenantId: number): Promise<TraccarService | null> {
    const guardado = cache.get(tenantId)
    if (guardado && guardado.ate > Date.now()) return guardado.svc

    const svc =
      (await tryFromTenants(tenantId)) ??
      (await tryFromIntegrations(tenantId)) ??
      (await tryFromTrackingAccounts(tenantId))

    if (svc) cache.set(tenantId, { svc, ate: Date.now() + VALIDADE_MS })
    else cache.delete(tenantId)
    return svc
  }

  /** Descarta o cliente de UMA empresa — chamar ao gravar credencial dela. */
  static invalidar(tenantId: number | bigint): void {
    cache.delete(Number(tenantId))
  }

  static reset(): void {
    cache.clear()
  }
}

async function tryFromTenants(tenantId: number): Promise<TraccarService | null> {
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
  return svc
}

async function tryFromIntegrations(tenantId: number): Promise<TraccarService | null> {
  const i = await prisma.tenant_integrations.findFirst({
    // `comecaCom` e nao `startsWith` direto: o tipo e digitado na tela de
    // Integracoes, e no PostgreSQL "Traccar" nao casaria com o prefixo
    // minusculo — a integracao simplesmente nao seria encontrada, e o sistema
    // se comportaria como se a empresa nao tivesse plataforma configurada.
    where: { tenant_id: BigInt(tenantId), tipo: comecaCom('traccar'), status: 'ativo' },
    orderBy: { id: 'desc' },
  })
  if (!i) return null

  let version: 'v5' | 'v6' = 'v6'
  try {
    const cfg = i.config_extra ? JSON.parse(i.config_extra) : null
    if (cfg && typeof cfg === 'object' && (cfg as { version?: string }).version) {
      version = (cfg as { version: string }).version === 'v5' ? 'v5' : 'v6'
    }
  } catch { /* default v6 */ }

  const apiKey = maybeDecrypt(i.api_key ?? '', env.APP_KEY)
  return new TraccarService(i.url ?? '', apiKey, version)
}

async function tryFromTrackingAccounts(tenantId: number): Promise<TraccarService | null> {
  try {
    const a = await prisma.tracking_accounts.findFirst({
      where: { tenant_id: BigInt(tenantId), status: 'ativo' },
      orderBy: { id: 'desc' },
    })
    if (!a) return null
    const authBasic = maybeDecrypt(a.auth_basic ?? '', env.APP_KEY)
    const v: 'v5' | 'v6' = a.versao === 'v5' ? 'v5' : 'v6'
    return new TraccarService(a.url ?? '', authBasic, v)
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
  host = host.replace(/:\d+$/, '').split('/')[0] ?? host
  return port ? `${scheme}://${host}:${port}` : `${scheme}://${host}`
}
