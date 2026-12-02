import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { prisma } from '../../config/database.js'
import { list, STATUS_INCOMPLETO } from './vehicles.service.js'

/**
 * O filtro "Incompletos" da tela de Veiculos, contra o banco.
 *
 * Vale um teste de banco e nao de unidade porque o que pode quebrar aqui e
 * justamente a fronteira: se a condicao de "incompleto" existir na consulta das
 * LINHAS mas nao na da CONTAGEM, a tela mostra dez registros e diz que ha
 * quatrocentos. Foi para nao ter esse risco que as duas passaram a compartilhar
 * o mesmo filtro, e e isso que se confere abaixo.
 */
const TENANT = 99_701

async function criar(dados: Record<string, unknown>) {
  return prisma.vehicles.create({
    data: {
      tenant_id: BigInt(TENANT),
      status: 'ativo',
      created_at: new Date(),
      updated_at: new Date(),
      ...dados,
    } as never,
  })
}

describe('filtro de cadastro incompleto', () => {
  beforeAll(async () => {
    await prisma.vehicles.deleteMany({ where: { tenant_id: BigInt(TENANT) } })

    // Um completo: tem os cinco campos que importam.
    const cliente = await prisma.clients.create({
      data: {
        tenant_id: BigInt(TENANT), nome: 'CLIENTE TESTE', status: 'ativo',
        created_at: new Date(), updated_at: new Date(),
      } as never,
    })
    await criar({
      placa: 'ABC1D23', marca: 'FIAT', modelo: 'PALIO', ano: '2020',
      client_id: cliente.id,
    })

    // Um por campo faltando, para nenhuma das cinco condicoes passar batido.
    //
    // A PLACA MUDA EM CADA LINHA, e nao e detalhe de arrumacao: ate 27/08/2026
    // as seis usavam 'AAA1A11', e seis veiculos com a mesma placa na mesma
    // empresa e um estado que o sistema nao deve permitir. O fixture codificava
    // isso, e passava porque nada no banco impedia. Os indices unicos daquele
    // dia passaram a impedir — e o errado aqui era a preparacao, nao a regra:
    // qual placa cada linha tem e irrelevante para o que este teste afirma.
    const base = { marca: 'FIAT', modelo: 'PALIO', ano: '2020', client_id: cliente.id }
    await criar({ ...base, placa: null })                      // maquina sem placa
    await criar({ ...base, placa: 'AAA1A11', client_id: null }) // sem dono: nao da para cobrar
    await criar({ ...base, placa: 'AAA2A22', marca: null })
    await criar({ ...base, placa: 'AAA3A33', modelo: null })
    await criar({ ...base, placa: 'AAA4A44', ano: null })
    // Vazio conta como ausente: importacao antiga gravou '' em vez de deixar nulo.
    await criar({ ...base, placa: 'AAA5A55', marca: '' })
  })

  afterAll(async () => {
    await prisma.vehicles.deleteMany({ where: { tenant_id: BigInt(TENANT) } })
    await prisma.clients.deleteMany({ where: { tenant_id: BigInt(TENANT) } })
  })

  const listar = (status?: string) =>
    list({ tenantId: TENANT, page: 1, per_page: 50, status })

  it('traz so os incompletos, um para cada campo que falta', async () => {
    const r = await listar(STATUS_INCOMPLETO)
    expect(r.items).toHaveLength(6)
  })

  it('a contagem concorda com as linhas', async () => {
    // O erro que este teste existe para pegar: total de um filtro e linhas de
    // outro, com a paginacao prometendo paginas que nao existem.
    const r = await listar(STATUS_INCOMPLETO)
    expect(r.total).toBe(r.items.length)
  })

  it('o completo nao aparece, e sem filtro aparecem todos', async () => {
    const incompletos = await listar(STATUS_INCOMPLETO)
    expect(incompletos.items.some((v) => v.placa === 'ABC1D23')).toBe(false)

    const todos = await listar()
    expect(todos.total).toBe(7)
  })

  /**
   * A ordem depende de `sem_placa` ser uma coluna GERADA pelo banco. Se alguem
   * recriar o schema sem o DDL da migration — um `prisma db push` numa base
   * nova, por exemplo — a coluna nasce sempre NULA e a ordenacao silenciosamente
   * volta a por as maquinas sem placa na frente, que e o defeito que ela veio
   * corrigir. Silencioso e o pior tipo: a lista continua respondendo 200.
   */
  it('veiculo sem placa vem por ultimo', async () => {
    const r = await listar()
    const placas = r.items.map((v) => v.placa)
    const primeiroVazio = placas.findIndex((p) => !p)
    if (primeiroVazio === -1) return   // base de teste sem nenhum vazio
    // Depois do primeiro sem placa, nao pode aparecer nenhum COM placa.
    expect(placas.slice(primeiroVazio).some(Boolean)).toBe(false)
  })

  it('nao atrapalha o filtro por status de verdade', async () => {
    // "incompleto" viaja pelo mesmo parametro que ativo/inativo; um nao pode
    // vazar no outro.
    const ativos = await listar('ativo')
    expect(ativos.total).toBe(7)
    const cancelados = await listar('cancelado')
    expect(cancelados.total).toBe(0)
  })
})
