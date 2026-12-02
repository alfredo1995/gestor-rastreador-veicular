// O Prisma devolve BigInt para colunas UnsignedBigInt e JSON.stringify lanca
// erro nesse tipo. O patch precisa estar carregado ANTES de qualquer resposta
// ser serializada. Ele morava so no server.ts, o que fazia createApp() sozinho
// (testes, outro entrypoint, worker) responder 500 em toda rota que devolve id
// cru do Prisma. Importando aqui, o app fica autossuficiente.
import './utils/bigint.js'
import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import { pinoHttp } from 'pino-http'
import { env } from './config/env.js'
import { logger, urlSemSegredo } from './utils/logger.js'
import { errorHandler, notFoundHandler } from './middleware/error.js'
import { authRouter } from './modules/auth/auth.routes.js'
import { healthRouter } from './modules/health/health.routes.js'
import { tenantsRouter } from './modules/tenants/tenants.routes.js'
import { usersRouter } from './modules/users/users.routes.js'
import { platformPlansRouter } from './modules/platform-plans/platform-plans.routes.js'
import { observabilidadeRouter } from './modules/observabilidade/observabilidade.routes.js'
import { totpRouter } from './modules/auth/totp.routes.js'
import { dashboardRouter } from './modules/dashboard/dashboard.routes.js'
import { clientsRouter } from './modules/clients/clients.routes.js'
import { vehiclesRouter } from './modules/vehicles/vehicles.routes.js'
import { devicesRouter } from './modules/devices/devices.routes.js'
import { deviceModelsRouter } from './modules/device-models/device-models.routes.js'
import { vehicleAssemblyRouter } from './modules/vehicle-assembly/vehicle-assembly.routes.js'
import { serviceOrdersRouter } from './modules/service-orders/service-orders.routes.js'
import { installationPointsRouter } from './modules/installation-points/installation-points.routes.js'
import { installersRouter } from './modules/installers/installers.routes.js'
import { indicadoresRouter } from './modules/indicadores/indicadores.routes.js'
import { sellersRouter } from './modules/sellers/sellers.routes.js'
import { invoicesRouter } from './modules/invoices/invoices.routes.js'
import { expensesRouter } from './modules/expenses/expenses.routes.js'
import { cashflowRouter } from './modules/cashflow/cashflow.routes.js'
import { plansRouter } from './modules/plans/plans.routes.js'
import { trackingRouter } from './modules/tracking/tracking.routes.js'
import { geofencesRouter } from './modules/geofences/geofences.routes.js'
import { syncRouter } from './modules/sync/sync.routes.js'
import { migrationRouter } from './modules/migration/migration.routes.js'
import { fornecedoresRouter } from './modules/fornecedores/fornecedores.routes.js'
import { operadorasRouter } from './modules/operadoras/operadoras.routes.js'
import { tecnologiasRouter } from './modules/tecnologias/tecnologias.routes.js'
import { apnsRouter } from './modules/apns/apns.routes.js'
import { pacotesMbRouter } from './modules/pacotes-mb/pacotes-mb.routes.js'
import { chipsRouter } from './modules/chips/chips.routes.js'
import { contractsRouter, contractsPublicRouter } from './modules/contracts/contracts.routes.js'
import { supportTicketsRouter } from './modules/support-tickets/support-tickets.routes.js'
import { notificationsRouter } from './modules/notifications/notifications.routes.js'
import { automationsRouter } from './modules/automations/automations.routes.js'
import { whatsappRouter } from './modules/whatsapp/whatsapp.routes.js'
import { privacidadeRouter } from './modules/privacidade/privacidade.routes.js'
import { smsRouter } from './modules/sms/sms.routes.js'
import { asaasRouter } from './modules/billing/asaas.routes.js'
import { fiscalRouter } from './modules/fiscal/fiscal.routes.js'
import { botRouter, botPublicRouter } from './modules/bot/bot.routes.js'
import { platesRouter } from './modules/plates/plates.routes.js'
import { clientPortalRouter } from './modules/client-portal/client-portal.routes.js'
import { faturaPublicaRouter } from './modules/client-portal/fatura-publica.routes.js'
import { marcaRouter } from './modules/marca/marca.routes.js'
import { webhooksRouter } from './modules/webhooks/webhooks.routes.js'
import { settingsRouter } from './modules/settings/settings.routes.js'
import { empresaRouter, empresaAdminRouter } from './modules/empresa/empresa.routes.js'
import { precosRouter } from './modules/precos/precos.routes.js'
import { cobrancasRouter } from './modules/cobrancas/cobrancas.routes.js'
import { integrationsRouter } from './modules/integrations/integrations.routes.js'
import { reportsRouter } from './modules/reports/reports.routes.js'
import { bulkImportRouter } from './modules/bulk-import/bulk-import.routes.js'
import { payoutsRouter } from './modules/payouts/payouts.routes.js'
import { reajusteRouter } from './modules/reajuste/reajuste.routes.js'
import { leadsRouter } from './modules/leads/leads.routes.js'
import { dunningRouter } from './modules/dunning/dunning.routes.js'
import { agendaRouter } from './modules/agenda/agenda.routes.js'
import { npsPublicRouter, npsRouter } from './modules/nps/nps.routes.js'
import { referralsPublicRouter, referralsRouter } from './modules/referrals/referrals.routes.js'
import { registrarMotivoDaAcao } from './middleware/motivo-da-acao.js'
import { registrarNaTrilha } from './middleware/trilha-de-auditoria.js'
import { auditoriaRouter } from './modules/auditoria/auditoria.routes.js'

