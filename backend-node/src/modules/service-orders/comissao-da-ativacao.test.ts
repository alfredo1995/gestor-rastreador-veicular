import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'
import { comissionarAtivacao, valorDaComissao } from './comissao-da-ativacao.js'
import { EFEITO } from './tipo-de-servico.catalogo.js'

/**
 * A comissao nasce na ATIVACAO, e nao no cadastro do cliente.
 *
 * ─── O que estes testes protegem ──────────────────────────────────────
 *
 * 1. **O cadastro NAO comissiona mais.** Ate 27/08/2026 a comissao era criada
 *    dentro da transacao de `POST /clients`, sobre `clients.valor_mensal` —
 *    pagando o vendedor antes de existir instalacao, antes de o servico
 *    comecar e antes de a empresa receber. Negocio que nao fosse instalado
 *    ficava com comissao lancada e nada a estornava.
 *
 * 2. **A ativacao comissiona, sobre o preco da PLACA.** O mesmo valor que a
 *    fatura cobra (`plan_vehicle` -> `plans.valor`), e nao `valor_mensal`, que
 *    e por cliente e esta sendo aposentado.
 *
 * 3. **Uma comissao por MONTAGEM, para sempre.** Reexecutar a conclusao nao
 *    pode pagar duas vezes.
 *
 * 4. **Troca de equipamento nao comissiona.** A placa ja estava ativa; pagar
 *    ali pagaria de novo por uma venda antiga a cada aparelho que quebrasse.
 *
 * 5. **Sem vendedor, sem preco ou com vendedor inativo, o motivo e DITO.** A
 *    ausencia de comissao precisa ser legivel — senao vira "o vendedor
 *    descobre no fim do mes".
 */

let api: ApiDeTeste
let tenantA: number
let clienteId: bigint
let veiculoId: bigint

const lixo = {
  comissoes: [] as bigint[],
  montagens: [] as bigint[],
  ordens: [] as bigint[],
  vendedores: [] as bigint[],
  planoDaPlaca: [] as bigint[],
  planos: [] as bigint[],
  usuarios: [] as bigint[],
  clientes: [] as bigint[],
}

const MENSALIDADE = 120
const PERCENTUAL = 5

async function criarVendedor(nome: string, comissao = PERCENTUAL, status = 'ativo'): Promise<bigint> {
  const s = await prisma.sellers.create({
    data: {
      tenant_id: BigInt(tenantA), nome, comissao, status,
      created_at: new Date(), updated_at: new Date(),
    },
    select: { id: true },
  })
  lixo.vendedores.push(s.id)
  return s.id
}

async function criarOrdem(sellerId: bigint | null): Promise<bigint> {
  const o = await prisma.service_orders.create({
    data: {
      tenant_id: BigInt(tenantA), numero_os: `OS-COM-${lixo.ordens.length}-${Date.now() % 100000}`,
      tipo_servico: 'instalacao', client_id: clienteId, vehicle_id: veiculoId,
      seller_id: sellerId, status: 'aberta',
      created_at: new Date(), updated_at: new Date(),
    },
    select: { id: true },
  })
  lixo.ordens.push(o.id)
  return o.id
}

/**
 * A montagem de cada caso — e o ENCERRAMENTO da anterior.
 *
 * Desde `repetiveis/09-uma-montagem-ativa.sql` (17/09/2026) o banco admite uma
 * unica montagem ATIVA por rastreador e uma por veiculo (indice unico parcial,
 * `WHERE status = 'ativo'`). Todos os casos deste arquivo dividem o mesmo
 * veiculo de proposito — a comissao sai do preco da PLACA, e as assercoes
 * comparam com ele —, entao a partir do segundo caso havia duas ativas no
 * mesmo veiculo e o banco recusava com
 * `Unique constraint failed on (tenant_id, device_id)`.
 *
 * Encerrar a anterior nao e contorno de teste: e o que acontece de verdade
 * numa troca de equipamento, e e baixa logica (`status='removido'` +
 * `data_remocao`), entao a linha antiga continua la, que e o proposito da
 * tabela. Nenhum caso aqui depende de existir montagem ativa previa: quando
 * o assunto e troca, o efeito vem por parametro (`EFEITO.HERDA`).
 */
