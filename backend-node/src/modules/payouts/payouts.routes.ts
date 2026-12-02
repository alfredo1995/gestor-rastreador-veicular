// Modulo Fechamentos (payouts) - vendedor, tecnico, indicador e ponto.
//
// ─── Os dois que faltavam (v6.8.27) ──────────────────────────────────
//
// A vistoria de 27/08/2026 registrou: "payout cobre `vendedor` e `tecnico` —
// indicador e ponto ficam de fora. O indicador tem recompensa propria,
// aplicada a mao". Os dois tinham PRECO cadastrado e nenhum lugar que o
// somasse:
//
//   installation_points.valor_por_instalacao  quanto o ponto recebe por
//                                             instalacao feita la;
//   referrals.recompensa_valor                quanto o cliente que indicou
//                                             recebe.
//
// Preco que ninguem soma e a mesma classe de defeito dos 26 parametros orfaos
// de 24/08: o cadastro pede o numero, a tela grava, e nenhum comportamento le.
//
// Modelagem: 1 fechamento por mes/pessoa/tipo. Idempotente via unique
// (tenant_id, tipo, pessoa_id, periodo).
//
// Rotas:
//   GET  /payouts/preview?tipo=vendedor|tecnico&periodo=YYYY-MM
//        Calcula valor_total agregado (sem persistir).
//   GET  /payouts?tipo=&periodo=
//        Lista fechamentos persistidos do tenant.
//   POST /payouts/generate { tipo, periodo }
//        Cria/atualiza payouts em massa pra todas as pessoas com valor>0
//        no periodo. Mantem comprovantes/NFs/status pre-existentes.
//   POST /payouts                                    cria 1 manual
//   PUT  /payouts/:id                                atualiza 1
//   POST /payouts/:id/upload-comprovante (multipart) anexa comprovante
//   POST /payouts/:id/upload-nf          (multipart) anexa nota fiscal
//   DELETE /payouts/:id

import { Router } from 'express'
import { z } from 'zod'

import multer from 'multer'
import crypto from 'node:crypto'
import path from 'node:path'
import fs from 'node:fs'
// `join` daqui, e NAO de '@prisma/client': cada cliente gerado traz o proprio
// construtor, e o importado direto nao e reconhecido como fragmento SQL pelo
// cliente ativo — o array vira UM parametro jsonb e o PostgreSQL responde
// "operator does not exist: character varying = jsonb". O aviso ja estava
// escrito em config/database.ts; custou uma rodada de teste ignora-lo.
import { prisma, ehViolacaoDeUnicidade, join } from '../../config/database.js'
import { logger } from '../../utils/logger.js'
import { CHAVES_DE_TIPO, exigeMontagem } from '../service-orders/tipo-de-servico.catalogo.js'
import { env } from '../../config/env.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'
import { success, errors } from '../../core/response.js'
import { receberArquivo } from '../../core/multipart.js'
import { exigirPessoaDoFechamento } from '../../core/vinculos.js'

export const payoutsRouter = Router()
payoutsRouter.use('/payouts', requireAuth, requireTenant, requireProfile('admin', 'financeiro'))

const UPLOADS_DIR = env.UPLOADS_DIR
const PAYOUTS_DIR = path.join(UPLOADS_DIR, 'payouts')
fs.mkdirSync(PAYOUTS_DIR, { recursive: true })

const ALLOWED_MIME: Record<string, string> = {
  'application/pdf': '.pdf',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
}

const upload = multer({
  storage: multer.memoryStorage(),
  // Alem do tamanho do arquivo, os limites de ESTRUTURA do form.
  //
  // A falha corrigida no multer 2.2.0 (GHSA / CVE de agosto/2026) era DoS por
  // nome de campo profundamente aninhado: o pacote gastava CPU montando o
  // objeto antes de qualquer validacao nossa. A versao nova resolve; estes
  // limites tambem, e continuam valendo se um dia a versao regredir.
  //
  // `files: 1` nao e cosmetico: as rotas leem `req.file`, no singular. Sem o
  // teto, mandar cem arquivos faz o servidor ler todos na memoria para usar um.
  limits: {
    fileSize: 5 * 1024 * 1024, // 5 MB
    files: 1,          // as rotas leem `req.file`, no singular
    fields: 20,        // campos de texto junto do arquivo
    fieldNameSize: 100,
    parts: 25,
  },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIME[file.mimetype]) cb(null, true)
    else cb(new Error('Formato nao permitido. Use pdf, png, jpg ou webp.'))
  },
})

function tid(req: { auth?: { tenantId: number | null } }): number {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return req.auth.tenantId
}

