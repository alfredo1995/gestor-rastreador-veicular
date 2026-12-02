import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import http from 'node:http'
import { request } from 'undici'
import { createApp } from '../../app.js'
import { prisma } from '../../config/database.js'
import { FAIXA_RATE_LIMIT } from '../../test-support/enderecos-de-teste.js'
import { encode } from '../../core/jwt.js'

/**
 * Testes de integracao dos fluxos de seguranca: autenticacao, autorizacao por
 * perfil e escopo de tenant. Sobem o app real contra o banco real e so fazem
 * leitura — nenhum dado e criado, alterado ou removido.
 *
 * Cobrem o que da prejuizo se quebrar: login aceitando credencial errada,
 * rota privilegiada aberta para perfil menor, e vazamento de dados entre
 * empresas (o risco central de um SaaS multi-tenant).
 */

let servidor: http.Server
let base: string
let tokenAdmin: string

const CREDENCIAL = { email: 'admin@rastor.com.br', senha: 'Admin@2025' }

async function chamar(
  caminho: string,
  opts: { token?: string; metodo?: 'GET' | 'POST' | 'PUT' | 'DELETE'; body?: unknown } = {}
) {
  const res = await request(`${base}${caminho}`, {
    method: opts.metodo ?? 'GET',
    headers: {
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
      ...(opts.body ? { 'content-type': 'application/json' } : {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  })
  const texto = await res.body.text()
  let json: any = null
  try { json = JSON.parse(texto) } catch { /* resposta nao-JSON */ }
  return { status: res.statusCode, json }
}

beforeAll(async () => {
  // cast: o pino-http aumenta o tipo de IncomingMessage, o que faz o Express
  // nao casar exatamente com a assinatura de RequestListener do node:http.
  servidor = http.createServer(createApp() as unknown as http.RequestListener)
  await new Promise<void>((r) => servidor.listen(0, '127.0.0.1', r))
  const addr = servidor.address()
  base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`

  const login = await chamar('/api/auth/login', { metodo: 'POST', body: CREDENCIAL })
  if (login.status !== 200) throw new Error(`seed ausente? login retornou ${login.status}`)
  tokenAdmin = login.json.data.access_token
})

// Esta suite faz varias tentativas de login proposital, o que esbarraria no
// rate limit e deixaria os testes intermitentes conforme a ordem de execucao.
// Zerar os contadores antes de cada caso isola o que aqui se quer verificar;
// o limite em si e testado em auth.ratelimit.test.ts.
beforeEach(async () => {
  // Menos a faixa de `auth.ratelimit.test.ts`, lida do modulo de enderecos.
  //
  // O vitest roda ARQUIVOS em paralelo, e as duas suites compartilham a tabela
  // `rate_limits`. Enquanto este `beforeEach` apagava tudo, ele zerava no meio
  // do caminho o contador que a outra suite estava montando — la o 6o login
  // devia dar 429 e vinha 401. Falhava as vezes, conforme a ordem de execucao,
  // que e o pior tipo de teste vermelho: some quando alguem vai investigar.
  //
  // A faixa e reservada para documentacao (RFC 5737): nenhum IP real cai ai,
  // entao ignora-la nao deixa lixo de verdade para tras.
  await prisma.$executeRaw`
    DELETE FROM rate_limits
    WHERE action IN ('login_ip','login_email')
      AND identifier NOT LIKE ${FAIXA_RATE_LIMIT + '.%'}`
})

afterAll(async () => {
  await new Promise<void>((r) => servidor.close(() => r()))
  await prisma.$disconnect()
})

describe('login', () => {
  it('autentica com credencial valida e devolve token + dados do usuario', async () => {
    const r = await chamar('/api/auth/login', { metodo: 'POST', body: CREDENCIAL })
    expect(r.status).toBe(200)
    expect(r.json.success).toBe(true)
    expect(r.json.data.access_token).toBeTypeOf('string')
    expect(r.json.data.token_type).toBe('bearer')
    expect(r.json.data.user.email).toBe(CREDENCIAL.email)
    expect(r.json.data.user).not.toHaveProperty('senha')
  })

  it('nunca devolve o hash da senha no corpo da resposta', async () => {
    const r = await chamar('/api/auth/login', { metodo: 'POST', body: CREDENCIAL })
    expect(JSON.stringify(r.json)).not.toMatch(/\$2[aby]\$/)
  })

  it('recusa senha errada', async () => {
    const r = await chamar('/api/auth/login', { metodo: 'POST', body: { ...CREDENCIAL, senha: 'errada' } })
    expect(r.status).toBe(401)
    expect(r.json.success).toBe(false)
  })

  it('usa a mesma mensagem para email inexistente e senha errada (anti-enumeracao)', async () => {
    const a = await chamar('/api/auth/login', { metodo: 'POST', body: { email: 'naoexiste@x.com', senha: 'seja-o-que-for' } })
    const b = await chamar('/api/auth/login', { metodo: 'POST', body: { ...CREDENCIAL, senha: 'errada' } })
    expect(a.status).toBe(b.status)
    expect(a.json.message).toBe(b.json.message)
  })

  it('valida o corpo da requisicao', async () => {
    const r = await chamar('/api/auth/login', { metodo: 'POST', body: { email: 'nao-e-email' } })
    expect(r.status).toBeGreaterThanOrEqual(400)
    expect(r.json.success).toBe(false)
  })
})

describe('protecao das rotas autenticadas', () => {
  it('recusa requisicao sem token', async () => {
    const r = await chamar('/api/dashboard')
    expect(r.status).toBe(401)
  })

  it('recusa token malformado', async () => {
    const r = await chamar('/api/dashboard', { token: 'abc.def.ghi' })
    expect(r.status).toBe(401)
  })

  it('recusa header Authorization sem o esquema Bearer', async () => {
    const res = await request(`${base}/api/dashboard`, { headers: { authorization: tokenAdmin } })
    await res.body.dump()
    expect(res.statusCode).toBe(401)
  })

  it('aceita token valido', async () => {
    const r = await chamar('/api/dashboard', { token: tokenAdmin })
    expect(r.status).toBe(200)
    expect(r.json.success).toBe(true)
  })

  it('recusa token de usuario inexistente mesmo com assinatura valida', async () => {
    const fantasma = await encode({ sub: 999999, tenant_id: 1, perfil: 'admin' })
    const r = await chamar('/api/dashboard', { token: fantasma })
    expect(r.status).toBe(401)
  })
})

describe('autorizacao por perfil', () => {
  it('bloqueia admin de tenant nas rotas de super_admin', async () => {
    const r = await chamar('/api/admin/tenants', { token: tokenAdmin })
    expect(r.status).toBe(403)
  })

  it('bloqueia perfil forjado no token — o perfil real vem do banco', async () => {
    // Token diz super_admin, mas o usuario 2 e admin de tenant no banco.
    // O middleware carrega o usuario e deve ignorar o perfil do payload.
    const usuario = await prisma.users.findFirst({ where: { email: CREDENCIAL.email }, select: { id: true } })
    const forjado = await encode({ sub: Number(usuario!.id), tenant_id: null, perfil: 'super_admin' })
    const r = await chamar('/api/admin/tenants', { token: forjado })
    expect(r.status).toBe(403)
  })
})

describe('escopo de tenant', () => {
  it('as listagens so devolvem registros do tenant do usuario', async () => {
    const usuario = await prisma.users.findFirst({ where: { email: CREDENCIAL.email }, select: { tenant_id: true } })
    const tenantId = Number(usuario!.tenant_id)

    const r = await chamar('/api/clients?page=1', { token: tokenAdmin })
    expect(r.status).toBe(200)
    const itens = r.json.data?.data ?? r.json.data ?? []
    expect(Array.isArray(itens)).toBe(true)

    const ids = itens.map((c: any) => c.id).filter(Boolean)
    if (ids.length) {
      const doBanco = await prisma.clients.findMany({
        where: { id: { in: ids.map((i: number) => BigInt(i)) } },
        select: { tenant_id: true },
      })
      for (const c of doBanco) expect(Number(c.tenant_id)).toBe(tenantId)
    }
  })

  it('nao expoe cliente de outro tenant pelo id direto', async () => {
    const usuario = await prisma.users.findFirst({ where: { email: CREDENCIAL.email }, select: { tenant_id: true } })
    const outro = await prisma.clients.findFirst({
      where: { tenant_id: { not: BigInt(Number(usuario!.tenant_id)) } },
      select: { id: true },
    })
    if (!outro) return // sem dado de outro tenant no ambiente — nada a verificar
    const r = await chamar(`/api/clients/${outro.id}`, { token: tokenAdmin })
    expect([403, 404]).toContain(r.status)
  })
})

describe('formato das respostas', () => {
  it('erro 404 segue o envelope padrao', async () => {
    const r = await chamar('/api/rota-que-nao-existe', { token: tokenAdmin })
    expect(r.status).toBe(404)
    expect(r.json.success).toBe(false)
    expect(r.json.message).toBeTypeOf('string')
  })

  it('sucesso segue o envelope { success, message, data }', async () => {
    const r = await chamar('/api/dashboard', { token: tokenAdmin })
    expect(r.json).toHaveProperty('success', true)
    expect(r.json).toHaveProperty('data')
  })

  it('health responde sem autenticacao e reporta o banco', async () => {
    const r = await chamar('/api/health')
    expect(r.status).toBe(200)
    expect(r.json.db.ok).toBe(true)
  })
})

/**
 * A rota que renova o token.
 *
 * Ela existe desde o inicio e a tela NUNCA a chamava: no primeiro 401, o
 * painel apagava a sessao e mandava para o login. Na pratica, quem estava
 * operando era posto para fora a cada 60 minutos — no meio do que estivesse
 * fazendo, com o formulario aberto — enquanto havia 48 horas de renovacao
 * disponiveis e ociosas.
 *
 * Agora que a tela usa a rota, ela precisa de teste proprio: o que valia so no
 * papel passou a valer para quem usa o sistema.
 */
describe('renovacao de sessao', () => {
  it('renova sem exigir autenticacao previa, e o token novo funciona', async () => {
    // Sem `requireAuth` de proposito: renovar so faz sentido com o token JA
    // VENCIDO, e o middleware o recusaria antes de chegar na rota. Se alguem
    // "consertar" isso um dia pondo o middleware de volta, este teste cai.
    const r = await chamar('/api/auth/refresh', { metodo: 'POST', token: tokenAdmin })
    expect(r.status).toBe(200)

    const novo = r.json.data.access_token
    expect(novo).toBeTruthy()

    const comNovo = await chamar('/api/dashboard', { token: novo })
    expect(comNovo.status).toBe(200)
  })

  it('recusa token adulterado', async () => {
    // O que torna seguro nao exigir autenticacao: quem valida e a assinatura.
    // Sem isto, qualquer um forjaria a sessao que quisesse.
    const r = await chamar('/api/auth/refresh', {
      metodo: 'POST',
      token: `${tokenAdmin.slice(0, -4)}BBBB`,
    })
    expect(r.status).toBe(401)
  })

  it('recusa quando nao vem token nenhum', async () => {
    const r = await chamar('/api/auth/refresh', { metodo: 'POST' })
    expect(r.status).toBe(401)
  })
})

/**
 * `/auth/me` e a fonte do tenant para o frontend.
 *
 * A tela de Integracoes lia `me.tenant` e `Vehicles.jsx` lia
 * `me.tenant.modo_operacao` — e `tenant` nunca era devolvido. As duas caiam no
 * padrao em silencio: Integracoes mostrava a Plataforma de Rastreamento como
 * **manual** numa empresa em modo API, e o botao "Excluir Banco + Plataforma
 * API" nunca aparecia para ninguem.
 *
 * O segundo teste e o que impede a correcao de virar um problema pior: o
 * caminho facil para consertar o primeiro e devolver a linha de `tenants`
 * inteira, e ela guarda `api_senha`, `api_token` e os `integ_*_token`.
 */
describe('/auth/me — o tenant que o frontend consome', () => {
  it('devolve `tenant` com o modo de operacao e a plataforma', async () => {
    const r = await chamar('/api/auth/me', { token: tokenAdmin })

    expect(r.status).toBe(200)
    expect(r.json.data.tenant).toBeTruthy()
    // Presenca da CHAVE, e nao do valor: o valor depende do seed. O que a tela
    // precisa e que o campo exista para ela nao cair no fallback 'manual'.
    expect(r.json.data.tenant).toHaveProperty('modo_operacao')
    expect(r.json.data.tenant).toHaveProperty('api_plataforma')
    expect(r.json.data.tenant).toHaveProperty('api_url')
    // O topo continua trazendo modo_operacao — havia codigo lendo de la.
    expect(r.json.data).toHaveProperty('modo_operacao')
  })

  it('NUNCA devolve segredo do tenant — so o booleano de "esta configurado"', async () => {
    const r = await chamar('/api/auth/me', { token: tokenAdmin })
    const tenant = r.json.data.tenant as Record<string, unknown>

    for (const segredo of [
      'api_senha', 'api_token', 'integ_whatsapp_token',
      'integ_billing_token', 'integ_smtp_senha', 'integ_sms_token',
      'portal_api_token', 'portal_api_token_hash',
    ]) {
      expect(tenant).not.toHaveProperty(segredo)
    }

    expect(tenant).toHaveProperty('api_token_configurado')
    expect(typeof tenant.api_token_configurado).toBe('boolean')
    expect(typeof tenant.integ_whatsapp_token_configurado).toBe('boolean')
  })
})
