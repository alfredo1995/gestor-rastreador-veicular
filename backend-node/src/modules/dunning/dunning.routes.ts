// Regua de Cobranca (Dunning) - configuracao + execucao + log.
//
// Modelo:
//   dunning_rules      = N reguas por tenant; uma marcada is_default=1
//   dunning_steps      = passos da regua (ordem, dias_offset, canal, acao,
//                        mensagem com variaveis)
//   dunning_executions = log de cada acao executada por invoice
//
// Worker: GET/POST /dunning/run percorre invoices pendentes do tenant,
// calcula dias_offset relativo ao vencimento, e para cada passo cuja
// "janela" foi atingida e ainda nao foi executado pra essa invoice,
// registra em dunning_executions com status=simulado (sem disparo real
// pra evitar custo). Plug-in real (WhatsApp, email) e proxima iteracao.

import { Router } from 'express'
import { z } from 'zod'
import { prisma, sql } from '../../config/database.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'
import { success, errors } from '../../core/response.js'
import { runWorker } from './dunning.worker.js'
import { exigirReguaDoTenant } from '../../core/vinculos.js'
import { blockClientDevices } from './dunning.bloqueio.js'
import { inicioDoMes, hojeComoDia } from '../../core/dates.js'

export const dunningRouter = Router()
dunningRouter.use('/dunning', requireAuth, requireTenant, requireProfile('admin', 'financeiro'))

const CANAL = z.enum(['whatsapp', 'email', 'sms', 'sistema'])
const ACAO = z.enum(['notificar', 'bloquear', 'desbloquear', 'cancelar'])

function tid(req: { auth?: { tenantId: number | null } }): number {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return req.auth.tenantId
}

// ============================================================
// RULES
// ============================================================

dunningRouter.get('/dunning/rules', async (req, res, next) => {
  try {
    const tenantId = BigInt(tid(req))
    const rules = await prisma.dunning_rules.findMany({
      where: { tenant_id: tenantId },
      orderBy: [{ is_default: 'desc' }, { id: 'asc' }],
    })
    success(res, rules)
  } catch (e) { next(e) }
})

const ruleSchema = z.object({
  nome: z.string().min(1).max(100),
  descricao: z.string().max(255).optional().nullable(),
  ativo: z.union([z.number(), z.boolean()]).optional(),
  is_default: z.union([z.number(), z.boolean()]).optional(),
})

dunningRouter.post('/dunning/rules', async (req, res, next) => {
  try {
    const input = ruleSchema.parse(req.body)
    const tenantId = BigInt(tid(req))
    const rule = await prisma.dunning_rules.create({
      data: {
        tenant_id: tenantId,
        nome: input.nome,
        descricao: input.descricao ?? null,
        /**
         * A REGUA NASCE DESLIGADA.
         *
         * O padrao era `?? 1` — criada, ela ja entraria na rodada diaria das
         * 09:00, com `dry_run: false`, e a PRIMEIRA execucao alcanca todo o
         * passivo de uma vez: quem tem fatura vencida ha meses recebe a
         * sequencia inteira de cobranca no mesmo dia, antes de alguem ter lido
         * um texto sequer.
         *
         * `seed-regua.mjs` ja nascia com `ativo = 0`, por decisao de
         * 25/08/2026 registrada no cabecalho dele. Eram duas portas para o
         * mesmo objeto com padroes opostos — e a perigosa era a da API. Ela
         * nunca cobrou o preco porque **nenhuma tela a chamava**; a tela de
         * Regua so sabia listar. Isso muda agora, e por isso o padrao muda
         * junto.
         *
         * Ligar continua sendo um ato explicito, no botao "Ligar regua".
         */
        ativo: Number(input.ativo ?? 0) ? 1 : 0,
        is_default: Number(input.is_default ?? 0) ? 1 : 0,
        created_at: new Date(),
        updated_at: new Date(),
      },
    })
    success(res, rule, 'Regua criada — DESLIGADA. Confira os passos antes de liga-la.', 201)
  } catch (e) { next(e) }
})

