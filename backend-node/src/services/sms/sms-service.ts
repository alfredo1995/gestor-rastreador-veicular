/**
 * Gateway de SMS — TrackMAX SMS API v1 (https://sms.trackmax.com.br/api-docs).
 *
 * Configuracao por tenant em tenant_integrations tipo='sms':
 *   - url          = base do gateway (opcional; default https://sms.trackmax.com.br)
 *   - api_key      = token Bearer "tmx_..." (cifrado com ENC:)
 *   - token        = alternativa ao api_key, para quem cadastrou pelo outro campo
 *   - config_extra = JSON opcional {"remetente":"RASTOR"}
 *
 * Endpoints do gateway:
 *   POST /api/v1/sms      { number, message, interaction } -> { success, id, mtId }
 *   POST /api/v1/sms      { numbers[], message }           -> { success, sent, failed, errors }
 *   GET  /api/v1/balance                                   -> { credits }
 *   GET  /api/v1/history?limit&offset                      -> { items, total, limit, offset }
 *   GET  /api/v1/status?id=                                -> { id, number, status, mtId, deliveryStatus, carrierName, createdAt }
 *
 * Limite do gateway: 160 caracteres por mensagem e 60 req/min por token.
 */

import { prisma } from '../../config/database.js'
import { maybeDecrypt } from '../../core/crypto.js'
import { env } from '../../config/env.js'
import { httpRequest } from '../http-client.js'

export const SMS_BASE_URL_PADRAO = 'https://sms.trackmax.com.br'
export const SMS_MAX_CARACTERES = 160
export const SMS_MAX_DESTINATARIOS = 1000

export interface SmsConfig {
  baseUrl: string
  token: string
  remetente: string | null
}

export interface SmsEnvioResult {
  success: boolean
  id?: string | null
  mtId?: string | null
  error?: string
  http_code?: number
}

export interface SmsLoteResult {
  success: boolean
  sent: number
  failed: number
  errors: unknown[]
  error?: string
}

export interface SmsStatusResult {
  id?: string
  number?: string
  status?: string
  mtId?: string
  deliveryStatus?: string
  carrierName?: string
  createdAt?: string
}

// ────────────────────────────────────────────────────────────
// Normalizacao de numero e texto
// ────────────────────────────────────────────────────────────

/**
 * Numero no formato que o gateway espera: so digitos, com DDI.
 *
 * O cadastro guarda telefone como "(85) 99999-8888". Sem DDI o gateway
 * entrega para o pais errado ou recusa, entao 10/11 digitos (fixo/celular
 * brasileiro com DDD) recebem o 55 na frente. Numero que ja veio com DDI
 * passa intacto — inclusive de outro pais.
 */
export function normalizarNumero(numero: string): string {
  const digitos = String(numero ?? '').replace(/\D/g, '')
  if (digitos.length === 10 || digitos.length === 11) return '55' + digitos
  return digitos
}

export function numeroValido(numero: string): boolean {
  const n = normalizarNumero(numero)
  return n.length >= 10 && n.length <= 15
}

const ACENTOS = 'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ'
const SEM_ACENTOS = 'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'

/**
 * Texto pronto para caber num SMS.
 *
 * Acento fora do alfabeto GSM-7 obriga o envio em UCS-2, que corta o limite
 * de 160 para 70 caracteres — a mensagem chegaria pela metade. Trocar por
 * ASCII e o preco de manter a mensagem inteira. O que ainda passar de 160
 * e truncado com reticencias, porque o gateway recusa a requisicao acima
 * disso e perder a mensagem toda seria pior.
 */
export function normalizarTexto(texto: string): string {
  let saida = ''
  for (const ch of String(texto ?? '')) {
    const i = ACENTOS.indexOf(ch)
    saida += i >= 0 ? SEM_ACENTOS[i] : ch
  }
  saida = saida.replace(/\s+/g, ' ').trim()
  if (saida.length <= SMS_MAX_CARACTERES) return saida
  return saida.slice(0, SMS_MAX_CARACTERES - 3) + '...'
}

// ────────────────────────────────────────────────────────────
// Configuracao do tenant
// ────────────────────────────────────────────────────────────

