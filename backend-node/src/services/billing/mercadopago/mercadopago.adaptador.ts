/**
 * Mercado Pago falando a lingua do RASTOR.
 *
 * ─── Por que `/v1/payments` e nao `/v1/orders` ────────────────────────
 *
 * A Orders API e a mais nova e foi a recomendada na pesquisa de 23/08/2026
 * (`memory/gateways_de_cobranca_pesquisa_api.md`). **A recomendacao estava
 * errada para ESTE sistema**, e o motivo so aparece olhando o que ja existe:
 *
 * `modules/webhooks` casa `data.id` da notificacao contra
 * `invoices.provider_id`, e o `data.id` que o Mercado Pago manda e o id do
 * PAGAMENTO. Emitir por `/v1/orders` devolveria um id de ORDEM — outro numero.
 * A cobranca sairia, o cliente pagaria, o webhook chegaria e **nao acharia a
 * fatura**: ela ficaria pendente para sempre, com a regua de cobranca
 * perseguindo alguem que ja pagou.
 *
 * `/v1/payments` devolve exatamente o id que o webhook cita. A API mais nova
 * so valeria a pena junto com a mudanca da reconciliacao, e trocar as duas
 * coisas ao mesmo tempo esconderia qual delas quebrou.
 *
 * ─── ATENCAO: escrito contra a documentacao, ainda NAO exercitado ─────
 *
 * Nao havia conta Mercado Pago quando este arquivo foi escrito. Os testes o
 * exercitam sobre cliente FALSO e provam a TRADUCAO; nao provam que os nomes
 * de campo estao certos. `registro.ts` o marca `exercitado: false`.
 */

import {
  type AssinaturaNoGateway, type Capacidades, type CobrancaNoGateway, type DadosPix,
  type EventoDeCobranca, type GatewayDeCobranca, type LeituraDeWebhook, type MeioDePagamento,
  type Pagador, type PedidoDeAssinatura, type PedidoDeCobranca, type Resultado,
  type StatusDeCobranca, naoSuportado,
} from '../porta.js'
import { MercadoPagoCliente, type ConfigMercadoPago } from './mercadopago-cliente.js'
import { carregarConfigMercadoPago } from './mercadopago-config.js'
import { urlPublica, urlDeWebhookDeCobranca } from '../../../core/url-publica.js'
import { baseDoTenant } from '../../../core/dominio-do-tenant.js'

const CAPACIDADES: Capacidades = {
  boleto: true, pix: true, cartao: true, assinatura: true,
  // Carne NAO existe no Mercado Pago. Seriam N cobrancas montadas deste lado,
  // e isso e decisao de produto, nao detalhe de adaptador.
  carne: false, cancelamento: true, consulta: true, webhook: true,
}

/**
 * Status do Mercado Pago -> status do RASTOR.
 *
 * `charged_back` e `refunded` viram `estornado`, e nao `cancelado`: cancelado
 * nunca foi pago, estornado foi pago e o dinheiro voltou. Somar os dois
 * esconderia chargeback — e o Mercado Pago e onde chargeback mais acontece,
 * por causa do cartao.
 */
const STATUS_PARA_RASTOR: Record<string, StatusDeCobranca> = {
  pending: 'pendente',
  in_process: 'pendente',
  in_mediation: 'pendente',
  authorized: 'pendente',
  approved: 'pago',
  accredited: 'pago',
  rejected: 'cancelado',
  cancelled: 'cancelado',
  refunded: 'estornado',
  charged_back: 'estornado',
}

/**
 * Meio do RASTOR -> `payment_method_id` do Mercado Pago.
 *
 * `bolbradesco` e o boleto: o Mercado Pago nomeia o meio pelo BANCO emissor, e
 * nao ha um `boleto` generico em `/v1/payments`.
 */
const MEIO_PARA_MP: Record<string, string> = {
  pix: 'pix',
  boleto: 'bolbradesco',
  // `indefinido` cai em boleto: e o unico que nao exige nada do navegador do
  // pagador, entao e o unico que sempre funciona sem escolha explicita.
  indefinido: 'bolbradesco',
}