async function criarMontagem(): Promise<bigint> {
  const device = await prisma.devices.findFirst({
    where: { tenant_id: BigInt(tenantA) }, select: { id: true },
  })
  await prisma.device_assignments.updateMany({
    where: {
      tenant_id: BigInt(tenantA), status: 'ativo',
      OR: [{ vehicle_id: veiculoId }, { device_id: device!.id }],
    },
    data: { status: 'removido', data_remocao: new Date(), updated_at: new Date() },
  })
  const m = await prisma.device_assignments.create({
    data: {
      tenant_id: BigInt(tenantA), device_id: device!.id, vehicle_id: veiculoId,
      status: 'ativo', created_at: new Date(), updated_at: new Date(),
    },
    select: { id: true },
  })
  lixo.montagens.push(m.id)
  return m.id
}

/** Preco da placa, que e de onde a comissao sai. */
async function darPrecoAPlaca(valor = MENSALIDADE): Promise<void> {
  const p = await prisma.plans.create({
    data: {
      tenant_id: BigInt(tenantA), nome: `Plano comissao ${Date.now() % 100000}`,
      valor, status: 'ativo', created_at: new Date(), updated_at: new Date(),
    },
    select: { id: true },
  })
  lixo.planos.push(p.id)
  const pv = await prisma.plan_vehicle.create({
    data: {
      tenant_id: BigInt(tenantA), vehicle_id: veiculoId, plan_id: p.id,
      client_id: clienteId, created_at: new Date(), updated_at: new Date(),
    },
    select: { id: true },
  })
  lixo.planoDaPlaca.push(pv.id)
}

async function tirarPrecoDaPlaca(): Promise<void> {
  await prisma.plan_vehicle.deleteMany({ where: { vehicle_id: veiculoId } })
  lixo.planoDaPlaca.length = 0
}

async function comissionar(montagemId: bigint, osId: bigint, efeito = EFEITO.NOVA) {
  const r = await comissionarAtivacao({
    tenantId: BigInt(tenantA), efeito, osId, vehicleId: veiculoId,
    montagemId, agora: new Date(),
  })
  const linha = await prisma.seller_commissions.findFirst({
    where: { tenant_id: BigInt(tenantA), device_assignment_id: montagemId },
    select: { id: true },
  })
  if (linha) lixo.comissoes.push(linha.id)
  return r
}

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantA = await tenantDeTeste()

  const c = await prisma.clients.findFirst({
    where: { tenant_id: BigInt(tenantA) }, select: { id: true },
  })
  const v = await prisma.vehicles.findFirst({
    where: { tenant_id: BigInt(tenantA) }, select: { id: true },
  })
  if (!c || !v) throw new Error('semente sem cliente ou veiculo')
  clienteId = c.id
  veiculoId = v.id
})

beforeEach(async () => {
  // A placa e compartilhada entre os casos: cada um declara o proprio preco.
  await tirarPrecoDaPlaca()
})

afterAll(async () => {
  if (lixo.comissoes.length) await prisma.seller_commissions.deleteMany({ where: { id: { in: lixo.comissoes } } })
  if (lixo.ordens.length) await prisma.service_orders.deleteMany({ where: { id: { in: lixo.ordens } } })
  if (lixo.montagens.length) await prisma.device_assignments.deleteMany({ where: { id: { in: lixo.montagens } } })
  await prisma.plan_vehicle.deleteMany({ where: { vehicle_id: veiculoId } })
  if (lixo.planos.length) await prisma.plans.deleteMany({ where: { id: { in: lixo.planos } } })
  if (lixo.vendedores.length) await prisma.sellers.deleteMany({ where: { id: { in: lixo.vendedores } } })
  if (lixo.clientes.length) await prisma.seller_sales.deleteMany({ where: { client_id: { in: lixo.clientes } } })
  if (lixo.clientes.length) await prisma.client_status_history.deleteMany({ where: { client_id: { in: lixo.clientes } } })
  if (lixo.clientes.length) await prisma.clients.deleteMany({ where: { id: { in: lixo.clientes } } })
  if (lixo.usuarios.length) await prisma.users.deleteMany({ where: { id: { in: lixo.usuarios } } })
  await api.encerrar()
})

