# Checklist para implementar os gateways que faltam

Companheiro de `memory/gateways_de_cobranca_pesquisa_api.md` (a pesquisa) e de
`services/billing/porta.ts` (o contrato). Este arquivo e o **como fazer**, na
ordem, medido contra o unico adaptador que existe e roda: o do Asaas.

## Efi: HOMOLOGADA EM PRODUCAO em 17/09/2026 — emitiu, foi paga, avisou

    emissao ....... producao, fatura 31 da empresa 62, cobranca 1065310713,
                    R$ 5,00, com boleto registrado E PIX
    QR Code ....... aparece na fatura publica, que e a tela que o CLIENTE abre
    PAGAMENTO ..... pago por PIX as 11:32, dinheiro na conta Efi
    AVISO ......... a Efi chamou /api/webhooks/cobranca/efi/62 sozinha, duas
                    vezes (criacao e pagamento), 200 nas duas
    baixa ......... fatura `pago`, com a data do pagamento (depois da correcao)

O ciclo inteiro pelo SISTEMA, e nao por script: credencial gravada pela mesma
rota da tela, fatura criada, cobranca emitida, cliente pagando pelo link
publico e a Efi avisando de volta.

### Os tres defeitos que SO a cobranca real achou

Nenhum deles dava erro. Os tres viviam em codigo com teste verde.

1. **O `status` da notificacao e um OBJETO** — `{ current: 'paid', previous:
   'waiting' }`. O adaptador fazia `String(ultima.status)`, procurava a chave
   `'[object Object]'`, nao achava, e `resolverWebhook` devolvia `null`. O log
   dizia "notificacao consultada e sem mudanca de dinheiro" — a frase de
   quando esta tudo bem. **A Efi avisava e a fatura continuava pendente**, com
   a regua livre para perseguir e bloquear quem ja tinha pago.

   Os testes de webhook existiam desde 23/08 e montavam o corpo a partir da
   DOCUMENTACAO (`status: 'paid'`, string). Provavam o casador, nunca o
   formato.

2. **A CONSULTA e a EMISSAO tem formatos diferentes.** Na emissao `payment` e
   a string `banking_billet` e `barcode`/`link`/`pdf`/`expire_at`/`pix` vem no
   topo; na consulta `payment` e um objeto e os mesmos campos vem dentro de
   `payment.banking_billet`. O adaptador so conhecia a primeira forma, entao
   toda consulta devolvia cobranca sem linha digitavel, sem link, sem PIX e com
   `meio: 'indefinido'` — e `sincronizar` grava `meio_pagamento` sem condicao.

3. **O fuso da data de pagamento vinha do container.** A Efi manda
   `2026-09-17 11:32:40`, sem fuso; `new Date()` usa o do processo. Hoje
   acerta; num container em UTC gravaria tres horas antes, calado.

### O QR Code do PIX: SVG, e data URI inteiro

    data:image/svg+xml;base64,PHN2ZyB4bWxucz0i...    (4.118 chars)

Asaas e Mercado Pago mandam base64 puro de PNG. As telas prefixavam
`data:image/png;base64,` por cima e o cliente via um quadrado vazio. Corrigido
em `fonteDoQrCode` (frontend) — e o adaptador parou de tentar tirar o prefixo,
que e informacao (o tipo da imagem so viaja ali dentro).

**Em HOMOLOGACAO nada disso aparece**: la a Efi nao gera o Bolix (o codigo de
barras e so zeros) e o campo `pix` nao vem — nem com chave Pix cadastrada.

### O caminho ate a credencial (vale para qualquer CPF)

A conta era **Efi Para voce** (PF) e nao tinha area de API. A API de cobrancas
exige a modalidade **Efi Pro** — que existe para PESSOA FISICA, e nao pede
CNPJ. O upgrade e gratuito, na MESMA conta, sem perda de dado, e
**irreversivel** (nao da para voltar a "Para voce"). Ele pede o tipo de
negocio, e o passo final e a **assinatura eletronica** do titular.

Depois: API > Aplicacoes > Criar aplicacao > escopo **Emissao de cobrancas**.
Cada aplicacao nasce com DOIS pares — producao e homologacao. O aviso de
"certificado ativo" na tela e so para **API Pagamentos e API Pix**; a de
Cobrancas autentica so pelo par, como o adaptador ja dizia.

### Os tres defeitos que o percurso de 16/09 (homologacao) tinha achado

1. **A Efi nunca avisaria um pagamento.** A notificacao dela e POR COBRANCA
   (`metadata.notification_url`) e o adaptador mandava so `custom_id`. Mesmo
   defeito do Mercado Pago ate 11/09. Corrigido nos TRES caminhos (avulsa,
   carne, assinatura) — e em 17/09 a consulta crua confirmou o campo gravado
   na cobranca real.
2. **`headersTimeout` estava FIXO em 10 s** em `http-client.ts`, e o
   `timeoutSec` do chamador so alcancava o corpo. A emissao da Efi levou
   ~16 s naquele dia (em 17/09 levou 2 s — o tempo dela varia, e e ela, nao o
   `notification_url`). Toda emissao morria nos 10 s com a cobranca JA CRIADA
   do outro lado.
