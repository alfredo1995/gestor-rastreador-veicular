import { Router } from 'express'
import { z } from 'zod'
import type { Prisma } from '@prisma/client'
import { prisma } from '../../config/database.js'
import { TraccarClientFactory } from '../../services/tracking/traccar-client-factory.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'
import { success, errors } from '../../core/response.js'
import { maybeEncrypt, maybeDecrypt } from '../../core/crypto.js'
import { env } from '../../config/env.js'
import { WhatsAppService } from '../../services/whatsapp/whatsapp-service.js'
import { clienteDoProvedor, sessaoDaIntegracao, provedorDaIntegracao } from '../../services/whatsapp/provedor.js'
import { descreverFalha } from '../../services/http-client.js'
import { TraccarService } from '../../services/tracking/traccar-service.js'
import { AsaasService } from '../../services/billing/asaas-service.js'
import { auth, CAPTURE_ENDPOINT_PADRAO } from '../../services/fiscal/captureservices-client.js'
import { SmsService, SMS_BASE_URL_PADRAO } from '../../services/sms/sms-service.js'
import { verificarSmtp, configDaPlataforma } from '../../services/email/email-service.js'

export const integrationsRouter = Router()
integrationsRouter.use('/integrations', requireAuth, requireTenant, requireProfile('admin'))

const ENCRYPTED_FIELDS = ['api_key', 'api_secret', 'senha', 'token'] as const
const ALLOWED = ['url', 'api_key', 'api_secret', 'usuario', 'senha', 'token', 'session_id', 'config_extra', 'status'] as const

function tid(req: { auth?: { tenantId: number | null } }): number {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return req.auth.tenantId
}

function encryptFields(data: Record<string, unknown>): Record<string, unknown> {
  const out = { ...data }
  for (const f of ENCRYPTED_FIELDS) {
    if (f in out && out[f] != null && out[f] !== '') {
      out[f] = maybeEncrypt(String(out[f]), env.APP_KEY)
    }
  }
  return out
}

const SAFE_SELECT = {
  id: true, tenant_id: true, tipo: true, url: true, usuario: true,
  session_id: true, config_extra: true, status: true,
  created_at: true, updated_at: true,
}

/** O mesmo, mais os segredos — so para decidir `completa`, nunca para devolver. */
const SELECT_COM_SEGREDO = { ...SAFE_SELECT, api_key: true, token: true, senha: true }

/**
 * A integracao esta usavel, ou so parece estar?
 *
 * ─── O caso que motivou ───────────────────────────────────────────────
 * `SAFE_SELECT` esconde os segredos, e com razao. So que sobrava para a tela
 * apenas `status`: uma linha `ativo` sem credencial e uma linha `ativo`
 * funcionando chegavam IDENTICAS, e as duas viravam "configurado".
 *
 * A prova de que isso engana veio de um jeito constrangedor, em 24/08/2026.
 * Auditando producao, olhei a coluna `token` da unica integracao cadastrada,
 * vi que estava vazia e conclui que a empresa tinha um WhatsApp ativo e
 * inerte. **Estava errado**: o token daquela linha mora em `api_key`, que e o
 * outro campo que `clienteDoProvedor` aceita, e a integracao funciona. Eu
 * tinha lido metade do criterio.
 *
 * E exatamente o que a tela fazia — decidir por um pedaco da regra — so que a
 * tela nao tem como conferir no banco. Por isso o criterio passou a viver
 * AQUI, ao lado de quem monta o cliente, em vez de ser reinventado em cada
 * lugar que precisa da resposta.
 *
 * Devolve `null` — e nao `false` — para tipo que este arquivo nao modela.
 * Chutar "incompleta" para um tipo desconhecido poria um alerta vermelho numa
 * integracao que talvez esteja perfeita, e alerta que ninguem pode resolver e
 * alerta que ninguem le.
 *
 * `falta` lista NOMES de campo. Nunca valores: esta rota existe justamente
 * para nao devolver segredo.
 */
interface LinhaParaDiagnostico {
  tipo: string
  url: string | null
  usuario: string | null
  api_key: string | null
  token: string | null
  senha: string | null
  config_extra: string | null
}

const preenchido = (v: string | null) => Boolean((v ?? '').trim())

