/**
 * Infraestrutura de teste de modulo.
 *
 * O objetivo e que testar um modulo custe poucas linhas, para que os 48
 * modulos possam ser cobertos sem que cada suite reinvente setup de servidor,
 * login e limpeza. Um teste tipico fica assim:
 *
 *   const api = await subirApi()
 *   afterAll(() => api.encerrar())
 *
 *   it('lista clientes do tenant', async () => {
 *     const r = await api.get('/api/clients')
 *     expect(r.status).toBe(200)
 *   })
 *
 * Este diretorio NAO vai para o build de producao (ver tsconfig).
 */
import http from 'node:http'
import { request } from 'undici'
import { createApp } from '../app.js'
import { prisma } from '../config/database.js'
import { FAIXAS_RESERVADAS } from './enderecos-de-teste.js'

export interface Resposta<T = any> {
  status: number
  json: T
  texto: string
  headers: Record<string, string | string[] | undefined>
}

export interface OpcoesChamada {
  token?: string | null
  body?: unknown
  headers?: Record<string, string>
  /** IP simulado — util para exercitar rate limit sem colidir entre testes. */
  ip?: string
}

/** Credenciais do seed de demonstracao. */
export const CREDENCIAIS = {
  admin: { email: 'admin@rastor.com.br', senha: 'Admin@2025' },
  /**
   * Usado SO por `auth.ratelimit.test.ts`, e a separacao e o ponto.
   *
   * O limite por e-mail e 10 tentativas em 15 min, e 29 arquivos de teste
   * autenticam com o `admin`. Rodando em paralelo, as tentativas somam: a
   * suite de rate limit gastava a cota com as falhas propositais dela e as
   * outras suites levavam 429 — ou o contrario. Dava um vermelho intermitente,
   * que so aparecia conforme a ordem de execucao.
   */
  super: { email: 'super@rastor.com.br', senha: 'Super@2025' },
}

export class ApiDeTeste {
  private constructor(
    private readonly servidor: http.Server,
    readonly baseUrl: string,
    private tokenPadrao: string | null = null
  ) {}

  static async subir(): Promise<ApiDeTeste> {
    const servidor = http.createServer(createApp() as unknown as http.RequestListener)
    await new Promise<void>((r) => servidor.listen(0, '127.0.0.1', r))
    const addr = servidor.address()
    const porta = typeof addr === 'object' && addr ? addr.port : 0
    return new ApiDeTeste(servidor, `http://127.0.0.1:${porta}`)
  }

  async chamar(metodo: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', caminho: string, opts: OpcoesChamada = {}): Promise<Resposta> {
    const token = opts.token === null ? null : (opts.token ?? this.tokenPadrao)
    const res = await request(`${this.baseUrl}${caminho}`, {
      method: metodo,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(opts.body ? { 'content-type': 'application/json' } : {}),
        ...(opts.ip ? { 'x-forwarded-for': opts.ip } : {}),
        ...opts.headers,
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    })
    const texto = await res.body.text()
    let json: unknown = null
    try { json = JSON.parse(texto) } catch { /* resposta nao-JSON */ }
    return { status: res.statusCode, json: json as any, texto, headers: res.headers as Resposta['headers'] }
  }

  get(caminho: string, opts?: OpcoesChamada) { return this.chamar('GET', caminho, opts) }
  post(caminho: string, body?: unknown, opts?: OpcoesChamada) { return this.chamar('POST', caminho, { ...opts, body }) }
  put(caminho: string, body?: unknown, opts?: OpcoesChamada) { return this.chamar('PUT', caminho, { ...opts, body }) }
  delete(caminho: string, opts?: OpcoesChamada) { return this.chamar('DELETE', caminho, opts) }

