import { request } from 'undici'
import { urlPublica } from '../../core/url-publica.js'
import { exigirDestinoPermitido } from '../destino-permitido.js'

/**
 * Cliente da API do Asaas (v3) — cobranca, clientes, PIX e saldo.
 *
 * Nasceu como paridade com api/services/billing/AsaasService.php e cresceu
 * para cobrir o que o gate precisa: sem `/customers` nao da para emitir
 * cobranca (o Asaas exige o id do cliente, nao o CPF), sem `/pixQrCode` o
 * portal do cliente nao mostra QR, e sem `/finance/balance` nao ha como
 * dizer se a credencial esta viva.
 *
 * Erros do Asaas vem como { errors: [{ code, description }] } com HTTP 400 —
 * `mensagemDeErro` extrai isso para que a causa chegue a quem chamou em vez
 * de virar "HTTP 400".
 */

export interface AsaasResult<T = unknown> {
  success: boolean
  http_code: number
  data: T
  /** Descricao do erro do Asaas, quando ele devolve uma. */
  error?: string
}

export interface AsaasCustomer {
  id?: string
  name?: string
  cpfCnpj?: string
  email?: string
}

export interface AsaasCharge {
  id?: string
  status?: string
  value?: number
  netValue?: number
  dueDate?: string
  billingType?: string
  bankSlipUrl?: string
  invoiceUrl?: string
  transactionReceiptUrl?: string
  externalReference?: string
  paymentDate?: string
  clientPaymentDate?: string
}

export interface AsaasPixQrCode {
  encodedImage?: string
  payload?: string
  expirationDate?: string
}

/**
 * Nota fiscal de servico no Asaas.
 *
 * `status` percorre SCHEDULED -> SYNCHRONIZED -> AUTHORIZED no caminho feliz,
 * e pode parar em ERROR (recusa da prefeitura) ou seguir para
 * PROCESSING_CANCELLATION -> CANCELED / CANCELLATION_DENIED.
 */
export interface AsaasInvoice {
  id?: string
  status?: string
  statusDescription?: string
  number?: string
  rpsSerie?: string
  rpsNumber?: string
  validationCode?: string
  value?: number
  deductions?: number
  effectiveDate?: string
  serviceDescription?: string
  pdfUrl?: string
  xmlUrl?: string
  customer?: string
  payment?: string
  externalReference?: string
}

export interface AsaasMunicipalService {
  id?: string
  description?: string
  issTax?: number
}

/** Status em que a nota ja saiu ou esta a caminho da prefeitura. */
export const NFSE_STATUS_VIVOS = ['SCHEDULED', 'SYNCHRONIZED', 'AUTHORIZED']

/**
 * Quem esta chamando. O Asaas exige o cabecalho e usa o valor no painel de
 * Logs de Requisicoes — um nome proprio faz a chamada do RASTOR ser
 * distinguivel de qualquer outra integracao na mesma conta.
 */
/**
 * O Asaas RECUSA requisicao sem `User-Agent` — descoberto na primeira emissao
 * de verdade, em 28/08/2026, e o erro nao diz isso: vem como recusa generica,
 * que se parece com credencial errada.
 *
 * O endereco sai de `APP_URL`, e nao escrito aqui. Foi assim que ele entrou, e
 * a guarda de portabilidade reprovou com razao: numa segunda instalacao o
 * RASTOR se apresentaria ao gateway como o painel da PRIMEIRA empresa. E
 * identificacao, e nao roteamento, mas identificacao errada e pior que
 * nenhuma — e o suporte do Asaas usa esse campo para achar de onde veio a
 * chamada.
 */
function userAgent(): string {
  return `RASTOR/1.0 (+${urlPublica('/')})`
}

export const ASAAS_URL_PRODUCAO = 'https://api.asaas.com/v3'
export const ASAAS_URL_SANDBOX = 'https://api-sandbox.asaas.com/v3'

/** Formas de cobranca aceitas pelo Asaas. UNDEFINED deixa o cliente escolher. */
export type AsaasBillingType = 'UNDEFINED' | 'BOLETO' | 'PIX' | 'CREDIT_CARD'

export class AsaasService {
  private readonly baseUrl: string

  /**
   * @param apiKey chave de API do Asaas (access_token)
   * @param sandboxOuUrl `true` para sandbox, ou a URL base completa quando o
   *        tenant tem uma configurada — respeitar a URL cadastrada evita
   *        quebrar quem ja usa o host antigo de sandbox.
   */
  constructor(
    private readonly apiKey: string,
    sandboxOuUrl: boolean | string = false
  ) {
    if (typeof sandboxOuUrl === 'string' && /^https?:\/\//i.test(sandboxOuUrl)) {
      this.baseUrl = sandboxOuUrl.replace(/\/+$/, '')
    } else {
      const sandbox = sandboxOuUrl === true
        || (typeof sandboxOuUrl === 'string' && sandboxOuUrl.includes('sandbox'))
      this.baseUrl = sandbox ? ASAAS_URL_SANDBOX : ASAAS_URL_PRODUCAO
    }
  }