function faltaNoWhatsapp(linha: LinhaParaDiagnostico): string[] {
  const falta: string[] = []
  // O segredo pode estar em qualquer um dos dois campos — mesmo criterio de
  // `clienteDoProvedor`, que aceita `api_key` ou `token`.
  if (!preenchido(linha.api_key) && !preenchido(linha.token)) falta.push('token')
  // E espelha o resto dele: no ZapMax a URL e fixa e nao se preenche.
  if (provedorDaIntegracao(linha.config_extra) === 'wppconnect' && !preenchido(linha.url)) falta.push('url')
  return falta
}

function faltaNoSmtp(linha: LinhaParaDiagnostico): string[] {
  const falta: string[] = []
  if (!preenchido(linha.url)) falta.push('servidor')
  if (!preenchido(linha.usuario)) falta.push('usuario')
  if (!preenchido(linha.senha)) falta.push('senha')
  return falta
}

export function diagnosticarIntegracao(linha: LinhaParaDiagnostico): { completa: boolean | null; falta: string[] } {
  const porTipo: Record<string, (l: LinhaParaDiagnostico) => string[]> = {
    whatsapp: faltaNoWhatsapp,
    smtp: faltaNoSmtp,
  }
  const regra = porTipo[linha.tipo]
  if (!regra) return { completa: null, falta: [] }
  const falta = regra(linha)
  return { completa: falta.length === 0, falta }
}

const storeSchema = z.object({
  tipo: z.string().min(1),
  url: z.string().optional().nullable(),
  api_key: z.string().optional().nullable(),
  api_secret: z.string().optional().nullable(),
  usuario: z.string().optional().nullable(),
  senha: z.string().optional().nullable(),
  token: z.string().optional().nullable(),
  session_id: z.string().optional().nullable(),
  config_extra: z.union([z.string(), z.record(z.unknown())]).optional().nullable(),
  status: z.string().optional().nullable(),
})

integrationsRouter.get('/integrations', async (req, res, next) => {
  try {
    const items = await prisma.tenant_integrations.findMany({
      where: { tenant_id: BigInt(tid(req)) },
      orderBy: { tipo: 'asc' },
      select: SELECT_COM_SEGREDO,
    })
    // Os segredos entram na consulta e NAO saem na resposta: servem so para
    // decidir `completa`. Desestruturar aqui e o que garante isso — devolver
    // `item` inteiro por descuido vazaria api_key, token e senha.
    const saida = items.map(({ api_key, token, senha, ...resto }) => ({
      ...resto,
      ...diagnosticarIntegracao({ ...resto, api_key, token, senha }),
    }))
    success(res, saida)
  } catch (e) { next(e) }
})

integrationsRouter.get('/integrations/stats', async (req, res, next) => {
  try {
    const tenantId = BigInt(tid(req))
    const [emailCount, smsCount, whatsappCount] = await prisma.$transaction([
      prisma.notifications.count({ where: { tenant_id: tenantId, canal: 'email' } }),
      prisma.notifications.count({ where: { tenant_id: tenantId, canal: 'sms' } }),
      prisma.whatsapp_history.count({ where: { tenant_id: tenantId } }),
    ])
    /**
     * O servidor de e-mail da PLATAFORMA, que vale para quem nao cadastrou o
     * proprio (ver services/email/email-service.ts).
     *
     * Vai junto de `stats` porque a tela ja busca isto — e sem o dado o cartao
     * de SMTP diria "nao configurado" para uma empresa cujo e-mail FUNCIONA.
     * Seria o mesmo defeito que este projeto ja corrigiu duas vezes: a tela
     * mostrando o galho do fallback e a pessoa concluindo que esta quebrado.
     *
     * So o remetente sai na resposta. Host, usuario e senha do servidor da
     * plataforma nao sao assunto da empresa cliente.
     */
    const daPlataforma = configDaPlataforma()
    success(res, {
      email_enviados: emailCount,
      sms_enviados: smsCount,
      whatsapp_enviados: whatsappCount,
      smtp_plataforma: {
        ativo: daPlataforma !== null,
        remetente: daPlataforma?.from ?? null,
      },
    })
  } catch (e) { next(e) }
})

