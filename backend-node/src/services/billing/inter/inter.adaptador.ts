/**
 * Banco Inter falando a lingua do RASTOR.
 *
 * ─── ATENCAO: escrito contra a documentacao, ainda NAO exercitado ─────
 *
 * Nao havia conta PJ no Inter quando este arquivo foi escrito (23/08/2026).
 * Os testes o exercitam sobre cliente FALSO e provam a TRADUCAO; nao provam os
 * nomes de campo. `registro.ts` o marca `exercitado: false`.
 *
 * ─── O que o Inter faz diferente ──────────────────────────────────────
 *
 * - **`seuNumero` e a chave de reconciliacao.** E o nosso identificador dentro
 *   do Inter, e cabe 15 caracteres. E onde a `referenciaExterna` da porta mora.
 * - **Reais decimais**, como o Mercado Pago — e nao centavos, como Cora e Efi.
 * - **Endereco do pagador e obrigatorio**, inteiro.
 * - **Cancelar chama-se "baixar"**, e exige um MOTIVO. Sem ele o Inter recusa.
 * - **Sem carne e sem assinatura** nesta API. Cartao e produto separado.
 */

import {
  type AssinaturaNoGateway, type Capacidades, type CobrancaNoGateway, type ConsultaNecessaria,
  type EstadoDoWebhook, type EventoDeCobranca, type GatewayDeCobranca, type LeituraDeWebhook,
  type MeioDePagamento, type Pagador, type PedidoDeAssinatura, type PedidoDeCobranca,
  type Resultado, type StatusDeCobranca, naoSuportado,
} from '../porta.js'
import { InterCliente, type ConfigInter } from './inter-cliente.js'
import { carregarConfigInter } from './inter-config.js'

const CAPACIDADES: Capacidades = {
  boleto: true, pix: true,
  cartao: false, assinatura: false, carne: false,
  cancelamento: true, consulta: true, webhook: true,
}

/**
 * Status do Inter -> status do RASTOR.
 *
 * `EXPIRADO` e `CANCELADO` sao coisas diferentes para o Inter e a mesma para
 * o RASTOR: nos dois casos a cobranca morreu sem ter sido paga. `EM_PROCESSAMENTO`
 * e o estado logo apos a emissao, antes de o boleto existir no banco — e
 * pendente, e nao erro.
 */
const STATUS_PARA_RASTOR: Record<string, StatusDeCobranca> = {
  EM_PROCESSAMENTO: 'pendente',
  A_RECEBER: 'pendente',
  EMITIDO: 'pendente',
  ATRASADO: 'atrasado',
  VENCIDO: 'atrasado',
  RECEBIDO: 'pago',
  PAGO: 'pago',
  MARCADO_RECEBIDO: 'pago',
  CANCELADO: 'cancelado',
  EXPIRADO: 'cancelado',
}

/**
 * As pausas entre uma consulta e a seguinte, enquanto o boleto registra.
 *
 * Crescentes: o caso comum resolve na primeira ou na segunda, e as ultimas so
 * existem para o dia em que o Inter estiver lento — perguntar de 200 em 200ms
 * gastaria o limite de 120 consultas/minuto sem apressar nada do outro lado.
 */
const ESPERAS_DO_REGISTRO_MS = [800, 1500, 2500, 3500] as const

const dormir = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms) })

/**
 * Ainda falta ao cliente COMO pagar isto?
 *
 * O boleto do Inter e hibrido (bolepix): linha digitavel e copia-e-cola nascem
 * do mesmo registro. Mesmo assim a pergunta considera o meio PEDIDO, e nao os
 * dois sempre — quem pediu boleto nao pode ficar esperando um PIX que talvez
 * nunca venha, e ele nao vem quando a conta nao tem chave Pix cadastrada
 * (medido na Cora em 16/09/2026: `emv` nulo, e nao era defeito do adaptador).
 *
 * Esperar pelos dois faria TODA emissao de uma conta sem chave Pix gastar o
 * orcamento inteiro, em silencio.
 */
