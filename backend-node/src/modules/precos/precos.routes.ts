/**
 * Tabela de precos e assinaturas — area do super_admin.
 *
 * Duas coisas diferentes vivem aqui, e a distincao importa:
 *
 *   /admin/precos/*       o CATALOGO: quanto custa cada pacote. Vale para
 *                         todo mundo, e editar muda o preco de quem contratar
 *                         daqui para a frente.
 *   /admin/assinaturas/*  o que UMA empresa contratou. Editar aqui mexe so
 *                         nela — e e por isso que existe `valor_negociado`:
 *                         sem ele, dar desconto a um cliente exigiria editar o
 *                         pacote, mudando o preco de todos.
 */

import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../../config/database.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireProfile } from '../../middleware/profile.js'
import { success, errors } from '../../core/response.js'
import * as svc from './precos.service.js'
import { CHAVES_DE_MODULO, ehModuloCobravel } from './precos.catalogo.js'

export const precosRouter = Router()
precosRouter.use('/admin/precos', requireAuth, requireProfile('super_admin'))
precosRouter.use('/admin/assinaturas', requireAuth, requireProfile('super_admin'))

const moduloSchema = z.enum(CHAVES_DE_MODULO as [string, ...string[]])
const dinheiro = z.coerce.number().min(0).max(9_999_999)

// ────────────────────────────────────────────────────────────
// Catalogo
// ────────────────────────────────────────────────────────────

precosRouter.get('/admin/precos/catalogo', (_req, res) => {
  success(res, svc.catalogoParaTela())
})

/** Numero opcional do Prisma (Decimal) para JSON. */
const num = (v: unknown): number | null => (v == null ? null : Number(v))

function planoParaTela(p: {
  id: bigint; plataforma: string; nome: string; min_veiculos: number; max_veiculos: number
  valor: unknown; valor_por_veiculo: unknown; valor_minimo: unknown; setup: unknown
  sob_consulta: number | null; referencia: string | null
}) {
  return {
    id: Number(p.id),
    tabela: p.plataforma,
    nome: p.nome,
    min_veiculos: p.min_veiculos,
    max_veiculos: p.max_veiculos,
    valor: Number(p.valor),
    valor_por_veiculo: Number(p.valor_por_veiculo),
    valor_minimo: num(p.valor_minimo),
    setup: Number(p.setup),
    sob_consulta: Boolean(p.sob_consulta),
    // A tela precisa distinguir a faixa oficial do plano criado a mao: sem
    // isso, um plano antigo com outro preco parece erro de calculo.
    da_tabela: Boolean(p.referencia?.startsWith('tabela:')),
  }
}

function pacoteParaTela(c: {
  id: bigint; modulo: string; nome: string; descricao: string | null; franquia: number
  valor_mensal: unknown; valor_excedente: unknown; valor_avulso: unknown; referencia: string | null
}) {
  return {
    id: Number(c.id),
    modulo: c.modulo,
    nome: c.nome,
    descricao: c.descricao,
    franquia: c.franquia,
    valor_mensal: Number(c.valor_mensal),
    valor_excedente: num(c.valor_excedente),
    valor_avulso: num(c.valor_avulso),
    da_tabela: Boolean(c.referencia && !c.referencia.startsWith('legado:')),
  }
}

/** A tabela inteira: faixas de mensalidade + pacotes por modulo. */
precosRouter.get('/admin/precos/tabela', async (_req, res, next) => {
  try {
    const [planos, pacotes] = await Promise.all([
      prisma.platform_plans.findMany({
        where: { status: 'ativo' },
        orderBy: [{ plataforma: 'asc' }, { ordem: 'asc' }, { max_veiculos: 'asc' }],
      }),
      prisma.catalogo_pacotes.findMany({
        where: { status: 'ativo' },
        orderBy: [{ modulo: 'asc' }, { ordem: 'asc' }],
      }),
    ])

    success(res, {
      catalogo: svc.catalogoParaTela(),
      planos: planos.map(planoParaTela),
      pacotes: pacotes.map(pacoteParaTela),
    })
  } catch (e) { next(e) }
})