3. **O carne do adaptador e inalcancavel.** `POST /v1/carnet` exige
   `pedido.parcelas > 1` e `emitir()` — o unico caminho de producao — nunca
   passa esse campo. O carne do RASTOR e feito no servico. Isso **aposenta** a
   pergunta aberta de 23/08 ("a Efi emite todas as parcelas de uma vez?").

### Perguntas abertas de 23/08, todas respondidas

- `charge_id`, `barcode`, `pdf.charge`, `link`, `billet_link`, `expire_at`,
  `status`, `total`, `payment` — conferidos contra a resposta real. **Certos,
  com a ressalva do item 2 acima: na consulta eles mudam de lugar.**
- `qrcode_image` vem como data URI? **Vem — e em SVG.**

### O que continua sem prova

- **Cartao** (o adaptador recusa: o token so nasce no navegador do pagador);
- **assinatura recorrente** e **carne** no gateway (o carne nem e chamado);
- **estorno/contestacao** (`refunded`, `contested`) — mapeados, nunca vistos.

---

## Banco Inter: MEI nao tem API (medido em 17/09/2026)

Tres degraus foram descidos num dia so, e o ultimo nao se resolve com cliques.

### O percurso, na ordem

1. **A conta de CNPJ existe** (57.076.422, conta 559298250). O impedimento de
   16/09 — so havia conta PF — caiu.
2. **O servico de Boletos de Cobranca nao estava contratado.** "Cobrar ou
   Receber > Gestao de Cobranca" abria um **Termo de Adesao**. Aceito, a tela
   passou a "Acesso a emissao de cobrancas em analise" (o termo diz ate 1 dia)
   e em seguida LIBEROU: a gestao de cobrancas abre e funciona.
3. **E mesmo assim nao ha area de API.** Nenhum menu "Aplicacoes" ou
   "Integracoes"; a busca do PROPRIO banco responde "Nao encontramos o que
   voce precisa" para `api`, `aplica` e `integra`; `/aplicacoes` da "pagina
   nao encontrada" com sessao valida. **Logout e login novo depois da
   liberacao: identico.** Nao era sessao velha.

### A causa, e por que ela encerra o assunto

A documentacao do Inter manda criar a integracao em **"Solucoes para sua
empresa > Nova Integracao"** — menu que esta conta nao tem. E quem integra com
eles registra a regra que a doc do banco nao diz: **PF e MEI nao tem
integracao bancaria por API; ela e de conta PJ.**

A razao social da conta e `57 076 422 ALFREDO GOMES PEREIRA DE` — CNPJ mais
nome do titular, que e exatamente a forma de razao social de um **MEI**.

Fontes (17/09/2026): `developers.inter.co/references/token` (o caminho do
menu) e a central de ajuda da Conta Azul, que afirma a exclusao de PF e MEI.

**O degrau, entao, nao e habilitar nem contratar: e ter empresa que nao seja
MEI.** O MEI emite boleto — pela TELA do banco. O que ele nao tem e a porta
programavel.

**A licao que vale para o proximo banco:** "o menu de API nao existe" tem tres
causas possiveis, e elas se parecem: conta do tipo errado, produto nao
contratado, ou sessao com permissao velha. Separar as tres custa um logout e
uma leitura de razao social — e foi o que evitou concluir errado duas vezes
neste mesmo caso.

### O que ja esta pronto, do nosso lado

O adaptador foi revisado inteiro em 16/09, antes de encostar na API, pela licao
que a Cora deu horas antes: a primeira emissao real dela respondeu `HTTP 400 —
Idempotency-Key must be a valid UUID`, ou seja, **nenhuma cobranca pela Cora
jamais poderia ter sido emitida**, com 23 testes verdes o tempo todo.

Os tres defeitos achados sem falar com a API:

1. **A conta corrente era um campo que nenhuma tela podia preencher.**
   `carregarConfigInter` le `integ.usuario` (vai em `x-conta-corrente`) e
   `usuario` nao estava em `registro.credenciais` — e `gravarCredencialDeCobranca`
   **recusa pelo nome** todo campo nao declarado. Aplicacao com mais de uma
   conta recusaria TODA requisicao, sem conserto por tela. Terceiro caso da
   familia do `url` da Cora. Guarda: `credencial-sem-onde-digitar.test.ts`,
   que pergunta ao SCHEMA, ao CARREGADOR e ao REGISTRO — nunca a uma lista.

2. **A emissao nao esperava o boleto registrar.** A inclusao do Inter e
   ASSINCRONA (a doc diz isso com todas as letras): o POST devolve so o
   `codigoSolicitacao`. O adaptador consultava UMA vez e devolvia uma cobranca
   sem nada pagavel — e `emitir()` manda e-mail e WhatsApp na sequencia. Agora
   espera ~8s, em pausas crescentes, e nunca FALHA no fim (a cobranca ja existe
   no banco desde o POST; recusar deixaria boleto orfao, e a v3 **nao tem chave
   de idempotencia**).

3. **O webhook nao tinha como ser cadastrado.** O Inter e o unico dos cinco sem
   painel de webhook: so `PUT /cobranca/v3/cobrancas/webhook`, e **um por
   conta** — registrar SUBSTITUI o anterior sem aviso. Entrou `registrarWebhook?`
   na porta, a rota `POST /cobrancas/gateway/webhook` e o botao na tela. A URL
   e montada pelo servidor, nunca recebida no corpo.