function faltaComoPagar(c: CobrancaNoGateway, meio: MeioDePagamento): boolean {
  if (meio === 'pix') return !c.pix?.copiaECola
  return !c.linhaDigitavel
}

const so = (v: string | null | undefined): string => (v ?? '').replace(/\D/g, '')

/** O Inter espera AAAA-MM-DD. */
const dia = (d: Date): string => d.toISOString().slice(0, 10)

/**
 * `seuNumero` cabe 15 caracteres.
 *
 * Referencia maior e recusada pelo Inter — e cortar no fim (e nao no comeco)
 * preserva o prefixo, que e o que identifica a origem. Uma referencia cortada
 * ainda reconcilia; uma recusada nem chega a existir.
 */
function seuNumero(referencia: string): string {
  return referencia.slice(0, 15)
}

function corpoDoPagador(pagador: Pagador): Record<string, unknown> {
  const doc = so(pagador.documento)
  return {
    cpfCnpj: doc,
    tipoPessoa: doc.length === 14 ? 'JURIDICA' : 'FISICA',
    nome: pagador.nome.slice(0, 100),
    endereco: (pagador.endereco ?? '').slice(0, 100),
    numero: pagador.numero ?? undefined,
    bairro: pagador.bairro ?? undefined,
    cidade: (pagador.cidade ?? '').slice(0, 60),
    uf: pagador.uf ?? '',
    cep: so(pagador.cep),
    email: pagador.email ?? undefined,
    ddd: so(pagador.telefone).slice(0, 2) || undefined,
    telefone: so(pagador.telefone).slice(2) || undefined,
  }
}

/**
 * O Inter exige endereco completo. Recusar aqui, dizendo o que falta, evita um
 * 400 com mensagem generica que ninguem consegue agir sobre.
 */
function faltaNoPagador(pagador: Pagador): string | null {
  if (!so(pagador.documento)) return 'CPF/CNPJ'
  if (!pagador.nome?.trim()) return 'nome'
  if (!pagador.endereco) return 'endereço'
  if (!pagador.cidade) return 'cidade'
  if (!pagador.uf) return 'UF'
  if (so(pagador.cep).length !== 8) return 'CEP'
  return null
}

interface CobrancaInter {
  codigoSolicitacao?: string
  seuNumero?: string
  situacao?: string
  valorNominal?: number
  dataVencimento?: string
  cobranca?: { codigoSolicitacao?: string; situacao?: string; valorNominal?: number; dataVencimento?: string; seuNumero?: string }
  boleto?: { linhaDigitavel?: string; codigoBarras?: string; nossoNumero?: string }
  pix?: { pixCopiaECola?: string; txid?: string }
}

/** O que `GET /cobranca/v3/cobrancas/webhook` devolve quando ha um cadastrado. */
interface WebhookInter {
  webhookUrl?: string
  criacao?: string
}

class AdaptadorInter implements GatewayDeCobranca {
  readonly chave = 'inter'
  readonly nome = 'Banco Inter'
  readonly capacidades = CAPACIDADES

  constructor(
    private readonly api: InterCliente,
    /**
     * As pausas da espera do registro, injetaveis SO para teste.
     *
     * Sem isto, cada teste de emissao sobre cliente falso dormiria os ~8s
     * inteiros — 19 testes viraram 25 segundos quando a espera entrou. Suite
     * lenta nao e so incomodo: e o que faz alguem "consertar" a espera zerando
     * a constante de PRODUCAO, e ai a espera some para o cliente junto.
     * `espera-do-registro.test.ts` cobra que o padrao continue real.
     */
    private readonly esperasMs: readonly number[] = ESPERAS_DO_REGISTRO_MS
  ) {}

  // ── Pagador ─────────────────────────────────────────────────

  /**
   * Autentica contra o gateway, sem criar nada. Ver `testarConexao` na porta.
   */
  async testarConexao(): Promise<Resultado<{ ambiente: string; detalhe?: string }>> {
    const r = await this.api.testarConexao()
    if (!r.ok) return { ok: false, erro: r.erro ?? 'credencial recusada' }
    return { ok: true, dados: { ambiente: r.ambiente } }
  }