const pacoteSchema = z.object({
  modulo: moduloSchema,
  nome: z.string().min(1).max(120),
  descricao: z.string().max(255).optional().nullable(),
  franquia: z.coerce.number().int().min(0).max(1_000_000).default(0),
  valor_mensal: dinheiro.default(0),
  // `null` e diferente de `0`: nulo significa "nao admite excedente" (o modulo
  // PARA ao esgotar a franquia); zero significa "excedente de graca".
  valor_excedente: dinheiro.nullable().optional(),
  valor_avulso: dinheiro.nullable().optional(),
  ordem: z.coerce.number().int().min(0).max(999).default(0),
  status: z.enum(['ativo', 'inativo']).default('ativo'),
})

precosRouter.post('/admin/precos/pacotes', async (req, res, next) => {
  try {
    const input = pacoteSchema.parse(req.body ?? {})
    const agora = new Date()
    const criado = await prisma.catalogo_pacotes.create({
      data: { ...input, created_at: agora, updated_at: agora },
    })
    success(res, { id: Number(criado.id) }, 'Pacote criado.', 201)
  } catch (e) { next(e) }
})

precosRouter.put('/admin/precos/pacotes/:id', async (req, res, next) => {
  try {
    const id = BigInt(Number(req.params.id))
    const existente = await prisma.catalogo_pacotes.findUnique({ where: { id } })
    if (!existente) throw errors.notFound('Pacote não encontrado.')

    const input = pacoteSchema.partial().parse(req.body ?? {})
    await prisma.catalogo_pacotes.update({
      where: { id },
      data: { ...input, updated_at: new Date() },
    })
    success(res, null, 'Pacote atualizado.')
  } catch (e) { next(e) }
})

// ────────────────────────────────────────────────────────────
// Assinaturas de uma empresa
// ────────────────────────────────────────────────────────────

/** Plano, modulos contratados e uso do mes — a tela de uma empresa. */
precosRouter.get('/admin/assinaturas/:tenantId', async (req, res, next) => {
  try {
    const tenantId = Number(req.params.tenantId)
    const existe = await prisma.tenants.findUnique({ where: { id: BigInt(tenantId) }, select: { id: true } })
    if (!existe) throw errors.notFound('Empresa não encontrada.')

    const periodo = typeof req.query.periodo === 'string' && /^\d{4}-\d{2}$/.test(req.query.periodo)
      ? req.query.periodo
      : undefined

    success(res, await svc.situacaoDaEmpresa(tenantId, periodo))
  } catch (e) { next(e) }
})

/**
 * Pacote de OUTRO modulo nao pode ser contratado como este.
 *
 * Sem a conferencia, a franquia de um pacote de WhatsApp seria contada contra
 * o uso de notas fiscais — dois numeros que nao tem relacao nenhuma.
 */
async function conferirPacoteDoModulo(pacoteId: number | null, modulo: string): Promise<void> {
  if (!pacoteId) return
  const pacote = await prisma.catalogo_pacotes.findUnique({ where: { id: BigInt(pacoteId) } })
  if (!pacote) throw errors.notFound('Pacote não encontrado.')
  if (pacote.modulo !== modulo) {
    throw errors.unprocessable(
      `O pacote "${pacote.nome}" e do modulo ${pacote.modulo}, não de ${modulo}.`
    )
  }
}

const contratarSchema = z.object({
  modulo: moduloSchema,
  /** Nulo contrata no avulso: paga por unidade, sem franquia. */
  pacote_id: z.coerce.number().int().positive().nullable().optional(),
  valor_negociado: dinheiro.nullable().optional(),
  inicio: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  observacao: z.string().max(2000).optional().nullable(),
})

precosRouter.post('/admin/assinaturas/:tenantId', async (req, res, next) => {
  try {
    const tenantId = Number(req.params.tenantId)
    const input = contratarSchema.parse(req.body ?? {})

    const empresa = await prisma.tenants.findUnique({ where: { id: BigInt(tenantId) }, select: { id: true } })
    if (!empresa) throw errors.notFound('Empresa não encontrada.')

    await conferirPacoteDoModulo(input.pacote_id ?? null, input.modulo)

    const jaTem = await prisma.tenant_assinaturas.findFirst({
      where: { tenant_id: BigInt(tenantId), modulo: input.modulo, status: 'ativo' },
    })
    if (jaTem) {
      throw errors.unprocessable(
        'Esta empresa já tem uma assinatura ativa deste modulo. ' +
        'Edite a existente ou encerre-a antes de contratar outra.'
      )
    }

    const agora = new Date()
    const criada = await prisma.tenant_assinaturas.create({
      data: {
        tenant_id: BigInt(tenantId),
        modulo: input.modulo,
        pacote_id: input.pacote_id ? BigInt(input.pacote_id) : null,
        valor_negociado: input.valor_negociado ?? null,
        status: 'ativo',
        inicio: input.inicio ? new Date(`${input.inicio}T00:00:00Z`) : agora,
        observacao: input.observacao ?? null,
        created_at: agora,
        updated_at: agora,
      },
    })
    success(res, { id: Number(criada.id) }, 'Módulo contratado.', 201)
  } catch (e) { next(e) }
})

