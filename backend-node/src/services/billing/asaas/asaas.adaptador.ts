/**
 * Asaas falando a lingua do RASTOR.
 *
 * Tudo que e vocabulario do Asaas — `BOLETO`, `PENDING`, `installmentCount`,
 * `pixQrCode` — para NESTE arquivo. Fora dele o sistema so conhece
 * `boleto`/`pendente`/`parcelas`/`pix`, que e o contrato de `porta.ts`.
 *
 * O cliente HTTP continua sendo `AsaasService`: ele ja existia, ja tinha os
 * metodos e ja estava exercitado. Este arquivo e a TRADUCAO, nao um cliente
 * novo — reescrever o transporte para ganhar uma abstracao seria trocar codigo
 * que funciona por codigo que ainda nao.
 */

import { AsaasService, type AsaasCharge, type AsaasBillingType } from '../asaas-service.js'
import { carregarConfigAsaas } from '../asaas-gateway.js'
import {
  type AssinaturaNoGateway, type Capacidades, type CobrancaNoGateway, type DadosPix,
  type EstadoDoWebhook, type EventoDeCobranca, type GatewayDeCobranca, type MeioDePagamento,
  type Pagador,
  type PedidoDeAssinatura, type PedidoDeCobranca, type Resultado, type StatusDeCobranca,
} from '../porta.js'

const CAPACIDADES: Capacidades = {
  boleto: true, pix: true, cartao: true, assinatura: true,
  carne: true, cancelamento: true, consulta: true, webhook: true,
}

/** Meio do RASTOR -> `billingType` do Asaas. */
const MEIO_PARA_ASAAS: Record<MeioDePagamento, AsaasBillingType> = {
  boleto: 'BOLETO',
  pix: 'PIX',
  cartao: 'CREDIT_CARD',
  // `UNDEFINED` deixa o Asaas oferecer as tres opcoes na pagina de pagamento.
  indefinido: 'UNDEFINED',
}

const ASAAS_PARA_MEIO: Record<string, MeioDePagamento> = {
  BOLETO: 'boleto', PIX: 'pix', CREDIT_CARD: 'cartao', UNDEFINED: 'indefinido',
}

/**
 * Status do Asaas -> status do RASTOR.
 *
 * `REFUNDED` e `CHARGEBACK_*` viram `estornado`, e nao `cancelado`: cancelado
 * nunca foi pago, estornado foi pago e o dinheiro voltou. Somar os dois
 * esconderia chargeback no relatorio.
 */
const STATUS_PARA_RASTOR: Record<string, StatusDeCobranca> = {
  PENDING: 'pendente',
  AWAITING_RISK_ANALYSIS: 'pendente',
  AWAITING_CHARGEBACK_REVERSAL: 'pendente',
  RECEIVED: 'pago',
  CONFIRMED: 'pago',
  RECEIVED_IN_CASH: 'pago',
  OVERDUE: 'atrasado',
  REFUNDED: 'estornado',
  REFUND_REQUESTED: 'estornado',
  CHARGEBACK_REQUESTED: 'estornado',
  CHARGEBACK_DISPUTE: 'estornado',
  DELETED: 'cancelado',
}

/** Periodicidade do RASTOR -> `cycle` do Asaas. */
const CICLO_PARA_ASAAS: Record<PedidoDeAssinatura['periodicidade'], string> = {
  mensal: 'MONTHLY', bimestral: 'BIMONTHLY', trimestral: 'QUARTERLY',
  semestral: 'SEMIANNUALLY', anual: 'YEARLY',
}

/** O Asaas espera AAAA-MM-DD. O ISO completo faz a cobranca nascer com o dia errado por fuso. */
const dia = (d: Date): string => d.toISOString().slice(0, 10)

const so = (v: string | null | undefined): string => (v ?? '').replace(/\D/g, '')

/**
 * O cadastro do cliente como o Asaas espera.
 *
 * `undefined` e nao string vazia nos opcionais: o Asaas recusa `""` em campo
 * de CEP e de telefone, e a recusa volta como erro de validacao generico que
 * nao diz qual campo estava errado.
 */
