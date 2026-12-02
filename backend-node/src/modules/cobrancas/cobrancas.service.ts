/**
 * O ciclo da cobranca, do lado do RASTOR.
 *
 * Emitir, enviar, consultar, cancelar, parcelar em carne, assinar e dar baixa.
 * Nada aqui sabe QUAL gateway esta ativo: tudo passa por `GatewayDeCobranca`
 * (services/billing/porta.ts), e quem resolve qual e o adaptador e o registro.
 *
 * A regra que organiza o arquivo: este modulo cuida do que e do RASTOR —
 * fatura, cliente, pagamento, auditoria. O que e do gateway — nome de campo,
 * formato de data, vocabulario de status — para no adaptador.
 */

import { parametros } from '../empresa/empresa.parametros.js'
import { randomUUID } from 'node:crypto'
import { prisma } from '../../config/database.js'
import { errors } from '../../core/response.js'
import { logger } from '../../utils/logger.js'
import { gatewayDaEmpresa, type GatewayDaEmpresa } from '../../services/billing/registro.js'
import {
  type CobrancaNoGateway, type MeioDePagamento, type Pagador, type StatusDeCobranca,
} from '../../services/billing/porta.js'
import { enviarCobranca, type ResultadoDoEnvio } from '../../services/billing/envio-da-cobranca.js'
import { registrarAto } from '../../observabilidade/atos.js'
import { reativarAposPagamento } from '../dunning/dunning.reativacao.js'
import { aplicarEstadoDoGateway } from './baixa-pelo-gateway.js'
import { emitirNotaSeAutomatico } from './nota-automatica.js'

// ────────────────────────────────────────────────────────────
// Qual gateway esta ativo
// ────────────────────────────────────────────────────────────

/**
 * O gateway escolhido pela empresa.
 *
 * A escolha vive em `tenants.integ_billing_tipo` — a mesma coluna que a tela
 * de Integracoes ja usa. Nao foi criada outra: duas colunas dizendo qual
 * gateway esta ativo divergiriam no dia em que alguem editasse uma so.
 */
export async function gatewayDoTenant(tenantId: bigint): Promise<GatewayDaEmpresa> {
  const t = await prisma.tenants.findUnique({
    where: { id: tenantId },
    select: { integ_billing_tipo: true },
  })
  return gatewayDaEmpresa(tenantId, t?.integ_billing_tipo ?? null)
}

/** Igual, mas lanca 422 com a mensagem certa — para uso nas rotas. */
async function exigirGateway(tenantId: bigint) {
  const r = await gatewayDoTenant(tenantId)
  if (!r.gateway) throw errors.unprocessable(r.mensagem ?? 'Gateway de pagamento indisponível.', {
    gateway: [r.motivo ?? 'indisponivel'],
  })
  return r.gateway
}

// ────────────────────────────────────────────────────────────
// Dados do pagador
// ────────────────────────────────────────────────────────────

async function pagadorDoCliente(tenantId: bigint, clientId: bigint): Promise<Pagador> {
  const c = await prisma.clients.findFirst({
    where: { id: clientId, tenant_id: tenantId },
    select: {
      nome: true, cpf_cnpj: true, email: true, telefone: true, whatsapp: true,
      cep: true, endereco: true, numero_endereco: true, bairro: true, cidade: true, estado: true,
    },
  })
  if (!c) throw errors.notFound('Cliente não encontrado.')
  return {
    nome: c.nome,
    documento: c.cpf_cnpj,
    email: c.email,
    // WhatsApp na frente: e o numero que o cliente de fato usa, e o fixo
    // costuma estar desatualizado no cadastro.
    telefone: c.whatsapp || c.telefone,
    cep: c.cep, endereco: c.endereco, numero: c.numero_endereco,
    bairro: c.bairro, cidade: c.cidade, uf: c.estado,
  }
}

/**
 * Id do pagador NO gateway, reaproveitando o que ja foi gravado.
 *
 * `clients.provider_customer_id` guarda o id. Sem reaproveitar, cada cobranca
 * criaria um cadastro novo la e o historico do cliente ficaria repartido entre
 * duplicatas.
 */
async function garantirPagador(
  gateway: Awaited<ReturnType<typeof exigirGateway>>,
  tenantId: bigint,
  clientId: bigint
): Promise<string> {
  const cliente = await prisma.clients.findFirst({
    where: { id: clientId, tenant_id: tenantId },
    select: { provider_customer_id: true },
  })
  if (cliente?.provider_customer_id) return cliente.provider_customer_id

  const pagador = await pagadorDoCliente(tenantId, clientId)
  const r = await gateway.garantirPagador(pagador)
  if (!r.ok) throw errors.unprocessable(r.erro)

  await prisma.clients.update({
    where: { id: clientId },
    data: { provider_customer_id: r.dados, updated_at: new Date() },
  })
  return r.dados
}

