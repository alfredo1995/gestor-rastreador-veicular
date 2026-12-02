/**
 * Cliente HTTP da Cora.
 *
 * ─── O que distingue a Cora dos outros quatro ─────────────────────────
 *
 * **mTLS obrigatorio.** Nao e "TLS com verificacao": o servidor confere o
 * NOSSO certificado tambem. O prefixo `matls-` no host e literal e existe
 * justamente para marcar isso.
 *
 * ─── O que foi MEDIDO em 15/09/2026, do container de producao ────────
 *
 * Este comentario dizia que sem o certificado "a conexao nem se estabelece" e
 * que o erro apareceria como `socket hang up`. **Nao e o que acontece quando
 * nenhum certificado e apresentado:**
 *
 *     POST https://matls-clients.api.cora.com.br/token        -> HTTP 401
 *     POST https://matls-clients.api.stage.cora.com.br/token  -> HTTP 401
 *
 * O handshake fecha e a recusa vem da aplicacao. Isso importa no diagnostico:
 * um 401 da Cora NAO significa "client_id errado" — significa, com a mesma
 * probabilidade, "o certificado nao foi enviado". `descreverFalha` mostra o
 * 401 e o operador procuraria no lugar errado.
 *
 * O caso de certificado ERRADO (apresentado e recusado) continua sem medicao,
 * porque exige um par valido de outra conta. Ali a falha de handshake segue
 * plausivel — e ate alguem medir, fica dito que nao foi medido.
 *
 * **Valores em centavos inteiros.** R$ 10,01 vai como `1001`. O RASTOR guarda
 * reais decimais; a conversao mora aqui, e errar cobra cem vezes o valor. E o
 * contrario do Mercado Pago, que conta em reais — os dois adaptadores sao
 * vizinhos de pasta, o que torna o engano facil.
 *
 * **`Idempotency-Key` obrigatorio na emissao.** E o que impede uma retentativa
 * de rede de virar um segundo boleto para a mesma fatura.
 */

import { createHash } from 'node:crypto'
import { httpRequest, descreverFalha } from '../../http-client.js'
import { tokenDoGateway, esquecerToken } from '../cache-de-token.js'

const BASE_PRODUCAO = 'https://matls-clients.api.cora.com.br'
const BASE_STAGE = 'https://matls-clients.api.stage.cora.com.br'

export interface CoraResultado<T = unknown> {
  success: boolean
  http_code: number
  data: T | null
  error?: string
  /** Codigo de erro da Cora (`REC-XXXX`), quando ela devolve um. */
  codigo?: string
}

/** Reais decimais -> centavos inteiros, que e como a Cora conta. */
export function emCentavos(reais: number): number {
  return Math.round(reais * 100)
}

/** Centavos inteiros -> reais decimais. */
export function emReais(centavos: number): number {
  return Math.round(centavos) / 100
}

