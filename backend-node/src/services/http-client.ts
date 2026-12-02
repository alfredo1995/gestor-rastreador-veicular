import { createHash } from 'node:crypto'
import { Agent, request } from 'undici'
import { env } from '../config/env.js'
import { logger } from '../utils/logger.js'
import { exigirDestinoPermitido } from './destino-permitido.js'

/**
 * Compativel com api/services/HttpClient.php do PHP.
 *
 * Diferencas: usa undici (HTTP nativo do Node 22) em vez de cURL.
 * Mesma interface: request(method, url, data, headers, timeout, options).
 * options: verify_tls, form, return_headers, cookie, raw_body.
 */

export interface HttpClientOptions {
  verify_tls?: boolean
  form?: boolean
  return_headers?: boolean
  cookie?: string
  /**
   * Corpo enviado tal como esta, sem JSON nem urlencode. Existe para SOAP: o
   * envelope XML e montado por quem chama e nao pode passar por serializacao
   * nenhuma. Quando presente, `data` e ignorado.
   *
   * Aceita `Buffer` desde 21/08/2026, para o multipart do envio de midia no
   * WhatsApp. Um JPEG passado como string vira texto: o Node o reinterpreta em
   * UTF-8 e todo byte fora do ASCII e substituido pelo caractere de
   * substituicao — o arquivo chega corrompido e o gateway responde 200, porque
   * do ponto de vista dele o upload deu certo. Binario tem de trafegar como
   * binario.
   */
  raw_body?: string | Buffer
  /** Content-Type do corpo cru. Ignorado sem `raw_body`. */
  content_type?: string
  /**
   * Certificado de CLIENTE, para quem exige mTLS (Cora e Banco Inter).
   *
   * mTLS e autenticacao nos DOIS sentidos: alem de conferir o certificado do
   * servidor, o servidor confere o nosso. Sem isso a conexao nem chega a ser
   * estabelecida — o erro nao e 401, e falha de handshake, o que costuma
   * aparecer como "socket hang up" e nao parece problema de credencial.
   *
   * PEM em STRING, e nao caminho de arquivo: a chave vive cifrada no banco
   * (`tenant_integrations`), e nao no disco. Escrever em disco para depois
   * ler seria expor a chave privada num container que outras coisas leem, e
   * exigiria persistencia que a imagem nao tem.
   */
  mtls?: { cert: string; key: string }
}

export interface HttpClientResult {
  success: boolean
  http_code: number
  data: unknown
  error?: string
  cookie?: string | null
  headers_raw?: string
}

/**
 * O motivo da falha, em texto, para mostrar a quem opera.
 *
 * ─── Por que existe ───────────────────────────────────────────────────
 * `error` so e preenchido quando a requisicao nem chegou (DNS, TLS, timeout).
 * Num HTTP 400 ou 422 o corpo da resposta — que e onde o provedor EXPLICA o
 * que houve — vai para `data`, e quem so olhava `error` mostrava "HTTP 400" e
 * jogava a explicacao fora.
 *
 * Visto em 21/08/2026 ligando o ZapMax: a tela dizia "Falha no zapmax: HTTP
 * 400" e o provedor estava dizendo, no corpo, exatamente o que faltava. O
 * mesmo acontecia na fila de WhatsApp, que gravava `erro: 'HTTP 400'` na
 * linha — quem fosse investigar uma fila parada dias depois nao teria nada.
 *
 * Procura as chaves que os provedores usam na pratica, nesta ordem, e cai
 * para o JSON cru quando nenhuma serve. Corta em 300 caracteres: a coluna
 * `erro` da fila tem limite e um HTML de erro inteiro nao ajuda ninguem.
 *
 * ─── A LISTA DE CAUSAS, e por que ela nao podia ficar de fora ─────────
 *
 * Medido em 11/09/2026, emitindo a primeira cobranca real pelo Mercado Pago:
 *
 *     { "message": "invalid parameters", "error": "bad_request",
 *       "cause": [{ "code": "108", "description": "the last_name is invalid" }] }
 *
 * A tela mostrava `HTTP 400 - invalid parameters` — o `message` sozinho, que
 * e a unica parte da resposta que NAO diz nada. Qual parametro, de qual
 * campo, por que: tudo estava em `cause`, e era jogado fora. O operador ficou
 * com um erro que nao aponta para lugar nenhum, num gateway recem-ligado, sem
 * ter como saber se o problema era a credencial, a fatura ou o cadastro.
 *
 * Nao e so do Mercado Pago: o Asaas manda `errors: [{ code, description }]` e
 * caia no JSON cru aqui. A lista de causas entra JUNTO do `message`, e nao no
 * lugar dele — o generico da o assunto, o detalhe diz o que fazer.
 */
