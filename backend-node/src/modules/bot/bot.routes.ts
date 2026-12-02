import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../../config/database.js'
import { env } from '../../config/env.js'
import { urlPublica } from '../../core/url-publica.js'
import { maybeDecrypt, constantTimeEquals } from '../../core/crypto.js'
import { logger } from '../../utils/logger.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'
import { success, errors } from '../../core/response.js'
import { limitarRotaPublica, LIMITES } from '../../middleware/public-rate-limit.js'

// ============================================================
// PUBLIC ROUTER (sem JWT) - webhook do WhatsApp
// ============================================================
//
// ─── O defeito que isto corrige (16/09/2026) ──────────────────────────
// Ate esta data o webhook era `POST /bot/webhook`, sem autenticacao nenhuma.
// Qualquer um na internet mandava `{ number, message }` e o handler varria
// TODAS as empresas com bot ligado, achava o cliente pelo telefone e
// respondia: faturas pendentes com valor e chave PIX, veiculos e placas,
// carta de apresentacao — enfileirado para o numero informado — e abria
// ticket de suporte. Era vazamento de dado de cliente e fabrica de ticket.
//
// Agora a empresa vai na URL e a chamada so e aceita com o token do webhook
// que ELA cadastrou (`tenant_integrations` tipo `whatsapp`, campo
// `api_secret`, cifrado — a mesma convencao dos webhooks de pagamento).
// Sem token cadastrado, recusa: nao ha "modo aberto".
//
// O token vem no header `x-webhook-token` ou, para provedor que nao deixa
// configurar header, na query `?token=`. A query aparece em log de acesso
// (nginx e o log de requisicao da API); por isso o header e o preferido.
//
// Onde a empresa cadastra o token: por ora so pela API de integracoes
// (`POST /api/integrations` com `tipo: 'whatsapp'` e `api_secret`). A tela de
// Integracoes do painel ainda nao tem esse campo — ver
// docs/REVISAO-ALTERACOES-2026-09-16.md.

export const botPublicRouter = Router()
botPublicRouter.use('/bot/webhook', limitarRotaPublica(LIMITES.webhookBot))

/** Token do webhook do bot cadastrado pela empresa, ja decifrado. */
async function tokenDoWebhookDoBot(tenantId: bigint): Promise<string | null> {
  const integ = await prisma.tenant_integrations.findFirst({
    where: { tenant_id: tenantId, tipo: 'whatsapp', status: 'ativo' },
    select: { api_secret: true },
  })
  if (!integ?.api_secret) return null
  return maybeDecrypt(integ.api_secret, env.APP_KEY).trim() || null
}

function tokenRecebido(req: { headers: Record<string, unknown>; query: Record<string, unknown> }): string | null {
  const h = req.headers['x-webhook-token']
  if (typeof h === 'string' && h.trim()) return h.trim()
  const q = req.query.token
  if (typeof q === 'string' && q.trim()) return q.trim()
  return null
}

/**
 * Id de empresa aceitavel na URL. Ate 18 digitos cabe em BIGINT com folga;
 * acima disso o banco recusaria o numero e a rota responderia 500 em vez do
 * mesmo 401 de empresa inexistente — e 500 diferencia o caso.
 */
const ID_DE_EMPRESA = /^\d{1,18}$/

interface ClientRow {
  id: bigint
  nome: string
  telefone: string | null
  status: string
}

function fmtMoney(n: number): string {
  return n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}
function fmtDate(d: Date): string {
  return d.toLocaleDateString('pt-BR')
}

/**
 * O MENU do bot: uma funcao por opcao, e o despachante so escolhe.
 *
 * Ate 07/10/2026 as cinco opcoes moravam dentro de `processCommand`, que tinha
 * complexidade 31 e 34 statements contra um teto de 10 e 30 — e o texto de
 * cada resposta ficava misturado com a consulta que o alimenta. O conteudo de
 * cada resposta nao mudou uma letra; o que mudou e que da para achar a opcao
 * pelo nome dela.
 */
