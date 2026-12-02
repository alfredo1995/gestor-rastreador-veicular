/**
 * As rotas do reajuste, pela porta que a tela usa.
 *
 * ─── Por que este arquivo existe ──────────────────────────────────────
 *
 * `reajuste.test.ts` chama `preverReajuste()` e `aplicarReajuste()` direto. Ele
 * prova a REGRA — o acumulo composto, a janela do aniversario, a recusa quando
 * falta mes — e nunca tocou na camada HTTP.
 *
 * Enquanto isso, `tid()` lia `req.tenantId`, uma propriedade que NAO EXISTE
 * (o valor mora em `req.auth.tenantId`, e os outros 47 modulos leem de la). As
 * cinco rotas respondiam **403 "Empresa nao identificada" para todo mundo**, e
 * a tela de Reajuste Anual nunca mostrou uma linha desde que foi publicada, em
 * 27/08/2026. A suite ficou verde o tempo inteiro.
 *
 * O TypeScript tambem nao pegou: o parametro era um tipo estrutural inventado
 * ali (`{ tenantId?: number }`), opcional, e cada chamada vinha com
 * `tid(req as never)` — que desliga a verificacao no ponto exato onde ela
 * pegaria o erro.
 *
 * A licao nao e sobre esta funcao: **testar a regra nao testa a porta.** O que
 * o usuario abre e a rota, e e ela que precisa responder.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, type ApiDeTeste } from '../../test-support/api.js'

let api: ApiDeTeste

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
})

afterAll(async () => { await api.encerrar() })

describe('reajuste · a porta que a tela usa', () => {
  /**
   * O teste que teria pego o defeito no dia em que ele entrou.
   *
   * Nao afirma sobre o CONTEUDO — quantas placas ha, quanto sobe — porque isso
   * depende do estado do banco e ja e coberto pela suite de regra. Afirma que
   * a empresa da sessao foi RECONHECIDA, que era o unico ponto quebrado.
   */
  it('GET /reajustes/preview responde para o admin da empresa', async () => {
    const r = await api.get('/api/reajustes/preview')
    expect(r.status, `403 aqui significa que a empresa da sessao nao foi reconhecida: ${r.texto}`).toBe(200)
    expect(r.json.data).toHaveProperty('a_reajustar')
    expect(r.json.data).toHaveProperty('impedidas')
    expect(r.json.data.tenant_id, 'a previsao saiu sem empresa').toBeGreaterThan(0)
  })

  it('GET /reajustes lista os ja aplicados', async () => {
    const r = await api.get('/api/reajustes')
    expect(r.status, r.texto).toBe(200)
    expect(Array.isArray(r.json.data)).toBe(true)
  })

  /**
   * A serie precisa sair pela rota tambem: e dela que a tela monta a lista de
   * meses e diz quais faltam. Com o `tid` quebrado, ela respondia 403 e a tela
   * nao tinha como distinguir "serie vazia" de "sem acesso".
   */
  it('GET /indices devolve a serie do IPCA', async () => {
    const r = await api.get('/api/indices?indice=ipca')
    expect(r.status, r.texto).toBe(200)
    expect(Array.isArray(r.json.data)).toBe(true)
  })

  /**
   * Sem sessao continua sendo 401, e nao 200: a correcao do `tid` nao pode ter
   * aberto o modulo. Reajuste muda o que o cliente paga.
   */
  it('sem token nao entra', async () => {
    const r = await api.get('/api/reajustes/preview', { token: null })
    expect(r.status).toBe(401)
  })
})
