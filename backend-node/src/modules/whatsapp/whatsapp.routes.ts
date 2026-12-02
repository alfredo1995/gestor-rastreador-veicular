import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../../config/database.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'
import { paginationSchema } from '../../utils/pagination.js'
import { success, paginated, errors } from '../../core/response.js'
import type { ClienteDeWhatsApp } from '../../services/whatsapp/provedor.js'
import { WhatsAppService } from '../../services/whatsapp/whatsapp-service.js'
import { servicoDeWhatsAppDoTenant } from '../../workers/fila-whatsapp.js'
import { massaMulticanalSchema, dispararPorCanais } from './comunicacao.massa.js'
import { anotarNaTrilha } from '../../middleware/trilha-de-auditoria.js'

export const whatsappRouter = Router()
whatsappRouter.use('/whatsapp', requireAuth, requireTenant, requireProfile('admin'))

function tid(req: { auth?: { tenantId: number | null } }): number {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return req.auth.tenantId
}

// A montagem do cliente mora no worker da fila: as duas copias que existiam
// aqui e la divergiriam no primeiro campo novo de integracao.
const getService = (tenantId: number): Promise<ClienteDeWhatsApp | null> =>
  servicoDeWhatsAppDoTenant(BigInt(tenantId))

whatsappRouter.get('/whatsapp/status', async (req, res, next) => {
  try {
    const svc = await getService(tid(req))
    if (!svc) {
      success(res, { connected: false, provedor: null, message: 'WhatsApp não configurado.' })
      return
    }
    // `connected` aqui sempre significou "ha configuracao", nunca "a sessao
    // esta de pe" — nenhuma chamada de rede acontece nesta rota. O campo
    // `status_conexao_disponivel` existe para a tela nao prometer mais do que
    // o provedor entrega: no ZapMax nao ha endpoint de estado, entao so a
    // primeira mensagem enviada prova que a conexao serve.
    success(res, {
      connected: true,
      provedor: svc.provedor,
      status_conexao_disponivel: svc.suporta('status_conexao'),
      qrcode_disponivel: svc.suporta('qrcode'),
      message: 'Configuração encontrada.',
    })
  } catch (e) { next(e) }
})

/**
 * POST /whatsapp/massa — previa por padrao, dispara so com `confirmar: true`.
 *
 * A previa e o produto principal desta rota: manda para a base inteira e nao
 * tem desfazer. Ver whatsapp.massa.ts para as quatro decisoes.
 */
whatsappRouter.post('/whatsapp/massa', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const usuarioId = (req as { auth?: { userId?: number } }).auth?.userId ?? 0
    // Desde 26/09/2026 o disparo escolhe o CANAL — WhatsApp, SMS, e-mail, ou
    // varios. Ver comunicacao.massa.ts. Sem `canais`, vale WhatsApp, como antes.
    const entrada = massaMulticanalSchema.parse(req.body ?? {})
    const r = await dispararPorCanais(tenantId, usuarioId, entrada)
    const resumo = r.canais.map((c) => `${c.canal} ${r.confirmado ? c.enviados : c.destinatarios}`).join(', ')

    // A trilha ve so a requisicao, e as duas chamadas desta rota sao a MESMA
    // requisicao: previa e disparo de verdade so diferem por `confirmar`.
    // Sem esta anotacao, o dia em que alguem perguntar "quem mandou mensagem
    // para a base inteira" a trilha responderia "alguem chamou /whatsapp/massa"
    // — sem dizer se saiu mensagem, por qual canal e para quantos.
    anotarNaTrilha(req, {
      resumo: r.confirmado
        ? `${resumo} — publico "${entrada.publico}"`
        : `apenas previa (${resumo}), nada enviado`,
    })

    success(
      res, r,
      r.confirmado
        ? `Disparo confirmado: ${resumo}.`
        : `Previa: ${resumo}. Nada foi enviado.`
    )
  } catch (e) { next(e) }
})

whatsappRouter.get('/whatsapp/qrcode', async (req, res, next) => {
  try {
    const svc = await getService(tid(req))
    if (!svc) throw errors.unprocessable('WhatsApp não configurado para este tenant.')
    // Provedor sem QR nao recebe uma URL chutada: a documentacao do ZapMax
    // expoe um endpoint so, e inventar `/qrcode` responderia 404 — que a tela
    // leria como "provedor fora do ar" em vez de "nao existe isso aqui".
    if (!svc.suporta('qrcode') || !(svc instanceof WhatsAppService)) {
      throw errors.unprocessable(
        `O provedor "${svc.provedor}" não tem QR Code: a conexao e feita no painel dele, ` +
        `e aqui so se cadastra o token. Não ha o que ler nesta tela.`
      )
    }
    // O nome da sessao entra no CAMINHO da URL do provedor
    // (`/api/<sessao>/start-session`). Sem restringir, `..` e `/` alcancavam
    // outros caminhos do servidor WPPConnect da empresa com o token dela.
    const session = String(req.query.instance ?? 'default')
    if (!/^[\w-]{1,64}$/.test(session)) throw errors.unprocessable('Nome de instancia inválido.')
    const result = await svc.getQrCode(session)
    success(res, result)
  } catch (e) { next(e) }
})

