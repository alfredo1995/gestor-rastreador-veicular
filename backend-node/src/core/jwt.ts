import { SignJWT, jwtVerify, decodeJwt } from 'jose'
import { randomBytes } from 'node:crypto'
import { env } from '../config/env.js'

/**
 * JWT HS256 com payload identico ao PHP api/core/JWT.php.
 * Tokens emitidos pelo PHP sao aceitos aqui (mesmo segredo) e vice-versa.
 *
 * Payload:
 *   sub        user id
 *   tenant_id  tenant do user
 *   perfil     role do user
 *   iat, exp, nbf, jti  (definidos automaticamente)
 */

export interface RastorJwtPayload {
  sub: string | number
  tenant_id: string | number | null
  perfil: string
  iat?: number
  exp?: number
  nbf?: number
  jti?: string
}

const secret = new TextEncoder().encode(env.JWT_SECRET)

export async function encode(payload: Pick<RastorJwtPayload, 'sub' | 'tenant_id' | 'perfil'>): Promise<string> {
  const now = Math.floor(Date.now() / 1000)
  const exp = now + env.JWT_TTL_MINUTES * 60
  return new SignJWT({
    sub: String(payload.sub),
    tenant_id: payload.tenant_id == null ? null : String(payload.tenant_id),
    perfil: payload.perfil,
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuedAt(now)
    .setNotBefore(now)
    .setExpirationTime(exp)
    .setJti(randomBytes(16).toString('hex'))
    .sign(secret)
}

export async function decode(token: string): Promise<RastorJwtPayload | null> {
  try {
    const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'] })
    return payload as unknown as RastorJwtPayload
  } catch {
    return null
  }
}

/**
 * Refresh: aceita token expirado (verifica so a assinatura), gera novo
 * desde que esteja dentro do refresh window (JWT_REFRESH_TTL_MINUTES).
 */
export async function refresh(token: string): Promise<string | null> {
  // Decode SEM verificar exp para acessar o iat original.
  let payload: RastorJwtPayload
  try {
    payload = decodeJwt(token) as unknown as RastorJwtPayload
  } catch {
    return null
  }

  // Verifica assinatura mesmo com exp invalido
  try {
    await jwtVerify(token, secret, { algorithms: ['HS256'], clockTolerance: '99999999s' })
  } catch {
    return null
  }

  const iat = payload.iat ?? 0
  const maxRefresh = iat + env.JWT_REFRESH_TTL_MINUTES * 60
  if (Math.floor(Date.now() / 1000) > maxRefresh) return null

  return encode({ sub: payload.sub, tenant_id: payload.tenant_id, perfil: payload.perfil })
}

export function ttlSeconds(): number {
  return env.JWT_TTL_MINUTES * 60
}