dunningRouter.put('/dunning/rules/:id', async (req, res, next) => {
  try {
    const id = BigInt(Number(req.params.id))
    const tenantId = BigInt(tid(req))
    const exists = await prisma.dunning_rules.findFirst({ where: { id, tenant_id: tenantId }, select: { id: true } })
    if (!exists) throw errors.notFound('Regua não encontrada.')
    const input = ruleSchema.partial().parse(req.body ?? {})
    const data: Record<string, unknown> = { updated_at: new Date() }
    if ('nome' in input) data.nome = input.nome
    if ('descricao' in input) data.descricao = input.descricao
    if ('ativo' in input) data.ativo = Number(input.ativo ?? 1) ? 1 : 0
    if ('is_default' in input) data.is_default = Number(input.is_default ?? 0) ? 1 : 0
    const rule = await prisma.dunning_rules.update({ where: { id }, data })
    success(res, rule, 'Regua atualizada.')
  } catch (e) { next(e) }
})

dunningRouter.delete('/dunning/rules/:id', async (req, res, next) => {
  try {
    const id = BigInt(Number(req.params.id))
    const tenantId = BigInt(tid(req))
    const removidos = await prisma.dunning_rules.deleteMany({ where: { id, tenant_id: tenantId } })
    // 404 quando nada foi apagado: id inexistente OU de outra empresa, com a
    // mesma resposta. Antes devolvia 200 "removido" sem ter removido nada.
    if (removidos.count === 0) throw errors.notFound('Registro não encontrado.')
    success(res, null, 'Regua removida.')
  } catch (e) { next(e) }
})

// ============================================================
// STEPS
// ============================================================

dunningRouter.get('/dunning/rules/:id/steps', async (req, res, next) => {
  try {
    const ruleId = BigInt(Number(req.params.id))
    const tenantId = BigInt(tid(req))
    const steps = await prisma.dunning_steps.findMany({
      where: { tenant_id: tenantId, dunning_rule_id: ruleId },
      orderBy: { ordem: 'asc' },
    })
    success(res, steps)
  } catch (e) { next(e) }
})

const stepSchema = z.object({
  dunning_rule_id: z.union([z.number(), z.string()]),
  ordem: z.union([z.number(), z.string()]).optional(),
  dias_offset: z.union([z.number(), z.string()]),
  canal: CANAL.optional(),
  acao: ACAO.optional(),
  assunto: z.string().max(255).optional().nullable(),
  mensagem: z.string().optional().nullable(),
  ativo: z.union([z.number(), z.boolean()]).optional(),
})

dunningRouter.post('/dunning/steps', async (req, res, next) => {
  try {
    const input = stepSchema.parse(req.body)
    const tenantId = BigInt(tid(req))
    const ruleId = BigInt(Number(input.dunning_rule_id))
    // A regua vem do corpo: sem conferir, o passo nascia pendurado na regua de
    // outra empresa (revisao multi-tenant de 16/09/2026).
    await exigirReguaDoTenant(ruleId, tenantId)
    const step = await prisma.dunning_steps.create({
      data: {
        tenant_id: tenantId,
        dunning_rule_id: ruleId,
        ordem: Number(input.ordem ?? 0),
        dias_offset: Number(input.dias_offset),
        canal: input.canal ?? 'whatsapp',
        acao: input.acao ?? 'notificar',
        assunto: input.assunto ?? null,
        mensagem: input.mensagem ?? null,
        ativo: Number(input.ativo ?? 1) ? 1 : 0,
        created_at: new Date(),
        updated_at: new Date(),
      },
    })
    success(res, step, 'Passo criado.', 201)
  } catch (e) { next(e) }
})

dunningRouter.put('/dunning/steps/:id', async (req, res, next) => {
  try {
    const id = BigInt(Number(req.params.id))
    const tenantId = BigInt(tid(req))
    const exists = await prisma.dunning_steps.findFirst({ where: { id, tenant_id: tenantId }, select: { id: true } })
    if (!exists) throw errors.notFound('Passo não encontrado.')
    const input = stepSchema.partial().parse(req.body ?? {})
    const data: Record<string, unknown> = { updated_at: new Date() }
    if ('ordem' in input && input.ordem !== undefined) data.ordem = Number(input.ordem)
    if ('dias_offset' in input && input.dias_offset !== undefined) data.dias_offset = Number(input.dias_offset)
    if ('canal' in input) data.canal = input.canal
    if ('acao' in input) data.acao = input.acao
    if ('assunto' in input) data.assunto = input.assunto
    if ('mensagem' in input) data.mensagem = input.mensagem
    if ('ativo' in input) data.ativo = Number(input.ativo ?? 1) ? 1 : 0
    const step = await prisma.dunning_steps.update({ where: { id }, data })
    success(res, step, 'Passo atualizado.')
  } catch (e) { next(e) }
})

