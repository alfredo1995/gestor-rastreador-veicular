/**
 * Cliente HTTP do Banco Inter (API de Cobranca v3).
 *
 * ─── OAuth2 **e** mTLS, os dois ao mesmo tempo ────────────────────────
 *
 * O Inter e o unico dos cinco que exige as duas coisas juntas: client_id e
 * client_secret para pegar o token, E certificado de cliente em toda conexao —
 * inclusive na que pega o token. Faltando o certificado, nao ha 401: a conexao
 * nao chega a se estabelecer, e o erro aparece como "socket hang up", que nao
 * parece problema de credencial.
 *
 * ─── A armadilha que quebra sozinha ───────────────────────────────────
 *
 * **O certificado do Inter vale 1 ano e NAO renova no lugar.** Vencido, e
 * preciso gerar uma APLICACAO NOVA no Internet Banking e reconfigurar as
 * permissoes. Ou seja: a integracao para de funcionar num dia futuro sem
 * ninguem ter mexido em nada, e o sintoma sera "a cobranca parou" sem causa
 * aparente. Se este gateway entrar em producao, o vencimento precisa estar no
 * vigia — ver `memory/gateways_checklist_implementacao.md`.
 *
 * ─── Escopos ──────────────────────────────────────────────────────────
 *
 * O token e pedido COM os escopos, e um escopo faltando so aparece na chamada
 * seguinte, como 403. Pedir os dois (`read` e `write`) de uma vez evita ter
 * dois tokens diferentes em memoria para o mesmo tenant.
 */

import { httpRequest, descreverFalha } from '../../http-client.js'
import { tokenDoGateway, esquecerToken } from '../cache-de-token.js'

const BASE_PRODUCAO = 'https://cdpj.partners.bancointer.com.br'
const BASE_SANDBOX = 'https://cdpj-sandbox.partners.uatinter.co'

const ESCOPOS = 'boleto-cobranca.read boleto-cobranca.write'

export interface InterResultado<T = unknown> {
  success: boolean
  http_code: number
  data: T | null
  error?: string
}

export interface ConfigInter {
  clientId: string
  clientSecret: string
  /** PEM do certificado de cliente. */
  certificado: string
  /** PEM da chave privada. */
  chavePrivada: string
  /** Conta corrente, quando a aplicacao tem acesso a mais de uma. */
  contaCorrente?: string
  baseUrl: string
  sandbox: boolean
  tenantId: bigint
}

export class InterCliente {
  constructor(private readonly cfg: ConfigInter) {}

  private get base(): string {
    if (this.cfg.baseUrl) return this.cfg.baseUrl.replace(/\/+$/, '')
    return this.cfg.sandbox ? BASE_SANDBOX : BASE_PRODUCAO
  }

  private get mtls(): { cert: string; key: string } {
    return { cert: this.cfg.certificado, key: this.cfg.chavePrivada }
  }

  private async token(): Promise<string> {
    return tokenDoGateway('inter', this.cfg.tenantId, async () => {
      const r = await httpRequest(
        'POST',
        `${this.base}/oauth/v2/token`,
        {
          client_id: this.cfg.clientId,
          client_secret: this.cfg.clientSecret,
          grant_type: 'client_credentials',
          scope: ESCOPOS,
        },
        [],
        30,
        { verify_tls: true, form: true, mtls: this.mtls }
      )
      if (!r.success) throw new Error(`Inter recusou a credencial: ${descreverFalha(r)}`)

      const corpo = (r.data ?? {}) as Record<string, unknown>
      const token = corpo.access_token
      if (typeof token !== 'string' || !token) throw new Error('Inter nao devolveu access_token.')

      const expira = Number(corpo.expires_in)
      // O Inter costuma devolver 3600. Sem o campo, assume uma hora em vez de
      // tratar como eterno.
      return { token, expiraEmSegundos: Number.isFinite(expira) && expira > 0 ? expira : 3600 }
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
    const ambiente = this.cfg.sandbox ? 'sandbox' : 'producao'
    try {
      esquecerToken('inter', this.cfg.tenantId)
      await this.token()
      return { ok: true, ambiente }
    } catch (e) {
      return { ok: false, ambiente, erro: e instanceof Error ? e.message : String(e) }
    }
  }

  async chamar<T = unknown>(
    metodo: string,
    caminho: string,
    corpo?: Record<string, unknown>
  ): Promise<InterResultado<T>> {
    const primeira = await this.requisitar<T>(metodo, caminho, corpo)
    if (primeira.http_code !== 401) return primeira

    esquecerToken('inter', this.cfg.tenantId)
    return this.requisitar<T>(metodo, caminho, corpo)
  }

  private async requisitar<T>(
    metodo: string,
    caminho: string,
    corpo?: Record<string, unknown>
  ): Promise<InterResultado<T>> {
    let token: string
    try {
      token = await this.token()
    } catch (e) {
      return { success: false, http_code: 0, data: null, error: e instanceof Error ? e.message : String(e) }
    }

    const cabecalhos = [`Authorization: Bearer ${token}`, 'Content-Type: application/json']
    // So quando ha mais de uma conta na aplicacao. Mandar sempre, com valor
    // vazio, faz o Inter recusar a requisicao inteira.
    if (this.cfg.contaCorrente) cabecalhos.push(`x-conta-corrente: ${this.cfg.contaCorrente}`)

    const r = await httpRequest(metodo, `${this.base}${caminho}`, corpo ?? {}, cabecalhos, 30, {
      verify_tls: true,
      mtls: this.mtls,
    })

    return {
      success: r.success,
      http_code: r.http_code,
      data: (r.data ?? null) as T | null,
      error: r.success ? undefined : descreverFalha(r),
    }
  }
}
