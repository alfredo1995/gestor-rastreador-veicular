import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'

/**
 * CONVERTER LEAD EM CLIENTE — duas escritas soltas, e um cliente pela metade.
 *
 * ─── O que estava errado, medido em 18/09/2026 ───────────────────────
 *
 * A rota criava o cliente e DEPOIS marcava o lead, sem transacao. Falhando a
 * segunda escrita, o cliente existia e o lead continuava aberto — e converter
 * de novo criava um SEGUNDO cliente para a mesma pessoa, porque a guarda de
 * "ja convertido" depende justamente do `client_id` que a escrita perdida
 * gravaria. Duas linhas para o mesmo negocio, cada uma com o proprio historico
 * de faturas depois.
 *
 * E o cliente nascia PIOR do que pelo cadastro normal, porque a rota repetia
 * um `clients.create` proprio em vez de usar o do modulo de clientes:
 *
 *   - sem `referral_code`, e a pagina PUBLICA `/portal/indique/:code` depende
 *     dele — cliente convertido nunca poderia indicar ninguem;
 *   - sem linha em `client_status_history`, entao o cadastro dele comecava sem
 *     origem;
 *   - sem `seller_sales`, perdendo QUANDO e POR QUEM o negocio foi trazido;
 *   - sem os padroes comerciais da empresa (forma de pagamento, periodicidade).
 *
 * Agora passa por `clients.service.criarNaTransacao`, o mesmo caminho do
 * cadastro, dentro da transacao que tambem marca o lead.
 */

const MARCA = 'CONVERSAO_DE_LEAD'

let api: ApiDeTeste
let tenantId: number
const leadsCriados: bigint[] = []
const clientesCriados: bigint[] = []

async function criarLead(extra: Record<string, unknown> = {}): Promise<bigint> {
  const sufixo = String(Date.now()).slice(-9)
  const lead = await prisma.client_leads.create({
    data: {
      tenant_id: BigInt(tenantId),
      nome: `${MARCA} ${sufixo}`,
      telefone: `1199${sufixo.slice(0, 6)}`,
      email: `lead.${sufixo}@conversao-teste.local`,
      estagio: 'novo',
      status: 'novo',
      valor_estimado: 149.9,
      created_at: new Date(),
      updated_at: new Date(),
      ...extra,
    },
    select: { id: true },
  })
  leadsCriados.push(lead.id)
  return lead.id
}

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantId = await tenantDeTeste()
})

afterAll(async () => {
  // Os filhos antes do pai: `client_status_history` e `seller_sales` apontam
  // para o cliente, e o lead aponta para ele tambem.
  if (clientesCriados.length > 0) {
    await prisma.client_status_history.deleteMany({ where: { client_id: { in: clientesCriados } } })
    await prisma.seller_sales.deleteMany({ where: { client_id: { in: clientesCriados } } })
    // A conversao agora cria o VEICULO do lead junto com o cliente.
    await prisma.vehicles.deleteMany({ where: { client_id: { in: clientesCriados } } })
  }
  if (leadsCriados.length > 0) {
    await prisma.client_leads.deleteMany({ where: { id: { in: leadsCriados } } })
  }
  if (clientesCriados.length > 0) {
    await prisma.clients.deleteMany({ where: { id: { in: clientesCriados } } })
  }
  await api.encerrar()
})

async function converter(leadId: bigint) {
  const r = await api.post(`/api/leads/${Number(leadId)}/convert`, {})
  if (r.status === 201 || r.status === 200) {
    const id = r.json?.data?.client?.id ?? r.json?.data?.client_id
    if (id) clientesCriados.push(BigInt(Number(id)))
  }
  return r
}

