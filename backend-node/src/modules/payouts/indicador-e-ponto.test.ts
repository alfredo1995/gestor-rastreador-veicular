import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'

/**
 * O fechamento passa a cobrir INDICADOR e PONTO DE INSTALACAO.
 *
 * ─── O que estes testes protegem ──────────────────────────────────────
 *
 * 1. **Os dois tipos EXISTEM.** Ate 27/08/2026 `TIPO` era
 *    `z.enum(['vendedor','tecnico'])`: pedir indicador devolvia 422, e os
 *    precos ja cadastrados (`installation_points.valor_por_instalacao` e
 *    `referrals.recompensa_valor`) nao eram somados em lugar nenhum.
 *
 * 2. **Cada tipo apura pela SUA regra.** O despachante substituiu um ternario
 *    `tipo === 'vendedor' ? A : B` que, com quatro tipos, mandaria indicador e
 *    ponto para a apuracao de TECNICO — devolvendo o numero de outra pessoa,
 *    que e pior que devolver vazio. Ha um caso montado so para isso.
 *
 * 3. **O ponto e QUANTIDADE x PRECO DELE**, e nao a soma do valor das ordens:
 *    o que a oficina cobra nao e o que a empresa cobra do cliente.
 *
 * 4. **So conta o que exige montagem.** Manutencao feita no ponto nao e
 *    instalacao, e a coluna se chama `valor_por_instalacao`.
 *
 * 5. **Ordem sem ponto nao paga ninguem** — atendimento na casa do cliente nao
 *    usou oficina.
 */

let api: ApiDeTeste
let tenantA: number
let clienteId: bigint
let veiculoId: bigint

const lixo = {
  ordens: [] as bigint[],
  pontos: [] as bigint[],
  indicacoes: [] as bigint[],
  payouts: [] as bigint[],
}

/** Periodo proprio, no passado, para nao disputar com o mes corrente. */
const PERIODO = '2026-04'
const DENTRO = new Date('2026-04-15T10:00:00Z')
const FORA = new Date('2026-03-15T10:00:00Z')

const VALOR_POR_INSTALACAO = 90

async function criarPonto(nome: string, valor: number | null = VALOR_POR_INSTALACAO): Promise<bigint> {
  const p = await prisma.installation_points.create({
    data: {
      tenant_id: BigInt(tenantA), nome, cidade: 'PRESIDENTE PRUDENTE',
      valor_por_instalacao: valor, status: 'ativo',
      created_at: new Date(), updated_at: new Date(),
    },
    select: { id: true },
  })
  lixo.pontos.push(p.id)
  return p.id
}

async function criarOrdemConcluida(p: {
  ponto: bigint | null
  tipo: string
  valor: number
  concluidaEm?: Date
  status?: string
}): Promise<void> {
  const o = await prisma.service_orders.create({
    data: {
      tenant_id: BigInt(tenantA),
      numero_os: `OS-PAY-${lixo.ordens.length}-${Date.now() % 100000}`,
      tipo_servico: p.tipo, client_id: clienteId, vehicle_id: veiculoId,
      installation_point_id: p.ponto, valor: p.valor,
      status: p.status ?? 'concluida',
      data_conclusao: p.concluidaEm ?? DENTRO,
      created_at: DENTRO, updated_at: DENTRO,
    },
    select: { id: true },
  })
  lixo.ordens.push(o.id)
}

async function criarIndicacao(valor: number, convertidaEm: Date | null, status = 'convertido'): Promise<void> {
  const r = await prisma.referrals.create({
    data: {
      tenant_id: BigInt(tenantA), indicador_client_id: clienteId,
      codigo_usado: `IND${lixo.indicacoes.length}${Date.now() % 10000}`,
      status, recompensa_valor: valor, recompensa_aplicada: 1,
      data_conversao: convertidaEm, created_at: new Date(), updated_at: new Date(),
    },
    select: { id: true },
  })
  lixo.indicacoes.push(r.id)
}

async function preview(tipo: string) {
  const r = await api.get(`/api/payouts/preview?tipo=${tipo}&periodo=${PERIODO}`)
  expect(r.status, `preview ${tipo} devolveu ${r.status}: ${r.texto.slice(0, 200)}`).toBe(200)
  return r.json.data.items as Array<{ pessoa_id: number; pessoa_nome: string; pessoa_origem: string; valor_total: number }>
}

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantA = await tenantDeTeste()

  const c = await prisma.clients.findFirst({ where: { tenant_id: BigInt(tenantA) }, select: { id: true } })
  const v = await prisma.vehicles.findFirst({ where: { tenant_id: BigInt(tenantA) }, select: { id: true } })
  if (!c || !v) throw new Error('semente sem cliente ou veiculo')
  clienteId = c.id
  veiculoId = v.id
})