const SAUDACOES = ['menu', 'oi', 'ola', 'olá', 'hi', 'bom dia', 'boa tarde', 'boa noite', 'inicio', 'ajuda']

function menuPrincipal(client: ClientRow): string {
  return (
    `Ola ${client.nome}! Sou o assistente virtual.\n\n` +
    `Digite o numero da opcao desejada:\n` +
    `1 - Segunda via de fatura\n` +
    `2 - Status do meu servico\n` +
    `3 - Carta de apresentacao\n` +
    `4 - Falar com suporte\n` +
    `0 - Encerrar`
  )
}

/** Opcao 1 — as tres faturas pendentes mais proximas, e a chave PIX. */
async function opcaoSegundaVia(client: ClientRow, tenantId: bigint): Promise<string> {
  const faturas = await prisma.invoices.findMany({
    where: { client_id: client.id, tenant_id: tenantId, status: 'pendente' },
    orderBy: { vencimento: 'asc' },
    take: 3,
    select: { id: true, valor: true, vencimento: true },
  })
  if (!faturas.length) return 'Voce nao possui faturas pendentes no momento. Tudo em dia!'

  let texto = 'Suas faturas pendentes:\n\n'
  for (const f of faturas) {
    const venc = f.vencimento ? fmtDate(f.vencimento) : '?'
    texto += `Fatura #${Number(f.id)}\nValor: R$ ${fmtMoney(Number(f.valor))}\nVencimento: ${venc}\n\n`
  }
  const settings = await prisma.tenant_settings.findFirst({
    where: { tenant_id: tenantId },
    select: { chave_pix: true },
  })
  if (settings?.chave_pix) texto += `Chave PIX: ${settings.chave_pix}\n`
  texto += '\nPara mais opcoes, digite *menu*.'
  return texto
}

/** Opcao 2 — o estado da conta e quantos veiculos estao ativos. */
async function opcaoStatus(client: ClientRow, tenantId: bigint): Promise<string> {
  const statusMap: Record<string, string> = {
    ativo: 'Ativo - Tudo funcionando normalmente',
    inadimplente: 'Inadimplente - Regularize suas faturas para manter o servico',
    suspenso: 'Suspenso - Entre em contato com o suporte',
    cancelado: 'Cancelado',
  }
  const statusText = statusMap[client.status] ?? client.status
  const veiculos = await prisma.vehicles.count({
    where: { client_id: client.id, tenant_id: tenantId, status: 'ativo' },
  })
  return `Status da sua conta: *${statusText}*\nVeiculos ativos: ${veiculos}\n\nPara mais opcoes, digite *menu*.`
}

/** Opcao 3 — a carta que o cliente apresenta a seguradora e ao patio. */
async function opcaoCarta(client: ClientRow, tenantId: bigint): Promise<string> {
  const tenant = await prisma.tenants.findUnique({
    where: { id: tenantId },
    select: { empresa_nome: true, cnpj: true, telefone: true, email: true },
  })
  const veiculos = await prisma.vehicles.findMany({
    where: { client_id: client.id, tenant_id: tenantId, status: 'ativo' },
    select: { placa: true, marca: true, modelo: true },
  })
  let texto =
    `CARTA DE APRESENTACAO\n\n` +
    `A empresa *${tenant?.empresa_nome ?? ''}* (CNPJ: ${tenant?.cnpj ?? ''}) ` +
    `declara que o(a) Sr(a) *${client.nome}* e nosso(a) cliente ` +
    `e possui servico de rastreamento veicular ativo.\n\n`
  if (veiculos.length) {
    texto += 'Veiculos monitorados:\n'
    for (const v of veiculos) texto += `- ${v.placa ?? '?'} (${v.marca ?? ''} ${v.modelo ?? ''})\n`
  }
  texto +=
    `\nContato: ${tenant?.telefone ?? ''}\n` +
    `Email: ${tenant?.email ?? ''}\n` +
    `Data: ${fmtDate(new Date())}\n\n` +
    `Para mais opcoes, digite *menu*.`
  return texto
}

