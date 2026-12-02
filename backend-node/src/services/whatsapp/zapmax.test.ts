import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { createServer, type Server, type IncomingMessage } from 'node:http'
import { AddressInfo } from 'node:net'
import { ZapMaxService, montarMultipart, ZAPMAX_BASE_URL_PADRAO } from './zapmax-service.js'
import { clienteDoProvedor, provedorDaIntegracao, PROVEDOR_PADRAO } from './provedor.js'
import { WhatsAppService } from './whatsapp-service.js'

/**
 * Envio de WhatsApp pelo ZapMax Brasil.
 *
 * Sem mock, como no resto da suite: sobe um servidor HTTP de verdade no lugar
 * do provedor e confere o que EFETIVAMENTE saiu na requisicao — metodo,
 * caminho, cabecalhos e bytes do corpo.
 *
 * O que estes testes protegem, em ordem de quanto doeria:
 *
 *  1. **O numero sai sem mascara e com DDI.** O cadastro guarda
 *     "(85) 99999-8888" e a documentacao exige pais+DDD+numero, sem
 *     caracteres especiais. Mandar o campo cru faz o gateway ACEITAR e nao
 *     entregar: falha silenciosa, a pior especie.
 *  2. **A midia chega byte a byte.** Se o arquivo trafegar como string, o Node
 *     o reinterpreta em UTF-8 e todo byte acima de 0x7F vira o caractere de
 *     substituicao. O provedor responde 200 do mesmo jeito, porque para ele o
 *     upload deu certo — e so o destinatario descobre que a foto quebrou.
 *  3. **Falha e falha.** HTTP 4xx nao pode voltar como sucesso, senao o worker
 *     da fila marca `enviado` uma mensagem que ninguem recebeu.
 */

let servidor: Server
let base: string

interface Recebida {
  metodo: string
  caminho: string
  cabecalhos: IncomingMessage['headers']
  corpo: Buffer
}

let recebidas: Recebida[] = []
/** Resposta que o provedor falso dara nesta rodada. */
let responder: { status: number; corpo: unknown } = { status: 200, corpo: { id: 'msg_1' } }

