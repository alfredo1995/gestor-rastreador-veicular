/**
 * Quais gateways de cobranca existem, e qual esta ativo em cada empresa.
 *
 * ─── O que fica aqui ──────────────────────────────────────────────────
 *
 * A LISTA. Nome, capacidades declaradas e como montar o adaptador com a
 * credencial da empresa. Acrescentar gateway e acrescentar uma entrada aqui e
 * um arquivo de adaptador — nada mais no sistema precisa saber que ele nasceu.
 *
 * ─── Gateway declarado e nao implementado ─────────────────────────────
 *
 * Cora, Banco Inter, Efi e Mercado Pago aparecem na lista com
 * `implementado: false`. Poderiam simplesmente nao estar aqui, e a diferenca
 * importa: assim a tela mostra o que EXISTE no roteiro e diz que ainda nao
 * saiu, em vez de deixar o operador procurar uma opcao que nunca aparece e
 * abrir chamado perguntando.
 *
 * Escrever os quatro sem exercitar contra a API produziria codigo que nunca
 * rodou uma vez — erro de campo, de formato de data ou de autenticacao so
 * apareceria no dia em que um cliente real fosse cobrado.
 *
 * ─── O motivo de cada um e DIFERENTE (23/08/2026) ─────────────────────
 *
 * Ate esta data os quatro diziam a mesma coisa: "aguarda credencial de
 * homologacao". A frase foi escrita por deducao, sem que ninguem tivesse
 * aberto a documentacao — e estava errada em dois casos:
 *
 *   - a **Efi** nao exige certificado nenhum para cobranca (o P12 e da API
 *     Pix, que e outra) e a homologacao dela abre sozinha ao criar aplicacao;
 *   - o **Inter** TEM sandbox. O que falta e a conta PJ de onde sai o
 *     certificado — impedimento comercial, nao tecnico.
 *
 * Motivo errado nao e detalhe de texto: ele aparece na tela do operador e
 * ordena a fila de trabalho. Os dois enganos apontavam para longe justamente
 * do gateway de menor atrito. Cada `observacao` abaixo diz agora o que
 * REALMENTE falta, e nenhuma delas fala em homologacao generica.
 */

import { criarAdaptadorAsaas } from './asaas/asaas.adaptador.js'
import { criarAdaptadorEfi } from './efi/efi.adaptador.js'
import { criarAdaptadorMercadoPago } from './mercadopago/mercadopago.adaptador.js'
import { criarAdaptadorCora } from './cora/cora.adaptador.js'
import { criarAdaptadorInter } from './inter/inter.adaptador.js'
import { type Capacidades, type GatewayDeCobranca, SEM_CAPACIDADES } from './porta.js'

/**
 * Um campo que a empresa preenche para ligar o gateway.
 *
 * E a fonte UNICA do formulario: a tela de Cobrancas monta os campos a partir
 * desta lista (v6.8.47) e `credencial-do-tenant.ts` recusa gravar qualquer
 * campo que nao esteja declarada aqui. Campo esquecido nesta lista nao e um
 * campo a menos na tela: e um campo que o adaptador le e que **ninguem tem
 * como preencher** — foi o que aconteceu com a `url` da Cora e do Inter, cujo
 * carregador trata ausencia como PRODUCAO (ver `ambiente-escolhivel.test.ts`).
 */
export interface CampoDeCredencial {
  campo: string
  rotulo: string
  segredo: boolean
  ajuda?: string
}

