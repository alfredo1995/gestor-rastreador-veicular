import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../../config/database.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'
import { success, errors } from '../../core/response.js'
import { statusCounts } from '../../core/status-counts.js'
import { exigirFornecedorDoTenant } from '../../core/vinculos.js'

export const operadorasRouter = Router()
operadorasRouter.use('/operadoras', requireAuth, requireTenant, requireProfile('admin', 'supervisor'))

const TIPO = z.enum(['movel', 'fixa', 'mvno'])

const createSchema = z.object({
  nome: z.string().min(1).max(100),
  tipo: TIPO.optional().nullable(),
  fornecedor_id: z.union([z.number(), z.string()]).optional().nullable(),
  tecnologias: z.string().optional().nullable(),
  contato: z.string().max(100).optional().nullable(),
  telefone: z.string().max(20).optional().nullable(),
  site: z.string().max(255).optional().nullable(),
  observacao: z.string().optional().nullable(),
  status: z.string().optional().nullable(),
})
const updateSchema = createSchema.partial()

/**
 * O APN E O PACOTE QUE NASCEM COM A OPERADORA.
 *
 * O APN e dado DA operadora — `apns.operadora_id` existe exatamente para
 * dizer isso —, e quem cadastra a operadora tem o APN na mesma folha de
 * papel que o contato e o site. Ate 09/10/2026 era outra tela: salvar aqui,
 * abrir APNs, achar a operadora na lista e preencher de novo. Medido em
 * producao no mesmo dia: **4 das 8 operadoras nao tem APN nenhum, e 3 nao tem
 * pacote** — e chip sem APN nao conecta, o que aparece como rastreador que
 * nunca reporta posicao.
 *
 * So no CADASTRO, de proposito: uma operadora pode ter varios APNs e varios
 * pacotes, e o lugar de acrescentar o segundo e a tela propria. Repetir o
 * bloco na edicao criaria um APN novo a cada vez que alguem salvasse a
 * operadora para corrigir o telefone.
 */
const apnDaOperadoraSchema = z.object({
  nome: z.string().min(1).max(100),
  apn: z.string().min(1).max(100),
  usuario: z.string().max(100).optional().nullable(),
  senha: z.string().max(100).optional().nullable(),
})

const pacoteDaOperadoraSchema = z.object({
  nome: z.string().min(1).max(100),
  franquia_mb: z.coerce.number().int().nonnegative().optional().nullable(),
  valor: z.coerce.number().nonnegative().optional().nullable(),
  periodicidade: z.string().max(20).optional().nullable(),
})

const cadastroSchema = createSchema.extend({
  apn: apnDaOperadoraSchema.optional().nullable(),
  pacote: pacoteDaOperadoraSchema.optional().nullable(),
})

/** Veio preenchido para valer? Objeto com os campos vazios e "nao quero". */
function informado(bruto: unknown, obrigatorios: string[]): boolean {
  if (!bruto || typeof bruto !== 'object') return false
  const o = bruto as Record<string, unknown>
  return obrigatorios.every((c) => typeof o[c] === 'string' && (o[c] as string).trim() !== '')
}

function tid(req: { auth?: { tenantId: number | null } }): number {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return req.auth.tenantId
}

function toNullableBigInt(v: unknown): bigint | null {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  if (!Number.isFinite(n) || n <= 0) return null
  return BigInt(n)
}

operadorasRouter.get('/operadoras', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const [items, counts] = await Promise.all([
      prisma.$queryRaw<unknown[]>`
        SELECT o.*, f.nome AS fornecedor_nome
        FROM operadoras o
        LEFT JOIN fornecedores f ON f.id = o.fornecedor_id AND f.tenant_id = o.tenant_id
        WHERE o.tenant_id = ${BigInt(tenantId)}
        ORDER BY o.nome ASC
      `,
      statusCounts(prisma, 'operadoras', tenantId, ['ativo', 'inativo']),
    ])
    res.json({ success: true, data: items, meta: { counts } })
  } catch (e) { next(e) }
})

type CadastroDeOperadora = z.infer<typeof cadastroSchema>

/*
 * Os tres `data` saem em funcoes proprias, e nao dentro do `$transaction`.
 *
 * Cada `??` conta como um ramo para o teto de complexidade do projeto, e um
 * bloco com os tres objetos passava de 17 — a catraca se respeita dividindo,
 * nao subindo o numero. Ver `scripts/teto-de-complexidade.mjs`.
 */
function dadosDaOperadora(tenantId: number, input: CadastroDeOperadora, agora: Date) {
  return {
    tenant_id: BigInt(tenantId),
    nome: input.nome,
    tipo: input.tipo ?? 'movel',
    fornecedor_id: toNullableBigInt(input.fornecedor_id),
    tecnologias: input.tecnologias ?? null,
    contato: input.contato ?? null,
    telefone: input.telefone ?? null,
    site: input.site ?? null,
    observacao: input.observacao ?? null,
    status: input.status ?? 'ativo',
    created_at: agora,
  }
}

function dadosDoApn(tenantId: number, operadoraId: bigint, apn: NonNullable<CadastroDeOperadora['apn']>, agora: Date) {
  return {
    tenant_id: BigInt(tenantId), operadora_id: operadoraId,
    nome: apn.nome, apn: apn.apn,
    usuario: apn.usuario ?? null, senha: apn.senha ?? null,
    status: 'ativo', created_at: agora, updated_at: agora,
  }
}