integrationsRouter.post('/integrations', async (req, res, next) => {
  try {
    const tenantId = BigInt(tid(req))
    const input = storeSchema.parse(req.body)

    const existing = await prisma.tenant_integrations.findFirst({
      where: { tenant_id: tenantId, tipo: input.tipo }, select: { id: true },
    })

    const config_extra = typeof input.config_extra === 'object' && input.config_extra !== null
      ? JSON.stringify(input.config_extra)
      : (typeof input.config_extra === 'string' ? input.config_extra : null)

    const dataRaw: Record<string, unknown> = {
      url: input.url ?? null,
      api_key: input.api_key ?? null,
      api_secret: input.api_secret ?? null,
      usuario: input.usuario ?? null,
      senha: input.senha ?? null,
      token: input.token ?? null,
      session_id: input.session_id ?? null,
      config_extra,
      status: input.status ?? 'ativo',
    }
    const data = encryptFields(dataRaw)

    if (existing) {
      const filtered: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(data)) if (v !== null) filtered[k] = v
      filtered.updated_at = new Date()

      await prisma.tenant_integrations.update({ where: { id: existing.id }, data: filtered as Prisma.tenant_integrationsUncheckedUpdateInput })
      TraccarClientFactory.invalidar(tenantId)
      const item = await prisma.tenant_integrations.findUnique({ where: { id: existing.id }, select: SAFE_SELECT })
      success(res, item, 'Integração atualizada.')
    } else {
      const created = await prisma.tenant_integrations.create({
        data: {
          tenant_id: tenantId,
          tipo: input.tipo,
          ...data,
          created_at: new Date(),
          updated_at: new Date(),
        } as Prisma.tenant_integrationsUncheckedCreateInput,
      })
      const item = await prisma.tenant_integrations.findUnique({ where: { id: created.id }, select: SAFE_SELECT })
      success(res, item, 'Integração criada.', 201)
    }
  } catch (e) { next(e) }
})

integrationsRouter.get('/integrations/:id', async (req, res, next) => {
  try {
    // SAFE_SELECT: sem ele a rota devolvia `api_key`, `api_secret`, `senha` e
    // `token`. Cifrados para o que foi gravado depois da v5.5.3 — mas as
    // linhas legadas estao em texto puro, e `maybeDecrypt` as deixa passar.
    const item = await prisma.tenant_integrations.findFirst({
      where: { id: BigInt(Number(req.params.id)), tenant_id: BigInt(tid(req)) },
      select: SAFE_SELECT,
    })
    if (!item) throw errors.notFound('Integração não encontrada.')
    success(res, item)
  } catch (e) { next(e) }
})

const updateSchema = z.object(
  Object.fromEntries(ALLOWED.map((f) => [f, z.unknown().optional()])) as Record<string, z.ZodType<unknown>>
)

integrationsRouter.put('/integrations/:id', async (req, res, next) => {
  try {
    const tenantId = BigInt(tid(req))
    const id = BigInt(Number(req.params.id))
    const exists = await prisma.tenant_integrations.findFirst({ where: { id, tenant_id: tenantId }, select: { id: true } })
    if (!exists) throw errors.notFound('Integração não encontrada.')

    const input = updateSchema.parse(req.body ?? {})
    const data: Record<string, unknown> = {}
    for (const f of ALLOWED) {
      if (f in input && input[f] !== undefined) data[f] = input[f] as unknown
    }
    if (data.config_extra && typeof data.config_extra === 'object') {
      data.config_extra = JSON.stringify(data.config_extra)
    }
    const encrypted = encryptFields(data)
    encrypted.updated_at = new Date()

    await prisma.tenant_integrations.update({ where: { id }, data: encrypted as Prisma.tenant_integrationsUncheckedUpdateInput })
    TraccarClientFactory.invalidar(tenantId)
    const item = await prisma.tenant_integrations.findUnique({ where: { id }, select: SAFE_SELECT })
    success(res, item, 'Integração atualizada.')
  } catch (e) { next(e) }
})

integrationsRouter.delete('/integrations/:id', async (req, res, next) => {
  try {
    const tenantId = BigInt(tid(req))
    const id = BigInt(Number(req.params.id))
    const exists = await prisma.tenant_integrations.findFirst({ where: { id, tenant_id: tenantId }, select: { id: true } })
    if (!exists) throw errors.notFound('Integração não encontrada.')
    await prisma.tenant_integrations.delete({ where: { id } })
    success(res, null, 'Integração removida.')
  } catch (e) { next(e) }
})

/**
 * O TESTE DE CONEXAO, UM TIPO POR FUNCAO.
 *
 * Isto era um `switch` de 105 linhas dentro do proprio handler, com
 * complexidade ciclomatica 49 — a maior do projeto em 18/09/2026, contra um
 * teto de 10. Cada tipo novo de integracao acrescentava ramos ao mesmo corpo,
 * e ler o caso do Asaas obrigava a atravessar o do WhatsApp.
 *
 * O comportamento NAO mudou: cada ramo ja produzia o mesmo par
 * `{ success, message }` e saia com `break`. Cada um virou funcao com nome, e
 * o `switch` virou a tabela `TESTES`. Acrescentar provedor agora e escrever
 * uma funcao e uma linha na tabela, sem tocar no que ja funciona.
 */