export interface GatewayDoRegistro {
  chave: string
  nome: string
  /** Ha adaptador escrito e ligado? */
  implementado: boolean
  /**
   * O adaptador ja falou com a API DE VERDADE, ao menos uma vez?
   *
   * ─── Por que isto e um campo, e nao um detalhe ────────────────────
   *
   * `implementado` respondia duas perguntas ao mesmo tempo — "existe codigo?"
   * e "esse codigo funciona?" — e elas se separaram em 23/08/2026, quando os
   * adaptadores passaram a ser escritos ANTES de haver conta em cada gateway.
   *
   * Um adaptador testado so sobre cliente falso tem a traducao provada
   * (status, centavos, datas, carne) e o resto no papel: se o gateway chamar
   * `charge_id` de outra coisa, os testes seguem verdes e a emissao falha no
   * dia em que um cliente real for cobrado. Sem este campo, esse codigo ficaria
   * indistinguivel do Asaas, que roda em producao ha meses.
   *
   * A tela usa isto para avisar quem for ligar o gateway. Vira `true` depois
   * de UMA emissao bem-sucedida em homologacao — nao antes.
   */
  exercitado: boolean
  capacidades: Capacidades
  /** O que a empresa precisa preencher para ligar. Alimenta a tela. */
  credenciais: CampoDeCredencial[]
  /**
   * Monta o adaptador com a credencial DA EMPRESA. `null` quando ela nao
   * configurou — e a diferenca entre "nao contratou" e "esta fora do ar".
   */
  montar?: (tenantId: bigint) => Promise<GatewayDeCobranca | null>
  /** Por que ainda nao saiu, quando `implementado` e falso. */
  observacao?: string
  /**
   * Aparece no seletor da tela? Ausente = sim.
   *
   * ─── Por que isto mora AQUI, e nao no painel (02/10/2026) ─────────
   *
   * O Banco Inter estava escondido do seletor por um filtro escrito dentro
   * de `GatewayDeCobranca.jsx` (`.filter(g => g.chave !== 'inter')`). Ele
   * funcionava — e era o comeco da segunda lista de gateways no painel, que
   * e exatamente o defeito de 11/09/2026: o painel oferecia `paytrackmax`,
   * que nao existe, e escondia Efi, Cora e Inter, que existiam. A guarda
   * `src/config/gateways-no-painel.test.ts` reprova chave de gateway citada
   * no painel justamente para a lista nao voltar a divergir em dois lugares.
   *
   * Entao quem some do seletor some por decisao DO REGISTRO, e a tela so
   * obedece. Diferente de `implementado: false`, que a tela MOSTRA de
   * proposito (com a observacao do que falta): aqui o gateway nao e nem
   * roteiro, e oferece-lo so produziria recusa.
   */
  selecionavel?: boolean
}

/**
 * NAO existe mais um `PLANEJADO` compartilhado — e por que.
 *
 * Ate 23/08/2026 os quatro nao implementados herdavam UMA constante
 * `PLANEJADO`, com `carne: false`, `assinatura: false` e `cartao: false`. Ela
 * descrevia bem o Inter e mais ninguem: a Cora faz carne de ate 24 parcelas,
 * a Efi faz carne, assinatura E cartao, e o Mercado Pago faz assinatura.
 *
 * Um default compartilhado entre coisas que sao diferentes nao economiza
 * linha: ele apaga a diferenca. E capacidade nao e enfeite — a tela de
 * Cobrancas le exatamente isto para decidir o que oferecer, entao declarar a
 * menos esconde do operador o que o gateway faz, e declarar a mais o faz
 * clicar em algo que vai falhar. Cada um declara o proprio, conferido contra
 * a documentacao em `memory/gateways_de_cobranca_pesquisa_api.md`.
 */

