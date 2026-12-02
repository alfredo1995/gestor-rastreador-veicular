/**
 * CaptureServices — credencial por empresa e a sessao de acesso.
 *
 * Configuracao em tenant_integrations (tipo='captureservices', status='ativo'):
 *   usuario   login do portal (cifrado)
 *   senha     senha do portal (cifrada)
 *   url       endpoint alternativo; em branco usa o de producao
 *   config_extra  JSON opcional: { "team_id": "...", "cnpj": "..." }
 *
 * ─── Por que ha cache de sessao ──────────────────────────────────────
 * `Auth` devolve a chave usada por TODAS as demais operacoes, e `GetTeamID`
 * depende dela. Sem cache, emitir uma nota custaria tres chamadas SOAP em vez
 * de uma, e o portal veria uma rajada de logins a cada lote de emissao.
 *
 * O cache e por processo e curto de proposito: chave invalida no provedor tem
 * de expirar sozinha, sem exigir restart. Quando uma operacao volta recusada,
 * `invalidarSessao()` derruba a entrada e a proxima tentativa reautentica —
 * e assim que uma senha trocada no portal se resolve sem intervencao.
 */

import { prisma } from '../../config/database.js'
import { maybeDecrypt } from '../../core/crypto.js'
import { env } from '../../config/env.js'
import { logger } from '../../utils/logger.js'
import {
  auth, getTeamId, CAPTURE_ENDPOINT_PADRAO, type CaptureConfig,
} from './captureservices-client.js'

/** Tempo de vida da chave de acesso no cache. O servico nao informa validade. */
const TTL_SESSAO_MS = 25 * 60 * 1000

interface Sessao {
  acesso: string
  teamId: string
  expiraEm: number
}

const sessoes = new Map<string, Sessao>()

export interface ConfigCapture extends CaptureConfig {
  /** CNPJ do emitente, sem mascara — vem do contrato fiscal ou do config_extra. */
  cnpj: string | null
  /** TeamID fixado na integracao, quando o portal ja informou um. */
  teamIdFixo: string | null
}

/** Le a credencial da empresa. Devolve null quando nao ha integracao utilizavel. */
export async function carregarConfigCapture(tenantId: bigint): Promise<ConfigCapture | null> {
  const integ = await prisma.tenant_integrations.findFirst({
    where: { tenant_id: tenantId, tipo: 'captureservices', status: 'ativo' },
  })
  if (!integ) return null

  const usuario = maybeDecrypt(integ.usuario ?? '', env.APP_KEY).trim()
  const senha = maybeDecrypt(integ.senha ?? '', env.APP_KEY).trim()
  if (!usuario || !senha) return null

  let teamIdFixo: string | null = null
  let cnpj: string | null = null
  if (integ.config_extra) {
    try {
      const extra = JSON.parse(integ.config_extra) as Record<string, unknown>
      if (typeof extra.team_id === 'string' && extra.team_id.trim()) teamIdFixo = extra.team_id.trim()
      if (typeof extra.cnpj === 'string' && extra.cnpj.trim()) cnpj = extra.cnpj.replace(/\D/g, '')
    } catch {
      logger.warn({ evento: 'captureservices_config_extra_invalido', tenant_id: String(tenantId) }, 'config_extra nao e JSON valido')
    }
  }

  return {
    endpoint: (integ.url ?? '').trim() || CAPTURE_ENDPOINT_PADRAO,
    usuario,
    senha,
    verifyTls: true,
    timeoutSec: 60,
    cnpj,
    teamIdFixo,
  }
}

function chaveCache(tenantId: bigint): string {
  return String(tenantId)
}

/** Derruba a sessao em cache: proxima chamada reautentica. */
export function invalidarSessao(tenantId: bigint): void {
  sessoes.delete(chaveCache(tenantId))
}

/** Esquece tudo — usado por teste e por worker que troca de contexto. */
export function limparSessoes(): void {
  sessoes.clear()
}

export interface SessaoResolvida {
  config: ConfigCapture
  acesso: string
  teamId: string
}

/**
 * Autentica (ou reaproveita a sessao) e resolve o TeamID do CNPJ.
 *
 * O CNPJ vem de fora — do contrato fiscal, que e onde ele foi VENDIDO — e nao
 * do cadastro da empresa: se o cadastro mudar, a nota tem de continuar saindo
 * sob o documento contratado.
 */
export async function abrirSessao(
  tenantId: bigint,
  cnpjContrato: string | null,
  agora = Date.now()
): Promise<{ sessao?: SessaoResolvida; erro?: string }> {
  const config = await carregarConfigCapture(tenantId)
  if (!config) {
    return { erro: 'Integracao CaptureServices nao configurada: informe usuario e senha do portal em Integracoes.' }
  }

  const cnpj = (cnpjContrato ?? config.cnpj ?? '').replace(/\D/g, '')
  if (!cnpj) {
    return { erro: 'CNPJ do emitente ausente: sem ele o provedor nao identifica a equipe.' }
  }

  const cache = sessoes.get(chaveCache(tenantId))
  if (cache && cache.expiraEm > agora) {
    return { sessao: { config, acesso: cache.acesso, teamId: cache.teamId } }
  }

  const rAuth = await auth(config)
  if (!rAuth.ok || !rAuth.texto.trim()) {
    return { erro: rAuth.erro ?? 'Falha ao autenticar no CaptureServices.' }
  }
  const acesso = rAuth.texto.trim()

  let teamId = config.teamIdFixo ?? ''
  if (!teamId) {
    const rTeam = await getTeamId(config, acesso, cnpj)
    if (!rTeam.ok || !rTeam.texto.trim()) {
      return { erro: rTeam.erro ?? `CaptureServices nao devolveu TeamID para o CNPJ ${cnpj}.` }
    }
    teamId = rTeam.texto.trim()
  }

  sessoes.set(chaveCache(tenantId), { acesso, teamId, expiraEm: agora + TTL_SESSAO_MS })
  return { sessao: { config, acesso, teamId } }
}

/** Testa a credencial sem emitir nada — usado pelo botao "Testar" de Integracoes. */
export async function testarCredencial(
  tenantId: bigint,
  cnpjContrato: string | null
): Promise<{ ok: boolean; mensagem: string; team_id?: string }> {
  invalidarSessao(tenantId)
  const r = await abrirSessao(tenantId, cnpjContrato)
  if (!r.sessao) return { ok: false, mensagem: r.erro ?? 'Falha ao autenticar.' }
  return { ok: true, mensagem: 'Autenticado no CaptureServices.', team_id: r.sessao.teamId }
}