// ────────────────────────────────────────────────────────────
// Emissao
// ────────────────────────────────────────────────────────────

export interface ResultadoDaEmissao {
  invoice_id: number
  charge_id: string
  status: StatusDeCobranca
  meio: MeioDePagamento
  link_pagamento: string | null
  link_boleto: string | null
  linha_digitavel: string | null
  pix_copia_cola: string | null
  pix_qrcode_imagem: string | null
  envio: ResultadoDoEnvio | null
}

/**
 * Emite (ou reemite) a cobranca de uma fatura e AVISA o cliente.
 *
 * O envio acontece depois de gravar: se ele falhar, a cobranca continua
 * existindo, com link e pagavel. O contrario — desfazer a cobranca porque o
 * SMTP caiu — deixaria uma cobranca orfa no gateway e a empresa sem nada.
 */
/**
 * A fatura que pode receber cobranca, ou o motivo de nao poder.
 *
 * As quatro recusas sao diferentes e precisam de mensagens diferentes: sem
 * cliente nao ha quem cobrar, paga nao se cobra de novo, cancelada precisa ser
 * reaberta antes, e inexistente e 404.
 */
async function faturaEmitivel(tenantId: bigint, invoiceId: bigint) {
  const invoice = await prisma.invoices.findFirst({
    where: { id: invoiceId, tenant_id: tenantId },
    select: { id: true, client_id: true, valor: true, vencimento: true, status: true },
  })
  if (!invoice) throw errors.notFound('Fatura não encontrada.')
  if (!invoice.client_id) throw errors.unprocessable('Fatura sem cliente — não ha quem cobrar.')
  if (invoice.status === 'pago') throw errors.unprocessable('Fatura já paga.')
  if (invoice.status === 'cancelado') throw errors.unprocessable('Fatura cancelada.')

  // O `client_id` foi conferido acima, mas o TypeScript perde essa garantia ao
  // cruzar a fronteira da funcao. O tipo de retorno carrega a checagem junto.
  return invoice as typeof invoice & { client_id: bigint }
}

export async function emitir(
  tenantId: bigint,
  invoiceId: bigint,
  opcoes: { meio?: MeioDePagamento; descricao?: string; enviar?: boolean } = {}
): Promise<ResultadoDaEmissao> {
  const gateway = await exigirGateway(tenantId)

  const invoice = await faturaEmitivel(tenantId, invoiceId)
  const meio = opcoes.meio ?? 'indefinido'
  const pagadorId = await garantirPagador(gateway, tenantId, invoice.client_id)

  const r = await gateway.criarCobranca({
    valor: Number(invoice.valor),
    vencimento: invoice.vencimento ?? new Date(),
    descricao: opcoes.descricao ?? `Fatura #${invoice.id} — rastreamento veicular`,
    referenciaExterna: String(invoice.id),
    meio,
    pagador: await pagadorDoCliente(tenantId, invoice.client_id),
  }, pagadorId)

  if (!r.ok) throw errors.unprocessable(r.erro)

  await gravarCobrancaNaFatura(invoiceId, gateway.chave, pagadorId, r.dados)

  const envio = opcoes.enviar === false
    ? null
    : await avisarCliente(tenantId, invoiceId, r.dados)

  /**
   * ─── Por que o registro fica AQUI, e nao no worker ──────────────────
   * Esta funcao e o unico funil da emissao: a rodada diaria passa por ela e o
   * botao da tela tambem. Registrar no worker deixaria de fora a emissao
   * feita a mao — e registrar nos dois produziria linha dobrada quando o
   * worker chamasse.
   *
   * Quem ordenou sai do contexto de sessao (ver `observabilidade/atos.ts`),
   * que e o que separa "uma pessoa clicou" de "o agendador decidiu" sem
   * obrigar esta assinatura a carregar mais um parametro.
   */
  await registrarAto({
    tenantId,
    ato: 'cobranca_emitida',
    entidade: 'invoices',
    registroId: invoiceId,
    clienteId: invoice.client_id,
    valor: Number(invoice.valor),
    // `ok` e sobre O ATO: a cobranca existe no gateway. Se o cliente foi ou
    // nao avisado esta no resumo — sao duas perguntas, e junta-las esconderia
    // a cobranca que saiu e nao alcancou ninguem.
    ok: true,
    resumo: resumoDoEnvio(envio),
    porConta: 'emissao-das-recorrentes',
  })

  return respostaDaEmissao(invoiceId, r.dados, envio)
}

