/**
 * O FLUXO INTEIRO, DE UMA PONTA A OUTRA.
 *
 * ─── Por que esta suite existe ────────────────────────────────────────
 *
 * O sistema tinha teste para cada etapa e nenhum para a CORRENTE. Foi por isso
 * que a vistoria de 26/08/2026 pode concluir, com a suite verde, que "o fluxo
 * e percorrivel a mao; ele nao e percorrivel sozinho": cada peca funcionava, e
 * as transicoes entre elas nao existiam. Um teste por elo nunca acusa um elo
 * FALTANDO — ele so testa os que alguem lembrou de escrever.
 *
 * Aqui se percorre uma venda de verdade, na ordem em que o dono descreveu:
 *
 *   1. cliente e venda ...... cliente cadastrado, placa com PLANO
 *   2. contrato assinado .... gerado, e assinado pela rota PUBLICA
 *   3. OS de instalacao ..... nasce da assinatura, sozinha
 *   4. instalacao/montagem .. rastreador + chip + placa, amarrados a OS
 *   5. ativacao ............. a conclusao da OS grava `ativado_em`
 *   6. faturamento .......... a fatura nasce da ativacao, com pro rata
 *   7. regua ................ a fatura entra na cobranca
 *   8. bloqueio/desbloqueio . suspende por atraso, devolve ao pagar
 *
 * ─── O que ela NAO prova, e por que ───────────────────────────────────
 *
 * As etapas 7 e 8 falam com a plataforma de rastreamento por HTTP. Aqui elas
 * rodam com um bloqueador FALSO, injetado — que e o desenho de
 * `dunning.worker.ts` e `dunning.reativacao.ts` desde sempre. O que se prova e
 * a DECISAO (quem entra na regua, quem e suspenso, quem volta ao pagar); que o
 * PUT chega no Traccar e assunto do adaptador, e tem suite propria.
 */

/**
 * ─── Por que `require-atomic-updates` esta desligado NESTE arquivo ────
 *
 * A regra acusa "possivel condicao de corrida" em `venda.osId = ...` depois de
 * um `await`, porque `venda` e de fora da funcao. Aqui nao ha corrida: o
 * Vitest roda os `it` de um mesmo arquivo em SEQUENCIA, um de cada vez, e
 * `venda` e o bloco de anotacoes que uma etapa deixa para a seguinte — o id do
 * contrato que a assinatura vai usar, o id da OS que a montagem vai amarrar.
 * Nenhum valor gravado depende do valor anterior de `venda`; sao ids novos,
 * vindos da resposta da API.
 *
 * Desligado por arquivo e nao por linha: seriam seis `eslint-disable-next-line`
 * dizendo a mesma coisa, e a setima etapa que alguem acrescentasse nasceria com
 * um erro de lint em vez de um teste. A regra continua valendo no resto do
 * projeto, onde ela ja pegou uma corrida de verdade — ver `conferir-email.ts`
 * na v6.8.5.
 *
 * O dia em que este arquivo usar `describe.concurrent` ou `it.concurrent`, a
 * premissa cai e esta linha precisa sair junto.
 */
/* eslint-disable require-atomic-updates */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { subirApi, tenantDeTeste, type ApiDeTeste } from '../test-support/api.js'
import { prisma } from '../config/database.js'
import { gerarFaturasDoTenant } from '../workers/faturas-recorrentes.js'
import { runWorker } from './dunning/dunning.worker.js'
import { reativarAposPagamento } from './dunning/dunning.reativacao.js'
import { cpfComDigitos } from '../../prisma/documento-ficticio.mjs'

let api: ApiDeTeste
let tenant: number

/** Tudo que a suite criou, para desfazer na ordem inversa das dependencias. */
const lixo = {
  contratos: [] as bigint[],
  modelos: [] as bigint[],
  ordens: [] as bigint[],
  montagens: [] as bigint[],
  faturas: [] as bigint[],
  execucoes: [] as bigint[],
  planoDaPlaca: [] as bigint[],
  veiculos: [] as bigint[],
  dispositivos: [] as bigint[],
  chips: [] as bigint[],
  clientes: [] as bigint[],
  planos: [] as bigint[],
  regras: [] as bigint[],
}

