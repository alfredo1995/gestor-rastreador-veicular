# Documentacao de API dos gateways que faltam (pesquisa de 23/08/2026)

## Por que este arquivo existe

`services/billing/registro.ts` declara Mercado Pago, Cora, Banco Inter e Efi
com `implementado: false` e praticamente a mesma observacao: "aguarda
credencial de homologacao". A frase foi escrita sem que ninguem tivesse aberto
a documentacao dos quatro — e ela esta **errada em pelo menos dois casos**.

Este arquivo e a leitura da documentacao oficial de cada um, medida contra o
que `services/billing/porta.ts` exige. Serve para responder, antes de escrever
qualquer adaptador, tres perguntas: **da para testar sem cobrar cliente real?
o gateway faz o que a porta pede? o que ele NAO faz?**

## O resumo, antes do detalhe

| Gateway | Da para testar? | Auth | Boleto | PIX | Cartao | Carne | Assinatura | Webhook util |
|---|---|---|---|---|---|---|---|---|
| **Efi** | **SIM** — homologacao aberta, so criar aplicacao | client_id+secret, sem certificado na API de Cobrancas | sim | sim (no mesmo boleto) | sim | sim (`/v1/carnet`) | sim (plan+subscription) | token, precisa 2a chamada |
| **Cora** | **SIM** — ambiente `stage`, mas exige certificado | mTLS + client_credentials | sim | sim (no mesmo boleto) | **nao** | sim (`/installments`, ate 24x) | **nao** | **corpo VAZIO** — ver alerta |
| **Mercado Pago** | **SIM** — credencial de teste sai na hora | Bearer, so access_token | sim | sim | sim | **nao** | sim (`/preapproval`) | HMAC-SHA256 assinado |
| **Banco Inter** | **parcial** — ha sandbox, mas so com conta PJ Inter | OAuth2 **+ mTLS obrigatorio** | sim | sim (no mesmo boleto) | nao (API separada) | nao | nao | sim |

**As duas correcoes ao que esta escrito hoje em `registro.ts`:**

1. **Efi nao depende de certificado P12 para cobranca.** A observacao atual diz
   "a Efi exige certificado P12 para PIX" — verdade para a *API Pix*, e a
   *API de Cobrancas* (`cobrancas.api.efipay.com.br`) e outra, autenticada so
   por client_id/client_secret. O boleto da Efi ja sai com QR Code PIX embutido
   ("Bolix"), entao para o que o RASTOR precisa **o certificado nao entra**.
   Isso derruba o unico obstaculo declarado: a Efi e a de menor atrito para ser
   a segunda implementada.
2. **O Inter tem sandbox** (`cdpj-sandbox.partners.uatinter.co`), ao contrario
   do que se repete em foruns. O que ele nao tem e sandbox *sem conta*: a
   credencial e o certificado saem do Internet Banking PJ. Ou seja, o
   impedimento nao e "nao existe homologacao", e sim "e preciso ter a conta".

## Efi Bank (`chave: 'efi'`)

- **Portal:** https://dev.efipay.com.br/docs/api-cobrancas/
- **Base producao:** `https://cobrancas.api.efipay.com.br`
- **Base homologacao:** `https://cobrancas-h.api.efipay.com.br`
- **Credencial:** conta Efi > API > nova aplicacao. Cada aplicacao nasce com
  **dois pares** de chave, um por ambiente. Homologacao nao precisa ser
  liberada por ninguem — e o motivo de ser a primeira da fila.
- **Token:** `POST /v1/authorize`, HTTP Basic Auth com client_id:client_secret,
  corpo `{"grant_type":"client_credentials"}`. `access_token` vale **600s
  (10 min)** por padrao — curto: o adaptador precisa de cache com renovacao,
  e nao de um token por processo.

Endpoints que cobrem a porta:

| Porta | Efi |
|---|---|
| `criarCobranca` | `POST /v1/charge/one-step` (ou `POST /v1/charge` + `POST /v1/charge/:id/pay`) |
| `consultarCobranca` | `GET /v1/charge/:id` |
| `cancelarCobranca` | `PUT /v1/charge/:id/cancel` |
| carne | `POST /v1/carnet`, `GET /v1/carnet/:id`, `PUT /v1/carnet/:id/cancel` |
| baixa manual | `PUT /v1/charge/:id/settle` e `PUT /v1/carnet/:id/parcel/:parcel/settle` |
| assinatura | plano + assinatura (`/v1/plan` + subscription) |

