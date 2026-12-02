import type { RequestHandler } from 'express'
import { errors } from '../core/response.js'

/**
 * Garante que o user esta com tenant ativo. Super_admin passa sem.
 * Equivalente ao TenantMiddleware.php.
 */
export const requireTenant: RequestHandler = (req, _res, next) => {
  if (!req.auth) return next(errors.forbidden('Acesso ao tenant não autorizado.'))
  if (req.auth.perfil === 'super_admin') return next()
  if (!req.auth.tenantId) return next(errors.forbidden('Acesso ao tenant não autorizado.'))
  next()
}