/** Sufixo unico por rodada — a suite roda contra o banco de desenvolvimento. */
const marca = `E2E${Date.now().toString().slice(-8)}`

/** O que cada etapa produziu, para a etapa seguinte usar. */
const venda = {
  clientId: 0,
  vehicleId: 0,
  deviceId: 0,
  chipId: 0,
  planId: 0,
  templateId: 0,
  contractId: 0,
  token: '',
  osId: 0,
  invoiceId: 0,
}

/**
 * O plano vale R$ 300,00 e o mes tem no maximo 31 dias.
 *
 * O numero foi escolhido para que o pro rata seja CONFERIVEL a mao pelo leitor
 * do teste, e nao so pelo `expect`: com 300 reais e um mes de 30 dias, cada
 * dia vale dez.
 */
const VALOR_DO_PLANO = 300

beforeAll(async () => {
  api = await subirApi()
  await api.autenticar()
  tenant = await tenantDeTeste()
}, 60_000)

/**
 * A ORDEM da limpeza e a ordem inversa das dependencias, e ela e DADO.
 *
 * Escrita como uma sequencia de `if`s ela ja passava do limite de
 * complexidade, e o custo real nao era o lint: uma linha nova entrando no
 * lugar errado do meio da lista nao se distingue de uma linha certa. Como
 * tabela, a ordem e a unica coisa que a leitura precisa conferir — e as chaves
 * estrangeiras criadas em 26/08 recusam apagar pai com filho vivo, entao errar
 * a ordem aqui reprova a suite em vez de vazar registro.
 */
const LIMPEZA: Array<[keyof typeof lixo, (ids: bigint[]) => Promise<unknown>]> = [
  ['execucoes', (ids) => prisma.dunning_executions.deleteMany({ where: { id: { in: ids } } })],
  // O PAGAMENTO E FILHO DA FATURA, e sai em dois passos como a regua.
  //
  // Ate 18/09/2026 esta linha apagava so `invoices`, e passava — porque a
  // etapa 8 nunca chegava a gravar pagamento: a reativacao era recusada pela
  // fatura duplicada que o bug do fuso criava. Com o fluxo inteiro
  // funcionando, `payments` passa a existir e apagar a fatura primeiro esbarra
  // em `fk_payments_invoice_id`, reprovando a suite na LIMPEZA, depois de
  // todos os casos terem passado.
  ['faturas', async (ids) => {
    await prisma.payments.deleteMany({ where: { invoice_id: { in: ids } } })
    return prisma.invoices.deleteMany({ where: { id: { in: ids } } })
  }],
  ['montagens', (ids) => prisma.device_assignments.deleteMany({ where: { id: { in: ids } } })],
  ['ordens', (ids) => prisma.service_orders.deleteMany({ where: { id: { in: ids } } })],
  ['contratos', (ids) => prisma.contracts.deleteMany({ where: { id: { in: ids } } })],
  ['modelos', (ids) => prisma.contract_templates.deleteMany({ where: { id: { in: ids } } })],
  ['planoDaPlaca', (ids) => prisma.plan_vehicle.deleteMany({ where: { id: { in: ids } } })],
  ['veiculos', (ids) => prisma.vehicles.deleteMany({ where: { id: { in: ids } } })],
  ['dispositivos', (ids) => prisma.devices.deleteMany({ where: { id: { in: ids } } })],
  ['chips', (ids) => prisma.chips.deleteMany({ where: { id: { in: ids } } })],
  ['planos', (ids) => prisma.plans.deleteMany({ where: { id: { in: ids } } })],
  ['clientes', (ids) => prisma.clients.deleteMany({ where: { id: { in: ids } } })],
  // A regua sai por ultimo e em dois passos: o passo e filho da regra.
  ['regras', async (ids) => {
    await prisma.dunning_steps.deleteMany({ where: { dunning_rule_id: { in: ids } } })
    return prisma.dunning_rules.deleteMany({ where: { id: { in: ids } } })
  }],
]