  get url(): string { return this.baseUrl }
  get sandbox(): boolean { return this.baseUrl.includes('sandbox') }

  private async req<T = unknown>(
    method: string,
    endpoint: string,
    body?: unknown,
    timeoutSec = 30
  ): Promise<AsaasResult<T>> {
    const alvo = this.baseUrl + endpoint

    /**
     * PARA ONDE esta chamada vai, conferido antes de sair.
     *
     * ─── O buraco que isto fecha ──────────────────────────────────────
     * `services/destino-permitido.ts` existe para que nenhuma URL vinda do
     * BANCO alcance a rede interna. Toda saida do sistema passa por
     * `httpRequest`, que o chama — menos esta classe, que fala com o undici
     * direto desde que foi escrita.
     *
     * E a base dela NAO e constante: o construtor aceita a URL cadastrada pela
     * empresa (`tenants.integ_billing_url` e `tenant_integrations.url`), que um
     * admin de QUALQUER empresa edita pela tela de Integracoes. Bastava gravar
     * `http://rastor-pg:5432` ou `http://169.254.169.254/latest/meta-data/` e
     * clicar em "Testar": a API abria a conexao de dentro da rede do compose e
     * devolvia o resultado na mensagem do teste — recusou, demorou ou
     * respondeu isto. O endereco de metadados da nuvem e o caso classico,
     * porque responde sem autenticacao e entrega credencial da instancia.
     *
     * A checagem mora aqui, no unico ponto por onde toda chamada ao Asaas
     * passa, e nao em cada um dos ~20 metodos: metodo novo nasce protegido.
     *
     * A recusa volta como DADO (`http_code: 0`), no mesmo formato de rede fora
     * do ar — quem chama ja trata falha de cobranca sem quebrar.
     */
    try {
      await exigirDestinoPermitido(alvo)
    } catch (err) {
      return {
        success: false,
        http_code: 0,
        data: null as T,
        error: err instanceof Error ? err.message : String(err),
      }
    }

    try {
      const res = await request(alvo, {
        method: method as 'GET' | 'POST' | 'PUT' | 'DELETE',
        headers: {
          access_token: this.apiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          // OBRIGATORIO. O Asaas recusa a requisicao sem ele, com
          // "E obrigatorio preencher User-Agent no cabecalho da requisicao" —
          // e a recusa vem como erro de NEGOCIO, nao 400, entao aparece como
          // se a cobranca tivesse sido rejeitada por outro motivo.
          //
          // Descoberto em 28/08/2026, na PRIMEIRA emissao real da historia
          // deste sistema. O adaptador era o mais antigo do projeto e estava
          // marcado `exercitado: false` desde 25/08 justamente porque nunca
          // tinha falado com a API — este e o tipo de defeito que so o uso
          // encontra, e o motivo de aquele campo existir.
          'User-Agent': userAgent(),
        },
        bodyTimeout: timeoutSec * 1000,
        headersTimeout: 10_000,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      })
      const text = await res.body.text()
      let data: unknown = text
      try { data = JSON.parse(text) } catch { /* mantem como string */ }

      const success = res.statusCode >= 200 && res.statusCode < 300
      return {
        success,
        http_code: res.statusCode,
        data: data as T,
        ...(success ? {} : { error: mensagemDeErro(data) ?? `HTTP ${res.statusCode}` }),
      }
    } catch (err) {
      // Rede fora do ar nao pode virar excecao solta: quem chama trata
      // falha de cobranca como dado, nao como crash.
      return {
        success: false,
        http_code: 0,
        data: null as T,
        error: err instanceof Error ? err.message : String(err),
      }
    }
  }

  // ── Clientes ──────────────────────────────────────────────

  createCustomer(data: Record<string, unknown>) {
    return this.req<AsaasCustomer>('POST', '/customers', data)
  }

  getCustomer(customerId: string) {
    return this.req<AsaasCustomer>('GET', '/customers/' + encodeURIComponent(customerId))
  }

  /** Busca cliente ja cadastrado pelo CPF/CNPJ (so digitos). */
  findCustomerByDoc(cpfCnpj: string) {
    return this.req<{ data?: AsaasCustomer[] }>(
      'GET', '/customers?cpfCnpj=' + encodeURIComponent(cpfCnpj.replace(/\D/g, ''))
    )
  }

  // ── Cobrancas ─────────────────────────────────────────────

  createCharge(data: Record<string, unknown>) {
    return this.req<AsaasCharge>('POST', '/payments', data)
  }

  getCharge(chargeId: string) {
    return this.req<AsaasCharge>('GET', '/payments/' + encodeURIComponent(chargeId))
  }

  cancelCharge(chargeId: string) {
    return this.req<{ deleted?: boolean; id?: string }>('DELETE', '/payments/' + encodeURIComponent(chargeId))
  }

