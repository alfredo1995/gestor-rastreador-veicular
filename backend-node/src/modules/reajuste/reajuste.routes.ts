// Reajuste anual — clausula 12.3 do contrato.
//
// Rotas:
//   GET  /reajustes/preview           o que aconteceria se aplicasse agora
//   GET  /reajustes                   os que ja foram aplicados
//   POST /reajustes/aplicar           aplica nas placas escolhidas
//   GET  /indices                     a serie do indice
//   POST /indices                     grava a variacao de um mes
//
// A regra de negocio vive em `reajuste.ts`; aqui so entra HTTP.

import { Router } from 'express'
import { z } from 'zod'

import { prisma, ehViolacaoDeUnicidade } from '../../config/database.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'
import { success, errors } from '../../core/response.js'
import { preverReajuste, aplicarReajuste, INDICE_PADRAO } from './reajuste.js'

export const reajusteRouter = Router()

// `admin` e `financeiro`: reajuste muda o que o cliente paga. Supervisor e
// vendedor veem preco, mas nao decidem preco.
reajusteRouter.use('/reajustes', requireAuth, requireTenant, requireProfile('admin', 'financeiro'))
reajusteRouter.use('/indices', requireAuth, requireTenant, requireProfile('admin', 'financeiro'))

/**
 * A empresa da sessao.
 *
 * Le `req.auth.tenantId`, que e onde `requireAuth` grava — e nao `req.tenantId`,
 * que NAO EXISTE. Foi assim que este arquivo nasceu (v6.8.23), e o efeito era
 * total: as cinco rotas do modulo respondiam 403 "Empresa nao identificada" para
 * TODO MUNDO, e a tela de Reajuste Anual nunca mostrou uma linha desde que foi
 * publicada.
 *
 * Nada acusou por dois motivos que valem a pena ficar escritos:
 *
 *  - o TypeScript foi CALADO A MAO. O parametro era um tipo estrutural inventado
 *    aqui (`{ tenantId?: number }`), opcional, e cada chamada vinha com
 *    `tid(req as never)`. O `as never` desliga a verificacao no ponto exato
 *    onde ela pegaria o erro;
 *
 *  - os testes chamam `preverReajuste()` direto, pulando a camada HTTP. Eles
 *    provavam a REGRA e nunca a ROTA, entao a suite ficou verde sobre um modulo
 *    que ninguem conseguia abrir.
 *
 * O mesmo formato dos outros 47 modulos. Divergir daqui foi o defeito.
 */
function tid(req: { auth?: { tenantId: number | null } }): number {
  if (!req.auth?.tenantId) throw errors.forbidden('Empresa não identificada.')
  return req.auth.tenantId
}

const INDICE = z.string().trim().toLowerCase().min(2).max(20)

/** `YYYY-MM`, o mes de competencia. O dia nao entra: a serie e mensal. */
const COMPETENCIA = z.string().regex(/^\d{4}-\d{2}$/, 'use o formato AAAA-MM')

// ─── Previsao ─────────────────────────────────────────────────────────

reajusteRouter.get('/reajustes/preview', async (req, res, next) => {
  try {
    const indice = req.query.indice ? INDICE.parse(req.query.indice) : INDICE_PADRAO
    const p = await preverReajuste(tid(req), { indice })
    success(res, p)
  } catch (e) { next(e) }
})

reajusteRouter.get('/reajustes', async (req, res, next) => {
  try {
    const tenantId = BigInt(tid(req))
    const items = await prisma.reajustes.findMany({
      where: { tenant_id: tenantId },
      orderBy: [{ vigencia: 'desc' }, { id: 'desc' }],
      take: 500,
    })

    /**
     * A placa do veiculo entra aqui, e com ela o tipo e a cor.
     *
     * A tela mostrava `veiculo 441` — o ID da linha, que nao diz nada a quem
     * opera: ninguem conhece a frota por numero de registro. Agora mostra a
     * PLACA, com o icone na forma e na cor do veiculo.
     *
     * UMA consulta para todos os ids, e nao uma por linha: sao ate 500
     * reajustes por resposta, e 500 idas ao banco para montar uma lista e o
     * caminho mais curto para a tela demorar sem ninguem entender por que.
     */
    const ids = [...new Set(items.map((r) => r.vehicle_id).filter((v) => v != null))] as bigint[]
    const veiculos = ids.length
      ? await prisma.vehicles.findMany({
        where: { id: { in: ids }, tenant_id: tenantId },
        select: { id: true, placa: true, tipo: true, tipo_veiculo: true, cor: true },
      })
      : []
    const porId = new Map(veiculos.map((v) => [String(v.id), v]))

    success(res, items.map((r) => {
      const v = r.vehicle_id == null ? undefined : porId.get(String(r.vehicle_id))
      return {
        ...r,
        vehicle_placa: v?.placa ?? null,
        vehicle_tipo: v?.tipo ?? null,
        vehicle_tipo_veiculo: v?.tipo_veiculo ?? null,
        vehicle_cor: v?.cor ?? null,
      }
    }))
  } catch (e) { next(e) }
})