/**
 * As rotas que respondem SEM sessao.
 *
 * Estao numa funcao propria, e nao soltas em `createApp`, porque a ORDEM entre
 * esta e `montarRotasAutenticadas` e a protecao: no Express o que vale e a
 * ordem de montagem, e `registrarMotivoDaAcao` entra ENTRE as duas. Com tudo
 * no mesmo corpo, quem precisasse acrescentar uma rota publica encontrava um
 * bloco de sessenta linhas e tinha metade de chance de por a linha do lado
 * errado da fronteira — do lado de la, o portal do cliente passaria a exigir
 * uma sessao que ele nunca tem.
 */
function montarRotasPublicas(api: express.Router): void {
  api.use(healthRouter)
  // /marca — nome, logo e icone DO DOMINIO, para a aba e o PWA. E pedida
  // antes de existir login, entao nao pode depender de sessao nenhuma.
  api.use(marcaRouter)
  api.use(contractsPublicRouter)  // /contracts/sign/:token (GET + POST)
  api.use(npsPublicRouter)        // /nps/:token (publico, resposta do cliente)
  api.use(referralsPublicRouter)  // /portal/indique/:code (publico, landing de indicacao)
  api.use(botPublicRouter)        // POST /bot/webhook (sem auth)
  api.use(webhooksRouter)         // POST /webhooks/payments (sem auth)
  // /portal/fatura/:token — a fatura que o cliente abre pelo link da regua.
  // Vem ANTES do clientPortalRouter de proposito: aquele exige
  // X-Tenant-Token, e um segredo da empresa nao cabe numa pagina de
  // navegador. Ver modules/client-portal/fatura-publica.routes.ts.
  api.use(faturaPublicaRouter)
  api.use(clientPortalRouter)     // /portal/* (auth via X-Tenant-Token + X-Client-Doc)
  api.use(authRouter)
}

/**
 * As rotas que exigem sessao. Cada router traz a propria corrente
 * `requireAuth -> requireTenant -> requireProfile`; o que esta funcao garante e
 * que nenhuma delas seja alcancada antes dos middlewares montados acima.
 */
/* eslint-disable max-statements, max-lines-per-function --
 * Sao 57 linhas iguais, uma por modulo, e a unica decisao no corpo e a ORDEM.
 * Quebrar em pedacos menores so para caber no teto criaria fronteiras
 * arbitrarias entre grupos de routers — e a fronteira que importa neste
 * arquivo, a que separa publico de autenticado, e justamente a que existe.
 * Uma sublista a mais seria uma fronteira falsa concorrendo com a verdadeira.
 */