export const GATEWAYS: GatewayDoRegistro[] = [
  {
    chave: 'asaas',
    nome: 'Asaas',
    implementado: true,
    /**
     * ─── Passou a `true` em 31/08/2026, e o campo diz exatamente quando ────
     *
     * O contrato deste campo e "vira `true` depois de UMA emissao bem-sucedida
     * de verdade". Aconteceu, e mais de uma vez:
     *
     *   28/08  primeira cobranca real (fatura 2, R$ 5,00) — o RASTOR criou o
     *          pagador na conta do Asaas, criou a cobranca, guardou o
     *          `provider_id` e a linha digitavel;
     *   30/08  o CICLO INTEIRO do pagamento, com o Asaas chamando o painel:
     *          baixa recebida pelo webhook deles, fatura quitada e pagamento
     *          gravado; depois desfeita, e a fatura voltou a pendente;
     *   31/08  medido em producao — 29 faturas com cobranca no Asaas, 28 com
     *          PIX copia-e-cola e 29 com linha digitavel.
     *
     * ─── Por que estava atrasado, e o que isso custava ────────────────
     *
     * Este campo existe para a TELA avisar quem for ligar o gateway. Com
     * `false`, ela marcava como "nao homologado" o unico gateway que ja tinha
     * cobrado um cliente de verdade — e a vitrine de recursos, que le disto,
     * dizia o contrario sobre os outros quatro.
     *
     * A licao: campo cujo criterio de virada esta escrito nao vira sozinho.
     * O de 25/08 foi corrigido por alguem CONFERINDO o banco; este ficou
     * atrasado seis dias porque ninguem voltou depois de a condicao ser
     * cumprida.
     *
     * Os outros quatro seguem `false`: nenhum jamais falou com a API
     * respectiva.
     */
    exercitado: true,
    observacao:
      'Em producao: 29 cobrancas emitidas, com PIX e boleto, e a baixa ' +
      'automatica provada de ponta a ponta com o Asaas chamando o painel ' +
      '(30/08/2026). O PIX exige a conta aprovada e uma chave criada — sem ' +
      'isso o Asaas recusa o meio e a cobranca sai so com boleto.',
    capacidades: {
      boleto: true, pix: true, cartao: true, assinatura: true,
      carne: true, cancelamento: true, consulta: true, webhook: true,
    },
    credenciais: [
      { campo: 'api_key', rotulo: 'Chave de API', segredo: true, ajuda: 'access_token da conta Asaas.' },
      { campo: 'url', rotulo: 'URL da API', segredo: false, ajuda: 'Em branco usa produção. Contendo "sandbox", usa homologação.' },
      { campo: 'api_secret', rotulo: 'Token do webhook', segredo: true, ajuda: 'O mesmo valor cadastrado no Asaas em Integrações › Webhooks.' },
    ],
    montar: criarAdaptadorAsaas,
  },
  {
    chave: 'efi',
    nome: 'Efí Bank',
    implementado: true,
    /**
     * Exercitado em HOMOLOGACAO, em 16/09/2026 — 11/11 passos.
     *
     *   conexao ....... `POST /v1/authorize` em 447 ms
     *   emissao ....... boleto 45022877, com linha digitavel e PDF
     *   consulta ...... leu de volta o que acabou de nascer
     *   carne ......... 12 parcelas criadas, **1** emitida no gateway
     *   cancelamento .. duas cobrancas baixadas
     *
     * ─── O que este percurso achou, e nao era da Efi ──────────────────
     *
     * A primeira emissao real falhou com `HTTP 0 - headers timeout after
     * 10000`. A Efi leva **~16 s** para responder a emissao (16.391 ms
     * medidos), e `httpRequest` tinha `headersTimeout` FIXO em 10 s — o
     * `timeoutSec` do chamador so alcancava o corpo. Toda emissao morria ali,
     * com a cobranca JA CRIADA do outro lado: boleto orfao, sem `provider_id`
     * deste lado.
     *
     * E a Efi nunca avisaria pagamento nenhum: a notificacao dela e POR
     * COBRANCA (`metadata.notification_url`) e o adaptador mandava so o
     * `custom_id`. Nao ha campo no painel que supra isso.
     *
     * ─── Os nomes de campo, conferidos contra a resposta real ─────────
     *
     * `charge_id`, `barcode`, `link`, `billet_link`, `pdf.charge`, `expire_at`,
     * `status`, `total` e `payment` sao exatamente os que o adaptador le. Era
     * a pergunta aberta desde 23/08, e a resposta e: estao certos.
     *
     * ─── O CARNE do adaptador e inalcancavel, e isso esta certo ───────
     *
     * `POST /v1/carnet` nunca e chamado: ele exige `pedido.parcelas > 1`, e
     * `emitir()` — o unico caminho de producao — nao passa esse campo. O carne
     * do RASTOR e feito no servico (N faturas locais, so a primeira ao
     * gateway), e o exercicio confirmou: 12 criadas, 1 emitida. A pergunta
     * "a Efi emite todas de uma vez?" ficou sem objeto.
     *
     * ─── O PIX: a homologacao mentia, e producao respondeu ────────────
     *
     * Em homologacao o campo `pix` nunca veio, **nem depois de cadastrar uma
     * chave Pix na conta** — a explicacao "sem chave, sem QR", que valeu para
     * a Cora, nao valia aqui. O que sobrou: naquele ambiente a Efi nao gera o
     * Bolix (o `barcode` de la e so zeros; ele FABRICA boleto sem registrar
     * nada).
     *
     * Em PRODUCAO o PIX sai. Medido em 16/09/2026, `pix.qrcode_image` veio
     * como
     *
     *     data:image/svg+xml;base64,PHN2ZyB4bWxucz0i...   (3.790 chars)
     *
     * **SVG, e data URI inteiro** — e nao o PNG puro do Asaas. Isso fechou a
     * pergunta aberta desde 23/08 e achou um defeito que so o cliente veria:
     * as telas prefixavam `data:image/png;base64,` por cima, e o QR aparecia
     * como quadrado vazio. Ver `efi/qrcode-do-pix.test.ts`.
     *
     * ─── O CICLO REAL, em PRODUCAO, em 17/09/2026 ─────────────────────
     *
     *   emissao ..... fatura 31 da empresa 62, cobranca 1065310713, R$ 5,00,
     *                 boleto REGISTRADO e PIX (barcode de verdade)
     *   QR Code ..... aparece na fatura publica, a tela que o CLIENTE abre
     *   pagamento ... PIX pago as 11:32
     *   aviso ....... a Efi chamou `/api/webhooks/cobranca/efi/62` sozinha,
     *                 duas vezes (criacao e pagamento)
     *   baixa ....... fatura `pago`, data 11:32:40, e um `payments` com
     *                 origem `gateway`
     *
     * Tudo pelo SISTEMA — credencial gravada pela mesma rota da tela, fatura
     * criada, cobranca emitida, cliente pagando pelo link publico.
     *
     * E foi esse percurso que achou os tres defeitos que nenhum teste pegaria:
     * o `status` da notificacao e um OBJETO (a baixa NUNCA acontecia), a
     * consulta devolve o "como pagar" em lugar diferente da emissao, e o fuso
     * da data de pagamento vinha do container. Ver `efi.adaptador.ts`.
     *
     * ─── O que NAO foi exercitado ─────────────────────────────────────
     *
     * O cartao, que o adaptador recusa de proposito (o token so nasce no
     * navegador do pagador), a assinatura recorrente, o carne no gateway (que
     * nem chega a ser chamado) e o estorno.
     *
     * `pagoEm` segue `null` na CONSULTA, e agora por medicao e nao por
     * suposicao: a resposta de uma cobranca paga traz `paid_value` e o texto
     * "Pagamento de R$ 5,00 efetuado em ..." dentro de `history`, e **nenhum
     * campo de data**. Quem sabe a data e o webhook, que a le do evento.
     */
    exercitado: true,
    // O mais completo depois do Asaas: boleto que ja nasce com QR Code PIX
    // embutido, alem de cartao, carne (`/v1/carnet`) e assinatura.
    capacidades: {
      boleto: true, pix: true, cartao: true, assinatura: true,
      carne: true, cancelamento: true, consulta: true, webhook: true,
    },
    credenciais: [
      { campo: 'api_key', rotulo: 'Client_Id', segredo: true, ajuda: 'Conta Efí › API › sua aplicação, com a API de Emissões habilitada.' },
      { campo: 'api_secret', rotulo: 'Client_Secret', segredo: true },
      { campo: 'url', rotulo: 'URL da API', segredo: false, ajuda: 'Em branco usa produção. Contendo "-h", usa homologação.' },
    ],
    // NAO pede certificado. O P12 e da API Pix; a API de Cobrancas
    // (cobrancas.api.efipay.com.br) autentica so por Client_Id/Client_Secret,
    // e o boleto dela ja sai com QR Code PIX. A homologacao
    // (cobrancas-h.api.efipay.com.br) abre sozinha ao criar a aplicacao.
    observacao:
      'HOMOLOGADA EM PRODUÇÃO em 17/09/2026, pelo sistema: cobrança real ' +
      'emitida com boleto registrado e PIX, paga por PIX, a Efí avisou o ' +
      'webhook sozinha e a fatura recebeu baixa automática com a data certa. ' +
      'Antes disso, 11/11 passos em homologação (boleto, consulta, carnê e ' +
      'cancelamento) — mas atenção: em homologação a Efí NÃO gera o Bolix (o ' +
      'código de barras é só zeros e o campo PIX não vem, nem com chave Pix ' +
      'cadastrada), então ela não prova nem o QR Code nem o pagamento. O QR ' +
      'Code vem como data URI de SVG, e não como PNG puro. ' +
      'Atenção: a emissão da Efí leva ~16s para responder — quem for mexer em ' +
      'timeout precisa saber disso. E a API de Cobranças NÃO pede certificado: ' +
      'o P12 é da API Pix, que é outra.',
    montar: criarAdaptadorEfi,
  },
  {
    chave: 'mercadopago',
    nome: 'Mercado Pago',
    implementado: true,
    // Emite por `/v1/payments`, e nao pela Orders API mais nova: o webhook
    // casa `data.id` (id do PAGAMENTO) contra `invoices.provider_id`, e a
    // Orders API devolveria um id de ORDEM. Ver o cabecalho do adaptador.
    /**
     * ─── Passou a `true` em 11/09/2026 ────────────────────────────────
     *
     * O contrato deste campo e "vira `true` depois de UMA emissao bem-sucedida
     * de verdade". Aconteceu, contra a API de teste do Mercado Pago, com o
     * adaptador de producao e nao com cliente falso:
     *
     *   pagador criado .... 3683714940-zsJh8yZaiVz139
     *   PIX emitido ....... pagamento 1351820089, com copia-e-cola de
     *                       `br.gov.bcb.pix` e QR de 3.736 bytes
     *   consulta .......... leu de volta o que acabou de nascer
     *   webhook ........... `interpretarWebhook` + `resolverWebhook` sobre o
     *                       corpo real (`action: payment.updated`)
     *   PAGAMENTO ......... pagamento 1351820189 aprovado no MP e reconhecido
     *                       como `pago` pelos DOIS caminhos, com a data certa
     *
     * O que NAO foi exercitado, e por isso a `observacao` continua existindo:
     * producao (isto foi sandbox), e a emissao por cartao — que o adaptador
     * recusa de proposito, porque o token do cartao so nasce no navegador.
     */
    exercitado: true,
    // Assinatura existe (`/v1/preapproval`). Carne NAO existe: seriam N
    // cobrancas montadas deste lado, e isso e decisao, nao detalhe do adaptador.
    capacidades: {
      boleto: true, pix: true, cartao: true, assinatura: true,
      carne: false, cancelamento: true, consulta: true, webhook: true,
    },
    credenciais: [
      { campo: 'api_key', rotulo: 'Access Token', segredo: true, ajuda: 'Credencial de teste não precisa de ativação — o que separa teste de produção é ela, não a URL.' },
      { campo: 'api_secret', rotulo: 'Segredo do webhook', segredo: true, ajuda: 'Usado para conferir o header x-signature (HMAC-SHA256).' },
    ],
    // ATENCAO: nao ha host de sandbox. Producao e teste sao a MESMA URL, e o
    // que separa e a credencial (`TEST-...` contra `APP_USR-...`). Nos outros
    // gateways da para ver o ambiente na URL; aqui nao da.
    observacao: 'Exercitado contra a API de teste em 11/09/2026, pelo painel: credencial gravada, PIX e boleto emitidos, e o próprio Mercado Pago chamou o webhook do RASTOR, que deu baixa. Pagamento APROVADO só foi lido em teste de API (o sandbox não deixa pagar PIX nem boleto). Ainda não rodou em produção. Atenção: não há host de sandbox — o que separa teste de produção é a credencial (TEST-...), e nada na tela muda ao trocá-la.',
    montar: criarAdaptadorMercadoPago,
  },
  {
    chave: 'cora',
    nome: 'Cora',
    implementado: true,
    /**
     * Exercitado de ponta a ponta em STAGE, em 16/09/2026.
     *
     *   conexao ........... mTLS + POST /token
     *   ambiente .......... stage, reconhecido pela coluna `url`
     *   emissao ........... boleto com linha digitavel e PDF
     *   consulta .......... leu de volta o que acabou de nascer
     *   cancelamento ...... 200 em duas faturas
     *   PAGAMENTO ......... `POST /v2/invoices/pay` liquidou a fatura
     *   WEBHOOK ........... a Cora chamou o painel (User-Agent `Cora-Webhook`,
     *                       IP 34.123.249.235, `webhook-event-type:
     *                       invoice.PAID`) e a fatura foi de pendente a paga,
     *                       com o pagamento gravado em `payments`
     *
     * O que fez este campo valer a pena: a primeira emissao REAL respondeu
     * `HTTP 400 — Idempotency-Key must be a valid UUID`. Nenhuma cobranca
     * pela Cora jamais poderia ter sido emitida, e os 23 testes seguiam
     * verdes porque cliente falso aceita qualquer string em cabecalho.
     *
     * ─── E a PRODUCAO, no mesmo dia ──────────────────────────────────
     *
     * Emissao e cancelamento tambem foram exercitados em PRODUCAO, com o
     * cliente ficticio e uma cobranca de R$ 5,01 cancelada em seguida. Foi
     * ali que o PIX apareceu:
     *
     *     linha digitavel .. sim
     *     copia-e-cola ..... 179 chars, `00020101021226810014br.gov.bcb.pix...`
     *
     * O PIX nao saia em STAGE, e **nao era limitacao do adaptador**: a
     * documentacao da Cora diz que sem chave Pix cadastrada na conta o QR
     * Code nao e gerado, e a API devolve `pix: { emv: null }`. A conta de
     * stage e OUTRA conta (a tela de teste publica um CPF; a empresa e CNPJ),
     * entao a chave registrada na conta real nao valia la. Com a chave, o
     * mesmo codigo devolveu boleto E PIX na mesma cobranca — zero linha
     * mudou.
     *
     * Testado no caminho e descartado: mandar `payment_forms: ['PIX']`
     * sozinho, como a pagina "Emissao de QR code Pix" sugere. A Cora responde
     * **422 Bank slip not registered in CIP**. O par `['BANK_SLIP','PIX']`
     * que o adaptador manda esta certo.
     *
     * ─── O que continua SEM exercicio ────────────────────────────────
     *
     * Em producao, o PAGAMENTO — e so ele. O webhook JA esta registrado nos
     * DOIS ambientes (`estadoDoWebhook` responde `ativo: true` em cada um),
     * porque `POST /endpoints/` vale por ambiente e trocar a credencial NAO
     * leva o endpoint junto. Faltava o de producao ate 16/09/2026.
     *
     * ─── A armadilha que sobra, e que nenhum codigo resolve ──────────
     *
     * Os dois endpoints apontam para `.../cobranca/cora/62` — **o id da
     * empresa vai na URL**. A 62 e a empresa de TESTE, e era a unica com Cora
     * configurada quando isto foi registrado.
     *
     * No dia em que a credencial de producao for para OUTRA empresa, o
     * endpoint de producao tem de ser refeito com o id dela. Sem isso a
     * notificacao chega no tenant errado, o tratador monta o adaptador com a
     * credencial da 62 e consulta uma cobranca que nao e dela — nao acha, nao
     * atualiza nada, e o pagamento fica sem baixa. Falha silenciosa, que e a
     * unica que a regua transforma em cobranca de quem ja pagou.
     */
    exercitado: true,
    // Carne de ate 24 parcelas (`POST /v2/invoices/installments`) — era o que
    // o `PLANEJADO` compartilhado escondia. Sem cartao e sem assinatura.
    capacidades: {
      boleto: true, pix: true, cartao: false, assinatura: false,
      carne: true, cancelamento: true, consulta: true, webhook: true,
    },
    credenciais: [
      { campo: 'api_key', rotulo: 'Client ID', segredo: false, ajuda: 'Conta Cora › Integrações via APIs › Integração Direta. Começa com "int-".' },
      { campo: 'api_secret', rotulo: 'Certificado (PEM)', segredo: true, ajuda: 'Conteúdo do certificado. Distinto por ambiente: o de stage não serve em produção.' },
      { campo: 'token', rotulo: 'Chave privada (PEM)', segredo: true },
      // Sem este campo NAO HA COMO escolher stage pela tela, e `carregarConfigCora`
      // trata a ausencia como PRODUCAO. Ficou de fora desde 11/09/2026, quando os
      // cinco gateways ganharam tela: `asaas` e `efi` declararam `url`, `cora` e
      // `inter` nao — e sao justamente os dois cujo carregador decide o ambiente
      // por ela. O efeito e o pior possivel num gateway: a primeira cobranca de
      // teste sai VERDADEIRA, contra o CPF que estiver no cadastro.
      { campo: 'url', rotulo: 'URL da API', segredo: false, ajuda: 'Em branco usa PRODUÇÃO, e a cobrança é real. Contendo "stage", usa o ambiente de testes — que exige certificado próprio de stage.' },
    ],
    // Ha ambiente de stage, mas certificado e chave saem da conta Cora
    // (Integracoes via APIs) — nao ha teste sem conta aberta. Dois avisos que
    // custam caro e ficam registrados aqui: valores vao em CENTAVOS INTEIROS
    // (R$ 10,01 = 1001), e o webhook chega SEM CORPO, so com cabecalhos, o que
    // obriga a consultar a fatura para saber quanto entrou.
    observacao:
      'Exercitado em 16/09/2026. STAGE: boleto emitido, pago, e a baixa '+
      'automática provada com a Cora chamando o painel. PRODUÇÃO: emissão '+
      'com boleto E PIX, e cancelamento — pagamento e webhook ainda não. '+
      'O webhook está registrado nos DOIS ambientes, apontando para a '+
      'empresa 62 — se a credencial de produção for para outra empresa, o '+
      'endpoint precisa ser refeito com o id dela. O PIX exige '+
      'uma chave Pix na conta, e o certificado vale 1 ano sem renovar no lugar.',
    montar: criarAdaptadorCora,
  },
  {
    chave: 'inter',
    nome: 'Banco Inter',
    implementado: true,
    exercitado: false,
    // Fora do seletor: o adaptador existe, mas nao ha conta PJ de onde tirar
    // credencial (medido em 17/09/2026 — a conta e MEI, e o menu de
    // integracao por API nao existe para MEI). Quem escolhesse hoje nao
    // teria o que preencher. Ver memory/inter-exige-conta-pj.
    selecionavel: false,
    // A API de cobranca do Inter faz boleto com PIX e nada alem: sem carne,
    // sem assinatura, e cartao e produto separado.
    capacidades: {
      boleto: true, pix: true, cartao: false, assinatura: false,
      carne: false, cancelamento: true, consulta: true, webhook: true,
    },
    credenciais: [
      { campo: 'api_key', rotulo: 'Client ID', segredo: false },
      { campo: 'api_secret', rotulo: 'Client Secret', segredo: true },
      { campo: 'token', rotulo: 'Certificado (PEM)', segredo: true, ajuda: 'Vale 1 ano e NÃO renova no lugar: vencido, exige gerar nova aplicação no Internet Banking.' },
      { campo: 'senha', rotulo: 'Chave privada (PEM)', segredo: true },
      // Mesmo motivo da Cora: `carregarConfigInter` decide o ambiente por esta
      // coluna, e sem o campo na tela toda credencial gravada vale como producao.
      { campo: 'url', rotulo: 'URL da API', segredo: false, ajuda: 'Em branco usa PRODUÇÃO, e a cobrança é real. Contendo "sandbox" ou "uatinter", usa homologação.' },
      /**
       * A conta corrente — o TERCEIRO caso da familia, achado em 16/09/2026.
       *
       * `carregarConfigInter` le `integ.usuario` desde 23/08/2026 e o cliente
       * manda o valor no cabecalho `x-conta-corrente`. So que `usuario` nunca
       * foi declarado aqui, e `gravarCredencialDeCobranca` **recusa pelo nome**
       * todo campo fora desta lista: era um campo que o adaptador le e que
       * NENHUMA tela podia preencher. Mesma forma do `url` da Cora, e do
       * numero do endereco da empresa na v6.8.50 — a tela parece completa,
       * entao ninguem procura o que falta.
       *
       * O custo nao e teorico: quando a aplicacao do Inter tem acesso a mais
       * de uma conta, ele **recusa toda requisicao** sem o cabecalho — e a
       * recusa fala de conta, nao de credencial. Nao havia caminho, por tela,
       * para corrigir.
       *
       * Fica em BRANCO por padrao de proposito: mandar o cabecalho vazio faz o
       * Inter recusar tambem, e por isso o cliente so o acrescenta quando ha
       * valor (ver `inter-cliente.ts`). Aberto, e nao segredo: e um numero de
       * conta que o operador precisa CONFERIR contra o Internet Banking, e
       * segredo nao volta para a tela.
       */
      { campo: 'usuario', rotulo: 'Conta corrente', segredo: false, ajuda: 'Só quando a aplicação tem acesso a mais de uma conta. Em branco, o Inter usa a conta única da aplicação; preenchida com a conta errada, ele recusa todas as chamadas.' },
    ],
    /**
     * ─── MEDIDO em 17/09/2026: a conta e MEI, e MEI nao tem API ─────────
     *
     * A conta de CNPJ foi aberta (57.076.422, conta 559298250) e percorrida.
     * O impedimento de 16/09 (so havia conta PF) caiu — e o que apareceu
     * embaixo dele foi mais fundo do que "falta habilitar":
     *
     *   1. O servico de **Boletos de Cobranca** nao estava contratado. O
     *      termo de adesao foi aceito, o acesso ficou "em analise" e depois
     *      LIBEROU: "Gestao de cobrancas" abre e funciona.
     *   2. Mesmo assim, **nao existe area de API**: nenhum menu "Aplicacoes"
     *      ou "Integracoes", a busca do PROPRIO banco responde "Nao
     *      encontramos o que voce precisa" para `api`, `aplica` e `integra`,
     *      e `/aplicacoes` da "pagina nao encontrada" com sessao valida.
     *   3. Nao e sessao velha: foi feito logout e login novo DEPOIS da
     *      liberacao da cobranca, e o resultado e identico.
     *
     * A causa e o TIPO DA CONTA. A documentacao do Inter manda ir em
     * "Solucoes para sua empresa > Nova Integracao" — menu que esta conta nao
     * tem —, e quem integra com eles registra a regra que a doc nao diz: **PF
     * e MEI nao tem integracao bancaria por API; ela e de conta PJ**. A razao
     * social aqui e `57 076 422 ALFREDO GOMES PEREIRA DE`, que e a forma
     * exata da razao social de um MEI: CNPJ + nome do titular.
     *
     * Ou seja, o degrau nao e "habilitar" nem "contratar": e ter uma empresa
     * que nao seja MEI. Emitir boleto, o MEI emite — pela TELA do banco. O que
     * ele nao tem e a porta programavel.
     *
     * ─── MEDIDO em 16/09/2026, e ja superado ───────────────────────────
     *
     * Naquele dia so havia conta PESSOA FISICA, e nela nao existe area de
     * integracao em menu nenhum. Fica registrado porque "tenho a credencial"
     * ja pareceu verdade duas vezes naquele dia, e as duas vezes o que havia
     * era a credencial da CORA.
     *
     * ─── O que FOI feito no mesmo dia, e por que importa ───────────────
     *
     * O adaptador deixou de ter tres defeitos que a primeira cobranca real
     * teria encontrado — a conta corrente que nenhuma tela podia preencher, a
     * emissao que nao esperava o boleto registrar (a inclusao do Inter e
     * ASSINCRONA), e o webhook que nao tinha como ser cadastrado, ja que o
     * Inter e o unico dos cinco sem painel para isso. Mais `estadoDoWebhook`,
     * `pagoEm` na consulta e o roteiro `scripts/exercicio-inter.mjs`, com as
     * duas travas exercitadas contra producao.
     *
     * Ou seja: o que falta e UMA conta PJ. No dia em que ela existir, o
     * percurso inteiro esta escrito e pronto para rodar.
     */
    observacao: 'Adaptador escrito e revisado, ainda NÃO exercitado contra a API real — e o que falta não é código. Medido em 17/09/2026: a conta de CNPJ existe e o serviço de boletos foi contratado e liberado (a tela de cobranças funciona), mas continua sem QUALQUER área de API, inclusive depois de sair e entrar de novo. A conta é MEI (a razão social é o CNPJ + o nome do titular), e a integração por API do Inter é de conta PJ — o menu "Soluções para sua empresa > Nova Integração", que a documentação manda usar, não existe para MEI. O degrau, portanto, é ter empresa que não seja MEI. O roteiro de homologação (scripts/exercicio-inter.mjs) está pronto e roda no dia em que houver credencial. Atenção: o certificado VENCE EM 1 ANO sem renovar no lugar — vencido, é preciso gerar nova aplicação.',
    montar: criarAdaptadorInter,
  },
]