/** Opcao 4 — abre chamado de verdade, e nao so responde que vai abrir. */
async function opcaoSuporte(client: ClientRow, tenantId: bigint): Promise<string> {
  await prisma.support_tickets.create({
    data: {
      tenant_id: tenantId,
      client_id: client.id,
      assunto: 'Solicitacao via WhatsApp',
      descricao: 'Cliente solicitou atendimento via bot WhatsApp.',
      prioridade: 'media',
      status: 'aberto',
      created_at: new Date(),
      updated_at: new Date(),
    },
  })
  return (
    'Sua solicitacao de atendimento foi registrada! ' +
    'Em breve um de nossos atendentes entrara em contato.\n\n' +
    'Para mais opcoes, digite *menu*.'
  )
}

async function processCommand(
  message: string,
  client: ClientRow,
  tenantId: bigint
): Promise<string | null> {
  if (SAUDACOES.includes(message)) return menuPrincipal(client)
  if (message === '1' || /segunda via|fatura|boleto/.test(message)) return opcaoSegundaVia(client, tenantId)
  if (message === '2' || /status|servico/.test(message)) return opcaoStatus(client, tenantId)
  if (message === '3' || /carta|apresenta/.test(message)) return opcaoCarta(client, tenantId)
  if (message === '4' || /suporte|atendente|humano/.test(message)) return opcaoSuporte(client, tenantId)
  if (message === '0' || /encerrar|sair/.test(message)) {
    return `Atendimento encerrado. Obrigado, ${client.nome}! Qualquer duvida, digite *menu*.`
  }
  return 'Desculpe, nao entendi. Digite *menu* para ver as opcoes disponiveis.'
}

/**
 * Endereco antigo, sem empresa e sem token. Fica respondendo 410 em vez de
 * sumir (404) para que quem ainda aponta o provedor para ele leia no log do
 * provedor o que mudou — e para que nenhuma varredura volte a funcionar.
 */
botPublicRouter.post('/bot/webhook', (req, res) => {
  logger.warn({ evento: 'webhook_bot_endereco_antigo', ip: req.ip }, 'webhook do bot chamado no endereco desativado')
  res.status(410).json({
    success: false,
    message: 'Endereco desativado. Use /api/bot/webhook/<id da empresa> com o token do webhook (header x-webhook-token).',
  })
})

/**
 * A empresa cujo token confere, ou `null`.
 *
 * Mesma resposta (null) para empresa inexistente, sem token cadastrado e token
 * errado: diferenciar diria a quem varre quais ids de empresa existem.
 */
async function empresaAutenticada(req: {
  params: Record<string, unknown>; headers: Record<string, unknown>; query: Record<string, unknown>; ip?: string
}): Promise<bigint | null> {
  const tenantParam = String(req.params.tenantId ?? '')
  const esperado = ID_DE_EMPRESA.test(tenantParam) ? await tokenDoWebhookDoBot(BigInt(tenantParam)) : null
  const recebido = tokenRecebido(req)
  if (esperado && recebido && constantTimeEquals(esperado, recebido)) return BigInt(tenantParam)

  logger.warn(
    { evento: 'webhook_bot_negado', tenant: tenantParam, ip: req.ip, token_cadastrado: !!esperado },
    'webhook do bot recusado'
  )
  return null
}

const textoOuNulo = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)

function numeroDoRemetente(data: Record<string, unknown>, body: Record<string, unknown>): string | null {
  const key = (data.key ?? {}) as Record<string, unknown>
  return textoOuNulo(key.remoteJid) ?? textoOuNulo(body.number)
}

