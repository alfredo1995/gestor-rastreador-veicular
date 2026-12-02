/**
 * Nota fiscal de servico (NFS-e) — rotas da empresa.
 *
 * A regra de quem pode emitir vive em services/fiscal/nfse-service.ts; aqui
 * ficam validacao de entrada, escopo por tenant e leitura do historico.
 *
 * Toda recusa sai como 422 com `motivo` legivel por maquina (`sem_contrato`,
 * `franquia_esgotada`, ...) alem da mensagem: a tela precisa distinguir "voce
 * nao contratou" de "acabou a franquia" para oferecer a acao certa, e nao dá
 * para fazer isso lendo texto.
 */

import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../../config/database.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'
import { success, paginated, errors } from '../../core/response.js'
import { exigirFaturaDoTenant, exigirClienteDoTenant } from '../../core/vinculos.js'
import { servicoAsaas } from '../../services/billing/asaas-gateway.js'
import {
  avaliar, emitir, sincronizar, cancelar, autorizar, usoDoPeriodo, periodoAtual,
  provedorDe, NOME_PROVEDOR,
} from '../../services/fiscal/nfse-service.js'
import { carregarConfigCapture, testarCredencial } from '../../services/fiscal/captureservices-gateway.js'

export const fiscalRouter = Router()
fiscalRouter.use('/fiscal', requireAuth, requireTenant, requireProfile('admin', 'financeiro'))

function tid(req: { auth?: { tenantId: number | null } }): bigint {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return BigInt(req.auth.tenantId)
}

const aliquota = z.coerce.number().min(0).max(100)

const configSchema = z.object({
  /** Por onde a nota sai. Trocar afeta so as PROXIMAS notas: as antigas
   *  guardam o provedor que as emitiu e continuam sendo consultadas nele. */
  provider: z.enum(['asaas', 'captureservices']).optional(),
  municipal_service_id: z.string().max(60).optional().nullable(),
  municipal_service_code: z.string().max(60).optional().nullable(),
  municipal_service_name: z.string().max(255).optional().nullable(),
  descricao_servico: z.string().max(2000).optional().nullable(),
  aliquota_iss: aliquota.optional(),
  iss_retido: z.coerce.boolean().optional(),
  deducoes: z.coerce.number().min(0).optional(),
  observacoes: z.string().max(2000).optional().nullable(),
  dias_para_emitir: z.coerce.number().int().min(0).max(90).optional(),

  // CaptureServices: prestador e tributos vao em cada emissao.
  inscricao_municipal: z.string().max(30).optional().nullable(),
  tributacao_rps: z.string().max(10).optional(),
  aliquota_pis: aliquota.optional(),
  aliquota_cofins: aliquota.optional(),
  aliquota_csll: aliquota.optional(),
  aliquota_ir: aliquota.optional(),
  aliquota_ibs: aliquota.optional(),
  aliquota_cbs: aliquota.optional(),
  layout_2026: z.coerce.boolean().optional(),
  email_notificacao: z.string().email().max(255).optional().nullable().or(z.literal('')),
})

const emitirSchema = z.object({
  invoice_id: z.coerce.number().int().positive().optional(),
  client_id: z.coerce.number().int().positive().optional(),
  valor: z.coerce.number().positive().optional(),
  descricao_servico: z.string().max(2000).optional(),
  observacoes: z.string().max(2000).optional(),
}).refine((d) => d.invoice_id || d.client_id, {
  message: 'Informe invoice_id (nota da fatura) ou client_id (nota avulsa).',
})

const cancelarSchema = z.object({
  motivo: z.string().min(3).max(500),
})

// ────────────────────────────────────────────────────────────
// Situacao do servico
// ────────────────────────────────────────────────────────────