const TIPO = z.enum(['vendedor', 'tecnico', 'indicador', 'ponto'])
const PERIODO = z.string().regex(/^\d{4}-\d{2}$/, 'Periodo invalido (YYYY-MM)')

function monthBounds(periodo: string): { dataDe: Date; dataAte: Date } {
  const [yy, mm] = periodo.split('-').map(Number)
  const dataDe = new Date(yy as number, (mm as number) - 1, 1, 0, 0, 0)
  const dataAte = new Date(yy as number, mm as number, 0, 23, 59, 59, 999)
  return { dataDe, dataAte }
}

interface PreviewRow {
  pessoa_id: bigint
  pessoa_origem: 'sellers' | 'installers' | 'users' | 'clients' | 'installation_points' | 'indicadores'
  pessoa_nome: string
  valor_total: number
}

/**
 * SO COMISSAO PENDENTE ENTRA NO FECHAMENTO (17/09/2026).
 *
 * Ate aqui somava "pagas + pendentes", e havia DOIS caminhos de pagamento que
 * nao se enxergavam: o botao "$" da tela de Vendedores
 * (`POST /sellers/:id/commissions/pay`, que marcava as pendentes como pagas) e
 * o fechamento do mes. Quem clicasse no botao e depois quitasse o fechamento
 * pagava o MESMO dinheiro duas vezes, sem nenhum aviso.
 *
 * Isto fechou metade do buraco — o que ja foi pago nao volta a ser apurado, e
 * quitar o fechamento marca as comissoes do periodo (ver o PUT abaixo). A
 * outra metade so caiu em 09/10/2026, quando a segunda porta deixou de
 * existir: o "$" nao enxergava o fechamento JA GERADO, que guarda
 * `valor_total` congelado e segue `pendente` na tela mesmo depois de as
 * comissoes virarem `pago`. Hoje este modulo e o UNICO lugar que quita
 * comissao — ver `sellers.routes.ts`.
 */
async function previewVendedores(tenantId: bigint, periodo: string): Promise<PreviewRow[]> {
  const { dataDe, dataAte } = monthBounds(periodo)
  const rows = await prisma.$queryRaw<Array<{ id: bigint; nome: string; total: unknown }>>`
    SELECT s.id, s.nome,
           COALESCE(SUM(sc.valor), 0) AS total
    FROM sellers s
    LEFT JOIN seller_commissions sc ON sc.seller_id = s.id
      AND sc.tenant_id = s.tenant_id
      AND sc.status = 'pendente'
      AND sc.created_at BETWEEN ${dataDe} AND ${dataAte}
    WHERE s.tenant_id = ${tenantId} AND s.status = 'ativo'
    GROUP BY s.id, s.nome
    -- Repete a agregacao em vez de usar o apelido: o MySQL aceita apelido de
    -- coluna no HAVING, o PostgreSQL nao (aceita so no ORDER BY).
    HAVING COALESCE(SUM(sc.valor), 0) > 0
    ORDER BY total DESC
  `
  return rows.map((r) => ({
    pessoa_id: r.id,
    pessoa_origem: 'sellers' as const,
    pessoa_nome: r.nome,
    valor_total: Math.round(Number(r.total ?? 0) * 100) / 100,
  }))
}

async function previewTecnicos(tenantId: bigint, periodo: string): Promise<PreviewRow[]> {
  const { dataDe, dataAte } = monthBounds(periodo)
  // Tecnicos = installers (modelo principal) + users com perfil instalador/suporte
  const installerRows = await prisma.$queryRaw<Array<{ id: bigint; nome: string; total: unknown }>>`
    SELECT i.id, i.nome,
           COALESCE(SUM(CASE WHEN so.status = 'concluida' THEN so.valor ELSE 0 END), 0) AS total
    FROM installers i
    -- Pela data de CONCLUSAO, e nao pela de abertura (17/09/2026): uma OS
    -- aberta em 28/08 e concluida em 03/09 nao entrava em nenhum fechamento —
    -- em agosto ainda nao estava concluida, e em setembro nao tinha sido
    -- criada. O tecnico simplesmente nao recebia por ela. O fechamento de
    -- ponto (previewPontos) ja usava data_conclusao.
    LEFT JOIN service_orders so ON so.installer_id = i.id
      AND so.tenant_id = i.tenant_id
      AND so.data_conclusao BETWEEN ${dataDe} AND ${dataAte}
    WHERE i.tenant_id = ${tenantId} AND i.status = 'ativo'
    GROUP BY i.id, i.nome
    -- Ver a nota em previewVendedores: apelido no HAVING nao vale no PostgreSQL.
    HAVING COALESCE(SUM(CASE WHEN so.status = 'concluida' THEN so.valor ELSE 0 END), 0) > 0
    ORDER BY total DESC
  `
  // users com perfil instalador/suporte: sem fonte direta de valor a pagar,
  // entao retornamos 0 — o usuario pode ajustar manualmente via PUT.
  const userRows = await prisma.$queryRaw<Array<{ id: bigint; nome: string }>>`
    SELECT id, nome FROM users
    WHERE tenant_id = ${tenantId}
      AND status = 'ativo'
      AND perfil IN ('instalador', 'suporte')
    ORDER BY nome
  `
  return [
    ...installerRows.map((r) => ({
      pessoa_id: r.id,
      pessoa_origem: 'installers' as const,
      pessoa_nome: r.nome,
      valor_total: Math.round(Number(r.total ?? 0) * 100) / 100,
    })),
    ...userRows.map((r) => ({
      pessoa_id: r.id,
      pessoa_origem: 'users' as const,
      pessoa_nome: r.nome,
      valor_total: 0,
    })),
  ]
}