function corpoDoCliente(pagador: Pagador, doc: string): Record<string, unknown> {
  return {
    // O ASAAS NAO AVISA O CLIENTE — QUEM AVISA E O RASTOR.
    //
    // Por padrao o Asaas liga OITO notificacoes por cliente (cobranca criada,
    // vencendo, vencida, recebida, linha digitavel...) e as envia por conta
    // propria. Conferido em 28/08/2026 no cliente que este sistema criou: as
    // oito ativas, todas por e-mail.
    //
    // Dois estragos, e o segundo e o pior:
    //
    //   CUSTO   o Asaas cobra por notificacao enviada. E cobranca recorrente
    //           sobre uma mensagem que a empresa nao pediu.
    //
    //   RUIDO   o RASTOR JA avisa: `envio-da-cobranca.ts` manda na emissao, e a
    //           regua manda nos sete passos. O cliente receberia TUDO EM
    //           DOBRO, com dois textos diferentes sobre a mesma fatura — e o
    //           do Asaas nao passa pela regua, entao chega ate para quem a
    //           empresa decidiu nao cobrar ainda.
    //
    // Desligar aqui, e nao so no painel, e o que faz valer para cliente novo:
    // configuracao de painel se perde em migracao de conta e ninguem lembra.
    notificationDisabled: true,
    name: pagador.nome,
    cpfCnpj: doc,
    email: pagador.email || undefined,
    mobilePhone: so(pagador.telefone) || undefined,
    postalCode: so(pagador.cep) || undefined,
    address: pagador.endereco || undefined,
    addressNumber: pagador.numero || undefined,
    province: pagador.bairro || undefined,
  }
}

/**
 * Quando o cliente pagou.
 *
 * `clientPaymentDate` vem antes de `paymentDate`: a primeira e a data em que o
 * cliente pagou, a segunda e quando o Asaas confirmou. E a do cliente que bate
 * com o extrato dele — e e por ela que a conciliacao e feita.
 *
 * Meio-dia UTC, e nao meia-noite: a data vem sem hora, e meia-noite UTC cai no
 * dia anterior em qualquer fuso a oeste — inclusive o do Brasil.
 */
/**
 * Por que um webhook cadastrado nao entrega.
 *
 * Separado da consulta porque a MENSAGEM e o que chega a quem vai consertar:
 * "desligado" se resolve na tela do Asaas, "interrompido apos falhas" quer
 * dizer que o endereco esteve fora do ar e precisa ser reativado depois de
 * conferir o endpoint. Confundir os dois manda a pessoa para o lugar errado.
 */
function porQueEstaMudo(w: { enabled?: boolean; interrupted?: boolean } | undefined): string {
  const razoes: string[] = []
  if (w?.enabled === false) razoes.push('desligado')
  if (w?.interrupted === true) razoes.push('interrompido pelo Asaas apos falhas de entrega')
  return razoes.length ? razoes.join(' e ') : 'nenhum webhook em condicoes de entregar'
}

function dataDoPagamento(pagamento: Record<string, unknown>): Date | null {
  const quando = (pagamento.clientPaymentDate ?? pagamento.paymentDate) as string | undefined
  return quando ? new Date(`${quando}T12:00:00Z`) : null
}

class AdaptadorAsaas implements GatewayDeCobranca {
  readonly chave = 'asaas'
  readonly nome = 'Asaas'
  readonly capacidades = CAPACIDADES

  constructor(private readonly api: AsaasService) {}

  // ── Pagador ─────────────────────────────────────────────────