const MP_PARA_MEIO: Record<string, MeioDePagamento> = {
  pix: 'pix',
  bolbradesco: 'boleto',
  bolbancario: 'boleto',
  pec: 'boleto',
}

const so = (v: string | null | undefined): string => (v ?? '').replace(/\D/g, '')

/**
 * O vencimento como o Mercado Pago o quer: ISO **com fuso**, no fim do dia.
 *
 * Duas armadilhas de uma vez, e as duas ja custaram caro neste projeto (ver
 * `memory/tres-relogios-vps-app-banco.md`):
 *
 *  1. **Fim do dia, e nao inicio.** `2026-09-10T00:00:00` faz o boleto vencer
 *     a zero hora do dia do vencimento — o cliente tem o dia inteiro para
 *     pagar e o boleto ja esta vencido.
 *  2. **Fuso de Sao Paulo explicito, e nao `Z`.** 23:59:59Z e 20:59:59 no
 *     Brasil: o cliente que paga as 22h do ultimo dia pagaria um boleto ja
 *     vencido, e ninguem entenderia por que.
 *
 * O DIA sai do `toISOString()` sem deslocar nada — e a mesma leitura que o
 * adaptador do Asaas faz (`dia()`), porque as colunas de data do RASTOR sao
 * naive em UTC (ver `memory/tres-relogios-vps-app-banco.md`). Deslocar tres
 * horas "para converter para Sao Paulo" joga o vencimento para o dia anterior
 * — foi o primeiro jeito escrito aqui, e o teste pegou.
 */
function vencimentoParaMp(d: Date): string {
  return `${d.toISOString().slice(0, 10)}T23:59:59.000-03:00`
}

/**
 * O pagador como o Mercado Pago exige — que e MAIS que os outros gateways.
 *
 * Boleto no Mercado Pago exige `first_name`, `last_name`, `identification` e
 * `address` COMPLETO. Na porta esses campos sao OPCIONAIS, porque Asaas e Efi
 * se viram sem eles. Recusar aqui, dizendo qual campo falta, e melhor que
 * deixar o Mercado Pago responder 400 com mensagem generica.
 *
 * ─── A lista estava incompleta, e isso anulava a defesa (11/09/2026) ──
 *
 * Faltavam NUMERO e BAIRRO. Emitindo boleto para um cliente sem numero, esta
 * conferencia dizia que estava tudo certo e o Mercado Pago respondia:
 *
 *     To generate a registered boleto the following parameters are required:
 *     payer.address.zip_code , payer.address.street_name ,
 *     payer.address.street_number , payer.address.neighborhood , ...
 *
 * Ele lista os SEIS campos sempre, faltando um ou faltando todos — entao a
 * mensagem nao diz qual falta, que e exatamente o que esta funcao existe para
 * dizer. Uma guarda que cobre cinco dos seis campos nao cobre 83%: ela cobre
 * zero, porque quem passa por ela continua batendo no mesmo 400 ilegivel.
 */
const EXIGIDOS_NO_BOLETO: Array<[(p: Pagador) => boolean, string]> = [
  [(p) => !p.nome?.trim(), 'nome'],
  [(p) => !so(p.cep), 'CEP'],
  [(p) => !p.endereco, 'endereço'],
  [(p) => !p.numero, 'número do endereço'],
  [(p) => !p.bairro, 'bairro'],
  [(p) => !p.cidade, 'cidade'],
  [(p) => !p.uf, 'UF'],
]

function faltaNoPagador(pagador: Pagador, meio: MeioDePagamento): string | null {
  if (!so(pagador.documento)) return 'CPF/CNPJ'
  if (!pagador.email) return 'e-mail'
  // PIX se contenta com muito menos: nao ha impressao de boleto envolvida.
  if (meio === 'pix') return null
  return EXIGIDOS_NO_BOLETO.find(([falta]) => falta(pagador))?.[1] ?? null
}