/**
 * INDICADOR — o cliente que trouxe outro cliente.
 *
 * ─── Quem e a "pessoa" aqui ──────────────────────────────────────────
 *
 * `referrals.indicador_client_id` aponta para `clients`: quem indica e um
 * CLIENTE, e nao um funcionario. Por isso `pessoa_origem = 'clients'` — origem
 * nova neste modulo, que ate hoje so conhecia gente da equipe.
 *
 * ─── O que a coluna `recompensa_aplicada` significa, e o que NAO ─────
 *
 * `POST /referrals/:id/credit` grava `recompensa_valor` **e**
 * `recompensa_aplicada = 1` na MESMA chamada. Ou seja: a marca quer dizer "o
 * valor foi decidido", e nao "o dinheiro saiu". Nao existe estado
 * intermediario.
 *
 * Filtrar por `recompensa_aplicada = 0` daria SEMPRE zero, e o fechamento do
 * indicador nasceria vazio parecendo correto — exatamente o tipo de silencio
 * que este modulo existe para acabar. Entao a soma e por DATA DE CONVERSAO, e
 * o fechamento e o extrato do que foi creditado no periodo.
 *
 * Quitar continua sendo ato humano, com `forma_pagamento` e comprovante — e e
 * ai que se registra se saiu em dinheiro ou como desconto na fatura dele.
 */
async function previewIndicadores(tenantId: bigint, periodo: string): Promise<PreviewRow[]> {
  const { dataDe, dataAte } = monthBounds(periodo)
  const rows = await prisma.$queryRaw<Array<{ id: bigint; nome: string; total: unknown }>>`
    SELECT c.id, c.nome,
           COALESCE(SUM(r.recompensa_valor), 0) AS total
    FROM referrals r
    JOIN clients c ON c.id = r.indicador_client_id AND c.tenant_id = r.tenant_id
    WHERE r.tenant_id = ${tenantId}
      AND r.status = 'convertido'
      AND r.data_conversao BETWEEN ${dataDe} AND ${dataAte}
    GROUP BY c.id, c.nome
    -- Ver a nota em previewVendedores: apelido no HAVING nao vale no PostgreSQL.
    HAVING COALESCE(SUM(r.recompensa_valor), 0) > 0
    ORDER BY total DESC
  `
  const clientes = rows.map((r) => ({
    pessoa_id: r.id,
    pessoa_origem: 'clients' as const,
    pessoa_nome: r.nome,
    valor_total: Math.round(Number(r.total ?? 0) * 100) / 100,
  }))
  const parceiros = await previewIndicadoresParceiros(tenantId, dataDe, dataAte)
  return [...clientes, ...parceiros].sort((a, b) => b.valor_total - a.valor_total)
}

/**
 * INDICADOR PARCEIRO — quem trouxe o lead sem ser cliente (desde 26/09/2026).
 *
 * Soma a recompensa CONGELADA no lead (`indicador_recompensa`), e nao o valor
 * combinado de hoje: ver `leads/indicacao-do-lead.ts`. Conta so lead ganho
 * (`status = 'convertido'`) com a conversao dentro do mes.
 *
 * `pessoa_origem = 'indicadores'`: os ids de `indicadores` e de `clients` sao
 * sequencias independentes e colidem — sem a origem, o parceiro 3 e o
 * cliente 3 virariam a mesma linha no fechamento, o mesmo defeito que ja
 * zerou o pagamento de tecnico (ver o unico de `payouts`).
 */