function causasDoCorpo(obj: Record<string, unknown>): string {
  for (const chave of ['cause', 'causes', 'errors']) {
    const lista = obj[chave]
    if (!Array.isArray(lista)) continue
    const textos = lista
      .map((item) => {
        if (typeof item === 'string') return item.trim()
        if (item && typeof item === 'object') {
          const c = item as Record<string, unknown>
          for (const k of ['description', 'message', 'detail', 'erro']) {
            const v = c[k]
            if (typeof v === 'string' && v.trim()) return v.trim()
          }
        }
        return ''
      })
      .filter(Boolean)
    if (textos.length) return textos.join('; ')
  }
  return ''
}

/**
 * O texto de um campo de erro, aceitando as duas formas que os gateways usam:
 * `{ message: 'x' }` e `{ error: { message: 'x' } }`.
 */
function textoDoCampo(v: unknown): string {
  if (typeof v === 'string') return v.trim()
  if (v && typeof v === 'object') {
    const aninhado = (v as Record<string, unknown>).message
    if (typeof aninhado === 'string') return aninhado.trim()
  }
  return ''
}

export function motivoDaFalha(r: HttpClientResult): string {
  if (r.error) return r.error.slice(0, 300)

  const d = r.data
  if (typeof d === 'string') return d.trim().slice(0, 300)

  if (d && typeof d === 'object') {
    const obj = d as Record<string, unknown>
    const causas = causasDoCorpo(obj)

    for (const chave of ['message', 'error', 'erro', 'msg', 'detail', 'description']) {
      const geral = textoDoCampo(obj[chave])
      if (!geral) continue
      // A causa repetindo o generico viraria "X: X". Acontece em provedor que
      // poe a mesma frase nos dois lugares.
      const junto = causas && causas !== geral ? `${geral}: ${causas}` : geral
      return junto.slice(0, 300)
    }

    if (causas) return causas.slice(0, 300)

    try {
      return JSON.stringify(d).slice(0, 300)
    } catch {
      return ''
    }
  }

  return ''
}

/** `HTTP 400 - motivo`, ou so `HTTP 400` quando o provedor nao explicou. */
export function descreverFalha(r: HttpClientResult): string {
  const motivo = motivoDaFalha(r)
  return motivo ? `HTTP ${r.http_code} - ${motivo}` : `HTTP ${r.http_code}`
}

const dispatchersByVerify = new Map<boolean, Agent>()

function dispatcher(verifyTls: boolean): Agent {
  const cached = dispatchersByVerify.get(verifyTls)
  if (cached) return cached
  const agent = new Agent({
    connect: { rejectUnauthorized: verifyTls, timeout: 10_000 },
  })
  dispatchersByVerify.set(verifyTls, agent)
  return agent
}

/**
 * Um `Agent` por certificado, e nao um por requisicao.
 *
 * O certificado entra na criacao do `Agent`, entao um agente novo a cada
 * chamada refaria o handshake TLS toda vez e — pior — deixaria pools de
 * conexao orfaos acumulando socket ate o processo morrer.
 *
 * A chave do cache e a IMPRESSAO (sha256) do par, nao o PEM: guardar chave
 * privada como chave de um Map a deixaria legivel em qualquer dump de memoria
 * ou log de depuracao que percorresse o mapa.
 */
const dispatchersMtls = new Map<string, Agent>()

function dispatcherMtls(verifyTls: boolean, cert: string, key: string): Agent {
  const impressao = createHash('sha256').update(cert).update('\0').update(key).digest('hex')
  const chaveDoCache = `${verifyTls}:${impressao}`

  const cached = dispatchersMtls.get(chaveDoCache)
  if (cached) return cached

  const agent = new Agent({
    connect: { rejectUnauthorized: verifyTls, timeout: 10_000, cert, key },
  })
  dispatchersMtls.set(chaveDoCache, agent)
  return agent
}

/**
 * O array de cabecalhos no formato do PHP (`'Chave: valor'`) virando objeto.
 *
 * O formato e heranca do backend antigo, e fica: 40 e tantos lugares chamam
 * `httpRequest` assim. O `Accept: application/json` entra sempre — e a regra
 * do projeto, e ja evitou integracao devolvendo XML por omissao.
 */
function montarCabecalhos(headers: string[], cookie?: string): Record<string, string> {
  const obj: Record<string, string> = { Accept: 'application/json' }
  for (const h of headers) {
    const idx = h.indexOf(':')
    if (idx > 0) obj[h.slice(0, idx).trim()] = h.slice(idx + 1).trim()
  }
  if (cookie) obj.Cookie = cookie
  return obj
}

