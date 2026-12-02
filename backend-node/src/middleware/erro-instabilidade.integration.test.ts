import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, type ApiDeTeste } from '../test-support/api.js'
import { MENSAGEM_INSTABILIDADE } from './error.js'

/**
 * A mensagem generica vale SO para o erro que ninguem previu.
 *
 * Pedido do dono do sistema em 20/08/2026: "se gerar erros, nao apresentar no
 * front o erro e sim uma mensagem de instabilidade". A leitura literal —
 * trocar TODA mensagem — destruiria a orientacao que o usuario precisa para
 * resolver sozinho, e mandaria gente ligar para o suporte por causa de campo
 * mal preenchido.
 *
 * Entao a regra e: erro PREVISTO mantem o texto especifico; erro NAO PREVISTO
 * (500) vira a mensagem de instabilidade. Estes testes existem para que essa
 * distincao nao seja "simplificada" depois por quem so leu o pedido.
 */

let api: ApiDeTeste

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
})

afterAll(async () => {
  await api.encerrar()
})

describe('mensagem de erro — o que o usuario le', () => {
  it('validacao continua dizendo O QUE corrigir', async () => {
    // ICCID vazio: o backend recusa com 422 e a lista de campos. Se isso
    // virasse "instabilidade", a pessoa nao teria como saber o que fazer.
    const r = await api.post('/api/chips', { iccid: '' })
    expect(r.status).toBe(422)
    expect(r.json.message).not.toBe(MENSAGEM_INSTABILIDADE)
    expect(r.json.message).toBeTruthy()
  })

  it('conflito continua dizendo QUAL valor ja existe', async () => {
    // O caso real: cadastrar um ICCID repetido. A mensagem devolve o numero
    // para quem digitou conferir. Generalizar isso seria perder o motivo.
    const iccid = '89550000000000098801'
    const primeiro = await api.post('/api/chips', { iccid })
    if (primeiro.status !== 201) return // ambiente sem permissao para criar

    const repetido = await api.post('/api/chips', { iccid })
    expect(repetido.status).toBe(409)
    expect(repetido.json.message).toContain(iccid)
    expect(repetido.json.message).not.toBe(MENSAGEM_INSTABILIDADE)

    if (primeiro.json?.data?.id) {
      await api.delete(`/api/chips/${primeiro.json.data.id}`)
    }
  })

  it('nao encontrado continua sendo nao encontrado', async () => {
    const r = await api.get('/api/chips/999999999')
    expect([404, 422]).toContain(r.status)
    expect(r.json.message).not.toBe(MENSAGEM_INSTABILIDADE)
  })

  it('a mensagem de instabilidade nao entrega detalhe tecnico', async () => {
    // Ela e lida por quem opera, nao por quem conserta. Pilha, nome de tabela
    // e caminho de arquivo vao para o log e para o Sentry — nunca para a tela.
    expect(MENSAGEM_INSTABILIDADE).not.toMatch(/error|exception|stack|prisma|sql/i)
    // E precisa dizer o que fazer, senao e so um "deu errado" mais bonito.
    expect(MENSAGEM_INSTABILIDADE.toLowerCase()).toContain('aguarde')
    expect(MENSAGEM_INSTABILIDADE.toLowerCase()).toContain('suporte')
  })
})