function textoDaMensagem(data: Record<string, unknown>, body: Record<string, unknown>): string | null {
  const msg = (data.message ?? {}) as Record<string, unknown>
  const ext = (msg.extendedTextMessage ?? {}) as Record<string, unknown>
  return textoOuNulo(msg.conversation) ?? textoOuNulo(ext.text) ?? textoOuNulo(body.message)
}

/**
 * Numero e texto da mensagem, no formato Evolution/Baileys (`data.key`,
 * `data.message`) ou no simples (`number`, `message`). So string conta: um
 * `number` numerico no JSON derrubava o `.replace` com 500.
 */
/**
 * A mensagem foi mandada POR NOS?
 *
 * O Evolution entrega tambem o que o proprio numero enviou (`key.fromMe`, e
 * eventos como `send.message`). Como as respostas do bot contem as palavras
 * que disparam os comandos — "Status da sua conta..." casa com /status/, "Suas
 * faturas pendentes" casa com /fatura/ —, cada resposta virava um evento novo
 * e o par entrava em LACO no WhatsApp do cliente. O limite de 300/min por IP
 * nao segura isso (analise de 17/09/2026).
 */
function ehMensagemNossa(data: Record<string, unknown>, body: Record<string, unknown>): boolean {
  const key = (data.key ?? {}) as Record<string, unknown>
  if (key.fromMe === true || body.fromMe === true) return true
  const evento = String(body.event ?? body.type ?? '').toLowerCase()
  return evento.includes('send') || evento.includes('enviad')
}

function mensagemRecebida(body: Record<string, unknown>): { number: string; message: string } | null {
  const data = (body.data ?? {}) as Record<string, unknown>
  if (ehMensagemNossa(data, body)) return null
  const number = numeroDoRemetente(data, body)
  const message = textoDaMensagem(data, body)
  if (!number || !message) return null
  return { number: number.replace(/@.*$/, '').replace(/\D/g, ''), message }
}

botPublicRouter.post('/bot/webhook/:tenantId', async (req, res, next) => {
  try {
    const tenantId = await empresaAutenticada(
      req as unknown as { params: Record<string, unknown>; headers: Record<string, unknown>; query: Record<string, unknown>; ip?: string }
    )
    if (tenantId === null) {
      res.status(401).json({ success: false, message: 'Notificação não autorizada.' })
      return
    }

    const recebida = mensagemRecebida((req.body ?? {}) as Record<string, unknown>)
    if (!recebida) {
      success(res, null, 'Ignorado.')
      return
    }
    const { number, message } = recebida

    // So a empresa autenticada — antes eram todas as que tivessem bot ligado.
    const settings = await prisma.tenant_settings.findFirst({
      where: { tenant_id: tenantId },
      select: { bot_whatsapp_ativo: true },
    })
    if (!settings?.bot_whatsapp_ativo) {
      success(res, null, 'Bot desligado.')
      return
    }

    // Numero curto casaria com qualquer telefone que o contenha (`LIKE %1%`).
    // Abaixo de 10 digitos (DDD + numero) nao ha como identificar ninguem.
    const cleanNumber = number.startsWith('55') ? number.slice(2) : number
    if (cleanNumber.length < 10) {
      success(res, null, 'Cliente não identificado.')
      return
    }

    const clients = await prisma.$queryRaw<Array<ClientRow>>`
      SELECT c.id, c.nome, c.telefone, c.status FROM clients c
      WHERE c.tenant_id = ${tenantId} AND (
        REPLACE(REPLACE(REPLACE(REPLACE(c.telefone, '(', ''), ')', ''), '-', ''), ' ', '') LIKE ${'%' + cleanNumber + '%'}
        OR REPLACE(REPLACE(REPLACE(REPLACE(c.telefone, '(', ''), ')', ''), '-', ''), ' ', '') LIKE ${'%' + number + '%'}
      )
      LIMIT 1
    `
    const client = clients[0]
    if (!client) {
      success(res, null, 'Cliente não identificado.')
      return
    }

    const msgLower = message.trim().toLowerCase()
    const resposta = await processCommand(msgLower, client, tenantId)
    if (resposta) {
      await prisma.$transaction([
        prisma.whatsapp_queue.create({
          data: {
            tenant_id: tenantId,
            numero: number,
            cliente_nome: client.nome,
            texto: resposta,
            status: 'pendente',
            created_at: new Date(),
          },
        }),
        prisma.whatsapp_history.create({
          data: {
            tenant_id: tenantId,
            numero: number,
            direcao: 'recebida',
            mensagem: message,
            created_at: new Date(),
          },
        }),
      ])
    }
    success(res, null, 'Processado.')
  } catch (e) { next(e) }
})

