/**
 * O CONTRATO QUE TODO GATEWAY DE COBRANCA CUMPRE.
 *
 * ─── Por que existe ───────────────────────────────────────────────────
 *
 * Ate 21/08/2026 o modulo de cobranca ERA o Asaas. `emitirCobranca`,
 * `sincronizarCobranca` e `registrarPagamento` recebiam `tenantId` e falavam
 * Asaas diretamente — nome de campo, formato de data, vocabulario de status.
 * Acrescentar Mercado Pago, Cora, Banco Inter ou Efi significaria um `if` por
 * gateway em cada uma dessas funcoes, e o quinto `if` e onde o comportamento
 * comeca a divergir sem ninguem notar.
 *
 * Aqui o sistema fala UMA lingua. Cada gateway traduz a dele, no proprio
 * arquivo, e nada fora do adaptador sabe que ele existe.
 *
 * ─── Como acrescentar um gateway ──────────────────────────────────────
 *
 *   1. `services/billing/<nome>/<nome>.adaptador.ts` implementando
 *      `GatewayDeCobranca`;
 *   2. uma entrada em `services/billing/registro.ts`.
 *
 * Nada mais. Rota, tela, webhook e regua ja funcionam por este contrato.
 *
 * ─── O que o contrato deliberadamente NAO esconde ─────────────────────
 *
 * `capacidades`. Fingir que todo gateway faz tudo obriga cada um a inventar um
 * "nao suportado" na hora do uso — e a tela so descobre depois de o operador
 * clicar. Declarar o que se sabe fazer deixa a tela oferecer so o possivel.
 */

/** O que o pagador escolhe. `indefinido` deixa o gateway oferecer as opcoes. */
export type MeioDePagamento = 'boleto' | 'pix' | 'cartao' | 'indefinido'

/**
 * O vocabulario de status DO RASTOR.
 *
 * Cada gateway tem o seu — o Asaas fala PENDING/RECEIVED/OVERDUE, o Mercado
 * Pago fala approved/rejected. Traduzir na fronteira e o que impede o resto do
 * sistema de aprender cinco vocabularios.
 *
 * `estornado` e separado de `cancelado` de proposito: cancelado nunca foi pago,
 * estornado foi pago e o dinheiro voltou. Somar os dois esconde chargeback.
 */
export type StatusDeCobranca = 'pendente' | 'pago' | 'atrasado' | 'cancelado' | 'estornado'

/** Quem paga. O gateway decide o que exige — CPF costuma ser obrigatorio. */
export interface Pagador {
  nome: string
  documento: string | null
  email: string | null
  telefone: string | null
  cep?: string | null
  endereco?: string | null
  numero?: string | null
  bairro?: string | null
  cidade?: string | null
  uf?: string | null
}

export interface PedidoDeCobranca {
  valor: number
  vencimento: Date
  descricao: string
  /**
   * O id da fatura no RASTOR, guardado no gateway.
   *
   * E por ele que se reconcilia a mao quando alguem precisa conferir no painel
   * do gateway de qual fatura veio um lancamento.
   */
  referenciaExterna: string
  meio: MeioDePagamento
  pagador: Pagador
  /**
   * Carne: numero de parcelas. Ausente ou 1 e cobranca unica.
   *
   * O gateway decide como representa — o Asaas cria um `installment` que gera
   * N cobrancas com vencimento mensal. Quem chama nao precisa saber disso.
   */
  parcelas?: number
  /** Valor de CADA parcela quando ha carne. Sem ele, divide `valor` por `parcelas`. */
  valorDaParcela?: number
}

/** Os dados do PIX. Existem so quando o meio e PIX e o gateway ja os emitiu. */
export interface DadosPix {
  /** O "copia e cola" — o payload EMV que o app do banco le. */
  copiaECola: string
  /**
   * A IMAGEM do QR Code, em UMA das duas formas que os gateways usam:
   *
   *   - base64 puro de um PNG (Asaas, Mercado Pago);
   *   - o data URI inteiro (**Efi**: `data:image/svg+xml;base64,...`, medido
   *     em producao em 16/09/2026).
   *
   * O nome ficou do primeiro caso e engana; normalizar para um so formato nao
   * da, porque o TIPO da imagem so viaja dentro do data URI, e a da Efi e SVG.
   * Por isso quem monta a `<img>` pergunta antes de prefixar — ver
   * `fonteDoQrCode` no painel e `efi/qrcode-do-pix.test.ts`.
   *
   * Nulo quando o gateway nao devolve imagem (Cora, Inter: so o copia-e-cola).
   */
  qrcodeBase64: string | null
  expiraEm: string | null
}

