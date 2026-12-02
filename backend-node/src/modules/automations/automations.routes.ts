import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../../config/database.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'
import { success, errors } from '../../core/response.js'
import { hojeComoDia, somarDias, formatarDia, diasDeAtraso } from '../../core/dates.js'
import { processarFilaDoTenant } from '../../workers/fila-whatsapp.js'
import { gerarFaturasDoTenant } from '../../workers/faturas-recorrentes.js'
import { estadoDosJobs } from '../../workers/agendador.js'

export const automationsRouter = Router()
automationsRouter.use('/automations', requireAuth, requireTenant, requireProfile('admin'))

function tid(req: { auth?: { tenantId: number | null; userId: number } }): { tenantId: number; userId: number } {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return { tenantId: req.auth.tenantId, userId: req.auth.userId }
}

function fmtMoney(n: number): string {
  return n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}
// `vencimento` e coluna DATE, ancorada em meia-noite UTC. toLocaleDateString
// reinterpreta esse instante no fuso local e, a oeste de UTC, mostra o dia
// ANTERIOR — a mensagem enviada ao cliente saia com a data errada.
const fmtDate = formatarDia

// ============================================================
// MARCAR INADIMPLENTE
//
// ─── Tres coisas se chamavam "bloqueio", e faziam coisas diferentes ───
//
//   1. esta rota                muda `clients.status` para `inadimplente`.
//                               O veiculo continua sendo rastreado e continua
//                               andando. NADA sai para a plataforma.
//   2. a acao `bloquear` da     poe `disabled: true` no dispositivo: o cliente
//      regua de cobranca        para de ser RASTREADO. O veiculo continua
//                               andando.
//   3. POST /tracking/command   manda `engineStop` — o unico que corta o motor.
//      (sem tela ate hoje)
//
// A tela de Automacoes anunciava esta rota como "Bloquear Inadimplentes /
// Bloqueia clientes com faturas vencidas", em vermelho e com icone de alerta.
// Quem clicasse teria toda razao em acreditar que os carros pararam. Nenhum
// parou, e nenhum deixou de ser rastreado: mudou um rotulo no CRM.
//
// O nome honesto e `marcar-inadimplentes`. `block-overdue` continua atendendo
// porque e caminho publicado, e some da tela.
//
// Nao entra bloqueio de verdade aqui de proposito. Cortar motor de veiculo em
// movimento e risco fisico, e faze-lo em lote, por cron, sem ninguem no meio,
// e a pior forma possivel de faze-lo.
// ============================================================
const marcarInadimplentes: import('express').RequestHandler = async (req, res, next) => {
  try {
    const { tenantId, userId } = tid(req)
    const dias = Number((req.body as Record<string, unknown>)?.dias ?? 15) || 15
    // Corte comparado com a coluna DATE `vencimento`: precisa ser um dia civil
    // ancorado em UTC. Com meia-noite local, o limite escorregava e faturas do
    // dia de fronteira entravam na lista de bloqueio um dia antes.
    const corte = somarDias(hojeComoDia(), -dias)

    const clientes = await prisma.$queryRaw<Array<{ id: bigint; nome: string; telefone: string | null; faturas_atrasadas: bigint; vencimento_mais_antigo: Date | null }>>`
      SELECT c.id, c.nome, c.telefone,
             COUNT(inv.id) AS faturas_atrasadas,
             MIN(inv.vencimento) AS vencimento_mais_antigo
      FROM clients c
      JOIN invoices inv ON inv.client_id = c.id AND inv.tenant_id = c.tenant_id
      WHERE c.tenant_id = ${BigInt(tenantId)} AND c.status = 'ativo'
        AND inv.status = 'pendente' AND inv.vencimento < ${corte}
      GROUP BY c.id, c.nome, c.telefone
    `

    let marcados = 0
    for (const cli of clientes) {
      await prisma.$transaction([
        prisma.clients.update({
          where: { id: cli.id },
          data: { status: 'inadimplente', updated_at: new Date() },
        }),
        prisma.client_status_history.create({
          data: {
            tenant_id: BigInt(tenantId),
            client_id: cli.id,
            user_id: BigInt(userId),
            status_anterior: 'ativo',
            status_novo: 'inadimplente',
            // O motivo dizia "Bloqueio automatico". Seis meses depois, quem
            // lesse o historico do cliente concluiria que o veiculo dele ficou
            // parado naquele dia — e nao ficou.
            motivo: `Marcado inadimplente automaticamente: ${Number(cli.faturas_atrasadas)} fatura(s) vencida(s) ha mais de ${dias} dias`,
            created_at: new Date(),
          },
        }),
      ])
      marcados++
    }

    success(res, {
      marcados,
      // Nome antigo do contador, mantido para nao quebrar quem ja o le.
      bloqueados: marcados,
      dias_tolerancia: dias,
      // Dito na resposta, e nao so na tela: quem chama a API por fora tambem
      // precisa saber que o veiculo nao parou.
      efeito: 'Somente o status no CRM. O veículo continua sendo rastreado e continua circulando.',
      clientes: clientes.map((c) => ({ ...c, id: Number(c.id), faturas_atrasadas: Number(c.faturas_atrasadas) })),
    }, marcados === 1
      ? '1 cliente marcado como inadimplente. Nenhum veiculo foi bloqueado.'
      : `${marcados} clientes marcados como inadimplentes. Nenhum veículo foi bloqueado.`)
  } catch (e) { next(e) }
}

