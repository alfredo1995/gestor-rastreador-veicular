import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'

/**
 * A BUSCA DA LISTA DE CLIENTES.
 *
 * Ate 08/10/2026 era um `OR` de seis `contains` do Prisma — nome, documento,
 * telefone, whatsapp, e-mail e cidade. Isso resolve maiuscula e nada alem:
 *
 *   · "jose" nao achava "JOSÉ", e o cadastro guarda com acento;
 *   · "43999887766" nao achava "(43) 99988-7766", e a FICHA mostra com
 *     mascara — e assim que a pessoa copia o numero;
 *   · "jose silva" nao achava "JOSE ANDRE SILVA", porque o `contains` procura
 *     a frase inteira e "ANDRE" esta no meio;
 *   · e a PLACA nao achava ninguem, embora "quem e o dono da ABC1D23?" seja
 *     das perguntas mais comuns do atendimento.
 *
 * Pedido do dono: "colocar a mesma barra de pesquisa nos clientes". "Mesma" e
 * o ponto deste arquivo: o motor e o de `core/termo-de-busca.ts`, o mesmo da
 * Agenda e de Ordens de Servico. Se as tres telas divergirem, a mesma palavra
 * acha a pessoa num lugar e nao no outro — e e assim que alguem conclui que o
 * cadastro sumiu.
 *
 * O caso que mais merece guarda e o do VAZIO: a busca de clientes resolve os
 * ids em SQL e depois filtra por `id IN (...)`. Uma lista vazia tratada como
 * "sem filtro" devolveria a empresa INTEIRA para quem procurou um nome que
 * nao existe — o pior resultado possivel numa tela de cadastro, porque parece
 * que funcionou.
 */

let api: ApiDeTeste
let tenantA: number
const criados: bigint[] = []
const veiculos: bigint[] = []

const MARCA = 'ZQCLIENTE'

async function buscar(q: string) {
  const r = await api.get(`/api/clients?per_page=100&search=${encodeURIComponent(q)}`)
  expect(r.status, `busca devolveu ${r.status}: ${r.texto.slice(0, 200)}`).toBe(200)
  return {
    itens: r.json.data as Array<{ id: string | number; nome: string }>,
    total: Number(r.json.meta?.total ?? -1),
  }
}