- **Status:** `new`, `waiting`, `paid`, `unpaid`, `refunded`, `contested`,
  `settled`, `canceled`, `expired`. Note que ha `refunded` **e** `contested`
  separados — casam com o `estornado` que a porta ja distingue de `cancelado`.
- **Resposta traz** `barcode` (linha digitavel), `link`/`billet_link`, PDF,
  e o QR Code PIX em base64. E o unico dos quatro que entrega tudo o que
  `CobrancaNoGateway` pede **numa chamada so**.
- **Carne:** corpo com `items`, `customer`, `expire_at` (primeira parcela),
  `repeats` (numero de parcelas), `split_items`, `configurations`
  (multa e juros). Resposta traz `carnet_id`, `charges[]` com cada parcela,
  `barcode`, `link` e `pdf`.
- **Webhook:** a Efi manda um POST com um **token**, e o conteudo real sai numa
  segunda chamada (`/v1/notification/:token`). Isso **quebra a assinatura de
  `interpretarWebhook`**, que e sincrona e sem I/O de proposito. Ver "O que a
  porta vai precisar mudar".

## Cora (`chave: 'cora'`)

- **Portal:** https://developers.cora.com.br/
- **Base stage:** `https://matls-clients.api.stage.cora.com.br/`
- **Base producao:** `https://matls-clients.api.cora.com.br/`
  (o prefixo `matls-` e literal: e o host que exige o certificado)
- **Credencial:** Conta > Integracoes via APIs. Integracao Direta usa
  **certificado + chave privada distintos por ambiente**.
- **Token:** `POST /token`, `Content-Type: application/x-www-form-urlencoded`,
  corpo `grant_type=client_credentials&client_id=...`, **enviado junto com o
  certificado** (`--cert` / `--key`; em Node, `Agent` com `cert`/`key`).
  Resposta: `access_token`, `token_type: Bearer`, `expires_in: 86400` (24h).
- **Valores em centavos, inteiros.** R$ 10,01 vai como `1001`. O RASTOR guarda
  reais decimais — a conversao e do adaptador, e errar isso cobra 100x.
- **`Idempotency-Key` (UUID) e obrigatorio** na emissao. Bom: e exatamente o
  que evita cobranca duplicada em retentativa.

| Porta | Cora |
|---|---|
| `criarCobranca` | `POST /v2/invoices` |
| `consultarCobranca` | `GET /v2/invoices/{id}` |
| `cancelarCobranca` | `DELETE /v2/invoices/{id}` -> 204; 422 `REC-0006` se ja pago |
| carne | `POST /v2/invoices/installments`, ate **24 parcelas** |
| webhook | `POST /endpoints` (cadastro), resources `invoice`/`transfer`/`payment` |

- **Corpo da emissao:** `customer` (nome, `document`, email, endereco),
  `services[]` (nome, descricao, `amount` em centavos), `payment_terms`
  (`due_date` AAAA-MM-DD, `fine`, `interest`, `discount`) e `payment_forms`
  (`BANK_SLIP`, `PIX`).
- **Resposta traz** `payment_options.bank_slip.digitable` (linha digitavel),
  `barcode`, `url` (PDF) e `pix.emv` (o copia-e-cola). **Nao devolve o QR Code
  em imagem** — `DadosPix.qrcodeBase64` fica `null` e a imagem tem de ser
  gerada do `emv` do nosso lado.
- **Carne:** `installment.number_of` (quantidade) e `due_date` com
  `day_of_month` ou lista de `dates`. O `POST /installments` pode **demorar
  ~40s** e so a primeira parcela e registrada na hora; as demais entram em
  paralelo depois. Um adaptador com timeout curto vai marcar como falha um
  carne que deu certo.
- **Nao tem cartao nem assinatura.** As `capacidades` planejadas hoje no
  registro (`PLANEJADO`) ja estao certas para a Cora, exceto `carne`, que ela
  **tem** e esta declarado como `false`.
- **Ao pagar pelo QR Code PIX, o boleto de codigo de barras e cancelado
  automaticamente** — nao ha risco de pagamento em duplicidade.

### Alerta: o webhook da Cora chega sem corpo

A propria documentacao ("Exemplo de POST da Notificacao") mostra
`content-length: 0`. O que chega sao **cabecalhos**: `user-agent: Cora-Webhook`,
`webhook-event-id`, `webhook-event-type` (ex.: `invoice.paid`) e
`webhook-resource-id`.