/**
 * Como o ato descreve o alcance ao cliente — por CANAL, nunca por destino.
 *
 * A regra do livro-razao e apontar sem copiar: "e-mail + whatsapp" responde a
 * pergunta que se faz depois ("o cliente chegou a ser avisado?") sem por
 * endereco de ninguem numa tabela que a eliminacao de titular nao alcanca.
 */
function resumoDoEnvio(envio: ResultadoDoEnvio | null): string {
  if (!envio) return 'cobranca criada sem aviso (envio desligado nesta chamada)'
  const canais = envio.enviados.filter((e) => e.enviado).map((e) => e.canal)
  // A cobranca existe e pode ser paga; o cliente e que nao ficou sabendo. E o
  // caso que merece aparecer inteiro no resumo diario.
  if (!canais.length) return 'cobranca criada, cliente NAO avisado por nenhum canal'
  return `cliente avisado por ${canais.join(' + ')}`
}

/** O que a tela recebe. Separado porque sao dez campos derivados de um objeto. */
function respostaDaEmissao(
  invoiceId: bigint,
  c: CobrancaNoGateway,
  envio: ResultadoDoEnvio | null
): ResultadoDaEmissao {
  return {
    invoice_id: Number(invoiceId),
    charge_id: c.id,
    status: c.status,
    meio: c.meio,
    link_pagamento: c.linkPagamento,
    link_boleto: c.linkBoleto,
    linha_digitavel: c.linhaDigitavel,
    pix_copia_cola: c.pix?.copiaECola ?? null,
    pix_qrcode_imagem: c.pix?.qrcodeBase64 ?? null,
    envio,
  }
}

async function gravarCobrancaNaFatura(
  invoiceId: bigint,
  provider: string,
  pagadorId: string,
  c: CobrancaNoGateway
): Promise<void> {
  await prisma.invoices.update({
    where: { id: invoiceId },
    data: {
      provider,
      provider_id: c.id,
      // Vazio nao apaga o que ja existe. `sincronizar` chama esta funcao sem
      // ter ido buscar o pagador — ela so consulta a cobranca —, e gravar ''
      // ali cortaria o vinculo da fatura com o cliente no gateway.
      ...(pagadorId ? { provider_customer_id: pagadorId } : {}),
      meio_pagamento: c.meio,
      ...camposDoMeioDePagamento(c),
      updated_at: new Date(),
    },
  })
}

/**
 * Os campos de COMO PAGAR, so os que o gateway devolveu.
 *
 * Cada um e condicional de proposito: reemitir por PIX nao pode APAGAR o link
 * do boleto que a fatura ja tinha, e sincronizar uma cobranca antiga nao pode
 * zerar o que ela ja tem so porque o gateway nao repetiu tudo.
 *
 * Exportada porque `conferir-cobrancas` preenche o que faltou usando ESTA
 * funcao. Uma segunda copia divergiria no primeiro campo novo — e o campo que
 * faltasse na copia seria justamente o que o cliente precisa para pagar.
 */
export function camposDoMeioDePagamento(c: CobrancaNoGateway): Record<string, unknown> {
  return {
    ...(c.linkBoleto ? { link_boleto: c.linkBoleto } : {}),
    ...(c.linkPagamento ? { pdf: c.linkPagamento } : {}),
    ...(c.linhaDigitavel ? { linha_digitavel: c.linhaDigitavel } : {}),
    ...(c.pix?.copiaECola ? { qr_code: c.pix.copiaECola } : {}),
    ...(c.pix?.qrcodeBase64 ? { pix_qrcode_imagem: c.pix.qrcodeBase64 } : {}),
    ...(c.pix?.expiraEm ? { pix_expira_em: new Date(c.pix.expiraEm) } : {}),
  }
}

/** O nome que o cliente reconhece: o fantasia, e so entao a razao social. */
function nomeDaEmpresa(e: { nome_fantasia: string | null; empresa_nome: string } | null): string {
  return e?.nome_fantasia || e?.empresa_nome || 'RASTOR'
}

