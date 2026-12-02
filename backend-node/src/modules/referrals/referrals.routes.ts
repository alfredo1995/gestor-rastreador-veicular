// Programa de Indicacao (Referrals).
//
// Fluxo:
//   1. Cliente recebe seu codigo (clients.referral_code) - admin pode
//      consultar pra cada cliente.
//   2. Cliente compartilha o link `<APP_URL>/portal/indique/<code>`
//   3. Lead potencial preenche dados na landing -> POST /portal/referrals/by-code/:code
//      cria registro em client_leads com origem='indicacao' E em
//      referrals com indicador_client_id, codigo_usado, status=pendente.
//   4. Admin acompanha funil em /referrals (lista + KPIs).
//   5. Quando lead vira ganho (lead.estagio='ganho') OR lead.client_id
//      e setado, admin aplica recompensa via POST /referrals/:id/credit.

import { Router } from 'express'
import { z } from 'zod'
import { motivoDeTelefoneInvalido } from '../../core/telefone.js'
import { prisma, sql, empty } from '../../config/database.js'
import { escopoDoVendedor } from '../../core/escopo-do-dono.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'
import { success, errors } from '../../core/response.js'
import { mesesAtras } from '../../core/dates.js'
import { limitarRotaPublica, LIMITES } from '../../middleware/public-rate-limit.js'
import { linkDeIndicacao } from '../../core/url-publica.js'
import { baseDoTenant } from '../../core/dominio-do-tenant.js'

// Router publico - landing page do indicado
export const referralsPublicRouter = Router()
referralsPublicRouter.use('/portal/indique', limitarRotaPublica(LIMITES.indicacao))

referralsPublicRouter.get('/portal/indique/:code', async (req, res, next) => {
  try {
    const code = String(req.params.code ?? '').trim().toUpperCase()
    if (!code) throw errors.badRequest('Código inválido.')
    const indicador = await prisma.clients.findFirst({
      where: { referral_code: code, status: 'ativo' },
      select: { id: true, nome: true, tenant_id: true },
    })
    if (!indicador) throw errors.notFound('Código não encontrado.')
    // Pega nome do tenant pra branding
    const tenant = await prisma.tenants.findUnique({
      where: { id: indicador.tenant_id },
      select: { empresa_nome: true, logo_url: true },
    })
    success(res, {
      codigo: code,
      indicador_nome: indicador.nome,
      tenant_nome: tenant?.empresa_nome ?? 'RASTOR',
      tenant_logo_url: tenant?.logo_url ?? null,
    })
  } catch (e) { next(e) }
})

const submitSchema = z.object({
  nome: z.string().min(1).max(255),
  /*
   * O telefone E a indicacao: sem numero que disca, o lead que nasce aqui nao
   * alcanca ninguem — e quem indicou nao fica sabendo. Recusa as duas formas
   * impossiveis (celular sem o nono digito e onze digitos sem 9 na terceira
   * casa); fixo e vazio passam. Ver `core/telefone.ts`.
   */
  telefone: z
    .string()
    .max(20)
    .optional()
    .nullable()
    .superRefine((v, ctx) => {
      const motivo = motivoDeTelefoneInvalido(v)
      if (motivo) ctx.addIssue({ code: z.ZodIssueCode.custom, message: motivo })
    }),
  email: z.string().max(255).optional().nullable(),
  cidade: z.string().max(100).optional().nullable(),
  veiculo_modelo: z.string().max(100).optional().nullable(),
  observacao: z.string().optional().nullable(),
})