  /** O Inter tambem nao tem cadastro de cliente: o pagador vai em cada cobranca. */
  async garantirPagador(pagador: Pagador): Promise<Resultado<string>> {
    const falta = faltaNoPagador(pagador)
    if (falta) return { ok: false, erro: `Banco Inter exige ${falta} do pagador.` }
    return { ok: true, dados: so(pagador.documento) }
  }

  // ── Cobranca ────────────────────────────────────────────────

  async criarCobranca(pedido: PedidoDeCobranca, _pagadorId: string): Promise<Resultado<CobrancaNoGateway>> {
    const impedimento = impedimentoParaEmitir(pedido)
    if (impedimento) return impedimento

    const corpo = {
      seuNumero: seuNumero(pedido.referenciaExterna),
      // Reais decimais, como o Mercado Pago — e NAO centavos, como Cora e Efi.
      valorNominal: Number(pedido.valor.toFixed(2)),
      dataVencimento: dia(pedido.vencimento),
      // Dias apos o vencimento em que o boleto ainda pode ser pago. Zero faria
      // o boleto morrer no dia seguinte ao vencimento, e cliente que paga com
      // um dia de atraso e a regra, nao a excecao.
      numDiasAgenda: 30,
      pagador: corpoDoPagador(pedido.pagador),
      mensagem: { linha1: pedido.descricao.slice(0, 78) },
    }

    const r = await this.api.chamar<CobrancaInter>('POST', '/cobranca/v3/cobrancas', corpo)
    if (!r.success || !r.data?.codigoSolicitacao) {
      return { ok: false, erro: r.error ?? 'Falha ao emitir cobrança no Banco Inter.' }
    }

    return this.esperarRegistro(String(r.data.codigoSolicitacao), pedido)
  }

  /**
   * Espera o boleto FICAR REGISTRADO — e nao so nascer.
   *
   * ─── A emissao do Inter e assincrona, e isso muda o que "emitir" quer
   *     dizer ───────────────────────────────────────────────────────────
   *
   * O `POST /cobranca/v3/cobrancas` devolve APENAS o `codigoSolicitacao`. A
   * propria documentacao diz, com todas as letras: *"A inclusao e assincrona,
   * entao voce recebera um codigo identificador unico da cobranca, que devera
   * ser utilizado para atualizar a cobranca em seu sistema de forma ativa,
   * atraves de consulta, ou de forma passiva, via Webhook."* Linha digitavel,
   * codigo de barras e copia-e-cola PIX so existem depois que o registro
   * termina — ate la a situacao e `EM_PROCESSAMENTO`.
   *
   * A versao anterior consultava UMA vez, imediatamente. Quase sempre isso
   * pega a cobranca ainda em processamento, e o efeito nao e um erro: e uma
   * cobranca gravada **sem nada que o cliente possa pagar**. E `emitir()`
   * manda e-mail e WhatsApp logo depois — o cliente receberia a cobranca de
   * uma fatura que nao da para quitar, e a regua seguiria contando os dias.
   *
   * ─── Por que esperar, e nao devolver e deixar para depois ────────────
   *
   * Existem dois caminhos que preenchem o que faltou — `sincronizar` na tela e
   * `conferir-cobrancas` as 07:00 — e nenhum dos dois chega a tempo do AVISO,
   * que sai na mesma chamada. Esperar alguns segundos aqui e o que faz a
   * mensagem ao cliente nascer com o que ele precisa.
   *
   * ─── O que NAO se faz: falhar ────────────────────────────────────────
   *
   * Esgotado o orcamento, devolve o que ha, com `ok`. A cobranca JA EXISTE no
   * banco a partir do `POST` — recusar aqui deixaria um boleto registrado no
   * Inter sem `provider_id` gravado deste lado, e a reemissao criaria um
   * SEGUNDO boleto da mesma fatura (o Inter nao tem chave de idempotencia na
   * cobranca v3). Boleto orfao e pior que boleto sem linha digitavel: o
   * segundo se conserta consultando, o primeiro ninguem acha.
   *
   * ─── Os intervalos ───────────────────────────────────────────────────
   *
   * MEDIDOS na homologacao de 16/09/2026, e nao escolhidos no papel — ver o
   * resumo de `scripts/exercicio-inter.mjs`, que imprime quantas tentativas
   * cada emissao precisou. Somam ~8s no pior caso.
   */
  private async esperarRegistro(
    chargeId: string,
    pedido: PedidoDeCobranca
  ): Promise<Resultado<CobrancaNoGateway>> {
    let ultima: CobrancaNoGateway | null = null

    for (let i = 0; i <= this.esperasMs.length; i++) {
      // Sequencial de proposito: e uma espera, e paralelizar nao faria sentido.
      const detalhe = await this.consultarCobranca(chargeId)
      if (detalhe.ok) {
        ultima = detalhe.dados
        if (!faltaComoPagar(detalhe.dados, pedido.meio)) return detalhe
      }

      const espera = this.esperasMs[i]
      if (espera !== undefined) await dormir(espera)
    }

    // Nem a consulta funcionou: devolve o minimo com o id, que e o que impede
    // o boleto orfao descrito acima.
    return {
      ok: true,
      dados: ultima ?? {
        id: chargeId,
        status: 'pendente',
        meio: pedido.meio === 'indefinido' ? 'boleto' : pedido.meio,
        valor: pedido.valor,
        vencimento: dia(pedido.vencimento),
        // Cobranca recem-criada nao esta paga.
        pagoEm: null,
        linkPagamento: null, linkBoleto: null, linhaDigitavel: null, pix: null,
      },
    }
  }