const editarSchema = z.object({
  pacote_id: z.coerce.number().int().positive().nullable().optional(),
  valor_negociado: dinheiro.nullable().optional(),
  status: z.enum(['ativo', 'encerrado']).optional(),
  fim: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  observacao: z.string().max(2000).optional().nullable(),
})

/**
 * So o que veio no corpo entra no UPDATE.
 *
 * `undefined` significa "nao mandou" e tem de ser distinguido de `null`, que
 * significa "apague": sem essa distincao, editar so a observacao zeraria o
 * desconto negociado do cliente.
 */
function montarEdicao(input: z.infer<typeof editarSchema>) {
  const dados: Record<string, unknown> = { updated_at: new Date() }

  if (input.pacote_id !== undefined) {
    dados.pacote_id = input.pacote_id ? BigInt(input.pacote_id) : null
  }
  if (input.valor_negociado !== undefined) dados.valor_negociado = input.valor_negociado
  if (input.status) dados.status = input.status
  if (input.observacao !== undefined) dados.observacao = input.observacao

  // Encerrar sem data de fim deixaria o historico sem dizer QUANDO parou.
  if (input.fim) dados.fim = new Date(`${input.fim}T00:00:00Z`)
  else if (input.status === 'encerrado') dados.fim = new Date()

  return dados
}

precosRouter.put('/admin/assinaturas/item/:id', async (req, res, next) => {
  try {
    const id = BigInt(Number(req.params.id))
    const assinatura = await prisma.tenant_assinaturas.findUnique({ where: { id } })
    if (!assinatura) throw errors.notFound('Assinatura não encontrada.')

    const input = editarSchema.parse(req.body ?? {})

    await conferirPacoteDoModulo(input.pacote_id ?? null, assinatura.modulo)

    await prisma.tenant_assinaturas.update({
      where: { id },
      data: montarEdicao(input),
    })
    success(res, null, input.status === 'encerrado' ? 'Módulo encerrado.' : 'Assinatura atualizada.')
  } catch (e) { next(e) }
})

// ────────────────────────────────────────────────────────────
// Consumo consolidado
// ────────────────────────────────────────────────────────────

/** Uso de todas as empresas no periodo — a visao do faturamento. */
precosRouter.get('/admin/precos/consumo', async (req, res, next) => {
  try {
    const periodo = typeof req.query.periodo === 'string' && /^\d{4}-\d{2}$/.test(req.query.periodo)
      ? req.query.periodo
      : svc.periodoAtual()

    const empresas = await prisma.tenants.findMany({
      where: { status: 'ativo' },
      select: { id: true, empresa_nome: true, nome_fantasia: true },
      orderBy: { empresa_nome: 'asc' },
    })

    const linhas = []
    for (const e of empresas) {
      // Sequencial de proposito: `situacaoDaEmpresa` faz ate doze consultas
      // por empresa. Em paralelo, com dezenas de empresas, seriam centenas de
      // conexoes simultaneas contra o limite do pool — a rota derrubaria o
      // banco em vez de listar o consumo.
      const s = await svc.situacaoDaEmpresa(Number(e.id), periodo)
      linhas.push({
        tenant_id: Number(e.id),
        empresa: e.nome_fantasia || e.empresa_nome,
        veiculos: s.veiculos,
        plano: s.plano.nome,
        plano_valor: s.plano.valor_mensal,
        total_mensal: s.total_mensal,
        // So o que se mede e foi contratado; o resto seria linha vazia.
        modulos: s.modulos
          .filter((m) => m.contratado || m.uso > 0)
          .map((m) => ({
            modulo: m.modulo, nome: m.nome, uso: m.uso,
            franquia: m.franquia_total, valor: m.valor_mensal,
            estourou: m.se_mede && m.uso > m.franquia_total,
          })),
      })
    }

    success(res, { periodo, empresas: linhas })
  } catch (e) { next(e) }
})

/** Guarda usada por quem for cobrar antes de executar a acao. */
export { ehModuloCobravel }
