import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createServer, type Server } from 'node:http'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'

/**
 * O COMANDO AO RASTREADOR — que respondia 422 SEMPRE.
 *
 * ─── O defeito, medido em 18/09/2026 ─────────────────────────────────
 *
 * `POST /tracking/command` procurava o aparelho em `tracking_devices` para
 * traduzir veiculo -> id na plataforma. **Nada no sistema jamais escreveu
 * nessa tabela**: zero linhas em producao, e esta rota era a UNICA que a lia.
 * Toda tentativa de comandar um rastreador terminava em
 * "Veiculo nao vinculado a plataforma de rastreamento", inclusive para veiculo
 * perfeitamente vinculado.
 *
 * O vinculo de verdade e `vehicles.id_traccar` — e dele que a sincronizacao de
 * posicoes se serve para saber de quem e cada posicao (`sync.posicao.ts`,
 * `mapaDeVeiculos`). Eram duas fontes da verdade para o mesmo fato, e a
 * consultada era a vazia.
 *
 * ─── Por que um servidor local, e nao um mock ────────────────────────
 *
 * O que precisa ser provado nao e "a rota respondeu 200": e QUAL ID chegou na
 * plataforma. Um mock do cliente Traccar provaria que o codigo chama o mock.
 * O servidor aqui recebe a requisicao de verdade e guarda o corpo, entao o
 * teste afirma sobre o que sairia pela rede. `vitest.config.ts` liga
 * `HTTP_PERMITIR_REDE_INTERNA` justamente para isto.
 */

const MARCA = 'TESTE_COMANDO'
const ID_NA_PLATAFORMA = 778899

let api: ApiDeTeste
let tenantId: number
let servidor: Server | null = null
let integracaoId: bigint | null = null
let veiculoVinculado: bigint | null = null
let veiculoSolto: bigint | null = null

/** O que a "plataforma" recebeu na ultima chamada. */
const recebido: Array<{ url: string; corpo: string }> = []

async function subirPlataformaFalsa(): Promise<string> {
  const novo = createServer((req, res) => {
    let corpo = ''
    req.on('data', (p) => { corpo += String(p) })
    req.on('end', () => {
      recebido.push({ url: req.url ?? '', corpo })
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ id: 1 }))
    })
  })
  await new Promise<void>((r) => novo.listen(0, '127.0.0.1', r))
  servidor = novo
  const addr = novo.address()
  const porta = typeof addr === 'object' && addr ? addr.port : 0
  return `http://127.0.0.1:${porta}`
}

async function criarVeiculo(placa: string, idTraccar: number | null): Promise<bigint> {
  const v = await prisma.vehicles.create({
    data: {
      tenant_id: BigInt(tenantId), placa, marca: MARCA,
      id_traccar: idTraccar === null ? null : BigInt(idTraccar),
      created_at: new Date(), updated_at: new Date(),
    },
    select: { id: true },
  })
  return v.id
}

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantId = await tenantDeTeste()

  const url = await subirPlataformaFalsa()
  const integracao = await prisma.tenant_integrations.create({
    data: {
      tenant_id: BigInt(tenantId), tipo: 'traccar_v6', status: 'ativo',
      url, api_key: MARCA + '-TOKEN',
      created_at: new Date(), updated_at: new Date(),
    },
    select: { id: true },
  })
  integracaoId = integracao.id

  const sufixo = String(Date.now()).slice(-4)
  veiculoVinculado = await criarVeiculo(`TCM${sufixo}`, ID_NA_PLATAFORMA)
  veiculoSolto = await criarVeiculo(`TCS${sufixo}`, null)
})

afterAll(async () => {
  const ids = [veiculoVinculado, veiculoSolto].filter((v): v is bigint => v !== null)
  if (ids.length) {
    await prisma.tracking_commands.deleteMany({ where: { vehicle_id: { in: ids } } })
    await prisma.vehicles.deleteMany({ where: { id: { in: ids } } })
  }
  if (integracaoId !== null) {
    await prisma.tenant_integrations.delete({ where: { id: integracaoId } }).catch(() => {})
  }
  if (servidor) await new Promise<void>((r) => servidor!.close(() => r()))
  await api.encerrar()
})

describe('comando ao rastreador', () => {
  it('manda para a plataforma o id_traccar DO VEICULO', async () => {
    // `tracking_devices` continua vazia de proposito: e a prova de que a rota
    // deixou de depender dela.
    const naTabelaAntiga = await prisma.tracking_devices.count({
      where: { tenant_id: BigInt(tenantId) },
    })
    expect(naTabelaAntiga, 'a fixture precisa manter tracking_devices vazia').toBe(0)

    recebido.length = 0
    const r = await api.post('/api/tracking/command', {
      vehicle_id: Number(veiculoVinculado),
      command: 'engineStop',
    })

    expect(r.status, r.texto).toBe(200)
    expect(recebido.length, 'nada chegou na plataforma').toBeGreaterThanOrEqual(1)
    const corpo = recebido[recebido.length - 1]!.corpo
    expect(
      corpo,
      'o id enviado nao e o `id_traccar` do veiculo — a traducao voltou para a tabela vazia'
    ).toContain(String(ID_NA_PLATAFORMA))
  })

  it('grava o comando no historico', async () => {
    const linha = await prisma.tracking_commands.findFirst({
      where: { tenant_id: BigInt(tenantId), vehicle_id: veiculoVinculado! },
      orderBy: { id: 'desc' },
    })
    expect(linha, 'comando enviado e nao registrado').not.toBeNull()
    expect(linha!.comando).toBe('engineStop')
  })

  it('recusa veiculo sem vinculo com a plataforma', async () => {
    const r = await api.post('/api/tracking/command', {
      vehicle_id: Number(veiculoSolto),
      command: 'engineStop',
    })
    expect(r.status).toBe(422)
    expect(r.texto).toContain('não vinculado')
  })

  /**
   * O `findFirst` filtra por `tenant_id`: sem isso, mandar comando para o
   * veiculo de outra empresa seria um id chutado de distancia.
   */
  it('nao alcanca veiculo de outra empresa', async () => {
    const deOutra = await prisma.vehicles.findFirst({
      where: { tenant_id: { not: BigInt(tenantId) } },
      select: { id: true },
    })
    if (!deOutra) return

    const r = await api.post('/api/tracking/command', {
      vehicle_id: Number(deOutra.id),
      command: 'engineStop',
    })
    expect(r.status, 'alcancou veiculo de outra empresa').toBe(404)
  })
})