export async function loadSmsConfig(tenantId: bigint): Promise<SmsConfig | null> {
  const integ = await prisma.tenant_integrations.findFirst({
    where: { tenant_id: tenantId, tipo: 'sms', status: 'ativo' },
  })
  if (!integ) return null

  // O token pode ter sido cadastrado em api_key ou em token: os dois campos
  // aparecem no formulario de integracoes e ambos sao cifrados no banco.
  const token = maybeDecrypt(integ.api_key ?? '', env.APP_KEY).trim()
    || maybeDecrypt(integ.token ?? '', env.APP_KEY).trim()
  if (!token) return null

  const baseUrl = (integ.url ?? '').trim().replace(/\/+$/, '') || SMS_BASE_URL_PADRAO
  return { baseUrl, token, remetente: remetenteDe(integ.config_extra) }
}

/** Remetente opcional guardado como JSON em config_extra. */
function remetenteDe(configExtra: string | null): string | null {
  if (!configExtra) return null
  try {
    const extra = JSON.parse(configExtra) as Record<string, unknown>
    const r = extra?.remetente
    return typeof r === 'string' && r.trim() ? r.trim() : null
  } catch {
    return null // config_extra invalido nao impede o envio
  }
}

export async function isSmsConfigured(tenantId: bigint): Promise<boolean> {
  return (await loadSmsConfig(tenantId)) != null
}

// ────────────────────────────────────────────────────────────
// Cliente HTTP do gateway
// ────────────────────────────────────────────────────────────

export class SmsService {
  constructor(
    private readonly token: string,
    private readonly baseUrl: string = SMS_BASE_URL_PADRAO
  ) {}

  private headers(): string[] {
    return [
      'Content-Type: application/json',
      'Accept: application/json',
      'Authorization: Bearer ' + this.token,
    ]
  }

  private url(path: string): string {
    return this.baseUrl.replace(/\/+$/, '') + '/api/v1' + path
  }

  /** Envio unitario. Numero e texto ja normalizados pelo chamador. */
  async send(numero: string, mensagem: string, interaction = false): Promise<SmsEnvioResult> {
    const r = await httpRequest(
      'POST', this.url('/sms'),
      { number: numero, message: mensagem, interaction },
      this.headers(), 30, { verify_tls: true }
    )
    const body = (r.data ?? {}) as Record<string, unknown>
    if (!r.success || body.success === false) {
      return {
        success: false,
        http_code: r.http_code,
        error: r.error ?? textoDoErro(body) ?? `HTTP ${r.http_code}`,
      }
    }
    return {
      success: true,
      http_code: r.http_code,
      id: body.id != null ? String(body.id) : null,
      mtId: body.mtId != null ? String(body.mtId) : null,
    }
  }

  /** Envio em massa — o gateway aceita ate 1000 numeros por chamada. */
  async sendBulk(numeros: string[], mensagem: string): Promise<SmsLoteResult> {
    const r = await httpRequest(
      'POST', this.url('/sms'),
      { numbers: numeros, message: mensagem },
      this.headers(), 60, { verify_tls: true }
    )
    const body = (r.data ?? {}) as Record<string, unknown>
    if (!r.success || body.success === false) {
      return {
        success: false, sent: 0, failed: numeros.length, errors: [],
        error: r.error ?? textoDoErro(body) ?? `HTTP ${r.http_code}`,
      }
    }
    return {
      success: true,
      sent: Number(body.sent ?? 0),
      failed: Number(body.failed ?? 0),
      errors: Array.isArray(body.errors) ? body.errors : [],
    }
  }

  /** Creditos restantes no gateway. */
  async balance(): Promise<{ success: boolean; credits: number | null; error?: string }> {
    const r = await httpRequest('GET', this.url('/balance'), {}, this.headers(), 15, { verify_tls: true })
    const body = (r.data ?? {}) as Record<string, unknown>
    if (!r.success) {
      return { success: false, credits: null, error: r.error ?? textoDoErro(body) ?? `HTTP ${r.http_code}` }
    }
    const credits = Number(body.credits)
    return { success: true, credits: Number.isFinite(credits) ? credits : null }
  }

  /** Historico mantido pelo proprio gateway (limit maximo 100). */
  async history(limit = 20, offset = 0): Promise<{ success: boolean; items: unknown[]; total: number; error?: string }> {
    const r = await httpRequest(
      'GET', this.url(`/history?limit=${Math.min(limit, 100)}&offset=${Math.max(offset, 0)}`),
      {}, this.headers(), 20, { verify_tls: true }
    )
    const body = (r.data ?? {}) as Record<string, unknown>
    if (!r.success) {
      return { success: false, items: [], total: 0, error: r.error ?? textoDoErro(body) ?? `HTTP ${r.http_code}` }
    }
    return {
      success: true,
      items: Array.isArray(body.items) ? body.items : [],
      total: Number(body.total ?? 0),
    }
  }

