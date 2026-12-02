// NPS pos-OS - rotas publicas (resposta do cliente sem auth) +
// rotas admin (gestao + KPIs).
//
// Trigger: quando POST /agenda/os/:id/finish concluir uma OS, o
// modulo agenda chama enqueueNpsForOS(...) (export deste arquivo)
// que cria registro em nps_responses + enfileira WhatsApp.

import { Router } from 'express'
import { z } from 'zod'
import crypto from 'node:crypto'
import { prisma } from '../../config/database.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'
import { success, errors } from '../../core/response.js'
import { mesesAtras } from '../../core/dates.js'
import { limitarRotaPublica, LIMITES } from '../../middleware/public-rate-limit.js'
import { linkDoNps } from '../../core/url-publica.js'
import { baseDoTenant } from '../../core/dominio-do-tenant.js'

// Router publico (sem auth) - cliente clica no link e responde
export const npsPublicRouter = Router()
npsPublicRouter.use('/portal/nps', limitarRotaPublica(LIMITES.pesquisaNps))

// GET /nps/:token  retorna info do envio (nome, OS, contexto)
npsPublicRouter.get('/portal/nps/:token', async (req, res, next) => {
  try {
    const token = String(req.params.token ?? '').trim()
    if (!token || token.length < 16) throw errors.badRequest('Token inválido.')
    const r = await prisma.$queryRaw<Array<{
      id: bigint; tenant_id: bigint; nota: number | null; respondido_em: Date | null;
      client_nome: string | null; numero_os: string | null;
      tipo_servico: string | null; vehicle_placa: string | null;
      vehicle_tipo: string | null; vehicle_tipo_veiculo: string | null; vehicle_cor: string | null;
      tenant_nome: string | null; tenant_logo_url: string | null;
    }>>`
      SELECT n.id, n.tenant_id, n.nota, n.respondido_em,
             c.nome AS client_nome,
             so.numero_os, so.tipo_servico, v.placa AS vehicle_placa,
             v.tipo AS vehicle_tipo, v.tipo_veiculo AS vehicle_tipo_veiculo, v.cor AS vehicle_cor,
             t.empresa_nome AS tenant_nome, t.logo_url AS tenant_logo_url
      FROM nps_responses n
      LEFT JOIN clients c ON c.id = n.client_id AND c.tenant_id = n.tenant_id
      LEFT JOIN service_orders so ON so.id = n.service_order_id AND so.tenant_id = n.tenant_id
      LEFT JOIN vehicles v ON v.id = so.vehicle_id AND v.tenant_id = n.tenant_id
      LEFT JOIN tenants t ON t.id = n.tenant_id
      WHERE n.token = ${token}
      LIMIT 1
    `
    if (r.length === 0) throw errors.notFound('Pesquisa não encontrada.')
    const row = r[0]
    if (!row) throw errors.notFound('Pesquisa não encontrada.')
    success(res, {
      id: Number(row.id),
      ja_respondida: row.nota != null,
      nota: row.nota,
      respondido_em: row.respondido_em,
      client_nome: row.client_nome,
      numero_os: row.numero_os,
      tipo_servico: row.tipo_servico,
      vehicle_placa: row.vehicle_placa,
      // O cliente final ve o PROPRIO veiculo nesta pagina: o icone sai na forma
      // e na cor dele, e nao num carro generico.
      vehicle_tipo: row.vehicle_tipo,
      vehicle_tipo_veiculo: row.vehicle_tipo_veiculo,
      vehicle_cor: row.vehicle_cor,
      tenant_nome: row.tenant_nome,
      tenant_logo_url: row.tenant_logo_url,
    })
  } catch (e) { next(e) }
})

// POST /nps/:token { nota, comentario? }
const respondSchema = z.object({
  nota: z.union([z.number(), z.string()]).refine((v) => {
    const n = Number(v)
    return Number.isInteger(n) && n >= 0 && n <= 10
  }, 'Nota precisa ser inteiro 0..10'),
  comentario: z.string().optional().nullable(),
})

