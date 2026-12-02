import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'
import { MODELOS, ESTADO_ITEM, MOMENTO, compararPassagens } from './checklist.catalogo.js'

/**
 * As duas passagens do check-list.
 *
 * ─── O que estes testes protegem ──────────────────────────────────────
 *
 * 1. **Salvar o DEPOIS nao apaga o ANTES.** E a garantia central. A gravacao
 *    substitui o conjunto da passagem, e ate 27/08/2026 o apagar era por
 *    ordem, sem escopo — o caminho obvio para improvisar a segunda passagem
 *    destruia a primeira, que e a prova de avaria preexistente.
 *
 * 2. **A comparacao acusa a REGRESSAO, e so ela.** Item que funcionava e
 *    parou. Ir para "nao se aplica" nao e avaria: e o tecnico corrigindo a
 *    propria classificacao, e contar isso encheria a lista de falso alarme.
 *
 * 3. **`exigir_checklist` conta so o ANTES.** Somando as duas passagens, quem
 *    preenchesse so o depois fecharia a exigencia da chegada — 21 gravadas, 21
 *    esperadas, conta batida — e a vistoria que defende o instalador nunca
 *    teria sido feita.
 *
 * 4. **Corpo sem `momento` continua caindo no ANTES.** O aplicativo ja
 *    instalado no celular do tecnico nao manda o campo, e ele grava a vistoria
 *    de chegada. Mudar esse padrao mandaria a resposta dele para a passagem
 *    errada sem ninguem perceber.
 */

let api: ApiDeTeste
let tenantA: number
const ordensCriadas: bigint[] = []
const montagensCriadas: bigint[] = []

/** Veiculo com montagem ativa: instalacao nao conclui sem ela (v6.8.17). */
async function veiculoMontado(): Promise<number> {
  const tid = BigInt(tenantA)
  const veiculo = await prisma.vehicles.findFirst({ where: { tenant_id: tid }, select: { id: true } })
  if (!veiculo) throw new Error('semente sem veiculo para a empresa de teste')

  const ja = await prisma.device_assignments.findFirst({
    where: { tenant_id: tid, vehicle_id: veiculo.id, status: 'ativo' }, select: { id: true },
  })
  if (!ja) {
    const device = await prisma.devices.findFirst({ where: { tenant_id: tid }, select: { id: true } })
    if (!device) throw new Error('semente sem rastreador para a empresa de teste')
    const m = await prisma.device_assignments.create({
      data: {
        tenant_id: tid, device_id: device.id, vehicle_id: veiculo.id,
        status: 'ativo', created_at: new Date(), updated_at: new Date(),
      },
      select: { id: true },
    })
    montagensCriadas.push(m.id)
  }
  return Number(veiculo.id)
}

async function criarOrdem(): Promise<number> {
  const cliente = await prisma.clients.findFirst({
    where: { tenant_id: BigInt(tenantA) }, select: { id: true },
  })
  const r = await api.post('/api/service-orders', {
    tipo_servico: 'instalacao',
    client_id: Number(cliente!.id),
    vehicle_id: await veiculoMontado(),
  })
  expect(r.status, `criar OS devolveu ${r.status}: ${r.texto.slice(0, 200)}`).toBe(201)
  const id = Number(r.json.data.id)
  ordensCriadas.push(BigInt(id))
  return id
}

const respostas = (status: number) => MODELOS.carro.map((i) => ({ chave: i.chave, status }))

/** Salva uma passagem. `momento` omitido exercita o padrao. */
function salvar(id: number, corpo: Record<string, unknown>) {
  return api.post(`/api/service-orders/${id}/checklist`, { forma: 'carro', ...corpo })
}

const linhasDe = (id: number, momento: string) =>
  prisma.service_order_checklists.count({
    where: { service_order_id: BigInt(id), momento },
  })

async function exigir(regras: Record<string, unknown>): Promise<void> {
  const r = await api.put('/api/empresa', regras)
  expect(r.status, `gravar regra devolveu ${r.status}: ${r.texto.slice(0, 200)}`).toBe(200)
}

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantA = await tenantDeTeste()
})

beforeEach(async () => {
  await exigir({ exigir_checklist: false, exigir_checklist_depois: false, minimo_fotos: 0 })
})

afterAll(async () => {
  if (ordensCriadas.length) {
    const ids = { in: ordensCriadas }
    await prisma.service_order_checklists.deleteMany({ where: { service_order_id: ids } })
    await prisma.service_order_photos.deleteMany({ where: { service_order_id: ids } })
    await prisma.service_orders.deleteMany({ where: { id: ids } })
  }
  if (montagensCriadas.length) {
    await prisma.device_assignments.deleteMany({ where: { id: { in: montagensCriadas } } })
  }
  await prisma.tenant_parametros.deleteMany({ where: { tenant_id: BigInt(tenantA) } })
  await api.encerrar()
})