async function avisarCliente(
  tenantId: bigint,
  invoiceId: bigint,
  c: CobrancaNoGateway
): Promise<ResultadoDoEnvio | null> {
  const inv = await prisma.invoices.findUnique({
    where: { id: invoiceId },
    select: { valor: true, vencimento: true, client_id: true },
  })
  if (!inv?.client_id) return null

  const [cliente, empresa] = await Promise.all([
    prisma.clients.findUnique({
      where: { id: inv.client_id },
      select: { nome: true, email: true, telefone: true, whatsapp: true },
    }),
    prisma.tenants.findUnique({
      where: { id: tenantId },
      select: { nome_fantasia: true, empresa_nome: true },
    }),
  ])
  if (!cliente) return null

  return enviarCobranca({
    tenantId,
    invoiceId,
    clienteNome: cliente.nome,
    clienteEmail: cliente.email,
    // WhatsApp na frente: e o numero que o cliente de fato usa.
    clienteTelefone: cliente.whatsapp || cliente.telefone,
    valor: Number(inv.valor),
    vencimento: inv.vencimento,
    linkPagamento: c.linkPagamento,
    linhaDigitavel: c.linhaDigitavel,
    pixCopiaECola: c.pix?.copiaECola ?? null,
    empresaNome: nomeDaEmpresa(empresa),
  })
}

// ────────────────────────────────────────────────────────────
// Consulta e cancelamento
// ────────────────────────────────────────────────────────────

/**
 * Confere no gateway o status de uma cobranca e atualiza a fatura.
 *
 * Existe porque webhook se perde: entrega falha, o endpoint estava fora do ar,
 * o token estava errado. O webhook e o caminho rapido; esta consulta e a rede
 * de seguranca — e ela e que permite dizer "conferido agora" em vez de
 * "esperamos que tenha chegado".
 */
export async function sincronizar(tenantId: bigint, invoiceId: bigint) {
  const gateway = await exigirGateway(tenantId)

  const invoice = await prisma.invoices.findFirst({
    where: { id: invoiceId, tenant_id: tenantId },
    select: {
      id: true, provider_id: true, status: true, provider_customer_id: true,
      valor: true, provider: true, client_id: true,
    },
  })
  if (!invoice) throw errors.notFound('Fatura não encontrada.')
  if (!invoice.provider_id) throw errors.unprocessable('Fatura sem cobrança emitida.')

  const r = await gateway.consultarCobranca(invoice.provider_id)
  if (!r.ok) throw errors.unprocessable(r.erro)

  // ─── O MEIO DE PAGAMENTO TAMBEM VOLTA, e nao so o status ────────────
  //
  // Ate 30/08/2026 esta funcao lia a resposta do gateway — que traz PIX, linha
  // digitavel e links — e usava SO o status. O resto era descartado.
  //
  // O caso que isso deixava sem saida: cobranca emitida numa janela em que a
  // conta ainda nao tinha chave PIX nasce sem PIX, e **nada jamais a
  // preencheria**. O cliente abriria o portal e nao encontraria como pagar,
  // para sempre, mesmo depois de a conta ser aprovada. Aconteceu neste mesmo
  // dia: 3 cobrancas emitidas minutos antes de a chave existir.
  //
  // `gravarCobrancaNaFatura` so sobrescreve o que o gateway DEVOLVEU, entao
  // sincronizar nao apaga o boleto de quem ja tinha.
  await gravarCobrancaNaFatura(invoiceId, gateway.chave, invoice.provider_customer_id ?? '', r.dados)

  // A baixa e a mesma do webhook e da conferencia diaria: status traduzido,
  // data do gateway, `payments` e reativacao. Ate 17/09/2026 este botao so
  // trocava o status — a fatura ficava paga sem pagamento registrado, sem data
  // e com o cliente suspenso. A duplicata que o comentario antigo temia nao
  // acontece: ver `baixa-pelo-gateway.ts`.
  const { mudou, de, para } = await aplicarEstadoDoGateway(
    tenantId,
    invoice,
    invoice.provider ?? gateway.chave,
    {
      chargeId: invoice.provider_id,
      status: r.dados.status,
      valorPago: r.dados.status === 'pago' ? r.dados.valor : null,
      pagoEm: r.dados.pagoEm,
    }
  )
  if (mudou) {
    logger.info(
      { evento: 'cobranca_sincronizada', invoice_id: Number(invoiceId), de, para },
      'status da cobranca atualizado por consulta ao gateway'
    )
  }

  return { invoice_id: Number(invoiceId), status: para, mudou }
}

