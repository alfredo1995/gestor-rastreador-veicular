import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { prisma } from '../../config/database.js'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import {
  idsDeCercaDoAparelho, vinculosDaPlataforma, contarNaPlataforma,
} from './geofences.espelho.js'

/**
 * O ESPELHO DA CERCA: o que a plataforma acha, ao lado do que o RASTOR registrou.
 *
 * ─── Por que estes testes existem ────────────────────────────────────
 *
 * A tela mostrava "21 cercas, 0 veiculos vinculados" e isso se lia como
 * lacuna. Medido em 31/08/2026, nao era: quem dispara o alerta e a plataforma,
 * `geofence_vehicles` nao alimenta comportamento nenhum, e o espelho que
 * permitiria comparar os dois lados (`devices.geofence_ids`) era gravado e
 * nunca mostrado.
 *
 * ─── O erro que estes testes existem para impedir ────────────────────
 *
 * `geofence_ids` e uma lista em texto. A forma obvia de casar isso — LIKE ou
 * `includes` na string inteira — poe o veiculo na cerca ERRADA: `15` casa
 * dentro de `15577`. E um relatorio de qual veiculo esta em qual cerca sai
 * errado sem nada quebrar, que e o mesmo defeito de semelhanca de texto que a
 * v6.8.25 tirou do relatorio de instalacoes.
 */

const MARCA = 'TESTE_ESPELHO_CERCA'
const CERCA_CURTA = 15
const CERCA_LONGA = 15577
const CERCA_SEM_APARELHO = 99123

let api: ApiDeTeste
let tenantId: number
let deviceId: bigint
const cercas: bigint[] = []

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantId = await tenantDeTeste()

  // UM aparelho, ligado so a cerca LONGA. Se a comparacao for por substring,
  // ele aparece na curta tambem — que e exatamente o que nao pode acontecer.
  const d = await prisma.devices.create({
    data: {
      tenant_id: BigInt(tenantId),
      imei: '999000111222333',
      status: 'estoque',
      geofence_ids: String(CERCA_LONGA),
      created_at: new Date(), updated_at: new Date(),
    },
  })
  deviceId = d.id

  for (const idExterno of [CERCA_CURTA, CERCA_LONGA, CERCA_SEM_APARELHO]) {
    const g = await prisma.geofences.create({
      data: {
        tenant_id: BigInt(tenantId), id_externo: idExterno,
        nome: `${MARCA} ${idExterno}`, tipo: 'circle',
        coordenadas: '[]',
        created_at: new Date(), updated_at: new Date(),
      },
    })
    cercas.push(g.id)
  }
})

afterAll(async () => {
  if (cercas.length) await prisma.geofences.deleteMany({ where: { id: { in: cercas } } })
  if (deviceId) await prisma.devices.delete({ where: { id: deviceId } }).catch(() => {})
  await api.encerrar()
})

describe('idsDeCercaDoAparelho — a lista em texto', () => {
  it('separa, apara espaco e descarta vazio', () => {
    expect(idsDeCercaDoAparelho(' 15577 , 13416 ,, ')).toEqual(['15577', '13416'])
  })

  it('lista ausente ou vazia nao vira id nenhum', () => {
    expect(idsDeCercaDoAparelho(null)).toEqual([])
    expect(idsDeCercaDoAparelho('')).toEqual([])
    expect(idsDeCercaDoAparelho('   ')).toEqual([])
  })
})

describe('espelho da plataforma', () => {
  it('poe o aparelho na cerca que a plataforma informou', async () => {
    const mapa = await vinculosDaPlataforma(tenantId)
    expect(contarNaPlataforma(mapa, CERCA_LONGA)).toBe(1)
    expect(mapa.get(String(CERCA_LONGA))?.[0]?.imei).toBe('999000111222333')
  })

  it('NAO poe o aparelho numa cerca cujo id e so um pedaco do id certo', async () => {
    // O caso que derruba a comparacao ingenua: 15 dentro de 15577.
    const mapa = await vinculosDaPlataforma(tenantId)
    expect(contarNaPlataforma(mapa, CERCA_CURTA),
      'a cerca 15 nao pode receber o aparelho da cerca 15577').toBe(0)
  })

  it('cerca sem aparelho nenhum devolve zero, e nao erro', async () => {
    const mapa = await vinculosDaPlataforma(tenantId)
    expect(contarNaPlataforma(mapa, CERCA_SEM_APARELHO)).toBe(0)
  })

  it('cerca criada AQUI (sem id_externo) devolve zero', () => {
    // Nao ha espelho para ela: a plataforma nao a conhece. Zero e a resposta
    // certa, e nao um "nao sei" disfarcado.
    expect(contarNaPlataforma(new Map(), null)).toBe(0)
    expect(contarNaPlataforma(new Map(), undefined)).toBe(0)
  })

  it('rastreador em ESTOQUE aparece sem placa, e nao com a placa antiga', async () => {
    // Ele nao esta em veiculo nenhum. Mostrar a placa de onde ele saiu diria
    // que um carro esta na cerca quando o aparelho ja foi retirado dele.
    const mapa = await vinculosDaPlataforma(tenantId)
    expect(mapa.get(String(CERCA_LONGA))?.[0]?.placa).toBeNull()
  })
})

describe('as rotas devolvem os dois lados', () => {
  it('a lista traz vinculos_na_plataforma em cada cerca', async () => {
    const r = await api.get(`/api/geofences?per_page=100&search=${MARCA}`)
    expect(r.status).toBe(200)
    const itens: Array<{ id_externo: number; vinculos_na_plataforma: number }> = r.json.data
    const longa = itens.find((g) => g.id_externo === CERCA_LONGA)
    const curta = itens.find((g) => g.id_externo === CERCA_CURTA)
    expect(longa?.vinculos_na_plataforma, 'a cerca informada pela plataforma').toBe(1)
    expect(curta?.vinculos_na_plataforma, 'a cerca de id parecido').toBe(0)
  })

  it('o detalhe separa o que o RASTOR registrou do que a plataforma informa', async () => {
    const idLonga = cercas[1]!
    const r = await api.get(`/api/geofences/${idLonga}`)
    expect(r.status).toBe(200)
    // `vehicles` e o cadastro do RASTOR — vazio aqui, e esta certo.
    expect(r.json.data.vehicles).toEqual([])
    // `plataforma` e o espelho — e nao pode ter sido misturado no outro.
    expect(r.json.data.plataforma).toHaveLength(1)
    expect(r.json.data.plataforma[0].imei).toBe('999000111222333')
  })
})
