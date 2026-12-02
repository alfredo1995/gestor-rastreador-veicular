import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, type ApiDeTeste } from '../test-support/api.js'

/**
 * Cobertura dos modulos que concentram SQL escrito a mao.
 *
 * Estes modulos — reports, leads, nps, referrals — somam a maior parte das
 * consultas montadas manualmente do sistema e ate aqui nao tinham teste
 * nenhum. Isso os torna o risco central da migracao para PostgreSQL: SQL com
 * sintaxe do MySQL nao falha na compilacao, falha quando alguem abre a tela.
 *
 * O objetivo aqui nao e validar regra de negocio a fundo, e sim garantir que
 * cada consulta EXECUTA e devolve o formato esperado — o suficiente para que
 * uma incompatibilidade apareca no CI e nao no cliente. A suite roda contra
 * os dois bancos (DB_PROVIDER), que e onde esta o valor.
 */

let api: ApiDeTeste
const hoje = new Date().toISOString().slice(0, 10)
const inicioMes = `${hoje.slice(0, 7)}-01`

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
})
afterAll(() => api.encerrar())

/** Toda resposta de sucesso do sistema segue { success, message, data }. */
function envelopeOk(r: { status: number; json: any }, rota: string) {
  expect(r.status, `${rota} devolveu ${r.status}: ${JSON.stringify(r.json)?.slice(0, 200)}`).toBe(200)
  expect(r.json.success, rota).toBe(true)
  expect(r.json).toHaveProperty('data')
}

describe('relatorios', () => {
  it('financeiro executa e devolve dados', async () => {
    const r = await api.get(`/api/reports/financial?data_de=${inicioMes}&data_ate=${hoje}`)
    envelopeOk(r, 'GET /reports/financial')
  })

  it('vendedores executa e devolve dados', async () => {
    const r = await api.get(`/api/reports/sellers?data_de=${inicioMes}&data_ate=${hoje}`)
    envelopeOk(r, 'GET /reports/sellers')
  })

  it('instalacoes executa e devolve dados', async () => {
    const r = await api.get(`/api/reports/installations?data_de=${inicioMes}&data_ate=${hoje}`)
    envelopeOk(r, 'GET /reports/installations')
  })

  it('clientes executa e devolve dados', async () => {
    const r = await api.get(`/api/reports/clients?data_de=${inicioMes}&data_ate=${hoje}`)
    envelopeOk(r, 'GET /reports/clients')
  })

  it('estrategico devolve MRR, ARR e serie mes a mes', async () => {
    const r = await api.get('/api/reports/strategic?meses=12')
    envelopeOk(r, 'GET /reports/strategic')
    const d = r.json.data
    expect(d.mrr_atual).toBeTypeOf('number')
    expect(d.arr_atual).toBeTypeOf('number')
    expect(Array.isArray(d.series ?? d.serie)).toBe(true)
  })

  it('estrategico respeita a janela de meses pedida', async () => {
    const r = await api.get('/api/reports/strategic?meses=3')
    envelopeOk(r, 'GET /reports/strategic?meses=3')
    const serie = r.json.data.series ?? r.json.data.serie ?? []
    expect(serie.length).toBeLessThanOrEqual(4) // 3 meses + o corrente
  })

  it('exige autenticacao', async () => {
    const r = await api.get('/api/reports/strategic', { token: null })
    expect(r.status).toBe(401)
  })
})

describe('funil de vendas (leads)', () => {
  it('lista leads', async () => {
    const r = await api.get('/api/leads?page=1&per_page=5')
    envelopeOk(r, 'GET /leads')
  })

  it('funil devolve contagem por estagio', async () => {
    const r = await api.get('/api/leads/funnel?meses=3')
    envelopeOk(r, 'GET /leads/funnel')
    const estagios = r.json.data.stages ?? r.json.data.por_estagio
    expect(estagios, 'funil deveria trazer os estagios').toBeTruthy()
  })

  it('funil agrega por origem sem quebrar', async () => {
    const r = await api.get('/api/leads/funnel?meses=12')
    envelopeOk(r, 'GET /leads/funnel?meses=12')
    if (r.json.data.por_origem) expect(Array.isArray(r.json.data.por_origem)).toBe(true)
  })

  it('404 para lead inexistente', async () => {
    const r = await api.get('/api/leads/99999999')
    expect(r.status).toBe(404)
  })

  it('exige autenticacao', async () => {
    const r = await api.get('/api/leads', { token: null })
    expect(r.status).toBe(401)
  })
})

describe('NPS', () => {
  it('estatisticas executam e trazem a distribuicao', async () => {
    const r = await api.get('/api/nps/stats?meses=3')
    envelopeOk(r, 'GET /nps/stats')
    const d = r.json.data
    expect(d.promotores).toBeTypeOf('number')
    expect(d.detratores).toBeTypeOf('number')
    expect(d.nps_score).toBeTypeOf('number')
  })

  it('score fica na faixa valida de -100 a 100', async () => {
    const r = await api.get('/api/nps/stats?meses=12')
    envelopeOk(r, 'GET /nps/stats?meses=12')
    const s = r.json.data.nps_score
    expect(s).toBeGreaterThanOrEqual(-100)
    expect(s).toBeLessThanOrEqual(100)
  })

  it('lista respostas', async () => {
    const r = await api.get('/api/nps?page=1&per_page=5')
    envelopeOk(r, 'GET /nps')
  })

  it('token publico invalido nao expoe dado nem quebra', async () => {
    const r = await api.get('/api/portal/nps/token-que-nao-existe', { token: null })
    expect([200, 404]).toContain(r.status)
    expect(r.texto).not.toMatch(/error|exception|syntax/i)
  })
})

describe('indicacoes (referrals)', () => {
  it('estatisticas executam', async () => {
    const r = await api.get('/api/referrals/stats?meses=3')
    envelopeOk(r, 'GET /referrals/stats')
  })

  it('lista indicacoes', async () => {
    const r = await api.get('/api/referrals?page=1&per_page=5')
    envelopeOk(r, 'GET /referrals')
  })

  it('codigo publico inexistente nao quebra', async () => {
    const r = await api.get('/api/portal/indique/CODIGO-INEXISTENTE', { token: null })
    expect([200, 404]).toContain(r.status)
    expect(r.texto).not.toMatch(/syntax|exception/i)
  })
})

describe('regua de cobranca — estatisticas', () => {
  it('estatisticas executam', async () => {
    const r = await api.get('/api/dunning/stats')
    envelopeOk(r, 'GET /dunning/stats')
  })
})

describe('fluxo de caixa', () => {
  it('executa e devolve dados', async () => {
    const r = await api.get(`/api/cashflow?data_de=${inicioMes}&data_ate=${hoje}`)
    envelopeOk(r, 'GET /cashflow')
  })
})
