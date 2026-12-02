import { prisma } from '../config/database.js'
import { logger } from '../utils/logger.js'

/**
 * Rate limit apoiado no banco (sem Redis). Equivalente ao Core\Security do PHP.
 *
 * Escrito inteiramente sobre o ORM: nao ha SQL cru aqui, entao funciona igual
 * em MariaDB e PostgreSQL. A versao anterior montava um `CREATE TABLE` com
 * sintaxe MySQL em tempo de execucao — crases, AUTO_INCREMENT e ENGINE=InnoDB —
 * a cada verificacao de limite. Alem de nao ser portavel, era DDL no caminho
 * mais quente do sistema. A tabela agora e modelada no schema como qualquer
 * outra.
 *
 * Politica: fail-open. Se o banco falhar, a requisicao passa — indisponibilidade
 * nossa nao pode trancar o cliente para fora do sistema.
 */

/**
 * Remove registros vencidos. E apenas faxina: a contagem que decide o bloqueio
 * ja filtra por `expires_at`, entao linha vencida sobrando nao altera decisao
 * nenhuma. Roda no maximo uma vez por minuto para nao colocar uma escrita a
 * mais em cada tentativa de login.
 */
const INTERVALO_FAXINA_MS = 60_000
let ultimaFaxina = 0

async function limparExpirados(): Promise<void> {
  const agora = Date.now()
  if (agora - ultimaFaxina < INTERVALO_FAXINA_MS) return
  ultimaFaxina = agora
  try {
    await prisma.rate_limits.deleteMany({ where: { expires_at: { lt: new Date() } } })
  } catch (err) {
    logger.warn({ err }, 'faxina de rate_limits falhou')
  }
}

/**
 * Registra uma tentativa e diz se ela e permitida.
 * `true` = pode seguir, `false` = bloqueado.
 */
export async function rateLimit(
  action: string,
  identifier: string,
  maxAttempts: number = 5,
  windowSeconds: number = 300
): Promise<boolean> {
  try {
    await limparExpirados()

    const agora = new Date()
    const tentativas = await prisma.rate_limits.count({
      where: { action, identifier, expires_at: { gt: agora } },
    })
    if (tentativas >= maxAttempts) return false

    await prisma.rate_limits.create({
      data: {
        action,
        identifier,
        expires_at: new Date(agora.getTime() + windowSeconds * 1000),
        created_at: agora,
      },
    })
    return true
  } catch (err) {
    logger.warn({ err, action, identifier }, 'rateLimit falhou - liberando request (fail-open)')
    return true
  }
}

/** Zera o contador — chamado quando a acao e bem-sucedida (login valido). */
export async function clearRateLimit(action: string, identifier: string): Promise<void> {
  try {
    await prisma.rate_limits.deleteMany({ where: { action, identifier } })
  } catch {
    // silencioso: falhar aqui so mantem contadores antigos, nao bloqueia ninguem
  }
}
