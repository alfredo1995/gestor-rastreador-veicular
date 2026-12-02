/**
 * Aviso por Telegram: o sistema conta o que esta errado, em vez de esperar
 * alguem reparar.
 *
 * ─── Por que Telegram, e nao o WhatsApp que o sistema ja tem ─────────
 * A fila de WhatsApp e do PRODUTO: ela fala com o cliente final, pela
 * integracao de cada empresa, e em 20/08/2026 nenhuma tinha numero conectado.
 * Este canal e de OPERACAO — fala com quem cuida do sistema — e por isso e
 * separado de proposito: se um dia a fila do produto quebrar, o aviso disso
 * nao pode depender dela.
 *
 * ─── O que este canal NAO cobre ──────────────────────────────────────
 * Sistema fora do ar. Se a API caiu, ela nao manda nada — e o silencio parece
 * "esta tudo bem". Esse caso e do monitor externo apontado para
 * `/api/health`, que vive fora da VPS e sobrevive a queda dela.
 *
 * Escrito aqui porque a tentacao futura sera achar que o Telegram resolve
 * tudo e cancelar o monitor externo.
 *
 * ─── Inerte sem configuracao ─────────────────────────────────────────
 * Sem `TELEGRAM_BOT_TOKEN` e `TELEGRAM_CHAT_ID`, nao ha chamada de rede: o
 * diagnostico continua no log e nada mais acontece. Mesmo desenho do
 * `SENTRY_DSN` e do `VIGIA_TOKEN`.
 */

import { request } from 'undici'
import { env } from '../config/env.js'
import { logger } from '../utils/logger.js'

const TIMEOUT_MS = 10_000

/**
 * Para quem o bot fala. Lista separada por virgula.
 *
 * ─── Por que nao e telefone ──────────────────────────────────────────
 * O Telegram NAO deixa um bot mandar mensagem para um numero. O destinatario e
 * um `chat_id`, e ele so passa a existir depois que a pessoa abre o bot e
 * aperta Iniciar. Nao ha painel, cadastro ou API que contorne isso — a pessoa
 * precisa dar o primeiro passo.
 *
 * Para descobrir o `chat_id` de alguem que ja falou com o bot:
 *   https://api.telegram.org/bot<TOKEN>/getUpdates
 * e procurar `chat.id` na resposta.
 */
export function destinatariosTelegram(): string[] {
  return (env.TELEGRAM_CHAT_ID ?? '')
    .split(',')
    .map((c) => c.trim())
    .filter(Boolean)
}

export function telegramLigado(): boolean {
  return Boolean(env.TELEGRAM_BOT_TOKEN) && destinatariosTelegram().length > 0
}

/**
 * Manda uma mensagem. NUNCA lanca.
 *
 * Quem chama e o vigia, no fim de um diagnostico. Falha ao avisar nao pode
 * derrubar a verificacao — o log continua sendo o canal que sempre existe, e
 * perder o diagnostico inteiro por causa do aviso seria trocar um problema
 * pequeno por um grande.
 */
export async function avisarNoTelegram(texto: string): Promise<boolean> {
  if (!telegramLigado()) return false

  // Um envio por destinatario, em paralelo. Basta UM chegar para o aviso
  // contar como entregue: se uma pessoa bloqueou o bot, as outras nao podem
  // ficar sem a mensagem por causa disso.
  const envios = destinatariosTelegram().map((chatId) => enviarPara(chatId, texto))
  const resultados = await Promise.all(envios)
  return resultados.some(Boolean)
}

async function enviarPara(chatId: string, texto: string): Promise<boolean> {
  try {
    const r = await request(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: texto,
        // Sem parse_mode: o texto carrega nome de empresa e detalhe de
        // verificacao, e um `_` ou `*` no meio quebraria a formatacao e, em
        // alguns casos, a mensagem inteira. Aviso que nao chega por causa de
        // um caractere e pior que aviso feio.
        disable_web_page_preview: true,
      }),
      headersTimeout: TIMEOUT_MS,
      bodyTimeout: TIMEOUT_MS,
    })

    await r.body.dump()

    if (r.statusCode >= 200 && r.statusCode < 300) return true

    // Nem o token nem o chat_id vao para o log: o token esta na URL desta
    // chamada, e log de erro costuma ser o primeiro lugar que vaza.
    logger.warn({ status: r.statusCode }, 'telegram: a API recusou a mensagem para um destinatario')
    return false
  } catch (err) {
    logger.warn({ err }, 'telegram: nao foi possivel avisar um destinatario')
    return false
  }
}