// ─── Aplicacao ────────────────────────────────────────────────────────

const APLICAR = z.object({
  // Obrigatorio e nao-vazio DE PROPOSITO: sem ele, um POST sem corpo
  // reajustaria a base inteira. "Aplicar em todas" tem de ser uma lista que
  // alguem montou, e nao a ausencia de um campo.
  vehicle_ids: z.array(z.number().int().positive()).min(1, 'escolha ao menos uma placa'),
  indice: INDICE.optional(),
  observacao: z.string().trim().max(500).optional(),
})

reajusteRouter.post('/reajustes/aplicar', async (req, res, next) => {
  try {
    const body = APLICAR.parse(req.body)
    // `req.auth`, e nao `req.user`: o middleware so preenche o primeiro, e o
    // reajuste era gravado sem autor.
    const usuarioId = req.auth?.userId
    const r = await aplicarReajuste(tid(req), body.vehicle_ids, {
      ...(body.indice ? { indice: body.indice } : {}),
      ...(usuarioId ? { usuarioId } : {}),
      ...(body.observacao ? { observacao: body.observacao } : {}),
    })
    success(res, r)
  } catch (e) { next(e) }
})

// ─── A serie do indice ────────────────────────────────────────────────

reajusteRouter.get('/indices', async (req, res, next) => {
  try {
    const indice = req.query.indice ? INDICE.parse(req.query.indice) : INDICE_PADRAO
    const items = await prisma.indices_economicos.findMany({
      where: { indice },
      orderBy: { competencia: 'desc' },
      take: 240,
    })
    success(res, items)
  } catch (e) { next(e) }
})

const NOVO_INDICE = z.object({
  indice: INDICE.default(INDICE_PADRAO),
  competencia: COMPETENCIA,
  // Aceita negativo: deflacao existe, e recusa-la faria a serie mentir sobre
  // o mes em vez de registra-lo.
  variacao_pct: z.number().min(-50).max(50),
  fonte: z.string().trim().max(255).optional(),
})

reajusteRouter.post('/indices', async (req, res, next) => {
  try {
    const body = NOVO_INDICE.parse(req.body)
    const agora = new Date()
    const competencia = new Date(`${body.competencia}-01T00:00:00Z`)

    // So ACRESCENTA mes que falta — nunca sobrescreve.
    //
    // `indices_economicos` nao tem `tenant_id`: a serie e UMA para todas as
    // empresas, e e dela que `/reajustes/preview` e `/reajustes/aplicar` de
    // cada empresa tiram o percentual. Ate 16/09/2026 esta rota fazia upsert,
    // e o admin ou o financeiro de QUALQUER empresa podia trocar a variacao de
    // um mes ja publicado — inflando o reajuste proposto a todas as outras.
    //
    // Correcao do IBGE continua entrando: `importarIpca` (agendador) faz o
    // upsert com a fonte oficial e sobrescreve inclusive o que foi digitado
    // aqui. O que a tela nao pode mais e reescrever o que ja esta na serie.
    const existente = await prisma.indices_economicos.findUnique({
      where: { indice_competencia: { indice: body.indice, competencia } },
      select: { id: true },
    })
    if (existente) {
      throw errors.conflict('Esse mês já esta na serie. A serie e compartilhada e corrigida pela importação do IBGE; não pode ser alterada por aqui.')
    }
    const linha = await prisma.indices_economicos.create({
      data: {
        indice: body.indice, competencia, variacao_pct: body.variacao_pct,
        fonte: `informado pela empresa ${tid(req)}${body.fonte ? ': ' + body.fonte : ''}`.slice(0, 255),
        created_at: agora, updated_at: agora,
      },
    })
    success(res, linha, 'Mês gravado na serie.', 201)
  } catch (e) {
    if (ehViolacaoDeUnicidade(e)) return next(errors.conflict('Esse mês já esta na serie.'))
    next(e)
  }
})