export const GATEWAY_POR_CHAVE: Map<string, GatewayDoRegistro> = new Map(
  GATEWAYS.map((g) => [g.chave, g])
)

export const CHAVES_DE_GATEWAY: string[] = GATEWAYS.map((g) => g.chave)

export function ehGatewayConhecido(v: unknown): v is string {
  return typeof v === 'string' && GATEWAY_POR_CHAVE.has(v)
}

/**
 * O gateway ATIVO da empresa, ja montado com a credencial dela.
 *
 * Devolve o motivo junto, e nao so `null`, porque as tres razoes de nao haver
 * gateway pedem mensagens diferentes na tela: nao escolheu, escolheu um que
 * ainda nao saiu, ou escolheu e nao preencheu a credencial.
 */
export type MotivoSemGateway = 'nao_escolhido' | 'nao_implementado' | 'sem_credencial'

export interface GatewayDaEmpresa {
  gateway: GatewayDeCobranca | null
  registro: GatewayDoRegistro | null
  motivo: MotivoSemGateway | null
  mensagem: string | null
}

export async function gatewayDaEmpresa(
  tenantId: bigint,
  escolhido: string | null | undefined
): Promise<GatewayDaEmpresa> {
  if (!escolhido) {
    return {
      gateway: null, registro: null, motivo: 'nao_escolhido',
      mensagem: 'Nenhum gateway de pagamento escolhido para esta empresa.',
    }
  }

  const registro = GATEWAY_POR_CHAVE.get(escolhido)
  if (!registro) {
    return {
      gateway: null, registro: null, motivo: 'nao_implementado',
      mensagem: `Gateway "${escolhido}" não existe no RASTOR.`,
    }
  }

  if (!registro.implementado || !registro.montar) {
    return {
      gateway: null, registro, motivo: 'nao_implementado',
      mensagem: `${registro.nome} ainda não esta disponível. ${registro.observacao ?? ''}`.trim(),
    }
  }

  const gateway = await registro.montar(tenantId)
  if (!gateway) {
    return {
      gateway: null, registro, motivo: 'sem_credencial',
      mensagem: `${registro.nome} escolhido, mas sem credencial configurada.`,
    }
  }

  return { gateway, registro, motivo: null, mensagem: null }
}

/** O registro como a tela precisa dele — sem os construtores. */
export function registroParaTela() {
  return GATEWAYS.map((g) => ({
    chave: g.chave,
    nome: g.nome,
    implementado: g.implementado,
    exercitado: g.exercitado,
    capacidades: g.capacidades,
    credenciais: g.credenciais,
    observacao: g.observacao ?? null,
    // Default LIGADO: gateway novo aparece sem ninguem lembrar de marcar.
    selecionavel: g.selecionavel !== false,
  }))
}

export { SEM_CAPACIDADES }
