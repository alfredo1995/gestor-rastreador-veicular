import { describe, it, expect, beforeEach, afterAll } from 'vitest'
import { rateLimit, clearRateLimit } from './security.js'
import { prisma } from '../config/database.js'

/**
 * O rate limit protege o login contra forca bruta e enumeracao de conta.
 * Estes testes fixam o contrato que a otimizacao da faxina NAO pode alterar:
 * a decisao de bloquear depende so das tentativas dentro da janela, nunca de
 * quando a limpeza de registros vencidos rodou por ultimo.
 *
 * Usa acao propria (`teste_*`) para nao interferir nos contadores reais.
 */

const ACAO = 'teste_rate_limit'
let seq = 0
const novoId = () => `id-${Date.now()}-${++seq}`

beforeEach(async () => {
  await prisma.$executeRaw`DELETE FROM rate_limits WHERE action = ${ACAO}`
})

afterAll(async () => {
  await prisma.$executeRaw`DELETE FROM rate_limits WHERE action = ${ACAO}`
  await prisma.$disconnect()
})

describe('rate limit', () => {
  it('permite ate o limite e bloqueia a partir dele', async () => {
    const id = novoId()
    expect(await rateLimit(ACAO, id, 3, 300)).toBe(true)  // 1a
    expect(await rateLimit(ACAO, id, 3, 300)).toBe(true)  // 2a
    expect(await rateLimit(ACAO, id, 3, 300)).toBe(true)  // 3a
    expect(await rateLimit(ACAO, id, 3, 300)).toBe(false) // 4a bloqueia
    expect(await rateLimit(ACAO, id, 3, 300)).toBe(false)
  })

  it('conta identificadores de forma independente', async () => {
    const a = novoId(), b = novoId()
    await rateLimit(ACAO, a, 1, 300)
    expect(await rateLimit(ACAO, a, 1, 300)).toBe(false) // a esgotou
    expect(await rateLimit(ACAO, b, 1, 300)).toBe(true)  // b nao foi afetado
  })

  it('clearRateLimit libera o identificador (login bem-sucedido)', async () => {
    const id = novoId()
    await rateLimit(ACAO, id, 2, 300)
    await rateLimit(ACAO, id, 2, 300)
    expect(await rateLimit(ACAO, id, 2, 300)).toBe(false)

    await clearRateLimit(ACAO, id)
    expect(await rateLimit(ACAO, id, 2, 300)).toBe(true)
  })

  it('ignora tentativas ja expiradas mesmo sem faxina ter rodado', async () => {
    // Grava direto uma tentativa vencida: e o cenario que a faxina limparia.
    // A contagem filtra por expires_at > NOW(), entao a decisao nao muda —
    // e por isso que reduzir a frequencia da limpeza e seguro.
    const id = novoId()
    // Data calculada aqui, nao no SQL: `DATE_SUB(... INTERVAL ...)` e sintaxe
    // do MySQL e o mesmo teste precisa valer para o PostgreSQL.
    const agora = new Date()
    await prisma.rate_limits.create({
      data: {
        action: ACAO,
        identifier: id,
        expires_at: new Date(agora.getTime() - 10_000),
        created_at: agora,
      },
    })

    const vencidas = await prisma.$queryRaw<Array<{ n: bigint }>>`
      SELECT COUNT(*) AS n FROM rate_limits WHERE action = ${ACAO} AND identifier = ${id}`
    expect(Number(vencidas[0]!.n)).toBe(1) // a linha vencida esta la

    // Com limite 1, se a vencida contasse, isto seria bloqueado.
    expect(await rateLimit(ACAO, id, 1, 300)).toBe(true)
  })

  it('suporta chamadas concorrentes sem estourar erro', async () => {
    // Exercita a memoizacao do ensureTable: varias chamadas simultaneas
    // devem aguardar a mesma criacao em vez de dispararem CREATE em paralelo.
    const id = novoId()
    const r = await Promise.all(
      Array.from({ length: 8 }, () => rateLimit(ACAO, id, 5, 300))
    )
    expect(r).toHaveLength(8)
    for (const v of r) expect(typeof v).toBe('boolean')
  })

  it('libera a requisicao quando o banco falha (fail-open)', async () => {
    // Identificador absurdamente longo estoura o varchar(100) e faz o INSERT
    // falhar. A politica documentada e nao bloquear o usuario por falha nossa.
    const gigante = 'x'.repeat(500)
    expect(await rateLimit(ACAO, gigante, 1, 300)).toBe(true)
  })
})