// GET /fiscal/status — contratou? quanto ja usou? esta configurado?
fiscalRouter.get('/fiscal/status', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const a = await avaliar(tenantId)
    const config = await prisma.fiscal_settings.findUnique({ where: { tenant_id: tenantId } })
    const provedor = provedorDe(config?.provider)

    // "Pronto" e ter credencial utilizavel do provedor ESCOLHIDO. Checar o
    // Asaas de quem emite pelo CaptureServices diria a coisa errada na tela.
    const provedorPronto = provedor === 'captureservices'
      ? (await carregarConfigCapture(tenantId)) !== null
      : (await servicoAsaas(tenantId)) !== null

    const incluidas = a.pacote?.notas_incluidas ?? 0
    success(res, {
      contratado: Boolean(a.contrato),
      pode_emitir: a.pode,
      motivo: a.motivo ?? null,
      mensagem: a.mensagem ?? null,
      contrato: a.contrato ?? null,
      pacote: a.pacote ?? null,
      periodo: periodoAtual(),
      uso: a.uso,
      restantes: Math.max(0, incluidas - a.uso),
      proxima_excedente: a.proximaExcedente,
      configurado: Boolean(config?.municipal_service_name && (config?.municipal_service_id || config?.municipal_service_code)),
      provedor,
      provedor_nome: NOME_PROVEDOR[provedor],
      provedor_pronto: provedorPronto,
    })
  } catch (e) { next(e) }
})

// ────────────────────────────────────────────────────────────
// Dados fiscais da empresa
// ────────────────────────────────────────────────────────────

fiscalRouter.get('/fiscal/config', async (req, res, next) => {
  try {
    const config = await prisma.fiscal_settings.findUnique({ where: { tenant_id: tid(req) } })
    success(res, config ?? null)
  } catch (e) { next(e) }
})

fiscalRouter.put('/fiscal/config', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const p = configSchema.parse(req.body)
    const agora = new Date()

    const dados = {
      ...(p.provider !== undefined ? { provider: p.provider } : {}),
      municipal_service_id: p.municipal_service_id ?? null,
      municipal_service_code: p.municipal_service_code ?? null,
      municipal_service_name: p.municipal_service_name ?? null,
      descricao_servico: p.descricao_servico ?? null,
      ...(p.aliquota_iss !== undefined ? { aliquota_iss: p.aliquota_iss } : {}),
      ...(p.iss_retido !== undefined ? { iss_retido: p.iss_retido ? 1 : 0 } : {}),
      ...(p.deducoes !== undefined ? { deducoes: p.deducoes } : {}),
      observacoes: p.observacoes ?? null,
      ...(p.dias_para_emitir !== undefined ? { dias_para_emitir: p.dias_para_emitir } : {}),
      inscricao_municipal: p.inscricao_municipal ?? null,
      ...(p.tributacao_rps !== undefined ? { tributacao_rps: p.tributacao_rps.trim() || 'T' } : {}),
      ...(p.aliquota_pis !== undefined ? { aliquota_pis: p.aliquota_pis } : {}),
      ...(p.aliquota_cofins !== undefined ? { aliquota_cofins: p.aliquota_cofins } : {}),
      ...(p.aliquota_csll !== undefined ? { aliquota_csll: p.aliquota_csll } : {}),
      ...(p.aliquota_ir !== undefined ? { aliquota_ir: p.aliquota_ir } : {}),
      ...(p.aliquota_ibs !== undefined ? { aliquota_ibs: p.aliquota_ibs } : {}),
      ...(p.aliquota_cbs !== undefined ? { aliquota_cbs: p.aliquota_cbs } : {}),
      ...(p.layout_2026 !== undefined ? { layout_2026: p.layout_2026 ? 1 : 0 } : {}),
      email_notificacao: p.email_notificacao || null,
      updated_at: agora,
    }

    const config = await prisma.fiscal_settings.upsert({
      where: { tenant_id: tenantId },
      update: dados,
      create: { tenant_id: tenantId, provider: p.provider ?? 'asaas', ...dados, created_at: agora },
    })
    success(res, config, 'Dados fiscais salvos.')
  } catch (e) { next(e) }
})