// ============================================================
// PROTECTED ROUTER (admin) - config do bot
// ============================================================

export const botRouter = Router()
botRouter.use('/bot', requireAuth, requireTenant, requireProfile('admin'))

function tid(req: { auth?: { tenantId: number | null } }): number {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return req.auth.tenantId
}

botRouter.get('/bot/config', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const config = await prisma.tenant_settings.findFirst({
      where: { tenant_id: BigInt(tenantId) },
      select: {
        bot_whatsapp_ativo: true,
        texto_bot_whatsapp: true,
        hora_inicio_disparo: true,
        hora_fim_disparo: true,
      },
    })
    // O endereco que a empresa cadastra no provedor de WhatsApp. O token em si
    // nunca volta por aqui: e cadastrado (e trocado) pela API de integracoes
    // (`api_secret` da integracao `whatsapp`).
    const webhook = {
      webhook_url: urlPublica(`/api/bot/webhook/${tenantId}`),
      webhook_token_cadastrado: !!(await tokenDoWebhookDoBot(BigInt(tenantId))),
    }
    success(res, {
      ...(config ?? {
        bot_whatsapp_ativo: 0,
        texto_bot_whatsapp: null,
        hora_inicio_disparo: '08:00',
        hora_fim_disparo: '20:00',
      }),
      ...webhook,
    })
  } catch (e) { next(e) }
})

const updateConfigSchema = z.object({
  bot_whatsapp_ativo: z.union([z.boolean(), z.coerce.number().int().min(0).max(1)]).optional(),
  texto_bot_whatsapp: z.string().optional().nullable(),
  hora_inicio_disparo: z.string().max(5).optional().nullable(),
  hora_fim_disparo: z.string().max(5).optional().nullable(),
})
botRouter.put('/bot/config', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const tid_bn = BigInt(tenantId)

    const existing = await prisma.tenant_settings.findFirst({
      where: { tenant_id: tid_bn }, select: { id: true },
    })
    if (!existing) {
      await prisma.tenant_settings.create({
        data: { tenant_id: tid_bn, created_at: new Date(), updated_at: new Date() },
      })
    }

    const input = updateConfigSchema.parse(req.body ?? {})
    const data: Record<string, unknown> = { updated_at: new Date() }
    if (input.bot_whatsapp_ativo !== undefined) {
      data.bot_whatsapp_ativo = input.bot_whatsapp_ativo === true || input.bot_whatsapp_ativo === 1 ? 1 : 0
    }
    if ('texto_bot_whatsapp' in input) data.texto_bot_whatsapp = input.texto_bot_whatsapp ?? null
    if ('hora_inicio_disparo' in input) data.hora_inicio_disparo = input.hora_inicio_disparo ?? null
    if ('hora_fim_disparo' in input) data.hora_fim_disparo = input.hora_fim_disparo ?? null

    if (Object.keys(data).length === 1) throw errors.unprocessable('Nenhum campo para atualizar.')

    await prisma.tenant_settings.updateMany({
      where: { tenant_id: tid_bn }, data,
    })
    success(res, null, 'Configuração do bot atualizada.')
  } catch (e) { next(e) }
})