describe('a conta', () => {
  it('e um percentual da mensalidade, arredondado ao centavo', () => {
    expect(valorDaComissao(120, 5)).toBe(6)
    // 5% de 59,90 = 2,995 — vai para 3,00, e nao para 2,99.
    expect(valorDaComissao(59.9, 5)).toBe(3)
    expect(valorDaComissao(100, 0)).toBe(0)
  })
})

describe('a ativacao comissiona', () => {
  it('lanca sobre o preco da PLACA, para o vendedor da ordem', async () => {
    await darPrecoAPlaca()
    const vendedor = await criarVendedor('QUEM VENDEU ESTA PLACA')
    const os = await criarOrdem(vendedor)
    const montagem = await criarMontagem()

    const r = await comissionar(montagem, os)

    expect(r.status, r.detalhe).toBe('comissionada')
    expect(r.valor).toBe(valorDaComissao(MENSALIDADE, PERCENTUAL))

    const linha = await prisma.seller_commissions.findFirst({
      where: { tenant_id: BigInt(tenantA), device_assignment_id: montagem },
    })
    expect(Number(linha?.seller_id)).toBe(Number(vendedor))
    expect(Number(linha?.vehicle_id)).toBe(Number(veiculoId))
    expect(linha?.origem, 'a comissao nao se identifica como vinda da ativacao').toBe('ativacao')
    expect(linha?.status).toBe('pendente')
  })

  /** Reexecutar a conclusao nao pode pagar duas vezes pela mesma montagem. */
  it('nao paga duas vezes pela mesma montagem', async () => {
    await darPrecoAPlaca()
    const os = await criarOrdem(await criarVendedor('PAGO UMA VEZ SO'))
    const montagem = await criarMontagem()

    const primeira = await comissionar(montagem, os)
    const segunda = await comissionar(montagem, os)

    expect(primeira.status).toBe('comissionada')
    expect(segunda.status, 'a segunda chamada criou outra comissao').toBe('ja_comissionada')

    const quantas = await prisma.seller_commissions.count({
      where: { tenant_id: BigInt(tenantA), device_assignment_id: montagem },
    })
    expect(quantas).toBe(1)
  })

  /**
   * O indice unico parcial de `repetiveis/08` — a guarda para quando a leitura
   * e a escrita acontecem em paralelo e as duas passam pela conferencia.
   */
  it('o banco recusa a segunda comissao da mesma montagem', async () => {
    await darPrecoAPlaca()
    const vendedor = await criarVendedor('CONCORRENCIA')
    const os = await criarOrdem(vendedor)
    const montagem = await criarMontagem()
    await comissionar(montagem, os)

    await expect(
      prisma.seller_commissions.create({
        data: {
          tenant_id: BigInt(tenantA), seller_id: vendedor,
          device_assignment_id: montagem, vehicle_id: veiculoId,
          origem: 'ativacao', valor: 1, status: 'pendente', created_at: new Date(),
        },
      }),
      'o indice unico parcial nao esta no banco'
    ).rejects.toThrow()
  })
})

describe('quando NAO comissiona, o motivo e dito', () => {
  it('troca de equipamento nao comissiona — a placa ja estava ativa', async () => {
    await darPrecoAPlaca()
    const os = await criarOrdem(await criarVendedor('NAO RECEBE POR TROCA'))
    const montagem = await criarMontagem()

    const r = await comissionar(montagem, os, EFEITO.HERDA)

    expect(r.status).toBe('nao_comissiona')
    const quantas = await prisma.seller_commissions.count({
      where: { tenant_id: BigInt(tenantA), device_assignment_id: montagem },
    })
    expect(quantas, 'a troca de equipamento gerou comissao').toBe(0)
  })

  it('ordem sem vendedor', async () => {
    await darPrecoAPlaca()
    const os = await criarOrdem(null)
    const r = await comissionar(await criarMontagem(), os)
    expect(r.status).toBe('sem_vendedor_na_os')
  })

  /**
   * O caso de HOJE em producao: `plan_vehicle` esta em zero. Preencher o preco
   * por placa e o item 2 do plano, e e ele que destrava este.
   */
  it('placa sem plano — nao ha valor sobre o que comissionar', async () => {
    const os = await criarOrdem(await criarVendedor('SEM PRECO NA PLACA'))
    const r = await comissionar(await criarMontagem(), os)
    expect(r.status).toBe('sem_preco_na_placa')
  })

  it('vendedor inativado entre a venda e a instalacao', async () => {
    await darPrecoAPlaca()
    const os = await criarOrdem(await criarVendedor('SAIU DA EQUIPE', PERCENTUAL, 'inativo'))
    const r = await comissionar(await criarMontagem(), os)
    expect(r.status).toBe('vendedor_inativo')
  })

  it('vendedor com 0% nao gera linha de valor zero', async () => {
    await darPrecoAPlaca()
    const os = await criarOrdem(await criarVendedor('SEM PERCENTUAL', 0))
    const montagem = await criarMontagem()
    const r = await comissionar(montagem, os)

    expect(r.status).toBe('percentual_zero')
    const quantas = await prisma.seller_commissions.count({
      where: { tenant_id: BigInt(tenantA), device_assignment_id: montagem },
    })
    expect(quantas, 'gravou comissao de R$ 0,00').toBe(0)
  })
})