afterAll(async () => {
  for (const [chave, apagar] of LIMPEZA) {
    const ids = lixo[chave]
    // Sequencial de proposito: a ordem E a garantia. Paralelizar tentaria
    // apagar o pai antes do filho e a chave estrangeira recusaria.
    if (ids.length) await apagar(ids)
  }
  await api.encerrar()
}, 60_000)

describe('etapa 1 — cliente e venda', () => {
  it('cadastra o cliente e a placa', async () => {
    const c = await api.post('/api/clients', {
      nome: `CLIENTE ${marca}`,
      // Um CPF que FECHA A CONTA, e unico por rodada.
      //
      // Era `000` + a marca, que quase nunca fecha o digito verificador. Isso
      // passou meses porque nada validava — e a partir de 31/08/2026 o cadastro
      // recusa. O fixture codificava um estado que o sistema nao deve permitir,
      // e uma VENDA DE VERDADE, que e o que esta suite percorre, tem documento
      // valido. Corrigida a preparacao, e nao a regra.
      cpf_cnpj: cpfComDigitos(`1${marca.slice(-8)}`),
      telefone: '18999990000',
      email: `${marca.toLowerCase()}@exemplo.test`,
      periodicidade: 'mensal',
      status: 'ativo',
    })
    expect(c.status, c.texto).toBe(201)
    venda.clientId = Number(c.json.data.id)
    lixo.clientes.push(BigInt(venda.clientId))

    const v = await api.post('/api/vehicles', {
      placa: `E2E${marca.slice(-4)}`,
      marca: 'FIAT',
      modelo: 'STRADA',
      ano: '2024',
      client_id: venda.clientId,
    })
    expect(v.status, v.texto).toBe(201)
    venda.vehicleId = Number(v.json.data.id)
    lixo.veiculos.push(BigInt(venda.vehicleId))
  })

  it('a placa recebe um PLANO — e era isto que nao existia', async () => {
    // `plan_vehicle` existe desde a v6.2 com ZERO linhas em producao e nenhuma
    // linha de codigo escrevendo nela. O preco morava em `clients.valor_mensal`,
    // digitado a mao, sem relacao com quantas placas estao no ar.
    const p = await api.post('/api/plans', {
      nome: `PLANO ${marca}`,
      valor: VALOR_DO_PLANO,
      periodicidade: 'mensal',
    })
    expect(p.status, p.texto).toBe(201)
    venda.planId = Number(p.json.data.id)
    lixo.planos.push(BigInt(venda.planId))

    const r = await api.put(`/api/vehicles/${venda.vehicleId}`, { plan_id: venda.planId })
    expect(r.status, r.texto).toBe(200)

    const detalhe = await api.get(`/api/vehicles/${venda.vehicleId}`)
    expect(detalhe.json.data.plan_id).toBe(venda.planId)
    expect(Number(detalhe.json.data.plano_valor)).toBe(VALOR_DO_PLANO)

    const linha = await prisma.plan_vehicle.findFirst({
      where: { tenant_id: BigInt(tenant), vehicle_id: BigInt(venda.vehicleId) },
    })
    expect(linha, 'a venda precisa deixar registro em plan_vehicle').not.toBeNull()
    lixo.planoDaPlaca.push(linha!.id)
  })

  it('placa SEM cliente nao aceita plano — o preco e acordado com alguem', async () => {
    const orfa = await api.post('/api/vehicles', { placa: `ORF${marca.slice(-4)}` })
    expect(orfa.status).toBe(201)
    lixo.veiculos.push(BigInt(orfa.json.data.id))

    const r = await api.put(`/api/vehicles/${orfa.json.data.id}`, { plan_id: venda.planId })
    expect(r.status).toBe(422)
    expect(r.json.message).toMatch(/cliente/i)
  })
})

