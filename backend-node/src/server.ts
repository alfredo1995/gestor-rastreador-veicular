// PRIMEIRO de todos, e nao por estilo: o SDK instrumenta `http`, `express` e o
// driver do banco no momento do init. Carregar qualquer um antes deixa o
// Sentry pela metade sem nada quebrar — o pior tipo de defeito.
import './observabilidade/sentry.js'
import './utils/bigint.js' // Patch JSON.stringify(BigInt)
import { createApp } from './app.js'
import { env } from './config/env.js'
import { logger } from './utils/logger.js'
import { disconnectPrisma } from './config/database.js'
import { iniciarAgendador, pararAgendador } from './workers/agendador.js'

const app = createApp()
const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV, node: process.version }, 'rastor api online')
})

// Aqui, e nao em createApp(): os testes montam o app dezenas de vezes e nao
// devem ganhar um timer disparando envio em segundo plano.
//
// `void` e nao `await`: a funcao virou async para ler o historico de rodadas
// do banco antes do primeiro tick, e a API nao deve esperar por isso para
// aceitar requisicao. Se a leitura falhar, ela mesma registra e o agendador
// sobe com o comportamento antigo.
void iniciarAgendador()

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, 'shutdown iniciado')
  // Antes do close: um tick disparado durante o encerramento pegaria mensagens
  // da fila e morreria no meio do envio, deixando-as presas em `enviando`.
  pararAgendador()
  server.close(async (err) => {
    if (err) logger.error({ err }, 'erro ao fechar servidor http')
    await disconnectPrisma()
    process.exit(err ? 1 : 0)
  })
  // Force-kill em 10s se nao fechar limpo
  setTimeout(() => {
    logger.warn('shutdown forcado apos 10s')
    process.exit(1)
  }, 10_000).unref()
}

process.on('SIGTERM', () => void shutdown('SIGTERM'))
process.on('SIGINT', () => void shutdown('SIGINT'))
process.on('unhandledRejection', (reason) => {
  logger.error({ reason }, 'unhandledRejection')
})
process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'uncaughtException - vai sair')
  process.exit(1)
})