interface ResultadoDoTeste {
  success: boolean
  message: string
}

type IntegracaoGravada = NonNullable<
  Awaited<ReturnType<typeof prisma.tenant_integrations.findFirst>>
>

interface ContextoDoTeste {
  integration: IntegracaoGravada
  /** `api_key` ja decifrada — varios provedores a usam com nomes diferentes. */
  apiKey: string
  tenantId: bigint
  corpo: Record<string, unknown>
}

function textoDoCorpo(corpo: Record<string, unknown>, campo: string): string {
  const v = corpo[campo]
  return typeof v === 'string' ? v.trim() : ''
}

async function testarWhatsApp(ctx: ContextoDoTeste): Promise<ResultadoDoTeste> {
  const cliente = clienteDoProvedor(ctx.integration)
  if (!cliente) {
    return {
      success: false,
      message: 'Integração incompleta: falta o token (e a URL, no caso do WPPConnect).',
    }
  }

  if (cliente.suporta('qrcode') && cliente instanceof WhatsAppService) {
    const session = sessaoDaIntegracao(ctx.integration.session_id, ctx.integration.config_extra)
    const r = await cliente.getQrCode(session)
    // Antes o resultado era `true` fixo: a resposta do provedor era descartada
    // e a tela dizia "Conexao WhatsApp OK" mesmo com URL errada ou token
    // vencido. `httpRequest` nao lanca em HTTP 4xx/5xx — devolve
    // `success: false` —, entao o `await` sozinho nunca reprovava nada. Teste
    // que sempre passa e pior que teste nenhum.
    return {
      success: r.success,
      message: r.success
        ? `Conexao WhatsApp OK (${cliente.provedor}, sessao "${session}").`
        : `Falha no WhatsApp: ${descreverFalha(r)}`,
    }
  }

  // ZapMax e afins: a documentacao expoe so o endpoint de envio, entao nao ha
  // como provar a credencial sem mandar uma mensagem. Pedimos o numero em vez
  // de fingir um "OK" que nao foi verificado.
  const destino = textoDoCorpo(ctx.corpo, 'numero')
  if (!destino) {
    return {
      success: false,
      message:
        `O provedor "${cliente.provedor}" nao tem endpoint de status: a unica prova e enviar. ` +
        `Reenvie o teste com {"numero":"5585999998888"} para receber uma mensagem de verificacao.`,
    }
  }

  const r = await cliente.sendText(destino, 'RASTOR: mensagem de teste da integracao de WhatsApp.')
  return {
    success: r.success,
    message: r.success
      ? `Mensagem de teste aceita pelo ${cliente.provedor}. Confira o aparelho ${destino}.`
      : `Falha no ${cliente.provedor}: ${descreverFalha(r)}`,
  }
}

/**
 * Ate 24/08/2026 nao havia teste de SMTP: cadastrar servidor de e-mail caia no
 * "teste nao implementado". A empresa preenchia host, usuario e senha e **nao
 * tinha como saber** se funcionava — descobria dias depois, quando uma fatura
 * nao chegou.
 *
 * O destino e opcional de proposito; ver `verificarSmtp`.
 */
async function testarSmtp(ctx: ContextoDoTeste): Promise<ResultadoDoTeste> {
  const destino = textoDoCorpo(ctx.corpo, 'email')
  const r = await verificarSmtp(ctx.tenantId, destino || undefined)
  return { success: r.success, message: r.message }
}

/** Excecao: testa ESTA linha (nao usa a Factory, que devolve a config ativa). */
async function testarTraccar(ctx: ContextoDoTeste): Promise<ResultadoDoTeste> {
  const version = ctx.integration.tipo.replace('traccar_', '') as 'v4' | 'v5' | 'v6'
  const v: 'v5' | 'v6' = version === 'v5' ? 'v5' : 'v6'
  const tr = new TraccarService(ctx.integration.url ?? '', ctx.apiKey, v)
  await tr.getPositions([])
  return { success: true, message: 'Conexao Traccar OK.' }
}