export async function cancelar(tenantId: bigint, invoiceId: bigint) {
  const gateway = await exigirGateway(tenantId)
  const invoice = await prisma.invoices.findFirst({
    where: { id: invoiceId, tenant_id: tenantId },
    // `client_id` e `valor` entram so para o livro-razao poder dizer de quem
    // era a cobranca desfeita. Em 01/09/2026 foram 32 cancelamentos em
    // sequencia, e reconstruir quais tinham sido exigiu ler o gateway.
    select: { id: true, provider_id: true, client_id: true, valor: true },
  })
  if (!invoice) throw errors.notFound('Fatura não encontrada.')
  if (!invoice.provider_id) throw errors.unprocessable('Fatura sem cobrança emitida.')

  const r = await gateway.cancelarCobranca(invoice.provider_id)
  if (!r.ok) throw errors.unprocessable(r.erro)

  await prisma.invoices.update({
    where: { id: invoiceId },
    data: {
      status: 'cancelado',
      // Os dados de pagamento saem: link de cobranca cancelada que continua
      // aberto e o cliente pagando o que ninguem mais espera receber.
      provider_id: null, link_boleto: null, qr_code: null,
      pix_qrcode_imagem: null, linha_digitavel: null,
      updated_at: new Date(),
    },
  })
  await registrarAto({
    tenantId,
    ato: 'cobranca_cancelada',
    entidade: 'invoices',
    registroId: invoiceId,
    clienteId: invoice.client_id,
    valor: Number(invoice.valor),
    ok: true,
    resumo: 'link, PIX e linha digitavel apagados',
    // Cancelamento em massa hoje so acontece por gente na tela; o fallback
    // existe para o dia em que um worker desfizer sozinho.
    porConta: 'cancelamento',
  })

  return { invoice_id: Number(invoiceId), cancelada: true }
}

// ────────────────────────────────────────────────────────────
// Carne
// ────────────────────────────────────────────────────────────

export interface PedidoDeCarne {
  clientId: bigint
  valorTotal: number
  parcelas: number
  primeiroVencimento: Date
  descricao: string
  meio: MeioDePagamento
}

/**
 * Cria um carne: N faturas com vencimento mensal, todas do mesmo grupo.
 *
 * As faturas nascem no RASTOR ANTES de ir ao gateway. Se o gateway falhar no
 * meio, as parcelas ficam registradas e podem ser emitidas depois — o
 * contrario deixaria cobrancas no gateway sem fatura correspondente aqui, e
 * ninguem saberia de onde vieram.
 *
 * A primeira parcela e emitida e enviada; as demais ficam pendentes, para a
 * geracao de faturas recorrentes ou a emissao manual cuidar delas no mes.
 * Emitir doze boletos de uma vez enche a caixa do cliente e cria doze
 * cobrancas vivas no gateway.
 */
/**
 * As N faturas do carne, com vencimento mensal.
 *
 * Criadas ANTES de ir ao gateway: se ele falhar, as parcelas ficam registradas
 * e podem ser emitidas depois. O contrario deixaria cobrancas no gateway sem
 * fatura correspondente aqui, e ninguem saberia de onde vieram.
 */
async function criarParcelas(
  tenantId: bigint,
  pedido: PedidoDeCarne,
  carneId: string,
  base: number,
  sobra: number
): Promise<number[]> {
  const agora = new Date()
  const criadas: number[] = []

  for (let i = 0; i < pedido.parcelas; i++) {
    const vencimento = new Date(Date.UTC(
      pedido.primeiroVencimento.getUTCFullYear(),
      pedido.primeiroVencimento.getUTCMonth() + i,
      pedido.primeiroVencimento.getUTCDate()
    ))
    // Sequencial: sao ate 60 parcelas e cada uma e um INSERT. Em paralelo
    // abririam sessenta conexoes de uma vez contra o teto do pool.
    const inv = await prisma.invoices.create({
      data: {
        tenant_id: tenantId,
        client_id: pedido.clientId,
        valor: i === 0 ? Number((base + sobra).toFixed(2)) : base,
        status: 'pendente',
        vencimento,
        descricao: `${pedido.descricao} (${i + 1}/${pedido.parcelas})`,
        meio_pagamento: pedido.meio,
        carne_id: carneId,
        parcela: i + 1,
        total_parcelas: pedido.parcelas,
        created_at: agora,
        updated_at: agora,
      },
      select: { id: true },
    })
    criadas.push(Number(inv.id))
  }
  return criadas
}