async function previewIndicadoresParceiros(tenantId: bigint, dataDe: Date, dataAte: Date): Promise<PreviewRow[]> {
  const rows = await prisma.$queryRaw<Array<{ id: bigint; nome: string; total: unknown }>>`
    SELECT i.id, i.nome,
           COALESCE(SUM(l.indicador_recompensa), 0) AS total
    FROM client_leads l
    JOIN indicadores i ON i.id = l.indicador_id AND i.tenant_id = l.tenant_id
    WHERE l.tenant_id = ${tenantId}
      AND l.status = 'convertido'
      AND l.data_conversao BETWEEN ${dataDe} AND ${dataAte}
    GROUP BY i.id, i.nome
    HAVING COALESCE(SUM(l.indicador_recompensa), 0) > 0
  `
  return rows.map((r) => ({
    pessoa_id: r.id,
    pessoa_origem: 'indicadores' as const,
    pessoa_nome: r.nome,
    valor_total: Math.round(Number(r.total ?? 0) * 100) / 100,
  }))
}

/**
 * PONTO DE INSTALACAO — a oficina parceira que hospedou o servico.
 *
 * ─── A conta e QUANTIDADE x PRECO, e nao a soma do valor da OS ───────
 *
 * O tecnico recebe `so.valor` (o preco daquele servico). O ponto tem preco
 * PROPRIO por instalacao (`valor_por_instalacao`) — o que ele cobra pelo espaco
 * e pela mao de obra dele nao e o que a empresa cobra do cliente.
 *
 * ─── Quais ordens contam: `exigeMontagem` ────────────────────────────
 *
 * O predicado ja existe no catalogo de tipos e diz exatamente "este servico
 * exige montar equipamento": instalacao e troca_equipamento sim; migracao,
 * manutencao, vistoria, retirada e suporte, nao.
 *
 * Nao usei `EFEITO.NOVA` — que e o criterio de COBRANCA — porque migracao
 * inicia a prestacao sem trabalho fisico nenhum ("apontar para a nossa
 * plataforma o aparelho que ja esta no carro"), e o ponto nao hospedou nada.
 * E nao contei toda ordem concluida porque a coluna se chama, e e,
 * valor_por_INSTALACAO.
 *
 * Ordens sem ponto nao entram: quem atendeu na casa do cliente nao usou
 * oficina nenhuma. O vinculo vem da COLUNA `installation_point_id` (v6.8.25) —
 * antes disso o relatorio adivinhava o ponto pelo nome dentro do endereco, e
 * uma apuracao de pagamento sobre aquilo pagaria a oficina errada.
 */
async function previewPontos(tenantId: bigint, periodo: string): Promise<PreviewRow[]> {
  const { dataDe, dataAte } = monthBounds(periodo)
  const tiposQueMontam = CHAVES_DE_TIPO.filter((c) => exigeMontagem(c))
  const rows = await prisma.$queryRaw<Array<{
    id: bigint; nome: string; instalacoes: bigint; unitario: unknown
  }>>`
    SELECT ip.id, ip.nome,
           COUNT(so.id) AS instalacoes,
           COALESCE(ip.valor_por_instalacao, 0) AS unitario
    FROM installation_points ip
    JOIN service_orders so ON so.installation_point_id = ip.id
      AND so.tenant_id = ip.tenant_id
      AND so.status = 'concluida'
      AND so.tipo_servico IN (${join(tiposQueMontam)})
      AND so.data_conclusao BETWEEN ${dataDe} AND ${dataAte}
    WHERE ip.tenant_id = ${tenantId} AND ip.status = 'ativo'
    GROUP BY ip.id, ip.nome, ip.valor_por_instalacao
    HAVING COUNT(so.id) > 0 AND COALESCE(ip.valor_por_instalacao, 0) > 0
    ORDER BY instalacoes DESC
  `
  return rows.map((r) => ({
    pessoa_id: r.id,
    pessoa_origem: 'installation_points' as const,
    pessoa_nome: r.nome,
    valor_total: Math.round(Number(r.instalacoes) * Number(r.unitario ?? 0) * 100) / 100,
  }))
}

/**
 * Um despachante, e nao um ternario.
 *
 * Com dois tipos, `tipo === 'vendedor' ? a : b` funcionava. Com quatro, ele
 * mandaria indicador e ponto para a apuracao de TECNICO em silencio — e o
 * fechamento sairia com o numero de outra pessoa, que e pior que sair vazio.
 */
const APURACAO: Record<
  z.infer<typeof TIPO>,
  (tenantId: bigint, periodo: string) => Promise<PreviewRow[]>
> = {
  vendedor: previewVendedores,
  tecnico: previewTecnicos,
  indicador: previewIndicadores,
  ponto: previewPontos,
}

