/**
 * Cora falando a lingua do RASTOR.
 *
 * ─── ATENCAO: escrito contra a documentacao, ainda NAO exercitado ─────
 *
 * Nao havia conta Cora quando este arquivo foi escrito (23/08/2026). Os testes
 * o exercitam sobre cliente FALSO e provam a TRADUCAO; nao provam que os nomes
 * de campo estao certos. `registro.ts` o marca `exercitado: false`.
 *
 * ─── As tres coisas que a Cora faz diferente ──────────────────────────
 *
 * 1. **Webhook SEM CORPO.** O POST chega com `content-length: 0`; o que ha sao
 *    cabecalhos (`webhook-event-type: invoice.paid`, `webhook-resource-id`).
 *    Quanto entrou e quando, so consultando. Por isso `interpretarWebhook` le
 *    os CABECALHOS e devolve `ConsultaNecessaria`.
 * 2. **Centavos inteiros**, ao contrario do Mercado Pago, que conta em reais.
 * 3. **Nao devolve a imagem do QR Code**, so o `emv` (o copia-e-cola). A porta
 *    ja previa isso: `DadosPix.qrcodeBase64` nasceu anulavel.
 */

import {
  type AssinaturaNoGateway, type Capacidades, type CobrancaNoGateway, type ConsultaNecessaria,
  type EstadoDoWebhook, type EventoDeCobranca, type GatewayDeCobranca, type LeituraDeWebhook,
  type MeioDePagamento,
  type Pagador, type PedidoDeAssinatura, type PedidoDeCobranca, type Resultado,
  type StatusDeCobranca, naoSuportado,
} from '../porta.js'
import { CoraCliente, emCentavos, emReais, type ConfigCora } from './cora-cliente.js'
import { carregarConfigCora } from './cora-config.js'

const CAPACIDADES: Capacidades = {
  boleto: true, pix: true,
  // A Cora nao processa cartao nem gere assinatura recorrente. Declarar a mais
  // faria a tela oferecer um botao que sempre falha.
  cartao: false, assinatura: false,
  // Carne de ate 24 parcelas — era o que o `PLANEJADO` compartilhado escondia.
  carne: true, cancelamento: true, consulta: true, webhook: true,
}

/**
 * Status da Cora -> status do RASTOR.
 *
 * A Cora nao tem estorno na API de boleto: boleto pago nao volta atras por
 * ali. Por isso nao ha nada mapeado para `estornado` — e a ausencia e
 * proposital, nao esquecimento.
 */
const STATUS_PARA_RASTOR: Record<string, StatusDeCobranca> = {
  DRAFT: 'pendente',
  OPEN: 'pendente',
  PAID: 'pago',
  LATE: 'atrasado',
  OVERDUE: 'atrasado',
  CANCELLED: 'cancelado',
  CANCELED: 'cancelado',
}

/** Evento do webhook -> status, para quando a consulta nao for possivel. */
const EVENTO_PARA_STATUS: Record<string, StatusDeCobranca> = {
  'invoice.paid': 'pago',
  'invoice.canceled': 'cancelado',
  'invoice.cancelled': 'cancelado',
  'invoice.overdue': 'atrasado',
  'invoice.created': 'pendente',
  'invoice.drafted': 'pendente',
}

const so = (v: string | null | undefined): string => (v ?? '').replace(/\D/g, '')

/** A Cora espera AAAA-MM-DD. ISO completo faz nascer com o dia errado por fuso. */
const dia = (d: Date): string => d.toISOString().slice(0, 10)

/**
 * O pagador como a Cora o espera.
 *
 * `document.identity` e `document.type` sao campos separados — CPF e CNPJ vao
 * no mesmo lugar, distinguidos pelo `type`. Endereco e opcional, mas quando
 * enviado precisa vir inteiro: metade do endereco e recusado com erro de
 * validacao que nao diz qual metade faltou.
 */