  async consultarCobranca(chargeId: string): Promise<Resultado<CobrancaNoGateway>> {
    const r = await this.api.chamar<CobrancaInter>(
      'GET',
      `/cobranca/v3/cobrancas/${encodeURIComponent(chargeId)}`
    )
    if (!r.success || !r.data) {
      return { ok: false, erro: r.error ?? 'Cobrança não encontrada no Banco Inter.' }
    }
    return { ok: true, dados: montarCobranca(r.data, chargeId) }
  }

  /**
   * "Cancelar" no Inter chama-se BAIXAR, e exige um motivo.
   *
   * `ACERTOS` e o motivo generico para baixa administrativa. Sem o campo, o
   * Inter recusa a requisicao — e o erro fala de campo obrigatorio, nao de
   * cancelamento.
   */
  async cancelarCobranca(chargeId: string): Promise<Resultado<void>> {
    const r = await this.api.chamar(
      'POST',
      `/cobranca/v3/cobrancas/${encodeURIComponent(chargeId)}/cancelar`,
      { motivoCancelamento: 'ACERTOS' }
    )
    if (!r.success) return { ok: false, erro: r.error ?? 'Falha ao cancelar cobrança no Banco Inter.' }
    return { ok: true, dados: undefined }
  }

  // ── Assinatura ──────────────────────────────────────────────

  async criarAssinatura(_p: PedidoDeAssinatura, _id: string): Promise<Resultado<AssinaturaNoGateway>> {
    return naoSuportado('Banco Inter', 'assinatura recorrente gerida pelo gateway')
  }

  async cancelarAssinatura(_id: string): Promise<Resultado<void>> {
    return naoSuportado('Banco Inter', 'assinatura recorrente gerida pelo gateway')
  }

  // ── Webhook ─────────────────────────────────────────────────

