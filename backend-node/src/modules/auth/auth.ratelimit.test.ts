import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import http from 'node:http'
import { request } from 'undici'
import { createApp } from '../../app.js'
import { prisma } from '../../config/database.js'
import { FAIXA_RATE_LIMIT, geradorDeIp } from '../../test-support/enderecos-de-teste.js'

/**
 * REGRESSAO: o backend PHP limitava tentativas de login (5/IP em 5min,
 * 10/email em 15min) e a migracao para Node nao portou a protecao — o `ip`
 * era extraido e repassado, mas nenhum rateLimit era chamado. Resultado:
 * forca bruta sem freio na rota de login em producao.
 *
 * Estes testes fixam o comportamento nos dois sentidos: bloquear abuso E
 * nao atrapalhar quem usa o sistema normalmente.
 */

let servidor: http.Server
let base: string

// Usuario PROPRIO desta suite. O limite por e-mail e global, e 29 arquivos
// autenticam com o `admin`: compartilhar a cota com eles dava vermelho
// intermitente, dependente da ordem de execucao.
const EMAIL = 'super@rastor.com.br'
const SENHA = 'Super@2025'

async function tentar(senha: string, ip: string) {
  const res = await request(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify({ email: EMAIL, senha }),
  })
  await res.body.dump()
  return res.statusCode
}

/**
 * IP unico por teste para os contadores nao vazarem entre casos.
 *
 * A faixa vem de `test-support/enderecos-de-teste.ts`, e nao esta escrita aqui
 * de proposito: ela precisa ser a MESMA que as limpezas das outras suites
 * poupam, e ate 26/08/2026 essa coordenacao era feita repetindo o prefixo a
 * mao em tres arquivos, com um comentario em cada um pedindo que ninguem o
 * mudasse. Um quarto arquivo entrou sem ler os comentarios e a suite virou
 * cara ou coroa.
 */
const novoIp = geradorDeIp(FAIXA_RATE_LIMIT)

async function limpar() {
  // So o que e DESTA suite: a faixa dela e o e-mail proprio. Apagar a
  // tabela inteira zerava o contador que outra suite estava montando no mesmo
  // instante — foi assim que o teste do 429 falhou em 20/08.
  await prisma.$executeRaw`
    DELETE FROM rate_limits
    WHERE action IN ('login_ip','login_email')
      AND (identifier LIKE ${FAIXA_RATE_LIMIT + '.%'} OR identifier = ${EMAIL})`
}