  /** QR Code PIX de uma cobranca ja criada. */
  getPixQrCode(chargeId: string) {
    return this.req<AsaasPixQrCode>('GET', `/payments/${encodeURIComponent(chargeId)}/pixQrCode`)
  }

  /** Linha digitavel do boleto. */
  getBoletoLine(chargeId: string) {
    return this.req<{ identificationField?: string; barCode?: string; nossoNumero?: string }>(
      'GET', `/payments/${encodeURIComponent(chargeId)}/identificationField`
    )
  }

  // ── Assinaturas ───────────────────────────────────────────

  createSubscription(data: Record<string, unknown>) {
    return this.req<{ id?: string; status?: string }>('POST', '/subscriptions', data)
  }

  cancelSubscription(id: string) {
    return this.req<{ deleted?: boolean }>('DELETE', '/subscriptions/' + encodeURIComponent(id))
  }

  // ── Notas fiscais de servico (NFS-e) ──────────────────────

  /**
   * Agenda a nota. A emissao acontece na `effectiveDate`; para sair antes,
   * chama-se `authorizeInvoice`.
   *
   * Ao menos um entre `payment`, `installment` e `customer` precisa ir no
   * corpo: e o que diz de quem e a nota. O caminho normal aqui e `payment`,
   * amarrando a nota a cobranca que ja existe no gateway.
   */
  createInvoice(data: Record<string, unknown>) {
    return this.req<AsaasInvoice>('POST', '/invoices', data)
  }

  getInvoice(invoiceId: string) {
    return this.req<AsaasInvoice>('GET', '/invoices/' + encodeURIComponent(invoiceId))
  }

  /** Antecipa a emissao de uma nota agendada para data futura. */
  authorizeInvoice(invoiceId: string) {
    return this.req<AsaasInvoice>('POST', `/invoices/${encodeURIComponent(invoiceId)}/authorize`)
  }

  cancelInvoice(invoiceId: string) {
    return this.req<AsaasInvoice>('POST', `/invoices/${encodeURIComponent(invoiceId)}/cancel`)
  }

  /**
   * Servicos municipais publicados pela prefeitura do emitente.
   *
   * Nem toda prefeitura publica essa lista. Quando publica, a nota deve levar
   * o `municipalServiceId` da lista; quando nao publica, vai o
   * `municipalServiceCode` digitado a mao. Lista vazia aqui nao e erro — e a
   * resposta que manda usar o codigo.
   */
  municipalServices(descricao = '') {
    const q = descricao ? '?description=' + encodeURIComponent(descricao) : ''
    return this.req<{ data?: AsaasMunicipalService[] }>('GET', '/invoices/municipalServices' + q, undefined, 20)
  }

  // ── Conta ─────────────────────────────────────────────────

  /** Saldo da conta — usado como teste barato de credencial viva. */
  balance() {
    return this.req<{ balance?: number; totalBalance?: number }>('GET', '/finance/balance', undefined, 15)
  }

  /**
   * Os webhooks cadastrados NA CONTA do Asaas.
   *
   * ─── Por que precisamos perguntar isto a eles ─────────────────────
   *
   * Em 30/08/2026 o webhook desta integracao estava `enabled: false,
   * interrupted: true` — o Asaas tinha desistido de entregar em algum momento
   * e ficado desligado desde entao. O endereco estava certo e o endpoint
   * respondia 200 quando testado por dentro: **testar o endereco nao testa o
   * remetente**. O estado da entrega mora na conta DELES, e so perguntando a
   * eles se descobre.
   *
   * O efeito de nao saber e o pior possivel numa cobranca: o cliente paga, o
   * RASTOR nao fica sabendo, a fatura segue pendente para sempre e a regua
   * continua perseguindo quem ja pagou. Nada quebra em lugar nenhum.
   */
  listWebhooks() {
    return this.req<{
      data?: Array<{ id?: string; url?: string; enabled?: boolean; interrupted?: boolean }>
    }>('GET', '/webhooks', undefined, 15)
  }
}

/**
 * Descricao legivel de um erro do Asaas.
 *
 * O corpo de erro e { errors: [{ code, description }] }. Sem isto, uma
 * cobranca recusada por "CPF invalido" chegaria ao painel como "HTTP 400",
 * e o operador nao teria o que corrigir.
 */
export function mensagemDeErro(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null
  const errors = (data as { errors?: unknown }).errors
  if (Array.isArray(errors) && errors.length > 0) {
    const descricoes = errors
      .map((e) => {
        if (typeof e === 'string') return e
        const o = e as { description?: unknown; code?: unknown }
        return typeof o?.description === 'string' ? o.description
          : typeof o?.code === 'string' ? o.code
          : null
      })
      .filter((d): d is string => !!d)
    if (descricoes.length > 0) return descricoes.join(' · ')
  }
  const message = (data as { message?: unknown }).message
  return typeof message === 'string' && message.trim() ? message.trim() : null
}
