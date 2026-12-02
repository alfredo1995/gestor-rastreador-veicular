import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { prisma } from '../../config/database.js'
import { gravarDispositivos, gravarClientes } from './sync.routes.js'

/**
 * Identidade repetida vinda da plataforma NAO derruba a sincronizacao.
 *
 * ─── O modo de falha que este teste tranca ────────────────────────────
 * Desde 27/08/2026 placa e CPF/CNPJ sao unicos por empresa. `gravarClientes` e
 * `gravarDispositivos` percorrem todos os registros dentro de UMA transacao, e
 * no PostgreSQL um erro dentro dela ABORTA a transacao inteira: as consultas
 * seguintes falham com "current transaction is aborted".
 *
 * Sem a guarda, bastaria a plataforma ter dois aparelhos com a mesma placa
 * para a rodada INTEIRA nao gravar nada — 403 veiculos perdidos por causa de
 * uma linha do outro lado, todo dia, ate alguem corrigir la.
 *
 * E o cenario e comum: na troca de rastreador, o aparelho novo costuma ser
 * cadastrado antes de o antigo sair, e por alguns dias a mesma placa aparece
 * em dois dispositivos.
 *
 * ─── Por que este teste precisa ser de BANCO ──────────────────────────
 * A guarda so vale se a comparacao dela for a MESMA do indice. Um teste de
 * unidade sobre a funcao de conflito passaria mesmo que o indice usasse outra
 * normalizacao — e a explosao aconteceria em producao. Aqui as duas coisas
 * estao no mesmo lugar: o indice recusa, e a guarda evita chegar nele.
 */

const TENANT = 99_811n

/** O formato que a plataforma devolve, reduzido ao que importa aqui. */
function aparelho(n: number, placa: string) {
  return {
    id: 970000 + n,
    name: placa,
    uniqueId: `CONFLITO${n}`,
    // O grupo e o CLIENTE na plataforma, e desde 31/08/2026 aparelho sem
    // grupo nao vira veiculo — ele e rastreador de prateleira. Um aparelho
    // EM SERVICO sempre pertence a um grupo; sem isto a fixture representava
    // um estado que a plataforma nao produz para veiculo em uso.
    groupId: 9001,
    imeiequipamento: `86977000000000${n}`,
    placa,
    disabled: false,
  }
}

/** Um grupo da plataforma, que vira cliente. */
function grupo(n: number, cnpj: string) {
  return { id: 971000 + n, name: `CLIENTE CONFLITO ${n}`, cpfcnpj: cnpj }
}

async function limpar() {
  await prisma.device_assignments.deleteMany({ where: { tenant_id: TENANT } })
  await prisma.vehicles.deleteMany({ where: { tenant_id: TENANT } })
  await prisma.devices.deleteMany({ where: { tenant_id: TENANT } })
  await prisma.chips.deleteMany({ where: { tenant_id: TENANT } })
  await prisma.clients.deleteMany({ where: { tenant_id: TENANT } })
}

beforeAll(limpar)
afterAll(async () => {
  await limpar()
  await prisma.tenants.deleteMany({ where: { id: TENANT } })
})

describe('placa repetida na plataforma', () => {
  it('grava os DOIS aparelhos, e so a segunda placa fica de fora', async () => {
    const r = await gravarDispositivos(
      [aparelho(1, 'CFL1A11'), aparelho(2, 'CFL1A11')],
      TENANT
    )

    // O ponto: a leva nao foi perdida.
    expect(r.veiculos_criados, 'a transacao inteira caiu por causa de uma placa').toBe(2)
    expect(r.veiculos_placa_em_conflito).toBe(1)

    const veiculos = await prisma.vehicles.findMany({
      where: { tenant_id: TENANT }, orderBy: { id_traccar: 'asc' }, select: { placa: true },
    })
    expect(veiculos.map((v) => v.placa)).toEqual(['CFL1A11', null])
  })

  /**
   * O teste que separa esta guarda de uma comparacao ingenua: se ela usasse
   * texto puro, `cfl-2b22` passaria por aqui e o INDICE e que recusaria —
   * dentro da transacao, derrubando a leva. Que e a explosao inteira que este
   * arquivo existe para evitar.
   */
  it('pega tambem a placa repetida com pontuacao diferente', async () => {
    const r = await gravarDispositivos(
      [aparelho(3, 'CFL2B22'), aparelho(4, 'cfl-2b22')],
      TENANT
    )
    expect(r.veiculos_criados).toBe(2)
    expect(r.veiculos_placa_em_conflito,
      'a guarda esta comparando texto puro — o indice vai explodir dentro da transacao').toBe(1)
  })

  it('placa diferente entra normalmente nas duas', async () => {
    const r = await gravarDispositivos(
      [aparelho(5, 'CFL3C33'), aparelho(6, 'CFL4D44')],
      TENANT
    )
    expect(r.veiculos_criados).toBe(2)
    expect(r.veiculos_placa_em_conflito, 'guarda que grita a toa e guarda que sera desligada').toBe(0)
  })
})

describe('documento repetido na plataforma', () => {
  it('grava os DOIS clientes, e so o segundo documento fica de fora', async () => {
    const r = await gravarClientes(
      [grupo(1, '55.666.777/0001-81'), grupo(2, '55666777000181')],
      TENANT
    )

    expect(r.criados, 'a transacao de clientes caiu por causa de um documento').toBe(2)
    // Os dois textos sao o MESMO CNPJ: um com mascara, outro sem.
    expect(r.documentos_em_conflito).toBe(1)

    const clientes = await prisma.clients.findMany({
      where: { tenant_id: TENANT }, orderBy: { id_externo: 'asc' }, select: { cpf_cnpj: true },
    })
    // Sai SEM mascara mesmo tendo entrado com ela: `dadosDoCliente` ja limpa o
    // documento na escrita (`cpfCnpjValido`). Conferido aqui de proposito — se
    // um dia essa limpeza sair, e este teste que avisa, porque a partir dai a
    // normalizacao do indice passa a ser a unica coisa segurando o duplicado.
    expect(clientes.map((c) => c.cpf_cnpj)).toEqual(['55666777000181', null])
  })
})