/**
 * Testa a credencial do provedor escolhido sem emitir nada.
 *
 * Existe porque a alternativa e descobrir que a senha do portal esta errada
 * durante uma emissao — que ja gravou linha em fiscal_notes e ja assustou
 * alguem. Aqui a falha e barata.
 */
fiscalRouter.post('/fiscal/provedor/testar', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const config = await prisma.fiscal_settings.findUnique({ where: { tenant_id: tenantId } })
    const provedor = provedorDe(config?.provider)

    if (provedor === 'asaas') {
      const asaas = await servicoAsaas(tenantId)
      success(res, {
        provedor,
        ok: asaas !== null,
        mensagem: asaas ? 'Credencial Asaas carregada.' : 'Integração Asaas não configurada.',
      })
      return
    }

    // O CNPJ do emitente sai do CADASTRO da empresa desde 14/09/2026: o
    // `fiscal_contracts` que ficava aqui esta vazio desde a migracao da v6.5.0,
    // entao este teste mandava SEMPRE `null` e nunca identificava a equipe no
    // CaptureServices. Ver `nfse-service.contratoVigente`.
    const empresa = await prisma.tenants.findUnique({
      where: { id: tenantId },
      select: { cnpj: true },
    })

    const r = await testarCredencial(tenantId, empresa?.cnpj ?? null)
    success(res, { provedor, ok: r.ok, mensagem: r.mensagem, team_id: r.team_id ?? null })
  } catch (e) { next(e) }
})

/**
 * Servicos publicados pela prefeitura do emitente. Lista vazia nao e erro: e a
 * resposta que manda preencher o codigo do servico a mao.
 *
 * So o Asaas publica esse catalogo. No CaptureServices o codigo do servico e
 * digitado conforme a tabela da prefeitura do emitente.
 */
fiscalRouter.get('/fiscal/servicos-municipais', async (req, res, next) => {
  try {
    const asaas = await servicoAsaas(tid(req))
    if (!asaas) throw errors.unprocessable('Integração Asaas não configurada.')

    const busca = typeof req.query.busca === 'string' ? req.query.busca : ''
    const r = await asaas.municipalServices(busca)
    if (!r.success) throw errors.unprocessable(r.error ?? `HTTP ${r.http_code}`)

    const lista = Array.isArray(r.data?.data) ? r.data.data : []
    success(res, {
      servicos: lista,
      total: lista.length,
      mensagem: lista.length ? null : 'A prefeitura deste CNPJ não pública lista de serviços: use o código do serviço.',
    })
  } catch (e) { next(e) }
})

// ────────────────────────────────────────────────────────────
// Notas
// ────────────────────────────────────────────────────────────

fiscalRouter.get('/fiscal/notas', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const page = Math.max(1, Number(req.query.page ?? 1))
    const perPage = Math.min(100, Math.max(1, Number(req.query.per_page ?? 20)))
    const status = typeof req.query.status === 'string' ? req.query.status : undefined
    const periodo = typeof req.query.periodo === 'string' ? req.query.periodo : undefined

    const where = {
      tenant_id: tenantId,
      ...(status ? { status } : {}),
      ...(periodo ? { periodo } : {}),
    }

    const [total, notas] = await Promise.all([
      prisma.fiscal_notes.count({ where }),
      prisma.fiscal_notes.findMany({
        where, orderBy: { id: 'desc' }, skip: (page - 1) * perPage, take: perPage,
      }),
    ])

    paginated(res, notas, total, page, perPage)
  } catch (e) { next(e) }
})