npsPublicRouter.post('/portal/nps/:token', async (req, res, next) => {
  try {
    const token = String(req.params.token ?? '').trim()
    const input = respondSchema.parse(req.body)
    const nps = await prisma.nps_responses.findUnique({ where: { token } })
    if (!nps) throw errors.notFound('Pesquisa não encontrada.')
    if (nps.nota != null) throw errors.unprocessable('Pesquisa já respondida.')
    // So grava se ainda nao ha nota: duas respostas simultaneas passavam pela
    // conferencia acima e a segunda sobrescrevia a primeira.
    const gravou = await prisma.nps_responses.updateMany({
      where: { token, nota: null },
      data: {
        nota: Number(input.nota),
        comentario: input.comentario ? input.comentario.slice(0, 2000) : null,
        respondido_em: new Date(),
      },
    })
    if (gravou.count !== 1) throw errors.unprocessable('Pesquisa já respondida.')
    success(res, { id: Number(nps.id), nota: Number(input.nota) }, 'Obrigado pela resposta!')
  } catch (e) { next(e) }
})

// ============================================================
// Router admin (auth)
// ============================================================
export const npsRouter = Router()
npsRouter.use('/nps', requireAuth, requireTenant, requireProfile('admin', 'supervisor', 'suporte'))

// GET /nps/stats - KPIs do NPS
npsRouter.get('/nps/stats', async (req, res, next) => {
  try {
    const tenantId = BigInt(req.auth?.tenantId ?? 0)
    if (!tenantId) throw errors.forbidden('Tenant não definido.')

    const meses = z.coerce.number().int().min(1).max(24).default(3).safeParse(req.query.meses)
    const m = meses.success ? meses.data : 3

    const [agg, dist] = await Promise.all([
      prisma.$queryRaw<Array<{
        respondidos: bigint; pendentes: bigint;
        promotores: bigint; neutros: bigint; detratores: bigint;
        nota_media: unknown;
      }>>`
        SELECT
          SUM(CASE WHEN nota IS NOT NULL THEN 1 ELSE 0 END) AS respondidos,
          SUM(CASE WHEN nota IS NULL THEN 1 ELSE 0 END) AS pendentes,
          SUM(CASE WHEN nota >= 9 THEN 1 ELSE 0 END) AS promotores,
          SUM(CASE WHEN nota IN (7,8) THEN 1 ELSE 0 END) AS neutros,
          SUM(CASE WHEN nota <= 6 AND nota IS NOT NULL THEN 1 ELSE 0 END) AS detratores,
          AVG(CASE WHEN nota IS NOT NULL THEN nota END) AS nota_media
        FROM nps_responses
        WHERE tenant_id = ${tenantId}
          AND created_at >= ${mesesAtras(m)}
      `,
      prisma.$queryRaw<Array<{ nota: number; qtd: bigint }>>`
        SELECT nota, COUNT(*) AS qtd
        FROM nps_responses
        WHERE tenant_id = ${tenantId} AND nota IS NOT NULL
          AND created_at >= ${mesesAtras(m)}
        GROUP BY nota
        ORDER BY nota
      `,
    ])

    const a = agg[0]
    const respondidos = Number(a?.respondidos ?? 0)
    const promotores = Number(a?.promotores ?? 0)
    const neutros = Number(a?.neutros ?? 0)
    const detratores = Number(a?.detratores ?? 0)
    const npsScore = respondidos > 0
      ? Math.round(((promotores - detratores) / respondidos) * 1000) / 10
      : 0

    success(res, {
      meses: m,
      respondidos,
      pendentes: Number(a?.pendentes ?? 0),
      promotores,
      neutros,
      detratores,
      nota_media: Math.round(Number(a?.nota_media ?? 0) * 10) / 10,
      nps_score: npsScore,
      distribuicao: dist.map((r) => ({ nota: Number(r.nota), qtd: Number(r.qtd) })),
    })
  } catch (e) { next(e) }
})