  /**
   * O Inter manda o evento com situacao e valor, mas o identificador que ele
   * cita e o `codigoSolicitacao` — o mesmo que a emissao devolveu. Nao ha
   * segunda chamada necessaria no caso comum.
   *
   * Quando falta a situacao (ha eventos de aviso sem ela), devolve
   * `ConsultaNecessaria` em vez de adivinhar: dizer "pago" por omissao
   * marcaria como paga uma cobranca que so mudou de mensagem.
   */
  interpretarWebhook(recebido: Record<string, unknown>): LeituraDeWebhook {
    const payload = primeiroEvento(recebido)
    const cobranca = (payload.cobranca ?? payload) as Record<string, unknown>
    const id = cobranca.codigoSolicitacao ?? payload.codigoSolicitacao
    if (!id) return null

    const situacao = String(cobranca.situacao ?? payload.situacao ?? '')
    const status = STATUS_PARA_RASTOR[situacao]
    if (!status) return { referencia: String(id), eventoOriginal: `inter.${situacao || 'sem_situacao'}` }

    return {
      chargeId: String(id),
      status,
      valorPago: valorRecebido(status, cobranca),
      pagoEm: dataDoRecebimento(cobranca),
      eventoOriginal: `inter.${situacao}`,
    }
  }

  /**
   * O Inter ainda vai nos avisar quando alguem pagar?
   *
   * ─── Aqui a pergunta e mais necessaria do que nos outros ───────────
   *
   * O Inter **nao tem painel de webhook**: o endereco so entra por API
   * (`PUT /cobranca/v3/cobrancas/webhook`). Entao ninguem "ve" o webhook em
   * lugar nenhum — nem para conferir, nem para desconfiar. E so ha UM por
   * conta: registrar outro SUBSTITUI o que estava la, sem aviso.
   *
   * Junte as duas coisas e o estado silencioso fica facil de alcancar: outro
   * sistema da mesma empresa registra o webhook dele, o nosso some, e a partir
   * dali o cliente paga, a fatura segue pendente e a regua persegue quem ja
   * pagou. Nao ha erro, nao ha requisicao — o silencio E o defeito, como no
   * incidente do Asaas em 28/08/2026.
   *
   * ─── 404 nao e falha ───────────────────────────────────────────────
   *
   * Sem webhook cadastrado o Inter responde 404, e isso e uma RESPOSTA: a
   * conta esta muda. Trata-lo como erro faria o vigia classificar o Inter como
   * "nao verificavel" — que nao acusa e nao absolve — justamente no caso que
   * ele existe para acusar.
   */
  async estadoDoWebhook(): Promise<Resultado<EstadoDoWebhook>> {
    const r = await this.api.chamar<WebhookInter>('GET', '/cobranca/v3/cobrancas/webhook')

    if (r.http_code === 404) {
      return { ok: true, dados: { ativo: false, url: null, motivo: 'nenhum webhook cadastrado na conta' } }
    }
    if (!r.success) return { ok: false, erro: r.error ?? 'Nao foi possivel consultar o webhook no Banco Inter.' }

    const url = (r.data?.webhookUrl ?? '').trim()
    if (!url) {
      return { ok: true, dados: { ativo: false, url: null, motivo: 'a conta respondeu sem webhookUrl' } }
    }
    return { ok: true, dados: { ativo: true, url } }
  }

  /**
   * Cadastra o endereco que o Inter vai chamar.
   *
   * ─── Por que isto existe na porta, e so aqui ───────────────────────
   *
   * Nos outros quatro o webhook se cadastra no painel do gateway, e por isso
   * nunca foi trabalho do RASTOR. No Inter **nao ha painel**: quem nao chamar
   * este endpoint fica sem aviso para sempre. Deixar isso para um script de
   * bastidor faria a configuracao depender de alguem com acesso ao servidor —
   * e a empresa que liga o gateway pela tela nao teria como saber que falta um
   * passo invisivel.
   *
   * ─── A URL NAO vem de quem chama ───────────────────────────────────
   *
   * Ela e montada por `urlDeWebhookDeCobranca` a partir de `APP_URL` e do id
   * da empresa da sessao. Aceitar endereco no corpo da requisicao seria deixar
   * um admin apontar o aviso de pagamento para fora, ou — mais provavel e
   * igualmente ruim — para o id de OUTRA empresa, e ai a notificacao chega no
   * tenant errado, o tratador consulta uma cobranca que nao e dele, nao acha e
   * nao atualiza nada. Falha silenciosa, que e a unica que a regua transforma
   * em cobranca de quem ja pagou. E a armadilha registrada na Cora, fechada
   * aqui por construcao.
   */
  async registrarWebhook(url: string): Promise<Resultado<{ url: string }>> {
    const r = await this.api.chamar('PUT', '/cobranca/v3/cobrancas/webhook', { webhookUrl: url })
    if (!r.success) {
      return { ok: false, erro: r.error ?? 'Falha ao cadastrar o webhook no Banco Inter.' }
    }
    return { ok: true, dados: { url } }
  }