// GET /payouts/preview
payoutsRouter.get('/payouts/preview', async (req, res, next) => {
  try {
    const tipo = TIPO.parse(req.query.tipo)
    const periodo = PERIODO.parse(req.query.periodo)
    const tenantId = BigInt(tid(req))
    const rows = await APURACAO[tipo](tenantId, periodo)
    success(res, { tipo, periodo, items: rows.map((r) => ({ ...r, pessoa_id: Number(r.pessoa_id) })) })
  } catch (e) { next(e) }
})

// GET /payouts
payoutsRouter.get('/payouts', async (req, res, next) => {
  try {
    const tipo = TIPO.parse(req.query.tipo)
    const periodo = PERIODO.parse(req.query.periodo)
    const tenantId = BigInt(tid(req))
    const items = await prisma.payouts.findMany({
      where: { tenant_id: tenantId, tipo, periodo },
      orderBy: { valor_total: 'desc' },
    })
    // KPIs agregados
    const total = items.reduce((s, p) => s + Number(p.valor_total ?? 0), 0)
    const pago  = items.reduce((s, p) => s + Number(p.valor_pago ?? 0), 0)
    const counts = {
      todos: items.length,
      pendente: items.filter((p) => p.status === 'pendente').length,
      parcial:  items.filter((p) => p.status === 'parcial').length,
      pago:     items.filter((p) => p.status === 'pago').length,
      cancelado: items.filter((p) => p.status === 'cancelado').length,
    }
    res.json({
      success: true,
      data: items,
      meta: {
        counts,
        total: Math.round(total * 100) / 100,
        pago:  Math.round(pago  * 100) / 100,
        pendente: Math.round((total - pago) * 100) / 100,
      },
    })
  } catch (e) { next(e) }
})

/** O que uma passada do `generate` fez com uma pessoa apurada. */
type EfeitoDaGeracao =
  | { efeito: 'criado' }
  | { efeito: 'atualizado' }
  | { efeito: 'apos_quitacao'; payout_id: bigint; status: string }

/**
 * Cria ou atualiza o fechamento de UMA pessoa apurada.
 *
 * Mora fora do handler porque o laco ja tem tres saidas e o `generate` passou
 * do teto de linhas da catraca de lint quando a terceira entrou.
 */
async function gerarFechamentoDe(
  tenantId: bigint, tipo: string, periodo: string, r: PreviewRow
): Promise<EfeitoDaGeracao> {
  const existing = await prisma.payouts.findFirst({
    // `pessoa_origem` ENTRA na busca. Sem ela, `installers.id` e `users.id`
    // colidem — sao sequencias independentes — e a segunda origem e tratada
    // como a mesma pessoa. Medido em 28/08/2026: o tecnico apurado em
    // R$ 540,00 (origem `installers`) era sobrescrito pela linha de `users`,
    // que vale sempre 0, e o fechamento saia pagando ZERO a quem trabalhou.
    // Sem erro em lugar nenhum: um zero se le como 'nao produziu neste mes'.
    where: {
      tenant_id: tenantId, tipo, periodo,
      pessoa_id: r.pessoa_id, pessoa_origem: r.pessoa_origem,
    },
  })

  if (!existing) {
    await prisma.payouts.create({
      data: {
        tenant_id: tenantId,
        tipo,
        pessoa_id: r.pessoa_id,
        pessoa_origem: r.pessoa_origem,
        pessoa_nome: r.pessoa_nome,
        periodo,
        valor_total: r.valor_total,
        valor_pago: 0,
        status: 'pendente',
        ciclo: 'mensal',
        created_at: new Date(),
        updated_at: new Date(),
      },
    })
    return { efeito: 'criado' }
  }

  // FECHAMENTO JA QUITADO NAO E REESCRITO (09/10/2026).
  //
  // Isto reescrevia `valor_total` de qualquer fechamento existente, inclusive
  // de um ja `pago`. Como a apuracao so soma comissao PENDENTE, uma comissao
  // que nascesse no mesmo mes depois do pagamento (a ativacao de outra placa,
  // por exemplo) fazia o "Gerar / Atualizar" trocar o valor do fechamento
  // quitado pelo da comissao nova: o cartao passava a dizer "pago, R$ 5,00"
  // quando tinham saido R$ 9,98, e o registro do que foi pago de fato sumia.
  //
  // Perder o valor pago e o passo anterior a pagar duas vezes: quem reabre um
  // fechamento com valor trocado nao tem como saber quanto ja saiu. O que foi
  // quitado fica como esta, e o valor apurado depois e devolvido na resposta
  // para a tela mostrar — em vez de entrar por cima, calado.
  if (existing.status === 'pago' || existing.status === 'parcial') {
    return { efeito: 'apos_quitacao', payout_id: existing.id, status: existing.status }
  }

  // Atualiza valor_total apenas; preserva status/forma/comprovante/nf.
  await prisma.payouts.update({
    where: { id: existing.id },
    data: {
      valor_total: r.valor_total,
      pessoa_nome: r.pessoa_nome,
      pessoa_origem: r.pessoa_origem,
      updated_at: new Date(),
    },
  })
  return { efeito: 'atualizado' }
}

