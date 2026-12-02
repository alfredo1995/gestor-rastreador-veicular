/**
 * Cliente HTTP do Mercado Pago.
 *
 * ─── O mais simples dos cinco ─────────────────────────────────────────
 *
 * Nao ha endpoint de token, nao ha certificado, nao ha validade a gerir: o
 * `access_token` vai direto no header e pronto. Por isso este arquivo e curto
 * e nao usa `cache-de-token.ts`.
 *
 * ─── A armadilha do ambiente ──────────────────────────────────────────
 *
 * **Nao existe host de sandbox.** Producao e teste sao a MESMA URL
 * (`api.mercadopago.com`); o que separa os dois e a CREDENCIAL. Isso quebra a
 * convencao usada em Asaas (`url.includes('sandbox')`) e Efi (`-h`), onde dar
 * uma olhada na URL diz em que ambiente se esta.
 *
 * Consequencia pratica: aqui **nao da para saber, olhando a configuracao, se a
 * empresa vai cobrar de verdade**. Quem trocar a credencial de teste pela de
 * producao sem perceber comeca a cobrar clientes reais sem que nada na tela
 * mude. E o motivo de `pareceCredencialDeTeste` existir.
 */

import { httpRequest, descreverFalha } from '../../http-client.js'

const BASE = 'https://api.mercadopago.com'

export interface MercadoPagoResultado<T = unknown> {
  success: boolean
  http_code: number
  data: T | null
  error?: string
}

export interface ConfigMercadoPago {
  accessToken: string
  /** Base alternativa; existe so para teste. Em branco usa a oficial. */
  baseUrl?: string
}

/**
 * A credencial de TESTE do Mercado Pago comeca com `TEST-`.
 *
 * Nao serve para bloquear nada — a de producao e a de teste funcionam na mesma
 * URL, e recusar uma delas seria decidir pelo operador. Serve para a tela
 * poder DIZER em que ambiente a empresa esta, que e a informacao que a URL
 * daria nos outros gateways e aqui nao da.
 */
export function pareceCredencialDeTeste(accessToken: string): boolean {
  return accessToken.trim().toUpperCase().startsWith('TEST-')
}

export class MercadoPagoCliente {
  constructor(private readonly cfg: ConfigMercadoPago) {}

  private get base(): string {
    return (this.cfg.baseUrl || BASE).replace(/\/+$/, '')
  }

  /**
   * Autentica e nao faz mais nada — a prova barata de que a credencial serve.
   *
   * Aqui nao ha token a esquecer: o Mercado Pago nao tem endpoint de
   * autenticacao — o `access_token` E a credencial, entao o teste precisa de
   * uma leitura que a exija. `/v1/payment_methods` e a mais barata, e ainda
   * diz quantos meios a conta tem habilitados.
   *
   * O ambiente sai da CREDENCIAL, e nao da URL: producao e teste usam o mesmo
   * host, e so o prefixo `TEST-` separa os dois.
   */
  async testarConexao(): Promise<{ ok: boolean; ambiente: string; erro?: string; meios?: number }> {
    const ambiente = pareceCredencialDeTeste(this.cfg.accessToken) ? 'teste' : 'producao'
    const r = await this.chamar<unknown[]>('GET', '/v1/payment_methods')
    if (!r.success) return { ok: false, ambiente, erro: r.error ?? `HTTP ${r.http_code}` }
    return { ok: true, ambiente, meios: Array.isArray(r.data) ? r.data.length : undefined }
  }

  /**
   * Chamada autenticada.
   *
   * `idempotencia` vira o header `X-Idempotency-Key`, obrigatorio na criacao.
   * Sem ele, uma retentativa de rede cria uma SEGUNDA cobranca para a mesma
   * fatura — e o cliente recebe dois boletos do mesmo valor.
   */
  async chamar<T = unknown>(
    metodo: string,
    caminho: string,
    corpo?: Record<string, unknown>,
    idempotencia?: string
  ): Promise<MercadoPagoResultado<T>> {
    const cabecalhos = [
      `Authorization: Bearer ${this.cfg.accessToken}`,
      'Content-Type: application/json',
    ]
    if (idempotencia) cabecalhos.push(`X-Idempotency-Key: ${idempotencia}`)

    const r = await httpRequest(metodo, `${this.base}${caminho}`, corpo ?? {}, cabecalhos, 30, {
      verify_tls: true,
    })

    return {
      success: r.success,
      http_code: r.http_code,
      data: (r.data ?? null) as T | null,
      error: r.success ? undefined : descreverFalha(r),
    }
  }
}
