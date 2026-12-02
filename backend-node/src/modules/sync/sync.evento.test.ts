import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { prisma } from '../../config/database.js'
import {
  TIPOS_GUARDADOS, descricaoDoEvento, prepararEvento, janelaDaRodada,
  sincronizarEventosDoTenant, lerMarca,
} from './sync.evento.js'
import type { TraccarService } from '../../services/tracking/traccar-service.js'

/**
 * Ingestao dos eventos da plataforma.
 *
 * O que estes testes travam:
 *   - **reprocessar a mesma janela nao duplica**. E a afirmacao inteira do
 *     item "reprocessamento" do check-list: toda retentativa relê o que ja
 *     entrou, e sem a dedupe por `id_externo` um corte de energia apareceria
 *     tres vezes no historico do veiculo
 *   - a marca d'agua avanca so DEPOIS de gravar, e uma rodada que falha nao a
 *     move — senao a janela ficaria para tras e aqueles eventos nunca mais
 *     seriam pedidos, com sintoma de silencio
 *   - `deviceOnline`/`deviceOffline` ficam FORA. Sao 76% do volume medido em
 *     producao (2.766 de 3.644 em 24h) e nao dizem nada que o vigia ja nao
 *     diga melhor, medindo a idade da ultima posicao
 *   - o que a lista de permissao corta e CONTADO por tipo: corte silencioso se
 *     leria como "cobrimos tudo", e um tipo novo da plataforma sumiria
 *   - `alarm` guarda QUAL alarme. Duas linhas dizendo so "alarm" seriam
 *     indistinguiveis, e `powerCut` — o evento que costuma anteceder um furto —
 *     se perderia entre as outras
 *   - evento sem id nao entra: nao ha como deduplica-lo, e grava-lo seria criar
 *     a duplicata que todo o resto existe para evitar
 *
 * Uma empresa propria e criada e removida ao final.
 */

const MARCA = 'TESTE_EVENTOS'

let tenantId: bigint
let veiculoA: bigint

/** O formato exato que a plataforma devolveu em 27/08/2026, campo a campo. */
function evento(over: Record<string, unknown> = {}) {
  return {
    id: 2737917619,
    attributes: {},
    deviceId: 910001,
    type: 'ignitionOn',
    serverTime: '2026-08-26T16:44:30.274+00:00',
    positionId: 0,
    geofenceId: 0,
    ...over,
  }
}

/** Plataforma de mentira: devolve o que o teste mandar, sem rede. */
function plataforma(eventos: unknown[], falha = false): TraccarService {
  return {
    getEvents: () =>
      Promise.resolve(
        falha
          ? { success: false, http_code: 0, data: '', error: 'Connect Timeout Error' }
          : { success: true, http_code: 200, data: eventos }
      ),
  } as unknown as TraccarService
}

const lerEventos = () =>
  prisma.tracking_events.findMany({ where: { tenant_id: tenantId }, orderBy: { id: 'asc' } })

beforeAll(async () => {
  const sufixo = String(Date.now()).slice(-8)
  const agora = new Date()
  const t = await prisma.tenants.create({
    data: {
      empresa_nome: `${MARCA} ${sufixo}`,
      cnpj: `93.${sufixo.slice(0, 3)}.${sufixo.slice(3, 6)}/0001-93`,
      email: `ev.${sufixo}@eventos-teste.local`,
      status: 'ativo', plano: 'basico', created_at: agora, updated_at: agora,
    },
  })
  tenantId = t.id
  const v = await prisma.vehicles.create({
    data: {
      tenant_id: tenantId, placa: 'EVT0A01', marca: MARCA, modelo: 'TESTE',
      id_traccar: BigInt(910001), status: 'ativo', created_at: agora, updated_at: agora,
    },
  })
  veiculoA = v.id
})

beforeEach(async () => {
  await prisma.tracking_events.deleteMany({ where: { tenant_id: tenantId } })
  await prisma.sync_marcas.deleteMany({ where: { tenant_id: tenantId } })
})

afterAll(async () => {
  await prisma.tracking_events.deleteMany({ where: { tenant_id: tenantId } })
  await prisma.sync_marcas.deleteMany({ where: { tenant_id: tenantId } })
  await prisma.vehicles.deleteMany({ where: { tenant_id: tenantId } })
  await prisma.tenants.deleteMany({ where: { id: tenantId } })
})