export async function criarCarne(tenantId: bigint, pedido: PedidoDeCarne) {
  if (pedido.parcelas < 2) throw errors.unprocessable('Carne precisa de pelo menos 2 parcelas.')
  if (pedido.parcelas > 60) throw errors.unprocessable('Carne com mais de 60 parcelas não e aceito.')

  const cliente = await prisma.clients.findFirst({
    where: { id: pedido.clientId, tenant_id: tenantId },
    select: { id: true },
  })
  if (!cliente) throw errors.notFound('Cliente não encontrado.')

  const carneId = randomUUID().slice(0, 36)
  // Arredonda para baixo e joga a diferenca na PRIMEIRA parcela. Somar os
  // centavos na ultima e comum e pior: o cliente descobre a diferenca doze
  // meses depois, quando ja esqueceu o combinado.
  const base = Math.floor((pedido.valorTotal / pedido.parcelas) * 100) / 100
  const sobra = Number((pedido.valorTotal - base * pedido.parcelas).toFixed(2))

  const criadas = await criarParcelas(tenantId, pedido, carneId, base, sobra)

  let primeira: ResultadoDaEmissao | null = null
  let erroDaPrimeira: string | null = null
  try {
    primeira = await emitir(tenantId, BigInt(criadas[0]!), {
      meio: pedido.meio,
      descricao: `${pedido.descricao} (1/${pedido.parcelas})`,
    })
  } catch (e) {
    // As parcelas ja existem. A emissao da primeira pode ser refeita pela tela.
    erroDaPrimeira = (e as { message?: string }).message ?? 'falha ao emitir a primeira parcela'
  }

  return {
    carne_id: carneId,
    parcelas: criadas,
    total_parcelas: pedido.parcelas,
    primeira_emitida: primeira,
    erro_da_primeira: erroDaPrimeira,
  }
}

// ────────────────────────────────────────────────────────────
// Baixa manual
// ────────────────────────────────────────────────────────────

export interface BaixaManual {
  valor: number
  /** Quando o dinheiro entrou — NAO e quando se lancou. */
  dataPagamento: Date
  formaPagamento: string
  observacao: string
  usuarioId: bigint
}

/**
 * Baixa dada pelo GESTOR, para dinheiro que nao passou pelo gateway.
 *
 * Transferencia, acordo, compensacao, credito, ajuste. E o unico caminho pelo
 * qual uma fatura vira paga sem o gateway confirmar — e por isso o unico que
 * exige auditoria completa.
 *
 * `observacao` e OBRIGATORIA. Uma baixa sem motivo e indistinguivel de erro de
 * digitacao seis meses depois, e e exatamente essa a linha que uma auditoria
 * pede para explicar.
 */
/**
 * A baixa manual fica no log ALEM do banco.
 *
 * A linha de `payments` so e lida por quem tem acesso ao banco; o log e o que
 * uma investigacao abre primeiro — e baixa manual e o unico caminho pelo qual
 * dinheiro entra sem ninguem de fora conferir.
 */

/**
 * PAGAMENTO PARCIAL: a empresa decide se aceita.
 *
 * `permitir_pagamento_parcial` estava no cadastro desde a v6.3.0 e ninguem o
 * lia — a baixa manual aceitava QUALQUER valor e encerrava a fatura do mesmo
 * jeito. Quem desligasse a opcao continuaria vendo fatura de R$ 200 fechada
 * com R$ 50, e a diferenca so aparecia no relatorio do mes.
 *
 * O valor MAIOR continua passando: pagar a mais acontece (juros que o cliente
 * calculou, arredondamento do banco), e recusar obrigaria a devolver dinheiro
 * que ja entrou.
 */
async function recusarParcialSeProibido(
  tenantId: bigint, valorDaFatura: number, valorPago: number
): Promise<void> {
  if (valorPago >= valorDaFatura) return
  const cfg = await parametros(Number(tenantId), ['permitir_pagamento_parcial'])
  if (cfg.permitir_pagamento_parcial !== false) return
  throw errors.unprocessable(
    `Pagamento parcial não e aceito por esta empresa: a fatura e de ` +
    `R$ ${valorDaFatura.toFixed(2)} e a baixa e de R$ ${valorPago.toFixed(2)}. ` +
    `Para aceitar, ligue "Aceitar pagamento parcial" no cadastro da empresa.`
  )
}

function registrarBaixaNoLog(
  tenantId: bigint, invoiceId: bigint, paymentId: bigint,
  dados: BaixaManual, valorDaFatura: number
): void {
  logger.warn(
    {
      evento: 'baixa_manual', tenant_id: Number(tenantId), invoice_id: Number(invoiceId),
      payment_id: Number(paymentId), usuario_id: Number(dados.usuarioId),
      valor: dados.valor, forma: dados.formaPagamento,
      valor_da_fatura: valorDaFatura,
      diferenca: Number((dados.valor - valorDaFatura).toFixed(2)),
    },
    'fatura baixada manualmente'
  )
}