function dadosDoPacote(tenantId: number, operadoraId: bigint, pacote: NonNullable<CadastroDeOperadora['pacote']>, agora: Date) {
  return {
    tenant_id: BigInt(tenantId), operadora_id: operadoraId,
    nome: pacote.nome,
    franquia_mb: pacote.franquia_mb ?? null,
    valor: pacote.valor ?? null,
    periodicidade: pacote.periodicidade ?? 'mensal',
    status: 'ativo', created_at: agora, updated_at: agora,
  }
}

/**
 * Grava a operadora e o que o formulario mandou junto, numa transacao so.
 *
 * Operadora gravada e APN perdido deixaria a operadora parecendo completa, e
 * o chip que a usasse nao conectaria sem nada acusando — o buraco so
 * apareceria la na ponta, como rastreador que nunca reporta posicao.
 */
async function gravarOperadora(
  tenantId: number,
  input: CadastroDeOperadora,
  junto: { apn: boolean; pacote: boolean },
) {
  const agora = new Date()
  return prisma.$transaction(async (tx) => {
    const operadora = await tx.operadoras.create({ data: dadosDaOperadora(tenantId, input, agora) })
    if (junto.apn && input.apn) {
      await tx.apns.create({ data: dadosDoApn(tenantId, operadora.id, input.apn, agora) })
    }
    if (junto.pacote && input.pacote) {
      await tx.pacotes_mb.create({ data: dadosDoPacote(tenantId, operadora.id, input.pacote, agora) })
    }
    return operadora
  })
}

operadorasRouter.post('/operadoras', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const input = cadastroSchema.parse(req.body)
    await exigirFornecedorDoTenant(input.fornecedor_id, tenantId)
    // Os tres na MESMA transacao: operadora gravada e APN perdido deixaria a
    // operadora parecendo completa, e o chip que a usasse nao conectaria sem
    // nada acusando.
    const junto = { apn: informado(input.apn, ['nome', 'apn']), pacote: informado(input.pacote, ['nome']) }
    const item = await gravarOperadora(tenantId, input, junto)

    // A mensagem DIZ o que mais entrou. Sem isso, quem preencheu o APN no
    // mesmo formulario teria de abrir outra tela para saber se ele foi criado.
    const extras = [junto.apn && 'APN', junto.pacote && 'pacote de dados'].filter(Boolean).join(' e ')
    success(res, item, extras ? `Operadora cadastrada, com ${extras}.` : 'Operadora cadastrada.', 201)
  } catch (e) { next(e) }
})

operadorasRouter.get('/operadoras/:id', async (req, res, next) => {
  try {
    const item = await prisma.operadoras.findFirst({
      where: { id: BigInt(Number(req.params.id)), tenant_id: BigInt(tid(req)) },
    })
    if (!item) throw errors.notFound('Operadora não encontrada.')
    success(res, item)
  } catch (e) { next(e) }
})

operadorasRouter.put('/operadoras/:id', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const id = BigInt(Number(req.params.id))
    const exists = await prisma.operadoras.findFirst({ where: { id, tenant_id: BigInt(tenantId) }, select: { id: true } })
    if (!exists) throw errors.notFound('Operadora não encontrada.')

    const input = updateSchema.parse(req.body ?? {})
    const data: Record<string, unknown> = { updated_at: new Date() }
    if ('nome' in input) data.nome = input.nome
    if ('tipo' in input) data.tipo = input.tipo
    await exigirFornecedorDoTenant(input.fornecedor_id, tenantId)
    if ('fornecedor_id' in input) data.fornecedor_id = toNullableBigInt(input.fornecedor_id)
    if ('tecnologias' in input) data.tecnologias = input.tecnologias
    if ('contato' in input) data.contato = input.contato
    if ('telefone' in input) data.telefone = input.telefone
    if ('site' in input) data.site = input.site
    if ('observacao' in input) data.observacao = input.observacao
    if ('status' in input) data.status = input.status

    const item = await prisma.operadoras.update({ where: { id }, data })
    success(res, item, 'Operadora atualizada.')
  } catch (e) { next(e) }
})

operadorasRouter.delete('/operadoras/:id', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const id = BigInt(Number(req.params.id))

    // Verifica vinculos antes de deletar
    const apnsCount = await prisma.apns.count({ where: { operadora_id: id, tenant_id: BigInt(tenantId) } })
    if (apnsCount > 0) throw errors.unprocessable('Operadora em uso por APNs. Remova os vinculos primeiro.')
    const pacotesCount = await prisma.pacotes_mb.count({ where: { operadora_id: id, tenant_id: BigInt(tenantId) } })
    if (pacotesCount > 0) throw errors.unprocessable('Operadora em uso por Pacotes MB. Remova os vinculos primeiro.')

    const removidos = await prisma.operadoras.deleteMany({ where: { id, tenant_id: BigInt(tenantId) } })
    // 404 quando nada foi apagado: id inexistente OU de outra empresa, com a
    // mesma resposta. Antes devolvia 200 "removido" sem ter removido nada.
    if (removidos.count === 0) throw errors.notFound('Registro não encontrado.')
    success(res, null, 'Operadora removida.')
  } catch (e) { next(e) }
})