fiscalRouter.post('/fiscal/notas', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const p = emitirSchema.parse(req.body)
    // Fatura e cliente vem do corpo. A emissao ja falhava com ids alheios, mas
    // DEPOIS de gravar a nota com eles; recusar aqui nao deixa a linha nascer.
    await exigirFaturaDoTenant(p.invoice_id, tenantId)
    await exigirClienteDoTenant(p.client_id, tenantId)

    const r = await emitir({
      tenantId,
      invoiceId: p.invoice_id ? BigInt(p.invoice_id) : null,
      clientId: p.client_id ? BigInt(p.client_id) : null,
      ...(p.valor !== undefined ? { valor: p.valor } : {}),
      ...(p.descricao_servico ? { descricaoServico: p.descricao_servico } : {}),
      ...(p.observacoes ? { observacoes: p.observacoes } : {}),
    })

    if (!r.emitida) {
      // 422 e nao 500: a recusa e uma resposta legitima do negocio, e o cliente
      // precisa do `motivo` para saber se oferece "contratar" ou "trocar pacote".
      res.status(422).json({
        success: false,
        message: r.mensagem ?? 'Não foi possível emitir a nota.',
        motivo: r.motivo ?? null,
        nota_id: r.notaId ? String(r.notaId) : null,
      })
      return
    }

    const nota = await prisma.fiscal_notes.findUnique({ where: { id: r.notaId! } })
    success(res, nota, r.excedente
      ? 'Nota solicitada. ATENÇÃO: passou da franquia e entra como excedente.'
      : 'Nota solicitada.')
  } catch (e) { next(e) }
})

fiscalRouter.get('/fiscal/notas/:id', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const id = BigInt(req.params.id ?? '0')
    const nota = await prisma.fiscal_notes.findFirst({ where: { id, tenant_id: tenantId } })
    if (!nota) throw errors.notFound('Nota não encontrada.')

    // Reler no provedor a cada consulta mantem numero e PDF em dia mesmo se o
    // webhook nao chegar — webhook se perde em deploy e troca de URL.
    if (req.query.sincronizar !== 'false') await sincronizar(tenantId, id)

    success(res, await prisma.fiscal_notes.findUnique({ where: { id } }))
  } catch (e) { next(e) }
})

fiscalRouter.post('/fiscal/notas/:id/autorizar', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const r = await autorizar(tenantId, BigInt(req.params.id ?? '0'))
    if (!r.autorizada) throw errors.unprocessable(r.mensagem ?? 'Não foi possível autorizar.')
    success(res, { status: r.status }, 'Emissão antecipada.')
  } catch (e) { next(e) }
})

fiscalRouter.post('/fiscal/notas/:id/cancelar', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const { motivo } = cancelarSchema.parse(req.body)
    const r = await cancelar(tenantId, BigInt(req.params.id ?? '0'), motivo)
    if (!r.cancelada) throw errors.unprocessable(r.mensagem ?? 'Não foi possível cancelar.')
    success(res, { status: r.status }, 'Cancelamento solicitado.')
  } catch (e) { next(e) }
})

// GET /fiscal/consumo — quanto foi usado por mes, para conferir a fatura do pacote
fiscalRouter.get('/fiscal/consumo', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const periodo = typeof req.query.periodo === 'string' ? req.query.periodo : periodoAtual()

    const [total, excedentes, erros] = await Promise.all([
      usoDoPeriodo(tenantId, periodo),
      prisma.fiscal_notes.count({ where: { tenant_id: tenantId, periodo, excedente: 1 } }),
      prisma.fiscal_notes.count({ where: { tenant_id: tenantId, periodo, status: 'ERROR' } }),
    ])

    const a = await avaliar(tenantId)
    const incluidas = a.pacote?.notas_incluidas ?? 0
    const valorExcedente = a.pacote?.valor_excedente ?? null

    success(res, {
      periodo,
      pacote: a.pacote?.nome ?? null,
      incluidas,
      emitidas: total,
      excedentes,
      // Erros nao consomem franquia: a prefeitura recusou, nota nenhuma saiu.
      erros,
      valor_excedente_unitario: valorExcedente,
      valor_excedente_total: valorExcedente === null ? null : Number((excedentes * valorExcedente).toFixed(2)),
    })
  } catch (e) { next(e) }
})
