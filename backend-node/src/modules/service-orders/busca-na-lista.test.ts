import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'

/**
 * A BUSCA DA LISTA DE ORDENS DE SERVICO.
 *
 * Ate 08/10/2026 ela era `UPPER(numero_os) LIKE ... OR UPPER(clients.nome)
 * LIKE ...`: numero e nome do cliente, e nada mais. Quem tinha a PLACA na mao
 * — que e o que o cliente diz ao telefone — nao achava a ordem. Nem quem
 * tinha o telefone, o endereco ou o nome do tecnico.
 *
 * Pedido do dono: "colocar a mesma barra de pesquisa nas ordens de servico".
 * "Mesma" e o ponto deste arquivo: o motor e o de `core/termo-de-busca.ts`,
 * o mesmo da Agenda, e as tres armadilhas que ele resolve precisam valer
 * TAMBEM aqui — senao as duas telas respondem diferente para a mesma palavra,
 * que e como alguem conclui que a ordem "sumiu de um lugar".
 *
 *   1. maiuscula  "isabela" acha "ISABELA"
 *   2. acento     "jose" acha "JOSE" com acento, e o contrario
 *   3. mascara    "43999887766" acha "(43) 99988-7766"
 *
 * E a CONTAGEM tem de enxergar o mesmo que a lista: `meta.total` e o que faz a
 * tela dizer "mostrando 100 de 237". Total maior que o filtro real anunciaria
 * um corte que nao houve; menor, esconderia o que houve.
 */

let api: ApiDeTeste
let tenantA: number
const ordens: bigint[] = []
const criados: bigint[] = []
const veiculos: bigint[] = []
const tecnicos: bigint[] = []

const MARCA = 'ZQLISTA'

async function listar(search: string) {
  const r = await api.get(`/api/service-orders?per_page=100&search=${encodeURIComponent(search)}`)
  expect(r.status, `lista devolveu ${r.status}: ${r.texto.slice(0, 200)}`).toBe(200)
  return {
    itens: r.json.data as Array<{ id: string | number; numero_os: string | null }>,
    total: Number(r.json.meta?.total ?? -1),
  }
}

const achou = (lista: Array<{ id: string | number }>, id: bigint) =>
  lista.some((o) => String(o.id) === String(id))

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantA = await tenantDeTeste()
  const t = BigInt(tenantA)
  const agora = new Date()

  const cliente = await prisma.clients.create({
    data: {
      tenant_id: t, nome: `JOSÉ ANDRÉ ${MARCA}`, telefone: '(43) 99988-7766',
      status: 'ativo', created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  criados.push(cliente.id)

  const veiculo = await prisma.vehicles.create({
    data: {
      tenant_id: t, client_id: cliente.id, placa: 'ZQL7B42', modelo: 'SAVEIRO CROSS',
      status: 'ativo', created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  veiculos.push(veiculo.id)

  const tecnico = await prisma.installers.create({
    data: {
      tenant_id: t, nome: `TÉCNICO ${MARCA}`, status: 'ativo',
      created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  tecnicos.push(tecnico.id)

  const ordem = await prisma.service_orders.create({
    data: {
      tenant_id: t, client_id: cliente.id, vehicle_id: veiculo.id, installer_id: tecnico.id,
      numero_os: `OS-${MARCA}-1`, tipo_servico: 'manutencao', status: 'aberta',
      endereco: 'AVENIDA SÃO PAULO, 100', created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  ordens.push(ordem.id)
})

afterAll(async () => {
  if (ordens.length) await prisma.service_orders.deleteMany({ where: { id: { in: ordens } } })
  if (tecnicos.length) await prisma.installers.deleteMany({ where: { id: { in: tecnicos } } })
  if (veiculos.length) await prisma.vehicles.deleteMany({ where: { id: { in: veiculos } } })
  if (criados.length) await prisma.clients.deleteMany({ where: { id: { in: criados } } })
  await api.encerrar()
})

describe('busca da lista de ordens de servico', () => {
  it('acha pela PLACA — o que o cliente diz ao telefone', async () => {
    const r = await listar('zql7b42')
    expect(achou(r.itens, ordens[0]), 'a placa nao achava a ordem ate 08/10/2026').toBe(true)
  })

  it('acha pelo MODELO do veiculo', async () => {
    expect(achou((await listar('saveiro cross')).itens, ordens[0])).toBe(true)
  })

  it('acha pelo nome do TECNICO', async () => {
    expect(achou((await listar(`tecnico ${MARCA}`)).itens, ordens[0])).toBe(true)
  })

  it('acha pelo ENDERECO do atendimento', async () => {
    expect(achou((await listar('avenida sao paulo, 100')).itens, ordens[0])).toBe(true)
  })

  it('acha o nome do cliente SEM acento e em minusculas', async () => {
    expect(achou((await listar(`jose andre ${MARCA}`.toLowerCase())).itens, ordens[0])).toBe(true)
  })

  it('acha pelo telefone em digitos, com o cadastro mascarado', async () => {
    expect(achou((await listar('43999887766')).itens, ordens[0])).toBe(true)
  })

  it('acha o telefone COM a mascara, do jeito que ele esta escrito na ficha', async () => {
    // Medido na TELA em 08/10/2026: "43999887766" achava 8 ordens e
    // "(43) 99988-7766" — o mesmo numero, copiado da ficha do cliente —
    // nenhuma. O "(43)" virava uma palavra de dois digitos, abaixo do piso,
    // e um AND com uma parte falsa derruba o resto. Achar sem a mascara e nao
    // achar com ela ensina que a busca e capricho.
    expect(achou((await listar('(43) 99988-7766')).itens, ordens[0]), 'telefone com mascara nao achou').toBe(true)
  })

  it('acha o telefone escrito com espacos e traco', async () => {
    expect(achou((await listar('43 99988-7766')).itens, ordens[0])).toBe(true)
  })

  it('continua achando pelo numero da OS (o que ja funcionava)', async () => {
    expect(achou((await listar(`OS-${MARCA}-1`)).itens, ordens[0])).toBe(true)
  })

  it('acha com palavras NAO vizinhas no mesmo campo', async () => {
    // "JOSÉ ANDRÉ ZQLISTA": "jose ZQLISTA" nao e pedaco de nada — cada palavra
    // e procurada por si, e todas precisam casar.
    expect(achou((await listar(`jose ${MARCA}`)).itens, ordens[0])).toBe(true)
  })

  it('exige TODAS as palavras: uma que nao casa derruba o resultado', async () => {
    expect(achou((await listar(`${MARCA} PALAVRAQUENAOEXISTEAQUI`)).itens, ordens[0])).toBe(false)
  })

  it('a CONTAGEM enxerga o mesmo filtro da lista', async () => {
    // `meta.total` alimenta o "mostrando 100 de 237" da tela. Com os JOINs
    // novos so na listagem, ela contaria outra coisa — e anunciaria um corte
    // que nao existe, sem erro nenhum.
    const r = await listar('zql7b42')
    expect(r.total, 'a contagem nao bate com o que a lista devolveu').toBe(r.itens.length)
  })

  it('termo que nao existe devolve lista vazia, e nao a tela inteira', async () => {
    const r = await listar(`${MARCA}XYZNAOEXISTE`)
    expect(r.itens).toHaveLength(0)
    expect(r.total).toBe(0)
  })
})
