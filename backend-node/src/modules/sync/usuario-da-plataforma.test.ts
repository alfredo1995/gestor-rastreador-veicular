/**
 * O usuario da plataforma, conferido onde ele erraria feio.
 *
 * Roda contra um cliente Traccar FALSO, e isso e escolha: nao ha plataforma de
 * homologacao disponivel, e um teste que dependesse da TrackMax real seria
 * vermelho toda vez que ela estivesse fora. O que se prova aqui e a TRADUCAO —
 * o que este modulo manda, o que ele faz com cada resposta e o que devolve a
 * quem clicou.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { prisma } from '../../config/database.js'
import { tenantDeTeste } from '../../test-support/api.js'
import { criarUsuarioNaPlataforma } from './usuario-da-plataforma.js'
import type { TraccarService } from '../../services/tracking/traccar-service.js'

const marca = `UP${Date.now().toString().slice(-8)}`
let tenant: number
let cliente: bigint
const lixo = { veiculos: [] as bigint[], clientes: [] as bigint[] }

/** Registra o que foi pedido a plataforma, para o teste poder afirmar sobre isso. */
function traccarFalso(respostas: {
  criar?: { success: boolean; http_code?: number; data?: unknown; error?: string }
  vincular?: (deviceId: string) => boolean
}) {
  const pedidos: { criado?: Record<string, unknown>; vinculos: string[] } = { vinculos: [] }
  const svc = {
    createUser(data: Record<string, unknown>) {
      pedidos.criado = data
      return Promise.resolve(respostas.criar ?? { success: true, http_code: 200, data: { id: 77 } })
    },
    linkDeviceToUser(_userId: string, deviceId: string) {
      pedidos.vinculos.push(deviceId)
      const ok = respostas.vincular ? respostas.vincular(deviceId) : true
      return Promise.resolve({ success: ok, http_code: ok ? 200 : 400, data: '', error: ok ? undefined : 'recusado' })
    },
  } as unknown as TraccarService
  return { svc, pedidos }
}

beforeAll(async () => {
  tenant = await tenantDeTeste()
  const agora = new Date()
  const c = await prisma.clients.create({
    data: { tenant_id: BigInt(tenant), nome: `CLIENTE ${marca}`, status: 'ativo', created_at: agora, updated_at: agora },
  })
  cliente = c.id
  lixo.clientes.push(c.id)

  // Duas placas JA sincronizadas (tem id na plataforma) e uma que ainda nao.
  for (const idt of ['901', '902', null]) {
    const v = await prisma.vehicles.create({
      data: {
        tenant_id: BigInt(tenant), client_id: c.id, status: 'ativo',
        placa: `${marca.slice(0, 3)}${lixo.veiculos.length}${marca.slice(-3)}`.slice(0, 7),
        id_traccar: idt, created_at: agora, updated_at: agora,
      },
    })
    lixo.veiculos.push(v.id)
  }
})

afterAll(async () => {
  await prisma.vehicles.deleteMany({ where: { id: { in: lixo.veiculos } } })
  await prisma.clients.deleteMany({ where: { id: { in: lixo.clientes } } })
})

describe('usuario da plataforma · o que e mandado', () => {
  /**
   * O DEFEITO QUE ESTE TESTE IMPEDE, E QUE SERIA O PIOR DE TODOS.
   *
   * `administrator` e `readonly` sao decididos AQUI e nunca vem do corpo da
   * requisicao. Se viessem, um `administrator: true` viajando pelo JSON criaria
   * um administrador da plataforma inteira a partir de uma tela de cadastro de
   * cliente — e a tela nao mostraria nada de diferente.
   */
  it('nunca cria administrador da plataforma', async () => {
    const { svc, pedidos } = traccarFalso({})
    await criarUsuarioNaPlataforma(svc, tenant, {
      nome: 'Cliente Teste', email: `c${marca}@ex.com`, senha: 'segredo123',
      // Mesmo pedindo explicitamente:
      ...({ administrator: true, readonly: false } as Record<string, unknown>),
    })
    expect(pedidos.criado?.administrator, 'criou ADMINISTRADOR da plataforma').toBe(false)
    expect(pedidos.criado?.disabled).toBe(false)
  })

  it('somente_leitura vira readonly na plataforma', async () => {
    const { svc, pedidos } = traccarFalso({})
    await criarUsuarioNaPlataforma(svc, tenant, {
      nome: 'So Ve', email: `v${marca}@ex.com`, senha: 'segredo123', somente_leitura: true,
    })
    expect(pedidos.criado?.readonly).toBe(true)
    expect(pedidos.criado?.deviceReadonly).toBe(true)
  })
})

