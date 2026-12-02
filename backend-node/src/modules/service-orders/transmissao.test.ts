import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest'
import { prisma } from '../../config/database.js'
import { tenantDeTeste } from '../../test-support/api.js'
import { TraccarClientFactory } from '../../services/tracking/traccar-client-factory.js'
import type { TraccarService } from '../../services/tracking/traccar-service.js'
import {
  TRANSMISSAO,
  JANELA_DE_VIDA_MIN,
  medirTransmissao,
  posicaoMaisRecente,
  minutosDesde,
  idadeEmTexto,
} from './transmissao.js'

/**
 * O TESTE DE TRANSMISSAO DA INSTALACAO.
 *
 * A guarda que da sentido a este arquivo esta em `nunca reprova por falta de
 * dado`, la embaixo: ela percorre TODOS os estados em que a medicao nao
 * aconteceu e cobra `transmitindo: null`. Um `false` ali manda o tecnico
 * desmontar o painel do carro por causa de uma plataforma fora do ar.
 *
 * Os estados sao montados mexendo nas linhas de verdade (montagem,
 * `id_traccar`) e trocando o cliente da plataforma por um de mentira — e nao
 * por um `medirTransmissao` remendado. O que se quer provar e o CAMINHO, e
 * caminho remendado nao prova caminho.
 */

let tenant: bigint
let ordem: { id: bigint; tenant_id: bigint; vehicle_id: bigint | null }
const limpar = { veiculos: [] as bigint[], devices: [] as bigint[], ordens: [] as bigint[] }

/** Cliente de plataforma de mentira: so o `getPosition` importa aqui. */
function plataformaQueResponde(resposta: unknown) {
  vi.spyOn(TraccarClientFactory, 'forTenant').mockResolvedValue(
    { getPosition: () => Promise.resolve(resposta) } as unknown as TraccarService
  )
}

function posicaoDe(minutosAtras: number, extra: Record<string, unknown> = {}) {
  return {
    deviceTime: new Date(Date.now() - minutosAtras * 60_000).toISOString(),
    latitude: -16.68, longitude: -49.25, speed: 0,
    ...extra,
  }
}

beforeAll(async () => {
  tenant = BigInt(await tenantDeTeste())
  const agora = new Date()
  const sufixo = String(Date.now()).slice(-7)

  const v = await prisma.vehicles.create({
    data: { tenant_id: tenant, placa: `TRX${sufixo.slice(-4)}`, status: 'ativo', created_at: agora, updated_at: agora },
    select: { id: true },
  })
  limpar.veiculos.push(v.id)

  const d = await prisma.devices.create({
    data: { tenant_id: tenant, imei: `86${sufixo}000091`, modelo: 'ST310U', valor: 300, status: 'instalado', created_at: agora, updated_at: agora },
    select: { id: true },
  })
  limpar.devices.push(d.id)

  const o = await prisma.service_orders.create({
    data: {
      tenant_id: tenant, tipo_servico: 'instalacao', vehicle_id: v.id,
      status: 'aberta', created_at: agora, updated_at: agora,
    },
    select: { id: true, tenant_id: true, vehicle_id: true },
  })
  limpar.ordens.push(o.id)
  ordem = o

  await prisma.device_assignments.create({
    data: { tenant_id: tenant, device_id: d.id, vehicle_id: v.id, status: 'ativo', created_at: agora, updated_at: agora },
  })
}, 60_000)

afterEach(() => { vi.restoreAllMocks() })

afterAll(async () => {
  await prisma.service_orders.deleteMany({ where: { id: { in: limpar.ordens } } })
  await prisma.device_assignments.deleteMany({ where: { tenant_id: tenant, vehicle_id: { in: limpar.veiculos } } })
  await prisma.devices.deleteMany({ where: { id: { in: limpar.devices } } })
  await prisma.vehicles.deleteMany({ where: { id: { in: limpar.veiculos } } })
})