  /** Status de entrega (DLR) de um envio, pelo id devolvido no send(). */
  async deliveryStatus(id: string): Promise<{ success: boolean; data: SmsStatusResult | null; error?: string }> {
    const r = await httpRequest(
      'GET', this.url(`/status?id=${encodeURIComponent(id)}`),
      {}, this.headers(), 15, { verify_tls: true }
    )
    const body = (r.data ?? {}) as Record<string, unknown>
    if (!r.success) {
      return { success: false, data: null, error: r.error ?? textoDoErro(body) ?? `HTTP ${r.http_code}` }
    }
    return { success: true, data: body as SmsStatusResult }
  }
}

/**
 * Numeros citados no array `errors` de um envio em lote.
 *
 * O gateway nao documenta a forma de cada erro — pode ser string ou objeto.
 * Em vez de assumir um formato, procura sequencias de digitos longas o
 * bastante para serem telefone em qualquer texto que venha. O que nao casar
 * fica de fora: e melhor nao atribuir a falha do que atribui-la ao numero
 * errado — quem chama compara com o total de falhas e sabe quanto sobrou.
 */
export function numerosComFalha(erros: unknown[]): Set<string> {
  const achados = new Set<string>()
  for (const erro of erros) {
    const texto = typeof erro === 'string' ? erro : JSON.stringify(erro ?? '')
    for (const trecho of texto.match(/\d{10,15}/g) ?? []) {
      achados.add(normalizarNumero(trecho))
    }
  }
  return achados
}

/** Mensagem de erro do gateway, quando ele devolve uma. */
function textoDoErro(body: Record<string, unknown>): string | null {
  for (const campo of ['error', 'message', 'erro']) {
    const v = body[campo]
    if (typeof v === 'string' && v.trim()) return v.trim()
  }
  return null
}

export async function getSmsService(tenantId: bigint): Promise<SmsService | null> {
  const cfg = await loadSmsConfig(tenantId)
  if (!cfg) return null
  return new SmsService(cfg.token, cfg.baseUrl)
}

// ────────────────────────────────────────────────────────────
// Envio com registro em sms_queue
// ────────────────────────────────────────────────────────────

export interface EnviarSmsOpcoes {
  clientId?: bigint | null
  invoiceId?: bigint | null
  clienteNome?: string | null
  interaction?: boolean
}

export interface EnviarSmsResult extends SmsEnvioResult {
  /** id da linha em sms_queue — null quando nem chegou a gravar. */
  queueId: number | null
  numero: string
  texto: string
}

/**
 * Envia um SMS e registra o resultado em sms_queue.
 *
 * Este e o ponto de entrada que o resto do sistema usa (rotas, regua de
 * cobranca, automacoes): grava a linha antes de chamar o gateway, para que
 * uma falha de rede nao apague o rastro da tentativa.
 */
export async function enviarSms(
  tenantId: bigint,
  numeroBruto: string,
  textoBruto: string,
  opts: EnviarSmsOpcoes = {}
): Promise<EnviarSmsResult> {
  const numero = normalizarNumero(numeroBruto)
  const texto = normalizarTexto(textoBruto)

  const impedimento = !numeroValido(numero) ? 'Numero invalido.'
    : !texto ? 'Mensagem vazia.'
    : null
  if (impedimento) return { success: false, error: impedimento, queueId: null, numero, texto }

  const svc = await getSmsService(tenantId)
  if (!svc) {
    return { success: false, error: 'SMS nao configurado para este tenant.', queueId: null, numero, texto }
  }

  const agora = new Date()
  const linha = await prisma.sms_queue.create({
    data: {
      tenant_id: tenantId,
      client_id: opts.clientId ?? null,
      invoice_id: opts.invoiceId ?? null,
      numero,
      cliente_nome: opts.clienteNome ?? null,
      texto,
      status: 'pendente',
      created_at: agora,
      updated_at: agora,
    },
  })

  const r = await svc.send(numero, texto, opts.interaction ?? false)

  await prisma.sms_queue.update({
    where: { id: linha.id },
    data: {
      status: r.success ? 'enviado' : 'falha',
      provider_id: r.id ?? null,
      provider_mt_id: r.mtId ?? null,
      erro: r.success ? null : (r.error ?? 'Erro desconhecido'),
      enviado_em: r.success ? new Date() : null,
      updated_at: new Date(),
    },
  })

  return { ...r, queueId: Number(linha.id), numero, texto }
}