referralsPublicRouter.post('/portal/indique/:code', async (req, res, next) => {
  try {
    const code = String(req.params.code ?? '').trim().toUpperCase()
    const input = submitSchema.parse(req.body)
    const indicador = await prisma.clients.findFirst({
      where: { referral_code: code, status: 'ativo' },
      select: { id: true, tenant_id: true, vendedor_id: true },
    })
    if (!indicador) throw errors.notFound('Código não encontrado.')

    // Cria lead
    const lead = await prisma.client_leads.create({
      data: {
        tenant_id: indicador.tenant_id,
        nome: input.nome,
        telefone: input.telefone ?? null,
        whatsapp: input.telefone ?? null,
        email: input.email ?? null,
        cidade: input.cidade ?? null,
        veiculo_modelo: input.veiculo_modelo ?? null,
        observacao: input.observacao ?? null,
        origem: 'indicacao',
        estagio: 'novo',
        status: 'novo',
        vendedor_id: indicador.vendedor_id ?? null,
        created_at: new Date(),
        updated_at: new Date(),
      },
    })

    // Cria referral
    const ref = await prisma.referrals.create({
      data: {
        tenant_id: indicador.tenant_id,
        indicador_client_id: indicador.id,
        indicado_lead_id: lead.id,
        codigo_usado: code,
        status: 'pendente',
        recompensa_valor: 0,
        recompensa_aplicada: 0,
        data_indicacao: new Date(),
        created_at: new Date(),
        updated_at: new Date(),
      },
    })

    success(res, { referral_id: Number(ref.id), lead_id: Number(lead.id) }, 'Obrigado pela indicação!', 201)
  } catch (e) { next(e) }
})

// ============================================================
// Router admin
// ============================================================
export const referralsRouter = Router()
referralsRouter.use('/referrals', requireAuth, requireTenant, requireProfile('admin', 'supervisor', 'vendedor'))

/**
 * As indicacoes do vendedor: as que envolvem um cliente ou um lead DELE —
 * quem indicou e cliente da carteira dele, ou o indicado caiu no funil dele.
 * Ver `core/escopo-do-dono.ts`. Espera o apelido `r` para `referrals`.
 */
function soDoVendedor(req: Parameters<typeof escopoDoVendedor>[0]) {
  const e = escopoDoVendedor(req)
  if (!e.restrito || e.dono === null) return empty
  return sql`AND (
    EXISTS (SELECT 1 FROM clients cv WHERE cv.id = r.indicador_client_id AND cv.tenant_id = r.tenant_id AND cv.vendedor_id = ${e.dono})
    OR EXISTS (SELECT 1 FROM client_leads lv WHERE lv.id = r.indicado_lead_id AND lv.tenant_id = r.tenant_id AND lv.vendedor_id = ${e.dono})
  )`
}

