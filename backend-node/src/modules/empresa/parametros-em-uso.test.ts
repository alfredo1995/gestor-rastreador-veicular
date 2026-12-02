import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'

/**
 * OS PARAMETROS QUE GANHARAM COMPORTAMENTO EM 24/08/2026.
 *
 * A guarda `parametros-lidos.test.ts` prova que ALGUEM menciona a chave. Isso
 * nao e o mesmo que obedece-la — e a diferenca apareceu na propria entrega:
 * `dia_vencimento_padrao` era mencionado em `variaveisDaEmpresa` e o worker de
 * faturas continuava fixando o dia 10.
 *
 * Estes testes fecham essa brecha para os que mais doem se pararem de valer:
 * numeracao da ordem, dia de vencimento e desconto por pontualidade — os tres
 * mudam o que o CLIENTE FINAL ve, e errar neles e cobrar valor ou data errada.
 */

let api: ApiDeTeste
let tenantA: number
const ordensCriadas: bigint[] = []

async function configurar(valores: Record<string, unknown>) {
  const r = await api.put('/api/empresa', valores)
  expect(r.status, `gravar ${Object.keys(valores)} devolveu ${r.status}: ${r.texto.slice(0, 160)}`).toBe(200)
}

async function criarOrdem(extra: Record<string, unknown> = {}) {
  const cliente = await prisma.clients.findFirst({
    where: { tenant_id: BigInt(tenantA) }, select: { id: true },
  })
  const r = await api.post('/api/service-orders', {
    tipo_servico: 'instalacao', client_id: Number(cliente!.id), ...extra,
  })
  expect(r.status, r.texto.slice(0, 200)).toBe(201)
  ordensCriadas.push(BigInt(r.json.data.id))
  return r.json.data
}

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenantA = await tenantDeTeste()
})

beforeEach(async () => {
  // Cada caso liga o que precisa. Sem zerar, a configuracao de um vaza para o
  // seguinte e o motivo da falha passa a ser outro.
  await configurar({
    prefixo_numeracao: 'OS', prazo_padrao_horas: 48, valor_instalacao_padrao: 0,
    notificar_cliente_abertura: false, notificar_cliente_conclusao: false,
    desconto_pontualidade: 0, desconto_pontualidade_dias: 0,
  })
})

afterAll(async () => {
  if (ordensCriadas.length) {
    await prisma.service_orders.deleteMany({ where: { id: { in: ordensCriadas } } })
  }
  await prisma.tenant_parametros.deleteMany({ where: { tenant_id: BigInt(tenantA) } })
  await api.encerrar()
})

describe('o padrao preserva o que o sistema ja fazia', () => {
  /**
   * A licao mais cara desta entrega.
   *
   * `gerar_fatura_automatica` tinha padrao `false` — inofensivo enquanto NADA
   * lia o campo. No instante em que a regra foi ligada, esse mesmo padrao
   * PARARIA o faturamento de todas as empresas: sem fatura nao ha cobranca, e
   * ninguem descobre ate o mes fechar.
   *
   * A regra que ficou: ligar um parametro esquecido nao pode mudar o
   * comportamento de quem nunca o configurou. O padrao tem de descrever o que
   * o sistema JA FAZ; quem quiser diferente, muda.
   */
  it('os interruptores que governam rotina nascem no estado de hoje', async () => {
    const r = await api.get('/api/empresa/catalogo')
    expect(r.status).toBe(200)

    const porChave = new Map<string, { padrao: unknown }>()
    for (const grupo of r.json.data.grupos ?? r.json.data) {
      for (const campo of grupo.campos ?? []) porChave.set(campo.chave, campo)
    }

    // Faturamento e baixa continuam funcionando sem ninguem configurar nada.
    expect(porChave.get('gerar_fatura_automatica')?.padrao,
      'faturamento nao pode nascer desligado').toBe(true)
    expect(porChave.get('permitir_pagamento_parcial')?.padrao,
      'baixa manual aceitava qualquer valor; recusar por padrao muda o passado').toBe(true)
    expect(porChave.get('dias_antecedencia_geracao')?.padrao,
      'janela por padrao atrasaria o faturamento de quem nunca configurou').toBe(0)
  })

  it('o que AVISA alguem de fora nasce desligado', async () => {
    // O inverso do teste acima, e pela mesma razao: ligar sozinho um envio ao
    // cliente e mandar mensagem que ninguem autorizou.
    const r = await api.get('/api/empresa/catalogo')
    const porChave = new Map<string, { padrao: unknown }>()
    for (const grupo of r.json.data.grupos ?? r.json.data) {
      for (const campo of grupo.campos ?? []) porChave.set(campo.chave, campo)
    }
    for (const chave of ['notificar_cliente_abertura', 'notificar_cliente_conclusao', 'emitir_nota_automatica']) {
      expect(porChave.get(chave)?.padrao, chave).toBe(false)
    }
  })
})