dunningRouter.delete('/dunning/steps/:id', async (req, res, next) => {
  try {
    const id = BigInt(Number(req.params.id))
    const tenantId = BigInt(tid(req))
    const removidos = await prisma.dunning_steps.deleteMany({ where: { id, tenant_id: tenantId } })
    // 404 quando nada foi apagado: id inexistente OU de outra empresa, com a
    // mesma resposta. Antes devolvia 200 "removido" sem ter removido nada.
    if (removidos.count === 0) throw errors.notFound('Registro não encontrado.')
    success(res, null, 'Passo removido.')
  } catch (e) { next(e) }
})

// ============================================================
// WORKER: POST /dunning/run
// ============================================================
//
// Estrategia: para cada invoice pendente do tenant, calcula dias_offset
// (positivo se atrasou, negativo se ainda nao venceu), busca steps ativos
// das reguas ativas cujo dias_offset corresponde, e ainda nao foi
// executado pra essa invoice. Registra cada execucao em dunning_executions.
//
// Sem disparo real pra evitar custos em ambiente de demo. Para producao
// real, plugar aqui o WhatsAppService, EmailService, ou marcar o
// rastreador como bloqueado via TraccarService quando acao=bloquear.

dunningRouter.post('/dunning/run', async (req, res, next) => {
  try {
    const tenantId = BigInt(tid(req))
    const dryRun = req.body?.dry_run === true || req.query.dry_run === 'true'
    // O bloqueio de rastreador e injetado no worker para que ele nao dependa
    // da plataforma de rastreamento — o que tambem o torna testavel sem rede.
    // Mora em dunning.bloqueio.ts porque o job diario usa o mesmo.
    const r = await runWorker(tenantId, dryRun, blockClientDevices)
    success(res, { ...r, dry_run: dryRun })
  } catch (e) { next(e) }
})

// ============================================================
// EXECUTIONS LOG
// ============================================================

dunningRouter.get('/dunning/executions', async (req, res, next) => {
  try {
    const tenantId = BigInt(tid(req))
    const limit = Math.min(Number(req.query.limit ?? 50) || 50, 200)
    const rows = await prisma.$queryRaw<Array<{
      id: bigint; invoice_id: bigint; dunning_step_id: bigint;
      executado_em: Date; status: string; detalhes: string | null;
      step_canal: string; step_acao: string; step_dias_offset: number;
    }>>(sql`
      SELECT e.id, e.invoice_id, e.dunning_step_id, e.executado_em, e.status, e.detalhes,
             s.canal AS step_canal, s.acao AS step_acao, s.dias_offset AS step_dias_offset
      FROM dunning_executions e
      LEFT JOIN dunning_steps s ON s.id = e.dunning_step_id AND s.tenant_id = e.tenant_id
      WHERE e.tenant_id = ${tenantId}
      ORDER BY e.executado_em DESC
      LIMIT ${limit}
    `)
    success(res, rows)
  } catch (e) { next(e) }
})

// ============================================================
// KPIs do dunning
// ============================================================

dunningRouter.get('/dunning/stats', async (req, res, next) => {
  try {
    const tenantId = BigInt(tid(req))
    const [pendentes, atrasados, execMes] = await Promise.all([
      prisma.$queryRaw<Array<{ qtd: bigint; total: unknown }>>`
        SELECT COUNT(*) AS qtd, COALESCE(SUM(valor), 0) AS total
        FROM invoices WHERE tenant_id = ${tenantId} AND status = 'pendente' AND vencimento >= ${hojeComoDia()}
      `,
      prisma.$queryRaw<Array<{ qtd: bigint; total: unknown }>>`
        SELECT COUNT(*) AS qtd, COALESCE(SUM(valor), 0) AS total
        FROM invoices WHERE tenant_id = ${tenantId}
          AND status IN ('pendente','atrasado') AND vencimento < ${hojeComoDia()}
      `,
      prisma.$queryRaw<Array<{ qtd: bigint }>>`
        SELECT COUNT(*) AS qtd
        FROM dunning_executions
        WHERE tenant_id = ${tenantId}
          AND executado_em >= ${inicioDoMes()}
      `,
    ])
    success(res, {
      pendentes: { qtd: Number(pendentes[0]?.qtd ?? 0), total: Number(pendentes[0]?.total ?? 0) },
      atrasados: { qtd: Number(atrasados[0]?.qtd ?? 0), total: Number(atrasados[0]?.total ?? 0) },
      execucoes_mes: Number(execMes[0]?.qtd ?? 0),
    })
  } catch (e) { next(e) }
})