  /**
   * Autentica contra o gateway, sem criar nada. Ver `testarConexao` na porta.
   */
  async testarConexao(): Promise<Resultado<{ ambiente: string; detalhe?: string }>> {
    // O saldo e a leitura mais barata que EXIGE a chave. Consultar uma
    // cobranca inexistente nao serviria: o Asaas responde 404 com chave boa
    // ou ruim, e o teste diria a mesma coisa nos dois casos.
    const r = await this.api.balance()
    if (!r.success) return { ok: false, erro: r.error ?? 'credencial recusada' }
    return {
      ok: true,
      dados: {
        ambiente: this.api.sandbox ? 'sandbox' : 'producao',
        detalhe: r.data?.balance !== undefined ? `saldo ${r.data.balance}` : undefined,
      },
    }
  }

  /**
   * Procura pelo documento antes de criar.
   *
   * Sem isso, cada cobranca criaria um cadastro novo e o painel do Asaas
   * viraria uma lista de duplicatas do mesmo cliente — e, pior, o historico de
   * pagamentos ficaria repartido entre elas.
   */
  async garantirPagador(pagador: Pagador): Promise<Resultado<string>> {
    const doc = so(pagador.documento)
    if (!doc) return { ok: false, erro: 'Cliente sem CPF/CNPJ — o Asaas exige o documento.' }

    const existente = await this.procurarPorDocumento(doc)
    if (existente) return { ok: true, dados: existente }

    const criacao = await this.api.createCustomer(corpoDoCliente(pagador, doc))
    if (!criacao.success || !criacao.data?.id) {
      return { ok: false, erro: criacao.error ?? 'Falha ao criar cliente no Asaas.' }
    }
    return { ok: true, dados: criacao.data.id }
  }

  /** Id do cliente ja cadastrado no Asaas com este documento, se houver. */
  private async procurarPorDocumento(doc: string): Promise<string | null> {
    const busca = await this.api.findCustomerByDoc(doc)
    if (!busca.success) return null
    return busca.data?.data?.find((c) => c.id)?.id ?? null
  }

  // ── Cobranca ────────────────────────────────────────────────

  async criarCobranca(pedido: PedidoDeCobranca, pagadorId: string): Promise<Resultado<CobrancaNoGateway>> {
    const parcelas = pedido.parcelas && pedido.parcelas > 1 ? Math.trunc(pedido.parcelas) : null

    const corpo: Record<string, unknown> = {
      customer: pagadorId,
      billingType: MEIO_PARA_ASAAS[pedido.meio],
      dueDate: dia(pedido.vencimento),
      description: pedido.descricao,
      externalReference: pedido.referenciaExterna,
    }

    if (parcelas) {
      // Carne. O Asaas cria N cobrancas com vencimento mensal a partir de
      // `dueDate`. `installmentValue` e o valor de CADA parcela — mandar o
      // total junto com `installmentCount` faria N cobrancas do valor cheio.
      corpo.installmentCount = parcelas
      corpo.installmentValue = pedido.valorDaParcela ?? Number((pedido.valor / parcelas).toFixed(2))
    } else {
      corpo.value = pedido.valor
    }

    const r = await this.api.createCharge(corpo)
    if (!r.success || !r.data?.id) {
      return { ok: false, erro: r.error ?? 'Falha ao criar cobranca no Asaas.' }
    }

    return { ok: true, dados: await this.montarCobranca(r.data) }
  }

  async consultarCobranca(
    chargeId: string,
    opcoes?: { comoPagar?: boolean }
  ): Promise<Resultado<CobrancaNoGateway>> {
    const r = await this.api.getCharge(chargeId)
    if (!r.success || !r.data?.id) {
      return { ok: false, erro: r.error ?? 'Cobranca nao encontrada no Asaas.' }
    }
    // `comoPagar: false` corta as duas chamadas seguintes — de tres
    // requisicoes para uma. Ver o contrato em `porta.ts` para por que isso
    // decide se uma rodada de conferencia chega ao fim.
    return { ok: true, dados: await this.montarCobranca(r.data, opcoes?.comoPagar !== false) }
  }

  async cancelarCobranca(chargeId: string): Promise<Resultado<void>> {
    const r = await this.api.cancelCharge(chargeId)
    if (!r.success) return { ok: false, erro: r.error ?? 'Falha ao cancelar cobranca no Asaas.' }
    return { ok: true, dados: undefined }
  }