/**
 * O nome como o Mercado Pago aceita — e ele aceita MENOS do que parece.
 *
 * ─── Medido contra a API em 11/09/2026, e nao lido ────────────────────
 *
 * `POST /v1/customers` responde `400 invalid parameters` com
 * `cause: [{ code: 108, description: 'the last_name is invalid' }]` para:
 *
 *     JOSÉ            acento          RECUSADO
 *     André Gonçalves acento nos dois RECUSADO (as duas causas juntas)
 *     TESTE 10/09/26  digito e barra  RECUSADO
 *     3 IRMAOS LTDA   digito          RECUSADO
 *     SILVA JR.       ponto           RECUSADO
 *     J PERES & CIA   e-comercial     RECUSADO
 *     MARIA D'ARC     apostrofo       aceito
 *     TESTE-SILVA     hifen           aceito
 *     JOSE DA SILVA   so letras       aceito
 *
 * **O acento e o caso que custa caro**: metade dos nomes brasileiros tem um, e
 * a recusa vem como "invalid parameters" — que nao cita nome, nem campo, nem
 * caractere. Sem esta limpeza, cobrar um cliente chamado Jose ou uma empresa
 * com numero na razao social falha, e quem esta na tela nao tem como saber por
 * que. O acento e TIRADO (`JOSÉ` -> `JOSE`) em vez de o nome ser recusado:
 * quem paga reconhece o proprio nome sem o acento, e nao reconhece cobranca
 * nenhuma que nao existe.
 *
 * O mesmo nome vai para `/v1/customers` e para o `payer` do pagamento. O
 * segundo endpoint e mais tolerante (aceitou `TESTE 10/09/2026` na medicao),
 * e mandar duas grafias do mesmo cliente para o mesmo gateway e pedir para um
 * dia alguem procurar pela grafia que nao esta la.
 *
 * ─── Nome de uma palavra so ───────────────────────────────────────────
 *
 * Repete nos dois campos: `last_name` vazio e recusado pelo Mercado Pago, e um
 * cliente cadastrado como "MARIA" (sem sobrenome) e comum o bastante para nao
 * poder derrubar a emissao.
 */