function montarRotasAutenticadas(api: express.Router): void {
  api.use(empresaAdminRouter)     // super_admin: /admin/empresa/:id (cadastro central)
  api.use(precosRouter)           // super_admin: /admin/precos, /admin/assinaturas
  api.use(tenantsRouter)         // super_admin: /admin/tenants, /admin/stats
  api.use(platformPlansRouter)    // super_admin: /admin/platform-plans
  api.use(observabilidadeRouter)  // super_admin: /admin/observabilidade
  api.use(totpRouter)             // qualquer perfil: /auth/2fa (sempre a PROPRIA conta)
  api.use(bulkImportRouter)       // super_admin: POST /admin/bulk-import
  api.use(empresaRouter)          // admin do tenant: /empresa (cadastro central)
  api.use(cobrancasRouter)        // /cobrancas: emitir, carne, baixa manual
  api.use(usersRouter)            // admin do tenant: /users
  api.use(dashboardRouter)        // todos autenticados: /dashboard
  api.use(clientsRouter)          // CRUD + subrecursos /clients
  api.use(vehiclesRouter)         // /vehicles (admin/supervisor)
  api.use(devicesRouter)          // /devices + /devices/:id/assign
  api.use(deviceModelsRouter)     // /device-models
  api.use(vehicleAssemblyRouter)  // /vehicle-assembly + /available
  api.use(serviceOrdersRouter)        // /service-orders + sub-resources
  api.use(installationPointsRouter)   // /installation-points
  api.use(installersRouter)           // /installers
  api.use(indicadoresRouter)          // /indicadores (Equipe)
  api.use(sellersRouter)              // /sellers + ranking + commissions
  api.use(invoicesRouter)             // /invoices + overdue + calculate + pay
  api.use(asaasRouter)                // /billing/asaas (gate de cobranca)
  api.use(fiscalRouter)               // /fiscal/* (NFS-e: status, config, notas)
  api.use(expensesRouter)             // /expenses + pay
  api.use(cashflowRouter)             // /cashflow
  api.use(plansRouter)                // /plans (admin)
  api.use(trackingRouter)             // /tracking (positions, history, command)
  api.use(geofencesRouter)            // /geofences + vehicles
  api.use(syncRouter)                 // /sync/{status,test,execute}
  api.use(migrationRouter)            // /migration/{platforms,test,read,execute}
  api.use(fornecedoresRouter)         // /fornecedores
  api.use(operadorasRouter)           // /operadoras
  api.use(tecnologiasRouter)          // /tecnologias
  api.use(apnsRouter)                 // /apns
  api.use(pacotesMbRouter)            // /pacotes-mb
  api.use(chipsRouter)                // /chips
  api.use(contractsRouter)            // /contracts (CRUD + generate + signed + send-whatsapp)
  api.use(supportTicketsRouter)       // /support-tickets + reply + close
  api.use(notificationsRouter)        // /notifications + unread-count + read
  api.use(automationsRouter)          // /automations/* (jobs cron-like)
  api.use(whatsappRouter)             // /whatsapp/{status,qrcode,send,send-media,history,massa}
  api.use(privacidadeRouter)          // /privacidade/{catalogo,titular/:id}
  api.use(auditoriaRouter)            // /auditoria (quem fez o que, e quando)
  api.use(smsRouter)                  // /sms/{status,balance,send,send-bulk,history,:id/delivery}
  api.use(botRouter)                  // /bot/config (admin)
  api.use(platesRouter)               // /plates/{lookup,saldo}
  api.use(settingsRouter)             // /settings (admin)
  api.use(integrationsRouter)         // /integrations + /test (admin)
  api.use(reportsRouter)              // /reports/{financial,sellers,installations,clients}
  api.use(payoutsRouter)              // /payouts (Fechamentos vendedores/tecnicos)
  api.use(reajusteRouter)             // /reajustes, /indices (clausula 12.3)
  api.use(leadsRouter)                // /leads (funil de vendas / pipeline)
  api.use(dunningRouter)              // /dunning (regua de cobranca)
  api.use(agendaRouter)               // /agenda (agenda + roteirizacao tecnicos)
  api.use(npsRouter)                  // /nps (admin: stats + lista)
  api.use(referralsRouter)            // /referrals (programa de indicacao)
}

export function createApp(): express.Express {
  const app = express()

  // DOIS proxies, e nao um. Ver core/ip-do-cliente.ts para o estrago que o
  // numero errado causa — em 25/08/2026 ele era 1, e `req.ip` devolvia
  // `172.18.0.1` (o gateway do Docker) para TODA requisicao de producao.
  app.set('trust proxy', 2)
  app.disable('x-powered-by')

  app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }))

  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin) return cb(null, true) // requests sem Origin (server-to-server, mobile)
        if (env.CORS_ALLOWED_ORIGINS.includes(origin)) return cb(null, true)
        return cb(null, false)
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-Tenant-Token', 'X-Client-Doc', 'X-DB-Token'],
    })
  )

  app.use(express.json({ limit: '10mb' }))
  app.use(express.urlencoded({ extended: true, limit: '10mb' }))

  app.use(
    pinoHttp({
      logger,
      autoLogging: { ignore: (req) => req.url === '/api/health' },
      // O redact do logger nao alcanca texto DENTRO de uma string: o token do
      // webhook do bot mandado como `?token=` sairia inteiro em `req.url`.
      serializers: {
        req: (req: { url?: string }) => {
          if (typeof req.url === 'string') req.url = urlSemSegredo(req.url)
          return req
        },
      },
      customLogLevel: (_req, res, err) => {
        if (err || res.statusCode >= 500) return 'error'
        if (res.statusCode >= 400) return 'warn'
        return 'info'
      },
    })
  )

  // Todas as rotas vivem sob /api (mesmo prefixo do PHP atual)
  const api = express.Router()

  // A trilha de auditoria entra ANTES de tudo, inclusive das rotas publicas.
  // As tres perguntas mais caras de uma auditoria acontecem sem sessao no
  // painel: quem TENTOU entrar, quem assinou o contrato pelo link e qual
  // webhook marcou a fatura como paga. Ela so olha metodo que muda estado e
  // grava depois da resposta. Ver middleware/trilha-de-auditoria.ts.
  api.use(registrarNaTrilha)

  // Rotas publicas (sem auth) - DEVEM vir antes dos middlewares de auth
  montarRotasPublicas(api)

  // Daqui para baixo tudo e rota autenticada. O registro do motivo entra aqui,
  // antes dos routers, para valer em todos de uma vez: sao 24 telas atingindo
  // mais de 20 modulos, e repetir a gravacao em cada um faria a proxima rota
  // nova nascer esquecida. Ver middleware/motivo-da-acao.ts.
  api.use(registrarMotivoDaAcao)

  montarRotasAutenticadas(api)

  app.use('/api', api)

  app.use('/api', notFoundHandler())
  app.use(errorHandler)

  return app
}