Consequencia direta: `EventoDeCobranca` pede `valorPago` e `pagoEm`, e a Cora
**nao manda nenhum dos dois**. Para a Cora, saber quanto entrou exige um
`GET /v2/invoices/{resource-id}` depois da notificacao. E tambem **nao ha
assinatura nem HMAC documentados** — a autenticidade depende de a URL do
webhook ser secreta, o que e fraco. Ver a secao final.

Triggers assinaveis por resource: `invoice` (drafted, created, paid, canceled,
overdue), `transfer`, `payment`, `register`, `service_receipt`.

## Mercado Pago (`chave: 'mercadopago'`)

- **Portal:** https://www.mercadopago.com.br/developers/pt/reference
- **Base unica:** `https://api.mercadopago.com` (nao ha host de sandbox — o que
  separa teste de producao e a credencial e o usuario de teste)
- **Credencial:** criar aplicacao no painel; **as credenciais de teste nao
  precisam de ativacao**. E o de obtencao mais rapida dos quatro.
- **Auth:** `Authorization: Bearer <access_token>`. Sem certificado, sem
  endpoint de token, sem expiracao a gerir. O mais simples de todos.
- **`X-Idempotency-Key` obrigatorio** na criacao.

| Porta | Mercado Pago |
|---|---|
| `garantirPagador` | `POST /v1/customers`, `GET /v1/customers/search` (busca por **e-mail**; nao ha busca por documento) |
| `criarCobranca` | **`POST /v1/payments`** — ver a correcao abaixo |
| `consultarCobranca` | `GET /v1/payments/{id}` |
| `cancelarCobranca` | `PUT /v1/payments/{id}` com `status: cancelled`; estorno em `/refunds` |
| assinatura | `POST /v1/preapproval`, `POST /v1/preapproval_plan` |
| carne | **nao existe** — teria de virar N cobrancas do nosso lado |

> **CORRECAO (23/08/2026, ao implementar).** Esta pesquisa recomendava a Orders
> API (`POST /v1/orders`) por ser a mais nova. **Estava errada para este
> sistema.** `modules/webhooks` casa o `data.id` da notificacao contra
> `invoices.provider_id`, e o `data.id` que o Mercado Pago manda e o id do
> PAGAMENTO. Emitir por `/v1/orders` devolveria um id de ORDEM: a cobranca
> sairia, o cliente pagaria, o webhook chegaria e **nao acharia a fatura** —
> que ficaria pendente para sempre, com a regua perseguindo quem ja pagou.
>
> A licao vale alem deste caso: **ler a documentacao do fornecedor nao basta;
> e preciso ler o que o proprio sistema ja faz.** A escolha "certa" pela API
> mais moderna era a errada pela reconciliacao que ja existe.

- **PIX:** `payment_method: {id: "pix", type: "bank_transfer"}`. Devolve
  `qr_code` (copia-e-cola), `qr_code_base64` (**imagem, o unico que entrega**)
  e `ticket_url`.
- **Boleto:** `payment_method: {id: "boleto", type: "ticket"}`. Devolve
  `ticket_url`, `barcode_content` e `digitable_line`; status `action_required`
  com `status_detail: waiting_payment`. Exige `payer` completo: `first_name`,
  `last_name`, `identification` (CPF) e `address` com CEP — **mais campos que
  os outros tres**. O `Pagador` da porta ja tem todos, mas eles sao opcionais
  la e aqui nao sao: o adaptador precisa recusar cedo, com mensagem dizendo
  qual campo falta, em vez de deixar o gateway responder 400.
- **Webhook: e o unico com assinatura de verdade.** Cabecalho `x-signature`
  com `ts` e `v1`; monta-se `id:[data.id];request-id:[x-request-id];ts:[ts];`
  e confere-se HMAC-SHA256 com o segredo do painel. **Pegadinha documentada:**
  `data.id` pode chegar com maiusculas e precisa ser passado para minusculas
  antes do calculo, senao a conferencia falha sempre.
- O `api_secret` ja previsto no registro ("Segredo do webhook") e exatamente
  esse. O webhook, como o registro diz, **ja e recebido** em `modules/webhooks`.

## Banco Inter (`chave: 'inter'`)

- **Portal:** https://developers.inter.co/references/cobranca-bolepix
- **Base producao:** `https://cdpj.partners.bancointer.com.br`
- **Base sandbox:** `https://cdpj-sandbox.partners.uatinter.co`
- **Token:** `POST /oauth/v2/token` (client_id + client_secret) — **sempre com
  o certificado mTLS**, que nao e opcional em nenhuma chamada.