describe('conversao de lead em cliente', () => {
  it('o lead vira cliente e fica marcado como ganho, no mesmo commit', async () => {
    const leadId = await criarLead()

    const r = await converter(leadId)
    expect(r.status, r.texto).toBe(201)

    const lead = await prisma.client_leads.findUniqueOrThrow({ where: { id: leadId } })
    expect(lead.estagio).toBe('ganho')
    expect(lead.status).toBe('convertido')
    expect(lead.client_id, 'o lead ficou sem apontar para o cliente').not.toBeNull()
    expect(lead.data_conversao).toBeInstanceOf(Date)
  })

  /**
   * O codigo de indicacao e o que sustenta `/portal/indique/:code`, rota
   * PUBLICA. Cliente sem ele nunca poderia indicar ninguem — e o convertido
   * e justamente quem acabou de comprar.
   */
  it('o cliente nasce com codigo de indicacao', async () => {
    const leadId = await criarLead()
    const r = await converter(leadId)
    expect(r.status, r.texto).toBe(201)

    const lead = await prisma.client_leads.findUniqueOrThrow({ where: { id: leadId } })
    const cliente = await prisma.clients.findUniqueOrThrow({ where: { id: lead.client_id! } })

    expect(cliente.referral_code, 'convertido sem codigo de indicacao').toBeTruthy()
    expect(String(cliente.referral_code).length).toBeGreaterThanOrEqual(6)
  })

  it('o cliente nasce com a linha de historico do cadastro', async () => {
    const leadId = await criarLead()
    await converter(leadId)

    const lead = await prisma.client_leads.findUniqueOrThrow({ where: { id: leadId } })
    const historico = await prisma.client_status_history.findMany({
      where: { client_id: lead.client_id! },
    })

    expect(historico.length, 'convertido sem historico de status').toBeGreaterThanOrEqual(1)
    expect(historico[0]!.status_novo).toBe('ativo')
  })

  it('os dados do lead chegam ao cliente', async () => {
    const leadId = await criarLead()
    await converter(leadId)

    const lead = await prisma.client_leads.findUniqueOrThrow({ where: { id: leadId } })
    const cliente = await prisma.clients.findUniqueOrThrow({ where: { id: lead.client_id! } })

    expect(cliente.nome).toBe(lead.nome)
    expect(cliente.email).toBe(lead.email)
    expect(Number(cliente.valor_mensal)).toBeCloseTo(Number(lead.valor_estimado), 2)
    expect(cliente.status).toBe('ativo')
  })

  /**
   * O LEAD E A PORTA DOS FUNDOS DO CADASTRO.
   *
   * Este lead e criado direto na tabela, de proposito: e assim que ele nasce
   * quando vem do formulario do SITE, que nao passa pela tela do painel e
   * grava o que a pessoa digitou. Ate 28/09/2026 a conversao copiava isso
   * para `clients` como estava, e o mesmo cliente ficava "Maria de Fátima"
   * vindo do funil e "MARIA DE FATIMA" cadastrado a mao — duas grafias que a
   * busca nao junta.
   *
   * A padronizacao e do servidor (`clients.service`), e por isso alcanca
   * tambem esta porta.
   */
  it('lead em caixa mista vira cliente em caixa alta', async () => {
    const sufixo = String(Date.now()).slice(-9)
    const leadId = await criarLead({
      nome: `${MARCA} Maria de Fátima ${sufixo}`,
      cidade: 'São Paulo',
      email: `Maria.${sufixo}@Provedor.COM`,
    })
    await converter(leadId)

    const lead = await prisma.client_leads.findUniqueOrThrow({ where: { id: leadId } })
    const cliente = await prisma.clients.findUniqueOrThrow({ where: { id: lead.client_id! } })

    expect(cliente.nome).toBe(`${MARCA} MARIA DE FATIMA ${sufixo}`)
    expect(cliente.cidade).toBe('SAO PAULO')
    expect(cliente.email).toBe(`maria.${sufixo}@provedor.com`)
  })


  /**
   * O VEICULO DO LEAD CHEGAVA A LUGAR NENHUM.
   *
   * `client_leads` guarda placa, marca, modelo, ano, tipo e cor — a tela do
   * funil pergunta os seis, e o vendedor os preenche na proposta. A conversao
   * copiava nome, documento, telefone, endereco e valor, e DESCARTAVA o
   * veiculo. Nada acusava: "Lead convertido em cliente" tambem era verdade sem
   * a placa, e alguem a digitava de novo depois, noutra tela, olhando o mesmo
   * papel.
   *
   * A placa e a unidade que vira dinheiro — e nela que o rastreador e montado
   * e por ela que a mensalidade e cobrada. Perde-la na conversao e perder o
   * primeiro passo da operacao justamente no momento em que a venda foi ganha.
   */
  it('o veiculo do lead vira veiculo do cliente', async () => {
    const sufixo = String(Date.now()).slice(-4)
    const placa = `ZZL${sufixo}`
    const leadId = await criarLead({
      veiculo_placa: placa,
      veiculo_marca: 'FIAT',
      veiculo_modelo: 'STRADA',
      veiculo_ano: '2023',
      veiculo_tipo: 'CAMINHONETE',
      veiculo_cor: 'BRANCO',
    })

    const r = await converter(leadId)
    expect(r.status, r.texto).toBe(201)

    const lead = await prisma.client_leads.findUniqueOrThrow({ where: { id: leadId } })
    const veiculos = await prisma.vehicles.findMany({ where: { client_id: lead.client_id! } })

    expect(veiculos, 'o lead tinha placa e a conversao nao criou o veiculo').toHaveLength(1)
    expect(veiculos[0]!.placa).toBe(placa)
    expect(veiculos[0]!.marca).toBe('FIAT')
    expect(veiculos[0]!.modelo).toBe('STRADA')
    expect(veiculos[0]!.ano_fabricacao).toBe('2023')
    expect(veiculos[0]!.cor).toBe('BRANCO')
  })

  it('lead sem placa converte igual, e sem veiculo', async () => {
    const leadId = await criarLead()
    const r = await converter(leadId)
    expect(r.status, r.texto).toBe(201)

    const lead = await prisma.client_leads.findUniqueOrThrow({ where: { id: leadId } })
    const veiculos = await prisma.vehicles.findMany({ where: { client_id: lead.client_id! } })
    expect(veiculos, 'nasceu veiculo para lead que nao declarou placa').toHaveLength(0)
  })
  /**
   * A guarda de "ja convertido" existe e depende do `client_id` do lead. Com
   * as duas escritas soltas, ela era exatamente o que se perdia quando a
   * segunda falhava.
   */
  it('converter de novo devolve o MESMO cliente, e nao cria outro', async () => {
    const leadId = await criarLead()
    await converter(leadId)
    const primeiro = await prisma.client_leads.findUniqueOrThrow({ where: { id: leadId } })

    const r2 = await converter(leadId)
    expect(r2.status).toBe(200)

    const depois = await prisma.client_leads.findUniqueOrThrow({ where: { id: leadId } })
    expect(Number(depois.client_id), 'a segunda conversao trocou o cliente')
      .toBe(Number(primeiro.client_id))

    const quantos = await prisma.clients.count({
      where: { tenant_id: BigInt(tenantId), nome: primeiro.nome },
    })
    expect(quantos, 'converter duas vezes criou dois clientes para o mesmo lead').toBe(1)
  })
})