/** `{}` e `[]` contam como SEM dados: e o default de quem so quer um GET. */
function temConteudo(data: Record<string, unknown> | unknown[]): boolean {
  if (data === null || data === undefined) return false
  if (Array.isArray(data)) return data.length > 0
  return Object.keys(data).length > 0
}

/**
 * O CORPO da requisicao, e a URL que de fato vai ser chamada.
 *
 * Em funcao propria desde 07/10/2026: dentro de `httpRequest` esta arvore de
 * quatro caminhos — corpo cru (SOAP), formulario, JSON, ou query string no GET
 * — era metade da complexidade 33 da funcao. Ela ESCREVE no `headerObj` de
 * proposito: o `Content-Type` depende de qual caminho foi tomado, e separar os
 * dois faria o chamador ter de decidir duas vezes a mesma coisa.
 */
function montarCorpo(
  verb: string,
  url: string,
  data: Record<string, unknown> | unknown[],
  opcoes: { asForm: boolean; raw_body?: string | Buffer; content_type?: string },
  headerObj: Record<string, string>
): { body: string | Buffer | undefined; finalUrl: string } {
  const temDados = temConteudo(data)
  const comoQuery = new URLSearchParams(data as Record<string, string>).toString()

  // Verbo sem corpo: o unico caminho e a query string do GET.
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(verb)) {
    const soGet = verb === 'GET' && temDados && !url.includes('?')
    return { body: undefined, finalUrl: soGet ? `${url}?${comoQuery}` : url }
  }

  // Corpo cru (o SOAP da NFS-e manda o XML pronto).
  if (opcoes.raw_body !== undefined) {
    headerObj['Content-Type'] = opcoes.content_type ?? 'text/xml; charset=utf-8'
    return { body: opcoes.raw_body, finalUrl: url }
  }
  if (!temDados) return { body: undefined, finalUrl: url }

  if (opcoes.asForm) {
    headerObj['Content-Type'] = 'application/x-www-form-urlencoded'
    return { body: comoQuery, finalUrl: url }
  }
  if (!headerObj['Content-Type']) headerObj['Content-Type'] = 'application/json'
  return { body: JSON.stringify(data), finalUrl: url }
}

/**
 * Os cabecalhos da RESPOSTA no formato cru que o chamador espera.
 *
 * Cabecalho repetido (o caso do `set-cookie`) vira uma linha por valor, e nao
 * uma linha com virgulas: quem le isto procura `JSESSIONID` linha a linha.
 */
function cabecalhosEmTexto(headers: Record<string, string | string[] | undefined>): string {
  const linhas: string[] = []
  for (const [k, v] of Object.entries(headers)) {
    if (Array.isArray(v)) {
      for (const item of v) linhas.push(`${k}: ${item}`)
    } else if (v !== undefined) {
      linhas.push(`${k}: ${v}`)
    }
  }
  return linhas.join('\r\n')
}

/**
 * A resposta do undici virando o `HttpClientResult` que o resto do sistema le.
 *
 * O corpo volta como TEXTO quando nao e JSON, e isso nao e descuido: gateway
 * com erro costuma devolver HTML, e guardar o texto e o que permite ler o
 * motivo depois, no log. Um `JSON.parse` que estoura perderia a unica pista.
 */
async function montarResultado(
  res: { statusCode: number; headers: Record<string, string | string[] | undefined>; body: { text(): Promise<string> } },
  returnHeaders: boolean
): Promise<HttpClientResult> {
  const text = await res.body.text()
  let parsed: unknown = text
  try {
    parsed = JSON.parse(text)
  } catch {
    /* mantem texto cru se nao for JSON */
  }

  const result: HttpClientResult = {
    success: res.statusCode >= 200 && res.statusCode < 300,
    http_code: res.statusCode,
    data: parsed,
  }
  if (returnHeaders) {
    result.headers_raw = cabecalhosEmTexto(res.headers)
    result.cookie = extractCookie(res.headers['set-cookie'])
  }
  return result
}

/**
 * O destino e permitido? Devolve o resultado de RECUSA quando nao, e `null`
 * quando a chamada pode seguir.
 *
 * Toda saida do sistema passa por `httpRequest`, entao e aqui que o destino e
 * conferido: URL de integracao vem do banco, e a do importador vem do corpo da
 * requisicao. Ver `services/destino-permitido.ts`.
 */
