/**
 * A LEITURA DA TRILHA — "quem alterou isto?".
 *
 * A gravacao mora em `middleware/trilha-de-auditoria.ts`, e o cabecalho de la
 * explica o que entra e o que NAO entra. Aqui e so a consulta.
 *
 * ─── Quem pode ler ───────────────────────────────────────────────────
 * `admin` da propria empresa, e `super_admin` de todas. Nao e leitura de
 * operacao: a trilha diz quem fez o que, e nas maos do perfil errado ela vira
 * ferramenta de vigilancia entre colegas em vez de prestacao de contas.
 *
 * ─── O escopo de empresa e a linha SEM empresa ───────────────────────
 * Rota publica grava com `tenant_id` nulo — nao ha sessao quando o webhook do
 * gateway chega, quando alguem assina o contrato pelo link, nem na tentativa
 * de login que NAO passou. Essas linhas so aparecem para o `super_admin`.
 *
 * Isso e uma escolha, e ela tem um custo dito na cara: o admin da empresa NAO
 * ve as tentativas de login negadas contra as contas dela. Atribuir a empresa
 * pelo e-mail digitado seria acreditar no texto que quem tentou entrar
 * escreveu — e passaria a mostrar, na tela de uma empresa, tentativas
 * dirigidas a outra. O login que DEU CERTO aparece normalmente: ali a
 * identidade existe, e a rota a anota (ver auth.controller.ts).
 */

import { Router } from 'express'
import { z } from 'zod'
import type { Prisma } from '@prisma/client'
import { prisma } from '../../config/database.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'
import { paginated, success, errors } from '../../core/response.js'
import { paginationSchema } from '../../utils/pagination.js'
import { contem } from '../../core/busca.js'

export const auditoriaRouter = Router()
auditoriaRouter.use('/auditoria', requireAuth, requireTenant, requireProfile('admin', 'super_admin'))

const listSchema = paginationSchema.extend({
  entidade: z.string().max(60).optional(),
  registro_id: z.string().max(40).optional(),
  usuario_id: z.coerce.number().int().positive().optional(),
  acao: z.string().max(40).optional(),
  /** `YYYY-MM-DD`. Inclusivo nas duas pontas — ver `janela()`. */
  de: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  ate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  /** Bate em rota, nome de quem fez e resumo, que e onde a pessoa procura. */
  search: z.string().max(120).optional(),
})

/**
 * O filtro de data cobre o DIA inteiro.
 *
 * `criado_em` guarda hora. `ate = 2026-08-25` interpretado literalmente vira
 * meia-noite, e a tela mostraria a busca de hoje sem nenhuma acao de hoje —
 * o tipo de vazio que passa por "nao aconteceu nada".
 *
 * As duas pontas sao montadas no fuso do PROCESSO, e nao em UTC, de proposito:
 * "de 25/08" quer dizer o dia 25 de quem esta olhando a tela. Depende de
 * `TZ=America/Sao_Paulo` no ambiente, que e como a producao roda (docker-compose)
 * e o mesmo pressuposto de `core/dates.ts`.
 */
function janela(de?: string, ate?: string): Prisma.DateTimeFilter | undefined {
  if (!de && !ate) return undefined
  const filtro: Prisma.DateTimeFilter = {}
  if (de) filtro.gte = new Date(`${de}T00:00:00`)
  if (ate) filtro.lte = new Date(`${ate}T23:59:59.999`)
  return filtro
}

/** super_admin ve tudo, inclusive a linha sem empresa. Ver o cabecalho. */
function escopoDaEmpresa(req: { auth?: { perfil: string; tenantId: number | null } }) {
  if (req.auth?.perfil === 'super_admin') return {}
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return { tenant_id: BigInt(req.auth.tenantId) }
}