describe('as duas passagens convivem', () => {
  /** A garantia central deste arquivo. */
  it('salvar o DEPOIS nao apaga o ANTES', async () => {
    const id = await criarOrdem()
    await salvar(id, { momento: MOMENTO.ANTES, respostas: respostas(ESTADO_ITEM.FUNCIONA) })
    await salvar(id, { momento: MOMENTO.DEPOIS, respostas: respostas(ESTADO_ITEM.FUNCIONA) })

    expect(
      await linhasDe(id, MOMENTO.ANTES),
      'a vistoria de chegada foi apagada ao gravar a de saida — e ela e a prova de avaria preexistente'
    ).toBe(MODELOS.carro.length)
    expect(await linhasDe(id, MOMENTO.DEPOIS)).toBe(MODELOS.carro.length)
  })

  it('regravar uma passagem substitui SO ela', async () => {
    const id = await criarOrdem()
    await salvar(id, { momento: MOMENTO.ANTES, respostas: respostas(ESTADO_ITEM.FUNCIONA) })
    await salvar(id, { momento: MOMENTO.DEPOIS, respostas: respostas(ESTADO_ITEM.FUNCIONA) })
    // O tecnico corrige a chegada: manda duas respostas, e nao as 21.
    await salvar(id, {
      momento: MOMENTO.ANTES,
      respostas: respostas(ESTADO_ITEM.NAO_FUNCIONA).slice(0, 2),
    })

    expect(await linhasDe(id, MOMENTO.ANTES)).toBe(2)
    expect(await linhasDe(id, MOMENTO.DEPOIS), 'a outra passagem encolheu junto').toBe(MODELOS.carro.length)
  })

  /**
   * O aplicativo instalado no celular do tecnico nao manda `momento`. Se o
   * padrao mudasse, a resposta dele iria para a passagem errada — e ninguem
   * perceberia, porque a lista continuaria parecendo preenchida.
   */
  it('corpo sem momento grava no ANTES', async () => {
    const id = await criarOrdem()
    await salvar(id, { respostas: respostas(ESTADO_ITEM.FUNCIONA) })

    expect(await linhasDe(id, MOMENTO.ANTES)).toBe(MODELOS.carro.length)
    expect(await linhasDe(id, MOMENTO.DEPOIS)).toBe(0)
  })
})

describe('a comparacao', () => {
  it('acusa o item que funcionava e parou de funcionar', async () => {
    const id = await criarOrdem()
    const chave = MODELOS.carro[0]!.chave
    await salvar(id, { momento: MOMENTO.ANTES, respostas: respostas(ESTADO_ITEM.FUNCIONA) })
    await salvar(id, {
      momento: MOMENTO.DEPOIS,
      respostas: respostas(ESTADO_ITEM.FUNCIONA).map((r) =>
        r.chave === chave ? { ...r, status: ESTADO_ITEM.NAO_FUNCIONA } : r),
    })

    const r = await api.get(`/api/service-orders/${id}`)
    expect(r.status).toBe(200)
    const piorou = r.json.data.comparacao.piorou as Array<{ chave: string }>
    expect(piorou.map((p) => p.chave), 'a regressao precisa ser a lista curta que alguem le').toEqual([chave])
  })

  it('sai junto do detalhe, sem rota separada', async () => {
    // Numa rota a parte, so quem soubesse que ela existe encontraria — e o
    // valor das duas passagens e justamente nao depender de conferir 21 pares.
    const id = await criarOrdem()
    await salvar(id, { momento: MOMENTO.ANTES, respostas: respostas(ESTADO_ITEM.FUNCIONA) })
    const r = await api.get(`/api/service-orders/${id}`)
    expect(r.json.data.comparacao).toBeDefined()
    expect(r.json.data.comparacao.total_antes).toBe(MODELOS.carro.length)
    expect(r.json.data.comparacao.total_depois).toBe(0)
  })
})