afterAll(async () => {
  if (lixo.payouts.length) await prisma.payouts.deleteMany({ where: { id: { in: lixo.payouts } } })
  if (lixo.ordens.length) await prisma.service_orders.deleteMany({ where: { id: { in: lixo.ordens } } })
  if (lixo.pontos.length) await prisma.installation_points.deleteMany({ where: { id: { in: lixo.pontos } } })
  if (lixo.indicacoes.length) await prisma.referrals.deleteMany({ where: { id: { in: lixo.indicacoes } } })
  await api.encerrar()
})

describe('os dois tipos existem', () => {
  it('indicador e ponto sao aceitos pela rota', async () => {
    for (const tipo of ['indicador', 'ponto']) {
      const r = await api.get(`/api/payouts/preview?tipo=${tipo}&periodo=${PERIODO}`)
      expect(r.status, `tipo "${tipo}" foi recusado`).toBe(200)
    }
  })

  it('tipo inventado continua sendo recusado', async () => {
    const r = await api.get(`/api/payouts/preview?tipo=zelador&periodo=${PERIODO}`)
    expect(r.status).toBe(422)
  })
})

describe('o ponto de instalacao', () => {
  it('recebe QUANTIDADE x o preco DELE, e nao a soma do valor das ordens', async () => {
    const ponto = await criarPonto('OFICINA QUE RECEBE')
    // Duas instalacoes de R$ 400 cada. Se a conta fosse a soma do valor das
    // ordens, daria 800 — e o ponto receberia o que a empresa cobra do cliente.
    await criarOrdemConcluida({ ponto, tipo: 'instalacao', valor: 400 })
    await criarOrdemConcluida({ ponto, tipo: 'instalacao', valor: 400 })

    const linha = (await preview('ponto')).find((p) => p.pessoa_id === Number(ponto))

    expect(linha?.valor_total, 'a conta nao e 2 x valor_por_instalacao').toBe(2 * VALOR_POR_INSTALACAO)
    expect(linha?.pessoa_origem).toBe('installation_points')
  })

  /** `valor_por_instalacao` — manutencao no ponto nao e instalacao. */
  it('so conta servico que exige montar equipamento', async () => {
    const ponto = await criarPonto('SO O QUE MONTA')
    await criarOrdemConcluida({ ponto, tipo: 'instalacao', valor: 100 })
    await criarOrdemConcluida({ ponto, tipo: 'manutencao', valor: 100 })
    await criarOrdemConcluida({ ponto, tipo: 'vistoria', valor: 100 })

    const linha = (await preview('ponto')).find((p) => p.pessoa_id === Number(ponto))
    expect(linha?.valor_total, 'manutencao ou vistoria entraram na conta').toBe(VALOR_POR_INSTALACAO)
  })

  it('troca de equipamento conta — e montagem fisica no ponto', async () => {
    const ponto = await criarPonto('TROCA CONTA')
    await criarOrdemConcluida({ ponto, tipo: 'troca_equipamento', valor: 100 })

    const linha = (await preview('ponto')).find((p) => p.pessoa_id === Number(ponto))
    expect(linha?.valor_total).toBe(VALOR_POR_INSTALACAO)
  })

  it('ordem sem ponto nao paga ninguem', async () => {
    const ponto = await criarPonto('NAO HOSPEDOU NADA')
    await criarOrdemConcluida({ ponto: null, tipo: 'instalacao', valor: 500 })

    const linha = (await preview('ponto')).find((p) => p.pessoa_id === Number(ponto))
    expect(linha, 'ponto sem ordem nenhuma apareceu no fechamento').toBeUndefined()
  })

  it('ordem nao concluida nao paga', async () => {
    const ponto = await criarPonto('AINDA EM ANDAMENTO')
    await criarOrdemConcluida({ ponto, tipo: 'instalacao', valor: 100, status: 'em_andamento' })

    const linha = (await preview('ponto')).find((p) => p.pessoa_id === Number(ponto))
    expect(linha).toBeUndefined()
  })

  it('ponto sem preco cadastrado nao entra', async () => {
    const ponto = await criarPonto('SEM PRECO', null)
    await criarOrdemConcluida({ ponto, tipo: 'instalacao', valor: 100 })

    const linha = (await preview('ponto')).find((p) => p.pessoa_id === Number(ponto))
    expect(linha, 'ponto sem valor_por_instalacao gerou fechamento de R$ 0,00').toBeUndefined()
  })

  it('instalacao de outro mes nao entra neste fechamento', async () => {
    const ponto = await criarPonto('MES PASSADO')
    await criarOrdemConcluida({ ponto, tipo: 'instalacao', valor: 100, concluidaEm: FORA })

    const linha = (await preview('ponto')).find((p) => p.pessoa_id === Number(ponto))
    expect(linha).toBeUndefined()
  })
})

