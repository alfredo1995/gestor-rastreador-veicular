/**
 * ZapMax Brasil — envio de WhatsApp.
 *
 * Documentacao do provedor (o que ela define, e SO isso):
 *
 *   POST https://apipainel.zapmax-brasil.com.br/api/messages/send
 *   Authorization: Bearer <token>
 *
 *   texto:  Content-Type: application/json
 *           { "number": "5585999998888", "body": "Sua mensagem" }
 *
 *   midia:  Content-Type: multipart/form-data
 *           number=5585999998888  medias=<arquivo>
 *
 * ─── O que a documentacao NAO tem ─────────────────────────────────────
 * Nao ha endpoint de status, de QR Code, de saldo, nem de consulta de
 * entrega. Ha um endereco so. Por isso `suporta('qrcode')` e
 * `suporta('status_conexao')` respondem `false` aqui, e nada neste arquivo
 * chuta uma URL que a documentacao nao cita — endpoint inventado costuma
 * responder 404 e ser lido como "provedor fora do ar".
 *
 * A consequencia pratica esta na tela: para o ZapMax nao ha como dizer
 * "conectado" antes de mandar a primeira mensagem. O teste da integracao
 * envia de verdade, para um numero informado por quem testa.
 *
 * ─── O token e da CONEXAO, nao da conta ───────────────────────────────
 * A documentacao avisa: o token precisa ser cadastrado na conexao que vai
 * enviar (menu "Conexoes" > editar). Token da conta sem conexao vinculada
 * autentica e nao entrega. Quando o envio falhar com 401/403, e aqui que se
 * olha primeiro.
 */

import { randomBytes } from 'node:crypto'
import { httpRequest } from '../http-client.js'
import { normalizarNumero } from '../sms/sms-service.js'
import type {
  ClienteDeWhatsApp,
  MidiaParaEnvio,
  RecursoDoProvedor,
  ResultadoDeEnvio,
} from './provedor.js'

/** Endereco publicado na documentacao. */
export const ZAPMAX_BASE_URL_PADRAO = 'https://apipainel.zapmax-brasil.com.br'

/** Caminho unico do provedor: texto e midia usam o MESMO endpoint. */
const CAMINHO_ENVIO = '/api/messages/send'

const TIMEOUT_TEXTO_SEG = 30
const TIMEOUT_MIDIA_SEG = 120

/**
 * Monta o corpo multipart na mao.
 *
 * ─── Por que na mao, e nao com FormData ───────────────────────────────
 * O `FormData` do Node serviria, mas passaria por cima do `httpRequest` — e
 * com ele por cima da trava de SSRF (`exigirDestinoPermitido`), que e o unico
 * ponto onde toda saida de rede do sistema e conferida. Furar essa trava para
 * economizar vinte linhas seria trocar seguranca por conveniencia.
 *
 * Tudo e `Buffer`: o arquivo entra binario e sai binario. Concatenar como
 * string reinterpretaria os bytes em UTF-8 e corromperia a midia.
 */
export function montarMultipart(
  campos: Record<string, string>,
  arquivo: { campo: string; nome: string; mimeType: string; conteudo: Buffer },
  fronteira: string
): Buffer {
  const partes: Buffer[] = []

  for (const [nome, valor] of Object.entries(campos)) {
    partes.push(
      Buffer.from(
        `--${fronteira}\r\n` +
          `Content-Disposition: form-data; name="${nome}"\r\n\r\n` +
          `${valor}\r\n`,
        'utf8'
      )
    )
  }

  partes.push(
    Buffer.from(
      `--${fronteira}\r\n` +
        `Content-Disposition: form-data; name="${arquivo.campo}"; filename="${escaparNome(arquivo.nome)}"\r\n` +
        `Content-Type: ${arquivo.mimeType}\r\n\r\n`,
      'utf8'
    )
  )
  partes.push(arquivo.conteudo)
  partes.push(Buffer.from(`\r\n--${fronteira}--\r\n`, 'utf8'))

  return Buffer.concat(partes)
}

/**
 * Nome de arquivo que nao quebra o cabecalho.
 *
 * Aspas e quebra de linha no `filename` encerram o campo antes da hora e o
 * resto do multipart vira lixo. O nome vem de upload de usuario, entao vem
 * como vier.
 */
function escaparNome(nome: string): string {
  return nome.replace(/[\r\n"]/g, '_') || 'arquivo'
}

export class ZapMaxService implements ClienteDeWhatsApp {
  readonly provedor = 'zapmax'

  constructor(
    private readonly token: string,
    baseUrl: string = ZAPMAX_BASE_URL_PADRAO
  ) {
    this.baseUrl = (baseUrl || ZAPMAX_BASE_URL_PADRAO).replace(/\/+$/, '')
  }

  private readonly baseUrl: string

  suporta(recurso: RecursoDoProvedor): boolean {
    // Ver o cabecalho: a documentacao expoe um endpoint so.
    return recurso === 'midia'
  }

  private get endpoint(): string {
    return this.baseUrl + CAMINHO_ENVIO
  }

  private autorizacao(): string {
    return 'Authorization: Bearer ' + this.token
  }

  /**
   * Mensagem de texto.
   *
   * O numero passa por `normalizarNumero`, que tira mascara e acrescenta o 55
   * quando faltam. A documentacao e explicita: "nao deve ter mascara ou
   * caracteres especiais" e precisa de pais + DDD + numero. O cadastro guarda
   * "(85) 99999-8888", entao mandar o campo cru falharia em silencio — o
   * gateway aceita a requisicao e a mensagem nao chega em ninguem.
   */
  async sendText(numero: string, texto: string): Promise<ResultadoDeEnvio> {
    return httpRequest(
      'POST',
      this.endpoint,
      { number: normalizarNumero(numero), body: texto },
      ['Content-Type: application/json', this.autorizacao()],
      TIMEOUT_TEXTO_SEG,
      {}
    )
  }

  /**
   * Arquivo.
   *
   * A fronteira e sorteada por envio: reaproveitar uma fixa faz o corpo
   * quebrar no dia em que o proprio arquivo contiver aquela sequencia de
   * bytes — raro, silencioso e impossivel de reproduzir depois.
   */
  async enviarMidia(numero: string, midia: MidiaParaEnvio): Promise<ResultadoDeEnvio> {
    const fronteira = '----RastorZapMax' + randomBytes(16).toString('hex')

    const campos: Record<string, string> = { number: normalizarNumero(numero) }
    // A documentacao nao cita campo de legenda no multipart. Vai como `body`
    // porque e o nome usado no envio de texto do mesmo endpoint; se o provedor
    // ignorar, o arquivo chega do mesmo jeito — e nao ha o que perder.
    if (midia.legenda) campos.body = midia.legenda

    const corpo = montarMultipart(
      campos,
      { campo: 'medias', nome: midia.nomeArquivo, mimeType: midia.mimeType, conteudo: midia.conteudo },
      fronteira
    )

    return httpRequest('POST', this.endpoint, {}, [this.autorizacao()], TIMEOUT_MIDIA_SEG, {
      raw_body: corpo,
      content_type: `multipart/form-data; boundary=${fronteira}`,
    })
  }
}