describe('o cadastro do cliente NAO comissiona mais', () => {
  /**
   * O defeito que este item corrige: a comissao nascia em `POST /clients`,
   * sobre `valor_mensal`, antes de qualquer instalacao.
   */
  it('cadastrar cliente com vendedor e valor mensal nao cria comissao', async () => {
    // ─── Por que um usuario PROPRIO, e nao o primeiro da empresa ──────
    //
    // `registrarVenda` acha o vendedor por `sellers.findFirst({ user_id })`, e
    // `sellers.user_id` NAO tem restricao de unicidade. Pegando o primeiro
    // usuario da empresa, este teste disputava o `user_id` com o vendedor que
    // o seed ja cria apontando para ele — o `findFirst` devolvia o do seed, a
    // venda ia para ele, e a busca por `seller_id` do vendedor criado aqui
    // vinha vazia. O teste acusava "a venda deixou de ser registrada" quando o
    // que havia era ambiguidade de atribuicao.
    //
    // Medido em producao em 30/08/2026: ZERO vendedores tem `user_id`
    // preenchido, entao a ambiguidade nao alcanca ninguem hoje. Fica
    // registrada aqui porque no dia em que alguem vincular dois vendedores ao
    // mesmo usuario, a venda vai para quem o banco devolver primeiro.
    const vendedorUser = await prisma.users.create({
      data: {
        tenant_id: BigInt(tenantA), nome: 'USUARIO DO VENDEDOR',
        email: `vendedor.comissao.${Date.now()}@teste.rastor`,
        senha: 'nao-usada', perfil: 'vendedor', status: 'ativo',
        created_at: new Date(), updated_at: new Date(),
      },
      select: { id: true },
    })
    lixo.usuarios.push(vendedorUser.id)

    const s = await prisma.sellers.create({
      data: {
        tenant_id: BigInt(tenantA), nome: 'VENDEDOR DO CADASTRO', comissao: 10,
        user_id: vendedorUser.id, status: 'ativo',
        created_at: new Date(), updated_at: new Date(),
      },
      select: { id: true },
    })
    lixo.vendedores.push(s.id)

    const antes = await prisma.seller_commissions.count({
      where: { tenant_id: BigInt(tenantA), seller_id: s.id },
    })

    const r = await api.post('/api/clients', {
      nome: `CLIENTE COMISSAO ${Date.now()}`,
      vendedor_id: Number(vendedorUser.id),
      valor_mensal: 500,
    })
    expect(r.status, `criar cliente devolveu ${r.status}: ${r.texto.slice(0, 200)}`).toBe(201)
    const clienteCriado = BigInt(r.json.data.id)
    lixo.clientes.push(clienteCriado)

    const depois = await prisma.seller_commissions.count({
      where: { tenant_id: BigInt(tenantA), seller_id: s.id },
    })
    expect(depois, 'o cadastro do cliente ainda lanca comissao').toBe(antes)

    // A VENDA continua sendo registrada: sao dois fatos diferentes.
    const venda = await prisma.seller_sales.findFirst({
      where: { tenant_id: BigInt(tenantA), seller_id: s.id, client_id: clienteCriado },
    })
    expect(venda, 'a venda deixou de ser registrada junto com o cliente').toBeTruthy()

    await prisma.seller_sales.deleteMany({ where: { client_id: clienteCriado } })
    await prisma.client_status_history.deleteMany({ where: { client_id: clienteCriado } })
    await prisma.clients.delete({ where: { id: clienteCriado } })
  })
})