const sendSchema = z.object({
  numero: z.string().min(1),
  mensagem: z.string().min(1),
  cliente_nome: z.string().optional().nullable(),
})
whatsappRouter.post('/whatsapp/send', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const svc = await getService(tenantId)
    if (!svc) throw errors.unprocessable('WhatsApp não configurado.')

    const input = sendSchema.parse(req.body)
    const result = await svc.sendText(input.numero, input.mensagem)

    await prisma.whatsapp_queue.create({
      data: {
        tenant_id: BigInt(tenantId),
        numero: input.numero,
        cliente_nome: input.cliente_nome ?? null,
        texto: input.mensagem,
        status: 'enviado',
        enviado_em: new Date(),
        created_at: new Date(),
      },
    })
    success(res, result, 'Mensagem enviada.')
  } catch (e) { next(e) }
})

const sendMediaSchema = z.object({
  numero: z.string().min(1),
  /**
   * O nome mentia e continua mentindo por compatibilidade: nunca foi URL, e
   * sempre o arquivo em base64 — com ou sem o prefixo `data:<mime>;base64,`.
   * Renomear quebraria quem ja chama a rota.
   */
  media_url: z.string().min(1),
  caption: z.string().optional().nullable(),
  nome_arquivo: z.string().optional().nullable(),
  mime_type: z.string().optional().nullable(),
})

/** Separa o base64 do prefixo `data:` quando ele vem junto. */
function lerBase64(entrada: string): { conteudo: Buffer; mimeType: string | null } {
  const casa = /^data:([^;,]+);base64,(.*)$/s.exec(entrada.trim())
  if (casa) return { conteudo: Buffer.from(casa[2] ?? '', 'base64'), mimeType: casa[1] ?? null }
  return { conteudo: Buffer.from(entrada.trim(), 'base64'), mimeType: null }
}

whatsappRouter.post('/whatsapp/send-media', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const svc = await getService(tenantId)
    if (!svc) throw errors.unprocessable('WhatsApp não configurado.')

    const input = sendMediaSchema.parse(req.body)
    const { conteudo, mimeType } = lerBase64(input.media_url)
    // Base64 invalido nao lanca no Node: `Buffer.from` descarta o que nao
    // reconhece e devolve um buffer vazio. Sem esta guarda o envio saia com
    // zero byte e o provedor responderia 200.
    if (conteudo.length === 0) throw errors.unprocessable('Conteudo da midia vazio ou base64 inválido.')

    const result = await svc.enviarMidia(input.numero, {
      conteudo,
      nomeArquivo: input.nome_arquivo || 'arquivo',
      mimeType: input.mime_type || mimeType || 'application/octet-stream',
      legenda: input.caption ?? undefined,
    })
    success(res, result, 'Midia enviada.')
  } catch (e) { next(e) }
})

const historySchema = paginationSchema.extend({
  page: z.coerce.number().int().min(1).default(1),
  // A familia, e nao o status cru: a fila grava 'enviado' e 'enviada',
  // 'erro' e 'falha' para a mesma coisa, e quem procura nao sabe qual das
  // duas grafias caiu na linha dele.
  situacao: z.enum(['enviado', 'pendente', 'falha', 'cancelado']).optional(),
})

/**
 * As grafias de cada situacao, numa tabela so.
 *
 * A fila nasceu com 'enviado' e em algum momento passou a gravar 'enviada';
 * o mesmo vale para 'erro'/'falha' e 'cancelado'/'desistida'. Filtrar por uma
 * delas devolvia metade das linhas, sem erro nenhum — e o contador diria 3
 * falhas numa tela com 7.
 */
const GRAFIAS_DA_SITUACAO: Record<string, string[]> = {
  enviado: ['enviado', 'enviada'],
  pendente: ['pendente'],
  falha: ['erro', 'falha'],
  cancelado: ['cancelado', 'desistida'],
}

whatsappRouter.get('/whatsapp/history', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const params = historySchema.parse(req.query)
    const perPage = 20
    const where = {
      tenant_id: BigInt(tenantId),
      ...(params.situacao ? { status: { in: GRAFIAS_DA_SITUACAO[params.situacao] } } : {}),
    }

    const [[total, items], porStatus] = await Promise.all([
      prisma.$transaction([
        prisma.whatsapp_queue.count({ where }),
        prisma.whatsapp_queue.findMany({
          where,
          orderBy: { created_at: 'desc' },
          skip: (params.page - 1) * perPage,
          take: perPage,
        }),
      ]),
      // A contagem olha a fila INTEIRA, e nao a pagina: contador que conta a
      // pagina de 20 responde "2 falhas" numa fila com 30 e parece resposta.
      prisma.whatsapp_queue.groupBy({
        by: ['status'],
        where: { tenant_id: BigInt(tenantId) },
        _count: { _all: true },
        orderBy: { status: 'asc' },
      }),
    ])

    const counts: Record<string, number> = { todos: 0, enviado: 0, pendente: 0, falha: 0, cancelado: 0 }
    for (const linha of porStatus) {
      const qtd = linha._count._all ?? 0
      counts.todos = (counts.todos ?? 0) + qtd
      const familia = Object.keys(GRAFIAS_DA_SITUACAO)
        .find((f) => GRAFIAS_DA_SITUACAO[f]!.includes(String(linha.status ?? '')))
      if (familia) counts[familia] = (counts[familia] ?? 0) + qtd
    }

    paginated(res, items, total, params.page, perPage, { counts })
  } catch (e) { next(e) }
})