function corpoDoCliente(pagador: Pagador): Record<string, unknown> {
  const doc = so(pagador.documento)
  const cliente: Record<string, unknown> = {
    name: pagador.nome.slice(0, 60),
    email: pagador.email?.slice(0, 60) || undefined,
    document: { identity: doc, type: doc.length === 14 ? 'CNPJ' : 'CPF' },
  }

  const enderecoCompleto = pagador.endereco && pagador.numero && pagador.cidade
    && pagador.uf && so(pagador.cep)
  if (enderecoCompleto) {
    cliente.address = {
      street: pagador.endereco,
      number: pagador.numero,
      district: pagador.bairro ?? '',
      city: pagador.cidade,
      state: pagador.uf,
      complement: '',
      zip_code: so(pagador.cep),
    }
  }
  return cliente
}

/** O que a Cora devolve numa fatura, na parte que interessa. */
interface FaturaCora {
  id?: string
  status?: string
  total_amount?: number
  total_paid?: number
  code?: string
  payment_terms?: { due_date?: string }
  payment_options?: {
    bank_slip?: { barcode?: string; digitable?: string; url?: string }
    pix?: { emv?: string }
  }
  pix?: { emv?: string }
  payments?: Array<{ amount?: number; paid_at?: string; date?: string }>
}

/** Um endpoint de notificacao cadastrado na Cora (`GET /endpoints`). */
interface EndpointCora {
  id?: string
  url?: string
  resource?: string
  trigger?: string
  active?: boolean
}

interface CarneCora {
  document_url?: string
  result?: FaturaCora[]
}

class AdaptadorCora implements GatewayDeCobranca {
  readonly chave = 'cora'
  readonly nome = 'Cora'
  readonly capacidades = CAPACIDADES

  constructor(private readonly api: CoraCliente) {}

  // ── Pagador ─────────────────────────────────────────────────

  /**
   * Autentica contra o gateway, sem criar nada. Ver `testarConexao` na porta.
   */
  async testarConexao(): Promise<Resultado<{ ambiente: string; detalhe?: string }>> {
    const r = await this.api.testarConexao()
    if (!r.ok) return { ok: false, erro: r.erro ?? 'credencial recusada' }
    return { ok: true, dados: { ambiente: r.ambiente } }
  }

  /**
   * A Cora NAO tem cadastro de cliente separado — o pagador vai no corpo de
   * cada fatura, como na Efi. Devolver o proprio documento como id mantem o
   * contrato da porta sem inventar um cadastro inexistente.
   */
  async garantirPagador(pagador: Pagador): Promise<Resultado<string>> {
    const doc = so(pagador.documento)
    if (!doc) return { ok: false, erro: 'Cliente sem CPF/CNPJ — a Cora exige o documento.' }
    if (doc.length !== 11 && doc.length !== 14) {
      return { ok: false, erro: `CPF/CNPJ com ${doc.length} dígitos — a Cora aceita 11 (CPF) ou 14 (CNPJ).` }
    }
    return { ok: true, dados: doc }
  }

  // ── Cobranca ────────────────────────────────────────────────

  async criarCobranca(pedido: PedidoDeCobranca, _pagadorId: string): Promise<Resultado<CobrancaNoGateway>> {
    if (pedido.meio === 'cartao') return naoSuportado('Cora', 'cobrança por cartão')

    const parcelas = pedido.parcelas && pedido.parcelas > 1 ? Math.trunc(pedido.parcelas) : null
    if (parcelas) return this.criarCarne(pedido, parcelas)

    const r = await this.api.chamar<FaturaCora>('POST', '/v2/invoices', this.corpoDaFatura(pedido), {
      idempotencia: pedido.referenciaExterna,
    })
    if (!r.success || !r.data?.id) {
      return { ok: false, erro: r.error ?? 'Falha ao criar cobrança na Cora.' }
    }
    return { ok: true, dados: montarCobranca(r.data, pedido.meio) }
  }

  private corpoDaFatura(pedido: PedidoDeCobranca): Record<string, unknown> {
    return {
      code: pedido.referenciaExterna,
      customer: corpoDoCliente(pedido.pagador),
      services: [{
        name: pedido.descricao.slice(0, 60),
        description: pedido.descricao.slice(0, 100),
        amount: emCentavos(pedido.valor),
      }],
      payment_terms: { due_date: dia(pedido.vencimento) },
      // Sempre as duas formas: o boleto da Cora ja sai com QR Code Pix, e
      // pagar por um cancela o outro automaticamente — nao ha risco de
      // pagamento em duplicidade.
      payment_forms: ['BANK_SLIP', 'PIX'],
    }
  }