describe('a lista de permissao', () => {
  /**
   * Medido em producao (40 aparelhos, 24h): 2.766 dos 3.644 eventos eram o
   * aparelho entrando e saindo da conexao. Guardar o par seria pagar 76% do
   * custo para duplicar, pior, algo que o vigia ja faz.
   */
  it.each(['deviceOnline', 'deviceOffline'])('%s fica de fora — 76%% do volume medido', (tipo) => {
    expect(TIPOS_GUARDADOS.has(tipo)).toBe(false)
  })

  it.each(['alarm', 'ignitionOn', 'ignitionOff', 'geofenceEnter', 'geofenceExit', 'commandResult'])(
    '%s entra',
    (tipo) => {
      expect(TIPOS_GUARDADOS.has(tipo)).toBe(true)
    }
  )
})

describe('traducao de um evento', () => {
  const veiculos = new Map<string, bigint>()
  beforeAll(() => { veiculos.set('910001', BigInt(1)) })

  it('tipo fora da lista e descartado, dizendo qual era', () => {
    const r = prepararEvento(evento({ type: 'deviceOnline' }), BigInt(1), veiculos, new Date())
    expect(r).toEqual({ descarte: 'tipo', tipo: 'deviceOnline' })
  })

  it('aparelho que nao existe aqui e contado a parte', () => {
    const r = prepararEvento(evento({ deviceId: 999999 }), BigInt(1), veiculos, new Date())
    expect(r).toEqual({ descarte: 'sem_veiculo', tipo: 'ignitionOn' })
  })

  it('evento sem id nao entra: nao ha como deduplica-lo', () => {
    const r = prepararEvento(evento({ id: undefined }), BigInt(1), veiculos, new Date())
    expect(r).toEqual({ descarte: 'sem_id', tipo: 'ignitionOn' })
  })

  /**
   * `BigInt(NaN)` LANCA `RangeError`. Se a conversao viesse antes da
   * conferencia, um unico evento com id estranho derrubaria a leitura da frota
   * inteira — e a marca d'agua nao avancaria, entao a rodada seguinte
   * tropecaria no mesmo evento, para sempre.
   */
  it('id que nao e numero e descartado, e nao explode a rodada', () => {
    expect(() => prepararEvento(evento({ id: 'abc' }), BigInt(1), veiculos, new Date())).not.toThrow()
    expect(prepararEvento(evento({ id: 'abc' }), BigInt(1), veiculos, new Date()))
      .toEqual({ descarte: 'sem_id', tipo: 'ignitionOn' })
  })

  it('evento bom vira linha, com a hora da plataforma', () => {
    const r = prepararEvento(evento(), BigInt(1), veiculos, new Date())
    expect('linha' in r).toBe(true)
    if (!('linha' in r)) return
    expect(r.linha.tipo).toBe('ignitionOn')
    expect(r.linha.id_externo).toBe(BigInt(2737917619))
    expect(r.linha.data_hora.toISOString()).toBe('2026-08-26T16:44:30.000Z')
  })
})

describe('a descricao', () => {
  /**
   * `alarm` pode ser corte de energia, bateria removida, botao de panico ou
   * reboque, e a diferenca so existe em `attributes.alarm`.
   */
  it('diz QUAL alarme foi', () => {
    expect(descricaoDoEvento({ type: 'alarm', attributes: { alarm: 'powerCut' } })).toBe('alarme: powerCut')
  })

  it('guarda a resposta do rastreador ao comando', () => {
    expect(descricaoDoEvento({ type: 'commandResult', attributes: { result: 'RELAY 1 OK' } }))
      .toBe('resposta do rastreador: RELAY 1 OK')
  })

  it('diz qual cerca', () => {
    expect(descricaoDoEvento({ type: 'geofenceEnter', geofenceId: 55 })).toContain('cerca 55')
  })
})