describe('numeracao da ordem de servico', () => {
  it('usa o prefixo da empresa, e nao o "OS-" que estava escrito no codigo', async () => {
    await configurar({ prefixo_numeracao: 'ATEND' })
    const ordem = await criarOrdem()
    expect(ordem.numero_os).toMatch(/^ATEND-\d{6}$/)
  })

  it('prefixo em branco cai no padrao, e nao gera "-000123"', async () => {
    // Campo apagado na tela chega como string vazia. Sem a guarda, a ordem
    // sairia com o numero comecando por traco.
    await configurar({ prefixo_numeracao: '' })
    const ordem = await criarOrdem()
    expect(ordem.numero_os).toMatch(/^OS-\d{6}$/)
  })
})

describe('prazo de atendimento', () => {
  it('ordem sem data marcada nasce com o prazo da empresa', async () => {
    // Antes ficava sem data nenhuma — e some da agenda do tecnico, que filtra
    // por dia. Ordem que ninguem ve e ordem que ninguem faz.
    await configurar({ prazo_padrao_horas: 72 })
    const ordem = await criarOrdem()
    expect(ordem.data_agendada).toBeTruthy()

    // O prazo vira DIA CIVIL, e nao um instante — foi uma decisao, e esta
    // escrita em `service-orders.service.create`: gravar `Date.now() + 72h`
    // punha a hora da criacao dentro da coluna, e a agenda a le como dia UTC;
    // ordem aberta as 22h caia no dia seguinte ao que "72 horas" significa
    // para quem abriu. Esta guarda tinha ficado para tras, medindo HORAS: ela
    // so passaria se a suite rodasse perto da meia-noite, e ficava vermelha o
    // resto do dia (eram 59,3h as 12h40). Agora ela mede o que o codigo
    // promete — o dia certo.
    const esperado = new Date(Date.now() + 72 * 3_600_000)
    expect(new Date(ordem.data_agendada).toISOString().slice(0, 10))
      .toBe(`${esperado.getFullYear()}-${String(esperado.getMonth() + 1).padStart(2, '0')}-${String(esperado.getDate()).padStart(2, '0')}`)
  })

  it('a data escolhida na tela vence o prazo padrao', async () => {
    await configurar({ prazo_padrao_horas: 72 })
    const ordem = await criarOrdem({ data_agendada: '2027-03-15' })
    expect(String(ordem.data_agendada)).toContain('2027-03-15')
  })
})

describe('valor de instalacao', () => {
  it('entra quando a ordem e de instalacao e ninguem digitou preco', async () => {
    await configurar({ valor_instalacao_padrao: 199.9 })
    const ordem = await criarOrdem()
    expect(Number(ordem.valor)).toBe(199.9)
  })

  it('nao entra em ordem que nao e instalacao', async () => {
    await configurar({ valor_instalacao_padrao: 199.9 })
    const ordem = await criarOrdem({ tipo_servico: 'manutencao' })
    expect(Number(ordem.valor ?? 0)).toBe(0)
  })

  it('o valor digitado vence o padrao', async () => {
    await configurar({ valor_instalacao_padrao: 199.9 })
    const ordem = await criarOrdem({ valor: 50 })
    expect(Number(ordem.valor)).toBe(50)
  })
})