  /**
   * Carne de ate 24 parcelas.
   *
   * O timeout e 90 s de proposito: a Cora leva ate ~40 s aqui, porque so a
   * PRIMEIRA parcela e registrada na hora e as demais entram em paralelo
   * depois. Com o timeout padrao de 30 s, um carne que deu certo seria
   * marcado como falha — e a retentativa criaria um segundo carne.
   */
  private async criarCarne(pedido: PedidoDeCobranca, parcelas: number): Promise<Resultado<CobrancaNoGateway>> {
    if (parcelas > 24) {
      return { ok: false, erro: `A Cora emite carnê de até 24 parcelas; foram pedidas ${parcelas}.` }
    }

    const corpo = {
      ...this.corpoDaFatura(pedido),
      installment: {
        number_of: parcelas,
        due_date: { day_of_month: pedido.vencimento.getUTCDate() },
      },
    }

    const r = await this.api.chamar<CarneCora>('POST', '/v2/invoices/installments', corpo, {
      idempotencia: pedido.referenciaExterna,
      timeoutSegundos: 90,
    })
    if (!r.success || !r.data?.result?.length) {
      return { ok: false, erro: r.error ?? 'Falha ao criar carnê na Cora.' }
    }

    // A primeira parcela e a que vale como "a cobranca": e a unica registrada
    // na hora, e e a que o cliente paga agora.
    const primeira = r.data.result[0] as FaturaCora
    const cobranca = montarCobranca(primeira, pedido.meio)
    return {
      ok: true,
      dados: {
        ...cobranca,
        linkBoleto: r.data.document_url ?? cobranca.linkBoleto,
        parcelas: r.data.result.map((f) => String(f.id ?? '')).filter(Boolean),
      },
    }
  }

  async consultarCobranca(chargeId: string): Promise<Resultado<CobrancaNoGateway>> {
    const r = await this.api.chamar<FaturaCora>('GET', `/v2/invoices/${encodeURIComponent(chargeId)}`)
    if (!r.success || !r.data?.id) {
      return { ok: false, erro: r.error ?? 'Cobrança não encontrada na Cora.' }
    }
    return { ok: true, dados: montarCobranca(r.data, 'indefinido') }
  }

  /**
   * Cancelar devolve 204 sem corpo.
   *
   * O 422 `REC-0006` significa "o boleto ja foi pago" — e nao falha de
   * comunicacao. Vira mensagem util em vez de "erro ao cancelar", porque a
   * acao de quem opera e completamente diferente nos dois casos.
   */
  async cancelarCobranca(chargeId: string): Promise<Resultado<void>> {
    const r = await this.api.chamar('DELETE', `/v2/invoices/${encodeURIComponent(chargeId)}`)
    if (r.success) return { ok: true, dados: undefined }
    if (r.codigo === 'REC-0006') {
      return { ok: false, erro: 'A Cora não cancela: este boleto já foi pago.' }
    }
    return { ok: false, erro: r.error ?? 'Falha ao cancelar cobrança na Cora.' }
  }

  // ── Assinatura ──────────────────────────────────────────────

  async criarAssinatura(_p: PedidoDeAssinatura, _id: string): Promise<Resultado<AssinaturaNoGateway>> {
    return naoSuportado('Cora', 'assinatura recorrente gerida pelo gateway')
  }

  async cancelarAssinatura(_id: string): Promise<Resultado<void>> {
    return naoSuportado('Cora', 'assinatura recorrente gerida pelo gateway')
  }

  // ── Webhook ─────────────────────────────────────────────────

