import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'
import { encode } from '../../core/jwt.js'

/**
 * ENCERRAR A CONVERSA DA ORDEM.
 *
 * Pedido do dono em 07/10/2026: "a parte da mensagem é para encerrar a conversa
 * e não poder mais mandar mensagem".
 *
 * A conversa nasceu sem fim em 06/10: os dois lados podiam escrever para
 * sempre, inclusive meses depois e em ordem já concluída. O que foi COMBINADO
 * ali é o registro do serviço, e registro que qualquer um continua alterando
 * não prova nada.
 *
 * O que estes testes seguram, e por quê:
 *
 *   · encerrada NÃO recebe recado — de ninguém, nem de quem encerrou. Se a
 *     recusa valesse só para o técnico, o encerramento seria uma permissão a
 *     mais, e não o fim do assunto;
 *   · a recusa DIZ quem fechou e quando. "Não pode" sem o porquê faz a pessoa
 *     achar que a tela quebrou e tentar de novo;
 *   · o TÉCNICO não encerra. Ele calaria o escritório no meio de uma
 *     pendência — e a trava é a ROTA, não a tela
 *     (`memory/testar-a-regra-nao-testa-a-porta`);
 *   · reabrir devolve a escrita. Sem volta, um clique errado tiraria da ordem
 *     o único canal entre o campo e o escritório;
 *   · as mensagens CONTINUAM à vista depois de encerrada. Encerrar fecha a
 *     porta de escrita; não apaga nem esconde o que foi dito.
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
async function criarOrdem(): Promise<number> {
  const r = await api.post('/api/service-orders', {
    tipo_servico: 'manutencao',
    client_id: await clienteDaCasa(),
    data_agendada: new Date().toISOString().slice(0, 10),
    installer_id: meuInstaladorId,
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
      tenant_id: BigInt(tenantA), nome: 'TECNICO DO ENCERRAMENTO',
      email: `tecnico.encerra.${Date.now()}@teste.local`,
      senha: 'nao-usada', perfil: 'instalador', status: 'ativo',
      created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  usuarios.push(u.id)
  const i = await prisma.installers.create({
    data: {
      tenant_id: BigInt(tenantA), nome: 'TECNICO DO ENCERRAMENTO', status: 'ativo',
      user_id: u.id, created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  instaladores.push(i.id)
  meuInstaladorId = Number(i.id)
  tokenTecnico = await encode({ sub: Number(u.id), tenant_id: tenantA, perfil: 'instalador' })
}, 60_000)

afterAll(async () => {
  if (ordens.length) {
    await prisma.service_order_mensagens.deleteMany({ where: { service_order_id: { in: ordens } } })
    await prisma.service_orders.deleteMany({ where: { id: { in: ordens } } })
  }
  if (instaladores.length) await prisma.installers.deleteMany({ where: { id: { in: instaladores } } })
  if (usuarios.length) await prisma.users.deleteMany({ where: { id: { in: usuarios } } })
  await api.encerrar()
})

describe('encerrar a conversa da ordem', () => {
  it('depois de encerrada, NINGUEM escreve — nem o escritorio, nem o tecnico', async () => {
    const id = await criarOrdem()
    await api.post(`/api/service-orders/${id}/mensagens`, { texto: 'servico combinado' })

    const fechou = await api.post(`/api/service-orders/${id}/mensagens/encerrar`)
    expect(fechou.status, `encerrar devolveu ${fechou.status}: ${fechou.texto.slice(0, 200)}`).toBe(200)

    const escritorio = await api.post(`/api/service-orders/${id}/mensagens`, { texto: 'mais uma coisa' })
    expect(escritorio.status, 'quem encerrou continuou escrevendo').toBe(422)
    // A recusa precisa DIZER quem fechou: sem isso, quem a recebe acha que a
    // tela quebrou e tenta de novo.
    expect(String(escritorio.json.message)).toMatch(/encerrada/i)

    const tecnico = await api.post(`/api/service-orders/${id}/mensagens`,
      { texto: 'cheguei no cliente' }, { token: tokenTecnico })
    expect(tecnico.status, 'o tecnico escreveu numa conversa encerrada').toBe(422)

    const quantas = await prisma.service_order_mensagens.count({
      where: { service_order_id: BigInt(id) },
    })
    expect(quantas, 'entrou recado depois do encerramento').toBe(1)
  })

  it('as mensagens continuam a vista, e a listagem diz quem encerrou', async () => {
    const id = await criarOrdem()
    await api.post(`/api/service-orders/${id}/mensagens`,
      { texto: 'peca trocada, tudo testado' }, { token: tokenTecnico })
    await api.post(`/api/service-orders/${id}/mensagens/encerrar`)

    const lista = await api.get(`/api/service-orders/${id}/mensagens`)
    expect(lista.status).toBe(200)
    // Encerrar fecha a porta de ESCRITA. Some o que foi dito e vira outra
    // coisa: apagar historico.
    expect(lista.json.data.mensagens).toHaveLength(1)
    expect(lista.json.data.mensagens[0].texto).toBe('peca trocada, tudo testado')
    expect(lista.json.data.encerrada, 'a tela nao tem como saber que esta fechada').toBeTruthy()
    expect(lista.json.data.encerrada.em).toBeTruthy()
    expect(String(lista.json.data.encerrada.por_nome ?? ''), 'quem encerrou nao ficou gravado').not.toBe('')

    // O tecnico LE a conversa encerrada da ordem dele — ele precisa saber o que
    // ficou combinado, mesmo sem poder responder.
    const doTecnico = await api.get(`/api/service-orders/${id}/mensagens`, { token: tokenTecnico })
    expect(doTecnico.status).toBe(200)
    expect(doTecnico.json.data.mensagens).toHaveLength(1)
  })

  it('o TECNICO nao encerra nem reabre a conversa', async () => {
    const id = await criarOrdem()

    const tentou = await api.post(`/api/service-orders/${id}/mensagens/encerrar`, {}, { token: tokenTecnico })
    expect(tentou.status, 'o tecnico calou o escritorio').toBe(403)

    const ordem = await prisma.service_orders.findUnique({
      where: { id: BigInt(id) }, select: { conversa_encerrada_em: true },
    })
    expect(ordem?.conversa_encerrada_em, 'a conversa foi encerrada mesmo com 403').toBeNull()

    await api.post(`/api/service-orders/${id}/mensagens/encerrar`)
    const reabrir = await api.post(`/api/service-orders/${id}/mensagens/reabrir`, {}, { token: tokenTecnico })
    expect(reabrir.status).toBe(403)
  })

  it('reabrir devolve a escrita', async () => {
    const id = await criarOrdem()
    await api.post(`/api/service-orders/${id}/mensagens/encerrar`)
    expect((await api.post(`/api/service-orders/${id}/mensagens`, { texto: 'antes' })).status).toBe(422)

    const abriu = await api.post(`/api/service-orders/${id}/mensagens/reabrir`)
    expect(abriu.status).toBe(200)

    const depois = await api.post(`/api/service-orders/${id}/mensagens`, { texto: 'voltamos a falar' })
    expect(depois.status, 'reabrir nao devolveu a escrita').toBe(200)

    const lista = await api.get(`/api/service-orders/${id}/mensagens`)
    expect(lista.json.data.encerrada, 'a conversa continuou marcada como encerrada').toBeNull()
    expect(lista.json.data.mensagens.map((m: { texto: string }) => m.texto)).toEqual(['voltamos a falar'])
  })

  it('encerrar duas vezes nao troca quem encerrou', async () => {
    const id = await criarOrdem()
    const primeira = await api.post(`/api/service-orders/${id}/mensagens/encerrar`)
    const antes = await prisma.service_orders.findUnique({
      where: { id: BigInt(id) }, select: { conversa_encerrada_em: true, conversa_encerrada_nome: true },
    })
    expect(primeira.status).toBe(200)

    // Duas pessoas podem clicar no mesmo minuto. A segunda nao e erro — mas
    // tambem nao pode reescrever o carimbo e roubar o nome de quem fechou.
    const segunda = await api.post(`/api/service-orders/${id}/mensagens/encerrar`)
    expect(segunda.status).toBe(200)
    const depois = await prisma.service_orders.findUnique({
      where: { id: BigInt(id) }, select: { conversa_encerrada_em: true, conversa_encerrada_nome: true },
    })
    expect(depois?.conversa_encerrada_em?.toISOString()).toBe(antes?.conversa_encerrada_em?.toISOString())
    expect(depois?.conversa_encerrada_nome).toBe(antes?.conversa_encerrada_nome)
  })
})
