import { describe, it, expect, beforeAll, afterAll, afterEach, beforeEach, vi } from 'vitest'
import { prisma } from '../../config/database.js'
import { tenantDeTeste } from '../../test-support/api.js'
import { TraccarClientFactory } from '../../services/tracking/traccar-client-factory.js'
import type { TraccarService } from '../../services/tracking/traccar-service.js'
import { medirTransmissao, TRANSMISSAO } from './transmissao.js'
import * as svc from './service-orders.service.js'
import {
  LOCAL,
  RAIO_DE_TOLERANCIA_M,
  coordenadaDaPosicao,
  referenciaDoTecnico,
} from './local-da-instalacao.js'
import { distanciaEmMetros, distanciaEmTexto } from '../../core/distancia.js'

/**
 * "TRANSMITINDO DE ONDE?" — a conferencia do local da instalacao.
 *
 * ─── O que este arquivo protege ───────────────────────────────────────
 *
 * O teste de transmissao aprova um aparelho que FALA. IMEI trocado na montagem
 * aponta para um rastreador de outro carro, que tambem fala — e passa em verde.
 * A guarda central aqui e `aparelho que fala mas esta longe`: ela cobra que a
 * medicao continue dizendo `transmitindo` E acuse a divergencia de local ao
 * mesmo tempo. Se algum dia alguem juntar as duas respostas num campo so, essa
 * guarda quebra, que e o que se quer.
 *
 * A segunda guarda e a simetrica de `transmissao.test.ts`: ausencia de
 * referencia NAO pode virar reprovacao. Ordem sem foto e sem assinatura nao
 * autoriza dizer que o aparelho esta no lugar errado.
 *
 * ─── Por que o conjunto e montado de verdade ──────────────────────────
 *
 * Placa, chip e rastreador ficticios sao criados nas tabelas reais, e a
 * montagem em `device_assignments` tambem. O que se quer provar e o CAMINHO
 * inteiro — montagem -> plataforma -> comparacao -> gravacao na OS —, e
 * caminho remendado nao prova caminho. So o cliente da plataforma e de
 * mentira, porque a alternativa seria depender do Traccar de producao para
 * rodar `npm test`.
 */

let tenant: bigint
let ordem: { id: bigint; tenant_id: bigint; vehicle_id: bigint | null }
const limpar = {
  veiculos: [] as bigint[],
  devices: [] as bigint[],
  chips: [] as bigint[],
  ordens: [] as bigint[],
}

/** O ponto do atendimento: uma oficina em Goiania. */
const OFICINA = { lat: -16.6799, lon: -49.2550 }

/** Cliente de plataforma de mentira: so `getPosition` importa aqui. */
function plataformaQueResponde(posicoes: Array<Record<string, unknown>>) {
  vi.spyOn(TraccarClientFactory, 'forTenant').mockResolvedValue(
    { getPosition: () => Promise.resolve({ success: true, data: posicoes }) } as unknown as TraccarService
  )
}

function posicaoEm(lat: number, lon: number, extra: Record<string, unknown> = {}) {
  return {
    deviceTime: new Date(Date.now() - 2 * 60_000).toISOString(),
    latitude: lat, longitude: lon, speed: 0,
    ...extra,
  }
}

/** Grava a coordenada da assinatura, que e a referencia preferida. */
async function assinaturaEm(lat: number | null, lon: number | null, precisao: number | null = 12) {
  await prisma.service_orders.update({
    where: { id: ordem.id },
    data: {
      assinatura_latitude: lat,
      assinatura_longitude: lon,
      assinatura_precisao_m: lat === null ? null : precisao,
    },
  })
}

