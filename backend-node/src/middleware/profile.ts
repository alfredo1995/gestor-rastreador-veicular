import type { RequestHandler } from 'express'
import { errors } from '../core/response.js'
import { liberadoPelaPermissao } from '../core/permissoes.js'

/**
 * Equivalente ao ProfileMiddleware.php. Uso:
 *   requireProfile('admin', 'financeiro')
 *
 * Desde 26/09/2026 o perfil fora da lista ainda passa se a CONTA tem a tela
 * marcada nas permissoes (`core/permissoes.ts`) — exceto rota so de admin.
 */
export function requireProfile(...allowed: string[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.auth) return next(errors.unauthorized())
    if (allowed.includes(req.auth.perfil)) return next()
    if (liberadoPelaPermissao(req, req.auth, allowed)) return next()
    next(errors.forbidden('Perfil sem permissão.'))
  }
}