// GET /referrals/stats
referralsRouter.get('/referrals/stats', async (req, res, next) => {
  try {
    const tenantId = BigInt(req.auth?.tenantId ?? 0)
    if (!tenantId) throw errors.forbidden('Tenant não definido.')
    const meses = z.coerce.number().int().min(1).max(24).default(3).safeParse(req.query.meses)
    const m = meses.success ? meses.data : 3
    const doVendedor = soDoVendedor(req)

    const [agg, top] = await Promise.all([
      prisma.$queryRaw<Array<{
        total: bigint; pendentes: bigint; convertidas: bigint;
        canceladas: bigint; recompensa_total: unknown; recompensa_paga: unknown;
      }>>`
        SELECT COUNT(*) AS total,
               SUM(CASE WHEN status = 'pendente'   THEN 1 ELSE 0 END) AS pendentes,
               SUM(CASE WHEN status = 'convertido' THEN 1 ELSE 0 END) AS convertidas,
               SUM(CASE WHEN status = 'cancelado'  THEN 1 ELSE 0 END) AS canceladas,
               COALESCE(SUM(recompensa_valor), 0) AS recompensa_total,
               COALESCE(SUM(CASE WHEN recompensa_aplicada = 1 THEN recompensa_valor ELSE 0 END), 0) AS recompensa_paga
        FROM referrals r
        WHERE r.tenant_id = ${tenantId}
          AND r.created_at >= ${mesesAtras(m)}
          ${doVendedor}
      `,
      prisma.$queryRaw<Array<{
        indicador_client_id: bigint; indicador_nome: string | null;
        qtd: bigint; convertidas: bigint;
      }>>`
        SELECT r.indicador_client_id, c.nome AS indicador_nome,
               COUNT(*) AS qtd,
               SUM(CASE WHEN r.status = 'convertido' THEN 1 ELSE 0 END) AS convertidas
        FROM referrals r
        LEFT JOIN clients c ON c.id = r.indicador_client_id AND c.tenant_id = r.tenant_id
        WHERE r.tenant_id = ${tenantId}
          AND r.created_at >= ${mesesAtras(m)}
          ${doVendedor}
        GROUP BY r.indicador_client_id, c.nome
        ORDER BY qtd DESC
        LIMIT 10
      `,
    ])

    const a = agg[0]
    const total = Number(a?.total ?? 0)
    const convertidas = Number(a?.convertidas ?? 0)
    const conversaoPct = total > 0 ? Math.round((convertidas / total) * 1000) / 10 : 0

    success(res, {
      meses: m,
      total,
      pendentes: Number(a?.pendentes ?? 0),
      convertidas,
      canceladas: Number(a?.canceladas ?? 0),
      conversao_pct: conversaoPct,
      recompensa_total: Number(a?.recompensa_total ?? 0),
      recompensa_paga: Number(a?.recompensa_paga ?? 0),
      top_indicadores: top.map((t) => ({
        client_id: Number(t.indicador_client_id),
        nome: t.indicador_nome,
        qtd: Number(t.qtd),
        convertidas: Number(t.convertidas),
      })),
    })
  } catch (e) { next(e) }
})

// GET /referrals - lista
referralsRouter.get('/referrals', async (req, res, next) => {
  try {
    const tenantId = BigInt(req.auth?.tenantId ?? 0)
    if (!tenantId) throw errors.forbidden('Tenant não definido.')

    const items = await prisma.$queryRaw<Array<{
      id: bigint; codigo_usado: string; status: string;
      recompensa_valor: unknown; recompensa_aplicada: number;
      data_indicacao: Date | null; data_conversao: Date | null;
      indicador_client_id: bigint | null;
      indicador_nome: string | null; indicado_nome: string | null;
      indicador_cpf_cnpj: string | null;
      lead_estagio: string | null;
    }>>`
      SELECT r.id, r.codigo_usado, r.status, r.recompensa_valor, r.recompensa_aplicada,
             r.data_indicacao, r.data_conversao,
             -- Quem indicou vai junto pela ID, e nao so pelo nome: e com ela que
             -- a tela copia o link DAQUELE indicador no proprio cartao, pela
             -- rota /referrals/code/:client_id. Sem isso o link so existia na
             -- lista de "top indicadores", entao quem indicou uma vez so nao
             -- tinha como receber o proprio link de volta.
             r.indicador_client_id,
             c.nome AS indicador_nome,
             -- O documento decide o AVATAR do cartao: 14 digitos e empresa
             -- (predio), 11 e pessoa fisica. Medido em 05/10/2026, dos
             -- indicadores 7 sao CNPJ e 6 sao CPF — um icone fixo erraria
             -- quase metade deles. Ver utils/pessoaOuEmpresa.js no painel.
             -- (Sem crase: ela fecharia o template literal do JavaScript.)
             c.cpf_cnpj AS indicador_cpf_cnpj,
             l.nome AS indicado_nome,
             l.estagio AS lead_estagio
      FROM referrals r
      LEFT JOIN clients c ON c.id = r.indicador_client_id AND c.tenant_id = r.tenant_id
      LEFT JOIN client_leads l ON l.id = r.indicado_lead_id AND l.tenant_id = r.tenant_id
      WHERE r.tenant_id = ${tenantId}
        ${soDoVendedor(req)}
      ORDER BY r.data_indicacao DESC
      LIMIT 200
    `
    success(res, items)
  } catch (e) { next(e) }
})