  /**
   * A Cora manda o POST **vazio**: tudo vem em cabecalho.
   *
   * `webhook-event-type` diz o que aconteceu (`invoice.paid`) e
   * `webhook-resource-id` diz sobre qual fatura. Nao ha valor nem data — para
   * saber quanto entrou, e preciso consultar a fatura, que e o que
   * `resolverWebhook` faz.
   *
   * **Nao ha assinatura nem HMAC documentados.** A autenticidade depende de a
   * URL do webhook ser secreta, o que e fraco e esta registrado aqui de
   * proposito: quem for ligar isso em producao precisa saber que a protecao e
   * essa e nao outra.
   */
  /**
   * A Cora esta configurada para nos avisar?
   *
   * ─── Por que isto pode existir agora ──────────────────────────────
   *
   * Ate 16/09/2026 este adaptador nao implementava o metodo, e por isso
   * `conferir-webhook-de-cobranca` classificava a Cora como **nao
   * verificavel** — que nao acusa e nao absolve. Estava certo enquanto nao se
   * sabia perguntar; o que faltava era saber que `GET /endpoints` existe.
   *
   * O estado que isto vigia e o pior que uma cobranca pode ter: o cliente
   * paga, o RASTOR nao fica sabendo, a fatura segue pendente para sempre e a
   * regua persegue quem ja pagou. Nao ha erro em lugar nenhum — nao ha nem
   * requisicao. O silencio E o defeito, e foi o incidente do Asaas em
   * 28/08/2026, dias sem sintoma.
   *
   * ─── O que se confere, e por que nao basta "tem algum ativo" ───────
   *
   * Na Cora um endpoint e registrado por RECURSO e por GATILHO. Uma conta
   * pode ter um webhook ativo de `transfer` e NENHUM de `invoice`: olhar so
   * `active` diria "esta tudo bem" sobre uma conta que nunca vai avisar de um
   * pagamento. E dentro de `invoice`, um endpoint registrado so em `created`
   * nunca dispara no pagamento — que e exatamente o evento que importa.
   *
   * Entao a pergunta e especifica: ha endpoint ATIVO, de recurso `invoice`
   * (ou `*`), com gatilho `paid` (ou `*`)? Qualquer coisa menos que isso e
   * mudo para efeito de cobranca, e o `motivo` diz o que foi encontrado no
   * lugar — sem isso o operador recebe "mudo" e nao sabe o que corrigir.
   */
  async estadoDoWebhook(): Promise<Resultado<EstadoDoWebhook>> {
    const r = await this.api.chamar<EndpointCora[]>('GET', '/endpoints')
    if (!r.success) return { ok: false, erro: r.error ?? 'Nao foi possivel consultar os endpoints na Cora.' }

    const lista = Array.isArray(r.data) ? r.data : []
    if (lista.length === 0) {
      return { ok: true, dados: { ativo: false, url: null, motivo: 'nenhum endpoint cadastrado na conta' } }
    }

    const cobre = (e: EndpointCora) =>
      e.active === true &&
      (e.resource === 'invoice' || e.resource === '*') &&
      (e.trigger === 'paid' || e.trigger === '*')

    const vivo = lista.find(cobre)
    if (vivo) return { ok: true, dados: { ativo: true, url: vivo.url ?? null } }

    // Ha endpoint, e nenhum serve. Dizer O QUE existe e o que torna o alerta
    // acionavel: "mudo" sozinho manda o operador procurar no escuro.
    const resumo = lista
      .map((e) => `${e.resource ?? '?'}/${e.trigger ?? '?'}${e.active === false ? ' (inativo)' : ''}`)
      .join(', ')
    return {
      ok: true,
      dados: {
        ativo: false,
        url: lista[0]?.url ?? null,
        motivo: `nenhum endpoint cobre invoice/paid — cadastrados: ${resumo}`,
      },
    }
  }

  interpretarWebhook(_payload: Record<string, unknown>, cabecalhos: Record<string, unknown>): LeituraDeWebhook {
    const tipo = String(cabecalhos['webhook-event-type'] ?? '').toLowerCase()
    const recurso = cabecalhos['webhook-resource-id']
    if (!tipo.startsWith('invoice.') || !recurso) return null

    return { referencia: String(recurso), eventoOriginal: tipo }
  }