describe('a janela da rodada', () => {
  const agora = new Date('2026-08-27T12:00:00Z')

  it('a primeira rodada nao nasce cega nem alcanca todo o passado', () => {
    const j = janelaDaRodada(null, agora)
    expect(j.de.toISOString()).toBe('2026-08-27T11:00:00.000Z')
    expect(j.ate).toEqual(agora)
  })

  /**
   * Evento pode ser gravado na plataforma depois do instante que carrega —
   * aparelho sem sinal que despeja o acumulado ao reconectar. A sobreposicao e
   * de graca porque a dedupe existe.
   */
  it('recua sobre o que ja foi lido, para nao perder evento atrasado', () => {
    const j = janelaDaRodada(new Date('2026-08-27T11:30:00Z'), agora)
    expect(j.de.toISOString()).toBe('2026-08-27T11:20:00.000Z')
  })

  /**
   * O caso da volta: a plataforma ficou dias fora e a marca ficou para tras.
   * Pedir 72h de eventos de 403 aparelhos de uma vez, contra um servidor que
   * acabou de voltar, e o oposto do que se quer.
   */
  it('limita a janela e avisa que ainda ha atraso', () => {
    const j = janelaDaRodada(new Date('2026-08-24T12:00:00Z'), agora)
    expect(j.alcancouOPresente).toBe(false)
    expect(j.ate.getTime() - j.de.getTime()).toBe(6 * 3600_000)
  })
})

describe('a rodada, contra o banco', () => {
  it('grava o que a plataforma mandou', async () => {
    const r = await sincronizarEventosDoTenant(Number(tenantId), plataforma([
      evento({ id: 1001, type: 'alarm', attributes: { alarm: 'powerCut' } }),
      evento({ id: 1002, type: 'ignitionOff' }),
    ]))

    expect(r.recebidos).toBe(2)
    expect(r.gravados).toBe(2)
    const linhas = await lerEventos()
    expect(linhas).toHaveLength(2)
    expect(linhas[0]?.vehicle_id).toBe(veiculoA)
    expect(linhas[0]?.descricao).toBe('alarme: powerCut')
  })

  /**
   * ESTE e o teste do item. Toda retentativa relê uma janela ja lida — e e por
   * isso que a sobreposicao pode existir. Sem a dedupe por `id_externo`, o
   * `powerCut` acima apareceria de novo a cada rodada.
   */
  it('reprocessar a MESMA janela nao duplica', async () => {
    const eventos = [evento({ id: 2001, type: 'alarm', attributes: { alarm: 'powerCut' } })]
    await sincronizarEventosDoTenant(Number(tenantId), plataforma(eventos))
    const segunda = await sincronizarEventosDoTenant(Number(tenantId), plataforma(eventos))

    expect(segunda.recebidos).toBe(1)
    expect(segunda.gravados, 'a segunda leva nao grava nada de novo').toBe(0)
    expect(segunda.repetidos).toBe(1)
    expect(await lerEventos(), 'um corte de energia so aconteceu uma vez').toHaveLength(1)
  })

  it('conta por tipo o que a lista de permissao cortou', async () => {
    const r = await sincronizarEventosDoTenant(Number(tenantId), plataforma([
      evento({ id: 3001, type: 'deviceOnline' }),
      evento({ id: 3002, type: 'deviceOffline' }),
      evento({ id: 3003, type: 'deviceOffline' }),
      evento({ id: 3004, type: 'ignitionOn' }),
    ]))

    expect(r.gravados).toBe(1)
    expect(r.descartados).toBe(3)
    // Corte silencioso se leria como "cobrimos tudo".
    expect(r.descartados_por_tipo).toEqual({ deviceOnline: 1, deviceOffline: 2 })
  })

  it('a marca d agua avanca depois de gravar', async () => {
    await sincronizarEventosDoTenant(Number(tenantId), plataforma([evento({ id: 4001 })]))
    const m = await lerMarca(tenantId)
    expect(m?.ate).not.toBeNull()
    expect(m?.ultimo_id).toBe(BigInt(4001))
  })

  /**
   * Se a marca avancasse mesmo assim, a janela ficaria para tras e aqueles
   * eventos nunca mais seriam pedidos — com sintoma de silencio, que e o pior
   * possivel numa tabela que ninguem olha todo dia.
   */
  it('mas uma rodada que falha NAO move a marca', async () => {
    const r = await sincronizarEventosDoTenant(Number(tenantId), plataforma([], true))
    expect(r.erro).toContain('Timeout')
    expect(await lerMarca(tenantId), 'marca movida por rodada falha perde a janela para sempre').toBeNull()
  })
})