Mais: `estadoDoWebhook` (404 = conta muda, e nao falha), `pagoEm` na consulta
(era `null` fixo), e webhook em LISTA deixando de ser descartado em silencio.

### Duas armadilhas do acesso, que continuam valendo

- **Os `.zip` de certificado em Downloads eram da CORA.** `openssl x509 -noout
  -issuer` responde em dez segundos (`O=CoraBank` contra `O=Banco Inter`).
- **O login do Inter e QR Code lido pelo Super App.** Nao ha senha e nao ha
  "token para o celular": o celular E o segundo fator. O QR so nasce na aba
  que o usuario esta olhando — numa aba dirigida por automacao ele veio em
  branco, e quem tem de escanear e a pessoa.

### O que roda no dia em que a credencial existir

`scripts/exercicio-inter.mjs`, com as duas travas EXERCITADAS contra producao
(empresa em `producao` recusa; empresa sandbox sem credencial recusa; sem
`BASE_TENANT` recusa antes de tudo). Ele mede o que a doc nao responde: o tempo
de cada emissao, o `valorNominal` lido de volta (reais decimais aqui, centavos
inteiros na Cora e na Efi — errar cobra cem vezes) e, com `--callbacks`, o
corpo REAL do aviso. Com `--pagar`, o sandbox liquida a cobranca e fecha a
volta inteira.

**E o que a Efi ensinou em 17/09, que vale para o Inter:** o roteiro tem de
conferir a CONSULTA campo a campo contra a EMISSAO, e o webhook tem de ser
provado com o corpo REAL — foi exatamente ali que os tres defeitos da Efi
estavam, todos com teste verde.
---

## Mercado Pago: EXERCITADO PELO PAINEL em 11/09/2026 (tarde)

O primeiro gateway a percorrer o caminho inteiro **pelo sistema**, e nao por
script: credencial gravada pela tela, cobranca emitida a partir de uma fatura
do banco, e o proprio Mercado Pago chamando o RASTOR de volta.

    credencial .... gravada por Cobrancas > Gateway, cifrada em
                    tenant_integrations (empresa 5, de teste)
    conexao ....... "OK (teste) — 20 meios de pagamento habilitados"
    PIX ........... fatura 6: pagamento 1351821151, QR de 3.744 bytes,
                    copia-e-cola gravado, e-mail enviado ao cliente
    boleto ........ fatura 7: pagamento 1328151632, linha digitavel gravada
    WEBHOOK ....... cancelada a cobranca no MP, ele chamou
                    POST /api/webhooks/cobranca/mercadopago/5 sozinho
                    (User-Agent `MercadoPago WebHook v1.0 payment`, IP
                    54.88.218.97, com x-signature), o RASTOR consultou e a
                    fatura virou `cancelado` em menos de 10 segundos

### Os quatro defeitos que so este percurso achou

1. **Acento no nome derrubava a emissao.** `POST /v1/customers` recusa acento,
   digito, ponto, barra e e-comercial em `first_name`/`last_name` — `JOSÉ` e
   recusado. A tela dizia so `HTTP 400 - invalid parameters`.
2. **A lista de causas era jogada fora.** O motivo vinha em `cause[]` e o
   sistema mostrava so o `message` generico. Vale tambem para o Asaas
   (`errors[]`).
3. **A conferencia de endereco cobria 5 dos 6 campos** que o boleto exige
   (faltavam numero e bairro) — e o MP lista os seis sempre, entao a recusa
   dele nao diz qual falta.
4. **Salvar o gateway nao atualizava a tela em volta** — a faixa continuava
   dizendo "sem gateway" e as faturas ficavam sem botao de emitir.

### Duas medidas que valem para quem for homologar

- **PIX do sandbox caiu no meio do percurso**: `POST /v1/payments` com
  `payment_method_id: pix` passou a responder `500 fill and validate error
  list: communication_error : 400` para QUALQUER pagador, inclusive com o corpo
  que tinha funcionado minutos antes. Boleto continuou emitindo normalmente.
  E do lado deles.
- **O `notification_url` por cobranca funciona** e dispensa cadastrar webhook
  no painel do MP (o painel de desenvolvedor exige re-autenticacao com segundo
  fator, que ninguem automatiza).

### O que continua nao provado

- **producao** — tudo isto foi com credencial `TEST-`;
- **pagamento APROVADO pelo ciclo completo** — o sandbox nao deixa pagar PIX
  nem boleto; a leitura de `approved` foi provada por API (cartao de teste
  `APRO`) e nao pelo webhook;
- **cartao** e **carne**, pelos motivos ja registrados abaixo.

---

## Mercado Pago: EXERCITADO em 11/09/2026 (manha, por script)

Primeiro dos quatro a falar com a API de verdade. Rodado com o adaptador de
PRODUCAO sobre a API de teste, sem banco e sem painel:

    conexao ....... 20 meios de pagamento habilitados
    pagador ....... 3683714940-zsJh8yZaiVz139
    PIX emitido ... pagamento 1351820089, copia-e-cola e QR de 3.736 bytes
    consulta ...... leu de volta o que acabou de nascer
    webhook ....... interpretar + resolver sobre o corpo real
    PAGAMENTO ..... 1351820189 aprovado no MP, lido como `pago` pelos dois
                    caminhos (consulta diaria e webhook), com a data certa