describe('etapa 2 e 3 — o contrato assinado abre a ordem de instalacao', () => {
  it('gera o contrato para o cliente', async () => {
    const modelo = await api.post('/api/contracts', {
      nome: `MODELO ${marca}`,
      referencia: `e2e_${marca}`,
      conteudo: 'Contrato de {cliente_nome}, placa {placa}. Mensalidade R$ {valor_mensal}.',
    })
    expect(modelo.status, modelo.texto).toBe(201)
    venda.templateId = Number(modelo.json.data.id)
    lixo.modelos.push(BigInt(venda.templateId))

    const g = await api.post(`/api/contracts/${venda.templateId}/generate`, { client_id: venda.clientId })
    expect(g.status, g.texto).toBe(200)
    venda.contractId = Number(g.json.data.contract_id)
    venda.token = g.json.data.token
    lixo.contratos.push(BigInt(venda.contractId))

    // O documento e o retrato congelado: as variaveis ja vem substituidas.
    expect(g.json.data.conteudo).toContain(`CLIENTE ${marca}`)
    expect(g.json.data.conteudo).not.toContain('{cliente_nome}')
  })

  it('ASSINAR abre a OS de instalacao sozinho — a Ruptura 2', async () => {
    // Ate 26/08/2026 esta rota gravava o aceite e terminava. O cliente
    // assinava e esperava: a etapa seguinte dependia de alguem lembrar de
    // abrir a ordem a mao.
    const antes = await prisma.service_orders.count({ where: { tenant_id: BigInt(tenant) } })

    const s = await api.post(`/api/contracts/sign/${venda.token}`, {
      nome: `CLIENTE ${marca}`, cpf: '00000000000',
    }, { token: null })
    expect(s.status, s.texto).toBe(200)
    expect(s.json.data.status).toBe('assinado')

    const depois = await prisma.service_orders.count({ where: { tenant_id: BigInt(tenant) } })
    expect(depois, 'assinar precisa abrir UMA ordem').toBe(antes + 1)

    expect(s.json.data.ordem_de_servico.status).toBe('aberta')
    venda.osId = Number(s.json.data.ordem_de_servico.service_order_id)
    lixo.ordens.push(BigInt(venda.osId))
  })

  it('a ordem nasce ligada ao contrato, e do tipo que ATIVA', async () => {
    const os = await prisma.service_orders.findUnique({ where: { id: BigInt(venda.osId) } })
    expect(Number(os!.contract_id), 'sem esta coluna nao ha como saber de onde a OS veio')
      .toBe(venda.contractId)
    // Precisa conter "instala": e assim que `ehInstalacao` reconhece a ordem,
    // e e esse reconhecimento que faz a conclusao exigir montagem e disparar a
    // ativacao comercial. Outro tipo abriria uma ordem que fecha sem ativar.
    expect(String(os!.tipo_servico)).toContain('instala')
    // Uma placa candidata unica entra sozinha.
    expect(Number(os!.vehicle_id)).toBe(venda.vehicleId)
  })
})