- **Cobranca v3:** `/cobranca/v3/cobrancas` — emitir, consultar, consultar
  detalhe, baixar PDF e cancelar ("baixa", com motivo, ex.: `ACERTOS`).
- **Escopos:** `boleto-cobranca.read` e `boleto-cobranca.write`.
- **Campos da emissao:** `seuNumero` (nosso identificador — e o lugar natural
  do `referenciaExterna` da porta), valor, vencimento, pagador com CPF/CNPJ,
  nome e **endereco completo obrigatorio**, alem de desconto/multa/mora
  opcionais.
- **Credencial:** Internet Banking PJ > Solucoes para sua empresa > Nova
  Integracao. De la saem chaves e certificados.
- **Certificado vale 1 ano.** Depois disso e preciso gerar **nova aplicacao** —
  nao ha renovacao no lugar. Isso e uma armadilha operacional: a integracao
  para de funcionar num dia futuro sem ninguem ter mexido em nada. Se o Inter
  entrar, precisa de aviso de vencimento junto com o vigia.
- **Sem carne e sem assinatura** na API de cobranca. Cartao e produto separado.

## O que a porta vai precisar mudar (e por que nao mudar agora)

A pesquisa achou tres pontos em que `porta.ts` nao cobre o que existe la fora.
Nenhum deles justifica mexer no contrato hoje — mexer sem um segundo adaptador
escrito seria projetar contra documentacao, e nao contra codigo que rodou:

1. **`interpretarWebhook` e sincrona e sem I/O.** Serve para Asaas e Mercado
   Pago, que mandam o evento inteiro. **Nao serve para Cora** (corpo vazio) nem
   para **Efi** (manda um token e o conteudo sai em outra chamada). Quando o
   segundo desses entrar, a saida provavel e a funcao poder devolver
   "preciso consultar `<id>`" em vez do evento pronto — mantendo a traducao na
   fronteira sem obrigar o adaptador a conhecer o banco.
2. **`DadosPix.qrcodeBase64` ja nasceu anulavel** — e a Cora prova que estava
   certo: ela so devolve o `emv`. Gerar a imagem a partir do copia-e-cola e
   trabalho do nosso lado, e vale fazer uma vez, fora do adaptador.
3. **`Capacidades` nao distingue "faz" de "faz com custo".** A Cora cobra por
   cancelamento de boleto (R$ 0,30 na tabela publica). A tela hoje ofereceria
   cancelar como se fosse gratis.

## Ordem sugerida, se for implementar

1. **Efi** — homologacao aberta, sem certificado, e o unico que devolve tudo
   numa chamada. Menor risco de escrever codigo que nunca rodou.
2. **Mercado Pago** — credencial de teste imediata, webhook ja recebido, e o
   unico com assinatura HMAC. Falta so emitir.
3. **Cora** — stage existe, mas exige certificado e resolve o webhook com uma
   consulta extra; o carne de 24x e o melhor dos quatro.
4. **Banco Inter** — depende de conta PJ com certificado que expira em 1 ano;
   e o de maior custo operacional continuo, nao de maior dificuldade tecnica.

## Fontes

- Cora: https://developers.cora.com.br/docs/instrucoes-iniciais ·
  https://developers.cora.com.br/docs/client-credentials-int-direta ·
  https://developers.cora.com.br/reference/emiss%C3%A3o-de-boleto-registrado-v2 ·
  https://developers.cora.com.br/reference/emiss%C3%A3o-de-boleto-parcelado-v2 ·
  https://developers.cora.com.br/reference/cancelamento-de-boleto-v2 ·
  https://developers.cora.com.br/reference/cria%C3%A7%C3%A3o-de-endpoints ·
  https://developers.cora.com.br/reference/exemplo-de-post-da-notifica%C3%A7%C3%A3o
- Efi: https://dev.efipay.com.br/docs/api-cobrancas/credenciais ·
  https://dev.efipay.com.br/docs/api-cobrancas/boleto ·
  https://dev.efipay.com.br/docs/api-cobrancas/carne
- Mercado Pago: https://www.mercadopago.com.br/developers/pt/reference ·
  https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/payment-integration/pix ·
  https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/payment-integration/boleto ·
  https://www.mercadopago.com.br/developers/pt/news/2024/01/11/Webhooks-Notifications-Simulator-and-Secret-Signature
- Banco Inter: https://developers.inter.co/references/cobranca-bolepix ·
  https://inter.co/empresas/api-banking/ ·
  https://github.com/renatojdev/bancointer-python
