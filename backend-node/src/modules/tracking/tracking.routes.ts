import { Router } from 'express'
import { z } from 'zod'
import { Prisma } from '@prisma/client'
import { prisma, sql, empty } from '../../config/database.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'
import { success, paginated, errors } from '../../core/response.js'
import { logger } from '../../utils/logger.js'
import { TrackingClientFactory } from '../../services/tracking/tracking-client-factory.js'
import type { PlatformaDeRastreamento } from '../../services/tracking/tracking-platform.js'
// A conta de distancia vive em `core/distancia.ts`: havia esta copia privada e
// a conferencia do local da instalacao precisava da mesma formula. Duas
// haversines em arquivos diferentes e o arranjo em que uma e corrigida e a
// outra fica para tras.
import { distanciaEmKm } from '../../core/distancia.js'

export const trackingRouter = Router()
trackingRouter.use('/tracking', requireAuth, requireTenant)

const adminOnly = requireProfile('admin')
const broad = requireProfile('admin', 'supervisor')

function tid(req: { auth?: { tenantId: number | null } }): number {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return req.auth.tenantId
}

// GET /tracking/status
trackingRouter.get('/tracking/status', adminOnly, async (req, res, next) => {
  try {
    const svc = await TrackingClientFactory.forTenant(tid(req))
    success(res, {
      connected: svc !== null,
      message: svc ? `Integração ${svc.nome} configurada.` : 'Plataforma de rastreamento não configurada.',
    })
  } catch (e) { next(e) }
})

// GET /tracking/positions - posicoes em tempo real (last_positions com JOIN)
/**
 * Teto de seguranca para a listagem de posicoes.
 *
 * A rota devolvia TODAS as posicoes do tenant, sem limite — e a tela de mapa
 * a consulta em intervalo curto. O tamanho da resposta cresce linearmente com
 * a frota: com 300 rastreadores ja sao ~120 KB por chamada.
 *
 * O valor esta 2,5x acima do maior plano da plataforma (2.000 veiculos), entao
 * nenhum tenant existente e afetado: o corpo da resposta continua exatamente o
 * mesmo. O teto existe para que uma base fora do previsto nao derrube o
 * processo, e `limit`/`offset` permitem paginar de verdade quando o painel
 * estiver pronto para consumir.
 *
 * O formato da resposta NAO muda (segue um array puro) — painel web e app
 * mobile leem `data` diretamente. Quem precisar detectar corte usa os
 * cabecalhos X-Total-Count / X-Truncated.
 */
const TETO_POSICOES = 5000

const positionsQuery = z.object({
  limit: z.coerce.number().int().min(1).max(TETO_POSICOES).default(TETO_POSICOES),
  offset: z.coerce.number().int().min(0).default(0),
})

trackingRouter.get('/tracking/positions', broad, async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const { limit, offset } = positionsQuery.parse(req.query)

    const [totalRows, data] = await prisma.$transaction([
      prisma.$queryRaw<Array<{ total: bigint }>>`
        SELECT COUNT(*) AS total FROM last_positions WHERE tenant_id = ${BigInt(tenantId)}`,
      // `tipo`, `tipo_veiculo` e `cor` vao para a TELA desenhar o icone do
      // veiculo: a forma diz o tipo e a cor e a do veiculo cadastrado. O tipo
      // vao AS DUAS de proposito: medido em 05/10/2026, quando `tipo_veiculo`
      // esta preenchido o `tipo` fica sempre no default "carro" da coluna.
      // Mandar so `tipo` poria 98 veiculos com o icone errado, as 23 motos
      // entre eles. Quem decide a precedencia e `utils/tipoDoVeiculo.js`.
      //
      // A explicacao mora AQUI, e nao dentro do SQL: comentario de SQL com
      // crase fecha o template literal do JavaScript, e foi o que quebrou a
      // compilacao na primeira tentativa.
      prisma.$queryRaw`
        SELECT lp.*, v.placa, v.modelo AS veiculo_modelo, v.tipo, v.tipo_veiculo, v.cor, c.nome AS client_nome
        FROM last_positions lp
        LEFT JOIN vehicles v ON v.id = lp.vehicle_id AND v.tenant_id = lp.tenant_id
        LEFT JOIN clients c ON c.id = v.client_id AND c.tenant_id = v.tenant_id
        WHERE lp.tenant_id = ${BigInt(tenantId)}
        ORDER BY lp.updated_at DESC
        LIMIT ${limit} OFFSET ${offset}
      `,
    ])

    const total = Number(totalRows[0]?.total ?? 0)
    const truncado = offset + (data as unknown[]).length < total
    res.setHeader('X-Total-Count', String(total))
    res.setHeader('X-Truncated', truncado ? 'true' : 'false')
    if (truncado) {
      logger.warn(
        { tenantId, total, limit, offset },
        'listagem de posicoes truncada — frota acima do teto; use limit/offset'
      )
    }

    success(res, data)
  } catch (e) { next(e) }
})