beforeAll(async () => {
  servidor = createServer((req, res) => {
    const pedacos: Buffer[] = []
    req.on('data', (c: Buffer) => pedacos.push(c))
    req.on('end', () => {
      recebidas.push({
        metodo: req.method ?? '',
        caminho: req.url ?? '',
        cabecalhos: req.headers,
        corpo: Buffer.concat(pedacos),
      })
      res.writeHead(responder.status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(responder.corpo))
    })
  })
  await new Promise<void>((r) => servidor.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`
})

afterAll(async () => {
  await new Promise<void>((r) => servidor.close(() => r()))
})

beforeEach(() => {
  recebidas = []
  responder = { status: 200, corpo: { id: 'msg_1' } }
})

describe('ZapMax — mensagem de texto', () => {
  it('usa POST no endpoint documentado, com Bearer e JSON', async () => {
    const zap = new ZapMaxService('TOKEN-DA-CONEXAO', base)
    const r = await zap.sendText('5585999998888', 'Ola')

    expect(r.success).toBe(true)
    expect(recebidas).toHaveLength(1)

    const req = recebidas[0]!
    expect(req.metodo).toBe('POST')
    expect(req.caminho).toBe('/api/messages/send')
    expect(req.cabecalhos.authorization).toBe('Bearer TOKEN-DA-CONEXAO')
    expect(String(req.cabecalhos['content-type'])).toContain('application/json')
    expect(JSON.parse(req.corpo.toString('utf8'))).toEqual({
      number: '5585999998888',
      body: 'Ola',
    })
  })

  it('tira a mascara e poe o DDI — o cadastro guarda "(85) 99999-8888"', async () => {
    const zap = new ZapMaxService('t', base)
    await zap.sendText('(85) 99999-8888', 'oi')

    const enviado = JSON.parse(recebidas[0]!.corpo.toString('utf8')) as { number: string }
    expect(enviado.number).toBe('5585999998888')
  })

  it('numero que ja veio com DDI passa intacto, inclusive de outro pais', async () => {
    const zap = new ZapMaxService('t', base)
    // O exemplo da propria documentacao do provedor e um numero do Paraguai.
    await zap.sendText('595985523065', 'oi')

    const enviado = JSON.parse(recebidas[0]!.corpo.toString('utf8')) as { number: string }
    expect(enviado.number).toBe('595985523065')
  })

  it('HTTP 401 volta como falha, e nao como enviado', async () => {
    responder = { status: 401, corpo: { error: 'token invalido' } }
    const zap = new ZapMaxService('token-errado', base)
    const r = await zap.sendText('5585999998888', 'oi')

    expect(r.success).toBe(false)
    expect(r.http_code).toBe(401)
  })
})

describe('ZapMax — midia', () => {
  /** Bytes que NAO sobrevivem a uma passagem por string UTF-8. */
  const BINARIO = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x80, 0x81, 0xfe, 0xff])

  it('envia multipart no mesmo endpoint, com o arquivo no campo `medias`', async () => {
    const zap = new ZapMaxService('TOKEN', base)
    const r = await zap.enviarMidia('(85) 99999-8888', {
      conteudo: BINARIO,
      nomeArquivo: 'boleto.pdf',
      mimeType: 'application/pdf',
    })

    expect(r.success).toBe(true)
    const req = recebidas[0]!
    expect(req.caminho).toBe('/api/messages/send')
    expect(req.cabecalhos.authorization).toBe('Bearer TOKEN')
    expect(String(req.cabecalhos['content-type'])).toContain('multipart/form-data; boundary=')

    const texto = req.corpo.toString('latin1')
    expect(texto).toContain('name="number"')
    expect(texto).toContain('5585999998888')
    expect(texto).toContain('name="medias"; filename="boleto.pdf"')
    expect(texto).toContain('Content-Type: application/pdf')
  })

  it('o arquivo chega byte a byte — e o que a string quebraria', async () => {
    const zap = new ZapMaxService('t', base)
    await zap.enviarMidia('5585999998888', {
      conteudo: BINARIO,
      nomeArquivo: 'foto.jpg',
      mimeType: 'image/jpeg',
    })

    // Procura a sequencia original DENTRO do corpo recebido. Se o buffer
    // tivesse virado string em algum ponto do caminho, 0x80/0xFE/0xFF teriam
    // sido substituidos e o indexOf falharia.
    const corpo = recebidas[0]!.corpo
    expect(corpo.indexOf(BINARIO)).toBeGreaterThan(-1)
  })

  it('cada envio usa uma fronteira diferente', async () => {
    const zap = new ZapMaxService('t', base)
    await zap.enviarMidia('5585999998888', { conteudo: BINARIO, nomeArquivo: 'a.jpg', mimeType: 'image/jpeg' })
    await zap.enviarMidia('5585999998888', { conteudo: BINARIO, nomeArquivo: 'b.jpg', mimeType: 'image/jpeg' })

    const [um, dois] = recebidas.map((r) => String(r.cabecalhos['content-type']))
    expect(um).not.toBe(dois)
  })

  it('aspas no nome do arquivo nao encerram o cabecalho antes da hora', () => {
    // Nome vem de upload de usuario. Uma aspa fecharia o `filename=` e o resto
    // do multipart viraria lixo para o provedor.
    const corpo = montarMultipart(
      { number: '5585999998888' },
      { campo: 'medias', nome: 'nota"maliciosa\r\n.pdf', mimeType: 'application/pdf', conteudo: Buffer.from('x') },
      'FRONTEIRA'
    ).toString('latin1')

    expect(corpo).toContain('filename="nota_maliciosa__.pdf"')
    expect(corpo.match(/Content-Disposition/g)).toHaveLength(2)
  })
})

describe('escolha do provedor', () => {
  const linhaBase = { url: null, api_key: null, token: null, session_id: null, config_extra: null }

  it('sem `provedor` no config_extra continua sendo WPPConnect', () => {
    // Toda integracao gravada antes de 21/08/2026 esta assim. Mudar o default
    // migraria essas empresas de gateway sem ninguem pedir.
    expect(provedorDaIntegracao(null)).toBe(PROVEDOR_PADRAO)
    expect(provedorDaIntegracao('{"session":"default"}')).toBe('wppconnect')

    const cliente = clienteDoProvedor({ ...linhaBase, url: 'https://wpp.exemplo', api_key: 'k' })
    expect(cliente).toBeInstanceOf(WhatsAppService)
    expect(cliente?.provedor).toBe('wppconnect')
  })

  it('config_extra corrompido nao derruba o envio — cai no default', () => {
    expect(provedorDaIntegracao('{isso nao e json')).toBe(PROVEDOR_PADRAO)
  })

  it('`provedor: zapmax` devolve o cliente do ZapMax, sem exigir URL', () => {
    const cliente = clienteDoProvedor({
      ...linhaBase,
      api_key: 'token-da-conexao',
      config_extra: '{"provedor":"zapmax"}',
    })
    expect(cliente).toBeInstanceOf(ZapMaxService)
    expect(cliente?.provedor).toBe('zapmax')
  })

  it('o token tambem e aceito no campo `token`, nao so em `api_key`', () => {
    const cliente = clienteDoProvedor({
      ...linhaBase,
      token: 'veio-no-outro-campo',
      config_extra: '{"provedor":"zapmax"}',
    })
    expect(cliente).toBeInstanceOf(ZapMaxService)
  })

  it('zapmax SEM token nao vira cliente — nao ha o que tentar', () => {
    const cliente = clienteDoProvedor({ ...linhaBase, config_extra: '{"provedor":"zapmax"}' })
    expect(cliente).toBeNull()
  })

  it('wppconnect sem URL nao vira cliente — a URL e do servidor da empresa', () => {
    expect(clienteDoProvedor({ ...linhaBase, api_key: 'k' })).toBeNull()
  })

  it('o ZapMax nao promete QR nem status de conexao', () => {
    const zap = new ZapMaxService('t')
    expect(zap.suporta('midia')).toBe(true)
    expect(zap.suporta('qrcode')).toBe(false)
    expect(zap.suporta('status_conexao')).toBe(false)
  })

  it('sem URL informada usa o endereco publicado na documentacao', () => {
    expect(ZAPMAX_BASE_URL_PADRAO).toBe('https://apipainel.zapmax-brasil.com.br')
  })
})