// POST /payouts/generate
payoutsRouter.post('/payouts/generate', async (req, res, next) => {
  try {
    const tipo = TIPO.parse(req.body?.tipo)
    const periodo = PERIODO.parse(req.body?.periodo)
    const tenantId = BigInt(tid(req))
    const rows = await APURACAO[tipo](tenantId, periodo)

    let created = 0, updated = 0
    /** Fechamentos ja quitados com valor apurado DEPOIS — nao sao tocados. */
    const aposQuitacao: Array<Record<string, unknown>> = []

    for (const r of rows) {
      const r2 = await gerarFechamentoDe(tenantId, tipo, periodo, r)
      if (r2.efeito === 'criado') created++
      else if (r2.efeito === 'atualizado') updated++
      else {
        aposQuitacao.push({
          payout_id: Number(r2.payout_id),
          pessoa_nome: r.pessoa_nome,
          valor_apurado_depois: r.valor_total,
          status: r2.status,
        })
      }
    }

    success(res, {
      tipo, periodo, created, updated, total_pessoas: rows.length,
      apos_quitacao: aposQuitacao,
    })
  } catch (e) { next(e) }
})

// POST /payouts (cria 1 manualmente)
const createSchema = z.object({
  tipo: TIPO,
  pessoa_id: z.union([z.number(), z.string()]),
  pessoa_origem: z.string().optional().nullable(),
  pessoa_nome: z.string().min(1),
  periodo: PERIODO,
  valor_total: z.union([z.number(), z.string()]),
  ciclo: z.string().optional(),
  observacao: z.string().optional().nullable(),
})

payoutsRouter.post('/payouts', async (req, res, next) => {
  try {
    const input = createSchema.parse(req.body ?? {})
    const tenantId = BigInt(tid(req))
    // `pessoa_id` e polimorfico: nao ha FK que o proteja. Ver core/vinculos.ts.
    await exigirPessoaDoFechamento(input.tipo, Number(input.pessoa_id), tenantId, input.pessoa_origem)
    const item = await prisma.payouts.create({
      data: {
        tenant_id: tenantId,
        tipo: input.tipo,
        pessoa_id: BigInt(Number(input.pessoa_id)),
        pessoa_origem: input.pessoa_origem ?? null,
        pessoa_nome: input.pessoa_nome,
        periodo: input.periodo,
        valor_total: Number(input.valor_total),
        valor_pago: 0,
        status: 'pendente',
        ciclo: input.ciclo ?? 'mensal',
        observacao: input.observacao ?? null,
        created_at: new Date(),
        updated_at: new Date(),
      },
    })
    success(res, item, 'Fechamento criado.', 201)
  } catch (e) {
    // A tabela tem UNIQUE em (tenant_id, tipo, pessoa_id, periodo) — e a
    // trava que impede pagar a mesma pessoa duas vezes pelo mesmo mes. Sem
    // este tratamento a violacao subia como erro nao previsto e o usuario via
    // "Erro interno do servidor", sem entender que o fechamento ja existia.
    if (ehViolacaoDeUnicidade(e)) {
      next(errors.conflict('Já existe fechamento para esta pessoa neste período.'))
      return
    }
    next(e)
  }
})

const updateSchema = z.object({
  valor_total: z.union([z.number(), z.string()]).optional(),
  valor_pago: z.union([z.number(), z.string()]).optional(),
  status: z.enum(['pendente', 'parcial', 'pago', 'cancelado']).optional(),
  forma_pagamento: z.string().max(30).optional().nullable(),
  ciclo: z.string().max(20).optional(),
  // `comprovante_url` e `nf_url` SAIRAM daqui em 05/09/2026, e nao por
  // arrumacao: elas eram texto livre vindo do cliente, e e delas que
  // `baixarAnexo` tira o arquivo a entregar. Um admin podia gravar no PROPRIO
  // fechamento o nome de um anexo de OUTRA empresa e baixa-lo por
  // `GET /payouts/:id/comprovante` — a checagem de tenant do download confere
  // a quem pertence o FECHAMENTO, e o fechamento era dele mesmo.
  //
  // Quem escreve as duas colunas passa a ser so o upload
  // (`POST /payouts/:id/upload-comprovante` e `.../upload-nf`), que gera o
  // nome e ja sabe de quem e. Nenhuma tela mandava esses campos no PUT
  // (conferido no painel e no app), e o zod descarta chave desconhecida em
  // vez de recusar — cliente antigo que insista nao quebra, so nao decide
  // mais qual arquivo o servidor entrega.
  observacao: z.string().optional().nullable(),
  data_pagamento: z.string().optional().nullable(),
})