// GET /tracking/positions/:id - posicao de um veiculo
trackingRouter.get('/tracking/positions/:id', broad, async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const vehicleId = Number(req.params.id)
    const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT lp.*, v.placa, v.modelo AS veiculo_modelo, v.tipo, v.tipo_veiculo, v.cor
      FROM last_positions lp
      LEFT JOIN vehicles v ON v.id = lp.vehicle_id AND v.tenant_id = lp.tenant_id
      WHERE lp.vehicle_id = ${BigInt(vehicleId)} AND lp.tenant_id = ${BigInt(tenantId)}
      LIMIT 1
    `
    if (!rows.length) throw errors.notFound('Posição não encontrada para este veículo.')
    success(res, rows[0])
  } catch (e) { next(e) }
})

// GET /tracking/events
const eventsQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  vehicle_id: z.coerce.number().int().positive().optional(),
})
trackingRouter.get('/tracking/events', broad, async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const params = eventsQuery.parse(req.query)
    const perPage = 20
    const skip = (params.page - 1) * perPage

    const where: Prisma.tracking_eventsWhereInput = { tenant_id: BigInt(tenantId) }
    if (params.vehicle_id) where.vehicle_id = BigInt(params.vehicle_id)

    // A ordenacao e por `data_hora` (quando o evento ACONTECEU), e nao por
    // `created_at` (quando nos o gravamos). Enquanto `tracking_events` esteve
    // vazia os dois pareciam a mesma coisa; com a ingestao ligada em 27/08/2026,
    // uma rodada grava centenas de linhas no MESMO instante — por `created_at`
    // a leva inteira sairia em ordem arbitraria, e o alarme de uma hora atras
    // poderia aparecer acima do de agora. `id DESC` desempata dentro do segundo.
    //
    // O comentario mora aqui fora, e nao dentro do SQL: crase em comentario
    // dentro de um template literal FECHA o literal, e o arquivo deixa de
    // compilar. Aconteceu ao escrever exatamente esta linha.
    const [total, rows] = await prisma.$transaction([
      prisma.tracking_events.count({ where }),
      prisma.$queryRaw`
        SELECT te.*, v.placa
        FROM tracking_events te
        LEFT JOIN vehicles v ON v.id = te.vehicle_id AND v.tenant_id = te.tenant_id
        WHERE te.tenant_id = ${BigInt(tenantId)}
          ${params.vehicle_id ? sql`AND te.vehicle_id = ${BigInt(params.vehicle_id)}` : empty}
        ORDER BY te.data_hora DESC, te.id DESC
        LIMIT ${perPage} OFFSET ${skip}
      `,
    ])

    paginated(res, rows as unknown[], total, params.page, perPage)
  } catch (e) { next(e) }
})

// ============================================================
// POST /tracking/command (admin) — comando ao rastreador
//
// ESTE e o unico dos tres "bloqueios" do sistema com consequencia FISICA:
// `engineStop` corta a alimentacao do motor. Os outros dois nao param carro
// nenhum — `marcar-inadimplentes` muda um rotulo no CRM, e a acao `bloquear`
// da regua suspende o RASTREAMENTO. Ver o cabecalho de `automations.routes.ts`.
//
// Nao ha tela chamando esta rota, e isso foi decisao, nao esquecimento: cortar
// motor exige quem mande, um motivo registrado e nenhuma automacao no meio.
// Enquanto a tela nao existir, o padrao `engineStop` do schema abaixo e o que
// sai se alguem chamar sem pensar — por isso ele esta aqui a vista.
//
// ─── POR QUE ESTA ROTA NAO USA A FILA DE REPIQUE ─────────────────────
// `fila_de_sincronizacao` (27/08/2026) faz o RASTOR insistir com a plataforma
// quando ela esta fora — e a suspensao do rastreamento passou a usa-la. O
// comando NAO passa, e a diferenca e a consequencia fisica.
//
// Um `engineStop` e um ato humano com um MOMENTO: alguem decidiu cortar aquele
// carro agora, sabendo onde ele estava. Uma retentativa automatica entregaria
// o corte vinte minutos depois, num instante que ninguem escolheu e com o
// veiculo possivelmente em movimento. A falha volta para quem mandou, e quem
// mandou decide de novo. Ver o cabecalho de `modules/sync/fila-de-repique.ts`.
// ============================================================
/**
 * Os comandos que esta rota aceita mandar.
 *
 * ─── Por que uma lista, e nao `z.string()` ────────────────────────────
 * O valor ia CRU para o campo `type` do `/api/commands/send` da plataforma:
 * qualquer texto que o Traccar (ou o TrackMax) entenda podia ser disparado
 * daqui, incluindo o que este sistema nunca previu e portanto nao registra
 * nem explica. Lista de PERMISSAO e nao de bloqueio, pelo mesmo motivo de
 * `faturas-recorrentes`: comando novo fica de fora e APARECE como recusa, em
 * vez de passar porque ninguem lembrou de mais um `if`.
 *
 * ─── E por que `engineStop` deixou de ser o padrao ────────────────────
 * Ele era o valor que saia quando o corpo nao dizia comando nenhum — o unico
 * comando do sistema com consequencia FISICA (corta a alimentacao do motor)
 * era o que acontecia por omissao. Agora e obrigatorio dize-lo: cortar motor
 * passa a exigir que alguem tenha escrito `engineStop`, e nao que tenha
 * esquecido de escrever outra coisa.
 */
const COMANDOS_PERMITIDOS = [
  'engineStop',      // corta a alimentacao do motor
  'engineResume',    // devolve
  'positionSingle',  // pede uma posicao agora
  'rebootDevice',    // reinicia o rastreador
  'alarmArm',
  'alarmDisarm',
] as const

const commandSchema = z.object({
  vehicle_id: z.coerce.number().int().positive(),
  command: z.enum(COMANDOS_PERMITIDOS),
})
trackingRouter.post('/tracking/command', adminOnly, async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const input = commandSchema.parse(req.body ?? {})
    const svc = await TrackingClientFactory.forTenant(tenantId)
    if (!svc) throw errors.unprocessable('Plataforma de rastreamento não configurada.')

    // O VINCULO MORA EM `vehicles.id_traccar`, e nao em `tracking_devices`.
    //
    // Esta rota respondia 422 SEMPRE. Ela procurava o aparelho em
    // `tracking_devices`, e nada no sistema jamais escreveu nessa tabela —
    // zero linhas em producao em 18/09/2026, e este era o UNICO lugar que a
    // lia. O vinculo de verdade e `vehicles.id_traccar`: e dele que a
    // sincronizacao de posicoes se serve para saber de quem e cada posicao
    // (`sync.posicao.ts`, `mapaDeVeiculos`), e ele e preenchido pelo cadastro
    // e pela sincronizacao com a plataforma.
    //
    // Ler da tabela vazia era manter DUAS fontes da verdade para o mesmo
    // vinculo, com a errada sendo a consultada.
    const veiculo = await prisma.vehicles.findFirst({
      where: { id: BigInt(input.vehicle_id), tenant_id: BigInt(tenantId) },
      select: { id_traccar: true },
    })
    if (!veiculo) throw errors.notFound('Veículo não encontrado.')
    if (veiculo.id_traccar === null) {
      throw errors.unprocessable('Veículo não vinculado à plataforma de rastreamento.')
    }

    const result = await svc.enviarComando(String(veiculo.id_traccar), input.command)

    await prisma.tracking_commands.create({
      data: {
        tenant_id: BigInt(tenantId),
        vehicle_id: BigInt(input.vehicle_id),
        comando: input.command,
        parametros: JSON.stringify(result),
        status: result.success ? 'enviado' : 'falha',
        created_at: new Date(),
      },
    })

    success(res, result, 'Comando enviado.')
  } catch (e) { next(e) }
})

// GET /tracking/history/:id - historico de posicoes (rota/playback) com Haversine
const historyQuery = z.object({
  data_de: z.string(),
  data_ate: z.string(),
})
trackingRouter.get('/tracking/history/:id', broad, async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const vehicleId = Number(req.params.id)
    const params = historyQuery.parse(req.query)

    const vehicle = await prisma.vehicles.findFirst({
      where: { id: BigInt(vehicleId), tenant_id: BigInt(tenantId) },
      select: { id: true, placa: true },
    })
    if (!vehicle) throw errors.notFound('Veículo não encontrado.')

    const dataDe = new Date(params.data_de)
    const dataAte = new Date(params.data_ate)
    const diffHours = (dataAte.getTime() - dataDe.getTime()) / 3_600_000
    if (diffHours > 72) throw errors.unprocessable('Período máximo: 72 horas por consulta.')

    const positions = await prisma.position_history.findMany({
      where: {
        tenant_id: BigInt(tenantId),
        vehicle_id: BigInt(vehicleId),
        data_hora: { gte: dataDe, lte: dataAte },
      },
      orderBy: { data_hora: 'asc' },
      select: {
        latitude: true, longitude: true, velocidade: true, ignicao: true,
        curso: true, altitude: true, endereco: true, data_hora: true,
      },
    })

    let totalKm = 0
    let maxSpeed = 0
    let prevLat: number | null = null
    let prevLng: number | null = null
    for (const p of positions) {
      const speed = p.velocidade ?? 0
      if (speed > maxSpeed) maxSpeed = speed
      const lat = Number(p.latitude)
      const lng = Number(p.longitude)
      if (prevLat !== null && prevLng !== null) {
        totalKm += distanciaEmKm(prevLat, prevLng, lat, lng)
      }
      prevLat = lat
      prevLng = lng
    }

    success(res, {
      vehicle_id: vehicleId,
      placa: vehicle.placa,
      data_de: params.data_de,
      data_ate: params.data_ate,
      total_pontos: positions.length,
      distancia_km: Math.round(totalKm * 100) / 100,
      velocidade_max: maxSpeed,
      positions,
    })
  } catch (e) { next(e) }
})
