import { describe, it, expect, vi } from 'vitest'
import type { Request } from 'express'

// O banco nao entra aqui: a guarda recebe o dono por funcao. Sem isto, so
// importar o modulo exigiria o `.env` inteiro para um teste que nao consulta nada.
vi.mock('../config/database.js', () => ({ prisma: {} }))

const { soODono, escopoDoVendedor } = await import('./escopo-do-dono.js')
type Escopo = import('./escopo-do-dono.js').Escopo

/**
 * A GUARDA "SO O DONO" — o tecnico e o vendedor alcancam so o que e deles.
 *
 * Testada sem banco: a guarda recebe o escopo e a leitura do dono como
 * funcoes, entao os casos abaixo exercitam a DECISAO inteira. O que importa
 * e o que nao pode voltar: registro de colega passando, e conta sem vinculo
 * vendo tudo (que era o comportamento ate 26/09/2026).
 */

function req(id: string, perfil = 'vendedor', userId = 7): Request {
  return { params: { id }, auth: { perfil, userId, tenantId: 1 } } as unknown as Request
}

/** Roda a guarda e devolve o erro que ela passou a `next`, ou null. */
async function decidir(r: Request, escopo: Escopo, dono: bigint | null | undefined): Promise<{ status?: number } | null> {
  const guarda = soODono(() => escopo, async () => dono, 'Registro')
  let erro: unknown = null
  await guarda(r, {} as never, (e?: unknown) => { erro = e ?? null })
  return erro as { status?: number } | null
}

describe('so o dono', () => {
  it('deixa passar o registro do proprio dono', async () => {
    expect(await decidir(req('5'), { restrito: true, dono: 7n }, 7n)).toBeNull()
  })

  it('registro de colega: 404, e nao 403 (403 confirmaria que o numero existe)', async () => {
    const e = await decidir(req('5'), { restrito: true, dono: 7n }, 9n)
    expect(e?.status).toBe(404)
  })

  it('registro sem dono tambem nao passa', async () => {
    expect((await decidir(req('5'), { restrito: true, dono: 7n }, null))?.status).toBe(404)
  })

  it('conta SEM vinculo ve nada — e nao tudo', async () => {
    expect((await decidir(req('5'), { restrito: true, dono: null }, 9n))?.status).toBe(404)
  })

  it('gestao (sem restricao) passa em qualquer registro', async () => {
    expect(await decidir(req('5'), { restrito: false }, 9n)).toBeNull()
  })

  it('caminho que nao e id (`/clients/facets`) nao e barrado aqui', async () => {
    expect(await decidir(req('facets'), { restrito: true, dono: 7n }, 9n)).toBeNull()
  })
})

describe('escopo do vendedor', () => {
  it('vendedor e restrito ao proprio login', () => {
    expect(escopoDoVendedor(req('1', 'vendedor', 42))).toEqual({ restrito: true, dono: 42n })
  })
  it('outros perfis nao sao restritos por ele', () => {
    for (const p of ['admin', 'supervisor', 'financeiro', 'instalador']) {
      expect(escopoDoVendedor(req('1', p)).restrito, p).toBe(false)
    }
  })
})