describe('etapa 4 e 5 — montagem e ativacao', () => {
  it('nao se conclui a instalacao sem montar o equipamento', async () => {
    const p = await api.get(`/api/service-orders/${venda.osId}/pendencias`)
    expect(p.status, p.texto).toBe(200)
    const chaves = p.json.data.pendencias.map((x: { chave: string }) => x.chave)
    expect(chaves, 'a montagem precisa ser cobrada ANTES de deixar concluir').toContain('montagem')

    const f = await api.post(`/api/service-orders/${venda.osId}/finish`, {})
    expect(f.status, 'concluir sem montagem deixaria a placa sem data de ativacao').toBe(422)
  })

  it('o tecnico monta o conjunto DENTRO da ordem', async () => {
    const d = await api.post('/api/devices', {
      imei: `3579${marca.slice(-8)}00`, modelo: 'GT06N', status: 'estoque',
    })
    expect(d.status, d.texto).toBe(201)
    venda.deviceId = Number(d.json.data.id)
    lixo.dispositivos.push(BigInt(venda.deviceId))

    const c = await api.post('/api/chips', {
      iccid: `8955${marca.slice(-8)}0000000`, numero: `11${marca.slice(-8)}`,
      operadora: 'VIVO', status: 'disponivel',
    })
    expect(c.status, c.texto).toBe(201)
    venda.chipId = Number(c.json.data.id)
    lixo.chips.push(BigInt(venda.chipId))

    const m = await api.post('/api/vehicle-assembly', {
      vehicle_id: venda.vehicleId,
      device_id: venda.deviceId,
      chip_id: venda.chipId,
      data_instalacao: new Date().toISOString().slice(0, 10),
      service_order_id: venda.osId,
    })
    expect(m.status, m.texto).toBe(201)
    lixo.montagens.push(BigInt(m.json.data.id))

    // Ate 26/08/2026 a OS e a montagem NAO SE CONHECIAM, e a ativacao
    // adivinhava o vinculo pelo `vehicle_id`.
    const montagem = await prisma.device_assignments.findUnique({ where: { id: BigInt(m.json.data.id) } })
    expect(Number(montagem!.service_order_id)).toBe(venda.osId)
    expect(montagem!.ativado_em, 'montar NAO ativa — quem ativa e concluir a OS').toBeNull()
  })

  it('CONCLUIR a ordem ativa a placa comercialmente', async () => {
    const f = await api.post(`/api/service-orders/${venda.osId}/finish`, {})
    expect(f.status, f.texto).toBe(200)
    expect(f.json.data.ativacao.status).toBe('ativada')

    const montagem = await prisma.device_assignments.findFirst({
      where: { tenant_id: BigInt(tenant), service_order_id: BigInt(venda.osId) },
    })
    // E a data, e nao um booleano: e dela que saem a primeira fatura (clausula
    // 12.2) e a vigencia do contrato (13.1).
    expect(montagem!.ativado_em).toBeInstanceOf(Date)
  })
})

describe('etapa 6 — a fatura nasce da ativacao, com pro rata', () => {
  it('gera a fatura do cliente que acabou de ser ativado', async () => {
    const r = await gerarFaturasDoTenant(tenant, { manual: true })
    expect(r.geradas, 'o cliente ativado hoje precisa entrar na rodada').toBeGreaterThanOrEqual(1)

    const fatura = await prisma.invoices.findFirst({
      where: { tenant_id: BigInt(tenant), client_id: BigInt(venda.clientId) },
      orderBy: { id: 'desc' },
    })
    expect(fatura, 'ativou e nao foi faturado — o elo 5->6 esta partido').not.toBeNull()
    venda.invoiceId = Number(fatura!.id)
    lixo.faturas.push(fatura!.id)
  })

  it('o valor sai do PLANO da placa, proporcional aos dias desde a ativacao', async () => {
    const fatura = await prisma.invoices.findUnique({ where: { id: BigInt(venda.invoiceId) } })

    // A competencia e o mes civil; a ativacao foi HOJE. O esperado e o plano
    // dividido pelos dias do mes, vezes os dias que faltam para o mes acabar
    // — inclusive hoje. Recalculado aqui, e nao copiado do codigo: um numero
    // fixo obrigaria a mudar o teste todo mes.
    const hoje = new Date()
    const inicio = Date.UTC(hoje.getFullYear(), hoje.getMonth(), 1)
    const fim = Date.UTC(hoje.getFullYear(), hoje.getMonth() + 1, 1)
    const diasDoMes = (fim - inicio) / 86_400_000
    const diasCobrados = (fim - Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate())) / 86_400_000
    const esperado = diasCobrados >= diasDoMes
      ? VALOR_DO_PLANO
      : Math.round((VALOR_DO_PLANO * diasCobrados / diasDoMes) * 100) / 100

    expect(Number(fatura!.valor)).toBe(esperado)
    expect(fatura!.periodo_inicio, 'sem competencia o pro rata nao tem denominador').toBeInstanceOf(Date)
    expect(fatura!.periodo_fim).toBeInstanceOf(Date)
    // A cobranca DIZ que e proporcional: uma primeira fatura menor sem
    // explicacao gera ligacao para o suporte, e a segunda, maior, gera
    // reclamacao de um aumento que nao houve.
    if (esperado !== VALOR_DO_PLANO) {
      expect(String(fatura!.descricao)).toMatch(/proporcional/i)
    }
  })

  it('rodar de novo NAO duplica a fatura da competencia', async () => {
    // A idempotencia esta na consulta, e e o que torna seguro o job diario, o
    // clique manual e um reinicio do container conviverem.
    const antes = await prisma.invoices.count({
      where: { tenant_id: BigInt(tenant), client_id: BigInt(venda.clientId) },
    })
    await gerarFaturasDoTenant(tenant, { manual: true })
    const depois = await prisma.invoices.count({
      where: { tenant_id: BigInt(tenant), client_id: BigInt(venda.clientId) },
    })
    expect(depois).toBe(antes)
  })
})

