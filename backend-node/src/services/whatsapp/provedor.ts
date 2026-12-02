/**
 * O contrato que todo provedor de WhatsApp cumpre.
 *
 * ─── Por que existe ───────────────────────────────────────────────────
 * Ate 21/08/2026 havia UM provedor (WPPConnect) e o worker da fila falava
 * direto com a classe dele. Entrou o ZapMax, que e outra coisa: endpoint
 * unico, token no Bearer, sem sessao e sem QR. Sem uma interface no meio, o
 * `fila-whatsapp.ts` precisaria saber de qual provedor se trata para chamar o
 * metodo certo — e cada provedor novo espalharia um `if` a mais por arquivos
 * que nao tem nada a ver com isso.
 *
 * Aqui quem sabe a diferenca e a fabrica no fim deste arquivo. Todo o resto do
 * sistema recebe `ClienteDeWhatsApp` e chama `sendText`.
 *
 * ─── O que NAO entrou no contrato ─────────────────────────────────────
 * `getQrCode` e `status` de conexao ficaram fora dos metodos obrigatorios.
 * Eles existem no WPPConnect, que hospeda a sessao, e NAO existem no ZapMax,
 * cuja documentacao expoe um unico endpoint (`/api/messages/send`). Poe-los no
 * contrato obrigaria o ZapMax a inventar uma resposta — e resposta inventada
 * em tela de diagnostico e pior que a ausencia dela, porque quem le acredita.
 *
 * Quem precisa deles pergunta antes: `if (cliente.suporta('qrcode'))`.
 */

import { maybeDecrypt } from '../../core/crypto.js'
import { env } from '../../config/env.js'
import { WhatsAppService } from './whatsapp-service.js'
import { ZapMaxService } from './zapmax-service.js'

/** Recursos que um provedor pode ou nao ter. */
export type RecursoDoProvedor = 'qrcode' | 'status_conexao' | 'midia'

/** Arquivo pronto para envio. */
export interface MidiaParaEnvio {
  /** Bytes do arquivo. Binario, nunca string — ver `raw_body` no http-client. */
  conteudo: Buffer
  /** Nome que o destinatario vera. Vai no `filename` do multipart. */
  nomeArquivo: string
  mimeType: string
  legenda?: string
}

/** Desfecho de um envio, no formato que o worker da fila ja entende. */
export interface ResultadoDeEnvio {
  success: boolean
  http_code: number
  data: unknown
  error?: string
}

export interface ClienteDeWhatsApp {
  /** Identificador curto, para log e para a tela de status dizer com quem fala. */
  readonly provedor: string
  suporta(recurso: RecursoDoProvedor): boolean
  sendText(numero: string, texto: string): Promise<ResultadoDeEnvio>
  enviarMidia(numero: string, midia: MidiaParaEnvio): Promise<ResultadoDeEnvio>
}

/** Provedores conhecidos. O valor e o que fica gravado em `config_extra`. */
export const PROVEDORES = ['wppconnect', 'zapmax'] as const
export type Provedor = (typeof PROVEDORES)[number]

/**
 * Provedor usado quando a integracao nao diz qual e.
 *
 * `wppconnect` de proposito: toda integracao gravada antes de 21/08/2026 e
 * dele, e nenhuma tem o campo. Trocar o default migraria essas empresas para
 * outro gateway sem ninguem pedir.
 */
export const PROVEDOR_PADRAO: Provedor = 'wppconnect'

function ehProvedor(v: unknown): v is Provedor {
  return typeof v === 'string' && (PROVEDORES as readonly string[]).includes(v)
}

/**
 * Le `config_extra` sem deixar um JSON torto derrubar o envio.
 *
 * O campo e texto livre no banco e ja carrega `session` para o WPPConnect.
 * Um valor corrompido nao pode impedir a empresa de mandar mensagem: cai no
 * default, que e o comportamento de antes.
 */
export function lerConfigExtra(configExtra: string | null): Record<string, unknown> {
  try {
    const cfg = configExtra ? JSON.parse(configExtra) : null
    return cfg && typeof cfg === 'object' && !Array.isArray(cfg) ? (cfg as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

/** Qual provedor esta integracao usa. */
export function provedorDaIntegracao(configExtra: string | null): Provedor {
  const cfg = lerConfigExtra(configExtra)
  return ehProvedor(cfg.provedor) ? cfg.provedor : PROVEDOR_PADRAO
}

/** Sessao do WPPConnect. Instalacoes antigas gravaram em `config_extra`. */
export function sessaoDaIntegracao(sessionId: string | null, configExtra: string | null): string {
  const cfg = lerConfigExtra(configExtra)
  return typeof cfg.session === 'string' && cfg.session ? cfg.session : (sessionId ?? 'default')
}

/** Linha de `tenant_integrations`, no minimo que a fabrica precisa. */
export interface LinhaDeIntegracao {
  url: string | null
  api_key: string | null
  token: string | null
  session_id: string | null
  config_extra: string | null
}

/**
 * Monta o cliente da empresa. `null` quando a integracao nao da para usar.
 *
 * Devolver `null` e caso NORMAL, nao erro: a maioria das empresas ainda nao
 * conectou numero. Quem chama trata como "nao configurado".
 */
export function clienteDoProvedor(integracao: LinhaDeIntegracao): ClienteDeWhatsApp | null {
  const provedor = provedorDaIntegracao(integracao.config_extra)

  // O token pode estar em `api_key` ou em `token`: os dois campos existem no
  // formulario de integracao e quem cadastra usa ora um, ora outro. Mesmo
  // criterio ja adotado no gateway de SMS.
  const segredo =
    maybeDecrypt(integracao.api_key ?? '', env.APP_KEY) ||
    maybeDecrypt(integracao.token ?? '', env.APP_KEY)

  if (provedor === 'zapmax') {
    // URL nao e obrigatoria: o ZapMax tem endereco fixo e documentado. Exigi-la
    // faria a integracao parecer quebrada por um campo que nao ha o que
    // preencher. Sem TOKEN, porem, nao ha o que tentar.
    if (!segredo) return null
    return new ZapMaxService(segredo, integracao.url ?? undefined)
  }

  // WPPConnect: a URL e a do servidor da propria empresa, entao e obrigatoria.
  if (!integracao.url) return null
  return new WhatsAppService(
    integracao.url,
    segredo,
    sessaoDaIntegracao(integracao.session_id, integracao.config_extra)
  )
}