payoutsRouter.put('/payouts/:id', async (req, res, next) => {
  try {
    const id = BigInt(Number(req.params.id))
    const tenantId = BigInt(tid(req))
    const input = updateSchema.parse(req.body ?? {})
    const exists = await prisma.payouts.findFirst({ where: { id, tenant_id: tenantId }, select: { id: true } })
    if (!exists) throw errors.notFound('Fechamento não encontrado.')

    const data: Record<string, unknown> = { updated_at: new Date() }
    if ('valor_total' in input && input.valor_total !== undefined) data.valor_total = Number(input.valor_total)
    if ('valor_pago' in input && input.valor_pago !== undefined) data.valor_pago = Number(input.valor_pago)
    if ('status' in input) data.status = input.status
    if ('forma_pagamento' in input) data.forma_pagamento = input.forma_pagamento
    if ('ciclo' in input && input.ciclo !== undefined) data.ciclo = input.ciclo
    if ('observacao' in input) data.observacao = input.observacao
    if ('data_pagamento' in input && input.data_pagamento) data.data_pagamento = new Date(input.data_pagamento)

    // Auto-marca pago/parcial conforme valores se status nao foi forcado
    if (!('status' in input) && ('valor_pago' in input || 'valor_total' in input)) {
      const current = await prisma.payouts.findUnique({ where: { id } })
      if (current) {
        const vt = Number(data.valor_total ?? current.valor_total)
        const vp = Number(data.valor_pago ?? current.valor_pago)
        if (vp >= vt && vt > 0) data.status = 'pago'
        else if (vp > 0) data.status = 'parcial'
        else data.status = 'pendente'
      }
    }

    const item = await prisma.payouts.update({ where: { id }, data })

    // Fechamento de vendedor QUITADO marca as comissoes do periodo como pagas.
    //
    // E aqui que a comissao muda de status: desde 09/10/2026 nao ha outro
    // caminho. Enquanto o botao "$" da tela de Vendedores existiu, sem isto
    // ele tornaria a apurar no mes seguinte o que o fechamento ja tinha pago.
    if (data.status === 'pago' && item.tipo === 'vendedor' && item.pessoa_origem === 'sellers') {
      const { dataDe, dataAte } = monthBounds(item.periodo)
      const marcadas = await prisma.seller_commissions.updateMany({
        where: {
          tenant_id: tenantId,
          seller_id: item.pessoa_id,
          status: 'pendente',
          created_at: { gte: dataDe, lte: dataAte },
        },
        data: { status: 'pago', data_recebido: data.data_pagamento as Date ?? new Date(), updated_at: new Date() },
      })
      if (marcadas.count) {
        logger.info(
          {
            evento: 'comissoes_quitadas_pelo_fechamento', tenant_id: Number(tenantId),
            payout_id: Number(id), seller_id: Number(item.pessoa_id), quantas: marcadas.count,
          },
          'comissoes do periodo marcadas como pagas pelo fechamento'
        )
      }
    }

    success(res, item, 'Fechamento atualizado.')
  } catch (e) { next(e) }
})

payoutsRouter.delete('/payouts/:id', async (req, res, next) => {
  try {
    const id = BigInt(Number(req.params.id))
    const tenantId = BigInt(tid(req))
    // O filtro por tenant ja protege o dado — nada de outra empresa e apagado.
    // Mas responder "removido" sem ter removido nada engana quem chamou: a
    // tela dava baixa de um fechamento que continuava la. Agora o resultado
    // reflete o que aconteceu de fato.
    const { count } = await prisma.payouts.deleteMany({ where: { id, tenant_id: tenantId } })
    if (count === 0) throw errors.notFound('Fechamento não encontrado.')
    success(res, null, 'Fechamento removido.')
  } catch (e) { next(e) }
})

// Upload helpers
async function handleUpload(req: import('express').Request, kind: 'comprovante' | 'nf') {
  const id = BigInt(Number(req.params.id))
  const tenantId = BigInt(tid(req))
  const exists = await prisma.payouts.findFirst({ where: { id, tenant_id: tenantId }, select: { id: true } })
  if (!exists) throw errors.notFound('Fechamento não encontrado.')
  const file = (req as unknown as { file?: Express.Multer.File }).file
  if (!file) throw errors.unprocessable('Arquivo não enviado.')
  const ext = ALLOWED_MIME[file.mimetype] ?? '.bin'
  const filename = `${tenantId}-${id}-${kind}-${crypto.randomBytes(6).toString('hex')}${ext}`
  const fullPath = path.join(PAYOUTS_DIR, filename)
  fs.writeFileSync(fullPath, file.buffer)
  const url = `/uploads/payouts/${filename}`
  await prisma.payouts.update({
    where: { id },
    data: { [kind === 'comprovante' ? 'comprovante_url' : 'nf_url']: url, updated_at: new Date() },
  })
  return url
}