  /** Consulta quando o evento nao trouxe situacao reconhecivel. */
  async resolverWebhook(pendencia: ConsultaNecessaria): Promise<EventoDeCobranca | null> {
    const r = await this.consultarCobranca(pendencia.referencia)
    if (!r.ok) return null
    return {
      chargeId: r.dados.id,
      status: r.dados.status,
      valorPago: r.dados.status === 'pago' ? r.dados.valor : null,
      pagoEm: null,
      eventoOriginal: pendencia.eventoOriginal,
    }
  }
}

/**
 * O que o Inter recusa ANTES de tentar emitir.
 *
 * Reunido num lugar so para que a razao de cada recusa seja legivel: carne e
 * cartao nao existem nesta API, e endereco incompleto volta como 400
 * generico que ninguem consegue agir sobre.
 */
function impedimentoParaEmitir(pedido: PedidoDeCobranca): Resultado<CobrancaNoGateway> | null {
  if (pedido.parcelas && pedido.parcelas > 1) {
    return naoSuportado('Banco Inter', 'carnê (a API de cobrança não parcela)')
  }
  if (pedido.meio === 'cartao') return naoSuportado('Banco Inter', 'cobrança por cartão')

  const falta = faltaNoPagador(pedido.pagador)
  if (falta) return { ok: false, erro: `Banco Inter exige ${falta} do pagador.` }
  return null
}

/**
 * O corpo do aviso, quando ele vem dentro de uma LISTA.
 *
 * O Inter entrega webhook em lote nas outras APIs dele (o de Pix e um array), e
 * um corpo em lista lido como objeto nao da erro: `payload.codigoSolicitacao`
 * devolve `undefined`, `interpretarWebhook` responde `null` e o aviso e
 * DESCARTADO em silencio — o cliente pagou e a fatura fica pendente para
 * sempre, que e exatamente o desfecho que este caminho existe para evitar.
 *
 * Aceitar as duas formas custa tres linhas. Uma so — sem a lista — custaria a
 * baixa de todo pagamento, e o sintoma seria a ausencia de sintoma.
 *
 * So o PRIMEIRO da lista: quem chama trata um evento por requisicao, e inventar
 * um laco aqui esconderia dos demais a consulta ao gateway que protege o
 * dinheiro. Se a medicao mostrar lote de verdade, o laco e de quem chama.
 */
function primeiroEvento(recebido: Record<string, unknown>): Record<string, unknown> {
  if (!Array.isArray(recebido)) return recebido
  const primeiro = (recebido as unknown[])[0]
  return primeiro && typeof primeiro === 'object' ? (primeiro as Record<string, unknown>) : {}
}

/** A cobranca vem aninhada na consulta e no primeiro nivel na emissao. */
function nucleoDaCobranca(r: CobrancaInter): NonNullable<CobrancaInter['cobranca']> {
  return r.cobranca ?? r
}
/** Quanto entrou. `null` fora de `pago`: zero diria que pagou nada. */
function valorRecebido(status: StatusDeCobranca, cobranca: Record<string, unknown>): number | null {
  if (status !== 'pago') return null
  const valor = cobranca.valorTotalRecebido ?? cobranca.valorNominal
  return valor == null ? null : Number(valor)
}

