import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { subirApi, type ApiDeTeste } from '../test-support/api.js'
import { prisma } from '../config/database.js'
import { FAIXA_ROTAS_PUBLICAS, geradorDeIp } from '../test-support/enderecos-de-teste.js'

/**
 * Rotas publicas — a maior superficie de ataque do sistema.
 *
 * Quatro rotas ficam abertas na internet por necessidade, porque o cliente
 * final acessa sem login: assinatura de contrato, resposta de NPS, landing de
 * indicacao e o webhook do WhatsApp. Ate aqui nenhuma tinha rate limit nem
 * registro de tentativa, entao varrer o espaco de tokens era gratuito.
 *
 * Estes testes cobrem os dois lados: a protecao precisa bloquear abuso E
 * continuar deixando o cliente legitimo assinar o contrato dele.
 */

let api: ApiDeTeste

/** IP unico por caso, para os contadores nao vazarem entre testes. */
const novoIp = geradorDeIp(FAIXA_ROTAS_PUBLICAS)

const ACOES_PUBLICAS = ['pub_contrato', 'pub_nps', 'pub_indicacao', 'pub_bot']

async function limparContadores() {
  await prisma.rate_limits.deleteMany({ where: { action: { in: ACOES_PUBLICAS } } })
}

beforeAll(async () => { api = await subirApi() })
beforeEach(limparContadores)
afterAll(async () => { await limparContadores(); await api.encerrar() })

describe('assinatura de contrato', () => {
  it('token inexistente devolve 404 sem revelar nada', async () => {
    const r = await api.get('/api/contracts/sign/token-inexistente-aaaa', { token: null, ip: novoIp() })
    expect(r.status).toBe(404)
    expect(r.texto).not.toMatch(/select|from |cpf|cnpj/i)
  })

  it('bloqueia varredura de tokens com 429', async () => {
    const ip = novoIp()
    const codigos: number[] = []
    for (let i = 0; i < 34; i++) {
      const r = await api.get(`/api/contracts/sign/tentativa-${i}`, { token: null, ip })
      codigos.push(r.status)
    }
    expect(codigos.slice(0, 30).every((c) => c === 404), 'as primeiras devem passar').toBe(true)
    expect(codigos.at(-1), 'apos o limite deve bloquear').toBe(429)
  })

  it('bloqueio de um IP nao afeta outro cliente', async () => {
    const atacante = novoIp()
    for (let i = 0; i < 32; i++) await api.get(`/api/contracts/sign/x${i}`, { token: null, ip: atacante })
    expect((await api.get('/api/contracts/sign/y', { token: null, ip: atacante })).status).toBe(429)

    // Cliente legitimo, em outro IP, segue conseguindo acessar.
    const r = await api.get('/api/contracts/sign/algum-token', { token: null, ip: novoIp() })
    expect(r.status).toBe(404) // nao existe, mas NAO foi bloqueado
  })
})

describe('pesquisa de satisfacao (NPS)', () => {
  it('recusa token curto demais para ser real', async () => {
    const r = await api.get('/api/portal/nps/abc', { token: null, ip: novoIp() })
    expect(r.status).toBe(400)
  })

  it('token inexistente nao expoe dado de cliente', async () => {
    const r = await api.get('/api/portal/nps/0123456789abcdef0123456789abcdef', { token: null, ip: novoIp() })
    expect([404, 400]).toContain(r.status)
    expect(r.texto).not.toMatch(/placa|cpf|telefone/i)
  })

  it('bloqueia varredura com 429', async () => {
    const ip = novoIp()
    let ultimo = 0
    for (let i = 0; i < 34; i++) {
      ultimo = (await api.get(`/api/portal/nps/0123456789abcdef${String(i).padStart(16, '0')}`, { token: null, ip })).status
    }
    expect(ultimo).toBe(429)
  })
})

