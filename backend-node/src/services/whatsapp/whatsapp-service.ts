import { httpRequest } from '../http-client.js'
import type {
  ClienteDeWhatsApp,
  MidiaParaEnvio,
  RecursoDoProvedor,
  ResultadoDeEnvio,
} from './provedor.js'

/**
 * WhatsAppService basico - chama API HTTP de provedores de WhatsApp
 * (WPPConnect, Wuzapi, etc). url + api_key + session.
 *
 * Equivalente ao api/services/whatsapp/WhatsAppService.php.
 *
 * Desde 21/08/2026 cumpre `ClienteDeWhatsApp`, o contrato que o worker da fila
 * consome. Isso acrescentou `provedor`, `suporta` e `enviarMidia`; NADA foi
 * removido — `sendMedia`, `getQrCode` e `status` continuam com a mesma
 * assinatura, porque as rotas de `/whatsapp` e o teste de integracao ja os
 * chamavam.
 */

export class WhatsAppService implements ClienteDeWhatsApp {
  readonly provedor = 'wppconnect'

  /** O WPPConnect hospeda a sessao, entao tem QR e estado de conexao. */
  suporta(_recurso: RecursoDoProvedor): boolean {
    return true
  }

  constructor(
    private readonly url: string,
    private readonly apiKey: string,
    private readonly session: string = 'default'
  ) {}

  private headers(): string[] {
    return [
      'Content-Type: application/json',
      'Accept: application/json',
      ...(this.apiKey ? ['Authorization: Bearer ' + this.apiKey] : []),
    ]
  }

  async sendText(numero: string, texto: string) {
    const url = this.url.replace(/\/$/, '') + `/api/${this.session}/send-message`
    return httpRequest('POST', url, { phone: numero, message: texto, isGroup: false }, this.headers(), 30, {})
  }

  async sendMedia(numero: string, base64: string, caption: string = '') {
    const url = this.url.replace(/\/$/, '') + `/api/${this.session}/send-image`
    return httpRequest('POST', url, { phone: numero, base64, caption, isGroup: false }, this.headers(), 60, {})
  }

  /**
   * Midia pelo contrato comum. Converte para o que este provedor entende.
   *
   * O WPPConnect recebe o arquivo em base64 no corpo JSON; o ZapMax recebe
   * multipart. A diferenca morre aqui, e nao no worker da fila.
   */
  async enviarMidia(numero: string, midia: MidiaParaEnvio): Promise<ResultadoDeEnvio> {
    const base64 = `data:${midia.mimeType};base64,${midia.conteudo.toString('base64')}`
    return this.sendMedia(numero, base64, midia.legenda ?? '')
  }

  async getQrCode(session: string = this.session) {
    const url = this.url.replace(/\/$/, '') + `/api/${session}/start-session`
    return httpRequest('POST', url, {}, this.headers(), 15, {})
  }

  async status(session: string = this.session) {
    const url = this.url.replace(/\/$/, '') + `/api/${session}/check-connection-session`
    return httpRequest('GET', url, {}, this.headers(), 10, {})
  }
}