export async function darBaixaManual(
  tenantId: bigint,
  invoiceId: bigint,
  dados: BaixaManual
) {
  const invoice = await prisma.invoices.findFirst({
    where: { id: invoiceId, tenant_id: tenantId },
    select: { id: true, valor: true, status: true, client_id: true },
  })
  if (!invoice) throw errors.notFound('Fatura não encontrada.')
  if (invoice.status === 'pago') throw errors.unprocessable('Fatura já esta paga.')
  if (invoice.status === 'cancelado') throw errors.unprocessable('Fatura cancelada — reabra antes de dar baixa.')

  await recusarParcialSeProibido(tenantId, Number(invoice.valor), dados.valor)

  const agora = new Date()

  // Transacao: a fatura vira paga E o lancamento existe, ou nada acontece.
  // Fatura paga sem lancamento e receita que some do relatorio; lancamento sem
  // fatura paga e cobranca que continua sendo cobrada pela regua.
  const pagamento = await prisma.$transaction(async (tx) => {
    const p = await tx.payments.create({
      data: {
        tenant_id: tenantId,
        invoice_id: invoiceId,
        valor: dados.valor,
        metodo: dados.formaPagamento,
        status: 'confirmado',
        data_pagamento: dados.dataPagamento,
        origem: 'manual',
        usuario_id: dados.usuarioId,
        observacao: dados.observacao,
        registrado_em: agora,
        created_at: agora,
      },
      select: { id: true },
    })

    await tx.invoices.update({
      where: { id: invoiceId },
      data: { status: 'pago', data_pagamento: dados.dataPagamento, updated_at: agora },
    })
    return p
  })

  registrarBaixaNoLog(tenantId, invoiceId, pagamento.id, dados, Number(invoice.valor))

  // Depois da transacao, de proposito: a nota depende de a fatura ESTAR paga,
  // e uma chamada de rede dentro da transacao a seguraria aberta pelo tempo da
  // prefeitura responder.
  await emitirNotaSeAutomatico(tenantId, invoiceId, invoice.client_id ?? null, dados.valor)

  // Mesmo motivo, e a mesma regra que vale para o webhook: quem paga volta a
  // ser rastreado. Baixa manual e confirmacao de pagamento como qualquer
  // outra — deixar de fora faria o cliente que pagou no balcao continuar
  // suspenso, enquanto o que pagou o boleto seria reativado.
  await reativarAposPagamento(tenantId, invoiceId)

  return {
    invoice_id: Number(invoiceId),
    payment_id: Number(pagamento.id),
    valor: dados.valor,
    valor_da_fatura: Number(invoice.valor),
    // A tela mostra a diferenca: baixa de valor diferente do cobrado e comum
    // (acordo, desconto), mas precisa ser vista, e nao descoberta depois.
    diferenca: Number((dados.valor - Number(invoice.valor)).toFixed(2)),
  }
}

/** Histórico de baixas de uma fatura — o que a auditoria abre. */
export async function historicoDeBaixas(tenantId: bigint, invoiceId: bigint) {
  const linhas = await prisma.payments.findMany({
    where: { tenant_id: tenantId, invoice_id: invoiceId },
    orderBy: { created_at: 'desc' },
  })

  const usuarios = new Map<string, string>()
  const ids = [...new Set(linhas.map((l) => l.usuario_id).filter(Boolean))] as bigint[]
  if (ids.length) {
    const us = await prisma.users.findMany({ where: { id: { in: ids } }, select: { id: true, nome: true } })
    for (const u of us) usuarios.set(String(u.id), u.nome)
  }

  return linhas.map((l) => ({
    id: Number(l.id),
    valor: Number(l.valor),
    metodo: l.metodo,
    status: l.status,
    data_pagamento: l.data_pagamento,
    origem: l.origem,
    usuario: l.usuario_id ? (usuarios.get(String(l.usuario_id)) ?? `#${l.usuario_id}`) : null,
    observacao: l.observacao,
    registrado_em: l.registrado_em ?? l.created_at,
    provider: l.provider,
  }))
}

// ────────────────────────────────────────────────────────────
// Assinaturas
// ────────────────────────────────────────────────────────────

export interface PedidoDeAssinaturaLocal {
  clientId: bigint
  valor: number
  periodicidade: 'mensal' | 'bimestral' | 'trimestral' | 'semestral' | 'anual'
  primeiroVencimento: Date
  descricao: string
  meio: MeioDePagamento
}