export interface CobrancaNoGateway {
  id: string
  status: StatusDeCobranca
  meio: MeioDePagamento
  valor: number
  /** AAAA-MM-DD. */
  vencimento: string | null
  /**
   * Quando o gateway diz que a cobranca foi paga. `null` quando nao foi.
   *
   * ─── Por que a consulta precisa carregar isto ─────────────────────
   *
   * O webhook traz a data no corpo, mas a consulta e o UNICO caminho de
   * `conferir-cobrancas`, o worker que roda todo dia as 07:00 para recuperar
   * notificacao perdida. Sem este campo ele so sabe "esta pago", e quem
   * grava cai no relogio do momento: um pagamento de sexta entra como de
   * hoje, e no dia 1o do mes isso joga a receita para o mes errado.
   *
   * Obrigatorio, e nao opcional, de proposito: gateway novo que esqueca de
   * preencher nao compila, em vez de silenciosamente datar tudo como hoje.
   */
  pagoEm: Date | null
  /** Pagina de pagamento hospedada pelo gateway. */
  linkPagamento: string | null
  linkBoleto: string | null
  linhaDigitavel: string | null
  pix: DadosPix | null
  /** Quando ha carne: os ids das demais parcelas, se o gateway os devolve. */
  parcelas?: string[]
}

export interface PedidoDeAssinatura {
  valor: number
  /** Primeiro vencimento. Os seguintes o gateway calcula pela periodicidade. */
  primeiroVencimento: Date
  periodicidade: 'mensal' | 'bimestral' | 'trimestral' | 'semestral' | 'anual'
  descricao: string
  referenciaExterna: string
  meio: MeioDePagamento
  pagador: Pagador
}

export interface AssinaturaNoGateway {
  id: string
  status: string
  proximoVencimento: string | null
}

/**
 * O que um webhook diz, traduzido.
 *
 * `null` em `interpretarWebhook` significa "este payload nao e meu" ou "e um
 * evento que nao muda dinheiro" — e nao erro. Tratar os dois como falha faria
 * o gateway reenviar para sempre um evento que ninguem precisava.
 */
export interface EventoDeCobranca {
  chargeId: string
  status: StatusDeCobranca
  valorPago: number | null
  pagoEm: Date | null
  /** O evento cru do gateway, para o log dizer o que chegou. */
  eventoOriginal: string
}

/**
 * "Algo mudou, mas eu nao disse o que" — e preciso perguntar ao gateway.
 *
 * ─── Por que isto existe (23/08/2026) ─────────────────────────────────
 *
 * `interpretarWebhook` foi escrita contra Asaas e Mercado Pago, que mandam o
 * evento inteiro no corpo. Nem todo gateway faz isso:
 *
 *   - a **Cora** manda o POST **com o corpo VAZIO** (`content-length: 0`). O
 *     que chega sao cabecalhos: `webhook-event-type: invoice.paid` e
 *     `webhook-resource-id`. Quanto entrou e quando, so consultando a fatura;
 *   - a **Efi** manda um **token de notificacao**, e o conteudo sai em
 *     `GET /v1/notification/:token`.
 *
 * A saida NAO foi tornar `interpretarWebhook` assincrona. Ela continua
 * sincrona e sem I/O de proposito — a autenticacao e a gravacao sao de quem
 * chama, e um adaptador que fizesse as duas coisas teria de conhecer o banco.
 * Em vez disso ela pode dizer "preciso perguntar", e `resolverWebhook` — que
 * e do adaptador, e so do adaptador — faz a pergunta.
 */
export interface ConsultaNecessaria {
  /**
   * A referencia que o gateway mandou. **O significado e DELE**: id da fatura
   * na Cora, token de notificacao na Efi. Quem chama nao interpreta isto —
   * apenas devolve ao adaptador em `resolverWebhook`.
   */
  referencia: string
  /** O evento cru, para o log dizer o que chegou mesmo sem o conteudo. */
  eventoOriginal: string
}

/** O que a leitura de um webhook pode dar. */
export type LeituraDeWebhook = EventoDeCobranca | ConsultaNecessaria | null

/** Distingue o evento pronto da pendencia de consulta. */
export function precisaConsultar(leitura: LeituraDeWebhook): leitura is ConsultaNecessaria {
  return leitura !== null && 'referencia' in leitura
}

/**
 * O que o gateway sabe fazer.
 *
 * A tela le isto para oferecer so o possivel. Sem a declaracao, o operador
 * escolhe "carne", clica, e descobre no erro que aquele gateway nao tem.
 */