automationsRouter.post('/automations/marcar-inadimplentes', marcarInadimplentes)
/** @deprecated O nome prometia bloqueio de veiculo. Use `marcar-inadimplentes`. */
automationsRouter.post('/automations/block-overdue', marcarInadimplentes)

// POST /automations/generate-invoices
automationsRouter.post('/automations/generate-invoices', async (req, res, next) => {
  try {
    const { tenantId } = tid(req)
    // Mesma regra do job diario `faturas-recorrentes`. A consulta e que garante
    // a idempotencia: clicar duas vezes no mesmo mes nao gera nada na segunda.
    const r = await gerarFaturasDoTenant(tenantId, { manual: true })
    success(res, { faturas_geradas: r.geradas, vencimento: r.vencimento }, `Geradas ${r.geradas} fatura(s) recorrente(s).`)
  } catch (e) { next(e) }
})

// POST /automations/notify-overdue
automationsRouter.post('/automations/notify-overdue', async (req, res, next) => {
  try {
    const { tenantId } = tid(req)
    const hoje = hojeComoDia()

    // `DATEDIFF` e exclusivo do MySQL — os dias de atraso passam a ser
    // calculados aqui, com a mesma regra de dia civil do resto do sistema.
    const faturas = await prisma.$queryRaw<Array<{ id: bigint; nome: string; telefone: string | null; invoice_id: bigint; valor: unknown; vencimento: Date }>>`
      SELECT c.id, c.nome, c.telefone, inv.id AS invoice_id, inv.valor, inv.vencimento
      FROM invoices inv
      JOIN clients c ON c.id = inv.client_id AND c.tenant_id = inv.tenant_id
      WHERE inv.tenant_id = ${BigInt(tenantId)} AND inv.status = 'pendente' AND inv.vencimento < ${hoje}
        AND c.telefone IS NOT NULL AND c.telefone != ''
      ORDER BY inv.vencimento ASC
    `

    let enfileiradas = 0
    for (const f of faturas) {
      const valor = Number(f.valor ?? 0)
      const venc = f.vencimento ?? hoje
      const atraso = f.vencimento ? diasDeAtraso(f.vencimento, hoje) : 0
      const texto =
        `Ola ${f.nome}, identificamos que sua fatura no valor de R$ ${fmtMoney(valor)} ` +
        `venceu em ${fmtDate(venc)} (${atraso} dias). ` +
        `Por favor, regularize para evitar suspensao do servico.`
      await prisma.whatsapp_queue.create({
        data: {
          tenant_id: BigInt(tenantId),
          numero: f.telefone ?? '',
          cliente_nome: f.nome,
          texto,
          invoice_id: f.invoice_id,
          status: 'pendente',
          created_at: new Date(),
        },
      })
      enfileiradas++
    }

    success(res, { mensagens_enfileiradas: enfileiradas, faturas_vencidas: faturas.length },
      `${enfileiradas} mensagem(ns) adicionada(s) a fila do WhatsApp.`)
  } catch (e) { next(e) }
})

// POST /automations/notify-due-soon
automationsRouter.post('/automations/notify-due-soon', async (req, res, next) => {
  try {
    const { tenantId } = tid(req)
    const dias = Number((req.body as Record<string, unknown>)?.dias ?? 3) || 3

    const faturas = await prisma.$queryRaw<Array<{ id: bigint; nome: string; telefone: string | null; invoice_id: bigint; valor: unknown; vencimento: Date }>>`
      SELECT c.id, c.nome, c.telefone, inv.id AS invoice_id, inv.valor, inv.vencimento
      FROM invoices inv
      JOIN clients c ON c.id = inv.client_id AND c.tenant_id = inv.tenant_id
      WHERE inv.tenant_id = ${BigInt(tenantId)} AND inv.status = 'pendente'
        AND inv.vencimento BETWEEN ${hojeComoDia()} AND ${somarDias(hojeComoDia(), dias)}
        AND c.telefone IS NOT NULL AND c.telefone != ''
      ORDER BY inv.vencimento ASC
    `

    let enfileiradas = 0
    for (const f of faturas) {
      const valor = Number(f.valor ?? 0)
      const venc = f.vencimento ? new Date(f.vencimento) : new Date()
      const texto =
        `Ola ${f.nome}, lembramos que sua fatura no valor de R$ ${fmtMoney(valor)} ` +
        `vence em ${fmtDate(venc)}. ` +
        `Evite atrasos e mantenha seu servico ativo!`
      await prisma.whatsapp_queue.create({
        data: {
          tenant_id: BigInt(tenantId),
          numero: f.telefone ?? '',
          cliente_nome: f.nome,
          texto,
          invoice_id: f.invoice_id,
          status: 'pendente',
          created_at: new Date(),
        },
      })
      enfileiradas++
    }

    success(res, { mensagens_enfileiradas: enfileiradas, dias_antecedencia: dias },
      `${enfileiradas} lembrete(s) adicionado(s) a fila do WhatsApp.`)
  } catch (e) { next(e) }
})