function limparNomeParaMp(nome: string): string {
  return (nome ?? '')
    // A faixa dos acentos vai por `\p{Diacritic}` (escape), e nao pelos
    // caracteres combinantes escritos direto: eles sao INVISIVEIS no editor, e
    // este projeto ja quase embarcou um deles mais de uma vez.
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    // Sobra o que o Mercado Pago aceita: letra, espaco, hifen e apostrofo.
    .replace(/[^A-Za-z '-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function partirNome(nome: string): { first_name: string; last_name: string } {
  const partes = limparNomeParaMp(nome).split(' ').filter(Boolean)
  // Nome que nao sobrevive a limpeza e nome so de digitos ou simbolos. Vale o
  // mesmo do nome vazio: a cobranca sai com um rotulo generico, em vez de nao
  // sair.
  if (partes.length === 0) return { first_name: 'CLIENTE', last_name: 'CLIENTE' }
  const primeiro = partes[0] as string
  if (partes.length === 1) return { first_name: primeiro, last_name: primeiro }
  return { first_name: primeiro, last_name: partes.slice(1).join(' ') }
}

function corpoDoPagador(pagador: Pagador): Record<string, unknown> {
  const doc = so(pagador.documento)
  return {
    email: pagador.email,
    ...partirNome(pagador.nome),
    identification: { type: tipoDeDocumento(doc), number: doc },
    address: {
      zip_code: so(pagador.cep) || undefined,
      street_name: pagador.endereco || undefined,
      street_number: pagador.numero || undefined,
      neighborhood: pagador.bairro || undefined,
      city: pagador.cidade || undefined,
      federal_unit: pagador.uf || undefined,
    },
  }
}

/** O que o Mercado Pago devolve num pagamento, na parte que interessa. */
interface PagamentoMp {
  id?: number | string
  status?: string
  status_detail?: string
  transaction_amount?: number
  payment_method_id?: string
  date_of_expiration?: string
  external_reference?: string
  date_approved?: string
  transaction_details?: { external_resource_url?: string }
  barcode?: { content?: string }
  point_of_interaction?: {
    transaction_data?: { qr_code?: string; qr_code_base64?: string; ticket_url?: string }
  }
}

class AdaptadorMercadoPago implements GatewayDeCobranca {
  readonly chave = 'mercadopago'
  readonly nome = 'Mercado Pago'
  readonly capacidades = CAPACIDADES

  /**
   * `tenantId` existe para o AVISO DE PAGAMENTO, e nao para cobrar.
   *
   * Ver `notificationUrl` abaixo: o endereco do webhook carrega o id da
   * empresa, porque o corpo da notificacao nao diz de quem e a credencial.
   * Fica opcional para o teste poder montar o adaptador sobre um cliente falso
   * sem inventar empresa — e sem empresa a cobranca sai igual, so sem o aviso.
   */
  constructor(private readonly api: MercadoPagoCliente, private readonly tenantId?: bigint) {}

  // ── Pagador ─────────────────────────────────────────────────

  /**
   * Autentica contra o gateway, sem criar nada. Ver `testarConexao` na porta.
   */
  async testarConexao(): Promise<Resultado<{ ambiente: string; detalhe?: string }>> {
    const r = await this.api.testarConexao()
    if (!r.ok) return { ok: false, erro: r.erro ?? 'credencial recusada' }
    return {
      ok: true,
      dados: {
        ambiente: r.ambiente,
        detalhe: r.meios !== undefined ? `${r.meios} meios de pagamento habilitados` : undefined,
      },
    }
  }

  /**
   * O Mercado Pago TEM cadastro de cliente, e a busca e por e-mail.
   *
   * Nao ha busca por documento — entao a idempotencia que a porta pede
   * (mesmo CPF nao cria dois cadastros) so vale ate onde o e-mail for unico.
   * Cliente sem e-mail nao pode ser cadastrado, e por isso o e-mail e
   * obrigatorio aqui e nao nos outros gateways.
   */
  async garantirPagador(pagador: Pagador): Promise<Resultado<string>> {
    if (!pagador.email) {
      return { ok: false, erro: 'Cliente sem e-mail — o Mercado Pago identifica o pagador por ele.' }
      // ARMADILHA, medida em 11/09/2026: o MP recusa DOMINIOS que considera
      // invalidos, e nao so e-mail malformado. `@testuser.com` — o dominio dos
      // usuarios de teste dele proprio — volta como
      // `invalid domain user email` na criacao do cliente e como
      // `Payer email forbidden` na emissao. Sao dois erros diferentes para a
      // mesma causa, e nenhum deles diz "o dominio". Quem for homologar com
      // e-mail de teste perde a tarde nisso.
    }

    const busca = await this.api.chamar<{ results?: Array<{ id?: string }> }>(
      'GET',
      `/v1/customers/search?email=${encodeURIComponent(pagador.email)}`
    )
    const achado = idNaBusca(busca.data)
    if (achado) return { ok: true, dados: achado }

    const doc = so(pagador.documento)
    const criacao = await this.api.chamar<{ id?: string }>('POST', '/v1/customers', {
      email: pagador.email,
      ...partirNome(pagador.nome),
      identification: doc ? { type: tipoDeDocumento(doc), number: doc } : undefined,
    })
    if (!criacao.success || !criacao.data?.id) {
      return { ok: false, erro: criacao.error ?? 'Falha ao criar cliente no Mercado Pago.' }
    }
    return { ok: true, dados: String(criacao.data.id) }
  }

  // ── Cobranca ────────────────────────────────────────────────

  async criarCobranca(pedido: PedidoDeCobranca, _pagadorId: string): Promise<Resultado<CobrancaNoGateway>> {
    if (pedido.parcelas && pedido.parcelas > 1) {
      return naoSuportado('Mercado Pago', 'carnê (parcelamento com vencimentos programados)')
    }
    if (pedido.meio === 'cartao') {
      return naoSuportado('Mercado Pago', 'cobrança por cartão sem o token gerado no navegador do pagador')
    }

    const falta = faltaNoPagador(pedido.pagador, pedido.meio)
    if (falta) {
      return { ok: false, erro: `Mercado Pago exige ${falta} do pagador para emitir ${pedido.meio}.` }
    }

    const corpo = {
      // ATENCAO: o Mercado Pago conta em REAIS DECIMAIS, ao contrario de Efi e
      // Cora, que contam em centavos inteiros. Converter aqui cobraria cem
      // vezes o valor.
      transaction_amount: Number(pedido.valor.toFixed(2)),
      description: pedido.descricao,
      payment_method_id: MEIO_PARA_MP[pedido.meio] ?? 'bolbradesco',
      date_of_expiration: vencimentoParaMp(pedido.vencimento),
      external_reference: pedido.referenciaExterna,
      payer: corpoDoPagador(pedido.pagador),
      ...notificationUrl(this.tenantId),
    }

    const r = await this.api.chamar<PagamentoMp>('POST', '/v1/payments', corpo, pedido.referenciaExterna)
    if (!r.success || !r.data?.id) {
      return { ok: false, erro: r.error ?? 'Falha ao criar cobrança no Mercado Pago.' }
    }
    return { ok: true, dados: montarCobranca(r.data, pedido.meio) }
  }

  async consultarCobranca(chargeId: string): Promise<Resultado<CobrancaNoGateway>> {
    const r = await this.api.chamar<PagamentoMp>('GET', `/v1/payments/${encodeURIComponent(chargeId)}`)
    if (!r.success || !r.data?.id) {
      return { ok: false, erro: r.error ?? 'Cobrança não encontrada no Mercado Pago.' }
    }
    return { ok: true, dados: montarCobranca(r.data, 'indefinido') }
  }

  /**
   * Cancelar e MUDAR O STATUS, e nao chamar um endpoint proprio.
   *
   * `PUT /v1/payments/:id` com `status: cancelled`. So funciona em pagamento
   * ainda pendente: aprovado exige estorno (`/refunds`), que e outra coisa e
   * mexe em dinheiro que ja entrou.
   */
  async cancelarCobranca(chargeId: string): Promise<Resultado<void>> {
    const r = await this.api.chamar('PUT', `/v1/payments/${encodeURIComponent(chargeId)}`, {
      status: 'cancelled',
    })
    if (!r.success) return { ok: false, erro: r.error ?? 'Falha ao cancelar cobrança no Mercado Pago.' }
    return { ok: true, dados: undefined }
  }

  // ── Assinatura ──────────────────────────────────────────────

  /**
   * Assinatura sem plano: `/v1/preapproval` aceita a periodicidade direto.
   *
   * `back_url` e obrigatoria no Mercado Pago mesmo quando ninguem vai voltar
   * para lugar nenhum — e para onde o pagador e mandado depois de autorizar.
   * Usa a URL publica do painel, que ja e configuravel por instalacao.
   */
  async criarAssinatura(pedido: PedidoDeAssinatura, _pagadorId: string): Promise<Resultado<AssinaturaNoGateway>> {
    if (!pedido.pagador.email) {
      return { ok: false, erro: 'Cliente sem e-mail — o Mercado Pago exige o e-mail do assinante.' }
    }

    const r = await this.api.chamar<{ id?: string; status?: string; next_payment_date?: string }>(
      'POST',
      '/v1/preapproval',
      {
        reason: pedido.descricao.slice(0, 255),
        external_reference: pedido.referenciaExterna,
        payer_email: pedido.pagador.email,
        back_url: await urlDeRetorno(this.tenantId),
        auto_recurring: {
          frequency: MESES_POR_PERIODICIDADE[pedido.periodicidade],
          frequency_type: 'months',
          transaction_amount: Number(pedido.valor.toFixed(2)),
          currency_id: 'BRL',
          start_date: pedido.primeiroVencimento.toISOString(),
        },
      }
    )
    if (!r.success || !r.data?.id) {
      return { ok: false, erro: r.error ?? 'Falha ao criar assinatura no Mercado Pago.' }
    }

    return {
      ok: true,
      dados: {
        id: String(r.data.id),
        status: r.data.status ?? 'pending',
        proximoVencimento: r.data.next_payment_date?.slice(0, 10) ?? null,
      },
    }
  }

  async cancelarAssinatura(assinaturaId: string): Promise<Resultado<void>> {
    const r = await this.api.chamar('PUT', `/v1/preapproval/${encodeURIComponent(assinaturaId)}`, {
      status: 'cancelled',
    })
    if (!r.success) return { ok: false, erro: r.error ?? 'Falha ao cancelar assinatura no Mercado Pago.' }
    return { ok: true, dados: undefined }
  }

  // ── Webhook ─────────────────────────────────────────────────

  /**
   * O Mercado Pago avisa QUE mudou, sem dizer o que.
   *
   * O corpo e `{ action: 'payment.updated', data: { id } }` — nao ha status
   * nem valor. Por isso a leitura devolve `ConsultaNecessaria`, e nao um
   * evento: dizer "pago" so porque chegou `payment.updated` marcaria como paga
   * uma fatura que acabou de ser REJEITADA.
   *
   * A AUTENTICIDADE nao e conferida aqui — e de quem chama, em
   * `modules/webhooks` (`assinaturaMercadoPagoConfere`). Este metodo e
   * sincrono e sem I/O; misturar as duas coisas foi o que fez a conferencia
   * antiga comparar assinatura com segredo.
   */
  interpretarWebhook(payload: Record<string, unknown>): LeituraDeWebhook {
    const acao = String(payload.action ?? payload.type ?? '')
    if (!acao.startsWith('payment')) return null

    const dados = payload.data as Record<string, unknown> | undefined
    if (!dados?.id) return null

    return { referencia: String(dados.id), eventoOriginal: acao }
  }

  /** Consulta o pagamento que o webhook citou e traduz o que achou. */
  async resolverWebhook(pendencia: { referencia: string; eventoOriginal: string }): Promise<EventoDeCobranca | null> {
    const r = await this.api.chamar<PagamentoMp>(
      'GET',
      `/v1/payments/${encodeURIComponent(pendencia.referencia)}`
    )
    if (!r.success || !r.data?.id) return null

    const status = STATUS_PARA_RASTOR[String(r.data.status ?? '')] ?? null
    if (!status) return null

    return {
      chargeId: String(r.data.id),
      status,
      valorPago: status === 'pago' ? Number(r.data.transaction_amount ?? 0) : null,
      pagoEm: r.data.date_approved ? new Date(r.data.date_approved) : null,
      eventoOriginal: pendencia.eventoOriginal,
    }
  }
}

const MESES_POR_PERIODICIDADE: Record<PedidoDeAssinatura['periodicidade'], number> = {
  mensal: 1, bimestral: 2, trimestral: 3, semestral: 6, anual: 12,
}

/**
 * Para onde o pagador volta depois de autorizar a assinatura.
 *
 * Sai de `urlPublica` (que le `APP_URL`) e nao do codigo: dominio fixo aqui
 * mandaria o cliente da segunda instalacao para o painel da primeira — o
 * defeito que a v6.4.0 corrigiu em tres funcoes, e que a guarda de
 * portabilidade existe para pegar. `process.env` solto tambem e reprovado por
 * ela, entao nem a leitura da variavel mora aqui.
 *
 * Desde 24/09/2026 prefere o dominio proprio da empresa, quando ela tem um:
 * esta e a primeira pagina que o pagador ve DEPOIS de autorizar o debito, e
 * cair num dominio com outra marca logo apos pagar e onde a duvida "paguei
 * para quem?" nasce. Sem dominio proprio, `APP_URL`, como sempre foi.
 */
async function urlDeRetorno(tenantId?: bigint): Promise<string> {
  return urlPublica('/portal', await baseDoTenant(tenantId))
}

/** CPF ou CNPJ, como o Mercado Pago nomeia os dois. */
function tipoDeDocumento(doc: string): 'CPF' | 'CNPJ' {
  return doc.length === 14 ? 'CNPJ' : 'CPF'
}

/** O id do cliente ja cadastrado com este e-mail, se houver. */
function idNaBusca(resultado: { results?: Array<{ id?: string }> } | null): string | null {
  const achado = resultado?.results?.find((c) => c.id)?.id
  return achado ? String(achado) : null
}

/** Onde o pagador paga: a pagina do PIX, ou a do boleto. */
function linksDoPagamento(p: PagamentoMp): { linkPagamento: string | null; linkBoleto: string | null } {
  const boleto = p.transaction_details?.external_resource_url ?? null
  return {
    linkPagamento: p.point_of_interaction?.transaction_data?.ticket_url ?? boleto,
    linkBoleto: boleto,
  }
}
/** Os dados de PIX, quando o Mercado Pago os emitiu. */
function pixDoPagamento(p: PagamentoMp): DadosPix | null {
  const dados = p.point_of_interaction?.transaction_data
  if (!dados?.qr_code) return null
  return {
    copiaECola: dados.qr_code,
    qrcodeBase64: dados.qr_code_base64 ?? null,
    expiraEm: p.date_of_expiration ?? null,
  }
}

/**
 * Quando o Mercado Pago aprovou o pagamento.
 *
 * Descoberto em 11/09/2026, ao exercitar contra a API de teste: `date_approved`
 * vem no corpo, e era o MESMO campo que `resolverWebhook` ja lia. Eram duas
 * leituras da mesma resposta, e so uma sabia a data — a outra devolvia `null`
 * com o motivo escrito ("quem exercitar preenche aqui").
 *
 * Importa no worker `conferir-cobrancas`, que roda todo dia as 07:00 para
 * recuperar notificacao perdida: sem a data, quem grava cai no relogio do
 * momento, e um pagamento de sexta entra como de hoje. No dia 1o do mes isso
 * joga a receita para o mes errado.
 */
function dataDeAprovacao(p: PagamentoMp): Date | null {
  return p.date_approved ? new Date(p.date_approved) : null
}

function montarCobranca(p: PagamentoMp, meioPedido: MeioDePagamento): CobrancaNoGateway {
  return {
    id: String(p.id),
    status: STATUS_PARA_RASTOR[p.status ?? ''] ?? 'pendente',
    meio: MP_PARA_MEIO[p.payment_method_id ?? ''] ?? meioPedido,
    valor: Number(p.transaction_amount ?? 0),
    // O MP devolve ISO com fuso; a porta quer so o dia.
    vencimento: p.date_of_expiration?.slice(0, 10) ?? null,
    // Ver `dataDeAprovacao`: exercitar contra a API real mostrou o campo.
    pagoEm: dataDeAprovacao(p),
    ...linksDoPagamento(p),
    linhaDigitavel: p.barcode?.content ?? null,
    pix: pixDoPagamento(p),
  }
}

/**
 * Cada cobranca leva o endereco para onde o aviso de pagamento deve vir.
 *
 * ─── Por que a cobranca carrega o proprio aviso ───────────────────────
 *
 * O Mercado Pago tem DOIS caminhos para notificar: o webhook cadastrado no
 * painel dele (que vale para a conta inteira) e o `notification_url` que vai
 * em cada pagamento. O primeiro depende de alguem ter cadastrado o endereco
 * certo la — e errar isso **nao produz erro nenhum**: o cliente paga, a
 * notificacao nao chega, a fatura fica pendente para sempre e a regua continua
 * cobrando quem ja pagou. Foi o que aconteceu com o Asaas em 28/08/2026, sem
 * sintoma por dois dias.
 *
 * Indo na cobranca, o aviso nao depende de configuracao nenhuma: a cobranca
 * que o RASTOR criou sabe para onde avisar. Os dois caminhos convivem — se a
 * empresa tambem cadastrar o webhook no painel, a notificacao chega pelos dois
 * e o tratador e idempotente (ele consulta o gateway e so escreve quando o
 * estado MUDOU).
 *
 * O id da empresa vai no endereco porque o corpo da notificacao nao diz de
 * quem e a credencial — ver `urlDeWebhookDeCobranca`.
 */
function notificationUrl(tenantId?: bigint): { notification_url?: string } {
  if (tenantId === undefined) return {}
  return { notification_url: urlDeWebhookDeCobranca('mercadopago', tenantId) }
}

/** Monta o adaptador com a credencial DA EMPRESA. `null` quando nao configurou. */
export async function criarAdaptadorMercadoPago(tenantId: bigint): Promise<GatewayDeCobranca | null> {
  const cfg = await carregarConfigMercadoPago(tenantId)
  if (!cfg) return null
  return new AdaptadorMercadoPago(new MercadoPagoCliente(cfg), tenantId)
}

/** Exportado para teste: permite montar o adaptador sobre um cliente falso. */
export function adaptadorMercadoPagoCom(api: MercadoPagoCliente, tenantId?: bigint): GatewayDeCobranca {
  return new AdaptadorMercadoPago(api, tenantId)
}

export { type ConfigMercadoPago }
