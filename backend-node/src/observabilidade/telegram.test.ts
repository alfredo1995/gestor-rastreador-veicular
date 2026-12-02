import { describe, it, expect } from 'vitest'
import { telegramLigado, avisarNoTelegram } from './telegram.js'
import { env } from '../config/env.js'

/**
 * O canal precisa ser inerte sem configuracao, e precisa NUNCA lancar.
 *
 * Quem chama e o vigia, no fim de um diagnostico. Se o aviso lancasse, perderia
 * o diagnostico inteiro por causa do aviso — trocar um problema pequeno por um
 * grande. O log continua sendo o canal que sempre existe.
 */

describe('telegram — inerte sem configuracao', () => {
  it('so se considera ligado com token E chat id', () => {
    expect(telegramLigado()).toBe(Boolean(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID))
  })

  it('desligado, devolve false sem tocar na rede', async () => {
    if (telegramLigado()) return
    // Se tentasse a rede aqui, o teste ficaria lento e dependente de internet —
    // e a suite passaria a falhar em maquina sem saida, por um canal que nem
    // esta configurado.
    const inicio = Date.now()
    const r = await avisarNoTelegram('mensagem de teste')
    expect(r).toBe(false)
    expect(Date.now() - inicio).toBeLessThan(200)
  })

  it('nao lanca nem com texto vazio ou gigante', async () => {
    if (telegramLigado()) return
    await expect(avisarNoTelegram('')).resolves.toBe(false)
    await expect(avisarNoTelegram('x'.repeat(10_000))).resolves.toBe(false)
  })
})