/**
 * A chave de idempotencia, no formato que a Cora aceita.
 *
 * ─── O defeito que isto corrige (medido em 16/09/2026) ────────────────
 *
 * O adaptador mandava `pedido.referenciaExterna` cru no `Idempotency-Key`, e
 * essa referencia e `String(invoice.id)` — "7". A Cora recusa:
 *
 *   HTTP 400 — The Idempotency-Key|x-idempotency-id header must be a valid UUID.
 *
 * Ou seja: **toda emissao pela Cora falhava**, sempre, desde que o adaptador
 * foi escrito em 23/08/2026. Os 23 testes seguiam verdes porque o cliente
 * falso aceita qualquer string no cabecalho — e era exatamente isso que
 * `exercitado: false` avisava, no registro e na tela: a traducao estava
 * provada, os nomes e formatos que a API exige nao.
 *
 * ─── Por que DETERMINISTA, e nao `randomUUID()` ───────────────────────
 *
 * Trocar por um UUID aleatorio faria a Cora aceitar e destruiria a unica coisa
 * que o cabecalho existe para garantir. A chave de idempotencia serve para que
 * uma REPETICAO da mesma requisicao — timeout de rede, retentativa da fila,
 * duplo clique — seja reconhecida como a mesma, e nao vire uma segunda
 * cobranca. Com valor sorteado a cada chamada, cada tentativa e "nova": o
 * cliente receberia dois boletos da mesma fatura, e o segundo continuaria
 * aberto depois de o primeiro ser pago.
 *
 * Entao a chave e DERIVADA: mesma fatura, mesma empresa -> sempre o mesmo
 * UUID, hoje e daqui a um mes.
 *
 * ─── Por que a empresa entra na conta ─────────────────────────────────
 *
 * Duas empresas do RASTOR podem ter, cada uma, a fatura de id 7. Derivar so do
 * id daria a mesma chave para as duas. Hoje isso nao colidiria, porque cada
 * empresa usa a credencial dela e o espaco de chaves da Cora e por conta — mas
 * e uma protecao que custa uma string e evita um desfecho que ninguem
 * depuraria: a emissao de uma empresa devolvendo a cobranca de outra.
 *
 * ─── UUIDv5, e nao um formato parecido ────────────────────────────────
 *
 * E o jeito padrao de derivar UUID de um nome (RFC 4122, secao 4.3): SHA-1 do
 * namespace + nome, com os bits de versao e variante ajustados. Escrito a mao
 * porque sao dez linhas sobre o `node:crypto` — e porque uma string com a
 * CARA de UUID que nao respeite esses bits pode ser recusada por quem valida
 * de verdade, que e o defeito que estamos consertando.
 */
