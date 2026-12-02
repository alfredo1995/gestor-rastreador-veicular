/**
 * Aviso por e-mail: o canal que alcanca a EQUIPE.
 *
 * ─── Por que existe, se ja ha Telegram ───────────────────────────────
 * Nao e redundancia. O bot do Telegram fala com UMA pessoa — quem o criou.
 * A equipe nao o tem, e nao vao ter. Sem e-mail, um incidente as 3h
 * da manha acorda uma pessoa so, e se ela estiver sem o celular ninguem fica
 * sabendo.
 *
 * Definido em 20/08/2026: `ALERTA_EMAILS` recebe a lista, o Telegram continua
 * chegando em quem o configurou. Os dois disparam do mesmo lugar e pela mesma
 * regra — quem decide QUANDO avisar e o vigia, nao o canal.
 *
 * ─── O ponto cego, que e o mesmo do Telegram ─────────────────────────
 * Se a API cair, nem um nem outro sai. E-mail mandado pelo RASTOR depende do
 * RASTOR. Quem cobre esse caso e o `scripts/vigia.sh` (roda no host, fora do
 * container) e, no limite, um monitor externo.
 *
 * ─── Inerte sem configuracao ─────────────────────────────────────────
 * Faltando servidor, usuario, senha ou destinatario, nao ha conexao nenhuma:
 * o diagnostico continua no log e nada mais acontece. Mesmo desenho do
 * `SENTRY_DSN`, do `VIGIA_TOKEN` e do Telegram.
 */

import nodemailer from 'nodemailer'
import { env } from '../config/env.js'
import { logger } from '../utils/logger.js'

/** Segundos antes de desistir. Aviso que trava o vigia e pior que aviso ausente. */
const TIMEOUT_MS = 15_000

export function destinatarios(): string[] {
  return (env.ALERTA_EMAILS ?? '')
    .split(',')
    .map((e) => e.trim())
    .filter(Boolean)
}

export function emailLigado(): boolean {
  return Boolean(
    env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS && destinatarios().length > 0
  )
}

/**
 * Cria o transporte a cada envio, e nao uma vez no boot.
 *
 * Alerta sai raramente — no melhor caso, nunca. Uma conexao guardada por
 * semanas ficaria morta sem ninguem notar, e a descoberta seria justamente no
 * incidente. Reconectar custa menos de um segundo e so acontece quando ha o
 * que avisar.
 */
function criarTransporte() {
  const porta = env.SMTP_PORT ?? 465
  return nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: porta,
    // 465 e SSL direto; 587 e STARTTLS. Deduzir da porta evita mais uma
    // variavel para alguem preencher errado.
    secure: porta === 465,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
    connectionTimeout: TIMEOUT_MS,
    greetingTimeout: TIMEOUT_MS,
    socketTimeout: TIMEOUT_MS,
  })
}

/**
 * Manda o aviso. NUNCA lanca.
 *
 * Quem chama e o vigia, no fim de um diagnostico. Falha ao avisar nao pode
 * derrubar a verificacao: perder o diagnostico por causa do aviso seria trocar
 * um problema pequeno por um grande.
 */
export async function avisarPorEmail(assunto: string, texto: string): Promise<boolean> {
  if (!emailLigado()) return false

  try {
    const transporte = criarTransporte()
    await transporte.sendMail({
      from: env.SMTP_FROM || env.SMTP_USER,
      to: destinatarios().join(', '),
      subject: assunto,
      text: texto,
    })
    transporte.close()
    return true
  } catch (err) {
    // A senha do SMTP nao vai para o log: o erro do nodemailer as vezes traz a
    // configuracao inteira, e log de erro costuma ser o primeiro lugar que
    // vaza. So a mensagem, sem o objeto.
    logger.warn(
      { motivo: err instanceof Error ? err.message : String(err) },
      'email: nao foi possivel avisar'
    )
    return false
  }
}
