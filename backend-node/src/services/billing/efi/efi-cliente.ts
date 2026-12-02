/**
 * Cliente HTTP da API de Cobrancas da Efi (ex-Gerencianet).
 *
 * ─── Qual API e esta ──────────────────────────────────────────────────
 *
 * A Efi tem DUAS APIs que se confundem, e a diferenca decide se e preciso
 * certificado:
 *
 *   - **API Pix** (`pix.api.efipay.com.br`) — exige certificado P12;
 *   - **API de Cobrancas** (`cobrancas.api.efipay.com.br`) — que e esta.
 *     Autentica so por Client_Id/Client_Secret, e o boleto dela ja nasce com
 *     QR Code Pix embutido ("Bolix").
 *
 * `registro.ts` dizia, ate 23/08/2026, que a Efi "exige certificado P12 para
 * PIX" e por isso estava bloqueada. Vale para a primeira; para o que o RASTOR
 * precisa, nao entra certificado nenhum.
 *
 * ─── Valores em centavos ──────────────────────────────────────────────
 *
 * Como a Cora, a Efi conta em CENTAVOS INTEIROS: R$ 10,01 vai como `1001`. O
 * RASTOR guarda reais decimais, entao a conversao mora aqui — errar isso
 * cobra cem vezes o valor, e o erro nao aparece em teste que use numeros
 * redondos.
 */

import { httpRequest, descreverFalha } from '../../http-client.js'
import { tokenDoGateway, esquecerToken } from '../cache-de-token.js'

const BASE_PRODUCAO = 'https://cobrancas.api.efipay.com.br'
const BASE_HOMOLOGACAO = 'https://cobrancas-h.api.efipay.com.br'

export interface EfiResultado<T = unknown> {
  success: boolean
  http_code: number
  data: T | null
  error?: string
}

/** Reais decimais -> centavos inteiros, que e como a Efi conta. */
export function emCentavos(reais: number): number {
  return Math.round(reais * 100)
}

/** Centavos inteiros -> reais decimais, para voltar ao vocabulario do RASTOR. */
export function emReais(centavos: number): number {
  return Math.round(centavos) / 100
}

export interface ConfigEfi {
  clientId: string
  clientSecret: string
  /** URL base explicita; em branco usa producao. */
  baseUrl: string
  homologacao: boolean
  tenantId: bigint
}

export class EfiCliente {
  constructor(private readonly cfg: ConfigEfi) {}

  /**
   * De qual empresa e esta credencial.
   *
   * O adaptador precisa disto para montar o endereco de webhook, que carrega o
   * id do tenant. Sai daqui, e nao de um parametro novo em `criarCobranca`:
   * quem sabe de quem e a credencial e quem a carregou.
   */
  get tenantId(): bigint {
    return this.cfg.tenantId
  }

  private get base(): string {
    if (this.cfg.baseUrl) return this.cfg.baseUrl.replace(/\/+$/, '')
    return this.cfg.homologacao ? BASE_HOMOLOGACAO : BASE_PRODUCAO
  }

  /**
   * O token, do cache quando ainda vale.
   *
   * `expires_in` da Efi e **600 s** por padrao — dez minutos. E curto o
   * bastante para vencer no meio de uma remessa de faturas, e e por isso que
   * o cache tem margem em vez de esperar o 401.
   */
  private async token(): Promise<string> {
    return tokenDoGateway('efi', this.cfg.tenantId, async () => {
      const basic = Buffer.from(`${this.cfg.clientId}:${this.cfg.clientSecret}`).toString('base64')
      const r = await httpRequest(
        'POST',
        `${this.base}/v1/authorize`,
        { grant_type: 'client_credentials' },
        [`Authorization: Basic ${basic}`, 'Content-Type: application/json'],
        30,
        { verify_tls: true }
      )
      if (!r.success) throw new Error(`Efi recusou a credencial: ${descreverFalha(r)}`)

      const corpo = (r.data ?? {}) as Record<string, unknown>
      const token = corpo.access_token
      if (typeof token !== 'string' || !token) throw new Error('Efi nao devolveu access_token.')

      const expira = Number(corpo.expires_in)
      return {
        token,
        // Sem `expires_in`, assume o padrao documentado em vez de tratar como
        // eterno: token eterno assumido por engano so falha em producao.
        expiraEmSegundos: Number.isFinite(expira) && expira > 0 ? expira : 600,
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
    const ambiente = this.cfg.homologacao ? 'homologacao' : 'producao'
    try {
      esquecerToken('efi', this.cfg.tenantId)
      await this.token()
      return { ok: true, ambiente }
    } catch (e) {
      return { ok: false, ambiente, erro: e instanceof Error ? e.message : String(e) }
    }
  }

  /**
   * Chamada autenticada, com UMA retentativa em 401.
   *
   * O token pode morrer antes da validade nominal — credencial trocada no
   * painel da Efi, sessao derrubada. Sem esquecer e tentar de novo, o cache
   * insistiria num token morto ate a margem acabar.
   */
  async chamar<T = unknown>(
    metodo: string,
    caminho: string,
    corpo?: Record<string, unknown>
  ): Promise<EfiResultado<T>> {
    const primeira = await this.requisitar<T>(metodo, caminho, corpo)
    if (primeira.http_code !== 401) return primeira

    esquecerToken('efi', this.cfg.tenantId)
    return this.requisitar<T>(metodo, caminho, corpo)
  }

  private async requisitar<T>(
    metodo: string,
    caminho: string,
    corpo?: Record<string, unknown>
  ): Promise<EfiResultado<T>> {
    let token: string
    try {
      token = await this.token()
    } catch (e) {
      return { success: false, http_code: 0, data: null, error: e instanceof Error ? e.message : String(e) }
    }

    const r = await httpRequest(
      metodo,
      `${this.base}${caminho}`,
      corpo ?? {},
      [`Authorization: Bearer ${token}`, 'Content-Type: application/json'],
      // 60 s: a criacao de carne com muitas parcelas nao responde em 30.
      60,
      { verify_tls: true }
    )

    // A Efi devolve { code, data } com o util em `data`. Erro vem em
    // { code, error_description } — `descreverFalha` ja sabe achar mensagem.
    const envelope = (r.data ?? {}) as Record<string, unknown>
    return {
      success: r.success,
      http_code: r.http_code,
      data: (envelope.data ?? null) as T | null,
      error: r.success ? undefined : descreverFalha(r),
    }
  }
}