const achou = (lista: Array<{ id: string | number }>, id: bigint) =>
  lista.some((c) => String(c.id) === String(id))

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantA = await tenantDeTeste()
  const t = BigInt(tenantA)
  const agora = new Date()

  const cliente = await prisma.clients.create({
    data: {
      tenant_id: t, nome: `JOSÉ ANDRÉ ${MARCA}`, nome_fantasia: `CONCEIÇÃO ${MARCA}`,
      telefone: '(43) 99988-7766', cpf_cnpj: '123.456.789-09',
      cidade: 'MARINGÁ', status: 'ativo', created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  criados.push(cliente.id)

  const veiculo = await prisma.vehicles.create({
    data: {
      tenant_id: t, client_id: cliente.id, placa: 'ZQC7B42', modelo: 'SAVEIRO CROSS',
      status: 'ativo', created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  veiculos.push(veiculo.id)

  // Um SEGUNDO veiculo do mesmo cliente: com o `LEFT JOIN`, sem `DISTINCT` ele
  // voltaria duas vezes na mesma lista.
  const outro = await prisma.vehicles.create({
    data: {
      tenant_id: t, client_id: cliente.id, placa: 'ZQC8C53', modelo: 'STRADA',
      status: 'ativo', created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  veiculos.push(outro.id)

  /*
   * O VIZINHO que NAO pode aparecer numa busca por placa.
   *
   * Ele nao tem veiculo nenhum. O que ele tem e o pedaco de digitos que a
   * placa `ZQC7B42` produz ("742") dentro do CEP e do telefone — exatamente a
   * coincidencia que fez a busca de producao devolver a pessoa errada como
   * dona de uma placa (ver o teste de regressao abaixo).
   */
  const vizinho = await prisma.clients.create({
    data: {
      tenant_id: t, nome: `VIZINHO DOS DIGITOS ${MARCA}`,
      telefone: '(43) 97420-0000', cep: '80742-134',
      status: 'ativo', created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  criados.push(vizinho.id)
})

afterAll(async () => {
  if (veiculos.length) await prisma.vehicles.deleteMany({ where: { id: { in: veiculos } } })
  if (criados.length) await prisma.clients.deleteMany({ where: { id: { in: criados } } })
  await api.encerrar()
})

describe('busca da lista de clientes', () => {
  it('acha pela PLACA de um veiculo do cliente', async () => {
    const r = await buscar('zqc7b42')
    expect(achou(r.itens, criados[0]), 'a placa nao achava o dono ate 08/10/2026').toBe(true)
  })

  it('acha pelo MODELO do veiculo', async () => {
    expect(achou((await buscar('saveiro cross')).itens, criados[0])).toBe(true)
  })

  it('o cliente aparece UMA vez, mesmo com dois veiculos casando', async () => {
    // Os dois veiculos tem a marca no modelo? Nao — aqui o termo e o NOME, que
    // casa o cliente enquanto o LEFT JOIN multiplica as linhas por veiculo.
    const r = await buscar(`jose andre ${MARCA}`)
    const quantas = r.itens.filter((c) => String(c.id) === String(criados[0])).length
    expect(quantas, 'sem DISTINCT o cliente com dois veiculos vem duplicado').toBe(1)
  })

  it('acha SEM acento um nome gravado COM acento', async () => {
    expect(achou((await buscar(`jose andre ${MARCA}`)).itens, criados[0])).toBe(true)
  })

  it('acha pelo NOME FANTASIA, tambem sem acento', async () => {
    expect(achou((await buscar(`conceicao ${MARCA}`)).itens, criados[0])).toBe(true)
  })

  it('acha pelo telefone SEM mascara, com o cadastro mascarado', async () => {
    expect(achou((await buscar('43999887766')).itens, criados[0])).toBe(true)
  })

  it('acha pelo telefone COM mascara, do jeito que a ficha mostra', async () => {
    expect(achou((await buscar('(43) 99988-7766')).itens, criados[0])).toBe(true)
  })

  it('acha pelo CPF com e sem pontuacao', async () => {
    expect(achou((await buscar('123.456.789-09')).itens, criados[0])).toBe(true)
    expect(achou((await buscar('12345678909')).itens, criados[0])).toBe(true)
  })

  it('acha com palavras NAO vizinhas no nome', async () => {
    expect(achou((await buscar(`jose ${MARCA}`)).itens, criados[0])).toBe(true)
  })

  it('exige TODAS as palavras', async () => {
    expect(achou((await buscar(`${MARCA} PALAVRAQUENAOEXISTEAQUI`)).itens, criados[0])).toBe(false)
  })

  it('a PLACA nao vaza pelos digitos para quem tem o pedaco no telefone ou no CEP', async () => {
    /*
     * REGRESSAO, medida na TELA de producao em 08/10/2026.
     *
     * Procurar `RTS4F21` em Clientes devolveu ELAINE CARVALHO VASCONCELOS,
     * que nao tem essa placa — o dono e ROTA DO SOL TRANSPORTES. Os digitos
     * do MEIO da placa ("421") estavam sendo extraidos e comparados contra
     * telefone, documento e CEP de todo mundo; o CEP dela e 80442-134.
     *
     * Resultado errado e pior que resultado nenhum: a busca de Clientes
     * existe para responder "de quem e esta placa", e respondeu a pessoa
     * errada com cara de acerto. Ninguem confere o que a busca afirma.
     *
     * `ZQC7B42` tem digitos "742"; o vizinho abaixo carrega "742" no CEP e no
     * telefone de proposito. Ele nao pode aparecer.
     */
    const r = await buscar('ZQC7B42')
    expect(achou(r.itens, criados[0]), 'o dono da placa sumiu').toBe(true)
    expect(
      achou(r.itens, criados[1]),
      'quem so tem "742" no CEP/telefone foi devolvido como dono da placa'
    ).toBe(false)
  })

  it('o numero da OS tambem nao vaza pelos digitos', async () => {
    // Mesma familia: "OS-000742" tem letras, logo nao e numero, logo nao se
    // compara com telefone nem com CEP de ninguem.
    const r = await buscar('OS-000742')
    expect(achou(r.itens, criados[1]), 'o vizinho casou pelos digitos de um codigo').toBe(false)
  })

  it('termo que nao casa com ninguem devolve VAZIO — nunca a empresa inteira', async () => {
    // A guarda mais importante do arquivo. A busca resolve ids em SQL e filtra
    // por `id IN (...)`; uma lista vazia confundida com "sem filtro" devolveria
    // todos os clientes para quem procurou um nome que nao existe, e isso
    // PARECE que funcionou.
    const r = await buscar(`${MARCA}XYZNAOEXISTE`)
    expect(r.itens, 'busca sem resultado devolveu clientes').toHaveLength(0)
    expect(r.total).toBe(0)
  })

  it('sem busca, a listagem continua trazendo clientes', async () => {
    // O outro lado da guarda acima: o `id IN` so pode entrar quando alguem
    // buscou. Se entrasse sempre, a tela abriria vazia.
    const r = await api.get('/api/clients?per_page=5')
    expect(r.status).toBe(200)
    expect((r.json.data as unknown[]).length, 'a listagem sem busca veio vazia').toBeGreaterThan(0)
  })
})