/**
 * Cria a assinatura NO GATEWAY e guarda o vinculo.
 *
 * Ate aqui `subscriptions` era uma tabela sem comportamento: guardava valor e
 * periodicidade e nada acontecia. Quem cobrava de verdade era o worker de
 * faturas recorrentes, gerando fatura por fatura.
 *
 * Assinatura no gateway e diferente: ele passa a cobrar sozinho, no ciclo, e
 * manda o webhook a cada cobranca. O `provider_id` e o que amarra os dois —
 * sem ele, cancelar aqui deixaria a assinatura viva la, cobrando o cliente
 * todo mes por um servico que acabou.
 */
/** O vinculo local. `provider_id` e o que permite cancelar no gateway depois. */
async function gravarAssinaturaLocal(
  tenantId: bigint,
  pedido: PedidoDeAssinaturaLocal,
  provider: string,
  providerId: string
): Promise<{ id: bigint }> {
  const agora = new Date()
  return prisma.subscriptions.create({
    data: {
      tenant_id: tenantId,
      client_id: pedido.clientId,
      valor: pedido.valor,
      periodo: pedido.periodicidade,
      status: 'ativa',
      proximo_vencimento: pedido.primeiroVencimento,
      provider,
      provider_id: providerId,
      meio_pagamento: pedido.meio,
      descricao: pedido.descricao,
      created_at: agora,
      updated_at: agora,
    },
    select: { id: true },
  })
}

export async function criarAssinatura(tenantId: bigint, pedido: PedidoDeAssinaturaLocal) {
  const gateway = await exigirGateway(tenantId)

  const jaTem = await prisma.subscriptions.findFirst({
    where: { tenant_id: tenantId, client_id: pedido.clientId, status: 'ativa' },
    select: { id: true },
  })
  if (jaTem) {
    throw errors.unprocessable(
      'Este cliente já tem assinatura ativa. Cancele a atual antes de criar outra.'
    )
  }

  const pagadorId = await garantirPagador(gateway, tenantId, pedido.clientId)

  const r = await gateway.criarAssinatura({
    valor: pedido.valor,
    primeiroVencimento: pedido.primeiroVencimento,
    periodicidade: pedido.periodicidade,
    descricao: pedido.descricao,
    // Sem id local ainda: a assinatura no gateway nasce primeiro, e a
    // referencia e o cliente. Criar a linha local antes deixaria uma
    // assinatura orfa aqui se o gateway recusasse.
    referenciaExterna: `cliente:${pedido.clientId}`,
    meio: pedido.meio,
    pagador: await pagadorDoCliente(tenantId, pedido.clientId),
  }, pagadorId)

  if (!r.ok) {
    throw r.naoSuportado
      ? errors.unprocessable(`${gateway.nome} não oferece assinatura recorrente. Use carne ou faturas recorrentes.`)
      : errors.unprocessable(r.erro)
  }

  const local = await gravarAssinaturaLocal(tenantId, pedido, gateway.chave, r.dados.id)

  return {
    assinatura_id: Number(local.id),
    provider: gateway.chave,
    provider_id: r.dados.id,
    proximo_vencimento: r.dados.proximoVencimento,
  }
}

/**
 * Cancela a assinatura no gateway E aqui.
 *
 * A ordem importa: cancela LA primeiro. Se marcar como cancelada aqui e a
 * chamada falhar, o RASTOR diz que acabou e o gateway segue cobrando — o
 * cliente paga por um servico encerrado e a empresa descobre pela reclamacao.
 */
export async function cancelarAssinatura(tenantId: bigint, assinaturaId: bigint) {
  const local = await prisma.subscriptions.findFirst({
    where: { id: assinaturaId, tenant_id: tenantId },
    select: { id: true, provider_id: true, status: true },
  })
  if (!local) throw errors.notFound('Assinatura não encontrada.')
  if (local.status !== 'ativa') throw errors.unprocessable('Assinatura já esta encerrada.')

  if (local.provider_id) {
    const gateway = await exigirGateway(tenantId)
    const r = await gateway.cancelarAssinatura(local.provider_id)
    if (!r.ok) {
      throw errors.unprocessable(
        `Não foi possível cancelar no gateway: ${r.erro}. ` +
        'A assinatura NÃO foi encerrada aqui — encerrar so deste lado deixaria ' +
        'o gateway cobrando o cliente todo mês.'
      )
    }
  }

  await prisma.subscriptions.update({
    where: { id: assinaturaId },
    data: { status: 'cancelada', updated_at: new Date() },
  })

  logger.info(
    { evento: 'assinatura_cancelada', tenant_id: Number(tenantId), assinatura_id: Number(assinaturaId),
      provider_id: local.provider_id },
    'assinatura cancelada no gateway e no RASTOR'
  )

  return { assinatura_id: Number(assinaturaId), cancelada: true }
}