export interface Capacidades {
  boleto: boolean
  pix: boolean
  cartao: boolean
  /** Cobranca recorrente gerida PELO gateway. */
  assinatura: boolean
  /** Parcelamento com vencimentos programados. */
  carne: boolean
  cancelamento: boolean
  /** Consulta de status por API, para conferir o que o webhook nao trouxe. */
  consulta: boolean
  webhook: boolean
}

/** Resposta de operacao. Erro e valor, e nao excecao — ver o comentario abaixo. */
export type Resultado<T> =
  | { ok: true; dados: T }
  | { ok: false; erro: string; naoSuportado?: boolean }

/**
 * A porta.
 *
 * Metodo que o gateway nao suporta devolve
 * `{ ok: false, naoSuportado: true }`, e nao lanca: quem chama precisa
 * distinguir "o gateway nao faz isso" de "o gateway esta fora do ar", e as
 * duas coisas viram mensagens diferentes na tela.
 */
export interface GatewayDeCobranca {
  readonly chave: string
  readonly nome: string
  readonly capacidades: Capacidades

  /**
   * Garante que o pagador existe no gateway e devolve o id dele la.
   *
   * Idempotente por documento: chamar duas vezes para o mesmo CPF nao cria
   * dois cadastros. Sem isso, cada cobranca criaria um cliente novo e o painel
   * do gateway viraria uma lista de duplicatas.
   */
  garantirPagador(pagador: Pagador): Promise<Resultado<string>>

  criarCobranca(pedido: PedidoDeCobranca, pagadorId: string): Promise<Resultado<CobrancaNoGateway>>

  /**
   * Como esta a cobranca no gateway.
   *
   * ─── Por que existe `comoPagar: false` ────────────────────────────
   *
   * O copia-e-cola do PIX e a linha digitavel do boleto quase nunca vem na
   * resposta da cobranca: sao endpoints separados. Consultar UMA cobranca
   * completa custa, no Asaas, TRES requisicoes.
   *
   * Isso importa porque o bloqueio do gateway e por VOLUME de requisicoes numa
   * janela, e nao pela taxa que ele publica (ver `ritmo-do-asaas.ts`): em
   * 30/08/2026 a conferencia diaria foi barrada na 11a fatura, depois de ~30
   * chamadas, mesmo respeitando metade do teto publicado. Com 92 faturas em
   * aberto, a rodada nunca chegaria ao fim.
   *
   * Quem so quer saber se a fatura foi paga — a conferencia diaria, no caso
   * comum em que a fatura JA tem PIX e linha guardados — pede `false` e gasta
   * uma requisicao em vez de tres, triplicando quantas faturas cabem numa
   * rodada.
   *
   * O padrao e `true` de proposito: emitir e sincronizar existem justamente
   * para trazer esses campos, e um padrao que os omitisse faria a cobranca
   * nascer sem como pagar de novo — o defeito corrigido neste mesmo dia.
   *
   * Adaptador que ignore a opcao continua correto: ele so gasta mais.
   */
  consultarCobranca(
    chargeId: string,
    opcoes?: { comoPagar?: boolean }
  ): Promise<Resultado<CobrancaNoGateway>>

  cancelarCobranca(chargeId: string): Promise<Resultado<void>>

  criarAssinatura(pedido: PedidoDeAssinatura, pagadorId: string): Promise<Resultado<AssinaturaNoGateway>>
  cancelarAssinatura(assinaturaId: string): Promise<Resultado<void>>

  /**
   * Autentica contra o gateway e NAO cria nada.
   *
   * ─── Por que nao e "consultar uma cobranca qualquer" ──────────────
   *
   * Foi o que o teste do Asaas fazia, e nao servia: ele consultava a cobranca
   * `test` e o Asaas responde 404 para ela **mesmo com a chave certa** — o
   * 404 nao distingue "credencial boa, id inexistente" de "credencial ruim".
   * Teste que responde a mesma coisa nos dois casos nao testa nada.
   *
   * O que separa os dois e a AUTENTICACAO: nos tres gateways com OAuth (Efi,
   * Cora, Inter) e o proprio endpoint de token, e nos outros dois e a leitura
   * mais barata que exige credencial. Nenhum deles escreve — "testar" nao pode
   * deixar pagador nem cobranca para tras na conta do cliente.
   *
   * Opcional pelo mesmo motivo de `estadoDoWebhook`: gateway que nao souber
   * responder devolve `naoSuportado` em vez de a tela inventar um verde.
   */
  testarConexao?(): Promise<Resultado<{ ambiente: string; detalhe?: string }>>