// GET /nps - lista respostas
npsRouter.get('/nps', async (req, res, next) => {
  try {
    const tenantId = BigInt(req.auth?.tenantId ?? 0)
    if (!tenantId) throw errors.forbidden('Tenant não definido.')
    const limit = Math.min(Number(req.query.limit ?? 100) || 100, 500)

    const items = await prisma.$queryRaw<Array<{
      id: bigint; nota: number | null; comentario: string | null;
      respondido_em: Date | null; created_at: Date | null;
      whatsapp_enviado: number;
      client_nome: string | null; numero_os: string | null;
    }>>`
      SELECT n.id, n.nota, n.comentario, n.respondido_em, n.created_at,
             n.whatsapp_enviado,
             c.nome AS client_nome,
             so.numero_os
      FROM nps_responses n
      LEFT JOIN clients c ON c.id = n.client_id AND c.tenant_id = n.tenant_id
      LEFT JOIN service_orders so ON so.id = n.service_order_id AND so.tenant_id = n.tenant_id
      WHERE n.tenant_id = ${tenantId}
      ORDER BY COALESCE(n.respondido_em, n.created_at) DESC
      LIMIT ${limit}
    `
    success(res, items)
  } catch (e) { next(e) }
})

// ============================================================
// Helper exportado: criar NPS + enfileirar WhatsApp ao concluir OS
// ============================================================

/**
 * Enfileira a pesquisa uma vez so por OS.
 *
 * A checagem de "ja existe" vivia solta dentro da rota da agenda. Quando a
 * conclusao da OS passou a ter um caminho unico, dois chamadores precisariam
 * repetir a mesma guarda — e o segundo esqueceria. Concluir uma OS duas vezes
 * (reabrir e fechar de novo) mandaria duas pesquisas ao mesmo cliente sobre o
 * mesmo servico.
 */
export async function enfileirarNpsSeAusente(
  tenantId: bigint,
  serviceOrderId: bigint
): Promise<void> {
  const existente = await prisma.nps_responses.findFirst({
    where: { tenant_id: tenantId, service_order_id: serviceOrderId },
    select: { id: true },
  })
  if (existente) return
  await enqueueNpsForOS(tenantId, serviceOrderId)
}

export async function enqueueNpsForOS(
  tenantId: bigint,
  serviceOrderId: bigint
): Promise<{ id: number; token: string } | null> {
  // Pega dados do cliente
  const so = await prisma.$queryRaw<Array<{
    id: bigint; client_id: bigint | null;
    client_nome: string | null;
    client_telefone: string | null;
    client_whatsapp: string | null;
    numero_os: string | null;
  }>>`
    SELECT so.id, so.client_id, so.numero_os,
           c.nome AS client_nome,
           c.telefone AS client_telefone,
           c.whatsapp AS client_whatsapp
    FROM service_orders so
    LEFT JOIN clients c ON c.id = so.client_id AND c.tenant_id = so.tenant_id
    WHERE so.id = ${serviceOrderId} AND so.tenant_id = ${tenantId}
    LIMIT 1
  `
  if (so.length === 0 || !so[0]) return null
  const row = so[0]
  if (!row.client_id) return null

  const token = crypto.randomBytes(24).toString('hex')

  const created = await prisma.nps_responses.create({
    data: {
      tenant_id: tenantId,
      client_id: row.client_id,
      service_order_id: serviceOrderId,
      token,
      whatsapp_enviado: 0,
      created_at: new Date(),
    },
  })

  // Enfileira WhatsApp se tiver telefone
  const numero = (row.client_whatsapp ?? row.client_telefone ?? '').replace(/\D/g, '')
  if (numero) {
    const link = linkDoNps(token, await baseDoTenant(tenantId))
    const texto = `Olá ${row.client_nome ?? ''}! Gostaríamos da sua opinião sobre nosso atendimento da ${row.numero_os ? `OS ${row.numero_os}` : 'última visita técnica'}. De 0 a 10, quanto você nos recomendaria? Avalie em: ${link}`
    await prisma.whatsapp_queue.create({
      data: {
        tenant_id: tenantId,
        numero,
        cliente_nome: row.client_nome ?? null,
        texto,
        status: 'pendente',
        created_at: new Date(),
      },
    })
    await prisma.nps_responses.update({
      where: { id: created.id },
      data: { whatsapp_enviado: 1 },
    })
  }

  return { id: Number(created.id), token }
}