describe('o indicador', () => {
  it('soma as recompensas convertidas no periodo, e o indicador e um CLIENTE', async () => {
    await criarIndicacao(50, DENTRO)
    await criarIndicacao(30, DENTRO)
    await criarIndicacao(999, FORA)

    const linha = (await preview('indicador')).find((p) => p.pessoa_id === Number(clienteId))

    expect(linha?.valor_total, 'a soma ignorou a data de conversao').toBe(80)
    expect(linha?.pessoa_origem, 'quem indica e um cliente, e nao alguem da equipe').toBe('clients')
  })

  /**
   * `POST /referrals/:id/credit` grava valor E `recompensa_aplicada=1` na mesma
   * chamada. Filtrar por "ainda nao aplicada" daria sempre zero, e o
   * fechamento nasceria vazio parecendo correto.
   */
  it('recompensa ja marcada como aplicada CONTA — a marca diz que o valor foi decidido', async () => {
    const linha = (await preview('indicador')).find((p) => p.pessoa_id === Number(clienteId))
    expect(linha?.valor_total, 'o fechamento do indicador nasceu vazio').toBeGreaterThan(0)
  })

  it('indicacao ainda pendente nao paga', async () => {
    const antes = (await preview('indicador')).find((p) => p.pessoa_id === Number(clienteId))?.valor_total ?? 0
    await criarIndicacao(500, DENTRO, 'pendente')
    const depois = (await preview('indicador')).find((p) => p.pessoa_id === Number(clienteId))?.valor_total ?? 0
    expect(depois, 'indicacao pendente entrou no fechamento').toBe(antes)
  })
})

describe('cada tipo apura pela sua regra', () => {
  /**
   * O CASO QUE DENUNCIA O TERNARIO. Com `tipo === 'vendedor' ? A : B`, pedir
   * "ponto" ou "indicador" executaria a apuracao de TECNICO — e o fechamento
   * sairia com pessoas e valores de outra categoria.
   */
  it('pedir ponto nao devolve a apuracao de tecnico', async () => {
    const ponto = await criarPonto('PROVA DO DESPACHANTE')
    await criarOrdemConcluida({ ponto, tipo: 'instalacao', valor: 777 })

    const pontos = await preview('ponto')
    const tecnicos = await preview('tecnico')

    expect(pontos.every((p) => p.pessoa_origem === 'installation_points'),
      'a apuracao de ponto devolveu gente de outra origem').toBe(true)
    expect(tecnicos.some((t) => t.pessoa_origem === 'installation_points'),
      'a apuracao de tecnico devolveu pontos de instalacao').toBe(false)
  })

  it('pedir indicador nao devolve a apuracao de tecnico', async () => {
    const indicadores = await preview('indicador')
    expect(indicadores.every((p) => p.pessoa_origem === 'clients'),
      'a apuracao de indicador devolveu gente de outra origem').toBe(true)
  })
})

describe('gerar o fechamento persiste', () => {
  it('grava um payout por ponto, com a origem certa', async () => {
    const ponto = await criarPonto('PONTO QUE VIRA FECHAMENTO')
    await criarOrdemConcluida({ ponto, tipo: 'instalacao', valor: 100 })

    const r = await api.post('/api/payouts/generate', { tipo: 'ponto', periodo: PERIODO })
    expect(r.status, `generate devolveu ${r.status}: ${r.texto.slice(0, 200)}`).toBe(200)

    const linha = await prisma.payouts.findFirst({
      where: { tenant_id: BigInt(tenantA), tipo: 'ponto', pessoa_id: ponto, periodo: PERIODO },
    })
    expect(linha, 'o fechamento do ponto nao foi gravado').toBeTruthy()
    expect(linha?.pessoa_origem).toBe('installation_points')
    expect(Number(linha?.valor_total)).toBe(VALOR_POR_INSTALACAO)
    if (linha) lixo.payouts.push(linha.id)

    // Guarda todos os payouts do periodo para a limpeza.
    const todos = await prisma.payouts.findMany({
      where: { tenant_id: BigInt(tenantA), periodo: PERIODO }, select: { id: true },
    })
    for (const p of todos) if (!lixo.payouts.includes(p.id)) lixo.payouts.push(p.id)
  })
})
