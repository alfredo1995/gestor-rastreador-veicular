import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import bcrypt from 'bcrypt'
import { normalizarHashBcrypt, login } from './auth.service.js'
import { prisma } from '../../config/database.js'

/**
 * REGRESSAO: usuarios criados pelo backend PHP tem hash com prefixo `$2y$`.
 * O bcrypt do npm nao aceita essa variante e recusava a senha correta, o que
 * bloqueava o login de toda a base legada com a mensagem generica de
 * "credenciais invalidas" — indistinguivel de senha errada.
 */
describe('compatibilidade de hash bcrypt entre PHP e Node', () => {
  // Hash real de "Admin@2025" gerado pelo PHP (password_hash, cost 12)
  const HASH_PHP = '$2y$12$/czVKaIX/3wbbP1RDMk6WubgNYmBQa/IVWCnd9e.xyk.HutaxMIci'
  const SENHA = 'Admin@2025'

  it('converte o prefixo $2y$ para $2b$ preservando o resto do hash', () => {
    const convertido = normalizarHashBcrypt(HASH_PHP)
    expect(convertido.startsWith('$2b$')).toBe(true)
    expect(convertido.slice(4)).toBe(HASH_PHP.slice(4))
    expect(convertido).toHaveLength(HASH_PHP.length)
  })

  it('nao altera hashes que ja vem do proprio Node ($2b$)', () => {
    const hashNode = '$2b$12$abcdefghijklmnopqrstuv0123456789012345678901234567890'
    expect(normalizarHashBcrypt(hashNode)).toBe(hashNode)
  })

  it('nao altera a variante $2a$', () => {
    const hash2a = '$2a$12$abcdefghijklmnopqrstuv0123456789012345678901234567890'
    expect(normalizarHashBcrypt(hash2a)).toBe(hash2a)
  })

  it('o bcrypt do npm REJEITA o hash $2y$ cru — a razao de existir a conversao', async () => {
    expect(await bcrypt.compare(SENHA, HASH_PHP)).toBe(false)
  })

  it('o bcrypt do npm ACEITA a senha correta apos a normalizacao', async () => {
    expect(await bcrypt.compare(SENHA, normalizarHashBcrypt(HASH_PHP))).toBe(true)
  })

  it('senha errada continua sendo rejeitada apos a normalizacao', async () => {
    expect(await bcrypt.compare('SenhaErrada@2025', normalizarHashBcrypt(HASH_PHP))).toBe(false)
  })

  it('hash gerado pelo Node continua validando normalmente', async () => {
    const novo = await bcrypt.hash('Outra@Senha1', 12)
    expect(await bcrypt.compare('Outra@Senha1', normalizarHashBcrypt(novo))).toBe(true)
    expect(await bcrypt.compare('errada', normalizarHashBcrypt(novo))).toBe(false)
  })
})

/**
 * Conta que veio do importador de plataformas.
 *
 * Ate 19/08/2026 todo usuario importado nascia com a MESMA senha, escrita como
 * literal no codigo e portanto publica no repositorio — bastava saber o e-mail
 * para entrar. `must_change_password` era gravado e nunca lido por ninguem.
 *
 * Agora a senha e aleatoria (ninguem a conhece) e o login recusa enquanto a
 * marca estiver de pe. Definir a senha pela tela de Usuarios e o que libera.
 */
describe('conta importada precisa de senha definida pelo administrador', () => {
  const email = `importado.${Date.now()}@migracao-teste.local`
  let userId: bigint

  beforeAll(async () => {
    const agora = new Date()
    const tenant = await prisma.tenants.findFirstOrThrow({ where: { status: 'ativo' }, select: { id: true } })
    const u = await prisma.users.create({
      data: {
        tenant_id: tenant.id, nome: 'Importado', email,
        senha: await bcrypt.hash('senha-conhecida-so-por-este-teste', 12),
        perfil: 'vendedor', status: 'ativo', must_change_password: 1,
        created_at: agora, updated_at: agora,
      },
    })
    userId = u.id
  })

  afterAll(async () => {
    await prisma.users.deleteMany({ where: { id: userId } })
  })

  it('recusa o login mesmo com a senha correta', async () => {
    await expect(
      login({ email, senha: 'senha-conhecida-so-por-este-teste' })
    ).rejects.toMatchObject({ status: 403 })
  })

  it('libera depois que a marca sai', async () => {
    await prisma.users.update({ where: { id: userId }, data: { must_change_password: 0 } })
    const r = await login({ email, senha: 'senha-conhecida-so-por-este-teste' })
    expect(r.access_token).toBeTruthy()
  })
})