describe('programa de indicacao', () => {
  it('codigo inexistente devolve 404', async () => {
    const r = await api.get('/api/portal/indique/CODIGO-QUE-NAO-EXISTE', { token: null, ip: novoIp() })
    expect(r.status).toBe(404)
  })

  it('bloqueia enumeracao de codigos com 429', async () => {
    // O `referral_code` nao e gerado por codigo nenhum no sistema — vem
    // preenchido de fora e pode ser curto e sequencial. Sem freio, varrer o
    // espaco e barato e cada acerto revela nome de cliente e da empresa.
    const ip = novoIp()
    let ultimo = 0
    for (let i = 0; i < 24; i++) {
      ultimo = (await api.get(`/api/portal/indique/IND${String(i).padStart(4, '0')}`, { token: null, ip })).status
    }
    expect(ultimo).toBe(429)
  })

  it('nao revela quantos clientes existem pela diferenca de resposta', async () => {
    const a = await api.get('/api/portal/indique/AAAA0001', { token: null, ip: novoIp() })
    const b = await api.get('/api/portal/indique/ZZZZ9999', { token: null, ip: novoIp() })
    expect(a.status).toBe(b.status)
    expect(a.json?.message).toBe(b.json?.message)
  })
})

/**
 * Ate 16/09/2026 o webhook do bot respondia 200 a qualquer um, sem token, e
 * estes testes provavam exatamente isso. A autenticacao em si esta coberta em
 * `bot/bot.webhook.test.ts`; aqui fica o que e da borda publica.
 */
describe('webhook do bot', () => {
  it('o endereco antigo, sem empresa e sem token, esta desativado', async () => {
    const r = await api.post('/api/bot/webhook', { number: '11999999999', message: 'oi' }, { token: null, ip: novoIp() })
    expect(r.status).toBe(410)
  })

  it('sem token, o endereco por empresa recusa', async () => {
    const r = await api.post('/api/bot/webhook/1', { number: '11999999999', message: 'oi' }, { token: null, ip: novoIp() })
    expect(r.status).toBe(401)
  })

  it('tem limite mais folgado, compativel com rajada do provedor', async () => {
    // O provedor de WhatsApp entrega em lote; 50 chamadas seguidas sao uso
    // normal e nao podem virar 429 (aqui recusadas por token, que e o que
    // um provedor mal configurado veria — nunca por limite).
    const ip = novoIp()
    for (let i = 0; i < 50; i++) {
      const r = await api.post('/api/bot/webhook/1', { number: '11999999999', message: 'oi' }, { token: null, ip })
      expect(r.status, `chamada ${i + 1} nao deveria ser bloqueada por limite`).not.toBe(429)
    }
  })
})

describe('escopo dos middlewares publicos', () => {
  /**
   * REGRESSAO de um erro ja cometido duas vezes neste projeto.
   *
   * Os routers publicos sao montados com `api.use(router)`, sem prefixo. Nessa
   * montagem, um `router.use(middleware)` SEM path recebe TODAS as requisicoes
   * de /api — nao so as do proprio modulo. Foi o que derrubou a v6.2 (um
   * requireProfile capturou tudo e devolveu 403 no sistema inteiro) e foi o
   * que aconteceu de novo ao ligar estes limitadores: o limite mais apertado
   * dos quatro passou a valer para qualquer rota.
   *
   * O teste abaixo falha se alguem remover o path de um desses `use`.
   */
  it('o limite de uma rota publica nao vaza para as demais rotas', async () => {
    const ip = novoIp()

    // Estoura o orcamento da rota de indicacao (a mais apertada: 20).
    for (let i = 0; i < 25; i++) {
      await api.get(`/api/portal/indique/COD${i}`, { token: null, ip })
    }
    expect((await api.get('/api/portal/indique/X', { token: null, ip })).status).toBe(429)

    // Nenhuma outra rota pode ter sido afetada pelo mesmo IP.
    const contrato = await api.get('/api/contracts/sign/qualquer-token', { token: null, ip })
    expect(contrato.status, 'contrato foi bloqueado pelo limite da indicacao').toBe(404)

    const bot = await api.post('/api/bot/webhook', {}, { token: null, ip })
    expect(bot.status, 'webhook foi bloqueado pelo limite da indicacao').toBe(410)

    const saude = await api.get('/api/health', { token: null, ip })
    expect(saude.status, 'health foi bloqueado pelo limite da indicacao').toBe(200)
  })
})

describe('registro de tentativa de acesso negado', () => {
  it('401 em rota autenticada nao expoe detalhe interno', async () => {
    const r = await api.get('/api/clients', { token: null })
    expect(r.status).toBe(401)
    expect(r.json.message).toBeTypeOf('string')
    expect(r.texto).not.toMatch(/stack|at Object|node_modules/i)
  })

  it('403 em rota administrativa nao expoe detalhe interno', async () => {
    await api.autenticar()
    const r = await api.get('/api/admin/tenants')
    expect(r.status).toBe(403)
    expect(r.texto).not.toMatch(/stack|node_modules/i)
  })
})