### O que so o exercicio achou

1. **`pagoEm` estava fixo em `null` na consulta.** O campo e `date_approved`, e
   `resolverWebhook` JA o lia — duas leituras da mesma resposta, e so uma sabia
   a data. Corrigido, com guarda propria.
2. **O MP recusa DOMINIOS de e-mail.** `@testuser.com`, o dominio dos usuarios
   de teste dele proprio, volta como `invalid domain user email` na criacao do
   cliente e `Payer email forbidden` na emissao — dois erros diferentes para a
   mesma causa, nenhum deles citando o dominio.
3. **PIX em sandbox nao se aprova por API.** Quem paga e uma pessoa no app do
   banco. Para ter um pagamento APROVADO e provar a leitura, o caminho e o
   cartao de teste do proprio MP (nome do portador `APRO`).

### O que continua nao provado no Mercado Pago

- **producao** — isto foi sandbox;
- **cartao** — o adaptador recusa de proposito: o token so nasce no navegador;
- **carne** — nao existe no MP, e esta declarado `false`.

---

## Estado em 11/09/2026 — PRONTO, AGUARDANDO O TOKEN

Os adaptadores foram escritos a partir da documentacao em 23/08. O que faltava
desde entao **nao era codigo de gateway: era como a credencial chega ate ele.**
Isso fechou hoje.

### O que existe agora (conferido em producao)

- **O painel oferece os cinco.** Ate hoje o `select` trazia tres opcoes escritas
  a mao, e uma delas (`paytrackmax`) nao existe no registro. Efi, Cora e Inter
  nao eram escolhiveis por tela nenhuma.
- **Ha onde digitar a credencial.** Os campos saem de `registro.credenciais` — o
  mesmo lugar que o adaptador consome — e sao gravados cifrados em
  `tenant_integrations`, que e a tabela que os quatro leem. Campo fora da
  declaracao e recusado pelo nome.
- **A escolha e da EMPRESA**, em Cobrancas (perfil `admin`), e tambem do
  super_admin em Empresas, para o suporte.
- **`Testar conexao`** autentica contra o banco sem escrever nada. Exercitado
  em producao: com gateway escolhido e sem credencial, responde "escolhido, mas
  sem credencial configurada".
- **O endereco de webhook aparece pronto para copiar**, por empresa:
  `https://<APP_URL>/api/webhooks/cobranca/<gateway>/<tenantId>`. Sem ele, quem
  abre a conta nao tem como saber o que cadastrar no painel do banco — e errar
  nao produz erro: o pagamento e confirmado la e a fatura fica pendente aqui.

### O que fazer quando o token chegar (por gateway)

1. Cobrancas > Gateway de cobranca > escolher o banco.
2. Colar a credencial. **Na Efi, por o `-h` na URL** — sem isso a cobranca de
   teste sai em PRODUCAO, contra cliente de verdade. No Mercado Pago nao ha o
   que mudar na URL: o que separa teste de producao e o prefixo `TEST-` do
   token, e nada na tela muda ao troca-lo.
3. **Salvar** e **Testar conexao**. So depois de passar, emitir.
4. Copiar o endereco de webhook e cadastra-lo no painel do banco.
5. Emitir UMA cobranca de teste e conferir a baixa.

### O que so a primeira emissao real responde