  /** Consulta a fatura que o cabecalho citou — e a unica forma de saber o valor. */
  async resolverWebhook(pendencia: ConsultaNecessaria): Promise<EventoDeCobranca | null> {
    const r = await this.api.chamar<FaturaCora>(
      'GET',
      `/v2/invoices/${encodeURIComponent(pendencia.referencia)}`
    )
    if (!r.success || !r.data?.id) return null

    // O status da fatura manda; o evento so serve de reserva quando a Cora
    // devolve algo que nao esta no mapa.
    const status = STATUS_PARA_RASTOR[r.data.status ?? '']
      ?? EVENTO_PARA_STATUS[pendencia.eventoOriginal]
      ?? null
    if (!status) return null

    return {
      chargeId: String(r.data.id),
      status,
      valorPago: status === 'pago' ? valorPagoDaFatura(r.data) : null,
      pagoEm: dataDoPagamento(ultimoPagamento(r.data)),
      eventoOriginal: pendencia.eventoOriginal,
    }
  }
}

/**
 * Quando o cliente pagou.
 *
 * Data sem hora vira meio-dia UTC, e nao meia-noite: meia-noite UTC cai no dia
 * anterior em qualquer fuso a oeste — inclusive o do Brasil.
 */
function dataDoPagamento(pago: { paid_at?: string; date?: string } | undefined): Date | null {
  const quando = pago?.paid_at ?? pago?.date
  if (!quando) return null
  return quando.length === 10 ? new Date(`${quando}T12:00:00Z`) : new Date(quando)
}

/** O ultimo pagamento registrado na fatura, se houver. */
function ultimoPagamento(f: FaturaCora): { amount?: number; paid_at?: string; date?: string } | undefined {
  const lista = f.payments
  return lista && lista.length > 0 ? lista[lista.length - 1] : undefined
}

/** Quanto entrou, em reais. So faz sentido quando o status e `pago`. */
function valorPagoDaFatura(f: FaturaCora): number {
  const bruto = f.total_paid ?? ultimoPagamento(f)?.amount ?? 0
  return emReais(Number(bruto))
}

/** Boleto: linha digitavel e PDF, que na Cora sao o mesmo link. */
function boletoDaFatura(f: FaturaCora): { linkPagamento: string | null; linkBoleto: string | null; linhaDigitavel: string | null } {
  const bs = f.payment_options?.bank_slip
  const url = bs?.url ?? null
  return { linkPagamento: url, linkBoleto: url, linhaDigitavel: bs?.digitable ?? null }
}
/** O copia-e-cola do Pix. A Cora nao devolve a imagem do QR Code. */
function pixDaFatura(f: FaturaCora): CobrancaNoGateway['pix'] {
  const emv = f.payment_options?.pix?.emv ?? f.pix?.emv
  if (!emv) return null
  // `qrcodeBase64: null` NAO e omissao — a Cora so manda o payload. A porta
  // ja nasceu com o campo anulavel prevendo exatamente este caso; gerar a
  // imagem a partir do `emv` e trabalho de quem exibe.
  return { copiaECola: emv, qrcodeBase64: null, expiraEm: null }
}

function montarCobranca(f: FaturaCora, meioPedido: MeioDePagamento): CobrancaNoGateway {
  return {
    id: String(f.id),
    status: STATUS_PARA_RASTOR[f.status ?? ''] ?? 'pendente',
    meio: meioPedido === 'indefinido' ? 'boleto' : meioPedido,
    valor: emReais(Number(f.total_amount ?? 0)),
    vencimento: f.payment_terms?.due_date ?? null,
    // `null` de proposito: este adaptador esta `exercitado: false` no
    // registro — nunca falou com a API real, e inventar o nome do campo de
    // data a partir da documentacao produziria uma data errada, que e pior
    // que data nenhuma. Quem exercitar preenche aqui.
    pagoEm: null,
    ...boletoDaFatura(f),
    pix: pixDaFatura(f),
  }
}

/** Monta o adaptador com a credencial DA EMPRESA. `null` quando nao configurou. */
export async function criarAdaptadorCora(tenantId: bigint): Promise<GatewayDeCobranca | null> {
  const cfg = await carregarConfigCora(tenantId)
  if (!cfg) return null
  return new AdaptadorCora(new CoraCliente(cfg))
}

/** Exportado para teste: permite montar o adaptador sobre um cliente falso. */
export function adaptadorCoraCom(api: CoraCliente): GatewayDeCobranca {
  return new AdaptadorCora(api)
}

export { type ConfigCora }