payoutsRouter.post('/payouts/:id/upload-comprovante', receberArquivo(upload), async (req, res, next) => {
  try {
    const url = await handleUpload(req, 'comprovante')
    success(res, { comprovante_url: url }, 'Comprovante anexado.')
  } catch (e) { next(e) }
})

payoutsRouter.post('/payouts/:id/upload-nf', receberArquivo(upload), async (req, res, next) => {
  try {
    const url = await handleUpload(req, 'nf')
    success(res, { nf_url: url }, 'Nota fiscal anexada.')
  } catch (e) { next(e) }
})

// ============================================================
// DOWNLOAD DE ANEXO — com validacao de tenant
//
// O upload sempre conferiu a quem pertence o fechamento, mas o download nao
// existia: os arquivos eram lidos direto de /uploads/ pelo nginx, SEM passar
// pelo Node e portanto sem autenticacao nenhuma. Comprovante de pagamento e
// nota fiscal sao documentos financeiros — quem tivesse a URL, de qualquer
// tenant ou de fora da empresa, abria o arquivo.
//
// O nome do arquivo tem 6 bytes aleatorios, o que dificulta adivinhar, mas
// isso e obscuridade, nao controle de acesso: a URL nunca expira, nao pode ser
// revogada, e vaza com facilidade (historico do navegador, log de proxy,
// encaminhamento de link, ex-funcionario).
//
// Esta rota resolve o lado da aplicacao. Para fechar de verdade, o
// `location /uploads/` do nginx precisa deixar de servir a pasta payouts —
// esta anotado no relatorio como pendencia de infraestrutura.
// ============================================================

/** Impede que `..` ou barra no nome escapem do diretorio de anexos. */
function nomeDeArquivoSeguro(url: string | null): string | null {
  if (!url) return null
  const nome = path.basename(url)
  return nome && !nome.includes('..') && nome !== '.' ? nome : null
}

async function baixarAnexo(
  req: import('express').Request,
  res: import('express').Response,
  kind: 'comprovante' | 'nf'
) {
  const id = BigInt(Number(req.params.id))
  const tenantId = BigInt(tid(req))

  // A checagem que faltava: o fechamento tem que ser DESTE tenant.
  const payout = await prisma.payouts.findFirst({
    where: { id, tenant_id: tenantId },
    select: { comprovante_url: true, nf_url: true },
  })
  if (!payout) throw errors.notFound('Fechamento não encontrado.')

  const nome = nomeDeArquivoSeguro(kind === 'comprovante' ? payout.comprovante_url : payout.nf_url)
  if (!nome) throw errors.notFound('Anexo não encontrado.')

  // O ARQUIVO tambem tem de ser desta empresa, e nao so o fechamento.
  //
  // `handleUpload` nomeia sempre `<tenant>-<payout>-<tipo>-<aleatorio>.<ext>`,
  // entao o dono esta no proprio nome. A conferencia acima olha de quem e o
  // FECHAMENTO; enquanto o valor da coluna pudesse vir do corpo do PUT, apontar
  // o proprio fechamento para o anexo de outra empresa passava por ela inteira.
  // O campo saiu do PUT em 05/09/2026 — isto aqui e o que fecha as linhas que
  // ja estivessem gravadas, e vale para qualquer caminho futuro de escrita.
  if (!nome.startsWith(`${tenantId}-`)) {
    throw errors.notFound('Anexo não encontrado.')
  }

  const caminho = path.join(PAYOUTS_DIR, nome)
  if (!caminho.startsWith(PAYOUTS_DIR) || !fs.existsSync(caminho)) {
    throw errors.notFound('Anexo não encontrado.')
  }

  res.setHeader('Content-Disposition', `attachment; filename="${kind}-${id}${path.extname(nome)}"`)
  res.sendFile(caminho)
}

payoutsRouter.get('/payouts/:id/comprovante', async (req, res, next) => {
  try { await baixarAnexo(req, res, 'comprovante') } catch (e) { next(e) }
})

payoutsRouter.get('/payouts/:id/nf', async (req, res, next) => {
  try { await baixarAnexo(req, res, 'nf') } catch (e) { next(e) }
})