describe('usuario da plataforma · o vinculo dos veiculos', () => {
  /**
   * Sem vinculo o usuario entra e nao ve veiculo nenhum, o que se parece com
   * sistema quebrado. Placa ainda nao sincronizada nao TEM id na plataforma e
   * nao pode ser vinculada — ela e contada, e nao escondida.
   */
  it('vincula so as placas que ja existem na plataforma, e conta as que faltam', async () => {
    const { svc, pedidos } = traccarFalso({})
    const r = await criarUsuarioNaPlataforma(svc, tenant, {
      nome: 'Com Frota', email: `f${marca}@ex.com`, senha: 'segredo123', client_id: Number(cliente),
    })
    expect(r.ok).toBe(true)
    expect(pedidos.vinculos.sort()).toEqual(['901', '902'])
    expect(r.vinculados).toBe(2)
    expect(r.sem_vinculo, 'a placa sem id_traccar tinha de ser contada').toBe(1)
  })

  /**
   * Falha de UM vinculo nao derruba os outros: o usuario ja existe na
   * plataforma, e desfazer tudo por causa de um vinculo deixaria a pessoa sem
   * acesso a nada em vez de com acesso a quase tudo.
   */
  it('vinculo recusado nao cancela os demais, e aparece na conta', async () => {
    const { svc } = traccarFalso({ vincular: (d) => d !== '902' })
    const r = await criarUsuarioNaPlataforma(svc, tenant, {
      nome: 'Parcial', email: `p${marca}@ex.com`, senha: 'segredo123', client_id: Number(cliente),
    })
    expect(r.ok).toBe(true)
    expect(r.vinculados).toBe(1)
    expect(r.sem_vinculo, 'a recusada e a nao sincronizada tinham de somar 2').toBe(2)
  })

  it('sem cliente, nao tenta vincular nada', async () => {
    const { svc, pedidos } = traccarFalso({})
    const r = await criarUsuarioNaPlataforma(svc, tenant, {
      nome: 'Avulso', email: `a${marca}@ex.com`, senha: 'segredo123',
    })
    expect(r.ok).toBe(true)
    expect(pedidos.vinculos).toEqual([])
  })
})

describe('usuario da plataforma · as recusas', () => {
  /**
   * A trava de somente-leitura tem motivo PROPRIO, e nao cai em "falhou".
   * Quem clicou precisa saber que nada foi criado e que a causa esta no `.env`
   * da API — nao na plataforma, nem no e-mail que digitou.
   */
  it('trava de somente-leitura devolve motivo proprio e nao cria nada', async () => {
    const { svc, pedidos } = traccarFalso({
      criar: { success: false, http_code: 0, error: 'Escrita bloqueada: TRACKING_SOMENTE_LEITURA esta ligada.' },
    })
    const r = await criarUsuarioNaPlataforma(svc, tenant, {
      nome: 'X', email: `t${marca}@ex.com`, senha: 'segredo123', client_id: Number(cliente),
    })
    expect(r.ok).toBe(false)
    expect(r.motivo).toBe('plataforma_somente_leitura')
    expect(r.detalhe).toMatch(/TRACKING_SOMENTE_LEITURA/)
    expect(pedidos.vinculos, 'nao pode vincular quando o usuario nem foi criado').toEqual([])
  })

  /** 400 do Traccar quase sempre e e-mail repetido, e a mensagem oferece a hipotese. */
  it('400 sugere e-mail ja existente sem afirmar', async () => {
    const { svc } = traccarFalso({ criar: { success: false, http_code: 400, error: 'Bad Request' } })
    const r = await criarUsuarioNaPlataforma(svc, tenant, {
      nome: 'X', email: `d${marca}@ex.com`, senha: 'segredo123',
    })
    expect(r.ok).toBe(false)
    expect(r.motivo).toBe('falha_ao_criar')
    expect(r.detalhe).toMatch(/ja existente/)
  })

  /**
   * Aceitar a criacao e nao devolver id deixaria o RASTOR sem saber a quem
   * vincular. Melhor recusar dizendo isso do que seguir e vincular a ninguem.
   */
  it('criacao sem id na resposta e tratada como falha', async () => {
    const { svc } = traccarFalso({ criar: { success: true, http_code: 200, data: {} } })
    const r = await criarUsuarioNaPlataforma(svc, tenant, {
      nome: 'X', email: `s${marca}@ex.com`, senha: 'segredo123',
    })
    expect(r.ok).toBe(false)
    expect(r.motivo).toBe('sem_id')
  })
})