/** Deixa a placa com par na plataforma. Sem isto a medicao para em `sem_vinculo`. */
async function vincularNaPlataforma(id: number | null) {
  await prisma.vehicles.updateMany({
    where: { id: ordem.vehicle_id! },
    data: { id_traccar: id === null ? null : BigInt(id) },
  })
}

describe('a ultima posicao de uma resposta da plataforma', () => {
  it('e a mais NOVA, e nao a primeira da lista', () => {
    // A API nao promete ordem. Pegar `data[0]` funcionaria hoje e mentiria
    // para menos no dia em que ela mudasse — posicao velha como se fosse a
    // atual, que e o pior erro possivel aqui.
    const r = posicaoMaisRecente([posicaoDe(120), posicaoDe(3), posicaoDe(45)])
    expect(minutosDesde(r!.quando, new Date())).toBe(3)
  })

  it('ignora posicao com carimbo ilegivel em vez de virar Invalid Date', () => {
    const r = posicaoMaisRecente([{ deviceTime: 'nao e data' }, posicaoDe(7)])
    expect(minutosDesde(r!.quando, new Date())).toBe(7)
  })

  it('usa fixTime quando o protocolo nao manda deviceTime', () => {
    const r = posicaoMaisRecente([{ fixTime: new Date(Date.now() - 4 * 60_000).toISOString() }])
    expect(r).not.toBeNull()
  })

  it('devolve null para lista vazia', () => {
    expect(posicaoMaisRecente([])).toBeNull()
  })
})

describe('a idade escrita para o tecnico', () => {
  it('diz agora, minutos e horas', () => {
    expect(idadeEmTexto(0)).toBe('agora mesmo')
    expect(idadeEmTexto(7)).toBe('ha 7 min')
    expect(idadeEmTexto(120)).toBe('ha 2 h')
    expect(idadeEmTexto(130)).toBe('ha 2 h 10 min')
  })

  it('nunca conta minuto negativo quando o relogio do aparelho adianta', () => {
    // Rastreador com relogio adiantado manda `deviceTime` no futuro. Sem o
    // piso em zero a conta daria negativo e o aparelho passaria pela janela
    // por motivo errado — ou apareceria como "ha -3 min" na tela.
    const futuro = new Date(Date.now() + 5 * 60_000)
    expect(minutosDesde(futuro, new Date())).toBe(0)
  })
})

describe('medir a transmissao do conjunto', () => {
  it('reprova quando o aparelho esta na plataforma e nao reportou nada', async () => {
    await vincularNaPlataforma(4242)
    plataformaQueResponde({ success: true, data: [] })

    const r = await medirTransmissao(ordem)
    expect(r.status).toBe(TRANSMISSAO.SEM_POSICAO)
    // Aqui SIM e false: a plataforma respondeu, o aparelho existe la e o
    // silencio foi medido. E a unica reprovacao que este arquivo emite.
    expect(r.transmitindo).toBe(false)
  })

  it('aprova quando a ultima posicao esta dentro da janela', async () => {
    await vincularNaPlataforma(4242)
    plataformaQueResponde({ success: true, data: [posicaoDe(2)] })

    const r = await medirTransmissao(ordem)
    expect(r.status).toBe(TRANSMISSAO.TRANSMITINDO)
    expect(r.transmitindo).toBe(true)
    expect(r.minutos_desde_a_posicao).toBe(2)
    expect(r.id_na_plataforma).toBe('4242')
    expect(r.imei).toMatch(/^86/)
  })

  it('separa "reportou ha muito tempo" de "nunca reportou"', async () => {
    await vincularNaPlataforma(4242)
    plataformaQueResponde({ success: true, data: [posicaoDe(JANELA_DE_VIDA_MIN + 1)] })

    const r = await medirTransmissao(ordem)
    expect(r.status).toBe(TRANSMISSAO.POSICAO_ANTIGA)
    expect(r.transmitindo).toBe(false)
    // A idade medida vai junto: quem esta olhando para o carro sabe se aquele
    // silencio faz sentido, e a janela fixa nao sabe.
    expect(r.mensagem).toContain('min')
  })

  it('nao chama a plataforma antes de existir montagem', async () => {
    const espiao = vi.spyOn(TraccarClientFactory, 'forTenant')
    const semMontagem = await prisma.service_orders.create({
      data: {
        tenant_id: tenant, tipo_servico: 'instalacao', vehicle_id: ordem.vehicle_id,
        status: 'aberta', created_at: new Date(), updated_at: new Date(),
      },
      select: { id: true, tenant_id: true, vehicle_id: true },
    })
    limpar.ordens.push(semMontagem.id)
    await prisma.device_assignments.updateMany({
      where: { tenant_id: tenant, vehicle_id: ordem.vehicle_id! }, data: { status: 'removido' },
    })

    const r = await medirTransmissao(semMontagem)
    expect(r.status).toBe(TRANSMISSAO.SEM_MONTAGEM)
    // A montagem e o passo ANTERIOR. Perguntar a plataforma aqui gastaria uma
    // chamada externa para responder sobre um aparelho que nao foi instalado.
    expect(espiao).not.toHaveBeenCalled()

    await prisma.device_assignments.updateMany({
      where: { tenant_id: tenant, vehicle_id: ordem.vehicle_id! }, data: { status: 'ativo' },
    })
  })
})