  /**
   * Junta o que so vem em chamadas separadas.
   *
   * O `POST /payments` NAO devolve o copia-e-cola do PIX nem a linha digitavel
   * do boleto — sao dois endpoints a mais. Era o que faltava: a fatura nascia
   * com o link da pagina do Asaas e nada que o cliente pudesse colar no app do
   * banco.
   *
   * As duas chamadas extras sao TOLERANTES a falha: sem elas a cobranca existe
   * e o link de pagamento funciona. Derrubar a emissao porque o QR Code nao
   * veio seria trocar uma cobranca incompleta por cobranca nenhuma.
   */
  private async montarCobranca(
    charge: AsaasCharge,
    comoPagar = true
  ): Promise<CobrancaNoGateway> {
    const meio = ASAAS_PARA_MEIO[charge.billingType ?? 'UNDEFINED'] ?? 'indefinido'
    const id = String(charge.id)

    const { pix, linha } = await this.comoSePaga(id, meio, comoPagar)

    return {
      id,
      status: STATUS_PARA_RASTOR[charge.status ?? ''] ?? 'pendente',
      meio,
      valor: Number(charge.value ?? 0),
      vencimento: charge.dueDate ?? null,
      pagoEm: dataDoPagamento(charge as unknown as Record<string, unknown>),
      linkPagamento: charge.invoiceUrl ?? null,
      linkBoleto: charge.bankSlipUrl ?? null,
      linhaDigitavel: linha,
      pix,
    }
  }

  /**
   * As duas chamadas EXTRAS, ou nenhuma.
   *
   * Quem pede `comoPagar: false` recebe os dois nulos — e nulo nao apaga nada,
   * porque quem grava so escreve o que veio preenchido
   * (`camposDoMeioDePagamento`). E a mesma regra que impede reemitir por PIX
   * apagar o boleto de quem so paga por boleto.
   */
  private async comoSePaga(
    id: string,
    meio: MeioDePagamento,
    comoPagar: boolean
  ): Promise<{ pix: DadosPix | null; linha: string | null }> {
    if (!comoPagar) return { pix: null, linha: null }
    return {
      pix: await this.buscarPix(id, meio),
      linha: await this.buscarLinhaDigitavel(id, meio),
    }
  }

  private async buscarPix(chargeId: string, meio: MeioDePagamento): Promise<DadosPix | null> {
    // `indefinido` tambem consulta: a pagina do Asaas oferece PIX, e o cliente
    // pode querer o copia-e-cola sem passar por ela.
    if (meio !== 'pix' && meio !== 'indefinido') return null
    const r = await this.api.getPixQrCode(chargeId)
    if (!r.success || !r.data?.payload) return null
    return {
      copiaECola: r.data.payload,
      qrcodeBase64: r.data.encodedImage ?? null,
      expiraEm: r.data.expirationDate ?? null,
    }
  }

  private async buscarLinhaDigitavel(chargeId: string, meio: MeioDePagamento): Promise<string | null> {
    if (meio !== 'boleto' && meio !== 'indefinido') return null
    const r = await this.api.getBoletoLine(chargeId)
    if (!r.success) return null
    return r.data?.identificationField ?? null
  }

  // ── Assinatura ──────────────────────────────────────────────

  async criarAssinatura(pedido: PedidoDeAssinatura, pagadorId: string): Promise<Resultado<AssinaturaNoGateway>> {
    const r = await this.api.createSubscription({
      customer: pagadorId,
      billingType: MEIO_PARA_ASAAS[pedido.meio],
      value: pedido.valor,
      nextDueDate: dia(pedido.primeiroVencimento),
      cycle: CICLO_PARA_ASAAS[pedido.periodicidade],
      description: pedido.descricao,
      externalReference: pedido.referenciaExterna,
    })
    if (!r.success || !r.data?.id) {
      return { ok: false, erro: r.error ?? 'Falha ao criar assinatura no Asaas.' }
    }
    return {
      ok: true,
      dados: {
        id: String(r.data.id),
        status: r.data.status ?? 'ACTIVE',
        proximoVencimento: dia(pedido.primeiroVencimento),
      },
    }
  }