auditoriaRouter.get('/auditoria', async (req, res, next) => {
  try {
    const p = listSchema.parse(req.query)
    const where: Prisma.trilha_de_auditoriaWhereInput = { ...escopoDaEmpresa(req) }

    if (p.entidade) where.entidade = p.entidade
    if (p.registro_id) where.registro_id = p.registro_id
    if (p.usuario_id) where.usuario_id = BigInt(p.usuario_id)
    if (p.acao) where.acao = p.acao
    const criado_em = janela(p.de, p.ate)
    if (criado_em) where.criado_em = criado_em
    if (p.search) {
      where.OR = [
        { rota: contem(p.search) },
        { usuario_nome: contem(p.search) },
        { resumo: contem(p.search) },
      ]
    }

    const [total, items] = await prisma.$transaction([
      prisma.trilha_de_auditoria.count({ where }),
      prisma.trilha_de_auditoria.findMany({
        where,
        // Do mais recente para o mais antigo: quem abre a trilha esta atras do
        // que acabou de acontecer, quase sempre.
        orderBy: { id: 'desc' },
        skip: (p.page - 1) * p.per_page,
        take: p.per_page,
      }),
    ])

    paginated(res, items, total, p.page, p.per_page)
  } catch (e) { next(e) }
})

/**
 * O que preencher nos filtros da tela.
 *
 * Sai do que EXISTE na trilha, e nao de uma lista escrita a mao: modulo novo
 * aparece aqui sozinho no dia em que gravar a primeira linha. Uma lista fixa
 * ficaria desatualizada em silencio, que e o defeito que este projeto ja
 * repetiu vezes demais.
 */
auditoriaRouter.get('/auditoria/filtros', async (req, res, next) => {
  try {
    const where = escopoDaEmpresa(req)
    const [entidades, acoes, pessoas] = await Promise.all([
      prisma.trilha_de_auditoria.groupBy({ by: ['entidade'], where, _count: { _all: true } }),
      prisma.trilha_de_auditoria.groupBy({ by: ['acao'], where, _count: { _all: true } }),
      prisma.trilha_de_auditoria.groupBy({
        by: ['usuario_id', 'usuario_nome'],
        where: { ...where, usuario_id: { not: null } },
        _count: { _all: true },
      }),
    ])

    success(res, {
      entidades: entidades
        .map((e) => ({ valor: e.entidade, total: e._count._all }))
        .sort((a, b) => b.total - a.total),
      acoes: acoes
        .map((a) => ({ valor: a.acao, total: a._count._all }))
        .sort((a, b) => b.total - a.total),
      usuarios: pessoas
        .map((u) => ({
          id: u.usuario_id === null ? null : Number(u.usuario_id),
          nome: u.usuario_nome,
          total: u._count._all,
        }))
        .sort((a, b) => b.total - a.total),
    })
  } catch (e) { next(e) }
})

/**
 * A trilha de UM registro — o "quem mexeu neste cliente" da tela de cadastro.
 *
 * Rota propria, e nao o filtro da listagem, porque e assim que a pergunta
 * chega: com o registro na mao. Vem junto o motivo declarado na acao, que
 * mora em `motivos_de_acao` desde 19/08 e responde o "por que" que a trilha
 * nao guarda.
 */
auditoriaRouter.get('/auditoria/:entidade/:registroId', async (req, res, next) => {
  try {
    const escopo = escopoDaEmpresa(req)
    const entidade = String(req.params.entidade).slice(0, 60)
    const registroId = String(req.params.registroId).slice(0, 40)

    const [acoes, motivos] = await Promise.all([
      prisma.trilha_de_auditoria.findMany({
        where: { ...escopo, entidade, registro_id: registroId },
        orderBy: { id: 'desc' },
        take: 200,
      }),
      prisma.motivos_de_acao.findMany({
        where: { ...escopo, entidade, registro_id: registroId },
        orderBy: { id: 'desc' },
        take: 200,
      }),
    ])

    success(res, { entidade, registro_id: registroId, acoes, motivos })
  } catch (e) { next(e) }
})
