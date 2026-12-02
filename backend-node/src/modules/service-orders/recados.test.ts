import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'
import { encode } from '../../core/jwt.js'

/**
 * A CONVERSA DA ORDEM — e o defeito que ela corrige.
 *
 * Ate 06/10/2026 o tecnico e o escritorio escreviam na MESMA coluna
 * (`service_orders.observacoes`). Quem salvasse por ultimo apagava o recado do
 * outro, em silencio: nao havia nem erro, nem historico, nem como saber que
 * algo tinha sumido. O dono apontou a tela: "ambos editam a mesma mensagem; a
 * intencao e o tecnico mandar a mensagem dele e o auditor conseguir responder".
 *
 * O primeiro teste e o defeito replantado: dois recados seguidos de autores
 * diferentes. Com uma coluna so, o segundo apagava o primeiro — e e exatamente
 * isso que a asserção cobra que nao aconteca mais.
 *
 * Os outros dois medem o que sustenta a conversa depois: o AUTOR fica gravado
 * (conta apagada nao pode deixar recado orfao) e o tecnico so alcanca a ordem
 * DELE, pela mesma porta que todas as outras sub-rotas (`soODono`).
 */

let api: ApiDeTeste
let tenantA: number
const ordens: bigint[] = []
const instaladores: bigint[] = []
const usuarios: bigint[] = []
let tokenTecnico: string
let meuInstaladorId: number

async function clienteDaCasa(): Promise<number> {
  const c = await prisma.clients.findFirst({
    where: { tenant_id: BigInt(tenantA) }, select: { id: true },
  })
  if (!c) throw new Error('semente sem cliente para a empresa de teste')
  return Number(c.id)
}

/** Manutencao de proposito: instalacao exige veiculo e montagem, e nada aqui e sobre isso. */
async function criarOrdem(extra: Record<string, unknown> = {}): Promise<number> {
  const r = await api.post('/api/service-orders', {
    tipo_servico: 'manutencao',
    client_id: await clienteDaCasa(),
    data_agendada: new Date().toISOString().slice(0, 10),
    ...extra,
  })
  expect(r.status, `criar OS devolveu ${r.status}: ${r.texto.slice(0, 200)}`).toBe(201)
  const id = Number(r.json.data.id)
  ordens.push(BigInt(id))
  return id
}

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantA = await tenantDeTeste()

  const agora = new Date()
  const u = await prisma.users.create({
    data: {
      tenant_id: BigInt(tenantA), nome: 'TECNICO DO RECADO',
      email: `tecnico.recado.${Date.now()}@teste.local`,
      senha: 'nao-usada', perfil: 'instalador', status: 'ativo',
      created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  usuarios.push(u.id)
  // Sem o cadastro de INSTALADOR ligado ao login, o escopo do tecnico e
  // "ninguem" e toda ordem responde 404 (`core/escopo-do-dono.ts`).
  const i = await prisma.installers.create({
    data: {
      tenant_id: BigInt(tenantA), nome: 'TECNICO DO RECADO', status: 'ativo',
      user_id: u.id, created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  instaladores.push(i.id)
  meuInstaladorId = Number(i.id)
  tokenTecnico = await encode({ sub: Number(u.id), tenant_id: tenantA, perfil: 'instalador' })
})

afterAll(async () => {
  if (ordens.length) {
    await prisma.service_order_mensagens.deleteMany({ where: { service_order_id: { in: ordens } } })
    await prisma.service_orders.deleteMany({ where: { id: { in: ordens } } })
  }
  if (instaladores.length) await prisma.installers.deleteMany({ where: { id: { in: instaladores } } })
  if (usuarios.length) await prisma.users.deleteMany({ where: { id: { in: usuarios } } })
  await api.encerrar()
})

describe('recados da ordem de servico', () => {
  it('a resposta do escritorio NAO apaga o recado do tecnico', async () => {
    const id = await criarOrdem({ installer_id: meuInstaladorId })

    const doTecnico = await api.post(`/api/service-orders/${id}/mensagens`,
      { texto: 'aguardando a peca chegar para terminar' }, { token: tokenTecnico })
    expect(doTecnico.status, `o tecnico precisa conseguir mandar recado: ${doTecnico.texto.slice(0, 160)}`).toBe(200)

    const resposta = await api.post(`/api/service-orders/${id}/mensagens`,
      { texto: 'peca pedida hoje, chega quinta' })
    expect(resposta.status).toBe(200)

    const lista = await api.get(`/api/service-orders/${id}/mensagens`)
    expect(lista.status).toBe(200)
    // A resposta virou OBJETO em 07/10/2026 — `{ mensagens, encerrada }` —, para
    // a tela saber na mesma chamada se ainda pode escrever.
    const textos = (lista.json.data.mensagens as Array<{ texto: string }>).map((m) => m.texto)
    // O defeito antigo em uma linha: com uma coluna so, aqui haveria UM texto.
    expect(textos, 'a resposta sobrescreveu o recado do tecnico').toEqual([
      'aguardando a peca chegar para terminar',
      'peca pedida hoje, chega quinta',
    ])
  })

  it('grava QUEM escreveu, e separa o lado do tecnico', async () => {
    const id = await criarOrdem({ installer_id: meuInstaladorId })
    await api.post(`/api/service-orders/${id}/mensagens`,
      { texto: 'cliente nao estava no local' }, { token: tokenTecnico })
    await api.post(`/api/service-orders/${id}/mensagens`, { texto: 'remarcamos para amanha' })

    const lista = await api.get(`/api/service-orders/${id}/mensagens`)
    const msgs = lista.json.data.mensagens as Array<{ autor_nome: string | null; autor_perfil: string | null; do_tecnico: boolean }>
    expect(msgs[0].autor_nome, 'recado sem autor nao serve de registro').toBe('TECNICO DO RECADO')
    expect(msgs[0].autor_perfil).toBe('instalador')
    expect(msgs[0].do_tecnico).toBe(true)
    // O lado sai do perfil de QUEM ESCREVEU, e nao de quem esta lendo agora.
    expect(msgs[1].do_tecnico).toBe(false)
    expect(msgs[1].autor_perfil).not.toBe('instalador')
  })

  it('o tecnico nao le nem escreve na ordem de outro', async () => {
    const deOutro = await criarOrdem()   // sem instalador: nao e dele

    const leitura = await api.get(`/api/service-orders/${deOutro}/mensagens`, { token: tokenTecnico })
    expect(leitura.status, 'a conversa de outra ordem nao e do tecnico').toBe(404)

    const escrita = await api.post(`/api/service-orders/${deOutro}/mensagens`,
      { texto: 'nao deveria entrar' }, { token: tokenTecnico })
    expect(escrita.status).toBe(404)

    const quantas = await prisma.service_order_mensagens.count({
      where: { service_order_id: BigInt(deOutro) },
    })
    expect(quantas, 'o recado entrou numa ordem que nao e do tecnico').toBe(0)
  })

  it('recusa recado vazio', async () => {
    const id = await criarOrdem({ installer_id: meuInstaladorId })
    for (const texto of ['', '   ']) {
      const r = await api.post(`/api/service-orders/${id}/mensagens`, { texto }, { token: tokenTecnico })
      expect(r.status, 'recado em branco polui a conversa e nao diz nada').toBe(422)
    }
  })
})