describe('a comparacao, sem banco', () => {
  const linha = (chave: string, status: number, momento: string) =>
    ({ chave, item: chave, status, momento })

  it('funciona -> nao funciona e piora', () => {
    const r = compararPassagens([
      linha('farois', ESTADO_ITEM.FUNCIONA, MOMENTO.ANTES),
      linha('farois', ESTADO_ITEM.NAO_FUNCIONA, MOMENTO.DEPOIS),
    ])
    expect(r.piorou.map((i) => i.chave)).toEqual(['farois'])
  })

  /**
   * Ir para "nao se aplica" e o tecnico corrigindo a propria classificacao ao
   * olhar melhor (o carro nao tinha farol de neblina). Contar como avaria
   * encheria a lista de falso alarme e faria ninguem olhar a lista.
   */
  it('funciona -> nao se aplica NAO e piora', () => {
    const r = compararPassagens([
      linha('farois_auxiliares', ESTADO_ITEM.FUNCIONA, MOMENTO.ANTES),
      linha('farois_auxiliares', ESTADO_ITEM.NAO_SE_APLICA, MOMENTO.DEPOIS),
    ])
    expect(r.piorou).toHaveLength(0)
  })

  it('nao funciona -> funciona e melhora, e nao entra na lista de piora', () => {
    const r = compararPassagens([
      linha('buzina', ESTADO_ITEM.NAO_FUNCIONA, MOMENTO.ANTES),
      linha('buzina', ESTADO_ITEM.FUNCIONA, MOMENTO.DEPOIS),
    ])
    expect(r.piorou).toHaveLength(0)
    expect(r.itens[0]?.melhorou).toBe(true)
  })

  /**
   * Respondido so na chegada diz "esta incompleto", e nao "quebrou": a segunda
   * passagem pode simplesmente nao ter sido feita ainda.
   */
  it('item de uma passagem so nao conta como piora', () => {
    const r = compararPassagens([linha('farois', ESTADO_ITEM.FUNCIONA, MOMENTO.ANTES)])
    expect(r.piorou).toHaveLength(0)
    expect(r.itens[0]?.depois).toBeNull()
  })

  it('item sem chave fica de fora — nao ha como parear os dois lados', () => {
    const r = compararPassagens([
      { chave: null, item: 'Item digitado a mao', status: ESTADO_ITEM.FUNCIONA, momento: MOMENTO.ANTES },
    ])
    expect(r.itens).toHaveLength(0)
  })
})

describe('o que a empresa exige', () => {
  /**
   * Somando as duas passagens, preencher so o depois fecharia a exigencia da
   * chegada: 21 linhas gravadas, 21 esperadas, conta batida.
   */
  it('exigir_checklist conta SO o ANTES', async () => {
    const id = await criarOrdem()
    await exigir({ exigir_checklist: true })
    await salvar(id, { momento: MOMENTO.DEPOIS, respostas: respostas(ESTADO_ITEM.FUNCIONA) })

    const r = await api.get(`/api/service-orders/${id}/pendencias`)
    const chaves = (r.json.data.pendencias as Array<{ chave: string }>).map((p) => p.chave)
    expect(chaves, 'preencher so o depois nao pode liberar a exigencia da chegada').toContain('checklist')
  })

  it('e o ANTES preenchido resolve a pendencia', async () => {
    const id = await criarOrdem()
    await exigir({ exigir_checklist: true })
    await salvar(id, { momento: MOMENTO.ANTES, respostas: respostas(ESTADO_ITEM.FUNCIONA) })

    const r = await api.get(`/api/service-orders/${id}/pendencias`)
    const chaves = (r.json.data.pendencias as Array<{ chave: string }>).map((p) => p.chave)
    expect(chaves).not.toContain('checklist')
  })

  /**
   * Nasce DESLIGADO de proposito: quem opera hoje so registra avaria
   * preexistente, e ligar por padrao barraria a conclusao de toda ordem por
   * uma passagem que ninguem foi instruido a fazer.
   */
  it('o DEPOIS so e exigido quando a empresa liga', async () => {
    const id = await criarOrdem()
    await salvar(id, { momento: MOMENTO.ANTES, respostas: respostas(ESTADO_ITEM.FUNCIONA) })

    const semExigir = await api.get(`/api/service-orders/${id}/pendencias`)
    expect(
      (semExigir.json.data.pendencias as Array<{ chave: string }>).map((p) => p.chave)
    ).not.toContain('checklist_depois')

    await exigir({ exigir_checklist_depois: true })
    const exigindo = await api.get(`/api/service-orders/${id}/pendencias`)
    const chaves = (exigindo.json.data.pendencias as Array<{ chave: string }>).map((p) => p.chave)
    expect(chaves).toContain('checklist_depois')

    await salvar(id, { momento: MOMENTO.DEPOIS, respostas: respostas(ESTADO_ITEM.FUNCIONA) })
    const depois = await api.get(`/api/service-orders/${id}/pendencias`)
    expect(
      (depois.json.data.pendencias as Array<{ chave: string }>).map((p) => p.chave)
    ).not.toContain('checklist_depois')
  })

  it('a mensagem diz QUAL passagem falta', async () => {
    const id = await criarOrdem()
    await exigir({ exigir_checklist: true, exigir_checklist_depois: true })

    const r = await api.get(`/api/service-orders/${id}/pendencias`)
    const msgs = (r.json.data.pendencias as Array<{ mensagem: string }>).map((p) => p.mensagem)
    // Com duas passagens, "Checklist nao preenchido" sem qualificacao manda o
    // tecnico conferir a que ele ja fez.
    expect(msgs.some((m) => m.includes('ANTES'))).toBe(true)
    expect(msgs.some((m) => m.includes('DEPOIS'))).toBe(true)
  })
})
