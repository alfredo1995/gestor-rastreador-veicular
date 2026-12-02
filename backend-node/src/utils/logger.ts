import { pino } from 'pino'
import { env } from '../config/env.js'

/** Campos que nunca saem no log. Exportado para o teste provar a lista REAL. */
export const REDACT = {
  paths: [
    'req.headers.authorization',
    'req.headers.cookie',
    'req.headers["x-tenant-token"]',
    'req.headers["x-client-doc"]',
    'req.headers["x-db-token"]',
    'req.headers["x-vigia-token"]',
    'req.headers["x-webhook-token"]',
    'req.headers["asaas-access-token"]',
    'req.query.token',
    'res.headers["set-cookie"]',
    '*.senha', '*.password', '*.api_senha', '*.api_key', '*.api_secret',
    '*.secret', '*.token', '*.access_token', '*.cpf_cnpj', '*.portal_api_token',
  ] as string[],
  censor: '[REDACTED]',
}

export const logger = pino({
  level: env.LOG_LEVEL,
  // O log e lido por quem opera o servidor e vai para arquivo. Tudo que
  // identifica pessoa ou autentica alguem sai daqui.
  //
  // O que faltava e saia em TEXTO PURO a cada requisicao: `x-tenant-token`
  // (segredo do portal, embarcado no app do cliente), `x-client-doc` (CPF —
  // vira questao de LGPD), `x-db-token` (rota administrativa),
  // `asaas-access-token`, e os cookies. Quem tivesse acesso ao log tinha os
  // segredos e os CPFs sem precisar de mais nada.
  //
  // `x-vigia-token` entrou em 21/08/2026: o `telegram.ts` teve o cuidado de
  // nunca logar o token do bot, e o log de requisicao desfazia isso a cada
  // chamada do monitor externo — que bate de 5 em 5 minutos, para sempre.
  // Segredo protegido num lugar e derramado no outro nao esta protegido.
  //
  // `x-webhook-token` e `req.query.token` entraram em 16/09/2026, junto com o
  // token do webhook do bot: ele pode chegar no header ou na query, e `*.token`
  // so alcanca UM nivel abaixo da raiz — `req.query.token` passava inteiro. A
  // query tambem vive dentro de `req.url`; essa e limpa em `urlSemSegredo`.
  redact: REDACT,
  ...(env.NODE_ENV === 'development'
    ? { transport: { target: 'pino-pretty', options: { colorize: true, translateTime: 'HH:MM:ss' } } }
    : {}),
})

/** Troca o valor de `token=` na query de uma URL por `[REDACTED]`. */
export function urlSemSegredo(url: string): string {
  return url.replace(/([?&]token=)[^&#]*/gi, '$1[REDACTED]')
}