describe('nunca reprova por falta de dado', () => {
  /**
   * A guarda central. Cada linha e um elo que pode faltar ANTES de existir
   * medicao — e nenhum deles autoriza dizer que o rastreador esta mudo.
   *
   * Um `false` em qualquer uma delas manda o tecnico procurar defeito num
   * aparelho que talvez esteja perfeito, e o custo disso e o painel do carro
   * desmontado na rua.
   */
  const casos: Array<[string, string, () => Promise<void>]> = [
    ['a OS nao tem placa', TRANSMISSAO.SEM_VEICULO, async () => {}],
    ['a empresa e modo manual', TRANSMISSAO.SEM_PLATAFORMA, async () => {
      await vincularNaPlataforma(4242)
      vi.spyOn(TraccarClientFactory, 'forTenant').mockResolvedValue(null)
    }],
    ['a placa nao tem par na plataforma', TRANSMISSAO.SEM_VINCULO, async () => {
      await vincularNaPlataforma(null)
      plataformaQueResponde({ success: true, data: [] })
    }],
    ['a plataforma nao respondeu', TRANSMISSAO.INDISPONIVEL, async () => {
      await vincularNaPlataforma(4242)
      plataformaQueResponde({ success: false, http_code: 504, error: 'Connect Timeout Error' })
    }],
    ['a plataforma respondeu coisa que nao e lista', TRANSMISSAO.INDISPONIVEL, async () => {
      await vincularNaPlataforma(4242)
      plataformaQueResponde({ success: true, data: { erro: 'html de login' } })
    }],
  ]

  for (const [nome, esperado, montar] of casos) {
    it(`${nome} -> ${esperado}, e transmitindo fica null`, async () => {
      await montar()
      const alvo = esperado === TRANSMISSAO.SEM_VEICULO ? { ...ordem, vehicle_id: null } : ordem

      const r = await medirTransmissao(alvo)
      expect(r.status).toBe(esperado)
      expect(r.transmitindo).toBeNull()
      expect(r.mensagem.length).toBeGreaterThan(20)
    })
  }

  it('a plataforma fora do ar diz, com todas as letras, que nao e culpa do rastreador', async () => {
    await vincularNaPlataforma(4242)
    plataformaQueResponde({ success: false, http_code: 504, error: 'Connect Timeout Error' })

    const r = await medirTransmissao(ordem)
    expect(r.mensagem).toContain('NAO quer dizer')
  })
})