export function chaveDeIdempotencia(tenantId: bigint | number, referencia: string): string {
  // Namespace proprio do RASTOR para cobranca na Cora. Qualquer UUID fixo
  // serve; o que importa e ele NAO mudar, senao a derivacao muda junto e a
  // idempotencia se perde exatamente nas faturas ja emitidas.
  const NAMESPACE = '6f1b2c34-5d6e-4a7b-8c9d-0e1f2a3b4c5d'

  const bytesDoNamespace = Buffer.from(NAMESPACE.replace(/-/g, ''), 'hex')
  const nome = Buffer.from(`cora:${String(tenantId)}:${referencia}`, 'utf8')

  const h = createHash('sha1').update(Buffer.concat([bytesDoNamespace, nome])).digest()
  // `writeUInt8`/`readUInt8` em vez de `h[6] = ...`: com
  // `noUncheckedIndexedAccess` o acesso por indice e `number | undefined`, e
  // um `!` aqui calaria o compilador exatamente onde os bits de versao e
  // variante sao definidos — que e o que separa um UUID valido de uma string
  // parecida com um.
  h.writeUInt8((h.readUInt8(6) & 0x0f) | 0x50, 6) // versao 5
  h.writeUInt8((h.readUInt8(8) & 0x3f) | 0x80, 8) // variante RFC 4122

  const x = h.subarray(0, 16).toString('hex')
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`
}

export interface ConfigCora {
  clientId: string
  /** PEM do certificado de cliente. */
  certificado: string
  /** PEM da chave privada. */
  chavePrivada: string
  baseUrl: string
  stage: boolean
  tenantId: bigint
}

export class CoraCliente {
  constructor(private readonly cfg: ConfigCora) {}

  private get base(): string {
    if (this.cfg.baseUrl) return this.cfg.baseUrl.replace(/\/+$/, '')
    return this.cfg.stage ? BASE_STAGE : BASE_PRODUCAO
  }

  private get mtls(): { cert: string; key: string } {
    return { cert: this.cfg.certificado, key: this.cfg.chavePrivada }
  }

  /**
   * O token, do cache quando ainda vale.
   *
   * `POST /token`, form-urlencoded, **com o certificado na conexao**: a
   * propria obtencao do token exige mTLS. `expires_in` e 86400 (24 h) — bem
   * mais folgado que os 600 s da Efi, mas o cache existe igual, porque um
   * token por processo vazaria entre empresas.
   */
  private async token(): Promise<string> {
    return tokenDoGateway('cora', this.cfg.tenantId, async () => {
      const r = await httpRequest(
        'POST',
        `${this.base}/token`,
        { grant_type: 'client_credentials', client_id: this.cfg.clientId },
        [],
        30,
        { verify_tls: true, form: true, mtls: this.mtls }
      )
      if (!r.success) throw new Error(`Cora recusou a credencial: ${descreverFalha(r)}`)

      const corpo = (r.data ?? {}) as Record<string, unknown>
      const token = corpo.access_token
      if (typeof token !== 'string' || !token) throw new Error('Cora nao devolveu access_token.')

      const expira = Number(corpo.expires_in)
      return {
        token,
        expiraEmSegundos: Number.isFinite(expira) && expira > 0 ? expira : 86400,
      }
    })
  }

  /**
   * Autentica e nao faz mais nada — a prova barata de que a credencial serve.
   *
   * **Esquece o token antes de pedir**, e isso nao e detalhe: com o cache
   * quente, "Testar" devolveria OK sem encostar na rede, e continuaria
   * devolvendo OK depois de a credencial ser revogada do outro lado. Teste
   * que responde do proprio bolso e teste cego.
   */
  async testarConexao(): Promise<{ ok: boolean; ambiente: string; erro?: string }> {
    const ambiente = this.cfg.stage ? 'stage' : 'producao'
    try {
      esquecerToken('cora', this.cfg.tenantId)
      await this.token()
      return { ok: true, ambiente }
    } catch (e) {
      return { ok: false, ambiente, erro: e instanceof Error ? e.message : String(e) }
    }
  }

  /**
   * Chamada autenticada, com UMA retentativa em 401.
   *
   * `timeoutSegundos` e parametro porque a emissao de carne pode levar ~40 s:
   * so a primeira parcela e registrada na hora, as demais entram em paralelo.
   * Um timeout curto marcaria como falha um carne que deu certo — e a
   * retentativa criaria um segundo carne.
   */
  async chamar<T = unknown>(
    metodo: string,
    caminho: string,
    corpo?: Record<string, unknown>,
    opcoes: { idempotencia?: string; timeoutSegundos?: number } = {}
  ): Promise<CoraResultado<T>> {
    const primeira = await this.requisitar<T>(metodo, caminho, corpo, opcoes)
    if (primeira.http_code !== 401) return primeira

    esquecerToken('cora', this.cfg.tenantId)
    return this.requisitar<T>(metodo, caminho, corpo, opcoes)
  }

  private async requisitar<T>(
    metodo: string,
    caminho: string,
    corpo: Record<string, unknown> | undefined,
    opcoes: { idempotencia?: string; timeoutSegundos?: number }
  ): Promise<CoraResultado<T>> {
    let token: string
    try {
      token = await this.token()
    } catch (e) {
      return { success: false, http_code: 0, data: null, error: e instanceof Error ? e.message : String(e) }
    }

    const cabecalhos = [`Authorization: Bearer ${token}`, 'Content-Type: application/json']
    // A derivacao mora AQUI, e nao no adaptador, de proposito: este e o unico
    // ponto por onde todo cabecalho da Cora sai. No adaptador, cada chamada
    // nova teria de lembrar de derivar — e "lembrar" foi exatamente o que
    // falhou por 24 dias. `opcoes.idempotencia` e a REFERENCIA do RASTOR
    // (`String(invoice.id)`); o UUID que a Cora exige nasce dela.
    if (opcoes.idempotencia) {
      const chave = chaveDeIdempotencia(this.cfg.tenantId, opcoes.idempotencia)
      cabecalhos.push(`Idempotency-Key: ${chave}`)
    }

    const r = await httpRequest(
      metodo,
      `${this.base}${caminho}`,
      corpo ?? {},
      cabecalhos,
      opcoes.timeoutSegundos ?? 30,
      { verify_tls: true, mtls: this.mtls }
    )

    const erro = (r.data ?? {}) as Record<string, unknown>
    return {
      success: r.success,
      http_code: r.http_code,
      data: (r.data ?? null) as T | null,
      error: r.success ? undefined : descreverFalha(r),
      codigo: typeof erro.code === 'string' ? erro.code : undefined,
    }
  }
}