// POST /referrals/:id/credit { valor }
const creditSchema = z.object({
  valor: z.union([z.number(), z.string()]),
  observacao: z.string().optional().nullable(),
})
// Creditar recompensa e ato FINANCEIRO: so admin. O router libera tambem
// supervisor e vendedor para acompanhar indicacoes, e ate 16/09/2026 o vendedor
// creditava qualquer valor em qualquer indicacao da empresa.
referralsRouter.post('/referrals/:id/credit', requireProfile('admin'), async (req, res, next) => {
  try {
    const id = BigInt(Number(req.params.id))
    const tenantId = BigInt(req.auth?.tenantId ?? 0)
    if (!tenantId) throw errors.forbidden('Tenant não definido.')
    const input = creditSchema.parse(req.body)
    const exists = await prisma.referrals.findFirst({ where: { id, tenant_id: tenantId }, select: { id: true } })
    if (!exists) throw errors.notFound('Indicação não encontrada.')
    const updated = await prisma.referrals.update({
      where: { id },
      data: {
        recompensa_valor: Number(input.valor),
        recompensa_aplicada: 1,
        observacao: input.observacao ?? undefined,
        status: 'convertido',
        data_conversao: new Date(),
        updated_at: new Date(),
      },
    })
    success(res, updated, 'Recompensa creditada.')
  } catch (e) { next(e) }
})

// PUT /referrals/:id  -> atualiza status manualmente
const updateSchema = z.object({
  status: z.enum(['pendente', 'qualificado', 'convertido', 'cancelado']).optional(),
  observacao: z.string().optional().nullable(),
})
referralsRouter.put('/referrals/:id', async (req, res, next) => {
  try {
    const id = BigInt(Number(req.params.id))
    const tenantId = BigInt(req.auth?.tenantId ?? 0)
    if (!tenantId) throw errors.forbidden('Tenant não definido.')
    const input = updateSchema.parse(req.body)
    // A mesma pergunta da lista: o vendedor so altera indicacao que ele ve.
    const visivel = await prisma.$queryRaw<Array<{ id: bigint }>>`
      SELECT r.id FROM referrals r WHERE r.id = ${id} AND r.tenant_id = ${tenantId} ${soDoVendedor(req)}
    `
    if (!visivel.length) throw errors.notFound('Indicação não encontrada.')
    const data: Record<string, unknown> = { updated_at: new Date() }
    if (input.status) data.status = input.status
    if (input.observacao != null) data.observacao = input.observacao
    if (input.status === 'convertido' && !data.data_conversao) data.data_conversao = new Date()
    const updated = await prisma.referrals.update({ where: { id }, data })
    success(res, updated, 'Indicação atualizada.')
  } catch (e) { next(e) }
})

// GET /referrals/code/:client_id - retorna codigo do cliente
referralsRouter.get('/referrals/code/:client_id', async (req, res, next) => {
  try {
    const tenantId = BigInt(req.auth?.tenantId ?? 0)
    const clientId = BigInt(Number(req.params.client_id))
    if (!tenantId) throw errors.forbidden('Tenant não definido.')
    // O link de indicacao e do cliente da carteira DELE.
    const e = escopoDoVendedor(req)
    const c = await prisma.clients.findFirst({
      where: { id: clientId, tenant_id: tenantId, ...(e.restrito && e.dono !== null ? { vendedor_id: e.dono } : {}) },
      select: { id: true, nome: true, referral_code: true },
    })
    if (!c) throw errors.notFound('Cliente não encontrado.')
    success(res, {
      client_id: Number(c.id),
      nome: c.nome,
      referral_code: c.referral_code,
      link: c.referral_code ? linkDeIndicacao(c.referral_code, await baseDoTenant(tenantId)) : null,
    })
  } catch (e) { next(e) }
})
