import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'

/**
 * A PLACA QUE NASCE COM O CLIENTE — pela ROTA, e nao pela funcao.
 *
 * O caminho tem tres camadas que podem engolir o campo em silencio, e cada uma
 * ja engoliu algo neste projeto: o `z.object` do controller DESCARTA chave
 * desconhecida (foi assim que `numero_endereco` e `hora_agendada` passaram
 * meses sem conseguir ser gravados), `pickFields` filtra o que chega ao
 * Prisma, e a transacao decide se o que foi gravado fica. Testar
 * `criarVeiculoDoCadastro` direto provaria a terceira e mentiria sobre as
 * duas primeiras.
 *
 * O que cada teste aqui defende:
 *
 *  1. a placa informada no cadastro VIRA um veiculo, vinculado e na empresa certa;
 *  2. placa recusada nao deixa cliente para tras (a transacao volta inteira);
 *  3. placa repetida e recusada — `vehicles` nao tem indice unico de placa por
 *     empresa, entao o banco aceitaria a segunda e duas placas iguais sao duas
 *     cobrancas;
 *  4. a EDICAO do cliente nao cria veiculo: `veiculo` fica fora de
 *     `updateSchema` de proposito, e esta linha e o que impede alguem
 *     "simplificar" herdando o campo e criando uma porta que diz salvo sem
 *     gravar nada.
 */
describe('o veiculo que nasce com o cliente', () => {
  let api: ApiDeTeste
  let tenantId: number
  const sufixo = String(Date.now()).slice(-6)
  const criados: bigint[] = []

  beforeAll(async () => {
    api = await subirApi()
    await api.autenticar()
    tenantId = await tenantDeTeste()
  })

  afterAll(async () => {
    for (const id of criados) {
      await prisma.vehicles.deleteMany({ where: { client_id: id } })
      await prisma.seller_sales.deleteMany({ where: { client_id: id } })
      await prisma.client_status_history.deleteMany({ where: { client_id: id } })
      await prisma.clients.deleteMany({ where: { id } })
    }
    await api.encerrar()
  })

  /** Placa de teste nas letras ZZ, que nenhuma frota real usa aqui. */
  const placaDeTeste = (n: number) => `ZZT${sufixo.slice(-3)}${n}`.slice(0, 7)

  async function cadastrar(body: Record<string, unknown>) {
    const r = await api.post('/api/clients', body)
    const id = r.json?.data?.id
    if (id) criados.push(BigInt(id))
    return r
  }

  it('a placa informada no cadastro vira um veiculo vinculado ao cliente', async () => {
    const placa = placaDeTeste(1)
    const r = await cadastrar({
      nome: `CLIENTE COM PLACA ${sufixo}`,
      veiculo: {
        placa,
        marca: 'CHEVROLET',
        modelo: 'S10 LS DD4',
        ano_fabricacao: '2021',
        cor: 'PRATA',
        tipo_veiculo: 'CAMINHONETE',
      },
    })

    expect(r.status, r.texto).toBe(201)
    const clientId = BigInt(r.json.data.id)

    const veiculos = await prisma.vehicles.findMany({ where: { client_id: clientId } })
    expect(veiculos, 'o cadastro trouxe placa e nenhum veiculo nasceu').toHaveLength(1)
    expect(veiculos[0].placa).toBe(placa)
    expect(veiculos[0].marca).toBe('CHEVROLET')
    // Nasce ATIVO e na MESMA empresa: `tenant_id` herdado do cliente e nao do
    // corpo — um veiculo gravado noutra empresa apareceria na frota dela.
    expect(veiculos[0].status).toBe('ativo')
    expect(Number(veiculos[0].tenant_id)).toBe(tenantId)

    // A resposta DIZ que a placa entrou. Sem isso o operador fecha o modal
    // sem saber se precisa ir a tela de Veiculos.
    expect(r.json.message).toContain(placa)
  })

  it('cliente sem veiculo continua nascendo sozinho', async () => {
    const r = await cadastrar({ nome: `CLIENTE SEM PLACA ${sufixo}` })
    expect(r.status, r.texto).toBe(201)
    const veiculos = await prisma.vehicles.findMany({ where: { client_id: BigInt(r.json.data.id) } })
    expect(veiculos, 'nasceu veiculo sem ninguem pedir').toHaveLength(0)
  })

  it('placa pela metade recusa o cadastro e NAO deixa cliente para tras', async () => {
    const nome = `CLIENTE PLACA CURTA ${sufixo}`
    const r = await cadastrar({ nome, veiculo: { placa: 'ABC1' } })

    expect(r.status, r.texto).toBe(422)
    // O ponto do teste: a transacao voltou inteira. Se o cliente ficasse, quem
    // corrigisse a placa e salvasse de novo criaria o SEGUNDO cadastro da
    // mesma pessoa — e a tela nao teria como avisar.
    const sobrou = await prisma.clients.findMany({ where: { tenant_id: BigInt(tenantId), nome } })
    expect(sobrou, 'a placa foi recusada mas o cliente ficou gravado').toHaveLength(0)
  })

  it('placa ja cadastrada recusa o cadastro e NAO deixa cliente para tras', async () => {
    const placa = placaDeTeste(2)
    const primeiro = await cadastrar({ nome: `DONO DA PLACA ${sufixo}`, veiculo: { placa } })
    expect(primeiro.status, primeiro.texto).toBe(201)

    const nome = `SEGUNDO DA MESMA PLACA ${sufixo}`
    // Com mascara e em minusculas de proposito: a comparacao e sem mascara dos
    // dois lados, senao a mesma placa entraria duas vezes com grafias
    // diferentes — e duas placas iguais sao duas cobrancas.
    const r = await cadastrar({
      nome,
      veiculo: { placa: `${placa.slice(0, 3)}-${placa.slice(3)}`.toLowerCase() },
    })

    expect(r.status, r.texto).toBe(422)
    expect(String(r.json?.message)).toContain(placa)
    const sobrou = await prisma.clients.findMany({ where: { tenant_id: BigInt(tenantId), nome } })
    expect(sobrou, 'a placa repetida foi recusada mas o cliente ficou gravado').toHaveLength(0)
  })

  it('a edicao do cliente nao cria veiculo', async () => {
    const r = await cadastrar({ nome: `CLIENTE PARA EDITAR ${sufixo}` })
    expect(r.status, r.texto).toBe(201)
    const clientId = BigInt(r.json.data.id)

    const edicao = await api.put(`/api/clients/${clientId}`, {
      cidade: 'SAO PAULO',
      veiculo: { placa: placaDeTeste(3) },
    })
    expect(edicao.status, edicao.texto).toBe(200)

    const veiculos = await prisma.vehicles.findMany({ where: { client_id: clientId } })
    expect(veiculos, 'o PUT de cliente passou a criar veiculo — a placa de quem ja existe se cadastra em Veiculos')
      .toHaveLength(0)
  })
})
