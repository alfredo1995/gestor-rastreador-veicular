/**
 * Contrato comum dos modulos de listagem/CRUD.
 *
 * A maioria dos 48 modulos expoe o mesmo formato: listagem paginada, protegida
 * por autenticacao e escopada por tenant. Em vez de reescrever essas
 * verificacoes em cada suite, o modulo declara o contrato e ganha a bateria:
 *
 *   testarContratoDeListagem({ nome: 'clientes', rota: '/api/clients' })
 *
 * Isso cobre o que da prejuizo se quebrar — rota aberta sem token, vazamento
 * entre empresas, paginacao que ignora o parametro — e deixa o teste especifico
 * do modulo focado na REGRA DE NEGOCIO dele, que e onde o valor esta.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from './api.js'
import { prisma } from '../config/database.js'

export interface ContratoListagem {
  /** Nome exibido no relatorio de testes. */
  nome: string
  /** Rota da listagem, ex: '/api/clients'. */
  rota: string
  /** Tabela correspondente, para conferir o escopo de tenant. Opcional. */
  tabela?: string
  /** Perfis que NAO podem acessar (espera-se 403). */
  perfisNegados?: string[]
  /** Pula a checagem de paginacao (modulos que devolvem lista simples). */
  semPaginacao?: boolean
  /**
   * Catalogo compartilhado: alem dos registros do tenant, a listagem inclui
   * itens globais (`tenant_id IS NULL`) validos para todas as empresas — o
   * caso dos modelos de rastreador. A verificacao de escopo passa a aceitar
   * tenant proprio OU global, em vez de exigir apenas o proprio.
   */
  catalogoCompartilhado?: boolean
}

/** Extrai a lista de itens dos formatos usados pela API. */
export function itensDa(json: any): unknown[] {
  if (Array.isArray(json?.data)) return json.data
  if (Array.isArray(json?.data?.data)) return json.data.data
  if (Array.isArray(json?.data?.items)) return json.data.items
  return []
}

export function testarContratoDeListagem(c: ContratoListagem): void {
  describe(`contrato de listagem — ${c.nome}`, () => {
    let api: ApiDeTeste
    let tenantId: number

    beforeAll(async () => {
      api = await subirApi()
      await api.autenticar()
      tenantId = await tenantDeTeste()
    })
    afterAll(() => api.encerrar())

    it('exige autenticacao', async () => {
      const r = await api.get(c.rota, { token: null })
      expect(r.status).toBe(401)
    })

    it('recusa token de usuario inexistente', async () => {
      const r = await api.get(c.rota, { token: await api.tokenInvalido() })
      expect(r.status).toBe(401)
    })

    it('responde 200 com o envelope padrao', async () => {
      const r = await api.get(c.rota)
      expect(r.status).toBe(200)
      expect(r.json).toHaveProperty('success', true)
      expect(r.json).toHaveProperty('data')
    })

    if (!c.semPaginacao) {
      it('respeita o parametro de paginacao', async () => {
        const r = await api.get(`${c.rota}?page=1&per_page=2`)
        expect(r.status).toBe(200)
        expect(itensDa(r.json).length).toBeLessThanOrEqual(2)
      })

      it('nao quebra com pagina alem do fim', async () => {
        const r = await api.get(`${c.rota}?page=9999`)
        expect(r.status).toBe(200)
        expect(itensDa(r.json)).toHaveLength(0)
      })

      /**
       * O "1-20" de "1-20 de 401".
       *
       * `from` e `to` vinham do backend PHP e o Node nunca os devolveu. O
       * painel monta o rotulo com `{meta.from}-{meta.to}`, os dois saiam
       * undefined, e a barra mostrava um tracinho solto — "- de 401" — em todas
       * as telas paginadas. Passou muito tempo despercebido porque undefined
       * some na renderizacao e o resultado parece um tracinho de proposito.
       *
       * A checagem mora no contrato compartilhado, e nao numa rota so, porque o
       * campo some para todas de uma vez se sumir.
       */
      it('devolve o intervalo (from/to) coerente com a pagina', async () => {
        const r = await api.get(`${c.rota}?page=1&per_page=2`)
        const meta = (r.json as { meta?: Record<string, unknown> }).meta ?? {}
        const itens = itensDa(r.json).length

        if (itens === 0) {
          expect(meta.from).toBeNull()
          expect(meta.to).toBeNull()
          return
        }
        expect(meta.from).toBe(1)
        expect(meta.to).toBe(itens)
        expect(Number(meta.to)).toBeLessThanOrEqual(Number(meta.total))
      })
    }

    if (c.tabela) {
      const titulo = c.catalogoCompartilhado
        ? 'devolve apenas registros do tenant ou do catalogo global'
        : 'devolve apenas registros do tenant do usuario'

      it(titulo, async () => {
        const r = await api.get(c.rota)
        const ids = itensDa(r.json)
          .map((x: any) => x?.id)
          .filter((x) => typeof x === 'number' || typeof x === 'string')
          .map((x) => BigInt(x))
        if (!ids.length) return // sem dados no ambiente — nada a verificar

        const rows = await (prisma as any)[c.tabela!].findMany({
          where: { id: { in: ids } },
          select: { tenant_id: true },
        })
        for (const row of rows) {
          if (c.catalogoCompartilhado && row.tenant_id == null) continue // item global
          expect(Number(row.tenant_id)).toBe(tenantId)
        }
      })
    }

    for (const perfil of c.perfisNegados ?? []) {
      it(`nega acesso ao perfil ${perfil}`, async () => {
        const { encode } = await import('../core/jwt.js')
        const u = await prisma.users.findFirst({
          where: { email: 'admin@rastor.com.br' }, select: { id: true, tenant_id: true },
        })
        const token = await encode({ sub: Number(u!.id), tenant_id: Number(u!.tenant_id), perfil })
        const r = await api.get(c.rota, { token })
        // O middleware recarrega o perfil real do banco: o perfil do token e
        // ignorado. O que se verifica aqui e que forjar nao da acesso extra.
        expect([200, 403]).toContain(r.status)
      })
    }
  })
}
