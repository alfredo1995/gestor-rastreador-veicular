import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createServer, type Server } from 'node:http'
import { AddressInfo } from 'node:net'
import { TraccarService } from './traccar-service.js'
import { env } from '../../config/env.js'

/**
 * Listagem de colecoes na plataforma de rastreamento (Traccar/TrackMax).
 *
 * A API decide o que devolver pelo dono da credencial: `GET /devices` sem
 * parametro retorna apenas o que pertence AO USUARIO. Uma conta de revenda,
 * que normalmente nao tem dispositivo pendurado nela mesma, recebia lista
 * vazia — e o sistema relatava "conectado, 0 dispositivos", que se le como
 * base vazia em vez de consulta errada. `all=true` traz a colecao inteira,
 * mas so admin/manager pode usar: para os demais a plataforma responde 400.
 *
 * Nao ha mock aqui, como no resto da suite: sobe um servidor HTTP de verdade
 * que responde como cada tipo de conta responderia, e o que se verifica e o
 * que efetivamente saiu na URL.
 */

let servidor: Server
let base: string

/** Como a plataforma se comporta nesta rodada. Trocado por teste. */
let comportamento: 'admin' | 'usuario_comum' | 'fora_do_ar' = 'admin'

/** Toda URL que o servidor recebeu, na ordem. */
let recebidas: string[] = []

beforeAll(async () => {
  servidor = createServer((req, res) => {
    recebidas.push(req.url ?? '')
    const pediuTudo = (req.url ?? '').includes('all=true')

    if (comportamento === 'fora_do_ar') {
      res.writeHead(500, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ erro: 'indisponivel' }))
      return
    }

    if (pediuTudo && comportamento === 'usuario_comum') {
      // A plataforma documenta este caso como "No permission".
      res.writeHead(400, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ erro: 'sem permissao' }))
      return
    }

    const corpo = pediuTudo
      ? [{ id: 1, name: 'FROTA A' }, { id: 2, name: 'FROTA B' }, { id: 3, name: 'FROTA C' }]
      : [{ id: 9, name: 'DA PROPRIA CONTA' }]

    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(corpo))
  })

  await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok))
  base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`
})

afterAll(async () => {
  await new Promise<void>((ok) => servidor.close(() => ok()))
})

function servico(): TraccarService {
  recebidas = []
  return new TraccarService(base, Buffer.from('x:y').toString('base64'))
}

describe('listagem de dispositivos e clientes na plataforma', () => {
  it('conta com permissao recebe a colecao inteira, nao so o que e dela', async () => {
    comportamento = 'admin'
    const r = await servico().getAllDevices()

    expect(r.success).toBe(true)
    expect(r.data as unknown[]).toHaveLength(3)
    expect(recebidas[0], 'a primeira tentativa precisa pedir tudo').toContain('all=true')
    expect(recebidas).toHaveLength(1)
  })

  it('conta sem permissao nao quebra: cai para a consulta sem parametro', async () => {
    comportamento = 'usuario_comum'
    const r = await servico().getAllDevices()

    expect(r.success, '400 do all=true nao pode virar falha').toBe(true)
    expect(r.data as unknown[]).toHaveLength(1)
    expect(recebidas).toHaveLength(2)
    expect(recebidas[0]).toContain('all=true')
    expect(recebidas[1], 'a segunda tentativa vai sem parametro').not.toContain('all=true')
  })

  it('clientes (groups) seguem a mesma regra', async () => {
    comportamento = 'admin'
    const r = await servico().getGroups()

    expect(r.success).toBe(true)
    expect(r.data as unknown[]).toHaveLength(3)
    expect(recebidas[0]).toContain('/api/groups?all=true')
  })

  it('falha de verdade continua sendo falha — o desvio e so para 400/403', async () => {
    comportamento = 'fora_do_ar'
    const r = await servico().getAllDevices()

    expect(r.success).toBe(false)
    expect(r.http_code).toBe(500)
    expect(recebidas, 'nao pode insistir quando o erro nao e de permissao').toHaveLength(1)
  })
})

describe('ultima posicao de um dispositivo', () => {
  it('vai com janela de tempo: a plataforma exige from e to junto de deviceId', async () => {
    comportamento = 'admin'
    await servico().getPosition('77')

    const url = recebidas[0] ?? ''
    expect(url).toContain('deviceId=77')
    expect(url, 'sem from a consulta e recusada').toContain('from=')
    expect(url, 'sem to a consulta e recusada').toContain('to=')
  })
})

/**
 * Trava de somente leitura.
 *
 * Vale para homologacao contra base REAL: a plataforma nao tem desfazer, e um
 * PUT incompleto zera vinculo em silencio com resposta 200. A trava recusa no
 * unico ponto por onde toda chamada passa, entao vale igualmente para tela,
 * automacao e bug.
 *
 * O teste manipula env.TRACKING_SOMENTE_LEITURA em memoria — o objeto de env
 * ja esta validado e congelado no import, e mudar process.env depois nao teria
 * efeito nenhum.
 */
describe('trava de somente leitura na plataforma', () => {
  it('deixa GET passar e recusa PUT, POST e DELETE sem tocar na rede', async () => {
    comportamento = 'admin'
    const original = env.TRACKING_SOMENTE_LEITURA
    ;(env as { TRACKING_SOMENTE_LEITURA: boolean }).TRACKING_SOMENTE_LEITURA = true
    try {
      const svc = servico()

      const leitura = await svc.getAllDevices()
      expect(leitura.success, 'leitura precisa continuar funcionando').toBe(true)

      const escritas = [
        await svc.updateDevice('1', { name: 'NAO PODE' }),
        await svc.createDevice({ name: 'NAO PODE', uniqueId: 'x' }),
        await svc.deleteDevice('1'),
        await svc.disableUser('1'),
        await svc.sendCommand('1', 'engineStop'),
      ]

      for (const r of escritas) {
        expect(r.success).toBe(false)
        expect(r.error).toMatch(/bloqueada.*TRACKING_SOMENTE_LEITURA/i)
      }

      const escreveu = recebidas.some((u) => !u.includes('/api/devices?all=true'))
      expect(escreveu, 'nenhuma requisicao de escrita pode ter saido').toBe(false)
    } finally {
      ;(env as { TRACKING_SOMENTE_LEITURA: boolean }).TRACKING_SOMENTE_LEITURA = original
    }
  })

  it('desligada, a escrita volta a sair (o padrao nao muda o comportamento de hoje)', async () => {
    comportamento = 'admin'
    expect(env.TRACKING_SOMENTE_LEITURA, 'o padrao precisa ser desligado').toBe(false)

    const svc = servico()
    await svc.updateDevice('7', { name: 'ok' })
    expect(recebidas.some((u) => u.includes('/api/devices/7'))).toBe(true)
  })
})