async function testarSms(ctx: ContextoDoTeste): Promise<ResultadoDoTeste> {
  // O token pode estar em `api_key` ou em `token` — os dois campos existem no
  // formulario e o gateway aceita um Bearer so.
  const bearer = ctx.apiKey || maybeDecrypt(ctx.integration.token ?? '', env.APP_KEY)
  const sms = new SmsService(bearer, (ctx.integration.url ?? '').trim() || SMS_BASE_URL_PADRAO)
  const saldo = await sms.balance()
  return {
    success: saldo.success,
    message: saldo.success
      ? `Conexao SMS OK. Creditos: ${saldo.credits ?? '-'}`
      : 'Falha no gateway de SMS: ' + (saldo.error ?? 'erro desconhecido'),
  }
}

/**
 * Antes o teste consultava a cobranca 'test': o Asaas responde 404 para ela
 * mesmo com credencial valida, e o 404 nao distingue "chave certa" de "chave
 * errada". O saldo responde 200 so quando a credencial e boa, e ainda diz
 * quanto ha na conta.
 */
async function testarAsaas(ctx: ContextoDoTeste): Promise<ResultadoDoTeste> {
  const a = new AsaasService(ctx.apiKey, (ctx.integration.url ?? '').trim())
  const saldo = await a.balance()
  return {
    success: saldo.success,
    message: saldo.success
      ? `Conexao Asaas OK (${a.sandbox ? 'sandbox' : 'producao'}). Saldo: ${saldo.data?.balance ?? '-'}`
      : 'Falha no Asaas: ' + (saldo.error ?? 'erro desconhecido'),
  }
}

/**
 * Autentica de verdade (Auth), sem emitir nada: a resposta do login e a unica
 * prova barata de que usuario e senha do portal servem.
 */
async function testarCaptureServices(ctx: ContextoDoTeste): Promise<ResultadoDoTeste> {
  const usuario = maybeDecrypt(ctx.integration.usuario ?? '', env.APP_KEY).trim()
  const senha = maybeDecrypt(ctx.integration.senha ?? '', env.APP_KEY).trim()
  if (!usuario || !senha) {
    return { success: false, message: 'Informe usuário e senha do portal CaptureServices.' }
  }

  const r = await auth({
    endpoint: (ctx.integration.url ?? '').trim() || CAPTURE_ENDPOINT_PADRAO,
    usuario, senha, verifyTls: true, timeoutSec: 30,
  })
  const ok = r.ok && Boolean(r.texto.trim())
  return {
    success: ok,
    message: ok
      ? 'Conexao CaptureServices OK (chave de acesso obtida).'
      : 'Falha no CaptureServices: ' + (r.erro ?? 'sem chave de acesso no retorno'),
  }
}

/** Tipo de integracao -> como se prova que ela funciona. */
const TESTES: Record<string, (ctx: ContextoDoTeste) => Promise<ResultadoDoTeste>> = {
  whatsapp: testarWhatsApp,
  smtp: testarSmtp,
  traccar_v4: testarTraccar,
  traccar_v5: testarTraccar,
  traccar_v6: testarTraccar,
  sms: testarSms,
  asaas: testarAsaas,
  captureservices: testarCaptureServices,
}

integrationsRouter.post('/integrations/:id/test', async (req, res, next) => {
  try {
    const tenantId = BigInt(tid(req))
    const id = BigInt(Number(req.params.id))
    const integration = await prisma.tenant_integrations.findFirst({ where: { id, tenant_id: tenantId } })
    if (!integration) throw errors.notFound('Integração não encontrada.')

    const testar = TESTES[integration.tipo]
    if (!testar) {
      success(res, {
        tipo: integration.tipo,
        success: false,
        message: 'Teste não implementado para tipo: ' + integration.tipo,
      })
      return
    }

    // O catch vira MENSAGEM, e nao 500: quem clicou em "Testar" quer saber o
    // que o provedor respondeu, e um erro de rede aqui e resposta legitima do
    // teste, nao falha do RASTOR.
    let resultado: ResultadoDoTeste
    try {
      resultado = await testar({
        integration,
        apiKey: maybeDecrypt(integration.api_key ?? '', env.APP_KEY),
        tenantId,
        corpo: (req.body ?? {}) as Record<string, unknown>,
      })
    } catch (err) {
      resultado = {
        success: false,
        message: 'Erro: ' + (err instanceof Error ? err.message : String(err)),
      }
    }

    success(res, { tipo: integration.tipo, ...resultado })
  } catch (e) { next(e) }
})