async function recusaDoDestino(url: string): Promise<HttpClientResult | null> {
  try {
    await exigirDestinoPermitido(url)
    return null
  } catch (e) {
    const motivo = e instanceof Error ? e.message : String(e)
    logger.warn({ evento: 'destino_recusado', url, motivo }, 'requisicao de saida bloqueada')
    return { success: false, http_code: 0, data: null, error: motivo }
  }
}

export async function httpRequest(
  method: string,
  url: string,
  data: Record<string, unknown> | unknown[] = {},
  headers: string[] = [],
  timeoutSec = 30,
  options: HttpClientOptions = {}
): Promise<HttpClientResult> {
  const recusa = await recusaDoDestino(url)
  if (recusa) return recusa

  const verifyTls = options.verify_tls ?? env.HTTP_TLS_VERIFY_DEFAULT
  const asForm = !!options.form
  const returnHeaders = !!options.return_headers
  const cookie = options.cookie

  const headerObj = montarCabecalhos(headers, cookie)
  const verb = method.toUpperCase()
  const { body, finalUrl } = montarCorpo(verb, url, data, { asForm, ...options }, headerObj)

  try {
    const res = await request(finalUrl, {
      method: verb as 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH',
      headers: headerObj,
      body,
      bodyTimeout: timeoutSec * 1000,
      /**
       * O tempo ate o PRIMEIRO byte de resposta — e ele acompanha o timeout
       * pedido, e nao um numero proprio.
       *
       * ─── O defeito que isto corrige (16/09/2026) ──────────────────
       *
       * Era `10_000`, fixo. `timeoutSec` so alcancava o `bodyTimeout`, entao
       * quem pedia 30 s, 60 s ou 90 s recebia dez — e a requisicao morria
       * como `HTTP 0 - headers timeout after 10000`, que nao se parece com
       * "o outro lado e lento", e sim com rede caida.
       *
       * MEDIDO: a emissao da Efi em homologacao leva **~16 s** para o
       * primeiro byte (16.391 ms sem `notification_url`, 17.031 ms com ele —
       * ou seja, e ela mesma, e nao o campo). Toda emissao pela Efi falhava
       * nos 10 s, com a cobranca JA CRIADA do outro lado: o boleto nascia e o
       * RASTOR nao ficava com o `provider_id`. Boleto orfao.
       *
       * E o estrago nao era so da Efi. `cora-cliente.ts` aceita
       * `timeoutSegundos` e a emissao de carne passa **90**, com o comentario
       * explicando que "a chamada pode levar ~40 s e um timeout curto marcaria
       * como falha um carne que deu certo". Aquele 90 nunca valeu: os 10 s
       * daqui cortavam antes. Configuracao que existe, nao da erro e nao faz
       * efeito — a familia de defeito mais cara deste projeto.
       *
       * ─── Por que nao deixar o padrao do undici ────────────────────
       *
       * O padrao dele e 300 s. Um servidor que aceita a conexao e nunca
       * responde penduraria a chamada por cinco minutos — e ha caminho aqui
       * (o vigia, a rodada de faturamento) em que isso trava a fila inteira.
       * Seguir `timeoutSec` da a quem chama a decisao, que e onde ela deve
       * estar: o padrao segue 30 s para todo mundo que nao pedir nada.
       */
      headersTimeout: timeoutSec * 1000,
      dispatcher: options.mtls
        ? dispatcherMtls(verifyTls, options.mtls.cert, options.mtls.key)
        : dispatcher(verifyTls),
    })

    return await montarResultado(res, returnHeaders)
  } catch (err) {
    return {
      success: false,
      http_code: 0,
      data: '',
      error: err instanceof Error ? err.message : String(err),
    }
  }
}

function extractCookie(setCookie: string | string[] | undefined): string | null {
  if (!setCookie) return null
  const cookies = Array.isArray(setCookie) ? setCookie : [setCookie]
  // Prioriza JSESSIONID (padrao Traccar)
  for (const c of cookies) {
    const m = c.match(/(JSESSIONID=[^;\s]+)/i)
    if (m) return m[1] ?? null
  }
  const first = cookies[0]
  if (!first) return null
  const m = first.match(/^([^;\r\n]+)/)
  return m && m[1] ? m[1].trim() : null
}

/**
 * Normaliza datas para UTC ISO8601 (YYYY-MM-DDTHH:MM:SSZ),
 * formato exigido pela API Traccar.
 */
export function utcIso8601(input?: string | number | Date | null): string {
  if (input == null) return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
  let d: Date
  if (input instanceof Date) d = input
  else if (typeof input === 'number') d = new Date(input * 1000)
  else {
    const ts = Date.parse(input)
    if (isNaN(ts)) return ''
    d = new Date(ts)
  }
  return d.toISOString().replace(/\.\d{3}Z$/, 'Z')
}