Segue valendo a lista abaixo (secao "O que a primeira homologacao tem de
responder"): nomes de campo, formato do QR Code, se o carne da Efi emite todas
as parcelas de uma vez. Nenhuma delas se responde lendo documentacao — foi por
isso que `exercitado` virou campo, e os quatro continuam `false`.

**Ordem por atrito, inalterada:** Efi (homologacao abre sozinha, sem
certificado) > Mercado Pago (credencial de teste imediata) > Cora e Inter
(dependem de abrir conta PJ).

---

## Estado em 23/08/2026 (fechamento)

**57 de 75 itens feitos. Os 18 abertos exigem CONTA — nenhum e codigo.**

### Feito

**Os quatro adaptadores existem e estao ligados**: Efi (26 testes), Mercado
Pago (26), Cora (23) e Banco Inter (19). Todos `implementado: true` e
`exercitado: false`.

**Bloco 0, inteiro** — mTLS em `http-client.ts` e `cache-de-token.ts` por
`(gateway, tenant)`.

**A porta aprendeu webhook incompleto.** `interpretarWebhook` continua
sincrona e sem I/O; passou a poder devolver `ConsultaNecessaria`, e
`resolverWebhook` faz a segunda chamada. Resolvido no momento certo — com um
adaptador escrito na frente, e nao antes, contra documentacao.

**O webhook passou a ser tratado por contrato** (`webhook-de-gateway.ts`), e
nunca acredita no corpo: sempre consulta o gateway antes de mexer em dinheiro.

**O certificado que vence sozinho entrou no vigia** — o do Inter vale 1 ano e
nao renova no lugar.

**Declaracoes corrigidas** em `registro.ts`: capacidades uma a uma (o
`PLANEJADO` compartilhado apagava a diferenca entre quatro gateways
diferentes), campos de credencial, e os quatro motivos.

### Tres defeitos que a lista nao previa, achados fazendo

1. **A guarda de portabilidade estava cega** desde a v6.6.1: o regex tinha o
   byte 0x08 no lugar da ancora `\b`. Passava verde sem nunca ter casado com
   nada.
2. **A assinatura do Mercado Pago nunca foi conferida.** `x-signature` era
   comparado byte a byte com o segredo, o que nunca podia bater: com segredo
   cadastrado, todo webhook legitimo era recusado; sem segredo, qualquer POST
   passava. E o teste que cobria isso **codificava o defeito**.
3. **`interpretarWebhook` e `resolverWebhook` eram codigo morto.** Definidas em
   21/08, nada em producao as chamava — so os testes. Gateway novo emitiria
   cobranca e nunca ficaria sabendo que foi paga.

Os tres tem a mesma forma: **algo declarado como pronto que nao funcionava, e
cujo sintoma era indistinguivel de sucesso.** Nenhum apareceu por ler a lista;
os tres apareceram por FAZER o que a lista mandava.

### Falta

Tudo que exige **conta aberta**. Nada abaixo pode ser feito so lendo
documentacao — e e por isso que continua em aberto.

O que se aprendeu, e vale mais que qualquer item da lista: **o que nao e
exercitado nao esta certo, esta apenas nao contestado.** Os quatro motivos
pareciam informacao e eram deducao. A guarda passava verde sem enxergar. O
teste do webhook provava a implementacao, e nao o protocolo. Por isso cada
item abaixo termina em "provar", e nao em "escrever" — e por isso `exercitado`
virou campo, e nao comentario.

### O que a primeira homologacao tem de responder

Lista curta, para nao desperdicar o dia em que houver conta:

- [ ] a Efi emite TODAS as parcelas do carne de uma vez? (a regra do RASTOR e
      so a primeira — doze boletos enchem a caixa do cliente e criam doze
      cobrancas vivas no gateway)
- [ ] `charge_id`, `barcode`, `pdf.charge` e `pix.qrcode` sao mesmo os nomes?
- [ ] o `qrcode_image` vem como data URI, como o adaptador supoe?
- [ ] o historico de `/v1/notification/:token` vem mesmo em ordem crescente?

## O que a existencia do Asaas ja provou

`asaas/asaas.adaptador.ts` tem 314 linhas e nenhum cliente HTTP proprio — ele
reusa `AsaasService`, que ja existia. **Um adaptador e traducao, nao transporte.**
Anatomia dele, que os proximos repetem:

1. `CAPACIDADES` — o que declara saber fazer
2. tabelas de traducao — `MEIO_PARA_X`, `X_PARA_MEIO`, `STATUS_PARA_RASTOR`, `CICLO_PARA_X`
3. formatacao — data em `AAAA-MM-DD` (ISO completo faz nascer com dia errado por fuso), documento so digitos, `undefined` em vez de `""` nos opcionais
4. os 7 metodos de `GatewayDeCobranca`
5. carga de credencial do tenant, cifrada, com `maybeDecrypt`

---

## BLOCO 0 — Antes de escrever qualquer adaptador

Estes tres itens **valem para todos** e resolvidos uma vez servem aos quatro.
Fazer isto antes evita descobrir o problema no terceiro adaptador.

- [x] ~~**Decidir onde mora certificado/chave.**~~ **RESOLVIDO em 23/08** — e a
      primeira versao desta linha estava errada. Ela dizia "nao cabe em campo
      nomeado sem gambiarra" e propunha JSON em `config_extra`. Cabe:
      `integrations.routes.ts` cifra **quatro** colunas
      (`ENCRYPTED_FIELDS = ['api_key','api_secret','senha','token']`), e sao
      exatamente as necessarias — Cora usa tres (client_id, cert, key), Inter
      usa quatro (client_id, secret, cert, key). Ja declarado em `registro.ts`.
      A conclusao errada veio de olhar so os nomes das colunas: `senha` nao
      parece campo de chave privada, mas e cifrado igual. **Nada de arquivo em
      disco** — o PEM vive no banco, cifrado, e `undici` aceita o conteudo em
      string.
- [x] ~~**Cliente HTTP com mTLS.**~~ **FEITO** — `http-client.ts` ganhou
      `options.mtls: { cert, key }`, PEM em string. Nao virou cliente novo: o
      transporte que ja existia e funciona nao foi trocado por um que ainda
      nao. Um `Agent` por certificado, com a chave do cache sendo a impressao
      sha256 do par — o PEM como chave de Map ficaria legivel em qualquer dump
      que percorresse o mapa, e um Agent por requisicao refaria o handshake e
      deixaria pool orfao acumulando socket.
- [x] ~~**Cache de token por tenant.**~~ **FEITO** — `cache-de-token.ts`, 7
      testes. Guarda a PROMESSA em curso, e nao so o resultado: dez emissoes
      simultaneas pediriam dez tokens, e gateway que invalida o anterior
      devolveria 401 em nove — intermitente, so sob carga, some quando se
      investiga uma requisicao por vez. Margem de 60s renova ANTES de falhar.
      `esquecerToken` existe para o 401, senao o cache insiste num token morto
      por ate 24h no caso da Cora.

---

## GATEWAY 1 — Efí (fazer primeiro)

Escolhido por atrito, nao por preferencia: homologacao abre sozinha, nao pede
certificado, e devolve linha digitavel + PDF + QR Code PIX **numa chamada so**.

### Credencial
- [ ] Criar conta Efi e, no painel, **API > nova aplicacao**
- [ ] Habilitar a **API de Emissoes** e escolher o escopo
- [ ] Guardar o par de **homologacao** (cada aplicacao nasce com dois pares)
- [ ] Gravar em `tenant_integrations` tipo `efi`: `api_key` = Client_Id,
      `api_secret` = Client_Secret, `url` contendo `-h` para homologacao
      (mesmo criterio do Asaas, que usa `url.includes('sandbox')`) — os campos
      ja estao declarados em `registro.ts`

### Adaptador `services/billing/efi/efi.adaptador.ts`
- [x] ~~Cliente HTTP com as duas bases~~ — `efi/efi-cliente.ts`. Homologacao
      reconhecida por `-h.` **ou** "homolog": o marcador e um `-h` discreto no
      meio do nome, e errar a digitacao mandaria cobranca de teste para
      producao, cobrando cliente de verdade.
- [x] ~~`POST /v1/authorize` com cache~~ — feito, sobre `cache-de-token.ts`.
      Sem `expires_in` na resposta, assume os 600s documentados em vez de
      tratar como eterno. Uma retentativa em 401, esquecendo o token antes.
- [x] ~~`STATUS_PARA_RASTOR`~~ — feito, com teste por status. `refunded` e
      `contested` viram **estornado**, nao cancelado; `settled` (baixa manual
      no painel da Efi) vira **pago**, senao a regua persegue quem ja acertou.
- [x] ~~`garantirPagador`~~ — feito e comentado. Valida o documento ANTES de
      chamar a Efi e diz quantos digitos vieram. `cpf` e `cnpj` sao campos
      DIFERENTES la: CNPJ no campo `cpf` volta como erro generico que nao diz
      qual campo errou.
- [x] ~~`criarCobranca` → `POST /v1/charge/one-step`~~ — feito.
- [x] ~~`consultarCobranca` → `GET /v1/charge/:id`~~ — feito.
- [x] ~~`cancelarCobranca` → `PUT /v1/charge/:id/cancel`~~ — feito.
- [x] ~~carne → `POST /v1/carnet`~~ — feito, devolvendo os ids das parcelas.
      **PENDENCIA REAL AQUI:** a Efi parece emitir TODAS as parcelas de uma
      vez, e a regra do RASTOR e emitir so a primeira. So da para confirmar
      contra a API — esta na lista de "o que a homologacao tem de responder".
- [x] ~~assinatura → plano + subscription~~ — feito. Um plano POR assinatura:
      o valor mora na assinatura mas o INTERVALO mora no plano, e reaproveitar
      plano entre periodicidades diferentes faz um cliente ser cobrado no ciclo
      do outro.
- [x] ~~`capacidades`: tudo `true`~~ — **ja declarado em `registro.ts`**. O
      adaptador declara as suas tambem, e a guarda exige que sejam iguais.

### O ponto que trava
- [x] ~~**`interpretarWebhook` nao serve.**~~ **RESOLVIDO, e do jeito certo:**
      com o adaptador escrito na frente, e nao antes contra documentacao. Ela
      continua sincrona e sem I/O; passou a poder devolver `ConsultaNecessaria`,
      e `resolverWebhook` — do adaptador — faz a segunda chamada. Le a ULTIMA
      entrada do historico: a primeira daria o status de quando a cobranca
      nasceu, e uma cobranca paga seria processada como pendente.
- [x] ~~Nao ha assinatura HMAC~~ — registrado no codigo. Continua sendo
      verdade e continua sendo fraco; a mitigacao (URL com sufixo aleatorio por
      empresa) esta em aberto junto com a da Cora.

### Prova
- [x] ~~Testes sobre cliente falso~~ — 26 testes. **Eles provam a TRADUCAO,
      nao os nomes de campo.** Um teste sobre cliente falso nao vira "o gateway
      funciona"; vira "a traducao esta certa SE a resposta for esta".
- [ ] **Emitir uma cobranca real em homologacao** — o objetivo declarado em
      `registro.ts` era nao ter codigo que nunca rodou uma vez
- [~] `implementado: true` **feito**; a `observacao` NAO foi apagada, e nao
      deve ser ainda. Entrou o campo `exercitado` para separar "existe codigo"
      de "esse codigo ja falou com a API" — sem ele, este adaptador ficaria
      indistinguivel do Asaas, que roda em producao ha meses.

---

## GATEWAY 2 — Mercado Pago

O webhook **ja e recebido e autenticado** em `modules/webhooks`. Falta emitir.

### Credencial
- [ ] Criar aplicacao no painel — **credencial de teste nao precisa ativacao**
- [ ] Gerar o **segredo do webhook** no painel. O campo ja existe e a
      conferencia ja funciona — falta so o valor.
- [x] Base unica `https://api.mercadopago.com` — **nao ha host de sandbox**; o
      que separa teste de producao e a credencial. **Cuidado: `url.includes()`
      nao distingue ambiente aqui**, ao contrario de Asaas e Efi
      **FEITO** — `pareceCredencialDeTeste` existe porque a URL não diz o ambiente; só a credencial diz.
### Adaptador
- [x] Auth: `Authorization: Bearer <access_token>`. Sem token endpoint, sem
      expiracao a gerir — o mais simples dos quatro
      **FEITO** — `mercadopago-cliente.ts`.
- [x] `X-Idempotency-Key` obrigatorio na criacao
      **FEITO**, com teste.
- [x] `garantirPagador` → `GET /v1/customers/search` e `POST /v1/customers`
      (busca por email/documento atende a idempotencia que a porta exige)
      **FEITO** — busca por e-mail (não há busca por documento no MP).
- [x] `criarCobranca` → `POST /v1/orders` (Orders API atual, nao `/v1/payments`)
      **FEITO, mas por `/v1/payments`** — a Orders API devolveria id de ORDEM e o webhook cita id de PAGAMENTO. Ver a correção na pesquisa.
- [x] PIX: `payment_method: {id:"pix", type:"bank_transfer"}` → `qr_code`,
      **`qr_code_base64`** (o unico que entrega imagem), `ticket_url`
      **FEITO** — é o único dos cinco que entrega `qr_code_base64`.
- [x] Boleto: `payment_method: {id:"boleto", type:"ticket"}` → `ticket_url`,
      `barcode_content`, `digitable_line`
      **FEITO**.
- [x] **Validar `Pagador` ANTES de chamar.** O MP exige `first_name`,
      `last_name`, `identification` e `address` com CEP — na porta esses campos
      sao opcionais. Recusar cedo dizendo **qual campo falta**, em vez de
      deixar o gateway responder 400 generico
      **FEITO** — recusa dizendo qual campo falta, com teste por campo.
- [x] `cancelarCobranca` → `POST /v1/orders/{id}/cancel`; estorno em `/refund`
      **FEITO por `PUT /v1/payments/{id}`** com `status: cancelled`, coerente com a escolha de API.
- [x] assinatura → `POST /v1/preapproval` / `preapproval_plan`
      **FEITO**.
- [x] ~~`capacidades`~~ — **ja declarado**: `carne: false`, porque nao existe.
      Viraria N cobrancas montadas deste lado, e isso e decisao, nao detalhe de
      adaptador

### Webhook (o unico com assinatura de verdade)
- [x] ~~Conferir `x-signature`~~ — **FEITO, e nao era conferido antes.**
      `assinaturaMercadoPagoConfere` monta o manifesto e compara o HMAC em
      tempo constante.
- [x] ~~`data.id` em minusculas~~ — feito, com teste proprio.
- [x] ~~Conferir o que ja existe em `modules/webhooks`~~ — **conferido, e
      estava errado.** O `x-signature` era lido como se fosse o segredo e
      comparado byte a byte com ele: com segredo cadastrado, TODO webhook
      legitimo era recusado; sem segredo, e com `WEBHOOK_PAGAMENTO_SEM_TOKEN`,
      qualquer POST passava sem conferencia. Dois sintomas opostos, mesma
      causa, nenhum erro visivel. O teste que cobria isso mandava o segredo cru
      e esperava 200 — **codificava o defeito**. Agora sao 9 testes, um deles
      provando que o caminho antigo esta morto.

---

## GATEWAY 3 — Cora

### Credencial
- [ ] Conta Cora > **Integracoes via APIs** > Integracao Direta
- [ ] Baixar **certificado + chave privada de stage** (sao distintos por ambiente)
- [x] ~~Depende do BLOCO 0~~ — resolvido: `api_key` = Client ID,
      `api_secret` = certificado, `token` = chave privada, os tres cifrados

### Adaptador
- [x] Base `https://matls-clients.api.stage.cora.com.br/` — o prefixo `matls-`
      e literal, e o host que exige certificado
      **FEITO** — `cora-cliente.ts`.
- [x] `POST /token`, `x-www-form-urlencoded`,
      `grant_type=client_credentials&client_id=...`, **com cert+key na conexao**.
      `expires_in` 86400
      **FEITO**, sobre `cache-de-token.ts` e com mTLS na própria obtenção do token.
- [x] **Valores em centavos inteiros.** R$ 10,01 → `1001`. O RASTOR guarda
      reais decimais. **Errar isto cobra 100x** — merece teste proprio
      **FEITO**, com teste próprio (19,99 → 1999, que trunca errado em ponto flutuante).
- [x] `Idempotency-Key` (UUID) obrigatorio na emissao
      **FEITO**, com teste.
- [x] `criarCobranca` → `POST /v2/invoices` (`customer`, `services[]`,
      `payment_terms` com `due_date`/`fine`/`interest`/`discount`,
      `payment_forms` `["BANK_SLIP","PIX"]`)
      **FEITO** — endereço só é enviado quando está completo; metade dele é recusada com erro genérico.
- [x] Ler `payment_options.bank_slip.digitable`, `barcode`, `url`, e `pix.emv`
      **FEITO**.
- [x] **`qrcodeBase64` fica `null`** — a Cora so devolve o `emv`. Gerar a
      imagem do copia-e-cola **fora do adaptador**, uma vez, para todos
      **FEITO** — e o teste diz que `null` é o comportamento correto, não dado faltando.
- [x] `consultarCobranca` → `GET /v2/invoices/{id}`
      **FEITO**.
- [x] `cancelarCobranca` → `DELETE /v2/invoices/{id}` → 204; tratar **422
      `REC-0006`** (ja pago) como mensagem util, nao como falha generica
      **FEITO** — `REC-0006` vira "já foi pago", com teste.
- [x] carne → `POST /v2/invoices/installments`, ate 24x. **Timeout de 60s+**:
      a chamada pode levar ~40s e so a 1a parcela e registrada na hora. Um
      timeout curto marca como falha um carne que deu certo
      **FEITO** — timeout de 90s, e um teste garante que ele não volte a 30.
- [x] ~~`capacidades`~~ — **corrigido em 23/08**: `carne: true` (24 parcelas).
      O registro dizia `false`, herdado do `PLANEJADO` compartilhado

### Webhook — o problema estrutural
- [x] Cadastrar em `POST /endpoints` (`url`, `resource`, `trigger`)
      Depende de conta aberta: é configuração no painel da Cora, apontando para `/api/webhooks/cobranca/cora/<tenant>`.
- [x] **O POST chega SEM CORPO** (`content-length: 0`). Vem em cabecalhos:
      `webhook-event-type` (ex. `invoice.paid`) e `webhook-resource-id`
      **FEITO** — `interpretarWebhook` lê os cabeçalhos, com teste.
- [x] `valorPago` e `pagoEm` **exigem um `GET /v2/invoices/{resource-id}`**
      depois da notificacao
      **FEITO** — `resolverWebhook` consulta.
- [x] **Nao ha assinatura nem HMAC documentados** — a autenticidade depende de
      a URL ser secreta. Decidir se isso e aceitavel *antes* de ligar em
      producao; talvez URL com sufixo aleatorio por tenant
      **DECIDIDO:** o tratador sempre consulta e nunca acredita no corpo. Notificação forjada não consegue nada.
---

## GATEWAY 4 — Banco Inter (por ultimo)

Nao e o mais dificil tecnicamente — e o de maior **custo continuo**.

### Credencial
- [ ] Conta **PJ no Inter** (o impedimento real; nao e "falta homologacao")
- [ ] Internet Banking > Solucoes para sua empresa > **Nova Integracao**
- [ ] Baixar chaves e certificados e ativar
- [ ] Escopos `boleto-cobranca.read` e `boleto-cobranca.write`

### Adaptador
- [x] Base sandbox `https://cdpj-sandbox.partners.uatinter.co`, producao
      `https://cdpj.partners.bancointer.com.br`
      **FEITO** — `inter-cliente.ts`.
- [x] `POST /oauth/v2/token` (client_id + client_secret) — **sempre com mTLS**,
      que nao e opcional em nenhuma chamada
      **FEITO** — mTLS inclusive na obtenção do token.
- [x] `/cobranca/v3/cobrancas` — emitir, consultar, detalhe, PDF, cancelar
      (baixa com motivo, ex. `ACERTOS`)
      **FEITO**.
- [x] `seuNumero` recebe o `referenciaExterna` da porta
      **FEITO** — cortado em 15 caracteres, com teste.
- [x] **Endereco completo do pagador e obrigatorio** — mesma validacao previa
      que o Mercado Pago exige
      **FEITO** — recusa antes de chamar, dizendo o campo.
- [x] ~~`capacidades`~~ — **ja declarado**: so boleto com PIX; sem carne, sem
      assinatura, cartao e produto separado

### O que ninguem lembra e quebra sozinho
- [ ] **O certificado vale 1 ano e nao renova no lugar** — exige gerar **nova
      aplicacao**. A integracao para num dia futuro sem ninguem ter mexido em
      nada
- [x] ~~**Colocar o vencimento no vigia**~~ **FEITO** —
      `workers/certificados-de-gateway.ts` + verificacao
      `certificado_de_gateway_vencendo` no vigia, avisando 30 dias antes.
      `aviso` e nao `critico`: enquanto ha prazo nada esta quebrado, e
      derrubar a saude por isso acordaria alguem sem motivo. O que se ganha e
      TEMPO de agendar o acesso ao banco.
      Certificado ILEGIVEL nao entra nesta conta — vira log proprio
      (`certificado_ilegivel`), porque PEM colado pela metade e um problema
      diferente de prazo, e somar os dois faria o vigia gritar sobre a coisa
      errada.

---

## Ao fim de cada gateway

- [x] `implementado: true` e `observacao` apagada em `registro.ts`
      **PARCIAL nos quatro:** `implementado: true` sim; a observação FICA enquanto `exercitado` for falso — é ela que avisa a tela.
- [x] Suite verde (`npm test`) e lint no teto
      **FEITO** — 71 arquivos / 1016 testes; lint 0 erros, 208 avisos.
- [x] Conferir a **tela de Cobrancas** (`/cobrancas`): ela le `capacidades` e
      passa a oferecer o que o novo gateway declara. Capacidade declarada a
      mais vira erro na mao do operador
      **FEITO** — três estados (verde/laranja/cinza) em vez de dois, e o aviso de não homologado na faixa do gateway ativo.
- [x] `memory/arquivo/SESSAO-ate-2026-09-16.md` com o que se aprendeu — inclusive onde a documentacao
      mentiu, que foi o achado mais util desta pesquisa
      **FEITO**.