beforeAll(async () => {
  tenant = BigInt(await tenantDeTeste())
  const agora = new Date()
  const sufixo = String(Date.now()).slice(-7)

  const v = await prisma.vehicles.create({
    data: {
      tenant_id: tenant, placa: `LOC${sufixo.slice(-4)}`, status: 'ativo',
      // Com par na plataforma desde o inicio: sem `id_traccar` a medicao para
      // em `sem_vinculo` e nunca chega na comparacao de local.
      id_traccar: BigInt(7777),
      created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  limpar.veiculos.push(v.id)

  const d = await prisma.devices.create({
    data: {
      tenant_id: tenant, imei: `86${sufixo}000077`, modelo: 'ST310U', valor: 300,
      status: 'instalado', created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  limpar.devices.push(d.id)

  const c = await prisma.chips.create({
    data: {
      tenant_id: tenant, iccid: `8955${sufixo}00000077`, numero: `6299${sufixo.slice(-5)}`,
      status: 'em_uso', created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  limpar.chips.push(c.id)

  const o = await prisma.service_orders.create({
    data: {
      tenant_id: tenant, tipo_servico: 'instalacao', vehicle_id: v.id, device_id: d.id,
      status: 'aberta', created_at: agora, updated_at: agora,
    },
    select: { id: true, tenant_id: true, vehicle_id: true },
  })
  limpar.ordens.push(o.id)
  ordem = o

  // O conjunto montado: rastreador + chip + placa. E o passo que precede
  // qualquer conferencia — sem ele a medicao responde `sem_montagem`.
  await prisma.device_assignments.create({
    data: {
      tenant_id: tenant, device_id: d.id, chip_id: c.id, vehicle_id: v.id,
      service_order_id: o.id, status: 'ativo', created_at: agora, updated_at: agora,
    },
  })
}, 60_000)

beforeEach(async () => {
  await assinaturaEm(OFICINA.lat, OFICINA.lon)
  await prisma.service_order_photos.deleteMany({
    where: { tenant_id: tenant, service_order_id: ordem.id },
  })
})

afterEach(() => { vi.restoreAllMocks() })

afterAll(async () => {
  await prisma.service_order_photos.deleteMany({ where: { tenant_id: tenant, service_order_id: { in: limpar.ordens } } })
  await prisma.device_assignments.deleteMany({ where: { tenant_id: tenant, vehicle_id: { in: limpar.veiculos } } })
  await prisma.service_orders.deleteMany({ where: { id: { in: limpar.ordens } } })
  await prisma.chips.deleteMany({ where: { id: { in: limpar.chips } } })
  await prisma.devices.deleteMany({ where: { id: { in: limpar.devices } } })
  await prisma.vehicles.deleteMany({ where: { id: { in: limpar.veiculos } } })
})

describe('a conta de distancia', () => {
  it('mede em metros entre dois pontos conhecidos', () => {
    // Um grau de latitude ~ 111 km. A conta nao precisa ser exata ao metro:
    // a tolerancia da conferencia e de quilometro.
    const m = distanciaEmMetros(-16.68, -49.25, -16.69, -49.25)
    expect(m).toBeGreaterThan(1050)
    expect(m).toBeLessThan(1160)
  })

  it('devolve NaN para coordenada ausente, e nao zero', () => {
    // Zero significaria "mesmo lugar" — a conclusao mais errada possivel a
    // partir de dado que nao existe. Ela aprovaria a instalacao no escuro.
    expect(distanciaEmMetros(NaN, -49.25, -16.68, -49.25)).toBeNaN()
  })

  it('escreve metro abaixo de 1 km e quilometro acima', () => {
    expect(distanciaEmTexto(180)).toBe('180 m')
    expect(distanciaEmTexto(12_400)).toBe('12,4 km')
  })

  /**
   * A tolerancia ancorada em DOIS CARROS DE VERDADE, e nao em coordenada
   * inventada.
   *
   * Todo numero acima e sintetico, e sintetico nao responde a pergunta que
   * decide o valor de `RAIO_DE_TOLERANCIA_M`: "1 km e frouxo demais para pegar
   * IMEI trocado?". Um raio generoso demais aprova a instalacao errada em
   * silencio, que e o defeito inteiro que `local-da-instalacao` existe para
   * pegar.
   *
   * Estas sao as posicoes REAIS reportadas pelos dois rastreadores da DRIVE
   * (empresa 65) em 29/09/2026, lidas ao vivo da plataforma dela — a primeira
   * vez que este modulo teve dado de campo para olhar. Os carros estao a
   * 3.768 m um do outro, na mesma regiao de Sao Paulo e do mesmo cliente:
   * trocar o IMEI de um pelo do outro na montagem — o erro mais provavel,
   * porque os dois aparelhos chegam na mesma caixa — cai bem acima do raio e
   * seria PEGO.
   *
   * Se alguem afrouxar a tolerancia, este teste diz na hora o que deixou de
   * ser detectavel, com distancia medida em vez de palpite.
   */
  it('1 km pega dois carros do mesmo cliente, a 3,8 km (medido na DRIVE, 29/09/2026)', () => {
    const eyg4c33 = { lat: -23.66111111111111, lon: -46.66025333333334 }
    const fjz8223 = { lat: -23.629315555555557, lon: -46.64744888888889 }

    const metros = distanciaEmMetros(eyg4c33.lat, eyg4c33.lon, fjz8223.lat, fjz8223.lon)

    expect(Math.round(metros)).toBe(3768)
    expect(metros, 'a tolerancia deixou de pegar IMEI trocado entre dois carros do mesmo cliente')
      .toBeGreaterThan(RAIO_DE_TOLERANCIA_M)
    // As duas posicoes vieram com precisao declarada ZERO, entao a tolerancia
    // efetiva e o raio puro: nao ha imprecisao de GPS para somar e diluir a
    // diferenca.
    expect(distanciaEmTexto(metros)).toBe('3,8 km')
  })
})

describe('a coordenada que chega da plataforma', () => {
  it('le latitude, longitude e a precisao declarada', () => {
    const p = coordenadaDaPosicao({ latitude: -16.68, longitude: -49.25, accuracy: 18.4 })
    expect(p).toEqual({ latitude: -16.68, longitude: -49.25, precisao_m: 18 })
  })

  it('recusa (0, 0), que e o que aparelho sem sinal manda', () => {
    // Aceitar poria a instalacao a 5.000 km do tecnico e produziria uma
    // divergencia gritante causada por dado vazio, nao por aparelho trocado.
    expect(coordenadaDaPosicao({ latitude: 0, longitude: 0 })).toBeNull()
  })

  it('recusa coordenada fora da faixa e posicao sem coordenada', () => {
    expect(coordenadaDaPosicao({ latitude: -120, longitude: -49 })).toBeNull()
    expect(coordenadaDaPosicao({ deviceTime: '2026-09-28T10:00:00Z' })).toBeNull()
  })
})

describe('de onde sai a referencia do atendimento', () => {
  it('prefere a assinatura, que e o ato que encerra o servico no veiculo', async () => {
    await prisma.service_order_photos.create({
      data: {
        tenant_id: tenant, service_order_id: ordem.id, arquivo: 'foto.jpg',
        latitude: -23.55, longitude: -46.63, precisao_m: 9, created_at: new Date(),
      },
    })

    const ref = await referenciaDoTecnico(ordem.id, ordem.tenant_id)
    expect(ref?.origem).toBe('assinatura')
    expect(Number(ref?.ponto.latitude)).toBeCloseTo(OFICINA.lat, 4)
  })

  it('cai na foto quando ainda nao ha assinatura', async () => {
    // E o caso NORMAL no momento da instalacao: o tecnico fotografa e confere a
    // transmissao antes de colher a assinatura, que e o ultimo passo.
    await assinaturaEm(null, null)
    await prisma.service_order_photos.create({
      data: {
        tenant_id: tenant, service_order_id: ordem.id, arquivo: 'foto.jpg',
        latitude: OFICINA.lat, longitude: OFICINA.lon, precisao_m: 9, created_at: new Date(),
      },
    })

    const ref = await referenciaDoTecnico(ordem.id, ordem.tenant_id)
    expect(ref?.origem).toBe('foto')
  })

  it('ignora foto sem coordenada em vez de devolver ponto pela metade', async () => {
    await assinaturaEm(null, null)
    await prisma.service_order_photos.create({
      data: {
        tenant_id: tenant, service_order_id: ordem.id, arquivo: 'sem-gps.jpg',
        created_at: new Date(),
      },
    })

    expect(await referenciaDoTecnico(ordem.id, ordem.tenant_id)).toBeNull()
  })
})

describe('conferir o local, junto com a transmissao', () => {
  it('aprova quando a posicao cai no local do atendimento', async () => {
    plataformaQueResponde([posicaoEm(OFICINA.lat + 0.0015, OFICINA.lon, { accuracy: 15 })])

    const r = await medirTransmissao(ordem)
    expect(r.status).toBe(TRANSMISSAO.TRANSMITINDO)
    expect(r.local.status).toBe(LOCAL.CONFERE)
    expect(r.local.confere).toBe(true)
    expect(r.local.origem_da_referencia).toBe('assinatura')
    expect(r.local.distancia_m).toBeLessThan(RAIO_DE_TOLERANCIA_M)
    // A tolerancia efetiva SOMA as duas imprecisoes declaradas: 12 m do
    // celular do tecnico e 15 m do rastreador.
    expect(r.local.tolerancia_m).toBe(RAIO_DE_TOLERANCIA_M + 12 + 15)
  })

  /**
   * A GUARDA CENTRAL: aparelho que fala, mas de outro lugar.
   *
   * E o IMEI trocado na montagem. O teste de transmissao nao tem como pegar
   * isso — o aparelho errado esta ligado e responde. Se um dia a divergencia
   * de local deixar de sair junto com `transmitindo`, esta linha quebra.
   */
  it('acusa divergencia SEM deixar de dizer que o aparelho esta transmitindo', async () => {
    // Sao Paulo, ~800 km da oficina: o rastreador da prateleira de outra
    // filial, ou o aparelho que esta no carro de outro cliente.
    plataformaQueResponde([posicaoEm(-23.5505, -46.6333)])

    const r = await medirTransmissao(ordem)
    expect(r.status).toBe(TRANSMISSAO.TRANSMITINDO)
    expect(r.transmitindo).toBe(true)
    expect(r.local.status).toBe(LOCAL.DIVERGENTE)
    expect(r.local.confere).toBe(false)
    expect(r.local.distancia_m).toBeGreaterThan(700_000)
    // A frase principal carrega o aviso, porque quem le so `transmissao_detalhe`
    // — relatorio, lista de OS, app antigo — nao sabe que existe outro campo.
    expect(r.mensagem).toContain('ATENCAO')
    expect(r.local.mensagem).toContain('IMEI')
  })

  it('confere o local tambem quando a posicao e ANTIGA', async () => {
    // Aparelho esquecido na prateleira reporta devagar, e o LUGAR dele e
    // justamente a prova de que nao e este o aparelho instalado. Parar a
    // comparacao aqui perderia o caso mais comum de IMEI trocado.
    plataformaQueResponde([{
      deviceTime: new Date(Date.now() - 180 * 60_000).toISOString(),
      latitude: -23.5505, longitude: -46.6333,
    }])

    const r = await medirTransmissao(ordem)
    expect(r.status).toBe(TRANSMISSAO.POSICAO_ANTIGA)
    expect(r.local.status).toBe(LOCAL.DIVERGENTE)
  })

  it('nao reprova o local quando a ordem nao tem coordenada nenhuma', async () => {
    await assinaturaEm(null, null)
    plataformaQueResponde([posicaoEm(-23.5505, -46.6333)])

    const r = await medirTransmissao(ordem)
    expect(r.local.status).toBe(LOCAL.SEM_REFERENCIA)
    // `null`, e nunca `false`: ordem sem foto e sem assinatura nao autoriza
    // dizer que o aparelho esta no lugar errado. Seria reprovar por falta de
    // dado, que e o defeito que `transmissao.ts` existe para nao cometer.
    expect(r.local.confere).toBeNull()
    expect(r.local.mensagem).toContain('foto')
    // E a frase principal NAO pode ganhar o aviso de divergencia.
    expect(r.mensagem).not.toContain('ATENCAO')
  })

  it('nao reprova quando a posicao vem sem GPS', async () => {
    plataformaQueResponde([{ deviceTime: new Date().toISOString(), speed: 0 }])

    const r = await medirTransmissao(ordem)
    expect(r.local.status).toBe(LOCAL.SEM_COORDENADA)
    expect(r.local.confere).toBeNull()
  })

  it('nao inventa divergencia quando o celular localizou por antena', async () => {
    // Coordenada resolvida por triangulacao vem com precisao de quilometros.
    // Compara-la contra um raio fixo produziria divergencia causada pelo METODO
    // de medicao, e o tecnico desmontaria o painel do carro por nada.
    await assinaturaEm(OFICINA.lat, OFICINA.lon, 4000)
    plataformaQueResponde([posicaoEm(OFICINA.lat + 0.02, OFICINA.lon)])

    const r = await medirTransmissao(ordem)
    expect(r.local.distancia_m).toBeGreaterThan(RAIO_DE_TOLERANCIA_M)
    expect(r.local.status).toBe(LOCAL.CONFERE)
  })

  it('fica em nao_medido quando nao houve posicao para comparar', async () => {
    plataformaQueResponde([])

    const r = await medirTransmissao(ordem)
    expect(r.status).toBe(TRANSMISSAO.SEM_POSICAO)
    expect(r.local.status).toBe(LOCAL.NAO_MEDIDO)
    expect(r.local.confere).toBeNull()
  })
})

describe('o que fica gravado na ordem', () => {
  it('guarda status, distancia e a COORDENADA de onde o aparelho reportou', async () => {
    plataformaQueResponde([posicaoEm(-23.5505, -46.6333)])

    await svc.conferirTransmissao(Number(ordem.id), Number(tenant))

    const salvo = await prisma.service_orders.findFirst({
      where: { id: ordem.id },
      select: {
        transmissao_status: true, transmissao_detalhe: true,
        transmissao_local_status: true, transmissao_distancia_m: true,
        transmissao_latitude: true, transmissao_longitude: true,
      },
    })
    expect(salvo?.transmissao_local_status).toBe(LOCAL.DIVERGENTE)
    expect(salvo?.transmissao_distancia_m).toBeGreaterThan(700_000)
    // A coordenada vai junto porque "800 km" nao diz se o aparelho estava no
    // escritorio da empresa — e e isso que se procura ao investigar a troca
    // depois da reclamacao do cliente.
    expect(Number(salvo?.transmissao_latitude)).toBeCloseTo(-23.5505, 3)
    expect(Number(salvo?.transmissao_longitude)).toBeCloseTo(-46.6333, 3)
    expect(salvo?.transmissao_detalhe).toContain('ATENCAO')
  })

  it('ordem CONCLUIDA mede e nao regrava', async () => {
    // Mesma regra das colunas de transmissao: o que a ordem guarda e o que se
    // sabia quando o tecnico foi embora. Uma conferencia de uma semana depois
    // responde outra pergunta, e sobrescrever apagaria a unica prova de como a
    // instalacao foi entregue — justo quando alguem foi conferir por causa de
    // uma reclamacao.
    plataformaQueResponde([posicaoEm(OFICINA.lat, OFICINA.lon)])
    await prisma.service_orders.update({
      where: { id: ordem.id },
      data: {
        status: 'concluida',
        transmissao_local_status: LOCAL.DIVERGENTE,
        transmissao_distancia_m: 812_000,
      },
    })

    const r = await svc.conferirTransmissao(Number(ordem.id), Number(tenant))
    expect(r.local.status).toBe(LOCAL.CONFERE)
    expect(r.registrado).toBe(false)

    const salvo = await prisma.service_orders.findFirst({
      where: { id: ordem.id },
      select: { transmissao_local_status: true, transmissao_distancia_m: true },
    })
    expect(salvo?.transmissao_local_status).toBe(LOCAL.DIVERGENTE)
    expect(salvo?.transmissao_distancia_m).toBe(812_000)

    await prisma.service_orders.update({ where: { id: ordem.id }, data: { status: 'aberta' } })
  })
})
