import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { subirApi, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'
import { env } from '../../config/env.js'
import { maybeEncrypt } from '../../core/crypto.js'
import { encode } from '../../core/jwt.js'
import { FAIXA_WEBHOOK_BOT, geradorDeIp } from '../../test-support/enderecos-de-teste.js'

/**
 * Autenticacao do webhook do bot de WhatsApp.
 *
 * Ate 16/09/2026 o webhook nao conferia nada: um POST com `{ number, message }`
 * varria todas as empresas com bot ligado e respondia ao numero informado com
 * faturas, chave PIX e placas do cliente, alem de abrir ticket.
 *
 * Como nos webhooks de pagamento, a prova e o BANCO: o que importa e nao ter
 * entrado nada em `whatsapp_queue`, e nao so o status da resposta.
 */

const MARCA = 'TESTE_WEBHOOK_BOT'
const TOKEN_A = 'token-do-bot-da-empresa-a'
const TOKEN_B = 'token-do-bot-da-empresa-b'
const TELEFONE = '(11) 98765-4321'
const NUMERO = '5511987654321'

let api: ApiDeTeste
let tenantA: bigint
let tenantB: bigint
const novoIp = geradorDeIp(FAIXA_WEBHOOK_BOT)

async function criarEmpresa(sufixo: string, token: string | null): Promise<bigint> {
  const agora = new Date()
  const t = await prisma.tenants.create({
    data: {
      // Os ULTIMOS digitos do sufixo, que sao os que mudam entre as duas empresas.
      empresa_nome: `${MARCA} ${sufixo}`, cnpj: `93.${sufixo.slice(2, 5)}.${sufixo.slice(5, 8)}/0001-93`,
      email: `bot.${sufixo}@webhook-teste.local`, status: 'ativo', plano: 'basico',
      created_at: agora, updated_at: agora,
    },
  })
  await prisma.tenant_settings.create({
    data: { tenant_id: t.id, bot_whatsapp_ativo: 1, created_at: agora, updated_at: agora },
  })
  await prisma.tenant_integrations.create({
    data: {
      tenant_id: t.id, tipo: 'whatsapp', status: 'ativo', api_key: 'token-do-provedor', api_secret: token,
      created_at: agora, updated_at: agora,
    },
  })
  await prisma.clients.create({
    data: {
      tenant_id: t.id, nome: `Cliente ${MARCA}`, cpf_cnpj: `933${sufixo}`, telefone: TELEFONE,
      status: 'ativo', created_at: agora, updated_at: agora,
    },
  })
  return t.id
}

const filaDe = (tenantId: bigint) => prisma.whatsapp_queue.count({ where: { tenant_id: tenantId } })

async function limparEmpresa(tenantId: bigint) {
  await prisma.whatsapp_queue.deleteMany({ where: { tenant_id: tenantId } })
  await prisma.whatsapp_history.deleteMany({ where: { tenant_id: tenantId } })
  await prisma.support_tickets.deleteMany({ where: { tenant_id: tenantId } })
}

beforeAll(async () => {
  api = await subirApi()
  const base = String(Date.now()).slice(-8)
  tenantA = await criarEmpresa(base, TOKEN_A)
  tenantB = await criarEmpresa(String(Number(base) + 1).padStart(8, '0'), TOKEN_B)
})

beforeEach(async () => {
  expect(tenantA && tenantB, 'as duas empresas de teste precisam existir').toBeTruthy()
  await limparEmpresa(tenantA)
  await limparEmpresa(tenantB)
})

afterAll(async () => {
  // Filtro obrigatorio: se o beforeAll falhou, `tenant_id: undefined` no
  // deleteMany viraria "sem filtro" e apagaria os clientes de todo mundo.
  for (const t of [tenantA, tenantB].filter((x): x is bigint => typeof x === 'bigint')) {
    await limparEmpresa(t)
    await prisma.users.deleteMany({ where: { tenant_id: t } })
    await prisma.clients.deleteMany({ where: { tenant_id: t } })
    await prisma.tenant_integrations.deleteMany({ where: { tenant_id: t } })
    await prisma.tenant_settings.deleteMany({ where: { tenant_id: t } })
    await prisma.tenants.deleteMany({ where: { id: t } })
  }
  await api.encerrar()
})

const mensagem = { number: NUMERO, message: 'oi' }

describe('webhook do bot — autenticacao', () => {
  it('endereco antigo recusa e nao enfileira nada, em nenhuma empresa', async () => {
    const r = await api.post('/api/bot/webhook', mensagem, { token: null, ip: novoIp() })
    expect(r.status).toBe(410)
    expect(await filaDe(tenantA)).toBe(0)
    expect(await filaDe(tenantB)).toBe(0)
  })

  it('sem token, recusa e nao enfileira', async () => {
    const r = await api.post(`/api/bot/webhook/${tenantA}`, mensagem, { token: null, ip: novoIp() })
    expect(r.status).toBe(401)
    expect(await filaDe(tenantA)).toBe(0)
  })

  it('token errado, recusa e nao enfileira', async () => {
    const r = await api.post(`/api/bot/webhook/${tenantA}`, mensagem,
      { token: null, ip: novoIp(), headers: { 'x-webhook-token': 'chute' } })
    expect(r.status).toBe(401)
    expect(await filaDe(tenantA)).toBe(0)
  })

  /** O token de uma empresa nao abre a porta de outra. */
  it('token da empresa B no endereco da empresa A e recusado', async () => {
    const r = await api.post(`/api/bot/webhook/${tenantA}`, mensagem,
      { token: null, ip: novoIp(), headers: { 'x-webhook-token': TOKEN_B } })
    expect(r.status).toBe(401)
    expect(await filaDe(tenantA)).toBe(0)
  })

  it('empresa sem token cadastrado recusa mesmo sem token enviado — nao ha modo aberto', async () => {
    await prisma.tenant_integrations.updateMany({ where: { tenant_id: tenantA, tipo: 'whatsapp' }, data: { api_secret: null } })
    try {
      const r = await api.post(`/api/bot/webhook/${tenantA}`, mensagem, { token: null, ip: novoIp() })
      expect(r.status).toBe(401)
      expect(await filaDe(tenantA)).toBe(0)
    } finally {
      await prisma.tenant_integrations.updateMany({ where: { tenant_id: tenantA, tipo: 'whatsapp' }, data: { api_secret: TOKEN_A } })
    }
  })

  it('empresa inexistente responde igual a token errado', async () => {
    const r = await api.post('/api/bot/webhook/999999999999', mensagem,
      { token: null, ip: novoIp(), headers: { 'x-webhook-token': TOKEN_A } })
    expect(r.status).toBe(401)
  })

  /**
   * Revisao de 16/09/2026: `^\d+$` aceitava qualquer quantidade de digitos, e
   * um id acima do BIGINT estourava no banco — 500 em vez de 401, o que
   * distinguia o caso de "empresa inexistente".
   */
  it('id de empresa gigante responde 401, nao 500', async () => {
    const r = await api.post('/api/bot/webhook/123456789012345678901234567890', mensagem,
      { token: null, ip: novoIp(), headers: { 'x-webhook-token': TOKEN_A } })
    expect(r.status).toBe(401)
  })

  it('id que nao e numero responde 401', async () => {
    const r = await api.post('/api/bot/webhook/abc', mensagem,
      { token: null, ip: novoIp(), headers: { 'x-webhook-token': TOKEN_A } })
    expect(r.status).toBe(401)
  })

  /** `?token=a&token=b` vira array na query; nao pode quebrar nem passar. */
  it('token repetido na query e recusado sem erro', async () => {
    const r = await api.post(
      `/api/bot/webhook/${tenantA}?token=${encodeURIComponent(TOKEN_A)}&token=${encodeURIComponent(TOKEN_A)}`,
      mensagem, { token: null, ip: novoIp() })
    expect(r.status).toBe(401)
    expect(await filaDe(tenantA)).toBe(0)
  })

  it('integracao de WhatsApp inativa recusa, mesmo com o token certo', async () => {
    await prisma.tenant_integrations.updateMany({ where: { tenant_id: tenantA, tipo: 'whatsapp' }, data: { status: 'inativo' } })
    try {
      const r = await api.post(`/api/bot/webhook/${tenantA}`, mensagem,
        { token: null, ip: novoIp(), headers: { 'x-webhook-token': TOKEN_A } })
      expect(r.status).toBe(401)
      expect(await filaDe(tenantA)).toBe(0)
    } finally {
      await prisma.tenant_integrations.updateMany({ where: { tenant_id: tenantA, tipo: 'whatsapp' }, data: { status: 'ativo' } })
    }
  })
})

describe('webhook do bot — com o token certo', () => {
  it('responde e enfileira SO para a empresa autenticada', async () => {
    const r = await api.post(`/api/bot/webhook/${tenantA}`, mensagem,
      { token: null, ip: novoIp(), headers: { 'x-webhook-token': TOKEN_A } })
    expect(r.status).toBe(200)
    expect(await filaDe(tenantA)).toBe(1)
    // O mesmo telefone existe na empresa B; antes ela tambem podia ser varrida.
    expect(await filaDe(tenantB)).toBe(0)
  })

  /**
   * O LACO QUE O BOT PODIA ENTRAR (17/09/2026).
   *
   * O Evolution entrega tambem o que o PROPRIO numero enviou. Como as
   * respostas do bot contem as palavras que disparam os comandos — "Status da
   * sua conta" casa com /status/ —, cada resposta virava um evento novo e o
   * par ficava conversando sozinho no WhatsApp do cliente.
   */
  it('mensagem enviada por nos (fromMe) nao vira resposta', async () => {
    const r = await api.post(`/api/bot/webhook/${tenantA}`, {
      event: 'messages.upsert',
      data: {
        key: { remoteJid: `${NUMERO}@s.whatsapp.net`, fromMe: true },
        message: { conversation: 'Status da sua conta: ativo. Faturas pendentes: 0' },
      },
    }, { token: null, ip: novoIp(), headers: { 'x-webhook-token': TOKEN_A } })

    expect(r.status).toBe(200)
    expect(await filaDe(tenantA), 'responder a propria mensagem e o laco').toBe(0)
  })

  it('evento de ENVIO tambem e ignorado', async () => {
    const r = await api.post(`/api/bot/webhook/${tenantA}`, {
      event: 'send.message',
      data: { key: { remoteJid: `${NUMERO}@s.whatsapp.net` }, message: { conversation: 'fatura' } },
    }, { token: null, ip: novoIp(), headers: { 'x-webhook-token': TOKEN_A } })

    expect(r.status).toBe(200)
    expect(await filaDe(tenantA)).toBe(0)
  })

  it('aceita o token pela query, para provedor que nao envia header', async () => {
    const r = await api.post(`/api/bot/webhook/${tenantA}?token=${encodeURIComponent(TOKEN_A)}`, mensagem,
      { token: null, ip: novoIp() })
    expect(r.status).toBe(200)
    expect(await filaDe(tenantA)).toBe(1)
  })

  it('numero curto nao casa com qualquer telefone', async () => {
    const r = await api.post(`/api/bot/webhook/${tenantA}`, { number: '4321', message: 'oi' },
      { token: null, ip: novoIp(), headers: { 'x-webhook-token': TOKEN_A } })
    expect(r.status).toBe(200)
    expect(await filaDe(tenantA)).toBe(0)
  })

  it('payload sem numero ou mensagem responde 200 sem enfileirar', async () => {
    const r = await api.post(`/api/bot/webhook/${tenantA}`, { data: {} },
      { token: null, ip: novoIp(), headers: { 'x-webhook-token': TOKEN_A } })
    expect(r.status).toBe(200)
    expect(await filaDe(tenantA)).toBe(0)
  })

  it('numero que chega como NUMERO no JSON nao derruba a rota', async () => {
    const r = await api.post(`/api/bot/webhook/${tenantA}`, { number: 5511987654321, message: 'oi' },
      { token: null, ip: novoIp(), headers: { 'x-webhook-token': TOKEN_A } })
    expect(r.status).toBe(200)
  })

  it('aceita o formato Evolution/Baileys (data.key.remoteJid + data.message)', async () => {
    const r = await api.post(`/api/bot/webhook/${tenantA}`,
      { data: { key: { remoteJid: `${NUMERO}@s.whatsapp.net` }, message: { conversation: 'oi' } } },
      { token: null, ip: novoIp(), headers: { 'x-webhook-token': TOKEN_A } })
    expect(r.status).toBe(200)
    expect(await filaDe(tenantA)).toBe(1)
  })

  it('token cadastrado CIFRADO (como a API de integracoes grava) tambem confere', async () => {
    await prisma.tenant_integrations.updateMany({
      where: { tenant_id: tenantA, tipo: 'whatsapp' },
      data: { api_secret: maybeEncrypt(TOKEN_A, env.APP_KEY) },
    })
    try {
      const r = await api.post(`/api/bot/webhook/${tenantA}`, mensagem,
        { token: null, ip: novoIp(), headers: { 'x-webhook-token': TOKEN_A } })
      expect(r.status).toBe(200)
      expect(await filaDe(tenantA)).toBe(1)
    } finally {
      await prisma.tenant_integrations.updateMany({ where: { tenant_id: tenantA, tipo: 'whatsapp' }, data: { api_secret: TOKEN_A } })
    }
  })

  it('bot desligado na empresa nao responde', async () => {
    await prisma.tenant_settings.updateMany({ where: { tenant_id: tenantA }, data: { bot_whatsapp_ativo: 0 } })
    try {
      const r = await api.post(`/api/bot/webhook/${tenantA}`, mensagem,
        { token: null, ip: novoIp(), headers: { 'x-webhook-token': TOKEN_A } })
      expect(r.status).toBe(200)
      expect(await filaDe(tenantA)).toBe(0)
    } finally {
      await prisma.tenant_settings.updateMany({ where: { tenant_id: tenantA }, data: { bot_whatsapp_ativo: 1 } })
    }
  })
})

/**
 * `GET /bot/config` passou a devolver o endereco e se ha token cadastrado.
 * Nenhuma tela consome estes campos ainda; o contrato fica provado aqui, e
 * principalmente que o TOKEN em si nunca volta na resposta.
 */
describe('GET /bot/config — endereco do webhook', () => {
  async function tokenDeAdminDaEmpresaA(): Promise<string> {
    const agora = new Date()
    const u = await prisma.users.create({
      data: {
        tenant_id: tenantA, nome: `Admin ${MARCA}`, email: `admin.${tenantA}@webhook-teste.local`,
        // Nunca faz login: o JWT e emitido direto. O hash so preenche a coluna.
        senha: '$2b$12$invalidoinvalidoinvalidoinvalidoinvalidoinvalidoinvali',
        perfil: 'admin', status: 'ativo', created_at: agora, updated_at: agora,
      },
    })
    return encode({ sub: Number(u.id), tenant_id: Number(tenantA), perfil: 'admin' })
  }

  it('devolve a URL da empresa e se ha token, sem devolver o token', async () => {
    const jwt = await tokenDeAdminDaEmpresaA()
    const r = await api.get('/api/bot/config', { token: jwt })
    expect(r.status).toBe(200)
    expect(r.json.data.webhook_url).toBe(`${env.APP_URL.replace(/\/+$/, '')}/api/bot/webhook/${tenantA}`)
    expect(r.json.data.webhook_token_cadastrado).toBe(true)
    expect(r.json.data.bot_whatsapp_ativo).toBe(1)
    expect(r.texto, 'o token do webhook nao pode sair na resposta').not.toContain(TOKEN_A)

    await prisma.tenant_integrations.updateMany({ where: { tenant_id: tenantA, tipo: 'whatsapp' }, data: { api_secret: null } })
    try {
      const semToken = await api.get('/api/bot/config', { token: jwt })
      expect(semToken.status).toBe(200)
      expect(semToken.json.data.webhook_token_cadastrado).toBe(false)
    } finally {
      await prisma.tenant_integrations.updateMany({ where: { tenant_id: tenantA, tipo: 'whatsapp' }, data: { api_secret: TOKEN_A } })
    }
  })
})