  /**
   * Traduz o webhook. Sincrono e sem I/O de proposito: a autenticacao e a
   * gravacao sao de quem chama, e um adaptador que fizesse as duas coisas
   * teria de conhecer o banco.
   *
   * Le `cabecalhos` tambem, e nao so o corpo, porque ha gateway que manda
   * TUDO no cabecalho — a Cora manda o POST vazio.
   *
   * Devolve `ConsultaNecessaria` quando o gateway avisou sem contar o que
   * mudou; nesse caso quem chama passa a pendencia para `resolverWebhook`.
   */
  interpretarWebhook(
    payload: Record<string, unknown>,
    cabecalhos: Record<string, unknown>
  ): LeituraDeWebhook

  /**
   * Completa uma leitura que veio incompleta. So existe em gateway que
   * precisa — Asaas e Mercado Pago mandam o evento inteiro e nao a
   * implementam.
   *
   * `null` significa "consultei e nao ha nada que mude dinheiro", e nao erro:
   * tratar os dois como falha faria o gateway reenviar para sempre um evento
   * que ninguem precisava.
   */
  resolverWebhook?(pendencia: ConsultaNecessaria): Promise<EventoDeCobranca | null>

  /**
   * O gateway ainda vai nos AVISAR quando alguem pagar?
   *
   * ─── Por que a pergunta precisa existir ───────────────────────────
   *
   * Em 30/08/2026 o webhook do Asaas desta instalacao estava
   * `enabled: false, interrupted: true`: o gateway tinha desistido de entregar
   * em algum momento e ficado desligado desde entao. O endereco estava certo,
   * o endpoint respondia 200 quando testado por dentro, e **nada** no RASTOR
   * sabia. O cliente podia pagar e a fatura ficaria pendente para sempre, com
   * a regua perseguindo quem ja pagou.
   *
   * Testar o proprio endpoint nao responde isto: ele testa o ENDERECO, e o
   * que estava desligado era o REMETENTE. O estado mora na conta do gateway.
   *
   * ─── Opcional, e por que isso nao repete o defeito do dia ─────────
   *
   * So o Asaas implementa hoje, porque so ele rodou em producao. Quem chama
   * NAO pode ler a ausencia como "esta tudo bem" — `conferir-webhook-de-
   * cobranca.ts` conta separado quem esta desligado e quem nao sabe
   * responder, exatamente para que "nao verificavel" nao se confunda com
   * "verificado e ok". Foi essa confusao, noutro lugar, que deixou a
   * sincronizacao 42 horas quebrada com todo alarme verde.
   */
  estadoDoWebhook?(): Promise<Resultado<EstadoDoWebhook>>

  /**
   * Cadastra no gateway o endereco que ele deve chamar.
   *
   * ─── Opcional porque a maioria nao precisa, e nao porque e detalhe ──
   *
   * Em Asaas, Efi, Mercado Pago e Cora o webhook se cadastra no PAINEL do
   * gateway, e o RASTOR nunca teve o que fazer. O Banco Inter nao tem painel
   * de webhook: o endereco so entra por API, e **quem nao chamar isto fica sem
   * aviso para sempre**. Sem o metodo na porta, esse passo viveria num script
   * de bastidor e a empresa que liga o gateway pela tela nao teria como saber
   * que ele existe — configuracao invisivel e configuracao que ninguem faz.
   *
   * Quem implementa NAO deve aceitar a URL de fonte nenhuma que nao seja
   * `urlDeWebhookDeCobranca`: o endereco carrega o id da empresa, e apontar
   * para o id errado faz a notificacao chegar no tenant errado — o tratador
   * consulta uma cobranca que nao e dele, nao acha, e o pagamento fica sem
   * baixa, em silencio.
   */
  registrarWebhook?(url: string): Promise<Resultado<{ url: string }>>
}

/** O que o gateway responde sobre a propria entrega de notificacoes. */
export interface EstadoDoWebhook {
  /** Ligado E nao interrompido. Qualquer um dos dois falso significa mudo. */
  ativo: boolean
  /** Para conferir se aponta para ESTA instalacao, e nao para outra. */
  url: string | null
  /** O que exatamente esta desligado, quando o gateway distingue. */
  motivo?: string
}

/** Capacidade nenhuma — base para quem declara so o que tem. */
export const SEM_CAPACIDADES: Capacidades = {
  boleto: false, pix: false, cartao: false, assinatura: false,
  carne: false, cancelamento: false, consulta: false, webhook: false,
}

/** Resposta padrao de operacao que o gateway nao implementa. */
export function naoSuportado<T>(gateway: string, operacao: string): Resultado<T> {
  return {
    ok: false,
    naoSuportado: true,
    erro: `${gateway} nao suporta ${operacao}.`,
  }
}