// POST /automations/process-whatsapp-queue
//
// Disparo manual do MESMO worker que o agendador roda sozinho. Continua
// existindo porque quem acabou de configurar o numero quer ver a fila andar
// agora, sem esperar o proximo tick — e porque, com o agendador desligado,
// e a unica forma de escoar a fila.
//
// A reserva do lote (status `enviando`) e o que faz este clique conviver com
// o tick: os dois podem cair na mesma fila sem enviar a mesma mensagem duas
// vezes. Ver src/workers/fila-whatsapp.ts.
automationsRouter.post('/automations/process-whatsapp-queue', async (req, res, next) => {
  try {
    const { tenantId } = tid(req)
    const r = await processarFilaDoTenant(tenantId)
    if (r.sem_integracao) throw errors.unprocessable('WhatsApp não configurado.')

    const total = r.enviadas + r.adiadas + r.desistidas
    success(
      res,
      { total_fila: total, enviadas: r.enviadas, adiadas: r.adiadas, erros: r.desistidas, destravadas: r.destravadas },
      `Processadas ${r.enviadas} mensagem(ns), ${r.adiadas} adiada(s), ${r.desistidas} erro(s).`
    )
  } catch (e) { next(e) }
})

// GET /automations/workers
//
// O que o agendador esta fazendo. Sem esta rota, "o worker esta rodando?" so
// se responde entrando no container e lendo log — que foi como estas tarefas
// passaram meses paradas sem ninguem notar.
automationsRouter.get('/automations/workers', async (_req, res, next) => {
  try {
    success(res, estadoDosJobs().map((j) => ({ ...j, ultimo_resultado: semListaDeEmpresas(j.ultimo_resultado) })))
  } catch (e) { next(e) }
})

/**
 * O resultado do job, com as LISTAS trocadas pela contagem.
 *
 * O agendador roda para TODAS as empresas, e os jobs de sincronizacao guardam
 * no resultado quais ids de empresa falharam, estao sem integracao ou
 * atrasados (`sync-posicoes`, `sync-eventos`). Esta rota e do admin de UMA
 * empresa, e ate 16/09/2026 devolvia essas listas inteiras — ids e quantidade
 * de clientes da plataforma que nao sao dele. A tela so exibe contadores
 * (`resumoDoResultado` em Automations.jsx), entao o numero basta; a lista
 * completa continua em `/admin/observabilidade`, que e do super_admin.
 */
function semListaDeEmpresas(resultado: unknown): unknown {
  if (!resultado || typeof resultado !== 'object' || Array.isArray(resultado)) return resultado
  return Object.fromEntries(
    Object.entries(resultado as Record<string, unknown>).map(([k, v]) => [k, Array.isArray(v) ? v.length : v])
  )
}

// POST /automations/notify-payment
const notifyPaymentSchema = z.object({ invoice_id: z.coerce.number().int().positive() })

automationsRouter.post('/automations/notify-payment', async (req, res, next) => {
  try {
    const { tenantId } = tid(req)
    const input = notifyPaymentSchema.parse(req.body ?? {})

    const rows = await prisma.$queryRaw<Array<{ nome: string; telefone: string | null; valor: unknown; vencimento: Date | null }>>`
      SELECT c.nome, c.telefone, inv.valor, inv.vencimento
      FROM invoices inv JOIN clients c ON c.id = inv.client_id AND c.tenant_id = inv.tenant_id
      WHERE inv.id = ${BigInt(input.invoice_id)} AND inv.tenant_id = ${BigInt(tenantId)}
    `
    const data = rows[0]
    if (!data || !data.telefone) throw errors.unprocessable('Fatura ou telefone não encontrado.')

    const valor = Number(data.valor ?? 0)
    const texto =
      `Ola ${data.nome}, confirmamos o recebimento do pagamento de R$ ${fmtMoney(valor)} ref. fatura #${input.invoice_id}. Obrigado!`

    await prisma.whatsapp_queue.create({
      data: {
        tenant_id: BigInt(tenantId),
        numero: data.telefone,
        cliente_nome: data.nome,
        texto,
        invoice_id: BigInt(input.invoice_id),
        status: 'pendente',
        created_at: new Date(),
      },
    })

    success(res, null, 'Notificação de pagamento enfileirada.')
  } catch (e) { next(e) }
})