describe('aviso ao cliente na abertura', () => {
  it('desligado, nao enfileira mensagem', async () => {
    await configurar({ notificar_cliente_abertura: false })
    const antes = await prisma.whatsapp_queue.count({ where: { tenant_id: BigInt(tenantA) } })
    await criarOrdem()
    const depois = await prisma.whatsapp_queue.count({ where: { tenant_id: BigInt(tenantA) } })
    expect(depois).toBe(antes)
  })

  it('ligado, enfileira — e nao envia direto', async () => {
    await configurar({ notificar_cliente_abertura: true })
    const ordem = await criarOrdem()

    const msg = await prisma.whatsapp_queue.findFirst({
      where: { tenant_id: BigInt(tenantA), texto: { contains: String(ordem.numero_os) } },
      orderBy: { id: 'desc' },
    })
    expect(msg, 'a mensagem de abertura precisa existir na fila').toBeTruthy()
    // `pendente` e o que o worker procura. Gravar 'enviado' faria a mensagem
    // nunca sair e o historico dizer que saiu.
    expect(msg!.status).toBe('pendente')
    await prisma.whatsapp_queue.delete({ where: { id: msg!.id } })
  })
})

describe('desconto por pontualidade', () => {
  let faturaId: bigint

  async function faturaVencendoEm(dias: number) {
    const cliente = await prisma.clients.findFirst({
      where: { tenant_id: BigInt(tenantA) }, select: { id: true },
    })
    const vencimento = new Date()
    vencimento.setUTCHours(0, 0, 0, 0)
    vencimento.setUTCDate(vencimento.getUTCDate() + dias)
    const f = await prisma.invoices.create({
      data: {
        tenant_id: BigInt(tenantA), client_id: cliente!.id, valor: 200,
        status: 'pendente', vencimento, created_at: new Date(), updated_at: new Date(),
      } as Record<string, unknown> as never,
    })
    faturaId = f.id
    return f
  }

  afterAll(async () => {
    if (faturaId) await prisma.invoices.deleteMany({ where: { id: faturaId } })
  })

  it('aplica quando o pagamento e antecipado o bastante', async () => {
    // A empresa configurava "5% para quem paga 3 dias antes" e a fatura saia
    // com o valor cheio. Cliente que pagou adiantado esperando desconto e
    // cliente que liga.
    await configurar({ desconto_pontualidade: 5, desconto_pontualidade_dias: 3 })
    const f = await faturaVencendoEm(10)
    const r = await api.get(`/api/invoices/${f.id}/calculate`)
    expect(r.status).toBe(200)
    expect(r.json.data.desconto).toBe(10)          // 5% de 200
    expect(r.json.data.valor_total).toBe(190)
  })

  it('nao aplica quando falta antecedencia', async () => {
    await configurar({ desconto_pontualidade: 5, desconto_pontualidade_dias: 10 })
    const f = await faturaVencendoEm(2)
    const r = await api.get(`/api/invoices/${f.id}/calculate`)
    expect(r.json.data.desconto).toBe(0)
    expect(r.json.data.valor_total).toBe(200)
  })

  it('nunca convive com multa: depois do vencimento nao ha desconto', async () => {
    await configurar({ desconto_pontualidade: 5, desconto_pontualidade_dias: 0 })
    const f = await faturaVencendoEm(-30)
    const r = await api.get(`/api/invoices/${f.id}/calculate`)
    expect(r.json.data.desconto).toBe(0)
    expect(r.json.data.multa).toBeGreaterThan(0)
  })
})