describe('etapa 7 e 8 — regua, bloqueio e desbloqueio', () => {
  let ruleId = 0n
  let stepBloqueio = 0n

  it('a fatura vencida entra na regua e chega ao passo de bloqueio', async () => {
    // A fatura recem-criada vence no dia do mes configurado. Para exercitar o
    // passo de bloqueio ela e envelhecida aqui: o alvo do teste e a DECISAO da
    // regua, e nao a passagem do tempo.
    //
    // A CRIACAO RECUA JUNTO COM O VENCIMENTO, e isso nao e detalhe.
    //
    // Desde a trava de 09/09/2026 (`fd889b8`) a regua conta o atraso por
    // `GREATEST(vencimento, criacao)`: uma fatura nao pode estar atrasada antes
    // de existir. Envelhecer so o vencimento produz a fatura RETROATIVA —
    // criada hoje, vencida no passado —, que de proposito comeca em D0 e
    // recebe os avisos na ordem, sem nunca saltar para a suspensao. Foi
    // exatamente esse salto que disparou ameaca de suspensao em massa para ~96
    // clientes em 30/08/2026.
    //
    // A fixture da regua (`dunning.module.test.ts`) foi corrigida naquele dia;
    // esta, que codificava o MESMO estado impossivel, passou despercebida. O
    // que ela quer representar e um atraso REAL de 30 dias — e atraso real tem
    // a fatura criada antes de vencer. Corrigida a preparacao, e nao a regra.
    const vencida = new Date()
    vencida.setDate(vencida.getDate() - 30)
    await prisma.invoices.update({
      where: { id: BigInt(venda.invoiceId) },
      data: {
        vencimento: vencida,
        created_at: vencida,
        status: 'pendente',
        // A linha digitavel representa o que `emitir-cobrancas` teria gravado
        // na etapa anterior do fluxo. Sem ela a regua RECUSA a fatura, e com
        // razao: desde 31/08/2026 ela nao cobra o que ninguem consegue pagar
        // (`temComoPagar`). Antes disso a fixture pulava a emissao e mesmo
        // assim chegava ao bloqueio — o teste de ponta a ponta atravessava um
        // buraco do meio do fluxo sem notar.
        linha_digitavel: `LINHA ${marca}`,
      },
    })

    const regra = await prisma.dunning_rules.create({
      data: { tenant_id: BigInt(tenant), nome: `REGUA ${marca}`, ativo: 1, created_at: new Date(), updated_at: new Date() },
    })
    ruleId = regra.id
    lixo.regras.push(ruleId)

    const passo = await prisma.dunning_steps.create({
      data: {
        tenant_id: BigInt(tenant), dunning_rule_id: ruleId, ordem: 1,
        dias_offset: 30, canal: 'sistema', acao: 'bloquear', ativo: 1,
        mensagem: 'suspensao por inadimplencia',
        created_at: new Date(), updated_at: new Date(),
      },
    })
    stepBloqueio = passo.id

    // Bloqueador FALSO: o de verdade fala com o Traccar por HTTP. O worker o
    // recebe por parametro justamente para poder ser exercitado sem rede.
    const suspensos: Array<{ clientId: bigint | null; suspender: boolean }> = []
    const falso = async (
      _t: bigint, clientId: bigint | null, log: (m: string) => void, suspender = true
    ) => {
      suspensos.push({ clientId, suspender })
      log('bloqueador falso')
      return suspender ? 'rastreador_bloqueado' : 'rastreamento_reativado'
    }

    const r = await runWorker(BigInt(tenant), false, falso)

    expect(r.total_invoices_avaliadas, 'a fatura vencida precisa ser vista pela regua')
      .toBeGreaterThanOrEqual(1)
    expect(suspensos.some((s) => Number(s.clientId) === venda.clientId && s.suspender),
      'o passo de bloqueio precisa suspender o dono da fatura').toBe(true)

    const exec = await prisma.dunning_executions.findMany({
      where: { tenant_id: BigInt(tenant), invoice_id: BigInt(venda.invoiceId) },
    })
    lixo.execucoes.push(...exec.map((e) => e.id))
    expect(exec.some((e) => e.status === 'rastreador_bloqueado')).toBe(true)
  })

  it('PAGAR devolve o rastreamento — e nao espera o calendario', async () => {
    // O webhook marcava a fatura como paga e parava ali. O desbloqueio
    // dependia de um passo AGENDADO alcancar o cliente: quem pagava continuava
    // sem ver o proprio veiculo, DEPOIS de a empresa ter recebido.
    const pago = await api.post(`/api/invoices/${venda.invoiceId}/pay`, {
      observacao: 'baixa manual do teste de ponta a ponta',
    })
    expect(pago.status, pago.texto).toBe(200)

    const devolvidos: Array<{ suspender: boolean }> = []
    const falso = async (
      _t: bigint, _c: bigint | null, log: (m: string) => void, suspender = true
    ) => {
      devolvidos.push({ suspender })
      log('bloqueador falso')
      return suspender ? 'rastreador_bloqueado' : 'rastreamento_reativado'
    }

    const r = await reativarAposPagamento(BigInt(tenant), BigInt(venda.invoiceId), falso)

    expect(r.status).toBe('rastreamento_reativado')
    expect(devolvidos, 'reativar e chamar o bloqueador com suspender=false')
      .toEqual([{ suspender: false }])

    const exec = await prisma.dunning_executions.findMany({
      where: { tenant_id: BigInt(tenant), invoice_id: BigInt(venda.invoiceId) },
    })
    lixo.execucoes.push(...exec.map((e) => e.id))
    expect(exec.some((e) => e.status === 'rastreamento_reativado')).toBe(true)
  })

  it('nao reativa quem NUNCA foi bloqueado', async () => {
    // Sem esta guarda, cada pagamento faria uma chamada HTTP por veiculo do
    // cliente para reativar quem nunca foi suspenso — quarenta, numa frota.
    const outra = await prisma.invoices.create({
      data: {
        tenant_id: BigInt(tenant), client_id: BigInt(venda.clientId),
        valor: 10, status: 'pago', vencimento: new Date(),
        created_at: new Date(), updated_at: new Date(),
      },
    })
    lixo.faturas.push(outra.id)

    let chamou = false
    const falso = async () => { chamou = true; return 'rastreamento_reativado' }

    const r = await reativarAposPagamento(BigInt(tenant), outra.id, falso)

    expect(chamou, 'pagamento de quem nao estava suspenso nao pode escrever na plataforma').toBe(false)
    expect(r.status).not.toBe('rastreamento_reativado')
    expect(stepBloqueio).toBeTruthy()
  })
})