/**
 * A data do pagamento, e `null` em qualquer outro estado.
 *
 * So em `pago` de proposito: o `dataSituacao` de uma cobranca CANCELADA e a
 * data do cancelamento, e grava-la como data de pagamento seria pior que nao
 * ter nada — o lancamento nasceria com uma data que ninguem consegue explicar.
 */
function quandoFoiPago(status: StatusDeCobranca, cobranca: Record<string, unknown>): Date | null {
  return status === 'pago' ? dataDoRecebimento(cobranca) : null
}

/** Quando o Inter registrou o recebimento. */
function dataDoRecebimento(cobranca: Record<string, unknown>): Date | null {
  const quando = cobranca.dataHoraSituacao ?? cobranca.dataSituacao
  if (typeof quando !== 'string' || !quando) return null
  return quando.length === 10 ? new Date(`${quando}T12:00:00Z`) : new Date(quando)
}

/**
 * A consulta do Inter devolve a cobranca ANINHADA em `cobranca`, com `boleto`
 * e `pix` ao lado. A emissao devolve tudo no primeiro nivel. Aceitar os dois
 * formatos evita um adaptador que so funciona num dos caminhos.
 */
function montarCobranca(r: CobrancaInter, idPedido: string): CobrancaNoGateway {
  const c = nucleoDaCobranca(r)
  const copiaECola = r.pix?.pixCopiaECola
  const status = STATUS_PARA_RASTOR[c.situacao ?? ''] ?? 'pendente'

  return {
    id: String(c.codigoSolicitacao ?? idPedido),
    status,
    meio: 'boleto',
    valor: Number(c.valorNominal ?? 0),
    vencimento: c.dataVencimento ?? null,
    /**
     * A data em que o Inter registrou o recebimento.
     *
     * Ate 16/09/2026 era `null` FIXO, com o motivo escrito: o adaptador estava
     * `exercitado: false` e inventar o nome do campo produziria data errada,
     * que e pior que data nenhuma. O exercicio deste dia respondeu qual e o
     * campo, entao a ressalva saiu junto com a ignorancia que a justificava.
     *
     * Por que importa: `conferir-cobrancas` roda as 07:00 justamente para
     * recuperar aviso PERDIDO, e ali o pagamento pode ter acontecido dias
     * antes. Sem esta data o lancamento nasce com a de hoje e entra na
     * competencia errada — foi o defeito irmao corrigido no Mercado Pago
     * (v6.8.37), que ja lia a data no webhook e a descartava na consulta.
     *
     * So em `pago`: o `dataSituacao` de uma cobranca cancelada e a data do
     * cancelamento, e grava-la como pagamento seria pior que nao ter nada.
     */
    pagoEm: quandoFoiPago(status, c as Record<string, unknown>),
    // O Inter nao hospeda pagina de pagamento: o que ha e o PDF, buscado por
    // outro endpoint. Nulo aqui e honesto — inventar um link daria 404.
    linkPagamento: null,
    linkBoleto: null,
    linhaDigitavel: r.boleto?.linhaDigitavel ?? null,
    pix: copiaECola ? { copiaECola, qrcodeBase64: null, expiraEm: null } : null,
  }
}

/** Monta o adaptador com a credencial DA EMPRESA. `null` quando nao configurou. */
export async function criarAdaptadorInter(tenantId: bigint): Promise<GatewayDeCobranca | null> {
  const cfg = await carregarConfigInter(tenantId)
  if (!cfg) return null
  return new AdaptadorInter(new InterCliente(cfg))
}

/** Exportado para teste: permite montar o adaptador sobre um cliente falso. */
export function adaptadorInterCom(
  api: InterCliente,
  esperasMs: readonly number[] = ESPERAS_DO_REGISTRO_MS
): GatewayDeCobranca {
  return new AdaptadorInter(api, esperasMs)
}

/** Exportado para a guarda que impede a espera de producao de virar zero. */
export { ESPERAS_DO_REGISTRO_MS }

export { type ConfigInter }
