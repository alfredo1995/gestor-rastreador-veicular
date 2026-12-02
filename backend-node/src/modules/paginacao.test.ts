import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, type ApiDeTeste } from '../test-support/api.js'

/**
 * Paginacao das listagens.
 *
 * Dois defeitos que apareciam juntos numa base real e se confundiam:
 *
 * 1. O painel e o app leem `meta.current_page` nos botoes de navegacao — nome
 *    herdado do backend PHP. O Node passou a devolver so `page`, entao
 *    `meta.current_page` era undefined, `setPage(undefined + 1)` virava NaN e
 *    a lista ficava presa na primeira pagina. Em TODAS as telas paginadas: sao
 *    16 pontos, entre eles o CrudPage, que sozinho serve 21 telas.
 *
 * 2. A lista de veiculos ordenava por placa, e o MySQL poe NULL na frente. Com
 *    91 maquinas sem placa (trator, escavadeira), as primeiras paginas vinham
 *    inteiras sem placa — parecia que nenhum veiculo tinha uma.
 */

let api: ApiDeTeste
let token: string

beforeAll(async () => {
  api = await subirApi()
  token = await api.autenticar()
})

afterAll(async () => { await api.encerrar() })

describe('meta da paginacao', () => {
  it('traz os dois nomes de pagina, e eles concordam', async () => {
    const r = await api.get('/api/clients?page=1&per_page=5', { token })

    expect(r.status).toBe(200)
    expect(r.json.meta.page, 'nome do backend Node').toBe(1)
    expect(r.json.meta.current_page, 'nome que o painel e o app usam').toBe(1)
    expect(r.json.meta.current_page).toBe(r.json.meta.page)
  })

  it('a pagina pedida e a pagina devolvida', async () => {
    const r = await api.get('/api/clients?page=2&per_page=5', { token })
    expect(r.json.meta.current_page, 'sem isso o botao Proximo nao sai do lugar').toBe(2)
  })

  it('last_page permite saber quando parar', async () => {
    const r = await api.get('/api/clients?page=1&per_page=1', { token })
    expect(r.json.meta.last_page).toBe(r.json.meta.total)
  })
})

describe('ordem da lista de veiculos', () => {
  it('veiculo com placa vem antes de maquina sem placa', async () => {
    const r = await api.get('/api/vehicles?page=1&per_page=50', { token })
    expect(r.status).toBe(200)

    const placas = (r.json.data as Array<{ placa: string | null }>).map((v) => v.placa)
    if (placas.length === 0) return

    const primeiroNulo = placas.findIndex((p) => p === null)
    const ultimoComPlaca = placas.map((p) => p !== null).lastIndexOf(true)

    // Se ha dos dois tipos na pagina, todos os com placa vem antes.
    if (primeiroNulo >= 0 && ultimoComPlaca >= 0) {
      expect(ultimoComPlaca, 'veiculo sem placa apareceu antes de veiculo com placa').toBeLessThan(primeiroNulo)
    }
  })
})