beforeAll(async () => {
  servidor = http.createServer(createApp() as unknown as http.RequestListener)
  await new Promise<void>((r) => servidor.listen(0, '127.0.0.1', r))
  const addr = servidor.address()
  base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`
})

beforeEach(limpar)

afterAll(async () => {
  await limpar()
  await new Promise<void>((r) => servidor.close(() => r()))
  await prisma.$disconnect()
})

describe('rate limit no login', () => {
  it('bloqueia com 429 apos 5 tentativas do mesmo IP', async () => {
    const ip = novoIp()
    const codigos: number[] = []
    for (let i = 0; i < 7; i++) codigos.push(await tentar('senha-errada', ip))

    // As 5 primeiras chegam a validar a senha (401); daí em diante, 429.
    expect(codigos.slice(0, 5)).toEqual([401, 401, 401, 401, 401])
    expect(codigos[5]).toBe(429)
    expect(codigos[6]).toBe(429)
  })

  it('nao vaza o bloqueio de um IP para outro', async () => {
    const atacante = novoIp()
    for (let i = 0; i < 6; i++) await tentar('senha-errada', atacante)
    expect(await tentar('senha-errada', atacante)).toBe(429)

    // Usuario legitimo em outro IP segue conseguindo entrar.
    expect(await tentar(SENHA, novoIp())).toBe(200)
  })

  it('login bem-sucedido zera o contador do IP', async () => {
    const ip = novoIp()
    for (let i = 0; i < 4; i++) await tentar('senha-errada', ip) // 4 de 5
    expect(await tentar(SENHA, ip)).toBe(200)                     // acerta e limpa

    // Sem a limpeza, a proxima errada seria a 6a e devolveria 429.
    expect(await tentar('senha-errada', ip)).toBe(401)
  })

  it('uso legitimo repetido nao e bloqueado', async () => {
    const ip = novoIp()
    for (let i = 0; i < 8; i++) {
      expect(await tentar(SENHA, ip)).toBe(200)
    }
  })

  it('devolve mensagem de espera, sem revelar se o email existe', async () => {
    const ip = novoIp()
    for (let i = 0; i < 6; i++) await tentar('senha-errada', ip)
    const res = await request(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
      body: JSON.stringify({ email: EMAIL, senha: 'x' }),
    })
    const json = await res.body.json() as { success: boolean; message: string }
    expect(res.statusCode).toBe(429)
    expect(json.success).toBe(false)
    expect(json.message).toMatch(/tentativas/i)
    expect(json.message).not.toMatch(/senha|usuario|email/i)
  })
})

/**
 * Burla encontrada na revisao de 19/08/2026.
 *
 * O codigo lia `X-Forwarded-For` e ficava com `split(',')[0]` — o primeiro
 * elemento da lista, que e justamente o que o CLIENTE mandou. O nginx anexa o
 * IP real ao FINAL, entao bastava enviar um valor diferente a cada tentativa
 * para o contador achar que era sempre a primeira. Na pratica o rate limit nao
 * existia, nem no login, nem nas rotas publicas, nem no portal do cliente.
 *
 * Agora o IP vem de `req.ip`, que com `trust proxy` no numero certo despreza
 * o que o cliente inventou a esquerda. "Numero certo" e a quantidade de
 * proxies da fila — ver `core/ip-do-cliente.ts` e `ULTIMO_PROXY`, abaixo.
 */
describe('rate limit nao e burlavel pelo X-Forwarded-For', () => {
  it('valor inventado a esquerda nao cria um contador novo', async () => {
    await limpar()
    const real = novoIp()

    // 5 tentativas do mesmo IP real, cada uma com um "cliente" diferente
    // inventado a esquerda. Antes, cada uma abria um contador proprio.
    for (let i = 0; i < 5; i++) {

      await tentarComCadeia('senha-errada', `10.0.0.${i}, ${real}`)
    }

    const status = await tentarComCadeia('senha-errada', `10.0.0.99, ${real}`)
    expect(status, 'a 6a tentativa do mesmo IP real tem que ser bloqueada').toBe(429)
  })

  it('IPs reais diferentes continuam tendo contadores separados', async () => {
    await limpar()
    const a = novoIp()
    const b = novoIp()

    for (let i = 0; i < 5; i++) {

      await tentarComCadeia('senha-errada', `10.0.0.1, ${a}`)
    }
    expect(await tentarComCadeia('senha-errada', `10.0.0.1, ${a}`)).toBe(429)

    // O vizinho nao pode herdar o bloqueio.
    const doB = await tentarComCadeia('senha-errada', `10.0.0.1, ${b}`)
    expect(doB, 'outro IP real nao pode nascer bloqueado').not.toBe(429)
  })
})

/**
 * O ultimo salto da fila real, anexado a toda cadeia deste arquivo.
 *
 * Em producao quem fala com a API e o container `rastor-web`, e e o endereco
 * DELE que fecha o `X-Forwarded-For`:
 *
 *     cliente → nginx do HOST → rastor-web → API
 *
 * Fica aqui dentro, e nao em cada chamada, porque e topologia e nao dado do
 * teste. Ate 25/08/2026 esta suite descrevia uma fila de UM proxy — o mesmo
 * modelo errado que deixava `trust proxy` em 1 e fazia toda requisicao de
 * producao ser contada como vinda de `172.18.0.1`.
 */
const ULTIMO_PROXY = '172.18.0.1'

/** Como `tentar`, mas com a cadeia completa de X-Forwarded-For. */
async function tentarComCadeia(senha: string, cadeia: string) {
  const res = await request(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': `${cadeia}, ${ULTIMO_PROXY}` },
    body: JSON.stringify({ email: EMAIL, senha }),
  })
  await res.body.dump()
  return res.statusCode
}