  /**
   * POST multipart com UM arquivo, para as rotas de upload.
   *
   * O corpo e montado a mao em vez de usar `FormData`: o `request` do undici
   * nao serializa `FormData`, e trocar por `fetch` so nesta chamada perderia o
   * mesmo caminho de headers e token do resto da suite. Montar e trivial e o
   * teste passa a exercitar exatamente o que o navegador manda.
   */
  async postArquivo(
    caminho: string,
    arquivo: { campo?: string; nome: string; tipo: string; conteudo: Buffer },
    campos: Record<string, string> = {},
    opts: OpcoesChamada = {}
  ): Promise<Resposta> {
    const limite = '----rastorteste' + Math.random().toString(16).slice(2)
    const partes: Buffer[] = []
    for (const [chave, valor] of Object.entries(campos)) {
      partes.push(Buffer.from(
        `--${limite}\r\nContent-Disposition: form-data; name="${chave}"\r\n\r\n${valor}\r\n`
      ))
    }
    partes.push(Buffer.from(
      `--${limite}\r\n` +
      `Content-Disposition: form-data; name="${arquivo.campo ?? 'file'}"; filename="${arquivo.nome}"\r\n` +
      `Content-Type: ${arquivo.tipo}\r\n\r\n`
    ))
    partes.push(arquivo.conteudo)
    partes.push(Buffer.from(`\r\n--${limite}--\r\n`))
    const corpo = Buffer.concat(partes)

    const token = opts.token === null ? null : (opts.token ?? this.tokenPadrao)
    const res = await request(`${this.baseUrl}${caminho}`, {
      method: 'POST',
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        'content-type': `multipart/form-data; boundary=${limite}`,
        'content-length': String(corpo.length),
        ...opts.headers,
      },
      body: corpo,
    })
    const texto = await res.body.text()
    let json: unknown = null
    try { json = JSON.parse(texto) } catch { /* resposta nao-JSON */ }
    return { status: res.statusCode, json: json as any, texto, headers: res.headers as Resposta['headers'] }
  }

  /**
   * Autentica e passa a usar o token em todas as chamadas seguintes.
   * Zera o rate limit antes, para que uma suite com muitos logins nao
   * esbarre no proprio limite.
   */
  async autenticar(cred = CREDENCIAIS.admin): Promise<string> {
    await limparRateLimit()
    const r = await this.post('/api/auth/login', cred, { token: null })
    if (r.status !== 200) {
      throw new Error(
        `login falhou (HTTP ${r.status}). O seed de demonstracao esta aplicado? ` +
        `Rode: node prisma/seed-demo.mjs`
      )
    }
    this.tokenPadrao = r.json.data.access_token
    return this.tokenPadrao!
  }

  /** Token valido de um usuario que NAO existe — para testar rejeicao. */
  async tokenInvalido(): Promise<string> {
    const { encode } = await import('../core/jwt.js')
    return encode({ sub: 999999, tenant_id: 1, perfil: 'admin' })
  }

  async encerrar(): Promise<void> {
    await new Promise<void>((r) => this.servidor.close(() => r()))
    await prisma.$disconnect()
  }
}

export const subirApi = () => ApiDeTeste.subir()

/**
 * Limpa os contadores de login DESTA suite — e so os dela.
 *
 * ─── Por que ela existe ───────────────────────────────────────────────
 * `autenticar()` chama esta funcao antes de cada login, e 44 arquivos de teste
 * autenticam. Sem limpar, as tentativas somam no contador POR E-MAIL (10 em
 * 15 min) e as suites comecam a levar 429 umas por causa das outras.
 *
 * ─── Por que ela e escopada, e nao um DELETE na tabela ────────────────
 * Ate 26/08/2026 esta funcao era exatamente isto:
 *
 *     DELETE FROM rate_limits WHERE action IN ('login_ip','login_email')
 *
 * Sem WHERE de dono. Como `autenticar()` a chama em TODA autenticacao, cada
 * login de qualquer uma das 44 suites apagava os contadores de TODAS —
 * inclusive os que `auth.ratelimit.test.ts` estava montando naquele instante,
 * no meio de uma contagem de cinco tentativas.
 *
 * O sintoma era `expected 401 to be 429`: a sexta tentativa nao era bloqueada
 * porque as cinco anteriores tinham sido apagadas por um vizinho fazendo
 * login. Falhava em rodada cheia, passava isolado, e trocava de teste a cada
 * execucao — o retrato de disputa por estado global.
 *
 * O comentario antigo dizia "isola suites entre si". Era o contrario: era ela
 * que quebrava o isolamento.
 *
 * Agora apaga o contador do E-MAIL informado e os contadores por IP que NAO
 * pertencem a nenhuma suite — as faixas declaradas em `enderecos-de-teste.ts`
 * ficam intactas.
 */
export async function limparRateLimit(email: string = CREDENCIAIS.admin.email): Promise<void> {
  await prisma.rate_limits.deleteMany({
    where: {
      OR: [
        { action: 'login_email', identifier: email },
        // O limite por conta passou a ser por (e-mail + IP) em 17/09/2026 —
        // so por e-mail, qualquer um trancava a conta de qualquer outro. O
        // identificador e `email|ip`, entao a limpeza vai por prefixo.
        { action: 'login_email_ip', identifier: { startsWith: `${email}|` } },
        {
          action: 'login_ip',
          // AND de negacoes: o identificador nao pode comecar por NENHUMA das
          // faixas reservadas. Com `NOT: [...]` o Prisma faria NOT(AND(...)),
          // que deixaria passar quem casa com uma faixa so.
          AND: FAIXAS_RESERVADAS.map((faixa) => ({
            identifier: { not: { startsWith: `${faixa}.` } },
          })),
        },
      ],
    },
  })
}

/** tenant_id do usuario de teste — para conferir escopo multi-tenant. */
export async function tenantDeTeste(email = CREDENCIAIS.admin.email): Promise<number> {
  const u = await prisma.users.findFirst({ where: { email }, select: { tenant_id: true } })
  if (!u?.tenant_id) throw new Error(`usuario ${email} sem tenant — seed aplicado?`)
  return Number(u.tenant_id)
}