  async cancelarAssinatura(assinaturaId: string): Promise<Resultado<void>> {
    const r = await this.api.cancelSubscription(assinaturaId)
    if (!r.success) return { ok: false, erro: r.error ?? 'Falha ao cancelar assinatura no Asaas.' }
    return { ok: true, dados: undefined }
  }

  // ── Webhook ─────────────────────────────────────────────────

  /**
   * Traduz o corpo do webhook do Asaas.
   *
   * `null` quando o payload nao traz cobranca — o Asaas manda eventos de nota
   * fiscal e de transferencia no mesmo canal, e tratar isso como erro faria
   * ele reenviar para sempre um evento que ninguem precisava.
   */
  /**
   * Pergunta ao Asaas se ele ainda vai nos avisar.
   *
   * Duas bandeiras, e as DUAS precisam estar boas: `enabled` (alguem ligou) e
   * `interrupted` (o Asaas desistiu por falhas seguidas). Olhar so a primeira
   * deixaria passar exatamente o estado encontrado em 30/08/2026 — que tinha
   * as duas erradas, mas poderia ter so a segunda.
   *
   * Sem webhook nenhum cadastrado tambem e "mudo": nao ha erro, e nao ha
   * quem avise.
   */
  async estadoDoWebhook(): Promise<Resultado<EstadoDoWebhook>> {
    const r = await this.api.listWebhooks()
    if (!r.success) return { ok: false, erro: r.error ?? 'Nao foi possivel consultar os webhooks no Asaas.' }

    const lista = r.data?.data ?? []
    if (lista.length === 0) {
      return { ok: true, dados: { ativo: false, url: null, motivo: 'nenhum webhook cadastrado na conta' } }
    }

    // Basta UM entregando. Contas com mais de um webhook sao comuns (um para
    // cobranca, outro para nota fiscal), e exigir que todos estejam ligados
    // acusaria uma conta saudavel.
    const vivo = lista.find((w) => w.enabled === true && w.interrupted !== true)
    if (vivo) return { ok: true, dados: { ativo: true, url: vivo.url ?? null } }

    const primeiro = lista[0]
    return {
      ok: true,
      dados: { ativo: false, url: primeiro?.url ?? null, motivo: porQueEstaMudo(primeiro) },
    }
  }

  interpretarWebhook(payload: Record<string, unknown>): EventoDeCobranca | null {
    const pagamento = payload.payment as Record<string, unknown> | undefined
    if (!pagamento?.id) return null

    const status = STATUS_PARA_RASTOR[String(pagamento.status ?? '')] ?? null
    if (!status) return null

    return {
      chargeId: String(pagamento.id),
      status,
      valorPago: status === 'pago' && pagamento.value != null ? Number(pagamento.value) : null,
      pagoEm: dataDoPagamento(pagamento),
      eventoOriginal: String(payload.event ?? 'desconhecido'),
    }
  }
}

/**
 * Monta o adaptador com a credencial DA EMPRESA.
 *
 * `null` quando ela nao configurou — a diferenca entre "nao contratou" e "esta
 * fora do ar" e tratada em `registro.ts`, que devolve o motivo junto.
 */
export async function criarAdaptadorAsaas(tenantId: bigint): Promise<GatewayDeCobranca | null> {
  const cfg = await carregarConfigAsaas(tenantId)
  if (!cfg) return null
  return new AdaptadorAsaas(new AsaasService(cfg.apiKey, cfg.baseUrl || cfg.sandbox))
}

/** Exportado para teste: permite montar o adaptador sobre um cliente falso. */
export function adaptadorAsaasCom(api: AsaasService): GatewayDeCobranca {
  return new AdaptadorAsaas(api)
}
