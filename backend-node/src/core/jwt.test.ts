import { describe, it, expect } from 'vitest'
import { SignJWT } from 'jose'
import { encode, decode, refresh, ttlSeconds } from './jwt.js'
import { env } from '../config/env.js'

const segredo = new TextEncoder().encode(env.JWT_SECRET)

/**
 * O JWT carrega tenant_id e perfil — e a partir dele que o middleware decide
 * escopo de tenant e autorizacao. Assinatura fraca ou payload adulterado aqui
 * vira acesso cruzado entre empresas, entao estes testes cobrem os caminhos
 * de rejeicao, nao so o caminho feliz.
 */
describe('JWT HS256', () => {
  it('emite e valida um token com sub, tenant_id e perfil', async () => {
    const token = await encode({ sub: 42, tenant_id: 7, perfil: 'admin' })
    const p = await decode(token)
    expect(p).not.toBeNull()
    expect(p!.sub).toBe('42')
    expect(p!.tenant_id).toBe('7')
    expect(p!.perfil).toBe('admin')
  })

  it('normaliza sub e tenant_id para string (compatibilidade com o PHP)', async () => {
    const p = await decode(await encode({ sub: 1, tenant_id: 2, perfil: 'admin' }))
    expect(typeof p!.sub).toBe('string')
    expect(typeof p!.tenant_id).toBe('string')
  })

  it('preserva tenant_id nulo do super_admin', async () => {
    const p = await decode(await encode({ sub: 1, tenant_id: null, perfil: 'super_admin' }))
    expect(p!.tenant_id).toBeNull()
  })

  it('define iat, nbf, exp e jti', async () => {
    const p = await decode(await encode({ sub: 1, tenant_id: 1, perfil: 'admin' }))
    expect(p!.iat).toBeTypeOf('number')
    expect(p!.nbf).toBeTypeOf('number')
    expect(p!.exp).toBeTypeOf('number')
    expect(p!.jti).toBeTypeOf('string')
    expect(p!.exp! - p!.iat!).toBe(ttlSeconds())
  })

  it('gera jti diferente a cada emissao', async () => {
    const [a, b] = await Promise.all([
      decode(await encode({ sub: 1, tenant_id: 1, perfil: 'admin' })),
      decode(await encode({ sub: 1, tenant_id: 1, perfil: 'admin' })),
    ])
    expect(a!.jti).not.toBe(b!.jti)
  })

  it('rejeita token com assinatura invalida', async () => {
    const token = await encode({ sub: 1, tenant_id: 1, perfil: 'admin' })
    const adulterado = `${token.slice(0, -4)}AAAA`
    expect(await decode(adulterado)).toBeNull()
  })

  it('rejeita token assinado com outro segredo', async () => {
    const outro = new TextEncoder().encode('segredo-de-outro-sistema-completamente-diferente')
    const token = await new SignJWT({ sub: '1', tenant_id: '1', perfil: 'super_admin' })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setIssuedAt().setExpirationTime('1h').sign(outro)
    expect(await decode(token)).toBeNull()
  })

  it('rejeita token expirado', async () => {
    const passado = Math.floor(Date.now() / 1000) - 7200
    const token = await new SignJWT({ sub: '1', tenant_id: '1', perfil: 'admin' })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setIssuedAt(passado).setNotBefore(passado)
      .setExpirationTime(passado + 60).sign(segredo)
    expect(await decode(token)).toBeNull()
  })

  it('rejeita algoritmo none (ataque de downgrade)', async () => {
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')
    const payload = Buffer.from(JSON.stringify({ sub: '1', tenant_id: null, perfil: 'super_admin' })).toString('base64url')
    expect(await decode(`${header}.${payload}.`)).toBeNull()
  })

  it('rejeita lixo que nao e JWT', async () => {
    expect(await decode('nao-e-um-token')).toBeNull()
    expect(await decode('')).toBeNull()
  })

  it('refresh renova token expirado dentro da janela, preservando as claims', async () => {
    const passado = Math.floor(Date.now() / 1000) - 3600 // 1h atras, janela e 48h
    const expirado = await new SignJWT({ sub: '9', tenant_id: '3', perfil: 'financeiro' })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setIssuedAt(passado).setNotBefore(passado)
      .setExpirationTime(passado + 60).sign(segredo)

    const novo = await refresh(expirado)
    expect(novo).not.toBeNull()
    const p = await decode(novo!)
    expect(p!.sub).toBe('9')
    expect(p!.tenant_id).toBe('3')
    expect(p!.perfil).toBe('financeiro')
  })

  it('refresh recusa token fora da janela de renovacao', async () => {
    const antigo = Math.floor(Date.now() / 1000) - (env.JWT_REFRESH_TTL_MINUTES * 60 + 3600)
    const token = await new SignJWT({ sub: '1', tenant_id: '1', perfil: 'admin' })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setIssuedAt(antigo).setNotBefore(antigo)
      .setExpirationTime(antigo + 60).sign(segredo)
    expect(await refresh(token)).toBeNull()
  })

  it('refresh recusa token com assinatura invalida', async () => {
    const token = await encode({ sub: 1, tenant_id: 1, perfil: 'admin' })
    expect(await refresh(`${token.slice(0, -4)}BBBB`)).toBeNull()
  })
})
