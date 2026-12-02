# RASTOR — Historico de versoes e cronologia

> Movido do `CLAUDE.md` em 16/09/2026. O `CLAUDE.md` e carregado no contexto
> de TODA sessao do Claude Code; com o historico dentro ele chegou a 5.156
> linhas (~77 mil tokens por mensagem). Aqui ele continua versionado e
> pesquisavel (`grep`), mas so entra no contexto quando alguem o abre.
>
> Registro do que foi dito em cada entrega — NAO e o estado atual. O estado
> atual esta no `CLAUDE.md`; o inventario exaustivo, em
> `docs/arquitetura/arquitetura-rastor.json`.

## Como registrar uma versao nova

Acrescente a entrada NO TOPO da secao abaixo, curta: o que mudou, por que, e
a verificacao (numeros, nao narrativa). Detalhe longo de investigacao vai no
commit ou num documento proprio em `docs/`, nao aqui nem no `CLAUDE.md`.

## Historico de Versoes

### v6.8.64 (2026-10-02) - O CI volta ao verde, e o que ele estava escondendo

O CI tinha **dez testes vermelhos em nove arquivos** e uma falha de `npm
audit`. Nenhum deles era defeito de tela: eram guardas fazendo o trabalho
delas sobre coisa que entrou nos dias anteriores sem a outra metade.

O que estava quebrado de verdade, e nao so desatualizado:

- **O passo D+30 da regua existia no seed e NAO na empresa nova.** O
  `cancelar` entrou em `prisma/seed-regua.mjs` em 01/10 (o site vendia
  "cancelamento automatico D+30") e ninguem levou para
  `tenants/padroes-da-empresa.ts`: empresa antiga ganhava o passo rodando o
  seed, empresa recem-cadastrada nascia sem ele. Acrescentado — **e nasce
  DESLIGADO** (`ativo: 0`), contra o padrao desta copia, porque cancelar e a
  unica acao da regua que encerra contrato e nao tem volta: nao existe passo
  de recontratacao, e `desbloquear` so devolve rastreamento de quem foi
  suspenso. Cadastrar empresa nao pode, por si, autorizar o sistema a
  cancelar contrato de cliente.
- **`axios` 1.19.0 no painel, com uma falha ALTA** (prototype pollution no
  adaptador fetch, mais onze avisos). Era o unico passo do CI que cobre
  codigo de terceiro, e o unico que barrava: `^1.13.6` -> `^1.20.0`.
- **Um teste que ficava vermelho nove dias por mes.** `ipca-do-ibge` pedia a
  janela de 12 meses do aniversario de HOJE, que termina no mes anterior — e
  o IPCA desse mes o IBGE so divulga por volta do dia 9. Entre o dia 1 e a
  divulgacao, nenhuma importacao do mundo fechava a janela. Agora a janela e
  ancorada no ultimo mes publicado, e um teste NOVO guarda o sinal que a
  ancoragem apagaria: o que faltar na janela de hoje tem de ser so mes
  posterior ao ultimo divulgado — buraco no meio da serie continua reprovando.
- **Uma guarda que explodia em vez de reprovar.** `contrato-de-ambiente` lia
  `scripts/` de forma rasa e `scripts/video-do-sistema/` virou subpasta:
  `EISDIR`. Erro de leitura tem a mesma cor de afirmacao violada no placar.
- **Dois arquivos do painel com filtro de gateway escrito a mao**
  (`g.chave !== 'inter'`). Funcionava, e era o comeco da segunda lista de
  gateways — o defeito de 11/09, em que o painel oferecia `paytrackmax`, que
  nao existe, e escondia Efi, Cora e Inter, que existiam. Quem some do seletor
  agora some por `selecionavel` no registro do backend.
- **`.mjs` nao estava na lista de `eol=lf`** e os cinco de
  `scripts/video-do-sistema/` chegariam na VPS com CRLF (quarta vez que um
  arquivo do host escapa). Cobrir `scripts/**` por atacado foi tentado e
  DESFEITO: o auto-teste da guarda mostrou que a afirmacao principal dela
  passaria a ser verdadeira por construcao.
- **18 MB de bundle morto em `public/assets`** — 14 builds anteriores,
  viajando em todo `git archive`. O `index.html` referencia um.
- Mapa de arquitetura sem `GET /vehicles/:id/estado`, e com os contadores do
  `resumo` ainda em 377 (o codigo tem 402; `rotas_web` dizia 377 sendo 69).
  Dicionario de dados regerado (`last_positions.bloqueio`,
  `tenants.modo_operacao` com default `api`).

Verificacao: suite do backend verde (2.618 testes), `tsc` e lint do backend
sem erro com o teto de 201 avisos intacto, painel com lint + tokens + jobs +
vistoria de UI (63/63) + build, `tsc` do mobile, e `npm audit --omit=dev` em
zero no backend e no painel.

### v6.8.63 (2026-10-01) - O padrao de UI chega ao painel inteiro

Continuacao do padrao aprovado em 30/09 (cartoes com cor e icone por tipo de
informacao, formulario em secoes). Em 01/10 ele alcancou: Relatorios,
Fechamentos, Nota Fiscal, Auditoria, Cobrancas, Contratos (as cinco telas),
Regua, Agenda, Dashboard, Indicadores Estrategicos, Planos, Permissoes,
Automacoes e Info/Updates.

Cinco defeitos achados no percurso, todos invisiveis ate alguem olhar:

- **14 variaveis CSS que nunca existiram** (`var(--color-bg-elevated, #fff)` e
  outras 13, em 30 arquivos). Nao dao erro: pintam o fallback, que e sempre a
  cor do tema CLARO. No escuro, caixas BRANCAS sobre fundo preto. Guarda:
  `npm run conferir:tokens`.
- **20 LETRAS no lugar de icone** nos botoes de acao (E, X, V, VV, R, C, D, J,
  `$`, P, F) e a lupa `Q` da busca em 7 telas. Letra so se entende com o mouse
  parado em cima lendo o `title`, e no celular isso nao existe.
- **28 cabecalhos onde o botao SAIA PELA DIREITA da tela no celular** — `flex`
  com `space-between` e sem `flexWrap`. O dono fotografou dois.
- **8 dos 12 workers apareciam com o nome tecnico cru** em Automacoes, sem
  dizer o que fazem — inclusive `sync-cadastros`, o unico que sobrescreve
  cadastro. Guarda: `npm run conferir:jobs`.
- **O seletor de mes cortava o ano** em cinco telas (o mes por extenso do
  pt-BR nao cabia em 170px).

No CI entraram tres passos novos no frontend: `npm run lint` (que ate entao
NAO rodava la, e e quem pega variavel inexistente no JS), `conferir:tokens` e
`conferir:jobs`.

### v6.8.62 (2026-09-26) - Tecnico e vendedor veem so os dados deles

- `core/escopo-do-dono.ts`: guarda `soODono` em `/<recurso>/:id` (e tudo
  abaixo), 404 fora do dono. Tecnico: ordens com `installer_id` do cadastro
  ligado ao login (lista, abrir, editar, fotos, check-list, assinatura,
  concluir, iniciar/concluir pela agenda); agenda e grade da semana so dele;
  otimizar/reordenar so a rota dele (reorder agora so mexe em ordem daquele
  instalador); confirmar D-1 virou da gestao; ordem criada pelo tecnico e dele.
- Vendedor: leads, funil, clientes (lista, cartoes, filtros, cada cliente e
  sub-rotas) e indicacoes (as que envolvem cliente ou lead dele) so dele; lead
  e cliente criados por ele sao sempre dele; nao reatribui a outro.
- Conta sem vinculo agora ve NADA (antes via tudo): medido em producao, toda
  conta ativa de tecnico e vendedor ja estava ligada.
- Testes: `core/escopo-do-dono.test.ts` (8, sem banco); `reabrir-e-escopo`
  reescrito para o novo contrato (+ ordem de colega pelo numero da 404);
  `ordem-encerrada` liga o tecnico de teste ao cadastro.

### v6.8.61 (2026-09-26) - Permissoes por usuario, tela a tela, com Ver e Alterar

- **Usuarios > P (Permissoes):** caixinhas por tela agrupadas como o menu,
  "Todos" por grupo, "Aplicar um perfil", "Acesso total", "Somente
  visualizacao", "Nenhum" e "Voltar ao padrao". `users.permissoes` (JSON, nulo
  = padrao do perfil — nenhuma conta existente muda).
- **A API obedece** (`core/permissoes.ts`): `requireAuth` RECUSA tela
  desmarcada (inclusive rotas sem `requireProfile`); `requireProfile` LIBERA
  tela marcada alem do perfil. Nunca libera rota so de admin, e admin ve tudo.
  Telas administrativas (Usuarios, Configuracoes, Integracoes, Automacoes,
  Auditoria, Privacidade, Sincronizacao, WhatsApp, Disparo, Contratos) ficam
  fora do catalogo.
- **Menu de cada perfil** montado pelas permissoes efetivas (`/auth/me`):
  financeiro, supervisor e suporte deixam de ver o sistema inteiro. CrudPage
  vira so-leitura para quem tem "Ver".
- Padrao de cada perfil no catalogo tirado da matriz real de `requireProfile`
  (levantada rota a rota). Teste puro `core/permissoes.test.ts` (15 casos).
- Achados NAO corrigidos (escopo de DADO, nao de tela): instalador abre OS de
  outro tecnico por id e usa a agenda inteira; vendedor ve todos os leads e
  clientes da empresa; notificacoes sao da empresa, nao do usuario.

### v6.8.60 (2026-09-26) - Minha Conta vira a contratacao; indicador parceiro ganha cadastro

- **Minha Conta** mostra plano, faixa, mensalidade, modulos ativos e os que
  faltam, com "Quero ativar" (e-mail ao comercial@trackmax.com.br pelo SMTP da
  plataforma, um pedido por modulo a cada 24h). Reusa `situacaoDaEmpresa`, o
  mesmo calculo da tela do master. O segundo fator saiu da tela; as rotas
  `/auth/2fa` ficam porque o login ainda o exige de quem ligou.
- **Instaladores e Vendedores** sem o campo "Usuario do app": criar ou editar
  a conta com perfil instalador/vendedor liga o cadastro de campo sozinho
  (`users/cadastro-de-campo.ts`: o ja ligado, o de mesmo nome sem conta, ou
  cria).
- **Indicadores (parceiros)**, em Equipe: tabela `indicadores` nova (deltas
  nos dois dialetos), CRUD `/indicadores`, catalogada na privacidade.
- **Lead -> indicador -> fechamento:** `client_leads.indicador_id` e
  `indicador_recompensa` (valor CONGELADO na conversao, pelos quatro caminhos
  que tornam o lead ganho: cadastro, edicao, `/transition`, `/convert`).
  Seletor "Indicado por" no lead (lista enxuta `GET /leads/indicadores`, para o
  vendedor). O Fechamento de Indicadores soma clientes (`referrals`) E
  parceiros, com `pessoa_origem = 'indicadores'`; `POST /payouts` confere a
  pessoa pela origem. Bonus: editar o lead para ganho passou a gravar
  `data_conversao`, que antes ficava nula.
- Verificacao: tsc limpo; guardas estaticas (mapa, rotas-com-tela,
  privacidade, portabilidade) 49/49; suite com banco nao rodou (sem banco local).

### v6.8.59 (2026-09-24) - A marca vem do site da propria empresa, num botao

Para o painel sair com a marca da empresa faltavam dois arquivos — e eles
SEMPRE existem, no site dela, publicados e nos tamanhos certos. O que nao
existe e a pessoa com os arquivos na mao na hora do cadastro: ela tem o
endereco do site, e o resto esta "com o pessoal do marketing".

- `POST /api/settings/marca-do-site` (admin) le o site do cadastro e traz o
  logo e o icone. O campo `site` ja existia; o que faltava era o botao, que
  entrou em Cadastro da Empresa > Contato, acima dos dois envios manuais.
- **O endereco pode ser a pagina OU o arquivo.** Caso real no mesmo dia: a
  empresa subiu `logo-fundo-preto.png` ao servidor dela e NAO o referenciou em
  pagina nenhuma — o extrator de HTML nao acharia nunca. Colar o endereco do
  arquivo agora funciona; "icon"/"favicon" no nome entra como icone, o resto
  como logo.
- A escolha do logo e por PONTUACAO, e nao pelo primeiro `<img>`: um site real
  tem o logo do topo, o do rodape, o de celular e o cartao de
  compartilhamento. `-mobile` e `og-image` perdem pontos.
- **A primeira versao escolhia o logo do RODAPE**, e o motivo e bonito de
  errado: a classe dele e `footer__logo`, que casa "logo" e somava um ponto —
  a classe que identifica o rodape estava ajudando o rodape a vencer. Ha teste
  cobrando que o topo ganhe.
- **SSRF:** a URL vem do cadastro, digitada por um admin qualquer, e quem
  busca e o servidor. Passa por `exigirDestinoPermitido` — a mesma trava das
  integracoes — **e cada redirecionamento passa de novo**, que era o furo
  obvio da versao ingenua (302 para `127.0.0.1`). Teste tenta `127.0.0.1` e
  `169.254.169.254` e exige recusa. Tetos: 1 MB de HTML, 2 MB por imagem,
  formato pelos magic bytes e nao pelo `Content-Type`, SVG fora.
- Descoberta que vale para a proxima empresa: as QUATRO versoes do logo da
  primeira empresa real eram texto branco sobre transparencia — feitas para o
  site dela, que e escuro. Num painel claro o logo some. Nao ha deteccao disso
  no codigo: a saida foi a empresa publicar uma versao com fundo.

### v6.8.58 (2026-09-24) - A aba tambem e da empresa: marca por dominio, e o primeiro dominio de cliente no ar

A v6.8.57 fez os LINKS sairem no dominio da empresa. Faltava o que se ve antes
de qualquer link: a aba do navegador dizia "Rastor - Rastreamento Veicular" e o
icone era o do RASTOR — inclusive no dominio proprio, e inclusive no atalho
instalado no celular. Em white-label e o detalhe que denuncia tudo, porque e o
unico pedaco da tela que ninguem atribui a "ainda nao configurei".

- `GET /api/marca` (publica) responde pelo **dominio**, e nao pela sessao: no
  login ainda nao ha empresa, e e ali que a aba ja precisa estar certa. Devolve
  nome, logo e icone; dominio que ninguem declarou recebe a marca do RASTOR.
  `GET /api/marca/manifest.webmanifest` monta o manifesto do PWA na hora.
- **O `Host` continua nao autenticando nada.** A empresa de uma sessao sai do
  JWT, sempre. O que a rota devolve e o que a empresa tornou publico ao apontar
  o proprio dominio para ca — e um `Host` forjado recebe o padrao, com teste
  que cobra exatamente isso.
- Coluna nova `tenants.icone_url` + envio em Cadastro da Empresa: o icone e
  QUADRADO e e outra coisa que o logo, que e horizontal. Reduzir 900x219 a
  32x32 da uma tira ilegivel, e por isso nao ha "derivar um do outro".
- Sem icone proprio, o manifesto mantem os icones do RASTOR: `icons: []` faz o
  navegador recusar a instalacao, o que seria trocar "icone errado" por "nao da
  para instalar".
- **Primeiro dominio de cliente no ar:** `rastor.driverastreamento.com.br`
  (empresa 65, DRIVE RASTREAMENTO, criada pelo cadastro de verdade, em modo
  manual), com vhost e certificado proprios na VPS.
- Preco declarado: a aba nasce com o titulo padrao e troca alguns
  milissegundos depois. Servir um `index.html` por dominio evitaria o piscar e
  custaria um bloco de nginx e um deploy A CADA empresa.

### v6.8.57 (2026-09-24) - O dominio proprio da empresa deixa de ser um campo decorativo

`tenants.dns_rastor` existia desde o PHP, aparecia na tela como "Dominio
proprio" e **nao era lido por nenhuma linha do sistema**: o super_admin
digitava, salvava, nao dava erro, e todo link continuava saindo no dominio da
instalacao. Sexta ocorrencia do mesmo formato — a configuracao existe, nao
reclama e nao faz efeito.

- Novo `core/dominio-do-tenant.ts`: `baseDoTenant(tenantId)` devolve o dominio
  da empresa ou o `APP_URL`, nunca vazio e nunca lancando (erro de banco no
  meio do envio nao pode virar mensagem que deixou de sair). Cache de 60 s —
  sem ele, uma rodada de regua com 500 faturas faria 500 consultas iguais.
- Passaram a sair no dominio da empresa: fatura, NPS, indicacao, link de
  assinatura do contrato, endereco de conferencia impresso no PDF, o aviso de
  contrato assinado e o `back_url` do Mercado Pago.
- Os helpers de `url-publica.ts` agora **exigem** a base: link novo que esqueca
  a empresa nao compila. Era a alternativa a uma guarda de regex, e e mais
  forte que ela.
- Dominio invalido (`http://`, com caminho, com espaco) cai no `APP_URL` e
  grava aviso no log — honrar o que foi digitado mandaria o cliente para um
  link que nao abre.
- **Webhook de cobranca e do bot ficaram de fora, de proposito:** quem os chama
  e um programa, e o certificado do dominio proprio esta com a empresa.
  Vencido la, derrubaria a baixa de pagamento aqui em silencio — o incidente de
  28/08/2026.
- O dominio continua sem autenticar nada: a empresa sai do JWT, nunca do
  `Host`. Apontar o DNS e emitir o certificado sao trabalho de servidor:
  passo a passo em `deploy/vps/RUNBOOK.md`, secao 8.1.
- Verificacao: `tsc` limpo, lint em 203 avisos (os mesmos de antes, nenhum
  novo), 11 testes novos em `core/dominio-do-tenant.test.ts` e a suite inteira
  em banco local descartavel.

### v6.8.56 (2026-09-22) - O tecnico no celular: ve as ordens dele, para onde ir e o conjunto que vai conferir

Pedido do dono: o tecnico entra pelo celular com o usuario cadastrado para ele
e ve as OS dele (instalacao e manutencao), o ponto de instalacao e a montagem.
**Ele NAO monta** — a gestao monta em Montar Veiculo; o tecnico recebe os
dados montados para validar em campo.

- Login do instalador cai em Ordens de Servico (antes: Dashboard gerencial com
  tudo em zero). Menu do instalador: Minhas Ordens, Agenda, Notificacoes,
  Minha Conta (antes: o menu inteiro, quase tudo 403).
- `GET /service-orders/:id` traz `installation_point` (sem
  `valor_por_instalacao`) e `montagem` (IMEI, modelo, ICCID, linha, operadora,
  local de instalacao — sem `valor`). Tela: cartoes "Onde e com quem" e
  "Conjunto montado", com o aviso de conferir IMEI/ICCID antes de instalar.
- Lista: filtro por tipo de servico; para o instalador somem "Nova ordem",
  "Editar", o aviso falso "Nao foi possivel carregar os cadastros dos
  seletores" e o atalho "Montar o conjunto" (vira "avise o escritorio").
- Verificacao: `tsc` e lint limpos, build do painel refeito. Teste novo
  `tecnico-confere-conjunto.test.ts` escrito e NAO rodado (maquina sem banco).
  Telas conferidas em celular 390x844 com API simulada.

### v6.8.55 (2026-09-17) - A Efi cobra de verdade: emitiu, foi paga, e avisou

Pedido: dar continuidade a integracao e homologacao da Efi. O ciclo fechou em
PRODUCAO, pelo sistema — e achou tres defeitos que so uma cobranca real acha.
Nenhum deles dava erro; os tres viviam em codigo com teste verde.

**O QUE ACONTECEU, NA ORDEM**

    emissao ....... producao, empresa 62, fatura 31, cobranca 1065310713,
                    R$ 5,00, boleto REGISTRADO e PIX (barcode de verdade,
                    e nao os zeros da homologacao)
    QR Code ....... aparece na fatura publica, a tela que o CLIENTE abre
    pagamento ..... PIX pago as 11:32, dinheiro na conta Efi
    aviso ......... a Efi chamou /api/webhooks/cobranca/efi/62 sozinha, duas
                    vezes (criacao e pagamento), 200 nas duas
    baixa ......... fatura `pago`, `data_pagamento` 11:32:40, e um `payments`
                    com origem `gateway` — quem deu a baixa foi a Efi

**1. A EFI AVISAVA, E A FATURA CONTINUAVA PENDENTE**

- O `status` de cada entrada da notificacao e um OBJETO
  (`{ current: 'paid', previous: 'waiting' }`). O adaptador procurava
  `STATUS_PARA_RASTOR[String(ultima.status)]`, ou seja a chave
  `'[object Object]'`. `resolverWebhook` devolvia `null`, o tratador registrava
  **"notificacao consultada e sem mudanca de dinheiro"** e respondia 200.
- Em producao isso e a regua de cobranca perseguindo e bloqueando quem ja
  pagou, sem nenhum erro em lugar nenhum.
- Os testes de webhook existiam desde 23/08 e montavam o corpo a partir da
  DOCUMENTACAO (`status: 'paid'`, string): provavam o casador, nunca o formato.
  A guarda nova usa o corpo REAL de `GET /v1/notification/:token`.

**2. A CONSULTA E A EMISSAO TEM FORMATOS DIFERENTES**

- Emissao: `payment` e a string `banking_billet`, e `barcode`, `link`, `pdf`,
  `expire_at` e `pix` vem no TOPO.
- Consulta: `payment` e um OBJETO e os mesmos campos vem dentro de
  `payment.banking_billet` — nenhum deles no topo.
- O adaptador so conhecia a primeira forma. Toda consulta devolvia cobranca sem
  linha digitavel, sem link, sem PIX e com `meio: 'indefinido'` — e
  `sincronizar` grava `meio_pagamento` sem condicao, entao rebaixava boleto
  para indefinido (as faturas 17-20 da empresa 62 estao assim). O
  `conferir-cobrancas`, que existe para COMPLETAR o que falta, gastaria tres
  requisicoes por fatura, nunca completaria nada e repetiria o mesmo aviso todo
  dia.
- O exercicio de 16/09 passou por cima: o passo de consulta confere id, status
  e valor, os tres campos que ficam no topo nas DUAS formas.

**3. O FUSO DA DATA DE PAGAMENTO VINHA DO CONTAINER**

- A Efi manda `2026-09-17 11:32:40`, sem fuso. `new Date()` sobre isso usa o
  fuso do PROCESSO: hoje `TZ=America/Sao_Paulo` acerta; num container em UTC
  gravaria o pagamento tres horas antes, calado. Agora o `-03:00` vai escrito.

**E O QR CODE DO PIX, QUE SO PRODUCAO MOSTRA**

- A Efi manda a imagem como `data:image/svg+xml;base64,...` — data URI inteiro,
  e SVG. As duas telas acrescentavam `data:image/png;base64,` por cima: o
  prefixo saia duas vezes e o cliente via um quadrado vazio. Corrigido em
  `fonteDoQrCode` (uma funcao, duas telas), e **o bundle publicado ainda era o
  antigo** — o `public/` foi reconstruido e republicado.
- O adaptador parou de tentar tirar o prefixo: o TIPO da imagem so viaja ali
  dentro, e o `\w` do regex antigo nunca casou com `svg+xml` de qualquer forma.

**O BANCO INTER, MEDIDO NO MESMO DIA: MEI NAO TEM API**

Tres degraus num dia, e o ultimo nao se resolve com cliques.

1. A conta de CNPJ existe (57.076.422, conta 559298250): o impedimento de
   16/09 — so havia conta PF — caiu.
2. O servico de **Boletos de Cobranca** nao estava contratado. O termo de
   adesao foi aceito, ficou "em analise" e LIBEROU: a gestao de cobrancas abre
   e funciona.
3. E mesmo assim nao ha area de API: nenhum menu "Aplicacoes", a busca do
   PROPRIO banco responde "Nao encontramos o que voce precisa" para `api`,
   `aplica` e `integra`, e `/aplicacoes` da "pagina nao encontrada" com sessao
   valida. **Logout e login novo depois da liberacao: identico** — nao era
   sessao com permissao velha.

A causa e o TIPO DA CONTA. A doc do Inter manda usar "Solucoes para sua
empresa > Nova Integracao", menu que esta conta nao tem, e a razao social e
`57 076 422 ALFREDO GOMES PEREIRA DE` — CNPJ mais nome do titular, a forma de
razao social de um **MEI**. PF e MEI nao tem integracao por API; ela e de conta
PJ. O MEI emite boleto pela TELA; o que ele nao tem e a porta programavel.

O degrau, portanto, nao e habilitar nem contratar: e ter empresa que nao seja
MEI. O adaptador e o roteiro continuam prontos para o dia em que houver.

**VERIFICACAO**

- `tsc --noEmit` limpo. `services/billing/efi`: 47 testes (era 31).
  `billing` + `cobrancas` + `client-portal`: 241, verdes.
- Defeito replantado, um de cada vez: o status por `String()` reprova 3 de 6 da
  guarda nova; o "como pagar" lido no topo reprova 2 de 4 da outra.
- Producao em `dfa18b4`, conferida por `/api/health`.


### v6.8.54 (2026-09-16) - A Efi homologada, e o timeout que nunca valeu

Pedido: integrar e homologar a Efi, com PIX, boleto e demais meios. O boleto
fechou o ciclo; o PIX parou numa conta sem chave. E o caminho ate a primeira
emissao achou um defeito que nao era da Efi.

**O CAMINHO ATE A CREDENCIAL, QUE E METADE DO TRABALHO**

- A conta era **Efi Para voce** (PF) e nao tinha area de API. A API de
  cobrancas exige a modalidade **Efi Pro** — que existe para PESSOA FISICA e
  nao pede CNPJ, ao contrario do Inter. O upgrade e gratuito, na mesma conta,
  sem perda de dado, e **irreversivel**: isso so aparece na ultima tela, e foi
  reconfirmado com o dono antes do clique.
- Aplicacao `RASTOR` criada com escopo **Emissao de cobrancas**. Cada aplicacao
  nasce com DOIS pares; o de HOMOLOGACAO foi gravado cifrado na empresa 62 pela
  MESMA rota que a tela usa, com `url` apontando para `cobrancas-h`.

**1. A EFI NUNCA AVISARIA UM PAGAMENTO**

- Na Efi a notificacao e **por cobranca**: o endereco vai em
  `metadata.notification_url`, no corpo da emissao, e **nao ha campo no painel
  que supra a ausencia dele**. O adaptador mandava so `custom_id`.
- Sem isso: o cliente paga, a fatura segue pendente para sempre e a regua
  persegue quem ja pagou. Nao ha erro — nao ha nem requisicao. E o mesmo
  defeito que o Mercado Pago carregava ate 11/09.
- A URL sai de `APP_URL` + o `tenantId` da PROPRIA credencial, e os TRES
  caminhos mandam (avulsa, carne e assinatura). Cobrir so a emissao deixaria a
  assinatura — a que cobra todo mes, para sempre — sem aviso, com teste verde.

**2. O TIMEOUT PEDIDO NAO VALIA PARA O PRIMEIRO BYTE**

- A primeira emissao real falhou com `HTTP 0 - headers timeout after 10000`.
  A causa nao era a Efi: `httpRequest` passava `timeoutSec` so ao
  `bodyTimeout`, e o `headersTimeout` era **10_000, fixo**.
- **MEDIDO com sonda propria**, mandando as duas formas de proposito porque a
  suspeita natural era o `notification_url`:

      authorize ......................    447 ms
      emissao SEM notification_url ...  16.391 ms   HTTP 200
      emissao COM notification_url ...  17.031 ms   HTTP 200

  A Efi leva ~16 s. A diferenca do campo e de 600 ms — nao e ele.
- O estrago tinha forma pior que "falhou": a Efi responde 200 DEPOIS, entao a
  cobranca ja existia quando o nosso lado desistiu. Boleto orfao, sem
  `provider_id` deste lado.
- **E o `timeoutSegundos: 90` da Cora nunca valeu um segundo.** O comentario
  dela explica que o carne "pode levar ~40 s e um timeout curto marcaria como
  falha um carne que deu certo"; os 10 s cortavam antes. Configuracao que
  existe, nao da erro e nao faz efeito — sexta aparicao da familia.
- A guarda usa **servidor de verdade**: teto de 1 s contra atraso de 1,6 s tem
  de FALHAR. Com o defeito de volta, o atraso cabia nos 10 s fixos e passava.

**3. O CARNE DO ADAPTADOR E INALCANCAVEL — E ISSO APOSENTA UMA PERGUNTA**

- `POST /v1/carnet` exige `pedido.parcelas > 1`, e `emitir()` — o UNICO caminho
  de producao que monta um `PedidoDeCobranca` — nao passa esse campo em
  hipotese nenhuma. Vale igual para `/v2/invoices/installments` da Cora.
- O carne do RASTOR e feito no servico: N faturas locais, sobra dos centavos na
  PRIMEIRA, e so a primeira vai ao gateway. O exercicio confirmou: **12 criadas,
  1 emitida**.
- Com isso a pergunta aberta desde 23/08 — "a Efi emite todas as parcelas de
  uma vez?" — fica **sem objeto**. A resposta veio do nosso proprio codigo.

**O QUE FICOU PROVADO, E O QUE NAO**

    conexao ....... 447 ms
    emissao ....... boleto 45022877, linha digitavel e PDF
    consulta ...... leu de volta o que acabou de nascer
    carne ......... 12 parcelas, 1 emitida
    cancelamento .. duas cobrancas baixadas          11/11 passos

- **Os nomes de campo foram conferidos** contra a resposta real: `charge_id`,
  `barcode`, `link`, `billet_link`, `pdf.charge`, `expire_at`, `status`,
  `total`, `payment`. Era pergunta aberta desde 23/08; estao todos certos.
- **O PIX nao saiu**, e a causa esta medida no painel: **zero chaves Pix
  cadastradas**. Sem chave, o boleto vai sem QR Code — o mesmo que a Cora fez
  em stage. Nao e defeito do adaptador, e o roteiro trata a ausencia como
  FALHA em vez de relatar OK, que foi a correcao que a Cora ensinou.
- Nao exercitados: pagamento, webhook real, cartao (recusado de proposito — o
  token so nasce no navegador) e PRODUCAO. Por isso `pagoEm` segue `null` na
  consulta: nenhuma cobranca paga foi observada.

**VERIFICACAO**

- `tsc --noEmit` limpo. Lint **0 erros, 203 avisos — no teto**. O lint pegou
  defeito meu: duas corridas (`require-atomic-updates`) no servidor de teste.
- `services/billing`: 15 arquivos, 189 testes. Efi: 31 (26 antigos + 5 novos).
- Guardas exercitadas contra o defeito replantado: aviso de pagamento 4/5
  reprovam, timeout 1/3 — e os que seguem passando sao os que impedem a
  correcao virar excesso.

### v6.8.53 (2026-09-16) - O Inter fica pronto, e o que falta nao e codigo

Pedido: implementar e homologar o Banco Inter. A primeira metade foi feita
inteira; a segunda parou num impedimento que **foi medido, e nao deduzido**.

**A REVISAO VEIO ANTES DA API, PELA LICAO QUE A CORA TINHA DADO HORAS ANTES**

A primeira emissao real da Cora, na mesma manha, respondeu `HTTP 400 —
Idempotency-Key must be a valid UUID`: **nenhuma cobranca pela Cora jamais
poderia ter sido emitida**, e os 23 testes seguiam verdes o tempo todo. Por
isso o adaptador do Inter foi lido inteiro ANTES de encostar na credencial —
e tinha tres defeitos da mesma familia.

**1. A CONTA CORRENTE ERA UM CAMPO QUE NENHUMA TELA PODIA PREENCHER**

- `carregarConfigInter` le `integ.usuario` desde 23/08 e manda em
  `x-conta-corrente`. So que `usuario` nunca esteve em `registro.credenciais`,
  e `gravarCredencialDeCobranca` **recusa pelo nome** todo campo fora daquela
  lista. Aplicacao do Inter com acesso a mais de uma conta recusa TODA
  requisicao sem o cabecalho — e a recusa fala de conta, nao de credencial.
- **Terceiro caso da mesma forma**: o `url` da Cora e do Inter (15/09) e o
  numero do endereco da empresa (v6.8.50). A tela parece completa porque
  mostra varios campos, entao ninguem procura o que falta.
- A guarda nova pergunta ao **schema** quais colunas existem, ao
  **carregador** quais ele le, e ao **registro** quais a tela pede. Lista
  escrita no teste seria a terceira copia, e copia contra copia concorda
  quando as duas esquecem o mesmo campo.

**2. A EMISSAO NAO ESPERAVA O BOLETO FICAR REGISTRADO**

- A documentacao do Inter diz que a inclusao e **assincrona**: o POST devolve
  so o `codigoSolicitacao`, e linha digitavel e copia-e-cola so existem depois
  do registro. O adaptador consultava UMA vez, imediatamente — o resultado
  quase certo e `EM_PROCESSAMENTO`, **sem nada que o cliente possa pagar**. E
  `emitir()` manda e-mail e WhatsApp na sequencia.
- Espera ate ~8s em pausas crescentes e **nunca falha no fim**: a cobranca ja
  existe no banco desde o POST, e recusar deixaria boleto orfao — a cobranca
  v3 do Inter **nao tem chave de idempotencia**, entao a reemissao criaria um
  segundo boleto vivo.
- **A espera deixou a suite em 25 segundos** (19 testes dormindo 8s cada), e
  suite lenta e o que leva alguem a zerar a constante de PRODUCAO. As pausas
  viraram injetaveis, com teste cobrando que o padrao continue real. Voltou a
  1,8s com 32 testes.

**3. O WEBHOOK NAO TINHA COMO SER CADASTRADO**

- O Inter e o **unico dos cinco sem painel de webhook**: so
  `PUT /cobranca/v3/cobrancas/webhook`, e **um por conta** — registrar
  SUBSTITUI o anterior sem aviso. Quem nao chamar fica sem aviso para sempre:
  o cliente paga, a fatura segue pendente e a regua persegue quem ja pagou.
- Entrou `registrarWebhook?` na porta, a rota `POST /cobrancas/gateway/webhook`
  e o botao na tela. **A URL nao vem do corpo**: e montada com `APP_URL` e o id
  da empresa da sessao — aceita-la de fora deixaria apontar o aviso para o id
  de OUTRA empresa, e a notificacao chegaria no tenant errado, em silencio.
- `estadoDoWebhook` tambem entrou, com **404 valendo "conta muda"** e nao
  falha: trata-lo como erro deixaria o vigia sem acusar o unico caso que ele
  existe para acusar.

**O QUE O PROPRIO EXERCICIO ACHOU, ANTES DE QUALQUER CREDENCIAL**

- **O pagador ficticio nascia sem numero de endereco.** O roteiro mandava
  `numero` e o schema declara `numero_endereco`; `z.object` descarta chave
  desconhecida em silencio, com resposta 200. Medido: o cliente 6 da empresa
  62 estava assim desde 16/09, e **o boleto da Cora saiu com um logradouro que
  nao identifica imovel nenhum** — a v6.8.50 replantada dentro do roteiro que
  existe para provar que a cobranca funciona. Corrigido, reparado em producao
  e fechado com guarda que consulta o `.shape` do proprio schema.
- **O comando documentado nos dois roteiros apontava para um caminho
  inexistente**, e o `docker cp` sem barra-ponto **aninha a pasta**: o primeiro
  envio funciona e o segundo nao substitui nada. Aconteceu no meio do
  trabalho — a correcao foi enviada, o exercicio rodou, e o passo novo
  simplesmente nao apareceu, com todos os outros passos OK.
- **O guarda de portabilidade pegou um defeito de 16/09 na hora certa:**
  `.manifesto` nao tinha o delta `2026-09-16-empresa-62-e-sandbox.sql`, e o
  `deploy.sh` usa esse arquivo para APAGAR delta orfao do servidor. O deploy
  que eu ia rodar em seguida teria apagado um delta valido.

**O IMPEDIMENTO, MEDIDO NO NAVEGADOR**

Internet Banking aberto e percorrido com o dono: **a conta e PESSOA FISICA**.
O menu e Inicio / Conta Digital / Transacoes / Cartoes / Investir / Inter
Shop, e **nao existe "Solucoes para sua empresa" nem area de integracao** — a
API Banking e produto de PJ. Nao ha de onde tirar client_id, client_secret,
certificado e chave.

Duas armadilhas do dia, anotadas para a proxima tentativa: os dois `.zip` de
certificado em Downloads eram da **Cora** (`openssl x509 -noout -issuer`
responde em dez segundos), e o login do Inter e **QR Code lido pelo Super
App** — nao ha senha e nao ha "token para o celular".

**`exercitado` segue `false`, e e exatamente para isto que o campo existe.**
O roteiro `scripts/exercicio-inter.mjs` esta pronto, com as duas travas
exercitadas contra producao, e mede o que a documentacao nao responde: o tempo
de cada emissao, o `valorNominal` lido de volta (reais decimais aqui, centavos
inteiros na Cora e na Efi) e, com `--callbacks`, o corpo REAL do aviso. Com
`--pagar`, o sandbox liquida a cobranca e fecha a volta inteira.

**VERIFICACAO**

- `tsc --noEmit` limpo. Lint **0 erros, 203 avisos — no teto, sem subir o
  teto**: os 3 avisos que eu acrescentei sairam extraindo funcao.
- 17 arquivos, 211 testes verdes nas suites tocadas. Inter: 32 testes (19
  antigos + 13 novos). Toda guarda nova exercitada contra o defeito
  replantado: conta corrente 3/5 reprovam, espera do registro 3/7, endereco do
  pagador 3/5 — e os que continuam passando sao os da colheita, que provam que
  o detector enxerga.
- VPS conferida ANTES de publicar: os 420 `.ts` batiam byte a byte com o HEAD.
  Publicado e conferido no ar — health 200, rota nova respondendo 401 (rota
  inexistente responde 404), bundle novo servido, vizinhos intactos.

### v6.8.52 (2026-09-14) - Os modulos existem, e o cadastro nao dizia onde

Pergunta do dono: **onde se habilitam os Modulos e Servicos adicionais?** A
resposta e que o lugar EXISTE, esta armado e funciona — e o modal de Nova
Empresa, que e onde ele foi procurar, terminava no plano e nao dizia isso.

**MEDIDO EM PRODUCAO, ANTES DE RESPONDER**

    catalogo_pacotes ..... 11 pacotes, nos 6 modulos da tabela de precos
    tenant_assinaturas ... 1 ativa (APOLLOSAT, NF-e)
    tela ................. AssinaturasDaEmpresa, aba "Plano e modulos"
    rotas ................ GET/POST /admin/assinaturas/:tenantId, PUT item/:id

Nao e um recurso por fazer: e um recurso que ninguem encontra.

**POR QUE O AVISO APONTA, EM VEZ DE TRAZER O FORMULARIO**

- **A empresa ainda nao existe.** `tenant_assinaturas` precisa do `tenant_id`,
  que so nasce no Salvar.
- **Contratar modulo nao e cadastro, e decisao comercial** — muda todo mes, e
  nao pertence ao primeiro dia. Mesmo criterio de `SO_NA_EDICAO`.
- **Sao 11 pacotes com valor negociavel** dentro de um modal que ja tem mais de
  vinte campos. A separacao entre "quanto custa" (Tabela de Precos) e "quanto
  ESTA empresa paga" (Plano e modulos) e o que permite `valor_negociado`, e o
  comentario do componente ja explicava isso.

O modal ganhou, logo abaixo do plano, a frase que faltava: os seis modulos, o
caminho exato (`Empresas › botao C › aba "Plano e modulos"`), e o aviso de que
o plano de cima cobre so a plataforma de rastreamento. **E a mesma forma do
numero do endereco da v6.8.50: a tela parece completa, entao ninguem procura o
que falta.**

**E O CAMPO DE SENHA DO MESMO MODAL PROMETIA O DOBRO DO PERMITIDO AO CONTRARIO**

- O placeholder dizia **"Min. 6 caracteres"**. A API recusa abaixo de **12**
  desde 08/09/2026 (v6.8.44), quando o minimo que o `seed-base.mjs` ja aplicava
  em producao finalmente alcancou a rota. O texto da tela ficou para tras.
- Quem digitasse seis levava uma recusa por uma regra que a tela **acabara de
  dizer que nao existia** — e o caminho de volta e adivinhar quanto e "o
  suficiente".
- **Guarda, e nao so o numero trocado**: o painel nao importa de
  `backend-node/`, entao o minimo e escrito a mao dos dois lados. Foi assim que
  divergiu. `config/minimo-da-senha.test.ts` le os DOIS e compara — o terceiro
  ponto de apoio da v6.8.50.
- **E ela reprovou o proprio comentario que EXPLICA o defeito**, que cita "Min.
  6 caracteres" para preservar o motivo. Passou a usar `semComentarios`
  (v6.8.13), que normaliza o fim de linha antes de qualquer regex — guarda que
  acusa a documentacao vira guarda desligada por barulho, licao da v6.8.49.
- Exercitada devolvendo o `6`: reprova, dizendo os dois numeros.

**O QUE FICA ANOTADO E NAO FOI MEXIDO**

- **A unica assinatura viva do sistema aponta para um pacote chamado
  `TESTE - NF Essencial`** (R$ 49,90, franquia 50), em `catalogo_pacotes`, e
  quem a tem e a **APOLLOSAT** — empresa real. Nao foi apagado nem renomeado:
  ha assinatura ativa em cima dele, e mexer mudaria o que uma empresa real
  paga. E decisao comercial do dono.
- **O modulo `sms` nao tem pacote em `catalogo_pacotes`**, e a propria tabela de
  precos explica: os pacotes de SMS sao contratados a parte, em
  sms.trackmax.com.br. Registrado para a proxima leitura nao ler como falta.

**VERIFICACAO**

- `tsc --noEmit` limpo. Lint do backend **0 erros, 206 avisos** (abaixo do teto
  de 207); painel em 35 problemas, o mesmo do HEAD, com `Tenants.jsx` limpo.
- `src/config/` e `precos`: 28 arquivos, 226 testes, verdes.
- VPS conferida antes de publicar: os `.ts` batiam byte a byte com o HEAD.
  Bundle antigo removido do repositorio e do servidor.

### v6.8.51 (2026-09-14) - As cinco falhas antigas, e a que nao era defeito nenhum

Varredura da suite inteira: **4 arquivos e 5 testes falhando em 2.099**. Nenhum
era defeito de produto — **quatro eram teste que ficou para tras de uma decisao
deliberada**, e o quinto era uma guarda fazendo a pergunta errada.

**O PADRAO, E POR QUE ELES CONVIVIAM**

Vermelho que se explica como "pre-existente, nao e meu" vira paisagem — e ai a
proxima falha de verdade passa despercebida no meio.

**1. `{cep}` — O TESTE NAO DESCONTAVA UMA SUPRESSAO DE PROPOSITO**

- `variaveisDaEmpresa` NAO emite `{cep}`, `{telefone}`, `{email}`,
  `{endereco}`, `{bairro}`, `{cidade}` nem `{estado}`. E deliberado: esses sete
  nomes sao os que o contrato usa para o **CLIENTE**, e a empresa vencia a
  colisao — o bloco CONTRATANTE saia preenchido com o endereco, o telefone e o
  e-mail da CONTRATADA, **com o nome e o CPF certos ao lado**, entao o
  documento parecia perfeito.
- O teste exigia `{<chave>}` para TODA chave do catalogo e reprovava em `{cep}`
  desde que a supressao existe.
- **A correcao troca a pergunta, e nao afrouxa**: para os sete, cobra o APELIDO
  (`{empresa_cep}`) — que e justamente o que torna a supressao segura. Sem ele
  a empresa ficaria inalcancavel num contrato, e **nada pegava isso**.
- **Mapa declarado, e nao `{empresa_<chave>}`**: `estado` vira
  **`{empresa_uf}`**, e `{empresa_estado}` nao existe — a regra por
  concatenacao reprovaria um campo certo. Mais um teste cobra que o mapa cubra
  exatamente `DO_CLIENTE`: chave nova que colidir entra na supressao e sumiria
  deste teste em silencio, que e como a colisao original passou.
- Exercitada removendo `{empresa_cep}` do gerador: reprova.

**2. A REGUA NO FLUXO DE PONTA A PONTA — A TRAVA DE 09/09 PASSOU AO LARGO**

- A fixture envelhecia **so o `vencimento`** (30 dias) e deixava `created_at`
  hoje. Desde a trava de 09/09 (`fd889b8`) a regua conta por
  `GREATEST(vencimento, criacao)` — uma fatura nao pode estar atrasada antes de
  existir —, entao a base dava HOJE, `diasOff` zero, e o passo de
  `dias_offset: 30` nunca casava. A segunda falha (`PAGAR devolve o
  rastreamento`) era cascata: sem bloqueio, nao ha o que reativar.
- **`dunning.module.test.ts` foi corrigido naquele dia; este arquivo, nao** — o
  MESMO estado impossivel, noutro lugar. Corrigida a PREPARACAO (a criacao
  recua junto), e nao a regra: o que o teste quer representar e atraso REAL de
  30 dias, e atraso real tem a fatura criada antes de vencer.
- A trava segue de pe: as 6 suites de `dunning/` verdes, 44 testes.

**3. AS FAIXAS DE IP DO TOTP — A COLISAO DA v6.8.13, REPLANTADA INTEIRA**

- `totp.module.test.ts` (08/09) escrevia **21 enderecos a mao**, dois deles em
  faixa alheia: `198.18.1` e a **trilha de auditoria**, `198.18.2` e o
  **ip-do-cliente**. E `ip-do-cliente` AFIRMA que nao existe linha de auditoria
  na faixa dele — enquanto o TOTP fazia login ali, e login grava na trilha.
- A suite nasceu um mes DEPOIS da regra, e por isso a guarda de v6.8.13 estava
  reprovando com razao. Entrou `FAIXA_TOTP` no registro e os 21 viraram
  `geradorDeIp` — nenhum teste dali depende de valor especifico; o que eles
  precisam e que sejam DISTINTOS.

**4. O WEBHOOK DE COBRANCA — A GUARDA COBRAVA TELA DE UMA URL DE MAQUINA**

- `links-publicos` diz, no proprio cabecalho, "todo link que vai ao CLIENTE
  FINAL". O detector, porem, colhe **toda** `urlPublica` de `url-publica.ts` — e
  a v6.8.48 acrescentou `urlDeWebhookDeCobranca`, que vai no corpo da cobranca
  para o **gateway** chamar de volta. Exigir tela do painel para ela e a
  pergunta errada.
- **Nao entrou em `SEM_TELA_AINDA`**: aquela lista diz *ainda*, e promete que a
  tela nasce um dia. Esta nunca tera. Excecao com o motivo errado vira, na
  leitura seguinte, tarefa que ninguem deveria fazer — entrou
  `PARA_OUTRO_PROGRAMA`, o mesmo vocabulario que `rotas-com-tela` ja usa.
- **E a pergunta CERTA passou a ser cobrada, porque ninguem a fazia**: o
  endereco precisa casar com uma rota que a API SIRVA. Errar isso e mais
  silencioso que o link de pessoa — o gateway entrega a 404, desiste, e a
  partir dai **o cliente paga e a fatura fica pendente para sempre**, com a
  regua perseguindo quem ja pagou. Foi o incidente de 28/08/2026, dias sem
  sintoma. Renomear o endereco sem a rota compila e passa na suite.
- Exercitada trocando UMA letra na rota (`cobranca` -> `cobrancas`): reprova.

**O FALSO VERDE QUE APARECEU NO CAMINHO**

- `vitest run --reporter=basic` nao existe no vitest 4: a suite **nem roda** e
  ainda assim sai com **exit 0**. Quem confiar no codigo de saida conclui que
  esta tudo verde sobre uma rodada que nao aconteceu. Confira `Test Files` e
  `Tests` na saida.

**VERIFICACAO**

- **181 arquivos, 2.102 testes, ZERO falhas** — contra 4 arquivos / 5 testes na
  linha de base, medida na mesma maquina antes de tocar em nada.
- `tsc --noEmit` limpo; lint **0 erros, 206 avisos** (abaixo do teto de 207).
- Banco LOCAL conferido antes de rodar (11 empresas, 175 veiculos, ids de
  cliente em 4.9k — producao tem 7/3/~120), pela regra que nasceu do acidente
  de 30/08.
- **Nenhuma linha de codigo de PRODUCAO mudou**: as cinco correcoes sao de
  teste, de fixture e de registro de faixa.

### v6.8.50 (2026-09-14) - O cadastro pedia o logradouro e nao pedia o numero

O dono foi cadastrar empresa pela tela e o formulario de **Nova Empresa**
mostrava CEP, Logradouro, Bairro, Cidade e UF — **cinco dos oito campos** do
grupo `endereco` do catalogo. Justamente por PARECER completo, ninguem
procurava o que faltava.

**O TERCEIRO CASO DA FAMILIA, E O PRIMEIRO QUE A GUARDA NAO PEGOU**

- `tenants.numero` e `tenants.complemento` existem desde 21/08/2026 (o cadastro
  central da v6.3.0) e o catalogo as declara. Faltavam em QUATRO lugares ao
  mesmo tempo: a tela, o `createSchema`, o `tenantData` do service e
  `UPDATABLE_FIELDS`. `POST /admin/tenants` e `PUT /admin/tenants/:id`
  descartavam os dois **em silencio** — `z.object` REMOVE chave desconhecida em
  vez de recusar, e a resposta e 200.

- Os dois casos anteriores (`bairro`/`cep`, depois `site`/`dns_rastor`) foram
  pegos por `tenants.campos.test.ts`, que compara CRIACAO com EDICAO. Aqui ela
  ficou **VERDE**: as duas listas sao copias escritas a mao do mesmo fato, e
  **copia contra copia concorda quando as duas esquecem o mesmo campo**.

**LOGRADOURO SEM NUMERO NAO IDENTIFICA IMOVEL NENHUM**

- E esse endereco que sai no preambulo do contrato que o cliente assina
  (`{empresa_endereco}`, que monta `nº {numero}`) e no prestador da nota
  fiscal. A CONTRATADA se identificava por um endereco que nao existe, e nada
  quebrava em lugar nenhum.

**O TERCEIRO PONTO DE APOIO: O CATALOGO**

- `empresa.catalogo.ts` e a fonte unica do cadastro da empresa desde a v6.3.0,
  e `camposDoDestino('tenants')` responde quais campos gravam la. A guarda nova
  compara as duas listas com ELE — o unico jeito de enxergar o campo que
  ninguem copiou.

- **Ela nao manda o formulario de criacao pedir tudo**: metade do catalogo e
  dado que a empresa so tem depois do primeiro dia. O que ela exige e que a
  ausencia seja DECLARADA com o motivo, porque sem isso o esquecimento tem
  exatamente a mesma cara da decisao. Achou outros **ONZE** campos — fiscal (IE,
  IM, CNAE, regime), responsavel/CPF/data de abertura, e-mail financeiro,
  WhatsApp, logo e `pais` (que ja tem padrao "Brasil" na coluna) —, todos
  gravaveis por `PUT /empresa` e todos do cadastro completo. Declarados, e nao
  corrigidos.

- Exercitada contra o defeito replantado: **2 dos 3 testes novos reprovam, e os
  CINCO antigos continuam verdes** — que e a demonstracao de que o circuito
  fechado entre as duas copias era cego.

**A PORTA, E O FIXTURE QUE CODIFICAVA O IMPROVISO**

- Comparar LISTAS nao prova que o valor chega ao banco e volta, e "testar a
  regra nao testa a porta" ja custou um modulo inteiro aqui (v6.8.34). O
  round-trip de `bairro`/`cep` ja existia — e a PREPARACAO dele mandava
  `endereco: 'AVENIDA JOAQUIM CONSTANTINO, 4851'`, **com o numero enfiado
  dentro do logradouro**, que e o improviso de quem nao tem campo. Corrigida a
  preparacao e nao a regra (v6.8.20, v6.8.39).

- **Duas portas, porque eram duas**: criacao e edicao. E a criacao confere o
  BANCO, e nao so a resposta — o corpo devolvido pode ecoar o que foi enviado
  sem ter gravado nada, e seria o mesmo verde. Com o defeito replantado, os
  dois reprovam: `expected null to be '4851'`.

**O COMPLEMENTO VEM JUNTO, E O NUMERO NUNCA VEM DO CEP**

- `buscarEnderecoPorCep` ja devolvia `complemento` e esta tela o descartava (o
  comentario do util dizia que a tela de Empresas "nao tem complemento" —
  passou a ter). O **numero NAO** entra no preenchimento automatico: o ViaCEP
  responde por LOGRADOURO, e nao por imovel.

**VERIFICACAO**

- `tsc --noEmit` limpo; ESLint da tela sem apontamentos. Lint do backend **0
  erros, 206 avisos** — abaixo do teto de 207, sem subir teto.
- `tenants` 32 testes verdes; `empresa` verde. A falha de `{cep}` em
  `parametros-lidos.test.ts` e **PRE-EXISTENTE** — conferida no HEAD limpo,
  falha igual.
- VPS conferida ANTES de publicar: os 416 `.ts` batiam byte a byte com
  `HEAD~1`, nenhuma divergencia de terceiro. Publicado e conferido no ar —
  bundle novo servido como `application/javascript`, health 200, vigia com as
  17 verificacoes OK, e os vizinhos do host intactos.

### v6.8.49 (2026-09-11) - A lista de faturas dizia o nome de um cliente de outra empresa

Fecha o achado que sobrou do percurso do Mercado Pago. A ROTA foi fechada em
10/09 (`exigirClienteDoTenant`); a LISTAGEM nao.

**O ESTADO QUE MENTIA, E MENTIA DE DOIS JEITOS AO MESMO TEMPO**

- `LEFT JOIN clients c ON c.id = inv.client_id`, sem filtro de empresa. A tela
  da Frota Segura (empresa 5) exibia o nome e o CPF/CNPJ do cliente 1, que e da
  empresa **62** — e a emissao, que SEMPRE conferiu, respondia "Cliente nao
  encontrado" para a mesma linha. Duas respostas contraditorias na mesma tela.

- A chave estrangeira nao ajuda: garante que o cliente EXISTE, nao que e seu.

**A CONDICAO VAI NO `ON`, E NUNCA NO `WHERE` — MEDIDO**

      ON  ... AND c.tenant_id = inv.tenant_id   ->  4 faturas (a #4 sem nome)
      WHERE ... c.tenant_id = inv.tenant_id     ->  3 faturas (a #4 SUMIU)

  Num LEFT JOIN, condicao sobre a tabela da direita no `WHERE` transforma o
  LEFT em INNER: as faturas sem cliente sairiam da lista E dos contadores. No
  `ON`, o cliente alheio nao casa e o nome sai vazio — "nao sei" no lugar do
  dado de outra empresa. Os dois numeros acima saem da MESMA consulta que o
  codigo roda, contra os dados reais de producao.

- Sao as TRES consultas do modulo: a contagem da paginacao, as linhas, e a
  lista de vencidas (que alimenta a cobranca por telefone).

**A GUARDA DECLARA A DIVIDA QUE SOBRA, EM VEZ DE FINGIR QUE ACABOU**

- A varredura dos 47 modulos achou **29 juncoes iguais em 18 arquivos**. Elas
  entram em `AINDA_ABERTO` com **contagem exata**: fechar uma faz a guarda
  reprovar ate alguem baixar o numero — e assim divida declarada some em vez de
  virar comentario velho. Juncao nova em arquivo ja listado tambem reprova,
  porque a contagem sobe.
- Fechar as 29 nao e mecanico: `JOIN` puro (sem LEFT) passa a DESCARTAR a linha
  em vez de mostra-la sem nome, e isso e decisao de cada tela.
- Ela tira os comentarios antes de procurar — senao acusaria o proprio texto
  que EXPLICA o defeito, citado em `invoices.service.ts`.
- Exercitada contra o defeito replantado: **3 dos 4 reprovam**, e o que continua
  passando e o da COLHEITA, que e o que prova que ela enxerga.

**VERIFICACAO**

- `tsc --noEmit` limpo; lint 0 erros, 206 avisos (no teto). Publicado e
  conferido no ar: o `dist` do container tem as tres juncoes com filtro.

### v6.8.48 (2026-09-11) - O Mercado Pago inteiro pelo painel, e o acento que derrubava a cobranca

De manha o adaptador foi exercitado por SCRIPT. A tarde, pelo SISTEMA: a
credencial gravada pela tela, a cobranca emitida a partir de uma fatura do
banco, e o gateway avisando de volta. Na empresa **5 (Frota Segura,
ficticia)**, pela regra de nunca testar com cliente real.

**O QUE FICOU PROVADO EM PRODUCAO**

    credencial .... gravada por Cobrancas > Gateway, cifrada
    conexao ....... OK (teste) — 20 meios de pagamento habilitados
    PIX ........... fatura 6 — pagamento 1351821151, QR de 3.744 bytes,
                    copia-e-cola gravado, e-mail enviado ao cliente
    boleto ........ fatura 7 — pagamento 1328151632, linha digitavel gravada
    WEBHOOK ....... o PROPRIO Mercado Pago chamou o RASTOR (User-Agent
                    `MercadoPago WebHook v1.0 payment`, IP 54.88.218.97, com
                    x-signature); consultamos, e a fatura mudou em <10s

**1. O ACENTO NO NOME DERRUBAVA A EMISSAO, E A TELA NAO DIZIA NADA**

- A primeira emissao respondeu `HTTP 400 - invalid parameters` e parou ali.
  Quem recusa e `POST /v1/customers`, com `cause: [{ code: 108, description:
  'the last_name is invalid' }]`. Medido caso a caso contra a API:

      JOSÉ / André Gonçalves   acento        RECUSADO
      TESTE 10/09/2026         digito, barra RECUSADO
      3 IRMAOS LTDA            digito        RECUSADO
      SILVA JR. / J PERES & CIA ponto, &     RECUSADO
      MARIA D'ARC / TESTE-SILVA              aceitos

- **O acento e o que custa caro**: metade dos nomes brasileiros tem um. Em
  producao, cobrar um cliente chamado Jose falharia com uma mensagem que nao
  cita nome, campo nem caractere. O acento e TIRADO (`JOSÉ` -> `JOSE`): quem
  paga reconhece o proprio nome sem acento, e nao reconhece cobranca que nao
  existe. A mesma grafia vai para o cadastro e para o `payer` do pagamento.

**2. A LISTA DE CAUSAS ERA JOGADA FORA**

- `motivoDaFalha` ficava com `message` — a unica parte da resposta que nao
  informa nada — e descartava `cause[]`, que diz o campo e o motivo. Agora as
  duas saem juntas. Vale para o Asaas tambem, cujo `errors[]` caia no JSON cru.

**3. A CONFERENCIA DE ENDERECO COBRIA 5 DOS 6 CAMPOS DO BOLETO**

- Faltavam numero e bairro. E o Mercado Pago **lista os seis sempre**, faltando
  um ou faltando todos — entao a recusa dele nao diz qual falta, que e
  exatamente o que a conferencia existe para dizer. Guarda que cobre cinco de
  seis nao cobre 83%: cobre ZERO. Os seis viraram lista, e a lista mantem a
  funcao dentro do teto de complexidade em vez de o teto de lint subir.

**4. A COBRANCA PASSOU A CARREGAR O ENDERECO DO PROPRIO AVISO**

- O webhook dependia de alguem cadastrar o endereco no painel do MP, e errar
  isso **nao produz erro nenhum**: o cliente paga, a fatura fica pendente e a
  regua cobra quem ja pagou — foi o incidente do Asaas em 28/08. Agora cada
  cobranca vai com `notification_url`. Os dois caminhos convivem: o tratador
  consulta o gateway e so escreve quando o estado MUDOU.
- O painel de desenvolvedor do MP exige segundo fator para cadastrar webhook, e
  senha nao se digita por automacao — o `notification_url` resolveu sem isso, e
  a prova e que o MP chamou de verdade.

**5. SALVAR O GATEWAY NAO CONTAVA PARA O RESTO DA TELA**

- O quadro dizia "Gateway salvo e credencial gravada" e, dez centimetros acima,
  a faixa continuava dizendo "Sem gateway de pagamento". As faturas seguiam sem
  botao de emitir. Quem salvou le a contradicao e conclui que nao salvou — e a
  saida (recarregar a pagina) ninguem adivinha.

**MEDIDAS QUE VALEM PARA A PROXIMA HOMOLOGACAO**

- **O PIX do sandbox caiu no meio do percurso**: passou a responder `500 fill
  and validate error list: communication_error : 400` para qualquer pagador,
  inclusive com o corpo que funcionara minutos antes. Boleto seguiu emitindo. E
  do lado deles.
- **Sandbox nao deixa pagar** (nem PIX nem boleto): o ciclo com pagamento
  APROVADO continua provado so por API, com cartao de teste `APRO`.

**VERIFICACAO**

- `tsc --noEmit` limpo. Lint do backend **0 erros, 206 avisos — no teto, sem
  subir o teto**; lint do painel em 35, o mesmo do HEAD.
- Guardas novas exercitadas contra o defeito replantado: nome (10 reprovam),
  endereco do boleto (2), `notification_url` (1). Os que continuam passando sao
  os que existem para a correcao nao virar excesso — hifen e apostrofo
  preservados, PIX sem endereco, causa igual ao generico.
- `services` 13 arquivos/188 testes e as guardas de gateway/portabilidade/rotas
  verdes. As suites de `src/config` que leem BANCO nao rodaram (nao ha
  PostgreSQL local) — as de texto, sim.

### v6.8.47 (2026-09-11) - O painel oferecia tres gateways, e um deles nao existe

**O SELECT ESCRITO A MAO DIVERGIU NOS DOIS SENTIDOS**

- `Tenants.jsx` trazia a lista com TRES opcoes — Asaas, MercadoPago e
  PayTrackMax — contra os CINCO de `registro.ts`:
  - **Efi, Cora e Inter nao eram escolhiveis por tela nenhuma**, apesar de terem
    adaptador escrito, ligado e testado desde 23/08/2026;
  - **`paytrackmax` era escolhivel e nao existe**: quem escolhesse recebia
    `Gateway "paytrackmax" nao existe no RASTOR` — uma recusa sobre a opcao que
    o proprio painel acabou de oferecer, com cara de defeito do sistema.

- Nada quebrava: as opcoes eram plausiveis, o valor gravava, e o erro so
  aparecia na hora de emitir. **A lista agora e UMA** — a tela pergunta
  `registroParaTela()` e nao guarda copia.

**ESCOLHER SEM PODER PREENCHER NAO E ESCOLHER**

- Corrigir so o `select` entregaria "escolha a Efi" seguido de "sem credencial
  configurada", **sem lugar nenhum onde digitar**: `tenants.integ_billing_*` sao
  TRES colunas e so servem ao Asaas, enquanto a Cora precisa de tres segredos e
  o Inter de quatro. Os quatro adaptadores leem `tenant_integrations`, e
  `POST /integrations` e da PROPRIA empresa — o super_admin nao tem `tenantId`
  para usa-la, e por isso nenhuma tela jamais escreveu credencial para eles.

- `services/billing/credencial-do-tenant.ts` grava na tabela que o adaptador le,
  e **so os campos que o gateway declara** em `registro.credenciais`. Campo fora
  da declaracao e recusado pelo nome: campo que ninguem le daria ao operador a
  impressao de ter configurado algo.

- **Linha vazia NAO e criada.** `carregarConfigAsaas` tenta `tenant_integrations`
  primeiro e so cai nas colunas antigas quando nao acha: uma linha em branco
  ESCONDERIA a credencial legada e o Asaas pararia de emitir sem ninguem ter
  tocado numa credencial. Salvar o cadastro nao pode derrubar a cobranca.

**QUEM ESCOLHE O BANCO E A EMPRESA, E NAO A PLATAFORMA**

- A conta e dela, o dinheiro cai nela e a tarifa e paga por ela. Ate aqui a
  UNICA tela que escolhia gateway era a de Empresas, do super_admin. O mesmo
  componente passou a aparecer em **Cobrancas** (admin da empresa) e em
  **Empresas** (super_admin, para o suporte conferir sem entrar na conta dela).

**`testarConexao` — O QUE SEPARA SALVO DE FUNCIONANDO**

- Entrou na porta (opcional, como `estadoDoWebhook`) e nos cinco adaptadores.
  **Autentica e nao escreve**: nao cria pagador, nao emite cobranca, nao move um
  centavo. Ate aqui, a diferenca entre credencial certa e errada so aparecia na
  primeira cobranca de um cliente REAL.

- **Efi, Cora e Inter**: o proprio endpoint de token, com o cache **esquecido
  antes** — senao "Testar" responderia OK do proprio bolso, inclusive depois de
  a credencial ser revogada do outro lado.
- **Mercado Pago**: `/v1/payment_methods`, porque nao ha endpoint de
  autenticacao — o `access_token` E a credencial. O ambiente sai dela (`TEST-`),
  e nao da URL: producao e teste usam o mesmo host.
- **Asaas**: o saldo. O comentario que ja estava la explicava por que consultar
  cobranca inexistente nao serve — **404 com chave boa OU ruim**, e um teste que
  responde o mesmo nos dois casos nao testa nada.

**AS GUARDAS, E O QUE ELAS PEGARAM DO MEU PROPRIO TRABALHO**

- `config/gateways-no-painel.test.ts`: nenhum arquivo do painel cita dois
  gateways, e `paytrackmax` nao volta. As chaves saem do REGISTRO — guarda com
  copia da lista envelheceria igual ao painel. Replantando o bloco antigo,
  **2 dos 5 reprovam**.
- `services/billing/testar-conexao.test.ts`: os cinco respondem ao teste e a
  traducao esta certa. Removendo o metodo de UM adaptador, **3 dos 4 reprovam**.
- **`rotas-com-tela` reprovou as duas rotas de teste**: o caminho concatenado e
  invisivel para ela, e ela estava certa — rota que so aparece concatenada e
  rota que ninguem encontra ao procurar quem a usa.
- **Criei um GET com duas formas**: o componente esperava `{escolhido,
  definidos}` e `GET /cobrancas/gateway` devolvia `situacaoParaTela` — o
  `select` nasceria em "Nenhum" com gateway escolhido. Unificado.
- A guarda de **portabilidade** pegou o bundle morto do meu proprio build.

**VERIFICACAO**

- `tsc --noEmit` limpo. Lint do backend **0 erros, 206 avisos — NO TETO, sem
  subir o teto**: os 2 avisos de complexidade que eu acrescentei sairam
  extraindo `camposComValor` e `paraGravar`. Lint do painel em 35, o mesmo do
  HEAD.
- Suites: billing 10 arquivos/128 testes, `config/` 24/192, `rotas-com-tela` 8 —
  verdes. Publicado e conferido no ar: as tres rotas novas respondem **401**
  (rota inexistente responde 404, entao o 401 significa alguma coisa).
- **O que NAO foi feito, e depende de conta**: nenhum dos quatro falou com a API
  de verdade. `exercitado` segue `false` nos quatro, e a tela avisa.

### v6.8.46 (2026-09-08) - O percurso de usabilidade, e o campo que nao existia

Continuacao do roteiro `Da porta ao bloqueio` (artefato `c0eb7d0c`): uma pessoa
senta e tenta OPERAR o sistema do comeco ao fim. Os achados desta leva sao
todos da mesma familia — **a tela mostra uma coisa e o sistema faz outra** —, e
tres deles so aparecem para quem CLICA, porque nenhum produz erro.

**1. O CAMPO OBRIGATORIO DO CHIP TINHA LARGURA ZERO**

- Cadastrar chip parecia travado: Linha e ICCID mostravam a dica em cinza no
  lugar do valor, e clicar ali nao dava foco em nada. Medido no navegador:
  `width: 0` nos dois. O valor ENTRAVA por teclado fisico e por colagem — so
  nao havia onde clicar. **O ICCID e o unico campo obrigatorio do chip: por
  esta tela, ninguem cadastrava chip.**

- A causa e a soma de tres coisas certas em separado: `.ios-form-row` e um flex
  que NAO quebra linha; o input carrega `min-width: 0`, posto de proposito para
  o `<select>` nao estourar o modal em Montar Veiculo; e a dica e um IRMAO de
  flex com `width: 100%`. A dica pede a linha inteira e o campo, autorizado a
  encolher ate zero, some.

- **`ajuda` em campo existia em EXATAMENTE DOIS lugares no painel inteiro, e
  sao estes dois.** O recurso "campo com dica" nunca funcionou uma vez desde
  que foi escrito.

**2. DOIS CAMPOS "STATUS" NA MESMA TELA, E UM DELES MENTIA**

- Editando um rastreador EM ESTOQUE:

      Status   Em estoque     <- o campo proprio do modulo, certo
      Status   ATIVO          <- o bloco generico, com quatro opcoes fixas
      [ Reativar ]            <- um botao verde, no aparelho saudavel

- O segundo nao estava certo nem por acaso: `estoque` nao e nenhuma das quatro
  opcoes fixas, entao o navegador desenhava a PRIMEIRA. E `status !== 'ativo'`
  fazia o "Reativar" aparecer. **Clicar nele gravaria `ativo` num rastreador —
  estado que NENHUM cartao de Rastreadores conta: o aparelho sumiria de EM
  ESTOQUE, INSTALADOS, MANUTENCAO e CANCELADOS ao mesmo tempo.** Um botao
  verde, oferecido por padrao, que corrompe um registro saudavel.

- Vale para Chips (`disponivel`), Faturas (`pago`), Contas a pagar, Chamados e
  Ordens de Servico. E no caminho contrario, o formulario de Usuarios oferecia
  SUSPENSO e CANCELADO, que o **ENUM `users_status` do banco RECUSA**.

- Tres decisoes, todas da mesma pergunta ("que estados ESTE registro pode
  ter?"): o bloco nao aparece quando a tela ja tem campo `status` proprio; as
  opcoes saem dos CARTOES da tela; e o estado ATUAL entra sempre, mesmo fora da
  lista — sem isso salvar trocaria o estado de quem ninguem mandou trocar.

- **`opcoesDeStatus` ja existia desde que as duas listas divergiram uma vez.**
  O que faltava era o caminho PADRAO usa-la.

**3. "VENDEDOR" SIGNIFICA DUAS COISAS, E NENHUMA TELA DIZIA QUAL**

- Duas listas chamadas "Vendedor", em telas diferentes, de TABELAS diferentes:
  o **Funil** lista `users` com perfil vendedor; a **OS** lista `sellers`. Quem
  esta numa nao aparece na outra.

- E a coluna que as liga, `sellers.user_id`, **esta em `FILLABLE` desde sempre
  e nenhuma tela a oferecia**. Vinculo que so da para gravar por `curl` e o
  mesmo que vinculo que nao existe.

- Equipe > Vendedores ganhou "Usuário do painel" com a explicacao — entra ali
  porque e ali que o conceito mora: quem RECEBE comissao e o cadastro
  comercial, e ele existe mesmo sem login. E o do funil virou "Responsável",
  dizendo de onde a lista sai.

**4. A RECUSA NOMEAVA O CAMPO EM PORTUGUES E DAVA O MOTIVO EM INGLES**

- Comissao de 150%: *"Comissão (%): Number must be less than or equal to 100"*.
  O NOME ja vinha traduzido — a correcao da manha funcionando —, e o MOTIVO
  chegava cru. `traduzir` cobria `Required`, e-mail, tipo e tamanho de texto, e
  nao cobria FAIXA NUMERICA, que e o que aparece em todo campo de percentual,
  valor e quantidade.

- **A guarda pede as mensagens ao PROPRIO ZOD**, e nao a uma copia das frases:
  monta o schema, provoca a recusa e traduz o que voltou. Assim ela reprova no
  dia em que uma atualizacao mudar o texto — que e exatamente o dia em que a
  traducao para de casar. Mais uma afirmacao geral: nenhuma recusa pode conter
  o vocabulario que so existe em frase nao traduzida. E uma que protege o
  contrario: mensagem escrita a mao no backend passa INTEIRA.

**5. O SUBTITULO QUE REPETIA O TITULO**

- A coluna "ID / IMEI" imprimia `869000000000002` e, logo abaixo, o mesmo
  numero — o subtitulo e o `identificador` da plataforma, que quase sempre E o
  IMEI. Repetido nao informa, e ainda faz pensar que sao dois numeros
  diferentes. Vale para toda coluna com `sub`.

**O QUE FOI CONFERIDO E ESTAVA CERTO**

- IMEI repetido recusado com a regra explicada ("a comparacao usa so os
  digitos, entao pontuacao nao cria um IMEI diferente"), e o primeiro visivel
  na lista.
- "Quantos rastreadores livres para instalar?" se responde num relance: o
  cartao EM ESTOQUE fica no alto e e o proprio filtro.
- O formulario de chip herda o valor do pacote de dados escolhido.

**O QUE FICA ANOTADO E NAO FOI MEXIDO**

- Os cartoes de Vendedores nao fecham: TODOS 4, ATIVOS 3, INATIVOS 0 — ha um
  SUSPENSO que nao cai em balde nenhum. **Nenhum numero mente** (cada rotulo
  descreve o que conta), mas um registro fica sem cartao. Nao foi corrigido
  porque a saida obvia — acrescentar dois cartoes as onze telas que usam o
  preset — troca um problema pequeno por ruido em todas elas.

**VERIFICACAO**

- Guardas novas: `dica-nao-engole-o-campo` (4) e
  `status-que-o-registro-pode-ter` (7), mais 6 casos em
  `erro-de-validacao-nomeia-o-campo`. **Todas exercitadas contra o defeito
  replantado** — 3/4, 6/7 e 5/19 reprovam, e o que continua passando em cada
  uma e o teste da COLHEITA, que e o que prova que a guarda achou o alvo.
- As 19 guardas de texto de `src/config/` verdes. As duas que leem o BANCO nao
  rodaram (`the database system is starting up`), e nao foram forcadas: o
  `.env` local aponta para producao por tunel.
- Lint do painel: 36 -> 35 problemas (saiu `renderForm`, prop que o `CrudPage`
  declarava e ignorava, e que nenhuma tela passa).

### v6.8.45 (2026-09-08) - O segundo fator, e o codigo conferido contra a RFC e nao contra ele mesmo

O ultimo ponto que restava "nao existe" na vistoria dos quatro eixos. Ele tinha
ficado de fora pela manha, por decisao do dono; a decisao mudou no mesmo dia.

**O TOTP ESCRITO A MAO, E POR QUE ISSO E O CONTRARIO DE ARRISCADO**

- `core/totp.ts` implementa a RFC 6238 (sobre a 4226): um HMAC, um truncamento
  e um resto de divisao. ~40 linhas, e o HMAC vem do `node:crypto` — o que nao
  se escreve a mao e a criptografia.

- **A razao da escolha e a prova.** A RFC publica VETORES DE TESTE oficiais, e
  `core/totp.test.ts` roda os dez do HOTP e os dezoito do TOTP (seis instantes
  x tres algoritmos). Uma biblioteca daria a mesma resposta e **nao daria essa
  prova** — e um teste que gera o codigo com a propria funcao e o confere com
  ela passa mesmo com a implementacao inteira errada.

- **E "errado" aqui nao daria erro:** daria um numero de seis digitos
  igualmente plausivel, que nenhum autenticador do mundo produziria. O defeito
  chegaria como "meu codigo esta certo e nao entra".

- **O vetor de `t=20000000000` e o que denuncia contador de 32 bits.** Ele
  passa de 2^32 passos; sem `BigInt`, e o unico dos dezoito que reprova.

- **SHA-1, e isso esta certo.** Ele esta quebrado para ASSINATURA, e nao para
  HMAC — e **todo autenticador real usa SHA-1 por padrao**. Escolher SHA-256
  "porque e mais moderno" produziria um QR Code que a maioria dos aplicativos
  le e valida ERRADO, em silencio.

- **Zero dependencia nova de criptografia.** O unico pacote acrescentado foi
  `qrcode-generator` (MIT, **zero dependencias transitivas**) — o `qrcode`
  arrasta o `yargs` inteiro, que so serve a CLI dele. O `npm audit` do CI
  continua em 0.

**AS TRES DECISOES QUE DEFINEM O FLUXO**

- **1. O segredo so vale depois de CONFIRMADO.** Entre ler o QR Code e digitar
  o primeiro codigo, o segredo ja esta gravado. Se o 2FA valesse ali, quem
  fechasse a tela no meio ficaria **trancado para fora** de uma conta cujo
  segredo nenhum aplicativo guardou. Por isso a chave e `totp_ativado_em`, e
  nao a existencia do segredo — e ha teste so para essa janela.

- **2. O desafio do login NAO e uma sessao.** Com 2FA ligado, `POST
  /auth/login` devolve um desafio assinado de 5 minutos **em vez** do JWT. Ele
  nao chama rota nenhuma: se chamasse, o segundo fator seria opcional na
  pratica — bastaria parar no meio e usar o que veio. Assinado com o `APP_KEY`
  e nao com o `JWT_SECRET`, para nunca ser confundido com token por um `decode`
  distraido. Ha teste que troca o id mantendo a assinatura.

- **3. O limite de tentativas e o que segura a forca bruta, e nao a janela.**
  Sao 10^6 codigos e a janela de ±30s aceita tres. A janela existe porque
  relogio de celular nao bate com o do servidor — sem ela, a autenticacao falha
  de forma intermitente e o suporte recebe "meu codigo esta certo". O que
  protege sao 5 tentativas por 5 minutos, **por usuario E por IP**: sao dois
  abusos diferentes (muitos IPs contra uma conta, um IP contra muitas contas) e
  nenhuma contagem sozinha pega os dois.

**O RESTO DAS DECISOES, EM ORDEM DE CONSEQUENCIA**

- **O segredo vai CIFRADO** (`ENC:`, AES-256-CBC), em coluna `TEXT` e nao
  `VarChar(255)` — o limite de 255 foi pensado para valor em claro, e foi assim
  que a chave do Asaas nao coube na v6.8.31. Ha teste que le a coluna crua e
  reprova texto puro. **O segredo vale MAIS que a senha:** nao expira, e a
  pessoa nao tem como perceber que vazou.

- **Codigos de resgate em TABELA, e como HASH.** Tabela porque cada um tem
  estado proprio e uso unico — numa coluna JSON, duas sessoes gastando ao mesmo
  tempo se sobrescreveriam. Hash bcrypt custo 12 porque **eles valem uma
  senha**: quem tiver a lista entra sem o celular. Alfabeto sem `0`, `O`, `1`,
  `I` e `L`, porque sao para imprimir.

- **Uso unico garantido por `updateMany` condicional**, e nao por leitura +
  escrita: duas requisicoes com o MESMO codigo so gastam uma vez, e quem perde
  a corrida recebe `count 0` em vez de entrar tambem.

- **A mesma porta para os dois codigos.** Quem perdeu o celular esta olhando
  para uma tela que pede "o codigo"; mandar procurar outro campo numa hora
  dessas e onde o suporte entra. O formato distingue sozinho.

- **Desligar exige a SENHA**, e nao so a sessao: sem isso, um token roubado
  bastaria para remover a protecao que existe justamente para o caso de ele
  vazar. E apaga o segredo junto — guardar o segredo de um 2FA desligado e
  manter credencial viva que ninguem vigia.

- **Nenhuma rota aceita id de usuario.** Um admin nao liga nem desliga o 2FA de
  outra pessoa: ligar exigiria entregar o segredo a ele, e desligar seria
  remover a protecao de terceiro — que e o caminho que um invasor com conta de
  admin usaria para chegar nas demais.

- **`sessaoDoUsuario` reconfere a conta.** Entre a senha e o codigo passam ate
  cinco minutos, e nesse intervalo o usuario pode ter sido inativado ou a
  empresa suspensa. E a mesma cegueira que o `refresh` tinha ate a v6.8.43.

- **O QR Code sai como SVG em `data:` URI**, desenhado aqui. SVG embutido viria
  pelo `innerHTML`, que e o vetor que a propria CSP existe para fechar — nao se
  abre um buraco para desenhar um quadrado. Preto no branco sempre, mesmo no
  tema escuro: leitor de QR espera modulo escuro sobre fundo claro.

**OS TRES CLIENTES, E O QUE ACONTECERIA SEM O TERCEIRO**

- Painel: segundo passo no login + tela `Minha Conta` (nos DOIS menus, porque o
  2FA e de todo perfil).
- **App mobile tambem.** Sem isso ele cairia no ramo de "credenciais
  invalidas" e mandaria conferir a senha que a pessoa acabou de acertar — o
  `access_token` simplesmente nao vem. O tipo `requer_segundo_fator` entrou no
  contrato compartilhado para o compilador cobrar isso.

**O QUE AS GUARDAS DE HOJE PEGARAM DO MEU PROPRIO TRABALHO**

Todas escritas horas antes, nesta mesma sessao:

- **`sensibilidade.test.ts`** reprovou `users.totp_segredo` e
  `totp_codigos_de_resgate.codigo_hash` como credencial sem classificacao.
- **`dicionario-de-dados.test.ts`** reprovou o dicionario defasado (81 tabelas
  no schema, 80 descritas).
- **`rotas-com-tela.test.ts`** nomeou as cinco rotas novas sem tela.
- **`portabilidade.test.ts`** pegou o delta novo **fora do `.manifesto`** — e o
  deploy usa esse arquivo para apagar delta orfao do servidor: um nome faltando
  ali faz o deploy **APAGAR um delta valido**, que foi o incidente de 21/08.
  Pegou tambem dois bundles mortos dos meus builds.

- Lint: 0 erros, **206 avisos, e o teto BAIXOU de 207 para 206** — os dois
  `no-await-in-loop` do resgate ganharam `eslint-disable` com o motivo (bcrypt
  custo 12 em paralelo travaria o event loop: seria um DoS que nos mesmos
  escreveriamos). `tsc --noEmit` limpo nos tres projetos.

- Suites contra banco **descartavel** (criado, usado e apagado): 35 arquivos,
  **355 testes, verde** — config, core, auth, privacidade e a guarda de rotas.
  Dentro deles, 32 do TOTP contra a RFC e 20 do fluxo de ponta a ponta.

### v6.8.44 (2026-09-08) - Os nove pontos que nunca tinham sido feitos, e a linha que nao fazia nada

Fecha os nove itens marcados **"nao existe"** na vistoria dos quatro eixos
(04/09/2026). Um deles ja estava feito e a medicao provou; os outros oito
entraram, e **quatro defeitos vivos apareceram no caminho** — todos da mesma
familia: configuracao que parece ligada e nao esta.

**O QUE A MEDICAO MUDOU ANTES DE COMECAR**

- **A CSP ja estava no ar.** O item dizia "desligada por escrito"
  (`helmet({ contentSecurityPolicy: false })`, que continua assim), mas a
  v6.8.43 a ligou pelo nginx no dia SEGUINTE a vistoria. Conferido em
  producao: `/`, `/assets/` e `/sw.js` devolvem os cinco cabecalhos. Item
  fechado por medicao, e nao por trabalho.

**1. `CRON_TZ` NUNCA FUNCIONOU — E O COMENTARIO AO LADO CONTAVA ESSE DEFEITO**

- `scripts/cron.d-rastor` declarava `CRON_TZ=America/Sao_Paulo` e afirmava que
  os horarios eram de Brasilia. **O cron do Debian/Ubuntu nao conhece essa
  variavel**: o pacote e o `cron` 3.0pl1 (Vixie), e `man 5 crontab` na VPS nao
  a menciona uma vez. Ela nao da erro e nao vai para log — e lida como
  variavel de ambiente qualquer, e o agendador segue no fuso do sistema.

- **O log escondia, em vez de denunciar.** As tres fontes so fecham juntas:

      /etc/cron.d/rastor diz      15 3 * * *
      rastor-backup.log           [2026-09-07 22:15:01]
      journalctl -u cron          Sep 08 03:15:01 CRON[486711] (root) CMD

  As duas ultimas sao o MESMO instante: o journal mostra Berlim e o script
  escreve Sao Paulo (ele carrega o `.env`, que tem `TZ`). O backup roda 03:15
  de BERLIM — 22:15 do dia anterior no Brasil.

- E o comentario que estava ali contava, como cicatriz JA CURADA, exatamente
  este defeito: em 21/08 um relatorio disparou "04:15" e era 23:15 BRT. **A
  cicatriz estava certa; o curativo e que nunca pegou, e ninguem conferiu.**
  Como nenhuma das tres tarefas depende de bater com o relogio de outra coisa,
  o erro nao produziu sintoma nenhum em 18 dias.

- Os horarios ficam OS MESMOS; o que muda e o arquivo dizer o que eles sao.
  Quando alguma tarefa precisar de hora de Brasilia, a saida e um
  `systemd.timer` (que aceita `Timezone=`), e nao outra variavel no cron — o
  desvio oscila entre 4h e 5h duas vezes por ano.

**2. LOG DO HOST SEM TETO**

- `/etc/logrotate.d` nao tinha uma regra sequer para o RASTOR, e
  `/var/lib/logrotate/status` nao tinha uma linha nossa: **nenhum dos dois
  arquivos jamais foi rotacionado**. O do container tem `max-size: 20m`; o do
  host, nada. Medido: 292 KB em 20 dias, e isso e o REGIME BOM — a linha de
  rodada sadia tem 52 bytes, e quando uma verificacao quebra cada rodada passa
  a escrever o relatorio inteiro.

- **`copytruncate` NAO foi copiado do vizinho.** `/etc/logrotate.d/tagmax` usa,
  e copiar seria errado: ele existe para processo que segura o arquivo aberto,
  e cobra uma janela entre copiar e zerar em que toda linha se PERDE. Aqui cada
  rodada do cron abre pelo nome (`>>`), entao renomear e recriar e seguro.

- **O ensaio pegou o que teria ficado invisivel.** `logrotate -d` recusou os
  dois arquivos: `/var/log` e `drwxrwxr-x root:syslog`, e sem `su root syslog`
  o logrotate se nega a rotacionar ali. **A regra ficaria instalada, com cara
  de resolvida, e os logs continuariam crescendo.** Corrigido e provado com
  rotacao FORCADA de verdade — os dois rotacionaram, e o vigia voltou a
  escrever no arquivo novo as 09:30.

**3. A VERSAO DO NGINX SAIA EM TODA RESPOSTA**

- Achado ao decidir o destino do `.htaccess`. O `server_tokens off` esta no
  vhost do CONTAINER desde sempre — e **nao alcanca nada**: no `proxy_pass` o
  nginx ESCONDE o `Server` que vem de cima e poe o dele. Quem responde ao
  navegador e o vhost do HOST, e ele anunciava `nginx/1.24.0 (Ubuntu)`.
  O `docs/09` dava o `server_tokens off` como aplicado.

- E a MESMA forma da v6.8.43 e do `CRON_TZ`. Corrigido no bloco `server` do
  vhost do painel (e nao no `http`, que e compartilhado com dois sites de
  terceiros): agora sai `Server: nginx`, e os vizinhos seguem intactos.

**4. O `/api/` RECEBIA CABECALHO DUPLICADO, COM VALORES CONFLITANTES**

- A v6.8.43 deixou `/api/` FORA do include "de proposito, para nao duplicar".
  **A regra do nginx engana nos DOIS sentidos**: uma location descarta os
  herdados se declarar algum proprio — e esta nao declara nenhum, entao HERDA
  os cinco, ao lado dos que o `helmet` ja mandou. Medido:

      x-frame-options: SAMEORIGIN                        (helmet)
      x-frame-options: SAMEORIGIN                        (nginx, herdado)
      referrer-policy: no-referrer                       (helmet)
      referrer-policy: strict-origin-when-cross-origin   (nginx, herdado)

  O pior nao e a repeticao: e a `Referrer-Policy` com valores DIFERENTES. Vale
  a ultima — o `no-referrer` do helmet, o mais rigoroso e o certo para uma API,
  era rebaixado em silencio. Resolvido com `proxy_hide_header`, deixando o
  snippet como fonte unica. Medido depois: um de cada.

**OS OUTROS ITENS**

- **Serie temporal dos workers.** `job_runs` guarda inicio, fim, desfecho e
  erro desde 21/08 e ninguem nunca leu para outra coisa. Medido: **12.864
  linhas em 4 dias, 7 jobs**. Entrou `/admin/observabilidade/workers` + tela no
  master, com media (tendencia) e PIOR do dia (a travada, que a media esconde).
  - **`super_admin`, e nao admin da empresa**: `job_runs` nao tem `tenant_id`.
  - **Agrega no BANCO**: 30 dias sao ~96 mil linhas, e traze-las para o Node
    faria a tela de diagnostico ser o processo mais pesado do sistema — bem
    quando alguem a abre achando que esta lento.
  - **`duracaoEmSegundos` no `dialeto.ts`**, porque no MariaDB `fim - inicio`
    entre dois `datetime` NAO da duracao: converte para `YYYYMMDDHHMMSS` e
    subtrai. Um minuto viraria 100. Numero plausivel e errado e o pior
    desfecho, e ha teste que reprova a forma ingenua.
  - **E `job_runs` nao era podada por nada** — 3.200 linhas/dia, ~1,2 milhao
    por ano. A poda entrou junto (90 dias, casando com a janela da tela):
    construir uma serie sobre tabela sem teto so adiaria o problema.

- **SSH, preparado e NAO aplicado**, por decisao do dono. `sshd -T`:
  `permitrootlogin yes`, `passwordauthentication yes`, com **13.452 tentativas
  falhas e 2.017 IPs banidos** pelo fail2ban.
  - **A armadilha que o arquivo documenta**: `/etc/ssh/sshd_config` faz o
    `Include` na linha 12 e **no sshd a PRIMEIRA ocorrencia vence**. Os
    drop-ins se contradizem — `50-cloud-init.conf` diz `yes`,
    `60-cloudimg-settings.conf` diz `no`, e o 50 vence. Quem editar o arquivo
    principal reinicia o servico e vai embora achando que resolveu, com o
    `sshd -T` ainda dizendo `yes`. Por isso o arquivo e `00-`.
  - Ensaiado na VPS numa arvore isolada, com `/etc/ssh` intacto: sintaxe ok e o
    efetivo sai `prohibit-password` / `no` / `publickey`. Passo a passo no
    RUNBOOK, secao 8.

- **`.htaccess` declarado HISTORICO no topo.** Cada regra foi EXERCITADA contra
  producao, e nao lida: arquivo oculto, extensao perigosa, codigo de servidor e
  traversal codificado ja sao cobertos pelo nginx (404 e 400). O WAF de query
  string **nao foi portado, de proposito** — ele inspeciona `QUERY_STRING`, e a
  API recebe JSON no CORPO; a query chega a um `index.html` estatico; e o
  Prisma parametriza. Portar so acrescentaria falso positivo (cliente com
  "SELECT" no nome, endereco com `../`). Bloqueio por User-Agent idem:
  `curl -A Mozilla` derruba a regra inteira.

- **Varredura de dependencia.** `npm audit` no CI: **barra** backend e painel
  (`--audit-level=moderate`, os dois em ZERO hoje), **relata** o app — as 17
  altas/criticas dele saem todas do Expo CLI/Metro, que nao viajam para a loja,
  e barrar ali deixaria o CI vermelho para sempre. Alarme permanente desliga o
  alarme verdadeiro. Mais `dependabot.yml`, que dispara sem depender de haver
  trabalho em curso.

- **Politica de senha.** Era `z.string().min(6)` e mais nada. **O minimo de 12
  nao foi inventado: ja era a regra de `seed-base.mjs`** para producao, e nunca
  alcancou a API — a mesma forma de tudo acima.
  - **Sem exigencia de maiuscula/numero/simbolo**, que produzem `Senha@2026`:
    as tres senhas documentadas neste repositorio cumprem as tres regras.
  - **O maximo de 72 BYTES e um defeito real, provado com o bcrypt do
    projeto**: `compare('A'x72 + 'OUTRA-COISA', hashDe72As)` devolve **true**.
    Sem maximo, duas senhas diferentes abrem a mesma conta.
  - 2FA ficou de fora **por decisao do dono**, registrada aqui.
  - Tres fixtures usavam `senha123`; corrigida a PREPARACAO, e nao a regra.

- **Dicionario de dados, GERADO** (`npm run docs:dicionario`): 80 tabelas,
  1.066 colunas, com o comentario `///` de cada uma e a sensibilidade. Existe
  porque `technical_history` ficou no `CLAUDE.md` da v3.0 ate 27/08 sem nunca
  ter existido — gerado, o dicionario nao consegue descrever tabela que nao ha.
  Guarda reprova saida defasada.

- **Sensibilidade**, ESTENDENDO o catalogo da LGPD e nao duplicando: `pessoal`
  e DERIVADO de `CATALOGO`. Segredo e lista a mao (18 colunas em 7 tabelas,
  alto custo de errar); financeiro e padrao com excecoes (50 colunas em 30
  tabelas, lista a mao envelheceria calada). **Segredo VENCE pessoal** — senao
  `users.senha` sairia no dossie que o titular pede.

**VERIFICACAO**

- `tsc --noEmit` limpo. Lint **0 erros, 207 avisos — NO TETO, sem subir o
  teto**: os 2 que eu tinha acrescentado sairam extraindo funcao, e a medicao
  do teto foi feita contra o HEAD limpo, e nao estimada.
- **O lint pegou defeito meu**: dois imports sem uso denunciaram que a
  conferencia de senha do admin e a poda de `job_runs` **nao tinham sido
  ligadas** — as substituicoes falharam em silencio.
- **A guarda de portabilidade pegou 2 bundles mortos** que meus builds
  deixaram em `public/assets` — exatamente o que ela existe para pegar.
- Suites contra banco DESCARTAVEL (criado, usado e apagado): config 21
  arquivos/196 testes, users+tenants+auth+workers 250 verdes. **5 falhas em
  `conferir-email` e `vigia.integration` sao PRE-EXISTENTES** — conferido
  rodando as mesmas no HEAD, no mesmo banco: falham igual.
- Toda guarda nova foi exercitada contra o defeito replantado: agendamento 3/6
  reprovam, WAF 3/4, senha 1, sensibilidade 1, dicionario 2, cabecalhos 1.

### v6.8.43 (2026-09-05) - A trava de saida nao valia para o Asaas, e os cabecalhos nao chegavam a quem pede

Varredura de seguranca do sistema inteiro. A maior parte ja estava fechada — SQL
sempre parametrizado, isolamento por empresa conferido rota a rota, segredo
nunca devolvido, `req.ip` correto. **O que apareceu foram quatro caminhos em que
uma protecao EXISTIA e nao alcancava o lugar que importava**, e e sempre a mesma
forma de defeito: a defesa parece ligada e nao esta.

**1. A TRAVA DE SSRF NAO VALIA PARA O CLIENTE DO ASAAS**

- `services/destino-permitido.ts` existe para que nenhuma URL vinda do BANCO
  alcance a rede interna, e toda saida do sistema passa por `httpRequest`, que o
  chama. **Menos uma**: `asaas-service.ts` fala com o `undici` direto desde que
  foi escrito, e por isso ficou fora da unica trava que havia. Medido: e o UNICO
  arquivo do projeto, alem do proprio cliente HTTP, que importa `undici`.

- E a base dele nao e constante. O construtor aceita a URL cadastrada pela
  empresa — `tenants.integ_billing_url` e `tenant_integrations.url` —, que um
  admin de QUALQUER empresa edita pela tela de Integracoes. Bastava gravar
  `http://rastor-pg:5432` ou `http://169.254.169.254/latest/meta-data/` e clicar
  em **Testar**: a API abria a conexao de dentro da rede do compose e devolvia o
  resultado na mensagem do teste — recusou, demorou, ou respondeu ISTO. O
  endereco de metadados da nuvem e o caso classico porque responde sem
  autenticacao e entrega credencial da instancia.

- A checagem entrou no unico ponto por onde toda chamada ao Asaas passa (`req`),
  e nao nos ~20 metodos: metodo novo nasce protegido. A recusa volta como DADO
  (`http_code: 0`), no mesmo formato de rede fora do ar — quem chama ja trata
  falha de cobranca sem quebrar.

- **A guarda afirma sobre a MENSAGEM, e nao so sobre o codigo.** `http_code: 0`
  e o mesmo valor de uma conexao recusada pelo sistema operacional: com o guarda
  removido, uma chamada a `127.0.0.1:9` devolveria `0` igual, e o teste passaria
  verde sobre o defeito — a cegueira que ja aconteceu quatro vezes aqui. Quem
  prova que a recusa veio do guarda e o texto. Exercitado: **3 dos 4 reprovam**
  sem ele, e o quarto — o que existe para a trava nao virar "recusa tudo" —
  continua passando.

**2. OS CABECALHOS DE SEGURANCA NAO CHEGAVAM AO PAINEL NEM AOS UPLOADS**

- O vhost do container declarava `nosniff`, `X-Frame-Options`, `Referrer-Policy`
  e `Permissions-Policy` no nivel `server`, o que da toda a impressao de valer
  para o site inteiro. **Nao valia.** A regra do nginx e taxativa: os cabecalhos
  sao herdados *se e somente se* a location nao declarar `add_header` proprio. E
  quatro declaravam, todas por `Cache-Control`:

      location /            o index.html do painel
      location /assets/     o bundle do React
      location /uploads/    imagem enviada por usuario
      location = /sw.js     o service worker

- O efeito e o inverso do que a configuracao aparentava: o DOCUMENTO do painel
  ia sem `X-Frame-Options`, e `/uploads/` — o unico caminho que serve conteudo
  vindo de fora — ia sem `nosniff`, que e justamente onde ele mais importa. Os
  cabecalhos so alcancavam o que ninguem pede: pagina de erro e `deny all`.

- **Medido, e nao deduzido.** A configuracao antiga foi levantada num container
  isolado na VPS e consultada: `curl` em `/` e em `/uploads/teste.png` devolveu
  **so `Cache-Control`** — zero cabecalho de seguranca. Com a correcao, os
  cinco saem nos dois caminhos, e `/uploads/payouts/` continua 404.

- Nao ha "herdar e somar" no nginx. A fonte unica virou
  `conf.d/snippets/seguranca.conf`, incluido em cada location que tenha
  `add_header` proprio. **`/api/` fica de fora de proposito**: quem responde ali
  e o Node, e o `helmet` ja poe os mesmos cabecalhos — incluir tambem no proxy
  mandaria `X-Frame-Options` DUPLICADO, que parte dos navegadores trata como
  conflito e ignora. Trocar um cabecalho por dois iguais e perde-lo.

- `config/cabecalhos-de-seguranca.test.ts` reprova location que declare
  `add_header` sem o include — porque foi assim que o buraco se abriu, e quem
  acrescentar amanha uma location com `expires` o reabre sem nada quebrar. Ela
  afirma sobre a COLHEITA antes do resultado. Exercitada contra o arquivo
  antigo: **3 reprovam, nomeando as quatro locations**.

**3. A CSP, QUE E A REDE DE BAIXO DO TOKEN**

- O token da sessao vive em `localStorage`, entao qualquer execucao de script na
  origem do painel o le e o leva embora. O projeto ja tinha tapado dois caminhos
  para isso — o SVG saiu do upload de logo, os anexos deixaram de ser servidos
  pelo nginx —, mas os dois eram remendos no buraco de cada dia.

- Cada permissao saiu de conferencia no codigo, e nao de chute: `script-src`
  proprio **sem `unsafe-inline` e sem `unsafe-eval`** porque o build do Vite nao
  gera script inline e o bundle nao usa `eval` nem `new Function` (conferido em
  `public/assets`); `style-src` com inline porque o painel usa `style={{...}}`
  em quase toda tela; `img-src blob:` pelo pre-visualizador de anexo;
  `tile.openstreetmap.org` pelo mapa; `viacep`/`brasilapi` porque as consultas
  de CEP e CNPJ sao feitas pelo NAVEGADOR.

- **Ensaiada contra o build de verdade**, e nao no papel: o `public/` foi servido
  com o cabecalho e aberto no navegador — o painel renderizou inteiro (logo, CSS,
  estilos em linha, bundle) com **zero violacao no console**.

**4. O ANEXO FINANCEIRO QUE O PROPRIO PEDIDO ESCOLHIA**

- `comprovante_url` e `nf_url` eram texto livre aceito no corpo do
  `PUT /payouts/:id` — e sao elas que dizem ao download QUAL arquivo entregar. A
  conferencia de empresa olhava o FECHAMENTO, e o fechamento era do proprio
  atacante: bastava apontar o proprio fechamento para o nome de um anexo da
  outra empresa para receber comprovante de pagamento e nota fiscal alheios.

- Duas metades: os campos sairam do corpo aceito (quem escreve passa a ser so o
  upload, que gera o nome e sabe de quem e), e o download passou a exigir que o
  NOME comece pelo id da empresa — que e como `handleUpload` sempre nomeou. A
  segunda fecha tambem as linhas que ja estivessem gravadas.

- **Um fixture codificava o estado impossivel**, como na v6.8.20 e na v6.8.39:
  o teste do download escrevia `teste-download-anexo.txt`, um nome que nenhuma
  linha do sistema geraria. Corrigida a preparacao, e nao a regra — o que ele
  afirma, o dono baixa o proprio anexo, segue igual.

**O RESTO, em ordem de peso**

- **`POST /tracking/command` aceitava comando ARBITRARIO**, com `engineStop` de
  PADRAO. O texto ia cru para o `type` do `/api/commands/send` da plataforma, e
  o unico comando com consequencia fisica — cortar a alimentacao do motor — era
  o que acontecia por OMISSAO. Virou lista de permissao e campo obrigatorio:
  cortar motor passa a exigir que alguem tenha escrito `engineStop`, e nao que
  tenha esquecido de escrever outra coisa.

- **A renovacao de token nao reconferia a conta.** `refreshJwt` olha assinatura
  e janela, e mais nada — o token novo nascia do CONTEUDO do antigo, sem uma
  consulta ao banco, e cada renovacao carimba `iat` novo. Consequencia:
  **suspender uma empresa nao derrubava ninguem**. `login` recusa quando o
  tenant nao esta ativo, e o `requireAuth` NAO reconfere o tenant — bastava o
  navegador ir renovando. Agora vale a MESMA regra do login, e desativar conta
  ou suspender empresa encerra a sessao em ate uma hora.

- **Anexo de OS confiava no mimetype declarado.** O `fileFilter` conferia o que
  o cliente escreveu no form-data, e a extensao gravada — que decide o
  `Content-Type` da devolucao — saia dai. A conferencia por magic bytes existia
  no upload de LOGO e nao aqui, onde estao a foto que mostra ONDE o rastreador
  foi escondido e a assinatura com valor de prova. Virou `core/imagem.ts`, uma
  regra para os dois. O `.bin` de ultimo galho morreu junto: gravar conteudo
  desconhecido com nome de anexo promete uma prova que ninguem abre.

- **`VIGIA_TOKEN` era comparado com `!==`**, que sai no primeiro byte diferente.
  Passou a usar `constantTimeEquals`, que ja existia no projeto.

- **`GET /` entregava a versao exata do Node** a quem perguntasse — o primeiro
  dado que se procura para casar o servidor com uma CVE do runtime.

- **`qs` 6.15.3 para 6.16.0** (duas falhas moderadas, uma delas DoS). So o
  lockfile muda; `express` e `body-parser` ja aceitavam a versao nova.

**O QUE FOI CONFERIDO E ESTAVA CERTO** — registrado para a proxima varredura nao
repetir o caminho: nenhuma rota autenticada fora do prefixo protegido (varredura
automatica de todos os `.routes.ts`); nenhuma consulta crua sem filtro de empresa
(varredura das 140); `$executeRawUnsafe` sempre com tabela e coluna de whitelist
e valor por parametro; `perfil` lido do BANCO e nunca do token; segredo nunca
devolvido (`SAFE_SELECT`, `<campo>_configurado`); seed recusa senha publica em
producao; usuario importado nasce bloqueado; `.env` fora do repositorio.

- **A senha do PostgreSQL de producao tem 36 caracteres** e a porta esta presa
  em `127.0.0.1`. Anotado porque o `.env` de DESENVOLVIMENTO tem outra, de 4
  caracteres, apontando por tunel para o banco `rastor` — o de producao. Nao e
  falha do sistema; e a mesma armadilha que em 30/08 fez a suite de testes
  apagar `dunning_steps` e `plan_vehicle`.

- Verificacao: `tsc --noEmit` limpo; lint **0 erros, 207 avisos** (no teto, com
  `refreshToken` dividida em vez de o teto subir); guardas de arquivo verdes;
  e as suites de banco que cobrem o alterado rodadas contra um banco
  **descartavel** (criado, usado e apagado) — auth 52, anexos + OS de campo +
  assinatura 42, payouts 33. `nginx -t` na propria VPS, em container isolado.

### v6.8.42 (2026-09-04) - Tabela vazia nao e posicao parada, e o aviso parou de se repetir

O vigia do host mandava, a cada 5 minutos, `posicoes paradas ha 99999 min`.
Medido antes de mexer: **`last_positions` com ZERO linhas, ZERO empresas em
modo `api`, zero veiculos** — o alarme cobrava posicao de um sistema em que
nenhuma posicao poderia existir. Sao ~2.000 mensagens identicas no Telegram.

**1. O `COALESCE(..., 99999)` DAVA A "NAO HA NADA" A CARA DE "PAROU DE CHEGAR"**

- A consulta media a tabela INTEIRA, sem perguntar de quem era a posicao:

      SELECT COALESCE(EXTRACT(... MAX(updated_at)) / 60, 99999) FROM last_positions

  Tabela vazia virava "parado ha 69 dias". Sao fatos diferentes: um e defeito,
  o outro nao e. E o irmao exato do que a v6.8.37 corrigiu no `sync-cadastros`
  — **"nao veio" e "veio vazio" nao podem produzir o mesmo resultado**.

- **A pergunta certa ja existia no proprio projeto, do outro lado.** O vigia de
  DENTRO (`workers/vigia.ts`, `posicoes_paradas`) so conta empresa em modo
  `api`, ativa, com veiculo ativo — modo manual nao tem plataforma alimentando
  nada, e empresa suspensa sai da sincronizacao de proposito. O de FORA nunca
  perguntou. Nao foi regra inventada: foi a regra ja decidida, aplicada onde
  faltava. Os dois vigias continuam existindo e nao e duplicidade — o de dentro
  cai junto com a API, e e quando a API cai que alguem precisa saber.

- **`mudas` entrou como contagem PROPRIA, e nao somada a `paradas`.** Empresa
  que deveria reportar e nao tem NENHUMA linha gravada e o caso grave: ou a
  sincronizacao nunca escreveu, ou a tabela foi esvaziada. Somar esconderia
  isso dentro de um numero com cara de rotina. **O vigia de dentro nao ve este
  caso** — ele exige `EXISTS` em `last_positions` para contar a empresa.

- **Consulta ensaiada num schema de rascunho**, com os seis casos lado a lado:
  posicao fresca, posicao de 5 dias, empresa muda, modo manual, empresa
  suspensa e empresa sem veiculo ativo. Devolve `1|1`. Sobre os dados de hoje,
  a consulta velha devolve `99999` (o alarme falso) e a nova devolve `0|0`.

- Os DOIS dialetos foram corrigidos. Consertar so o postgres deixaria o alarme
  falso vivo do outro lado do `DB_PROVIDER`.

**2. O AVISO SE REPETIA A CADA RODADA, E ISSO DESLIGA OS OUTROS CINCO**

- O prejuizo nao e o incomodo. Quem recebe a mesma linha de cinco em cinco
  minutos para de ler TODAS as outras verificacoes — inclusive a que aparecer
  no meio da enxurrada dizendo que o banco caiu. **Alarme falso nao adiciona
  ruido: ele desliga o alarme verdadeiro.**

- O webhook passou a sair quando o CONJUNTO de problemas MUDA. Com dois
  complementos, sem os quais a economia viraria cegueira — que e um defeito
  pior, porque a enxurrada pelo menos e visivel:
  - **lembrete** a cada `ALERTA_REPETIR_H` horas (padrao 6) enquanto durar,
    senao "nao chegou mensagem" passaria a significar tanto "esta tudo bem"
    quanto "esta quebrado ha uma semana";
  - **VOLTOU AO NORMAL**, que nao existia: o fim do problema era silencioso, e
    silencio ja era o estado normal.

- **O journal e o log recebem TODA rodada, como antes.** So o destino externo e
  poupado — a evidencia local continua completa.

- **Falha do arquivo de estado volta ao comportamento antigo** (manda sempre):
  barulho a mais, e nao aviso a menos.

- **Ensaiado de ponta a ponta na VPS, com o webhook desviado para um ouvinte
  local**: 14 rodadas, **3 envios** (problema novo, lembrete apos 7h, e conjunto
  alterado) contra 14 antes. O "voltou ao normal" foi exercitado a parte.

**A GUARDA, E A PROVA DE QUE ELA ENXERGA**

- `config/alarme-que-nunca-zera.test.ts`, 11 testes. **`scripts/vigia.sh` nao
  tinha teste nenhum** — um script que roda no cron do host, so falha em
  producao, e a cada cinco minutos.

- Ela remove **so a linha inteira** de comentario, e nao "do `#` ate o fim da
  linha": `${#PROBLEMAS[@]}` e `%{http_code}` tem `#` no meio de codigo vivo, e
  o comentario do arquivo CITA a consulta velha para preservar o motivo —
  guarda que acusa a propria documentacao acaba desligada por barulho.

- Afirma sobre a COLHEITA antes do resultado, e o teste do `99999` afirma que
  ha o que olhar dentro dele proprio: era o unico que poderia dar verde por
  bloco vazio.

- Exercitada contra o arquivo antigo, restaurado do git: **9 dos 11 reprovam**.

- Suite dos guardas de `config/` sem banco: 37 testes, verde. Lint: 0 erros,
  206 avisos (um abaixo do teto). `tsc --noEmit` limpo.

### v6.8.41 (2026-08-31) - Pular a fatura impossivel resolve o desperdicio, e nao avisa ninguem

A v6.8.39 fez a emissao parar de gastar requisicao com as oito faturas que o
gateway recusa pelo documento do cliente. **Isso conserta o desperdicio e cria
outro silencio:** a fatura sai da fila sem que nada acuse, e o efeito para o
dono e o mesmo de antes — dinheiro que nao entra, sem sintoma.

**A 14a VERIFICACAO DO VIGIA, E A IRMA QUE ELA NAO PODE VIRAR**

- `cobranca_bloqueada_pelo_cadastro` conta fatura em aberto cujo cliente tem
  CPF/CNPJ ausente ou com digito verificador errado.

- **A diferenca para `cobranca_sem_como_pagar` e a ACAO, e por isso sao duas:**

      sem_como_pagar         fatura ainda nao emitida     resolve ESPERANDO
      bloqueada_pelo_cadastro  gateway recusa o documento  resolve CORRIGINDO

  A primeira e sobre PRAZO — a maioria sai sozinha na rodada diaria. A segunda
  nao sai nunca sem alguem mexer no cadastro. Somadas, o alarme diria "espere"
  para o caso em que esperar nao adianta.

- **Nao e consulta SQL, ao contrario de todas as vizinhas.** O criterio inclui o
  digito verificador, e escreve-lo em SQL seria reimplementar a conta —
  exatamente o que nao pode divergir. Ela chama `motivoQueOGatewayRecusa`, a
  MESMA funcao que a emissao usa para pular. Discordando, o alarme apontaria
  fatura que sai, ou ficaria mudo sobre a que nao sai. O volume permite: sao as
  faturas em aberto, e nao a tabela toda.

- **A isencao do `provider_customer_id` e metade do trabalho.** Cliente com
  documento ruim mas pagador ja criado no gateway NAO conta — a cobranca dele
  sai, porque `garantirPagador` devolve o id gravado e o documento nem e
  reenviado. Acusa-lo seria alarme que nao corresponde a risco, que e o que
  ensina a ignorar os outros treze.

- **`aviso`, e nao critico**: aqui nenhum estado MENTE. A fatura aparece como
  pendente e esta pendente mesmo. O que faltava era alguem saber por que.

- **A mensagem fecha o ciclo com o log da v6.8.39**: o vigia diz QUANTAS, e
  aponta para `emissao_impedida_pelo_cadastro`, que diz QUAIS.

- Conta por FATURA, e nao por cliente: um cliente com documento ruim e tres
  faturas em aberto sao tres cobrancas que nao saem, e contar clientes
  esconderia duas. Ha teste para isso.

- Exercitado: trocando a contagem por uma que so mede COMPRIMENTO — o defeito
  plausivel, e o que o sanitizador do sync fazia ate a v6.8.40 —, tres testes
  reprovam, inclusive o que usa o CNPJ real do cliente 41. Os que continuam
  passando sao os que existem para nao disparar: pagador ja no gateway, todo
  mundo com documento bom, e fila vazia.

- Suite completa: **143 arquivos, 1758 testes, verde**. Lint: 0 erros, 207
  avisos (no teto). `tsc --noEmit` limpo.

### v6.8.40 (2026-08-31) - Consertar a plataforma desfaria a correcao do documento

Continuacao direta da v6.8.39, e o achado veio de perguntar uma coisa so:
**corrigir os oito cadastros a mao DURA?** Para dois deles, nao duraria.

**A SEQUENCIA QUE NINGUEM LIGARIA**

- `cpfCnpjValido`, o sanitizador do que vem da plataforma, media **so o
  comprimento**. `07795190000101` tem quatorze digitos e passava.

- E `gravarUmCliente` faz `update` com `somenteOPreenchido`: a sincronizacao
  **SOBRESCREVE** o cadastro com o que a plataforma informa. Entao:

      1. alguem corrige o CPF do cliente na tela
      2. a credencial da TrackMax e restabelecida (item 1 do check-list)
      3. a primeira sincronizacao bem sucedida grava o ERRADO por cima

  **Consertar a plataforma desfaria a correcao**, e os dois itens estao abertos
  ao mesmo tempo. E o mesmo desenho do estoque em 31/08: a sincronizacao nao
  pode desfazer o que uma pessoa decidiu.

- O comentario da propria funcao ja continha o argumento: ela recusa o
  documento TRUNCADO porque "nao identifica ninguem e ainda passa por
  identificacao". Vale igual para o digito verificador — o que faltava era
  aplicar a regra ate o fim.

- **Devolver `null` e o que torna a correcao duravel**: `somenteOPreenchido`
  descarta nulo, entao o valor digitado por uma pessoa sobrevive a rodada. E
  **nao recusa a linha nem aborta a transacao** — so nao copia o campo, como ja
  fazia com o truncado. Os seis clientes de campo VAZIO nunca correram esse
  risco: a plataforma nao manda nada, e nulo nao sobrescreve.

**EU ESCOLHI O PREDICADO ERRADO, E UM TESTE ANTIGO PEGOU**

- Liguei o sync em `documentoValido` — que devolve **`true` para vazio**, e esta
  certo assim: no CADASTRO o campo pode ficar em branco. Usado onde a pergunta e
  "da para copiar este documento?", ele deixou a string vazia passar:
  `cpfCnpjValido('')` voltou `''` em vez de `null`.

- Construi as duas funcoes na v6.8.39 **justamente para evitar essa confusao** e
  ainda peguei a errada. O que pegou foi um teste que ja existia desde a
  v6.8.x — "recusa documento pela metade" cobre a string vazia.

- Virou um TERCEIRO conceito, com nome que nao deixa errar:
  **`documentoUtilizavel`** — ha documento E ele fecha. Quem copia, grava ou
  cobra usa esta; quem valida formulario onde o campo pode ficar em branco usa
  `motivoDeDocumentoInvalido`. O comentario dela guarda o erro que a originou.

**MAIS DOIS FIXTURES QUE CODIFICAVAM O DEFEITO**

- `sync.cliente.test.ts` usava `12345678901234` e `123.456.789-01`, e
  `conflito-de-identidade.test.ts` usava `55666777000188` (o correto seria
  `...81`). A INTENCAO dos tres continua valida — copiar o documento, procurar
  no segundo campo, recusar o repetido —, so o valor de exemplo nao era um
  documento. Corrigida a preparacao, e nao a regra, como na v6.8.20.

- Exercitado: com a conferencia de digito removida do sync, o teste do CNPJ real
  do cliente 41 reprova.

- Suite completa: **142 arquivos, 1752 testes, verde**. Lint: 0 erros, 207
  avisos (no teto). `tsc --noEmit` limpo.

### v6.8.39 (2026-08-31) - Ninguem validava CPF, e a rodada insistia no impossivel

Achado ao ir conferir um item do check-list que dizia "duas faturas com
CPF/CNPJ errado". **Eram OITO**, e a causa eram dois defeitos encadeados.

**O NUMERO ERA MENOR PORQUE SO CONTAVA O QUE JA TINHA SIDO TENTADO**

- Conferido o documento das 68 faturas sem cobranca, um a um, com o calculo do
  digito verificador: **seis com o campo vazio e duas que nao fecham a conta** —
  `28643674880` (cliente 64) e `07795190000101` (cliente 41). "Duas" era o que
  a emissao ja tinha alcancado; as outras seis seriam recusadas igual.

**1. NADA NO SISTEMA VALIDAVA CPF OU CNPJ**

- `cpf_cnpj: z.string().max(20)` — qualquer texto de ate vinte caracteres. A
  busca por "digito verificador" no projeto inteiro **nao devolvia um arquivo**.
  Os dois documentos errados entraram pelo cadastro meses antes e so foram
  recusados por um TERCEIRO, o Asaas, na hora de criar o pagador.

- **`core/documento.ts` responde DUAS perguntas diferentes, e confundi-las
  quebra alguma coisa dos dois lados**:

      motivoDeDocumentoInvalido   o CADASTRO aceita?   vazio SIM
      motivoQueOGatewayRecusa     a COBRANCA sai?      vazio NAO

  **Vazio passa no cadastro de proposito**: seis dos oito clientes reais estao
  assim, a sincronizacao traz cliente da plataforma sem documento, e exigir o
  campo faria uma edicao de TELEFONE ser recusada — trocaria um problema de
  cobranca por um de cadastro. Para o gateway, ausente e a mesma recusa
  permanente que digito errado. Uma funcao so, com um booleano de "exigir",
  esconderia a diferenca no ponto de chamada, que e onde ela importa.

- **Digito repetido e recusado a parte**: `11111111111` **passa na conta** e e o
  que alguem digita para vencer um campo obrigatorio sem ter o documento.

- **Tres portas ganharam a conferencia, e a quarta nao**: cadastro de cliente,
  LEAD (a conversao copia `cpf_cnpj` para `clients` sem passar pela validacao de
  la — era a porta dos fundos) e importacao em lote, onde vira erro DA LINHA em
  vez de derrubar o lote. **A sincronizacao fica de fora**: a plataforma e a
  fonte da verdade do dispositivo, e recusar ali abortaria a transacao inteira,
  que e o defeito que `conflito-de-identidade.ts` existe para evitar.

**2. RECUSA PERMANENTE ERA TRATADA COMO TEMPORARIA — E ELAS ESTAVAM NA FRENTE**

- `emissao-das-recorrentes` so encerra a rodada no bloqueio por volume; qualquer
  outra falha virava linha no agregado `falhas` e a fatura **continuava na fila
  para amanha**. Nenhuma retentativa conserta um CPF que nao fecha.

- **O detalhe que multiplica o prejuizo:** a fila e ordenada por vencimento, e
  as posicoes **1, 2, 3, 4 e 6** eram justamente as quebradas. Toda rodada
  diaria COMECAVA gastando requisicoes em faturas impossiveis, contra um gateway
  que corta por volume — e conforme as boas eram emitidas e saiam da fila, a
  fatia desperdicada crescia. No fim restariam as oito e a rodada seria **100%
  perdida, todo dia, para sempre**.

- **`impedidas` e campo PROPRIO, e nao mais um balde em `falhas`.** As duas sao
  "nao saiu" e a acao e oposta: falha se resolve ESPERANDO, impedimento se
  resolve CORRIGINDO — e sem alguem corrigir, nao sai nunca. Soma-las devolveria
  o silencio que o campo existe para acabar. Os IDS saem no log, e nao so a
  contagem: "3 impedidas" manda alguem procurar quais.

- **A guarda contra o falso positivo e metade do trabalho.** Cliente que ja tem
  `provider_customer_id` NAO e barrado, mesmo com documento ruim:
  `garantirPagador` devolve o id gravado e o documento nem chega ao gateway.
  Barrar ali impediria a cobranca de quem o gateway ACEITA.

**O PROPRIO SEED PLANTAVA O DEFEITO**

- `seed-demo.mjs` sorteava tambem os dois ultimos digitos: **~99% dos documentos
  da demonstracao nao fechavam**. Nada acusava, porque o seed grava direto pelo
  Prisma. No dia em que o cadastro ganhou conferencia, ele passaria a plantar
  exatamente o que o resto do sistema recusa — e o cliente de demonstracao seria
  impossivel de cobrar.

- A conta esta duplicada em `prisma/documento-ficticio.mjs` por necessidade (os
  seeds rodam com `node`, sem o build do TypeScript), e **com coleira**: um
  teste gera 300 documentos por la e exige que o validador de PRODUCAO aceite
  todos. Divergiram, ele reprova. Modulo separado do seed porque `seed-demo.mjs`
  executa `main()` ao ser importado — um teste que o importasse rodaria o seed
  contra o banco.

**DOIS FIXTURES CODIFICAVAM O DEFEITO, COMO NA v6.8.20**

- `fluxo-de-ponta-a-ponta.test.ts` cadastrava o cliente com `000` + a marca, que
  quase nunca fecha. Uma VENDA DE VERDADE — que e o que aquela suite percorre —
  tem documento valido: corrigida a preparacao, e nao a regra.

- E o teste da EDICAO passou verde contra o defeito replantado, **pelo motivo
  errado**: sem validacao, os testes anteriores gravavam `28643674880` e o PUT
  do mesmo numero batia no indice unico da v6.8.20 — 422 por duplicidade,
  indistinguivel de 422 pela regra. Passou a usar um invalido diferente e a
  conferir a MENSAGEM.

- Exercitado: com a validacao removida, 4 testes de rota reprovam; com a triagem
  removida, 3 da emissao. Os que continuam passando sao os que existem para nao
  disparar — vazio aceito, documento bom aceito, fila limpa, e quem ja tem
  pagador no gateway.

- Suite completa: **142 arquivos, 1751 testes, verde**. Lint: 0 erros, 207
  avisos (no teto). `tsc --noEmit` limpo. Build do painel refeito, com a sobra
  antiga removida do repositorio.

### v6.8.38 (2026-08-31) - O gerador do `.env` instalava o sistema errado

A auditoria de 21/08 tirou o dominio de dentro do codigo e provou a
reprodutibilidade comparando 905 colunas. **Ela nao olhou para quem ESCREVE a
configuracao.** `deploy/vps/` continuava com dois arquivos do commit inicial
(`57a2047`), e os dois descreviam um sistema que deixou de existir em 19/08.

**OS TRES DEFEITOS DO `gen-secrets.sh`, EM ORDEM CRESCENTE DE SILENCIO**

- **`APP_URL` nao era escrita.** O `deploy.sh` recusa sem ela e diz o nome da
  variavel — o unico dos tres que se denunciava.

- **`DB_PROVIDER` nao era escrita, e o padrao e `mysql`.** A instalacao nova
  subia no **MariaDB**, que existe so como plano de volta e nao recebe escrita
  desde 19/08. O unico sinal era a linha "banco ativo: mysql" no meio da saida
  do deploy — invisivel para quem nao sabe que ha dois bancos. **O servidor novo
  nascia no banco errado sem nada quebrar.**

- **`CORS_ALLOWED_ORIGINS=https://painel.rastor.com.br` era gravado**, o dominio
  da PRIMEIRA empresa. E o pior porque **nao produz sintoma nenhum**: o painel e
  servido na mesma origem (`/api`), entao o CORS nunca e exercitado no uso
  normal. So aparece no dia em que alguem integrar de outro dominio, meses
  depois, sem ninguem ligar uma coisa a outra. **E exatamente o defeito que
  `APP_URL` existe para impedir, cometido no arquivo que gera a configuracao.**

**A REGRA QUE O GERADOR PASSOU A SEGUIR**

- **Valor que pertence a esta instalacao vem de quem instala, ou o script para.**
  O dominio e ARGUMENTO (`gen-secrets.sh https://painel.suaempresa.com.br`); sem
  ele, pergunta se houver terminal e **recusa** se nao houver — assumir dominio
  no CI seria o defeito 3 outra vez. `APP_URL` e `CORS_ALLOWED_ORIGINS` saem da
  MESMA resposta: eram campos independentes, e foi o segundo que ficou apontando
  para a empresa errada.

- **O `.env` sai pronto para subir**: `DB_PROVIDER=postgres`, `PG_*`, `TZ`, e os
  segredos frescos — incluindo `VIGIA_TOKEN`, que nao era gerado e sem o qual
  `GET /health/vigia` responde 404. A ausencia dele nao e neutra: e a unica porta
  que um monitor externo tem para ler o estado do sistema.

- **O que NAO se gera fica vazio e DITO**: `SMTP_*` e `TELEGRAM_*` sao contas, e
  as duas falham em silencio — sem a primeira nenhum e-mail sai, sem a segunda
  ninguem e avisado de nada. O `.env` gerado carrega esse aviso escrito.

**DOIS ARQUIVOS APAGADOS**

- **`run-seeds.sh`** — MariaDB puro, chamando `docker exec rastor-db mariadb`
  sobre 19 seeds de "showroom", e **nao era chamado por nada** desde que o
  `deploy.sh` foi reescrito em 21/08. Quem o encontrasse na pasta do deploy e
  rodasse encheria o banco que nao recebe escrita, nao veria efeito nenhum e
  concluiria que o seed nao funciona.

- **`.env.production.example`** — 13 das 63 variaveis, sem `APP_URL` nem `PG_*`,
  com o mesmo CORS errado, e um aviso mandando **nao trocar o nome do banco
  "porque quebra o run-seeds"**. Dois moldes para a mesma coisa divergem, e o que
  divergiu foi justamente o que ficava na pasta que quem instala abre. O molde
  vivo e `.env.docker.example`, conferido por teste contra o `env.ts` e o compose.

**AS GUARDAS, E A PROVA DE QUE ENXERGAM**

- **`deploy/vps/` entrou na varredura de dominio fixo.** Ela cobria backend,
  painel e app — o codigo — e deixava de fora o lugar onde o `.env` nasce. O
  escopo sao os arquivos que VIRAM configuracao (`.sh`, `.conf`, `.example`);
  documentacao fica fora de proposito, porque o RUNBOOK e o `CLAUDE.md` citam
  `painel.rastor.com.br` como o fato historico que e.

- **A lista de variaveis obrigatorias sai do PROPRIO `deploy.sh`** (`${VAR:?}`),
  e nao de uma copia: copia envelhece, e o dia em que o deploy exigir uma
  variavel nova e exatamente o dia em que a guarda precisa saber dela. Mais duas
  afirmacoes: `DB_PROVIDER` tem de ser escrita (a omissao silenciosa), e nenhuma
  variavel do gerador pode faltar em `.env.docker.example` — nome errado produz
  linha que ninguem le, com o padrao valendo em silencio.

- **O extrator le SO o heredoc**, e ha teste para isso: o script tem dezenas de
  atribuicoes proprias (`SCRIPT_DIR=`, `APP_KEY=`) que calculam valor e nao
  gravam linha nenhuma. Contar as duas coisas juntas aprovaria um gerador que
  apura tudo e nao escreve nada.

- **Exercitadas contra o arquivo real de antes**, restaurado do git: tres testes
  reprovam, nomeando `APP_URL` e `PG_PASSWORD` como ausentes e o CORS como
  dominio embutido. E o comentario nao conta — o cabecalho do arquivo novo
  EXPLICA o defeito, e guarda que acusa a propria documentacao vira guarda
  desligada por barulho.

- O gerador foi **rodado de verdade**, e nao so lido: `.env` gerado e conferido,
  barra no fim removida, e as tres recusas exercitadas (arquivo existente, sem
  dominio e sem terminal, URL com caminho).

**E OS 19 SEEDS QUE O `run-seeds.sh` DEIXOU ORFAOS**

- `docker/mariadb/seeds/` (156 KB) perdeu o unico consumidor. Nao era montado
  pelo compose — so `init/` e — e nenhum codigo o lia. Apagado.

- **Antes de apagar, a pergunta certa nao e "quem chama?", e sim "o que so
  existe aqui?"** Dois comentarios dos schemas Prisma citavam esses arquivos
  como a ORIGEM de coisa viva em producao: o indice `uniq_provider_payment` de
  `payments` e a coluna `hora_agendada` de `service_orders`. Conferido nos dois
  schemas: **os dois estao declarados la e nascem do `db push`**. Nada de
  estrutura se perdeu.

- **Mas os comentarios passariam a apontar para o vazio**, que e o defeito de
  `technical_history` outra vez — documentacao que manda procurar o que nao ha.
  Reescritos nos DOIS schemas: o `map: "uniq_provider_payment"` continua sendo
  necessario porque **e esse o nome do indice no banco de producao**, e o fato
  sobrevive ao arquivo que o criou.

- **Dois documentos ainda mandavam RODAR os arquivos.** `FEATURES.md` listava os
  19 com o comando de aplicar, e `docs/11` dava um `docker exec ... < seeds/
  sms_create.sql` para produzir DDL a mao. O primeiro passou a descrever o que
  semeia hoje (`prisma/seed-*.mjs`, e quais rodam no deploy); o segundo ganhou
  aviso de roteiro JA EXECUTADO, como o `docs/09` ja tinha.

- O que restou citando a pasta e historia declarada: `deploy.sh` e o RUNBOOK
  dizem "a versao anterior era inteiramente MariaDB, com seeds em...", e os
  documentos datados tem banner. Historia nao vira mentira quando o arquivo sai.

- Guardas de `src/config/`: 67 testes, verdes. Os dois schemas validam. Lint: 0
  erros, 207 avisos (no teto). `tsc --noEmit` limpo.

### v6.8.37 (2026-08-30) - A sincronizacao que falhava calada, e o webhook que estava desligado

Tres defeitos achados MEDINDO producao no dia do aceite, e nenhum deles tinha
sintoma: os tres se pareciam com "esta tudo bem".

**1. A PLATAFORMA RECUSAVA A CREDENCIAL HA 42 HORAS, E TODO ALARME ESTAVA VERDE**

- `sync-posicoes` falhava a cada 2 minutos com **HTTP 401** desde 28/08 as 16:32.
  Ultima posicao gravada: aquele instante. **O mapa do RASTOR passou dois dias
  mostrando sexta-feira** — numa empresa de rastreamento, e no dia em que a regua
  ia mandar "ultimo aviso antes da suspensao do rastreamento" para 52 clientes.

- **O que escondeu foi o `sync-cadastros`.** Ele rodou, levou 32 segundos e
  relatou `0 clientes, 0 veiculos, 0 falhas` — **`etapas_com_falha: 0`**. A causa
  em `sync.cadastros.ts`:

      const grupos = await listar(() => traccar.getGroups())
      if (grupos) { await etapa('clientes', ...) }   // 401 -> null -> pulado

  `listar` devolvia `null` em QUALQUER falha e o chamador pulava o bloco inteiro
  **sem registrar nada**. E "a plataforma nao tem cadastro nenhum" produz
  exatamente o mesmo resultado.

- **Pior: `ultima_sync` era carimbado assim mesmo.** A verificacao CRITICA
  `sincronizacao_atrasada` mede esse carimbo — entao ela era posta por quem nao
  tinha sincronizado nada, e ficava verde **por construcao**. Alarme que nao pode
  disparar e pior que alarme que nao existe, porque parece cobertura.

- **A correcao separa RECUSA de AUSENCIA.** `listar` passou a devolver o motivo
  junto (`HTTP 401: Unauthorized`, lido do corpo por `motivoDaFalha`), a lista que
  nao veio virou FALHA registrada, e `ultima_sync` so avanca quando alguma etapa
  chegou ao fim. Rodada PARCIAL continua carimbando: a plataforma pode nao expor
  geocerca, e exigir as quatro faria o alarme tocar para quem esta bem.

- `sync.cadastros.ts` **nao tinha teste nenhum** — o caminho que falhou em
  silencio nunca teve cobertura. Sao 4 agora; com o defeito replantado, 3
  reprovam. O quarto e o que impede alarme falso: lista VAZIA legitima nao e
  acusada, e por isso ele continua passando com o defeito de volta.

**2. O WEBHOOK DO ASAAS ESTAVA DESLIGADO, E O PAGAMENTO NUNCA CHEGARIA**

- Perguntado a API do proprio Asaas, em vez de deduzido:
  `enabled: false, interrupted: true`. O endereco estava certo e o endpoint
  respondia 200 — o Asaas e que tinha desistido de entregar em algum momento e
  ficado desligado desde entao.

- **O efeito e o pior possivel numa cobranca:** o cliente paga, o RASTOR nao fica
  sabendo, a fatura segue pendente para sempre e a regua continua perseguindo
  quem ja pagou. Nada quebra em lugar nenhum.

- A vistoria de 28/08 dava o webhook como "protecao provada, falta o caminho
  feliz" — a protecao foi exercitada mandando um POST ao endpoint, **o que nao
  prova que o Asaas esta configurado para chamar**. Testar o endereco nao testa
  o remetente.

- Religado e **exercitado de ponta a ponta**, com autorizacao do dono, sobre a
  cobranca de teste de R$ 5,00: `receiveInCash` no Asaas -> notificacao entregue
  pelos servidores deles (`User-Agent: Asaas_Prod/3.0`, IP 54.94.183.101) ->
  RASTOR consultou, confirmou, deu baixa e gravou o pagamento. Depois
  `undoReceivedInCash`, e a fatura voltou a pendente pelo evento
  `PAYMENT_RECEIVED_IN_CASH_UNDONE`. Nenhum dinheiro se moveu.

**3. A DATA DO PAGAMENTO ERA JOGADA FORA, E ISSO MUDA O MES DA RECEITA**

- `conferirNoGateway` devolvia **`pagoEm: null` fixo**: consultava o gateway, que
  informa a data, e descartava. Quem gravava caia no `new Date()` do momento.

- Enquanto o webhook chega na hora, quase nao aparece. O caminho que expoe e o
  outro: **`conferir-cobrancas` roda todo dia as 07:00 justamente para recuperar
  notificacao PERDIDA**, e ali o pagamento pode ter acontecido dias antes.
  Registrado com a data de hoje, ele entra na competencia errada.

- `CobrancaNoGateway` nem tinha campo para isso. Entrou `pagoEm`, **obrigatorio e
  nao opcional de proposito**: gateway novo que esqueca de preencher nao compila,
  em vez de datar tudo como hoje em silencio. O compilador apontou SETE pontos de
  construcao, tres a mais do que eu tinha achado lendo. Os quatro gateways
  `exercitado: false` declaram `null` **com o motivo escrito** — inventar o nome
  do campo a partir da documentacao produziria data errada, que e pior que data
  nenhuma.

- **E `invoices.data_pagamento` nunca era gravado pelo caminho do gateway.** A
  coluna existia; o update so mexia em `status`. A fatura ficava "paga" sem dizer
  quando. Agora acompanha o status nos DOIS sentidos.

- **O estorno deixava o pagamento de pe** — visto ao exercitar o desfazimento:
  a fatura voltava a `pendente` e a linha de `payments` continuava
  `confirmado`. O fluxo de caixa nao mente por isso (ele soma `invoices`), mas o
  portal do cliente e a ficha da fatura leem `payments`: o cliente veria "pago"
  numa cobranca que o gateway desfez.

**O WEBHOOK DESLIGADO GANHOU VIGIA — O DEFEITO NAO SE REPETE CALADO**

- Religar o webhook consertou o dia; nao impedia o proximo. **Nao havia
  verificacao nenhuma** para "o gateway parou de nos avisar", e o estado nao
  produz erro em lugar nenhum — nao produz nem requisicao. O silencio E o
  defeito.

- `estadoDoWebhook()` entrou no contrato da porta e o Asaas o implementa
  consultando `GET /webhooks`. **As DUAS bandeiras contam**: `enabled` (alguem
  ligou) e `interrupted` (o Asaas desistiu apos falhas). Ler so a primeira
  deixaria passar o caso em que o gateway desiste sozinho — o estado achado
  tinha as duas erradas, mas poderia ter so a segunda. Nenhum webhook
  cadastrado tambem e mudo.

- **`conferir-webhook-de-cobranca.ts` separa TRES coisas que se parecem**:
  ativo, desligado (acusa) e **nao verificavel** (nao acusa e nao absolve).
  Somar o terceiro ao primeiro repetiria, na cobranca, exatamente o defeito
  que este mesmo dia corrigiu na sincronizacao. Os quatro gateways nao
  exercitados caem em "nao verificavel" e ha teste cobrando que eles NAO
  contem como ativos.

- **Uma consulta por dia**, no desenho de `conferir-email.ts` — o vigia acorda
  a cada 10 min, e perguntar ali seriam 144 chamadas diarias a um gateway de
  pagamento para responder algo que muda por acao humana. Com rodada
  compartilhada: a rota de saude e o vigia chamam a mesma funcao, e sem isso
  as duas passariam pela guarda de 24h ao mesmo tempo. O ESLint pegou essa
  corrida, como ja tinha pego a de `conferir-email` na v6.8.5.

- `webhook_de_cobranca_mudo` e **critico**, na familia de
  `bloqueio_travado_pela_metade`: e um estado que MENTE. A empresa acredita que
  a baixa acontece sozinha, o cliente paga, e a regua continua cobrando quem ja
  pagou.

- **E a fila de sandbox foi desarmada**: 52 mensagens de NPS geradas no teste
  de 28/08 nas empresas 1 e 5 estavam `pendente` desde entao — elas nao saiam
  porque essas empresas nao tem WhatsApp, e teriam disparado contra cliente no
  dia em que alguem configurasse. Canceladas com o motivo na linha.

**O ERRO QUE EU COMETI NO CAMINHO, E QUE CUSTOU DADO DE PRODUCAO**

- **Rodei a suite de testes contra o banco de PRODUCAO, duas vezes.** O `.env`
  local apontava para a producao por um tunel SSH e eu presumi que fosse um
  banco de desenvolvimento. A suite zerou `dunning_steps` (24 passos) e
  `plan_vehicle` (501 linhas, 393 delas o preco por placa da empresa 2).

- **O sintoma apareceu como outra coisa:** a regua rodou as 09:00 e relatou
  `avaliadas: 0, passos: 0`, contra 96 que a simulacao previa uma hora antes.
  Sem os passos, ela nao tinha o que executar.

- Restaurado do backup automatico das 03:15, anterior ao estrago, extraindo
  **so as duas tabelas** — nada foi regerado. Conferido depois: os tres passos
  de bloqueio voltaram com `ativo=0` (a suspensao continua desarmada) e as 393
  placas somam os mesmos R$ 22.060,70/mes.

- **A licao operacional:** conferir o DESTINO antes de rodar, e nao depois de
  estranhar o resultado. E `.gitignore` passou a cobrir `.env.*` — o
  `.env.bak-producao` que criei no meio disso, com a senha do banco, apareceu
  no `git status` pronto para ser commitado.

- Lint: 0 erros, 207 avisos (no teto, com `sincronizarCadastros` dividida em
  vez de o teto subir). Testes dos modulos tocados, contra banco isolado:
  sync 13 arquivos/178 testes, webhooks+cobranca 133, config 62 — todos verdes,
  e as tres guardas novas exercitadas contra o defeito replantado.

### v6.8.36 (2026-08-28) - O sistema comeca a faturar, e a regua cobra sem cortar

O check-list da vistoria FECHOU. O RASTOR emitiu as primeiras faturas da historia
dele e a regua de cobranca esta ligada.

- **96 faturas, R$ 19.131,41**, vencimento 10/08 — nascidas com 18 dias de atraso,
  por decisao expressa do dono depois de eu apresentar o efeito e ele reafirmar
  ("liga mesmo assim, pode sair vencido"). O preco de nao esperar 1o/09 era
  conhecido e foi aceito.

- **A regua ligada, e o passo de BLOQUEIO desligado** — tambem decisao dele, sobre
  um numero que so apareceu ao medir. A regua casa o offset EXATO com os dias de
  atraso e nao dispara retroativamente: com as faturas a 18 dias, os passos D+1,
  D+5, D+10 e D+15 nunca sairiam, e o cliente receberia como PRIMEIRA mensagem o
  "ultimo aviso antes da suspensao" (D+20, em 30/08). Cinco dias depois o corte
  alcancaria **382 veiculos**, e de verdade: `TRACKING_SOMENTE_LEITURA=false` desde
  a v6.8.30. Com o passo desligado, a regua cobra e nunca suspende.

- **Reexecutar `seed-regua.mjs` nao religa o passo**: `ativo` fica de fora do
  `update` desde a v6.8.7, exatamente para que ligar ou desligar seja uma decisao
  humana que um script nao desfaz pelas costas. Conferido no codigo antes de
  afirmar.

**OS DOIS DEFEITOS QUE O ENSAIO PEGOU ANTES DE LIGAR**

      antes:  92 faturas   R$ 44.861,11
      depois: 96 faturas   R$ 19.131,41

- **Cinco clientes anuais eram 62% do faturamento, e QUATRO nao faturavam nada** —
  placa no ar, servico prestado, fatura nenhuma. Cliente anual nao usa plano por
  placa (recusa deliberada em `ehAnual`), entao o preco por placa nao os alcancava
  nem depois de as 393 terem sido precificadas.

- **O campo de fallback era uma bomba.** Converter so a periodicidade deixaria
  `valor_mensal = 28000` num campo que passa a significar POR MES: bastava UMA
  placa perder o plano para sair R$ 28.000 numa fatura mensal, todo mes, sem nada
  quebrar. Zerado para quem tem 100% das placas com plano.

- **E ensaiar o proprio delta mudou o delta.** Rodado numa transacao com ROLLBACK
  contra os dados reais, ele alcancava DEZ clientes, e nao so a prefeitura que eu
  tinha em mente. Zerar sem registrar apagaria o que foi NEGOCIADO com cada um, que
  ninguem reconstroi depois: o valor antigo passou a ir para `client_notes` antes,
  onde quem negocia vai olhar.

**O ESTADO EM QUE O SISTEMA FICOU**

      placas com preco    0  ->  393 (R$ 22.060,70/mes)
      reajuste            0 propostas, 168 impedidas  ->  168 propostas
      faturamento         nunca executou  ->  96 faturas (R$ 19.131,41)
      rede de vendas      zero em tudo  ->  3 vendedores, 3 tecnicos, 3 pontos

- Suite: 120 arquivos, 1605 testes, verde. Lint: 0 erros, 207 avisos.
### v6.8.35 (2026-08-28) - O escopo fecha, e o ensaio pega o que faltava para faturar

Os quatro itens que sobravam nao eram codigo: eram decisao comercial. A trava se
dissolveu quando o dono esclareceu que **as 403 placas vieram de uma sincronizacao
feita para teste** — nao havia decisao real a tomar, e esperar por uma mantinha
faturamento, comissao e reajuste todos sem dado nenhum.

- **Preco por placa (item 2), simulado por escala de frota** — como o setor
  precifica. As faixas saem da distribuicao REAL, medida antes de escolher: faixa
  que nao pega ninguem nao testa nada. **393 placas, R$ 22.060,70/mes.** As 10 sem
  cliente ficaram de fora COM MOTIVO — plano e o preco acordado com alguem.

- **A equipe (item 6), simulada**: 3 vendedores (5%, 6%, 7%), 3 tecnicos e 3 pontos.
  Nomes inventados de proposito, e isso esta dito no proprio script.

- **O efeito medido:** o reajuste saiu de **recusar todas as 168 placas vencidas**
  para propor as 168 — R$ 9.418,20 -> R$ 9.866,22.

**UM LIMITE DO ITEM 10 QUE SO O DADO REAL MOSTROU**

- Com o preco no lugar, **107 das 168 continuavam impedidas** — todas por falta de
  mes de IPCA anterior a fev/2025. Os 18 meses que o worker importa bastam para o
  REGIME PERMANENTE (a janela sao 12) e nao para o PASSIVO: placa ativada ha tres
  anos e nunca reajustada tem aniversario vencido la atras.

- Corrigido em codigo, senao toda instalacao nova sofreria o mesmo: **serie com
  menos de 24 meses pede 48 em vez de 18**, e a carga larga acontece so enquanto a
  serie for curta. Os testes afirmam sobre a INTENCAO (quantos meses foram
  PEDIDOS), e nao sobre quantos vieram — o segundo numero quem decide e o IBGE.

**O ENSAIO DO FATURAMENTO PEGOU DOIS DEFEITOS, E NENHUM APARECERIA SEM ELE**

      antes:  92 faturas   R$ 44.861,11
      depois: 96 faturas   R$ 19.131,41

- **Cinco clientes anuais respondiam por 62% do faturamento**, e QUATRO deles saiam
  **sem cobranca nenhuma** — placa no ar, servico prestado, fatura nenhuma. A causa:
  cliente anual NAO usa plano por placa (recusa deliberada em `ehAnual`, porque
  virar preco anual exigiria saber se e x12 e com qual desconto). **O preco por
  placa nao os alcancava** nem depois de as 393 terem sido precificadas.

- **E o campo de fallback era uma bomba.** Trocar so a periodicidade deixaria
  `valor_mensal = 28000` num campo que passa a significar POR MES: bastava UMA placa
  perder o plano para sair R$ 28.000 numa fatura mensal, todo mes, sem nada quebrar.
  Zerado para quem tem 100% das placas com plano — ali ele e morto e perigoso ao
  mesmo tempo.

- **O valor antigo nao se perdeu.** O ensaio (transacao com ROLLBACK contra os dados
  reais) mostrou que a condicao alcanca DEZ clientes, e nao so a prefeitura. Zerar
  sem registrar apagaria o que foi NEGOCIADO, que ninguem reconstroi depois: o valor
  vai antes para `client_notes`, que ja aparece na ficha do cliente.

**O DEFEITO DE ORDEM, QUE VALE ALEM DOS SCRIPTS**

- A primeira versao do `fluxo-simulado.mjs` concluia as OS e so entao precificava.
  As 24 placas ativaram e **nenhuma comissao nasceu** — `comissionarAtivacao` le o
  preco em `plan_vehicle` no momento da conclusao. O proprio codigo ja dizia onde
  isso mora: o comentario de `plan_id` chama o plano da placa de "etapa 1 do fluxo
  (cliente e venda)". **Quem precificar depois paga o vendedor por nada**, e so
  descobre no fechamento do mes.

**OS SCRIPTS**

- `base-simulada.mjs` (empresa 1) cadastra estoque; `fluxo-simulado.mjs` percorre a
  operacao; `simular-empresa.mjs` faz planos, equipe e preco em qualquer empresa.
  Todos falam com a API **por HTTP**: escrever direto no banco pularia validacao,
  escopo de empresa e normalizacao, e nao provaria nada — o que se testa aqui e a
  PORTA. Idempotentes, sem `Math.random` e sem `new Date()`.

**O QUE FICOU, E POR QUE NAO FOI LIGADO**

- O dono AUTORIZOU ("ligar faturamento liga regua") e nada foi ligado no dia:
  **nenhuma trava do worker impede fatura com vencimento no passado**, entao a
  rodada das 06:00 seguinte emitiria as 96 com vencimento 10/08 — vencidas ha 18
  dias. E o motivo exato da trava de 1o/09, que o proprio dono fixou. A autorizacao
  e a medicao ficaram registradas no `.env` da VPS.

- Suite: 120 arquivos, 1605 testes, verde. Lint: 0 erros, 207 avisos.
### v6.8.34 (2026-08-28) - A tela do reajuste nunca funcionou, e foi o print que contou

Achado ao ir tirar o print do item 10: a tela responde **"Empresa nao
identificada"** para um admin autenticado.

- **`reajuste.routes.ts` lia `req.tenantId`. A propriedade NAO EXISTE** — quem
  `requireAuth` preenche e `req.auth.tenantId`, e e de la que os outros 47
  modulos leem. Era o UNICO lugar do sistema com o nome errado.

- **O efeito e total**: as cinco rotas do modulo respondiam 403 para TODO MUNDO.
  A tela nunca mostrou uma linha desde que foi publicada, em 27/08 (v6.8.23). E
  horas antes eu tinha alimentado a serie do IPCA para "destravar" um modulo que
  ninguem conseguia abrir.

- **O TYPESCRIPT FOI CALADO A MAO, nos dois lugares que precisariam ser
  calados.** O parametro era um tipo estrutural inventado ali
  (`{ tenantId?: number }`) e OPCIONAL, entao ler a propriedade inexistente
  compila; e cada uma das quatro chamadas vinha com `tid(req as never)`, que
  desliga a verificacao no ponto exato onde ela acusaria. Nao foi o compilador
  que falhou.

- **OS TESTES PROVAVAM A REGRA E NUNCA A PORTA.** `reajuste.test.ts` chama
  `preverReajuste()` direto, e o cabecalho dele se orgulha de rodar contra o
  banco de verdade — roda, e pula a camada HTTP inteira. **17 testes verdes
  sobre um modulo que ninguem conseguia abrir.**

- **Duas guardas, as duas exercitadas.** `reajuste.rotas.test.ts` afirma que a
  empresa da sessao foi RECONHECIDA (e nao sobre o conteudo, que a suite de
  regra ja cobre) e que sem token continua 401 — a correcao nao podia ter aberto
  o modulo. `config/empresa-da-sessao.test.ts` varre todos os `.routes.ts` e
  reprova quem ler `req.tenantId`; ela afirma sobre a COLHEITA antes do
  resultado (conta os arquivos e exige o do defeito entre eles), porque guarda
  que varre zero arquivo tem o mesmo verde de guarda satisfeita — o que ja
  aconteceu quatro vezes aqui. Com o defeito replantado, tres testes reprovam.

- A licao, que vale alem desta funcao: **testar a regra nao testa a porta.** O
  que o usuario abre e a rota. E foi o habito de fotografar a entrega que
  encostou nela.

- Suite: 120 arquivos, 1603 testes, verde. Lint: 0 erros, 206 avisos.
### v6.8.33 (2026-08-28) - A serie do IPCA passa a chegar sozinha, e um numero errado seria invisivel

Item 10 do plano. Ele pedia DADO — `indices_economicos` nasceu vazia na v6.8.23 e,
sem os doze meses da janela, TODA placa cai em "impedidas". O modulo de reajuste
estava pronto e nao reajustava ninguem.

- **Digitar doze linhas resolveria HOJE e criaria uma obrigacao mensal para
  sempre.** E o mes esquecido nao da erro: ele bloqueia o reajuste de todo mundo,
  em silencio, ate alguem investigar por que ninguem foi reajustado. Tarefa
  recorrente que nao avisa quando falha e uma tarefa que vai falhar. Por isso o
  item virou codigo.

- **`ipca-do-ibge.ts` le a fonte oficial**: SIDRA/IBGE, agregado 1737, variavel 63
  — "IPCA - Variacao mensal", em %. API publica, sem credencial. Alcance conferido
  de DENTRO do container de producao antes de escrever qualquer linha.

- **A procedencia fica gravada em `fonte`.** Numa disputa sobre quanto o cliente
  passou a pagar, a resposta e "porque o IBGE publicou este numero para este mes",
  e nao "porque alguem digitou". A coluna ja existia — o desenho da v6.8.23 previa
  isto e nada preenchia.

- **O DEFEITO QUE CUSTARIA DINHEIRO E INVISIVEL: `"..."` virando 0%.** E assim que
  o SIDRA marca o mes ainda nao divulgado, e `"-"` o mes sem informacao. Leitura
  ingenua (`parseFloat`, `|| 0`) devolve **zero**, que e um numero perfeitamente
  plausivel para inflacao mensal. Gravado, ele nao aparece como erro em lugar
  nenhum: so faz o acumulado sair menor que a inflacao real e o cliente ser
  reajustado a MENOS. **Errado a favor de quem paga continua sendo errado — e
  ninguem reclama de cobranca baixa, entao ninguem descobriria.** Sem numero, a
  linha nao entra. Exercitado: com a leitura ingenua plantada, o teste reprova.

- **Mes NEGATIVO entra.** Deflacao existe e ja apareceu em serie recente. Um filtro
  que exigisse numero positivo descartaria o mes negativo e o acumulado sairia
  MAIOR que a inflacao real — desta vez contra o cliente.

- **Idempotente porque PRECISA ser: o IBGE revisa numero ja divulgado.** O upsert
  de `(indice, competencia)` atualiza em vez de recusar. O passado nao se mexe:
  `reajustes` guarda o acumulado que foi usado no dia, entao quem ja foi reajustado
  nao e recalculado por revisao.

- **Grava em LOTE, numa transacao.** Nao e so economia de ida ao banco: ou os 18
  meses entram ou nenhum entra, em vez de deixar a tabela num estado que ninguem
  pediu.

- **Janela de 18 meses para uma serie de 12.** Assim a rodada que falhou no mes
  passado se conserta sozinha na proxima, sem ninguem precisar notar.

- **O worker `ipca` nasce LIGADO, as 08:00**, pela regra do agendador. Ele so LE
  uma API publica e alimenta uma tabela de REFERENCIA — **nao muda o que ninguem
  paga**: quem aplica continua sendo uma pessoa, placa a placa, na tela de
  reajuste. E a ausencia dele nao e neutra, que e o criterio de `sync-posicoes`:
  serie vazia nao produz erro, produz um reajuste que recusa todo mundo. Uma vez
  por dia porque a serie e MENSAL; falha de rede **lanca** para o registro de
  execucoes, senao um dia com o IBGE fora ficaria marcado verde.

- **O teste vai a rede DE VERDADE.** Um `fetch` falso provaria que o TypeScript
  compila, e nao que o formato da resposta e o que este codigo espera — que e
  exatamente a coisa que muda sem avisar. IBGE fora avisa e nao reprova:
  indisponibilidade de terceiro nao e defeito nosso, e um vermelho por isso
  ensinaria a ignorar a suite. Ele confere tambem que a variacao e MENSAL (|v| < 5%):
  se um dia a variavel 63 for trocada pela acumulada no ano, reprova ANTES de o
  numero virar reajuste.

- **A SUITE DE REAJUSTE DISPUTAVA A SERIE DE PRODUCAO, e so agora deu para ver.**
  `reajuste.test.ts` inventa 13 meses de 0,50% para provar que o acumulo e composto
  (6,1678%, e nao 6%) — e guardava isso sob o nome `ipca`. Funcionava por ACIDENTE,
  porque nada mais escrevia na tabela. Com o importador, os dois passariam a
  disputar as MESMAS competencias: quem gravasse por ultimo decidiria o acumulado,
  e o teste passaria a medir a inflacao de verdade em vez da conta que ele existe
  para conferir — aprovando ou reprovando conforme a ordem da suite. E o defeito da
  v6.8.13 outra vez, noutro recurso. A suite ganhou indice PROPRIO, derivado da
  marca, para duas rodadas simultaneas tambem nao se cruzarem.

- **E a suite achou um defeito da entrega de horas antes.** A guarda de
  portabilidade reprovou o `User-Agent` do Asaas, acrescentado na v6.8.31 com o
  dominio escrito no codigo: numa segunda instalacao o RASTOR se apresentaria ao
  gateway como o painel da PRIMEIRA empresa. E identificacao, e nao roteamento —
  mas identificacao errada e pior que nenhuma, e o suporte do Asaas usa esse campo
  para achar de onde veio a chamada. Passou a sair de `APP_URL`.

- Serie de 18 meses importada em producao; a janela de 12 meses fecha.

### v6.8.32 (2026-08-28) - O aviso prometia cinco dias, e a suspensao era em dez

Item 4 do plano pede "ler os sete textos e liga-la". Lidos, DOIS tinham defeito — e
nenhum dos dois apareceria em teste de codigo, porque texto que mente compila.

- **O aviso de D+15 dizia "sera suspenso em 5 dias", e o bloqueio esta em D+25.**
  Sao DEZ. O comentario daquele passo diz, com todas as letras, "o aviso diz o que
  vai acontecer E quando": a intencao estava certa e o numero, errado —
  provavelmente o bloqueio era D+20 quando o texto foi escrito, e mudou depois sem
  ninguem reler a mensagem.

- **O estrago e de CONFIANCA, e nao de calculo.** O cliente que conta os dias
  descobre que o aviso nao valia, e passa a tratar os proximos igual — inclusive o
  ultimo, que e o que ainda da tempo de evitar a suspensao.

- **O prazo virou conta, e nao numero digitado**: `DIA_DO_BLOQUEIO -
  DIA_DO_AVISO_FINAL`, interpolado no texto. Mudar o dia do bloqueio passa a mudar
  o aviso junto.

- **Duas mensagens prometiam PIX.** Medido no mesmo dia, na conta recem-configurada:
  o Asaas RECUSA PIX ate a conta ser aprovada. O cliente receberia a promessa e nao
  acharia PIX no link. E o problema e maior que o momento: o meio depende do
  gateway daquela empresa, e o RASTOR fala com cinco. Texto que nomeia o meio so
  esta certo por coincidencia — `{link}` leva a fatura, que mostra o que existe.

- **Duas guardas novas**, sobre a fonte do seed e nao sobre uma copia dos textos:
  o prazo avisado bate com o dia da suspensao, e nenhuma mensagem nomeia meio de
  pagamento. Exercitadas: com cada defeito replantado, reprovam.

- A regua continua **desligada** (`dunning_rules.ativo = 0`) — liga-la segue sendo
  decisao do dono. O que mudou e que, no dia em que ligar, os textos estao certos.

### v6.8.31 (2026-08-28) - A primeira cobranca da historia do sistema

O item "Meio de pagamento — nenhum gateway configurado" parecia depender so de
alguem contratar. Foram precisas TRES correcoes de codigo, e cada uma so
apareceu porque uma credencial real foi cadastrada e uma cobranca real emitida.

**1. O SEGREDO CIFRADO NAO CABIA NA COLUNA**

- O dono tentou salvar a chave do Asaas **oito vezes**. As oito responderam
  HTTP 500 com "Estamos passando por uma instabilidade", e do lado dele parecia
  que o valor salvava e sumia — so dava para sair do modal pelo Cancelar.

- A excecao real: `The provided value for the column is too long`. A chave tem
  ~178 caracteres e, cifrada (AES-256-CBC + `ENC:` + base64), vira **284**.
  `tenants.integ_billing_token` era `VARCHAR(255)`.

- **Nenhuma chave Asaas jamais coube.** E como essa e a unica coluna com TELA
  para configurar gateway, nenhuma empresa poderia usar o Asaas — nunca. O item
  da vistoria dizia "ninguem contratou"; a causa era o sistema ser
  **fisicamente incapaz de guardar a credencial**.

- 255 era um limite pensado para o valor EM CLARO; quando a coluna passou a
  guardar o cifrado, o limite perdeu relacao com o conteudo.
  `tenant_integrations` — a tabela nova, para o mesmo dado — ja usava TEXT.
  As SETE colunas cifradas foram alinhadas, e nao so a que quebrou.

- **E o erro passou a falar.** Nao havia tratamento para `P2000`; agora e 422
  explicando que valor cifrado ocupa ~35% a mais que o digitado. O Prisma NAO
  informa a coluna (a mensagem dele diz "Column: (not available)"), entao a
  frase nao promete um nome que nao tem.

**2. A TELA MOSTRAVA O SEGREDO SALVO COMO CAMPO VAZIO**

- Depois de caber, a chave gravou — e ao reabrir o campo aparecia VAZIO. A
  leitura natural era "nao salvou".

- Estava salvo. `prepararParaEdicao` nunca devolve segredo ao navegador e manda
  `<campo>_definido: true` no lugar. **A tela ignorava o sinal.**

- A causa era duplicacao: **cinco copias** do mesmo bloco de renderizacao, e o
  tratamento existia em UMA (a senha da plataforma, com "Gravada — digite para
  trocar"). As cinco viraram `CampoDaEmpresa`.

- **E segredo passou a ser campo `password`.** A chave aparecia em texto puro
  na tela — foi assim que uma chave de PRODUCAO acabou num print durante este
  proprio trabalho.

**3. O ASAAS EXIGE `User-Agent`, E O ADAPTADOR NUNCA MANDOU**

- Primeira emissao real: *"E obrigatorio preencher User-Agent no cabecalho"*.
  O adaptador do Asaas e o mais antigo do projeto e estava marcado
  `exercitado: false` desde 25/08 justamente porque nunca tinha falado com a
  API. **E o tipo de defeito que so o uso encontra — e o motivo de aquele campo
  existir.**

- Os outros quatro gateways tambem nao mandam, mas nenhum jamais falou com a
  API respectiva: fica registrado em vez de corrigido por simetria.

**O QUE FICOU PROVADO, NOS DOIS LADOS**

      RASTOR                        ASAAS
      fatura 2, R$ 5,00       ->    cus_000196777914  ALFREDO GOMES
      provider = asaas              pay_wl7y5oy7ies1ihmm  PENDING  31/08
      provider_id gravado
      linha digitavel gravada

  O RASTOR CRIOU o cliente na conta do Asaas (que tinha zero), criou a
  cobranca, guardou o id do provedor e a linha digitavel.

**O QUE AINDA NAO FOI EXERCITADO**

- **O webhook.** So dispara quando o boleto for pago; ate la a fatura fica
  `pendente` e `exercitado` do Asaas segue `false` — passa a `true` depois de
  UMA baixa de verdade, e nao antes.

- **O PIX.** Recusado com "sua conta precisa estar aprovada". Perguntado a
  propria API em vez de deduzido:

      commercialInfo   APPROVED
      bankAccountInfo  PENDING     <- falta a conta bancaria
      documentation    PENDING     <- faltam os documentos
      chaves PIX: 0

  Nada a fazer no codigo: o adaptador ja declara `pix: true` e sabe buscar o
  copia-e-cola e o QR Code. `emitir` devolveu `pix_copia_cola: null` porque a
  CONTA recusou o meio.

- Boleto tem minimo de R$ 5,00 no Asaas, e por isso o teste saiu por 5 e nao
  por 1 — decisao do dono, registrada aqui porque e dinheiro dele.


### v6.8.30 (2026-08-28) - O bloqueio destravado, e a meia-chave que passa a gritar

Item da vistoria: "travado duas vezes: passo de bloqueio `ativo=0` **e**
`TRACKING_SOMENTE_LEITURA=true`. Com a trava ligada, todo bloqueio grava
`plataforma_somente_leitura` e nada acontece na plataforma."

- **Eram TRES travas, e nao duas.** Alem das duas do enunciado, a propria regua
  estava com `ativo=0` — desarmada de proposito na v6.8.12. Ela e a que impede
  o worker de chegar ao passo, e por isso continua desligada: liga-la e o item
  4 do plano, com os sete textos para o dono ler antes.

- **As duas chaves foram ligadas, nesta ordem: escrita primeiro, passo depois.**
  A ordem inversa criaria, mesmo que por segundos, exatamente o estado que a
  verificacao abaixo existe para acusar.

- **O que muda:** o mecanismo deixou de ser inerte. Nada dispara hoje (zero
  faturas vencidas, regua parada), mas quando o faturamento comecar o bloqueio
  vai ACONTECER na plataforma em vez de ser gravado e ignorado.

**A VERIFICACAO `bloqueio_travado_pela_metade`**

- **O estado que ela acusa e o que MENTE.** Passo de bloqueio ativo numa regua
  ativa, com `TRACKING_SOMENTE_LEITURA` ligada: a regua roda, o passo executa,
  `dunning_executions` grava a linha, a tela mostra a execucao — **e na
  plataforma nao acontece nada**. A empresa acredita que suspendeu quem nao
  paga, e a pessoa segue com o rastreamento inteiro. Nao ha erro em lugar
  nenhum: `dunning.bloqueio` conta `travado` e devolve
  `plataforma_somente_leitura`, que de proposito NAO conta como falha — a
  recusa e deliberada, e soma-la a `fail` mandaria procurar defeito numa
  integracao boa.

- **So um sentido.** Escrita liberada com o passo desligado nao e acusado: sem
  o passo, nenhum bloqueio e tentado e nao ha ilusao de que algo aconteceu. A
  verificacao e para o estado que mente, e nao para todo estado incompleto —
  alarme que nao corresponde a risco e o que ensina a ignorar os outros dez.

- **Regua desligada tambem nao conta**, pelo mesmo motivo: o worker nem chega
  ao passo.

- **`critico`, e nao aviso.** Aqui nao ha prazo correndo; ha uma crenca falsa.

- **A mensagem diz as DUAS saidas** — desligar o passo na tela, ou trocar o
  `.env` e recriar a api — porque quem recebe o alerta precisa poder agir, e as
  duas chaves andam juntas.

- **Ela nasce em ZERO** e existe para o dia em que um deploy, um `.env`
  restaurado de backup ou alguem na tela devolver UMA das chaves. Sem ela, o
  sistema voltaria a fingir que suspende e ninguem ficaria sabendo, porque nada
  quebra.

**E A GUARDA NASCEU CEGA — QUARTA VEZ NESTE PROJETO**

- A primeira versao lia `env.TRACKING_SOMENTE_LEITURA` dentro da propria
  contagem. Como o padrao da variavel e `false`, **a suite roda com a trava
  DESLIGADA** — e o caso principal saia por um `return` logo no comeco. Cinco
  testes verdes, e o unico que importava nunca executou.

- Mesma cegueira do byte 0x08 (v6.6.3), do filtro por prefixo de rota (v6.8.6)
  e do item de menu (v6.8.5): sintoma de teste cego e identico ao de teste
  satisfeito. A trava passou a chegar por PARAMETRO
  (`contarBloqueioTravadoPelaMetade`), e os dois lados sao exercitados sem
  depender do `.env` da maquina.

- **A consulta foi validada contra o banco REAL antes de virar codigo**, e foi
  o que pegou `s.rule_id` — a coluna se chama `dunning_rule_id`. Escrita a
  mao e so testada com fixture, ela passaria verde e devolveria erro em
  producao.

- Exercitado: removendo a condicao da trava, um teste reprova.


### v6.8.29 (2026-08-28) - Precificar a frota deixa de ser 403 formularios

Nao e um item do check-list: e a metade de CODIGO do item 2 do plano
("preencher preco dos 86 clientes sem valor"), que a vistoria chama de "o maior
buraco de receita do sistema".

- **Medido em producao:** 403 veiculos ativos, **ZERO** com plano; 103 clientes
  com placa ativa e so 10 com valor mensal. Enquanto `plan_vehicle` estiver
  vazia, o preco sai do cadastro do CLIENTE e a rastreabilidade da cobranca se
  perde.

- **A regra ja funcionava; aplica-la e que nao.** O preco por placa existe desde
  a v6.8.x — uma placa por vez, pela tela de Veiculos. Preencher a frota assim
  sao 403 aberturas de formulario, e **tarefa desse tamanho nao e feita**: fica
  para depois, e o faturamento continua saindo do cadastro do cliente. O que
  faltava nao era a regra, era conseguir aplica-la.

- **E trava tres coisas de uma vez**: o faturamento por placa, a comissao por
  ativacao da v6.8.26 (que hoje devolve `sem_preco_na_placa`) e o reajuste, que
  le `plan_vehicle`.

- **Filtro "Sem plano"**, seguindo o pseudo-status `incompleto` que a tela ja
  usava pelo mesmo motivo declarado la ("para quem usa, e mais um botao na
  mesma fileira"). Com `NOT EXISTS`, e nao `LEFT JOIN ... IS NULL`: a contagem
  da paginacao e as linhas usam a MESMA lista de condicoes, e a contagem nao
  faz o JOIN com `plan_vehicle` — um filtro que dependesse dele valeria so para
  as linhas, e o total discordaria da tela.

- **NAO sobrescreve por padrao.** Placa que ja tem plano e cliente com preco
  acordado; trocar em massa por descuido reprecifica quem ja e faturado, e o
  erro so apareceria na fatura seguinte — o pior lugar para descobrir. Trocar
  exige `substituir` explicito, e a resposta diz quantas mudaram.

- **Placa sem cliente nao derruba o lote.** A regra de uma placa por vez recusa
  com 422 ("plano e o preco acordado com alguem"), e esta certa la. Em LOTE,
  isso faria as **10 placas orfas** (medido) impedirem as outras 393. Elas sao
  contadas e devolvidas com o motivo.

- **Tudo ou nada**, em transacao: falhar no meio deixaria parte da frota
  precificada e parte nao, e a diferenca so apareceria no fechamento do mes.

- **A resposta diz o que ACONTECEU**, e nao "ok": quantas passaram a ter plano,
  quantas ja tinham, quantas ficaram de fora e por que. Quem manda 400 placas
  precisa saber o que sobrou — senao a operacao parece completa e o buraco
  continua, so que invisivel.

- **O modal mostra o DINHEIRO antes de aplicar** (N x valor = total por mes).
  Atribuir plano e decidir o que o cliente paga; fazer isso em 400 placas sem
  ver o total e a definicao de decidir no escuro.

- **`created_at` nao e reescrito na troca**: ele marca quando a venda daquela
  placa aconteceu, e mudar o plano nao muda essa data.

- Rota registrada ANTES de `/vehicles/:id`, senao o Express casaria
  "plano-em-lote" como um id — o defeito que a v6.8.22 publicou em
  `/service-orders/tipos` e que o 401 sem token escondeu na conferencia.

- **Uma varredura por caractere pegou uma ligadura tipografica** (`fi`, U+FB01)
  que eu tinha escrito num nome de teste. E o mesmo tipo de caractere invisivel
  que ja cegou guarda neste projeto tres vezes; desta vez foi so um rotulo, mas
  o habito de varrer e o que faz a diferenca entre as duas coisas.


### v6.8.28 (2026-08-28) - O que a empresa mandou passa a ficar registrado

Item da vistoria: "nunca exercitado pelo sistema — `whatsapp_history` esta em
zero. A credencial do ZapMax funciona, mas nenhuma mensagem passou pela fila."

A leitura facil era "falta usar". Medindo o codigo, a tabela vazia era o
sintoma de **tres defeitos encadeados**, e nenhum deles se resolveria mandando
uma mensagem.

- **1. O worker de saida NUNCA escrevia no historico.** A tabela era escrita so
  pelo bot (`bot.routes.ts`), e so com `direcao = 'recebida'`. **Nada, em lugar
  nenhum, gravava mensagem ENVIADA.** Com a fila rodando meses, ela continuaria
  em zero para o lado que a empresa fala.

- **2. A retencao apagava a FILA e nao o historico.** `retencao-de-dados`
  deletava `whatsapp_queue` e `sms_queue` sob `retencao_mensagens_dias` e nao
  tocava em `whatsapp_history`. Como a fila era o UNICO registro do que saiu,
  passada a janela **nao sobrava registro nenhum** do que a empresa disse ao
  cliente. E o historico, que deveria ser o registro permanente, era guardado
  para sempre — o oposto do prazo que o proprio catalogo declara ("180 dias,
  igual a fila").

- **3. O catalogo da LGPD nomeava a coluna errada.** `campos: ['numero',
  'texto']`, e o corpo sempre foi para `mensagem` — nas duas direcoes. A coluna
  `texto` EXISTE na tabela, e por isso a guarda que so confere existencia
  passava; mas e nula em toda linha. **O titular pediria o dossie e receberia o
  registro do que lhe foi dito em branco.**

- **A traducao acontece num lugar so.** A fila guarda o corpo em `texto` e o
  historico em `mensagem` — duas tabelas com vocabulario diferente. O
  mapeamento fica no worker, para quem monta o dossie nao precisar conhecer as
  duas.

- **Falha ao gravar o historico NAO derruba o envio.** A mensagem ja foi
  entregue ao provedor quando o registro acontece; deixar isso reverter faria a
  fila reenviar o que o cliente ja recebeu. Mensagem duplicada e pior que
  registro faltando — vira `warn` com o id da linha.

- **Falha de ENVIO nao vira registro de envio.** So o caminho de sucesso grava,
  e ha teste para isso: um historico que registrasse tentativa como entrega
  seria pior que nenhum.

- Exercitado: sem o registro, 2 testes reprovam; com o corpo na coluna morta,
  2; com o catalogo antigo, 2; sem a retencao do historico, 1.

- **A retencao nao tinha teste nenhum** — um worker que APAGA dado pessoal, sem
  cobertura. Os dois casos novos (apaga o velho, e prazo zero nao apaga) sao os
  primeiros.


### v6.8.27 (2026-08-28) - O fechamento passa a pagar o indicador e o ponto

Item da vistoria: "payout cobre `vendedor` e `tecnico` — indicador e ponto
ficam de fora. O indicador tem recompensa propria, aplicada a mao."

- **Os dois tinham PRECO cadastrado e nenhum lugar que o somasse.**
  `installation_points.valor_por_instalacao` (quanto a oficina recebe por
  instalacao feita la) e `referrals.recompensa_valor` (quanto o cliente que
  indicou recebe) eram numeros que a tela pedia, o banco guardava e nenhum
  comportamento lia — a mesma classe dos 26 parametros orfaos de 24/08.

- **O PONTO recebe QUANTIDADE x o preco DELE**, e nao a soma do valor das
  ordens. O tecnico recebe `so.valor`, que e o que a empresa cobra do cliente;
  o que a oficina cobra pelo espaco e pela mao de obra dela e outro numero, e
  esta no cadastro dela.

- **Contam so os servicos que exigem MONTAR equipamento** (`exigeMontagem`, o
  predicado que ja existe no catalogo de tipos): instalacao e troca de
  equipamento sim; manutencao, vistoria, retirada e suporte, nao. Nao usei
  `EFEITO.NOVA` — que e o criterio de COBRANCA — porque migracao inicia a
  prestacao **sem trabalho fisico nenhum** ("apontar para a nossa plataforma o
  aparelho que ja esta no carro") e o ponto nao hospedou nada. E nao contei
  toda ordem concluida porque a coluna se chama, e e, `valor_por_INSTALACAO`.

- **O vinculo vem da COLUNA**, `installation_point_id` (v6.8.25). Ate ontem o
  unico lugar que ligava OS a ponto adivinhava pelo nome dentro do endereco —
  uma apuracao de PAGAMENTO sobre aquilo pagaria a oficina errada.

- **O INDICADOR e um CLIENTE**, e nao alguem da equipe:
  `referrals.indicador_client_id` aponta para `clients`. Entrou
  `pessoa_origem: 'clients'`, origem nova num modulo que so conhecia gente da
  folha.

- **A leitura obvia de `recompensa_aplicada` estava errada, e daria zero
  sempre.** `POST /referrals/:id/credit` grava `recompensa_valor` **e**
  `recompensa_aplicada = 1` na MESMA chamada: a marca quer dizer "o valor foi
  decidido", nao "o dinheiro saiu" — nao existe estado intermediario. Filtrar
  por "ainda nao aplicada" faria o fechamento do indicador **nascer vazio
  parecendo correto**, que e o silencio que este modulo existe para acabar. A
  soma e por DATA DE CONVERSAO. Quitar segue sendo ato humano, com
  `forma_pagamento` e comprovante — e e la que se registra se saiu em dinheiro
  ou como desconto na fatura dele.

- **O ternario virou despachante.** Com dois tipos, `tipo === 'vendedor' ? A :
  B` funcionava; com quatro, indicador e ponto cairiam na apuracao de TECNICO
  **em silencio**, e o fechamento sairia com o numero de outra pessoa — pior
  que sair vazio. Vale para a TELA tambem: ela se anunciava como "Fechamento
  mensal de tecnicos" pelo mesmo ternario, com o icone e a cor de tecnico.

- **A tela passou a dizer DE ONDE vem o numero**, por tipo. Mandar pagar sem
  saber a origem do valor e o jeito mais facil de pagar errado, e cada um dos
  quatro apura de um jeito diferente.

- **Nenhuma migracao**: `payouts.tipo` ja e `VARCHAR(20)` e o unico e
  `(tenant_id, tipo, pessoa_id, periodo)` — os tipos novos coubem sem tocar no
  banco.

- Exercitado: com o ternario de volta, 8 testes reprovam; pagando a soma do
  valor das ordens, 4; contando todo tipo de servico, 1; e filtrando por
  recompensa nao aplicada, 2.

**O TETO DE LINT ESTAVA ESTOURADO, E O COMMIT DE ONTEM DIZIA QUE NAO**

- Medido num worktree limpo do HEAD: **208 avisos** contra o teto de 207, com
  `npm run lint` FALHANDO. A v6.8.26 anunciou "0 erros, 207 avisos" e nao
  reconferiu depois das ultimas mudancas — o mesmo descuido que a v6.8.5 ja
  tinha registrado, e pela mesma causa: lint rodado no meio do trabalho e nao
  no fim.

- A causa era `comissionarAtivacao`, com 95 linhas e complexidade 12. Dividida
  em `apurar` (todas as razoes para NAO comissionar, em ordem) e o ato de
  comissionar — a mesma separacao que `ativarPelaConclusaoDaOs`/`gravarAtivacao`
  ja tem, e que a v6.8.12 aplicou a `dunning.reativacao`. **Teto respeitado sem
  subir teto**: 206 avisos.


### v6.8.26 (2026-08-27) - A comissao passa a nascer quando o servico comeca

Item 11 da vistoria: "a comissao nasce quando o cliente e cadastrado, sobre um
valor que esta migrando para a placa".

- **Cadastrar nao e comecar a prestar.** `clients.service.ts` criava a comissao
  DENTRO da transacao do cadastro, sobre `clients.valor_mensal` — pagando o
  vendedor antes de existir instalacao, antes de o servico comecar e antes de a
  empresa receber o primeiro centavo. **Negocio que nunca chegasse a ser
  instalado ficava com comissao lancada, e nada a estornava.**

- **O momento certo esta no contrato, e e o MESMO da fatura**: clausula 6.2
  ("a prestacao tem inicio com a instalacao e ativacao") e 12.2 ("a primeira
  mensalidade sera calculada pro rata die a contar da data de ativacao").
  Comissao e faturamento passam a comecar juntos — o unico jeito de a comissao
  nunca ser paga sobre receita que nao entrou.

- **Medido: a comissao de hoje NUNCA PODE ter disparado.**
  `registrarVendaEComissao` exige `clients.vendedor_id`, e em producao sao ZERO
  clientes com vendedor, ZERO vendedores, ZERO comissoes, ZERO vendas e ZERO
  linhas em `plan_vehicle`. Nao e que a regra estivesse errada: ela nunca gerou
  uma linha e nao teria como. A troca de momento nao converte dado nenhum.

- **UMA fonte para quem recebe: `service_orders.seller_id`** — o vendedor
  DESTA ordem, gravado por alguem na tela (v6.8.25). Os dois candidatos a
  reserva foram recusados, e por motivos diferentes:
  - `clients.vendedor_id` diz quem vendeu o CLIENTE, e usar aqui pagaria essa
    pessoa por uma placa ativada anos depois — a heranca silenciosa que a
    v6.8.25 ja recusou. Ela chega aqui por ESCOLHA: a tela da OS a sugere
    preenchida e editavel.
  - `plan_vehicle.vendedor_id` e **ambigua**: nenhuma tela a preenche, nenhuma
    linha a lia, e o nome sugere `users` enquanto a coerencia sugere `sellers`.
    Com zero linhas, nao ha dado que resolva — decidir no escuro poria dinheiro
    no nome de alguem por causa de uma coluna que ninguem nunca preencheu.

- **Sobre o preco da PLACA** (`plan_vehicle` -> `plans.valor`), o mesmo que a
  fatura cobra. **Consequencia esperada e dita na cara: enquanto
  `plan_vehicle` estiver vazia, nenhuma ativacao gera comissao** — sai
  `sem_preco_na_placa`. Preencher o preco por placa e o item 2 do plano, e e
  ele que destrava este.

- **A UNIDADE e a MONTAGEM, e nao a placa**, com indice unico PARCIAL
  (`repetiveis/08`). Cobre dois casos opostos: reexecutar a conclusao nao paga
  duas vezes; e cliente que cancela e volta dois anos depois **deve** pagar de
  novo, porque e venda nova com montagem nova — um unico por placa impediria, e
  o vendedor da segunda venda ficaria sem nada.

- **Troca de equipamento nao comissiona.** `HERDA` significa que a placa JA
  estava ativa e a prestacao nunca parou; pagar ali pagaria de novo por uma
  venda antiga a cada aparelho que quebrasse.

- **A VENDA continua sendo registrada no cadastro**, e a comissao nao: sao dois
  fatos diferentes. A venda ACONTECEU naquele dia; o direito ao dinheiro, nao.
  Registrado de proposito no codigo: `seller_sales` e escrita que **ninguem
  le** — nenhuma consulta, relatorio ou fechamento a consulta.

- **E o desfecho passou a ser DITO na tela.** A resposta da conclusao ja trazia
  o resultado da ativacao desde a v6.8.14, com o comentario "volta na resposta
  para a tela poder DIZER o que aconteceu" — e **nenhuma tela lia**. Quem
  concluia via "Ordem concluida" e descobriria a placa sem data (e a comissao
  que nao nasceu) no fechamento do mes. Agora a mensagem diz as duas coisas,
  inclusive quando nao aconteceram e por que.

- **Nao lanca, nunca**: a OS FOI concluida e o tecnico ja foi embora. Comissao
  que faltou se lanca na tela; OS travada para sempre, nao.

- Exercitado: devolvendo a comissao ao cadastro, um teste reprova; fazendo a
  troca comissionar, outro; removendo a conferencia de idempotencia, outro; e
  derrubando o indice do banco, o teste de concorrencia reprova.


### v6.8.25 (2026-08-27) - Onde o servico foi feito, e quem vendeu

O item da vistoria pedia "duas colunas em `service_orders`", dizendo que
`installation_points` era "cadastro sem consequencia — hoje nenhuma linha de
codigo a le". **Le. E le por adivinhacao.**

- **O relatorio de instalacoes atribuia a ordem ao ponto procurando o NOME do
  ponto DENTRO do endereco digitado a mao:**

      LEFT JOIN service_orders so
        ON UPPER(so.endereco) LIKE UPPER(CONCAT('%', ip.nome, '%'))

  Ponto chamado "CENTRO" recebia toda ordem cujo endereco contivesse a palavra;
  ponto cujo nome ninguem digitou igual — acento incluido — nao recebia
  nenhuma; e a MESMA ordem contava para DOIS pontos se os dois nomes
  aparecessem no texto.

- **E o que nao casava SUMIA.** Sendo LEFT JOIN sobre LIKE, ordem nao atribuida
  nao aparecia como "sem ponto": desaparecia da conta, e a soma das linhas
  passava por total do periodo. **Como `installation_points.valor_por_instalacao`
  existe, isto e um relatorio de DINHEIRO decidido por semelhanca de texto.**

- **Hoje custa zero, e e exatamente por isso que a hora e agora**:
  `service_orders` esta em ZERO (medido). Trocar a heuristica depois de a
  empresa operar exigiria reatribuir ordens ja feitas, sem ter como saber quais
  o LIKE tinha acertado.

- **SEM retorno a heuristica, nem como reserva.** Um `COALESCE(coluna, LIKE)`
  misturaria atribuicao ESCOLHIDA com ADIVINHADA e mostraria as duas igual.
  Ordem sem ponto agora aparece em `sem_ponto`, em linha propria: "nao sei" e
  resposta melhor que palpite bem formatado.

- **`seller_id` aponta para `sellers`, e nao para `users`** — ao contrario de
  `clients.vendedor_id`, que obriga o relatorio a fazer
  `LEFT JOIN clients c ON c.vendedor_id = s.user_id`. Duas razoes: quem RECEBE
  e o vendedor (`seller_commissions` e `payouts` operam sobre `sellers.id`), e
  `sellers.user_id` e NULO — vendedor sem conta no painel existe e nao seria
  representavel como usuario.

- **A coluna do vendedor na OS nao duplica a do cliente.**
  `clients.vendedor_id` diz quem vendeu o CLIENTE; um servico prestado dois
  anos depois pode ter sido vendido por outra pessoa. Herdar em silencio
  pagaria comissao a quem nao vendeu aquilo. **A TELA sugere** o vendedor do
  cliente ja preenchido e editavel — o valor gravado e sempre um que alguem viu
  e aceitou, que e o oposto exato do LIKE, onde ninguem escolheu nada.

- **O endereco passa a vir do PONTO** quando ainda esta em branco. Escolher o
  ponto e digitar o endereco eram duas tarefas para o mesmo fato — e era do
  texto digitado que o relatorio tentava adivinhar.

**O OITAVO VAZAMENTO, ACHADO DE PASSAGEM**

- `core/vinculos.ts` documenta sete modulos em que o id vindo do CORPO era
  gravado sem checagem de empresa, e a listagem depois resolvia o nome por
  `LEFT JOIN` — "um oraculo de nome e e-mail, enumeravel id por id". **Ordens
  de servico eram o oitavo, e estava vivo:** `list()` faz
  `LEFT JOIN installers i ON i.id = so.installer_id` e devolve `installer_nome`.
  `client_id` e `vehicle_id` idem.

- Apareceu porque validar so as DUAS colunas novas, ao lado de tres antigas sem
  validacao nenhuma, seria indefensavel. `exigirVinculosDoTenant` cobre as
  cinco, na criacao E na edicao. Exercitado: desligada, cinco testes reprovam.

**O DEFEITO QUE O PROPRIO TESTE PEGOU**

- `coerceFKs` DESCARTAVA a chave quando o valor era nulo, e a tela manda sempre
  a chave (`seller_id: form.seller_id ? Number(...) : null`). Escolher "nenhum"
  salvava sem erro e o vendedor anterior continuava na ordem — atribuindo a
  venda a quem ja tinha sido tirado dela. Nulo passou a LIMPAR.

- **E a primeira versao dessa correcao apagava tudo.** O laco percorre todas as
  chaves estrangeiras, entao campo AUSENTE (`undefined == null`) tambem virava
  nulo: uma edicao de observacao apagaria cliente, veiculo, instalador, ponto e
  vendedor de uma vez. O `delete` antigo tornava isso inofensivo por acidente;
  ao fazer o nulo limpar, deixou de ser. Pego pelo teste "campo ausente nao
  apaga o que estava la", que existia justamente para separar as duas coisas.

- **FK `SET NULL` nas duas**: as telas APAGAM vendedor e ponto hoje
  (`DELETE /sellers/:id` e `DELETE /installation-points/:id` funcionam), entao
  RESTRICT quebraria fluxo que roda; e a OS e o registro de um trabalho que
  ACONTECEU — apagar um cadastro nao pode apagar a prova de que o tecnico foi
  ate o cliente. Mesmo raciocinio do `contract_id`.

- Exercitado: com o `LIKE` de volta no relatorio, dois testes reprovam.


### v6.8.24 (2026-08-27) - A impressao do contrato passa a poder ser conferida

Item da vistoria: "Armazenamento — o PDF nao e guardado, e regerado a cada
pedido. Decisao registrada: `contracts.conteudo` ja e a copia congelada, e
guardar o PDF criaria uma segunda verdade."

- **A decisao esta certa e continua de pe.** O que estava pela metade era o que
  a PAGA. A v6.8.16 escreveu, ao justificar nao guardar o arquivo: *"o rodape
  carrega a impressao SHA-256 do conteudo: qualquer copia do documento se prova
  vinda do mesmo texto (...) E o que se cita numa disputa."*

- **E nao havia como conferir.** Medido antes de escrever qualquer linha:
  nenhuma rota, publica ou autenticada, aceitava um hash. Quem recebia o
  contrato via, no rodape de TODA pagina, um hexadecimal sem lugar nenhum onde
  checa-lo — **decoracao, e nao prova**. O preco da decisao vinha sendo pago sem
  que o beneficio existisse.

- **A regra que faz disto uma prova**: `contracts.impressao` e um INDICE, e nao
  a resposta. A conferencia acha o candidato pela coluna, **RECALCULA** o
  SHA-256 de `conteudo`, e so entao confirma. Coluna adulterada, defasada ou
  preenchida a mao produz "nao confere" — nunca uma confirmacao falsa. Isso
  preserva a decisao de 26/08: a verdade continua sendo o texto congelado, e a
  coluna so diz por onde procurar. Exercitado: com o recalculo removido, dois
  testes reprovam.

- **Aceita o codigo CURTO.** O rodape imprime 16 caracteres em toda pagina e os
  64 completos so no bloco de assinatura — decisao da v6.8.16, pelo motivo
  certo ("pagina solta de contrato circula"). Quem tem uma folha tem 16. Exigir
  os 64 faria o rodape continuar sem servir para nada.

- **A rota e PUBLICA, e tinha de ser.** Ela existe para quem NAO tem acesso ao
  painel: o cliente, o advogado do outro lado, o juiz. Com login, a impressao
  seguiria sem ter onde ser conferida.

- **Confirmar nao e divulgar.** Nome e CPF saem mascarados (`J*** D* S****`,
  `***.456.***-**`) e o conteudo do contrato nao sai. Quem tem o documento ja
  leu tudo e usa o mascarado para reconhecer; quem so recebeu a impressao
  encaminhada nao fica sabendo quem assinou. E a resposta e **sempre 200**,
  inclusive quando nao confere: 404 diferenciaria "nao existe" de "existe e nao
  bate", que e informacao sobre documento alheio.

- **O PDF passou a dizer ONDE se confere**, no bloco de assinatura, com
  endereco montado por `APP_URL`. Sem isso a pagina existiria e ninguem saberia
  que existe — e o hexadecimal continuaria mudo.

- **Pagina publica `/portal/conferir`**, com e sem o codigo no caminho: o
  endereco impresso e o sem codigo (quem tem papel digita); o com codigo serve
  a quem recebeu o PDF e pode clicar.

- Limite proprio de rota publica (20 a cada 5 min): 16 hexadecimais sao 64
  bits e adivinhar e inviavel, mas o limite tira ate a tentativa.

- Medido: ZERO contratos em producao — a coluna nao converte nada hoje.
  Contrato antigo sem impressao continua valendo e gerando PDF; so nao e
  encontrado pela conferencia. Preencher para tras seria escrita em massa sobre
  documento assinado, e isso nao se faz de passagem numa migracao.


### v6.8.22 (2026-08-27) - Migracao passa a existir, e a troca de equipamento parava de faturar

A vistoria pedia um item: "tipo migracao de OS nao e reconhecido". Medindo, o
quadro era ao mesmo tempo melhor e pior.

- **MELHOR:** `tipo_servico` ja NAO era texto livre na API — `createSchema` usa
  `z.enum` fechado desde antes. Livre era so a coluna (`VarChar(50)`) e a
  deteccao, que procurava o trecho `instala`.

- **PIOR:** `migracao` nao estava no enum NEM no `select` da tela. Nao e que
  ela caia como manutencao por descuido — **era impossivel de registrar**, e o
  operador ia para o rotulo errado por falta de opcao.

- **E HAVIA UM TERCEIRO CASO, COM PREJUIZO MAIOR, QUE NINGUEM TINHA OLHADO.**
  `device_assignments` nasce sem `ativado_em` e nao herda o da montagem
  anterior; `faturas-recorrentes` cobra por `status='ativo' AND ativado_em IS
  NOT NULL`. Entao, ao trocar o rastreador de uma placa que ja pagava: a
  montagem antiga sai levando a data, a nova entra com NULO, a OS de
  `troca_equipamento` conclui sem ativar — e **a placa some do faturamento**.
  Cliente atendido, servico prestado, receita perdida. Sem erro, sem alerta,
  sem linha no log.

- **Sao TRES efeitos, e nao dois** — foi isso que obrigou um catalogo em vez de
  acrescentar `'migra'` na lista de palavras:

      NOVA   comeca a prestacao agora (instalacao, migracao)
      HERDA  a placa ja estava ativa, so o equipamento mudou (troca)
      NAO    manutencao, vistoria, suporte, retirada

- **HERDAR nao e ativar hoje.** Gravar a data de hoje numa troca reiniciaria a
  vigencia do contrato (clausula 13.1) e cobraria pro rata de novo (12.2) de um
  cliente cujo servico nunca parou. A montagem nova recebe a **primeira**
  ativacao do veiculo — `asc`, e nao `desc`: com a mais recente, cada troca
  empurraria a data para frente e o contrato nunca venceria.

- **Troca em placa que NUNCA foi ativada nao inventa data.** E o caso das 57
  montagens que a v6.8.14 deixou sem data de proposito; inventar aqui seria
  escolher no escuro quanto o cliente paga.

- **ATIVAR e EXIGIR MONTAGEM viraram perguntas separadas**, e a migracao e o
  caso que as separa: ela inicia a cobranca e pode nao ter visita nenhuma —
  migrar e, muitas vezes, so apontar para a nossa plataforma o aparelho que ja
  esta no carro. Com uma pergunta so, ou a migracao nao ativaria, ou travaria
  por um equipamento que ninguem precisa montar.

- **A ORDEM da deteccao por trecho e regra, nao arrumacao.** `desinstala` antes
  de `instala` (ja existia); `troca` antes de `instala`, porque "troca com
  instalacao" classificada como instalacao gravaria ativacao NOVA e reiniciaria
  a vigencia; e `instala` antes de `migra`, para "instalacao/migracao" cair no
  caso mais rigoroso — mesmo efeito na cobranca, mas exigindo montagem.

- **As tres listas viraram uma.** O `z.enum` da rota sai de `CHAVES_DE_TIPO`, e
  a tela LE `GET /service-orders/tipos` em vez de manter copia. Era por serem
  independentes que `migracao` conseguiu faltar em duas ao mesmo tempo. A tela
  mantem uma reserva de dois itens para o `select` nao nascer vazio numa rede
  ruim — **sem o campo `efeito`**, para nunca parecer autoridade sobre cobranca,
  e ha teste cobrando isso.

- **A tela passou a avisar o que o tipo faz.** Escolher "instalacao" quando era
  "manutencao" grava uma data de ativacao que vira fatura, e isso nao aparecia
  em lugar nenhum.

- **O teste antigo codificava o defeito**, como os seis da v6.8.17:
  `['migracao', false]` afirmava que migracao NAO ativa. O errado era a
  expectativa, e nao a regra.

- **`nao_e_instalacao` virou `nao_ativa`**: com a migracao ativando tambem,
  "nao e instalacao" deixou de descrever o motivo.

- Exercitado: devolvendo `troca_equipamento` para `EFEITO.NAO`, tres testes
  reprovam — inclusive o que afirma que a placa trocada continua faturavel.

- 17 testes novos; 111 no modulo de OS, verdes. Lint: 0 erros, 204 avisos (um a
  menos que o HEAD).

### v6.8.21 (2026-08-27) - O check-list ganha a segunda passagem, e o que mudou entre as duas

A vistoria de 27/08 media: "existe uma passagem so. Nem
`service_order_checklists` nem `service_order_photos` tem campo de momento. O
catalogo e de avaria preexistente, ou seja, o ANTES; o DEPOIS nao tem onde ser
gravado."

- **E era pior do que "falta uma coluna".** `salvarChecklist` fazia `DELETE` de
  todas as linhas da ORDEM e regravava a leva. Quem tentasse registrar a
  segunda passagem escrevendo por cima **apagaria a primeira** — e a primeira e
  justamente a que defende o instalador numa disputa por avaria preexistente. A
  funcionalidade nao estava so faltando: **o caminho obvio para improvisa-la
  destruia a prova.** Ha teste so para isso, e ele reprova com o escopo
  removido.

- **As duas metades da mesma defesa.** ANTES responde "o que ja estava quebrado
  quando cheguei" e protege o INSTALADOR; DEPOIS responde "o que continua
  funcionando quando sai" e protege o CLIENTE — e e a unica coisa que prova que
  a instalacao nao quebrou nada.

- **O valor nao esta em ter duas listas, esta na COMPARACAO.** Antes e depois
  lado a lado num comprovante de 21 itens obriga quem le a conferir 21 pares
  para achar o unico que mudou. Numa reclamacao a pergunta e "a instalacao
  quebrou alguma coisa?", que e uma linha e nao vinte e uma. `piorou` sai
  pronta, e **junto do detalhe da OS** — numa rota a parte, so quem soubesse
  que ela existe encontraria.

- **`NAO_SE_APLICA` nao conta como piora, e isso e decisao.** Ir de "funciona"
  para "nao se aplica" e o tecnico corrigindo a propria classificacao ao olhar
  melhor (o carro nao tinha farol de neblina). Tratar como avaria encheria a
  lista de falso alarme e faria ninguem olhar a lista. Piora e SO
  `FUNCIONA -> NAO_FUNCIONA`.

- **`exigir_checklist` passou a contar SO o ANTES.** Somando as duas passagens,
  quem preenchesse apenas o depois fecharia a exigencia da chegada — 21 linhas
  gravadas, 21 esperadas, conta batida — e a vistoria que defende o instalador
  nunca teria sido feita. O total nao distingue as duas coisas.

- **`exigir_checklist_depois` nasce DESLIGADO.** E POLITICA, e nao fluxo (a
  distincao da v6.8.17): ha empresa que so precisa registrar avaria
  preexistente, e ligar por padrao barraria a conclusao de toda ordem por uma
  passagem que ninguem foi instruido a fazer.

- **A mensagem diz QUAL passagem falta.** Com duas, "Checklist nao preenchido"
  sem qualificacao manda o tecnico conferir a que ele ja fez.

- **Corpo sem `momento` continua gravando no ANTES.** O aplicativo instalado no
  celular do tecnico nao manda o campo. Mudar o padrao levaria a resposta dele
  para a passagem errada, e a lista continuaria parecendo preenchida.

- **A FOTO aceita nulo; o check-list nao.** No check-list o momento e
  ESTRUTURAL — uma passagem inteira e uma ou outra. Na foto e um ROTULO: o
  tecnico fotografa o painel amassado na chegada e o rastreador escondido na
  saida, mas tambem a nota fiscal e o chassi, que nao sao nem uma coisa nem
  outra. Forcar rotulo errado seria o defeito da ignicao, que gravava zero para
  quem nao respondeu.

- **Uma resposta por item por passagem**, garantido por indice unico parcial —
  duas respostas contraditorias para "o farol funcionava?" fariam a comparacao
  depender de qual linha o banco devolvesse primeiro.

- **A passagem vem PRIMEIRO na tela**, ocupando a largura toda, no painel web e
  no app: e a escolha que muda o significado de tudo abaixo, e responder a
  lista achando que se esta no antes quando se esta no depois e o erro caro
  desta tela. A regressao aparece em faixa vermelha, com os itens nomeados.

- Medido antes: `service_orders`, `service_order_checklists`,
  `service_order_photos` e `service_order_items` TODAS em zero — o modulo de OS
  nunca executou em producao. A migracao nao converte nada.

### v6.8.20 (2026-08-27) - Quem e quem: IMEI, placa e CPF/CNPJ param de poder se repetir

Em 76 tabelas, DUAS colunas de identidade tinham restricao no banco:
`chips.iccid` e `users.email`. E nao havia duplicata nenhuma — a disciplina de
codigo tinha funcionado por 403 veiculos e 110 clientes. **Estes indices sao o
cinto para o dia em que ela falhar**, exatamente como as 14 chaves
estrangeiras da v6.8.15, que tambem entraram com zero orfaos.

- **NORMALIZADOS, e essa e a decisao que faz o indice valer alguma coisa.** Um
  `UNIQUE (tenant_id, placa)` cru aceitaria, lado a lado, `ABC1234` /
  `ABC-1234` / `abc1234`, e `12345678000100` ao lado de `12.345.678/0001-00`.
  O banco os veria como valores diferentes, o duplicado entraria — **com a
  agravante de agora existir uma restricao dando a impressao de que o assunto
  estava resolvido.** Mesmo raciocinio do `LOWER(email)` da v6.4.0.

- **POR EMPRESA.** Tres razoes, em ordem de peso: a mesma pessoa pode ser
  cliente de duas empresas do sistema (ja decidido em `repetiveis/01`); a mesma
  placa pode ser atendida por duas empresas durante uma troca de fornecedor; e
  **unico global VAZA dado entre tenants** — bastaria tentar cadastrar CPFs
  para descobrir quem e cliente de quem, sem nunca ter acesso ao dado. O preco,
  dito na cara: o mesmo rastreador fisico pode existir em duas empresas.

- **PARCIAIS**: 91 veiculos nao tem placa e 9 clientes nao tem documento
  (conferido: NULL de verdade, nenhuma string vazia).

- **`vehicles.id_traccar` entrou junto, e nao estava no pedido.** A duplicata
  dele nao gera erro, gera SUMICO: `mapaDeVeiculos` monta um `Map` com o id da
  plataforma como chave, e a segunda linha sobrescreve a primeira — um dos
  veiculos para de receber posicao, sem log e sem alerta, com o mapa mostrando
  a ultima posicao conhecida como se fosse atual.

- **O QUE FICOU DE FORA, com motivo:** `chassi` (81 preenchidos, todos
  distintos) e `renavam` (ZERO preenchidos) sao documentacao do veiculo, nao
  chave operacional — nenhuma linha de codigo procura veiculo por eles.

**O QUE A RESTRICAO QUEBRARIA SE ENTRASSE SOZINHA**

- **P2002 nao era tratado, e viraria 500.** Quem repetisse uma placa leria
  *"Estamos passando por uma instabilidade. Aguarde alguns instantes ou acione
  o suporte tecnico."* — esperaria, tentaria de novo, e ligaria para o suporte
  por causa de um campo repetido. Agora e 422 com o nome do campo, e **a
  mensagem avisa que pontuacao nao separa um registro do outro**: a pessoa
  digita `ABC-1234`, recebe "ja existe", e vai encontrar `ABC1234` na lista —
  um texto diferente do que digitou.

- **E o catalogo de mensagens nasceu errado.** A primeira versao indexava pelo
  NOME do indice. Medido contra o erro REAL, o PostgreSQL nao manda o nome:
  manda a DEFINICAO da expressao, quebrada nas virgulas dela propria —
  `["tenant_id", "upper(regexp_replace(placa::text", "'[^A-Za-z0-9]'::text",
  ...]`. Nenhum pedaco e `uk_vehicles_placa`, e toda violacao cairia na frase
  generica. **Um teste com alvo sintetico teria passado verde e embarcado uma
  mensagem que ninguem veria** — pegou porque o teste provoca a violacao de
  verdade, inserindo duas vezes no banco.

- **A SINCRONIZACAO PERDERIA A LEVA INTEIRA.** `gravarClientes` e
  `gravarDispositivos` percorrem tudo dentro de UMA transacao, e no PostgreSQL
  um erro dentro dela a ABORTA. Bastaria a plataforma ter dois aparelhos com a
  mesma placa para os 403 veiculos nao gravarem nada — todo dia, ate alguem
  corrigir do outro lado. E o cenario e comum: na troca de rastreador, o
  aparelho novo costuma ser cadastrado antes de o antigo sair.
  `conflito-de-identidade.ts` detecta ANTES da escrita e grava o registro SEM o
  campo em conflito, contando quantos foram. **Nao e invencao:
  `chips_linha_em_conflito` ja fazia isso, e o comentario dele ja dizia, desde
  antes, que era "o que torna seguro por um indice unico depois".**
  Exercitado: com a guarda desligada, a transacao estoura.

- **A importacao em lote ja estava certa** — normaliza placa e documento antes
  de conferir. O IMEI nao normalizava e passou a normalizar, e a mensagem de
  erro por linha deixou de ser o texto cru do Prisma (que imprime a expressao
  do indice em pedacos) para ser a frase que o operador entende.

- **Dois fixtures antigos reprovaram, e estavam ERRADOS.**
  `vehicles.incompleto.test.ts` criava SEIS veiculos com a placa `AAA1A11` na
  mesma empresa, e `privacidade.module.test.ts` criava varios titulares com o
  MESMO CPF — num teste de LGPD. Os dois codificavam um estado que o sistema
  nao deve permitir, e passavam porque nada no banco impedia. Corrigida a
  preparacao, nao a regra: qual placa cada linha tem e irrelevante para o que
  aqueles testes afirmam.

- **Guardas exercitadas contra o defeito:** com o indice trocado pelo CRU, dois
  testes reprovam (o de definicao e o de comportamento); com a guarda da
  sincronizacao desligada, a transacao cai. E o `repetivel/06` foi conferido
  restaurando os indices que um `db push` removeria.

- **O gemeo MariaDB foi RODADO**, e nao deduzido: nao ha indice funcional nem
  parcial nesse dialeto, entao a normalizacao vive numa coluna gerada
  `PERSISTENT` que fica NULA quando nao ha valor util. Testado num banco de
  rascunho no proprio container — `abc-1234` recusado como duplicata de
  `ABC1234`, dois nulos convivendo, mesma placa em outra empresa aceita.

- **Zero duplicatas em producao, conferido com o predicado EXATO de cada
  indice** — e os quatro `CREATE UNIQUE INDEX` foram ENSAIADOS sobre os dados
  reais dentro de uma transacao com `ROLLBACK`, antes de valer.

- Suite: 107 arquivos, 1460 testes, verde. Lint: 0 erros, 204 avisos.

### v6.8.19 (2026-08-27) - A conversa com a plataforma ganha memoria, e o evento passa a existir

Fecha os dois itens que a vistoria de 27/08 deixou em "existe pela metade" —
**sentido do fluxo** e **reprocessamento**. Os dois descreviam a MESMA falta:
toda troca com a plataforma era sem memoria. Deu certo, seguiu; deu errado,
virou uma linha de `logger.warn` e acabou.

- **Para a POSICAO isso nunca custou nada, e foi por isso que passou meses
  despercebido.** Posicao e ESTADO: a rodada seguinte e daqui a 120s e
  reconsulta tudo, entao o mapa se conserta sozinho. A auto-cura escondia a
  falta.

- **Para uma ESCRITA, custa tudo.** Na madrugada do proprio 27/08 a plataforma
  recusou conexao **211 vezes em 9h**. Se a regua tivesse rodado ali, cada
  `disabled: true` teria falhado, `dunning_executions` guardaria
  `rastreador_falha` — e ninguem teria bloqueado ninguem, com a empresa
  acreditando que suspendeu quem nao paga. **Nada, em lugar nenhum, tentaria de
  novo.**

- **`fila_de_sincronizacao`**, no desenho de `whatsapp_queue`, que ja resolveu
  este problema para as mensagens. Reserva no banco, backoff (1, 5, 20, 60
  min), e depois de 5 tentativas a linha e dada por perdida **com o motivo
  escrito nela**, e nao so no log do container.

- **A RECUSA DA TRAVA NAO ENTRA NA FILA, e essa e a decisao central.**
  `TRACKING_SOMENTE_LEITURA` esta ligada em producao. Ela chega com
  `http_code: 0` — a mesma cara de um timeout — e sem guarda seria classificada
  como repetivel. Represar bloqueios faria o dia de desligar a trava descer de
  uma vez todo o passivo: centenas de suspensoes decididas semanas antes, sobre
  clientes reais, sem ninguem esperando. **E a armadilha da v6.8.11, so que
  sobre o rastreamento que o cliente paga para ver.** Trava ligada recusa na
  hora, e a fila nasce e permanece vazia.

- **A ULTIMA INTENCAO VENCE** — indice unico PARCIAL sobre as linhas vivas. O
  caso: a regua manda bloquear com a plataforma fora; uma hora depois o cliente
  paga e a reativacao entra. Com duas linhas, **a ordem de drenagem decide o
  desfecho**, e se o bloqueio for aplicado por ultimo, quem pagou fica sem
  rastreamento com o sistema achando que reativou. Parcial porque, sem o
  `WHERE`, bloquear um aparelho em marco impediria bloquea-lo em abril.

- **O COMANDO AO RASTREADOR FICA DE FORA, de proposito.** `engineStop` corta a
  alimentacao do motor. Um comando desses e um ato humano com um MOMENTO:
  alguem decidiu cortar aquele carro agora, sabendo onde ele estava. Repicar
  vinte minutos depois entregaria o corte num instante que ninguem escolheu,
  com o veiculo possivelmente em movimento. Por isso `DEVICE_COMANDO` nao
  existe em `OPERACOES` — e esta escrito nos dois lados, para ninguem
  "completar" a fila.

- **A EXCLUSAO NA PLATAFORMA NAO EXISTIA, e a tela dizia que sim.**
  `vehicles.service.ts` tinha um `TODO Lote 6` e respondia **"Veiculo excluido
  do banco e plataforma."**, com um "(pendente Lote 6)" entre parenteses que so
  significa algo para quem conhece o planejamento interno. Quem escolhia
  "Excluir Banco + Plataforma API" lia que deu certo; o aparelho continuava na
  TrackMax, contando na franquia e voltando na proxima sincronizacao — que
  **recria o veiculo que alguem acabou de mandar excluir.** Agora executa, e a
  mensagem diz o que aconteceu de verdade nas duas saidas. 404 conta como
  sucesso: ja apagado e o estado desejado.

**OS EVENTOS, que nunca entraram**

- **`tracking_events` estava em ZERO**, com tela lendo dela desde a v6.8.6 e
  **nenhuma linha de codigo que a escrevesse** — `TraccarService` nem tinha
  metodo de eventos. A frase "o reprocessamento nao funciona para evento
  perdido" era verdadeira de um jeito pior: o evento nao se perdia na
  retentativa, ele **nunca entrava**.

- **A armadilha do endpoint, medida contra a producao:** `GET
  /api/reports/events` **sem `deviceId` responde 200 com lista VAZIA**. Nao e
  400, nao e "sem permissao" — e um array vazio, que se le como "nao houve
  evento". Quem escrevesse a chamada sem o filtro veria a ingestao rodando
  limpa todo dia, sem uma linha gravada. Por isso a lista de aparelhos e
  obrigatoria, e lista vazia devolve falha em vez de ir a rede.

- **LISTA DE PERMISSAO, e o volume que ela evita.** Medido (40 aparelhos, 24h):
  3.644 eventos, ou **~36.700/dia** na frota de 403 — 13 milhoes por ano numa
  tabela sem retencao.

      deviceOnline + deviceOffline   2.766   76%
      ignitionOn + ignitionOff         501   14%
      deviceStopped + deviceMoving     348    9,5%
      alarm                             25    0,7%
      commandResult / deviceOverspeed    4

  Tres em cada quatro eventos sao o aparelho entrando e saindo da conexao. O
  vigia ja responde melhor a essa pergunta, medindo a idade da ultima posicao.
  **Permissao e nao bloqueio**: tipo novo fica de fora e APARECE na contagem
  por tipo, em vez de inundar a tabela sozinho.

- **`id_externo` + unico parcial e o que permite reprocessar.** A janela recua
  10 min sobre o que ja foi lido — aparelho sem sinal despeja o acumulado ao
  reconectar —, e a sobreposicao e de GRACA porque a dedupe existe. Sem o
  indice, um `powerCut` apareceria de novo a cada rodada. Exercitado: com o
  indice derrubado, o teste reprova.

- **A marca d'agua so avanca DEPOIS de gravar**, e rodada que falha nao a move.
  Se avancasse, a janela ficaria para tras e aqueles eventos nunca mais seriam
  pedidos — com sintoma de silencio. Um bloco que falha aborta a rodada
  inteira pelo mesmo motivo.

- **Janela maxima de 6h e inicial de 1h.** A primeira protege a volta: 3 dias
  fora nao viram um pedido de 72h de 403 aparelhos contra um servidor que
  acabou de voltar. A segunda e o meio-termo entre nascer cego e alcancar todo
  o passado de uma vez.

- **`fila-plataforma` (2 min) e `sync-eventos` (15 min) nascem LIGADOS**, pela
  regra do agendador: o primeiro so TERMINA o que a regua ou a tela ja
  decidiram; o segundo so LE. Quinze minutos porque nada AGE sobre evento hoje,
  e a marca d'agua garante que o atraso nao perde nada.

- **`entrada.cadastros` repica so a partir do WORKER**, e nao da rota que o
  admin clica. Ligar o worker e uma declaracao ("a plataforma manda nestes
  campos"); um clique nao e. E o drenador confere a variavel de novo antes de
  executar — repique nao pode reintroduzir pelas costas o que alguem desligou.

- **O vigia ganhou `escrita_na_plataforma_perdida`.** Sem ele, a desistencia
  depois de 5 tentativas seria silenciosa, e a fila teria trocado "a escrita se
  perde no log" por "a escrita se perde na fila" — o mesmo defeito num lugar
  mais arrumado. Janela de 7 dias: alarme que nunca zera leva os outros nove
  para o lixo junto.

- **O cabecalho de `schema.postgres.prisma` mentia.** Dizia "arquivo GERADO —
  nao editar a mao", e rodar o gerador **APAGA** o que so existe la: conferido,
  uma regeracao removeu o aviso sobre `users_email_lower_key` (indice em
  expressao que o `db push` desfaz) e a nota sobre `trilha_de_auditoria.campos`.
  Seguir a instrucao teria destruido documentacao. Corrigido para o que e
  verdade hoje: mantido a mao, nos dois arquivos.

- Suite: 105 arquivos, 1436 testes, verde. Lint: 0 erros, 206 avisos.

### v6.8.18 (2026-08-26) - Cliente anual recebe UMA fatura por ano, e cinco estavam marcados errado

- **A DECISAO SAIU: cliente anual recebe uma fatura por ano** — e nao doze de
  um doze avos. As duas eram defensaveis, e por isso a escolha nao podia sair
  do codigo. Ela vive na JANELA da consulta: quem e anual so volta a ser
  faturado depois de 12 meses. Com a janela mensal aplicada ao anual, a fatura
  de janeiro nao excluiria o cliente em fevereiro, e sairia uma por MES.

- **A janela e de 12 meses MENOS UM DIA.** O aniversario da fatura cai no mesmo
  dia do ano seguinte; uma janela de 12 meses exatos o excluiria por algumas
  horas, empurrando a cobranca para o mes seguinte — todo ano um mes mais
  tarde.

- **E a medicao derrubou a premissa do proprio changelog.** A v6.8.11 afirmava
  que, para quem esta marcado como anual, `valor_mensal` guarda o valor do ANO,
  provando com a prefeitura: 28.000 / 40 veiculos / 12 = R$ 58,33 por
  veiculo/mes, batendo com quem tem um veiculo so. **Isso so fecha para ela.**

      cliente       valor  veic   se ANUAL           se MENSAL
      PIRAPOZINHO   28000    40   R$ 58,33/veic/mes  R$ 700,00
      VALDEMIR        280    12   R$  1,94           R$  23,33
      AMIGAO          280     5   R$  4,67           R$  56,00
      CERNE           285     5   R$  4,75           R$  57,00
      CAPUTO          280     2   R$ 11,67           R$ 140,00
      MARIA APAR.     300     1   R$ 25,00           R$ 300,00

  Emitir fatura anual de R$ 280 para uma frota de DOZE veiculos cobraria
  R$ 1,94 por veiculo/mes. O dono confirmou: **os 280 sao mensais.** O defeito
  estava na periodicidade, e nao no valor.

- **O sinal que denunciava**: cinco clientes com frotas de 1 a 12 veiculos
  todos com ~R$ 280. Valor identico para frotas tao diferentes tem cara de
  campo preenchido por padrao, nao de preco negociado.

- **Corrigidos por DELTA, e nao por UPDATE solto**
  (`2026-08-26-periodicidade-mensal-corrigida.sql`). Isto muda dado de
  cobranca, e `trilha_de_auditoria` so grava o que passa pela API — SQL direto
  nao deixa rastro nela. O delta e o registro: versionado, com o motivo, e
  `schema_migrations` guarda quando rodou. Idempotente: so mexe em quem ainda
  esta marcado como anual.

- **Restou UM cliente anual com valor** na base: a prefeitura, cuja aritmetica
  fecha.

- **SEIS anuais SEM valor nao foram tocados** (ids 12, 22, 57, 81, 90, 109).
  Nao ha valor para julgar se a marca esta certa, e mudar no escuro repetiria o
  erro que o delta corrige. **Sao a mesma armadilha adiada**: no dia em que
  alguem preencher o valor deles, viram fatura anual sem ninguem ter decidido.

- Suite: 101 arquivos, 1314 testes, verde. Lint: 0 erros, 207 avisos.


### v6.8.17 (2026-08-26) - Nao se conclui uma instalacao sem ter montado o equipamento

- **O DONO CORRIGIU O FLUXO, e o erro era meu.** A vistoria descrevia
  `sincronizacao -> cadastros -> montagem -> OS`. Isso e como os 403 veiculos
  ENTRARAM nesta empresa — migracao de uma base que ja existia —, nao como o
  negocio funciona. O fluxo real, dito por ele:

      cliente e venda -> contrato assinado -> OS de instalacao
        -> o tecnico instala, e e AI que a montagem nasce
          -> ativacao -> faturamento -> regua -> bloqueio/desbloqueio

- **Por que eu nao achei isso no codigo: a OS e a montagem NAO SE CONHECEM.**
  `Montar Veiculo` nao cita ordem de servico, e `service_orders` nao tem coluna
  de montagem. Cada tela grava a sua tabela. **A ordem entre as etapas so
  existe na cabeca de quem opera** — o sistema nao a expressa nem a impoe.
  Dado de producao conta a historia da MIGRACAO; nunca a da operacao.

- **O estrago no codigo publicado horas antes.**
  `ativarPelaConclusaoDaOs` (v6.8.14) procura a montagem ativa pelo
  `vehicle_id` quando a OS fecha. Com a montagem nascendo DURANTE a
  instalacao, concluir antes de montar gravava `sem_montagem` e a placa ficava
  **sem data de ativacao** — que e o marco de onde saem a primeira fatura (pro
  rata, clausula 12.2) e a vigencia do contrato (13.1). E nada impedia a ordem
  errada.

- **A correcao entra como PENDENCIA de conclusao**, ao lado de check-list,
  fotos e assinatura: `pendenciasParaConcluir` passa a exigir montagem em OS de
  instalacao. Barrar e melhor que avisar — a resposta da API e consumida pelo
  aplicativo do tecnico, e aviso em corpo de resposta ninguem le.

- **`montagem` e `veiculo` NAO sao configuraveis, e as outras quatro sao.** As
  quatro que ja existiam a empresa liga e desliga em Configuracoes: sao
  politica. Estas duas sao o FLUXO. Deixa-las configuraveis permitiria desligar
  a unica coisa que garante que a placa saia da instalacao com data de
  ativacao.

- **So instalacao.** Manutencao acontece em placa que ja tem montagem, e
  retirada e o oposto de montar. A deteccao e a MESMA de
  `ativacao-comercial.ts` (`ehInstalacao`) — duas definicoes divergiriam no
  primeiro ajuste, e o resultado seria OS que conclui sem montagem mas nao
  ativa, ou o contrario.

- **Instalacao sem veiculo pede o VEICULO, e nao a montagem**: sem veiculo nao
  ha o que montar, e mandar o tecnico para uma tela que ele nao consegue
  preencher e pior que nao mandar.

- **Seis testes antigos reprovaram, e estavam ERRADOS.**
  `service-orders.campo.test.ts` criava OS de instalacao **sem veiculo e sem
  montagem** e esperava conclusao 200 — codificava exatamente o defeito. A
  intencao deles (regras configuraveis da empresa) segue valida, entao o
  corrigido foi a PREPARACAO, e nao a regra: a fixture passou a representar uma
  instalacao de verdade, com veiculo vinculado e conjunto montado, e desfaz a
  montagem no fim para a suite seguinte achar o ambiente como o deixou.

- Suite: 101 arquivos, 1313 testes, verde. Lint: 0 erros, 207 avisos.


### v6.8.15 (2026-08-26) - Onde o tecnico estava, e as ligacoes que o banco passa a garantir

**GEOLOCALIZACAO DA EVIDENCIA (item 7 do plano)**

- **Foto e assinatura da OS nao tinham ancora de lugar nenhuma.** Uma foto de
  painel de carro e igual a qualquer outra foto de painel de carro: provava que
  ALGUEM fotografou ALGO. No dia da contestacao, a empresa nao tinha o que
  mostrar. Entraram `latitude`, `longitude` e `precisao_m` em
  `service_order_photos`, e o trio equivalente para a assinatura em
  `service_orders`.

- **A PRECISAO ganhou coluna propria, e e o detalhe que costuma faltar.** O
  MESMO par de numeros pode vir do GPS com 5 metros de erro ou da triangulacao
  de antena com CINCO QUILOMETROS — os dois entram na mesma coluna e parecem
  igualmente exatos. Com `precisao_m`, quem julga a evidencia distingue "situa
  o tecnico no quarteirao" de "situa o tecnico na cidade".

- **O codigo nao promete mais do que tem**: sao os numeros que o APARELHO DO
  TECNICO informou. Nao sao prova — o servidor nao verifica, e celular em modo
  de desenvolvedor mente coordenada. Servem para o caso honesto (reconstruir o
  atendimento) e para o desatento, que e o comum: OS fechada do escritorio.

- **Nulo e aceito; invalido nao.** Aparelho em subsolo, permissao negada ou app
  antigo continuam podendo anexar foto — recusar trocaria evidencia fraca por
  evidencia nenhuma. Mas **(0, 0) e RECUSADO**: fica no Golfo da Guine e e o
  que aparelho sem sinal devolve; aceitar poria a frota no Atlantico parecendo
  dado bom. Meio par tambem e recusado — uma coluna cheia e outra vazia nao
  localiza nada e parece completa.

- `DECIMAL(10,7)`, e nao float: sete casas dao ~1 cm e decimal nao acumula o
  erro binario que faria a mesma coordenada voltar diferente do banco.

**CHAVES ESTRANGEIRAS (item 8 do plano)**

- **Eram 3 em 76 tabelas.** Veiculo→cliente, montagem→rastreador,
  fatura→cliente, pagamento→fatura: nada garantido pelo banco. **Nenhum orfao
  existia em producao** — 14 pares conferidos, todos em zero —, ou seja, a
  disciplina de codigo tinha funcionado. As FKs sao o cinto para quando ela
  falhar. Foram criadas **14**.

- **O `ON DELETE` saiu do que o codigo REALMENTE apaga**, levantado antes de
  escrever qualquer constraint — FK muda comportamento de exclusao, e havia
  telas de delete funcionando:
  - `CASCADE` para filho que so existe por causa do pai e cujo pai o codigo
    apaga (montagem, vinculo de geocerca, itens/fotos/checklist de OS, passos
    da regua);
  - `SET NULL` para vinculo opcional (chip da montagem);
  - `RESTRICT` para o que envolve DINHEIRO ou POSSE (cliente com veiculo,
    fatura ou contrato; fatura com pagamento). Na pratica nunca dispara, porque
    o sistema INATIVA cliente em vez de apagar — mas se alguem escrever esse
    delete, o banco recusa em vez de obedecer.

- **Duas ficaram de FORA de proposito, e ha teste cobrando que continuem
  fora**: `devices.device_model_id` e `contracts.template_id`. O codigo APAGA
  modelo de rastreador e modelo de contrato pela tela, e um `RESTRICT` ali
  barraria fluxo que funciona hoje. Antes de cria-las e preciso decidir o que
  acontece com os filhos.

- **FK simples NAO protege multi-tenancy**: `vehicles.client_id → clients`
  aceita cliente de OUTRA empresa. Isso segue sendo trabalho do codigo, e tem
  suite propria. Escrito no arquivo da migracao para ninguem confundir as duas
  coisas.

- **Sobre indices**: os existentes sao compostos comecando por `tenant_id`, e o
  PostgreSQL nao os usa para checar FK ao apagar o pai — a coluna lider nao
  bate. Irrelevante com 403 montagens e zero ordens; registrado para o dia em
  que `position_history` crescer.

- **A guarda afirma sobre o SCHEMA EM USO, e nao sobre o arquivo de migracao**:
  migracao que nao rodou nao protege nada, e este projeto ja instalou banco sem
  metade dos deltas por rodar so o `db push`. Ela cobra tambem o `ON DELETE` de
  cada uma — FK certa com acao errada e pior que FK nenhuma.

- **A prova de que nada quebrou**: suite completa verde COM as 14 FKs
  aplicadas. Era o risco real do item, e nao a criacao em si.

- **O PDF do contrato entrou logo depois**, com `pdfkit` — ver abaixo.

### v6.8.16 (2026-08-26) - O contrato assinado vira documento de verdade

- **Fecha o item 7 do plano.** O registro de aceite ja era completo e
  defensavel — data, IP, nome e CPF —, mas o DOCUMENTO existia so como texto
  numa coluna. Faltava o artefato fechado: o que se anexa a um processo, se
  manda por e-mail, se imprime.

- **`pdfkit`, e nao navegador sem tela** (escolha do dono). Puppeteer daria
  resultado mais bonito ao custo de ~150 MB de Chromium num container que
  inteiro tem 153 MB, e de um processo de navegador por geracao. pdfkit e JS
  puro, sem binario nativo. **Primeira dependencia de PDF do projeto.**

- **Gerado sob demanda, e nao guardado em disco.** `contracts.conteudo` JA e o
  retrato congelado — gravado com as variaveis substituidas e nunca mais
  alterado. Guardar o PDF ao lado criaria uma segunda copia da mesma verdade,
  com backup proprio, retencao de LGPD propria, e a chance de divergir do texto.

- **O preco dessa escolha esta pago pela IMPRESSAO SHA-256 do conteudo**, que
  sai no rodape de TODA pagina junto com "X de Y". Pagina solta de contrato
  circula: sem o total nao se sabe se falta folha, e sem a impressao nao se
  prova que aquela folha veio deste documento. E o que se cita numa disputa —
  e ela e do TEXTO, nao do PDF, entao duas geracoes se provam iguais ainda que
  os bytes diferam.

- **As TABELAS sao desenhadas de verdade**, com colunas e bordas. Nao e
  capricho: e nelas que moram mensalidade, dia de vencimento, forma de
  pagamento e prazo de vigencia. Achatadas em texto corrido viram uma sopa de
  `|` que ninguem assina com seguranca.

- **O negrito e preservado** porque o contrato o usa para o que a lei exige em
  destaque — clausula de multa, e o aviso de que o servico **NAO e seguro**.

- **Contrato PENDENTE tambem gera PDF, e o PDF diz que nao foi assinado.**
  Precisa existir (o cliente le antes de assinar), mas um documento que se cala
  sobre isso seria indistinguivel do assinado — e essa e a diferenca que
  importa.

- **DUAS portas, e a segunda nao e conveniencia**: a do painel, autenticada, e
  a PUBLICA por token. Ate hoje o cliente assinava e ficava sem copia —
  precisava pedir o documento a empresa que esta do outro lado do contrato.
  **A via do contratante e dele, nao um favor.** Contrato com link EXPIRADO
  continua baixando: o prazo vale para ASSINAR, nao para guardar copia.

- **O painel baixa pelo MESMO token do cliente**, e nao pelo id. Assim a
  empresa arquiva exatamente o arquivo que o cliente recebeu — duas geracoes
  divergindo seria o pior defeito possivel num documento assinado.

- **Os testes leem DENTRO do PDF.** "Gerou um Buffer" nao prova nada: um PDF de
  pagina em branco tambem e um Buffer valido. Conferem cabecalho `%PDF-`,
  `%%EOF`, contagem de paginas em documento longo, e que o pendente sai menor
  que o assinado (o bloco de assinatura tem cinco linhas a mais). Cobrem
  tambem tabela malformada e conteudo vazio — modelo escrito a mao erra `|`, e
  derrubar a geracao deixaria o cliente sem documento nenhum.

- Suite: 100 arquivos, 1307 testes, verde. Lint: 0 erros, 207 avisos.

### v6.8.14 (2026-08-26) - A ativacao comercial passa a existir, e quem decidiu foi o contrato

- **A Ruptura 1 da vistoria fechada.** `concluir()` gravava status, avisava o
  cliente e disparava o NPS — e terminava. O tecnico instalava, a OS fechava, e
  o ERP nao registrava que o servico tinha comecado. A causa de fundo nao era
  um `if` faltando: **nao existia o conceito de ativacao comercial**.
  `device_assignments` sabia que o rastreador estava fisicamente instalado
  (`status='ativo'`) e nao sabia se aquela placa FATURAVA. Sao coisas
  diferentes: comodato aguardando assinatura esta instalado e nao fatura.

- **O gatilho nao foi escolha minha — esta no contrato que o cliente assina**,
  em tres clausulas: 6.2 ("a prestacao tem inicio com a instalacao e
  ativacao"), 12.2 ("a primeira mensalidade sera calculada PRO RATA DIE a
  contar da data de ativacao") e 13.1 ("vigorara pelo prazo indicado, contado
  da ativacao"). Quem ativa e a **instalacao**, e nao a assinatura — por isso a
  "Ruptura 2" nao se fecha ligando assinatura a fatura: fecha-se aqui.

- **`device_assignments.ativado_em` e DATA, e nao booleano.** Um booleano
  responderia "esta ativo?" e deixaria "desde quando?" sem resposta — e e o
  "desde quando" que decide a primeira fatura e o vencimento do contrato.
  `ativado_em IS NOT NULL` da o booleano de graca; o inverso nao existe.

- **As 403 montagens que ja existiam nao vieram de OS**, e sim da
  sincronizacao. Trata-las como nao ativadas faria a base inteira nascer sem
  poder ser faturada. A migracao adotou `data_instalacao` como data de
  ativacao: **346 ativadas**. As outras **57 ficaram NULAS de proposito** — a
  clausula 12.2 conta os dias a partir dessa data, e inventa-la seria escolher
  no escuro quanto o cliente paga. Campo em branco aparece no relatorio; campo
  chutado mente com confianca.

- **A ativacao mora DENTRO de `concluir`, e nao como gancho.** O NPS e gancho
  porque uma correcao administrativa pode legitimamente nao querer disparar
  pesquisa. A ativacao e o contrario: ela E o significado de concluir uma
  instalacao. Ficar de fora conforme a porta usada devolveria o defeito
  original.
- **E nao lanca**: a OS FOI concluida e o tecnico ja foi embora. Placa sem data
  se corrige na tela; OS travada para sempre, nao.

- **Idempotente**: montagem com `ativado_em` nao e tocada. Concluir a mesma OS
  duas vezes, ou fazer manutencao depois, reiniciaria a vigencia do contrato e
  recalcularia a mensalidade de quem ja paga ha meses.

- **`desinstalacao` NAO ativa, apesar de conter "instala".** `tipo_servico` e
  texto livre, entao a deteccao e por trecho normalizado — e sem essa guarda a
  OS que TIRA o rastreador marcaria a placa como ativa. Ha teste so para isso.

- **`\p{Diacritic}` em vez da faixa combinante escrita direto.** A primeira
  versao trouxe os caracteres U+0300 e U+036F literais para dentro do regex —
  invisiveis no editor, e a quinta vez que este projeto quase embarcou um
  caractere que ninguem ve. Achado varrendo por CODIGO de caractere, que e a
  regra que a memoria ja mandava aplicar.

- **O QUE AINDA FALTA, e nao e codigo:** a clausula 12.2 promete primeira
  mensalidade **pro rata die** e `faturas-recorrentes` emite valor cheio. A
  regra nao foi implementada porque o modelo de cobranca e por CLIENTE
  (`clients.valor_mensal`) e a ativacao e por VEICULO: um cliente com dez
  placas ativadas em datas diferentes nao tem "uma" data de ativacao. Qual das
  duas manda e decisao comercial, e escolher no escuro erra a primeira fatura
  de todo mundo. Registrado, nao adivinhado.

- Lint: 0 erros, 207 avisos (no teto).

### v6.8.13 (2026-08-26) - A suite era cara ou coroa, e a guarda contra isso nasceu cega

A suite completa passou a reprovar de forma intermitente, com o nome do teste
**mudando a cada rodada** — o pior tipo de vermelho, porque some quando alguem
vai investigar:

    rodada 1: (verde)
    rodada 2: auth.ratelimit > nao vaza o bloqueio de um IP para outro
    rodada 3: ip-do-cliente > endereco inventado + auth.ratelimit > 429 apos 5

Isolados, os dois arquivos passavam. Juntos, tambem. So quebravam em rodada
cheia. **Nao era uma causa: eram quatro, e duas so apareceram ao consertar as
outras.**

- **CAUSA 1 — a limpeza que dizia isolar era a que quebrava.**
  `limparRateLimit()` era `DELETE FROM rate_limits WHERE action IN
  ('login_ip','login_email')` — **sem WHERE de dono**. E `autenticar()` a chama
  em TODA autenticacao, em **44 suites**. Qualquer vizinho fazendo login
  apagava a contagem que `auth.ratelimit` estava montando: a sexta tentativa
  vinha 401 em vez de 429. O comentario da funcao dizia "isola suites entre
  si"; era ela que quebrava o isolamento. Agora apaga o contador do e-mail
  informado e os IPs que **nao pertencem a nenhuma suite**.

- **CAUSA 2 — duas suites disputando o mesmo endereco.** `ip-do-cliente`
  afirmava que NAO existe linha de auditoria com `203.0.113.9`, e o gerador do
  `auth.ratelimit` percorre `203.0.113.1` ate `.250` gravando na trilha a cada
  login. Uma escrevia o que a outra jurava nao existir.

- **CAUSA 3 — ja existia, e ninguem tinha visto.** `trilha-de-auditoria` marca
  com `198.51.100.77`, que cai DENTRO do sorteio de
  `seguranca.rotas-publicas`. As duas escrevem na mesma trilha.

- **CAUSA 4 — introduzida ao consertar, e pega pela guarda no ato.** Mover
  `ip-do-cliente` para `198.51.100` era colocar dois inquilinos na faixa da
  causa 3. Sao CINCO suites precisando de faixa propria e a RFC 5737 so oferece
  tres /24; as duas ultimas foram para 198.18.0.0/15 (RFC 2544).

- **`test-support/enderecos-de-teste.ts` — a posse num lugar so.** Antes a
  coordenacao era por COMENTARIO: cada arquivo repetia o prefixo a mao com um
  pedido para ninguem muda-lo. Comentario nao e coordenacao — um quarto arquivo
  entrou sem ler e a suite virou cara ou coroa. Quem gera IP le daqui; quem
  LIMPA tambem, e e por isso que a limpeza consegue poupar o que nao e dela.
  O gerador tem contador **por instancia**: com `seq` de modulo compartilhado,
  a segunda suite continuaria a sequencia da primeira e andariam em passos
  diferentes conforme a ordem — instavel do mesmo jeito, por outro caminho.

- **E A GUARDA DE ONTEM ESTAVA CEGA — quarta vez neste projeto.**
  `reativacao-ligada.test.ts` (entregue horas antes, na v6.8.12) jurava remover
  comentarios antes de procurar. **Nao removia nenhum.** O motivo:
  `/\/\/.*$/` nao casa em linha terminada em `\r` — o `.` do JavaScript recusa
  terminador de linha e o `$`, sem a flag `m`, so casa no fim da string — e
  este repositorio e **CRLF**. Ela passava verde aceitando comentario como
  prova de codigo, que e exatamente o defeito que existia para pegar. Igual ao
  byte 0x08 da v6.6.3 e da v6.8.6: caractere invisivel, sintoma verde.
- **`test-support/sem-comentarios.ts`**: uma implementacao, que normaliza o fim
  de linha ANTES de qualquer regex, com teste em LF **e** CRLF — e que guarda a
  versao ingenua dentro do teste, para ninguem "simplificar" de volta.

- **Guarda nova (`enderecos-de-teste.test.ts`)**: nenhum arquivo escreve uma
  faixa reservada a mao; as faixas declaradas nao se sobrepoem; a limpeza de
  rate limit nunca apaga sem dono; cada gerador tem contador proprio. Ela
  afirma sobre a COLHEITA (conta os arquivos varridos e exige que os suspeitos
  conhecidos estejam entre eles) — e foi ela que pegou as causas 3 e 4.

- Suite: 96 arquivos, 1259 testes. Lint: 0 erros, 207 avisos (no teto).

### v6.8.12 (2026-08-26) - Quem paga volta a ser rastreado, e a regua foi desarmada

Saiu da vistoria completa do fluxo operacional feita neste dia (relatorio em
`memory/`): o sistema tem uma metade que roda com volume real — 403 veiculos,
403 montagens, 110 clientes — e uma metade que nunca executou uma transacao.
**A fronteira e exata: termina na montagem e so recomeca na regua.**

A conclusao que so apareceu ao juntar diagnostico e plano: **o fluxo e
percorrivel a mao; ele nao e percorrivel sozinho.** Cada etapa existe e
funciona. O que nao existe sao as transicoes automaticas entre elas.

- **A REGUA FOI DESARMADA EM PRODUCAO** (`dunning_rules.ativo = 0`). Ela estava
  ATIVA, com 7 passos de notificacao ligados e o worker rodando as 09:00 — e
  nao disparava so porque `invoices` = 0. A primeira fatura vencida que alguem
  criasse a colocaria conversando com 110 clientes reais no dia seguinte, sem
  ninguem ter lido os textos em contexto. Reversivel pela propria tela; foi o
  mesmo caminho que ela usa.

- **RUPTURA 3 FECHADA: pagamento confirmado agora reativa o rastreamento.**
  O webhook marcava a fatura como paga e parava ali. Duas linhas de
  `webhooks.routes.ts` prometiam que o pagamento "pode desbloquear rastreador"
  — **eram comentario**. `blockClientDevices` aceitava `suspender: false` desde
  sempre e o unico caminho que o chamava assim era um passo AGENDADO: o
  desbloqueio dependia do calendario, e nao de o cliente ter pago. Na pratica,
  quem pagasse continuava sem ver o proprio veiculo — o pior desfecho possivel
  de uma cobranca, porque acontece DEPOIS de a empresa receber.

- **`dunning.reativacao.ts`, uma peca so, ligada aos CINCO caminhos** que
  marcam fatura como paga (Asaas, Mercado Pago, PayTrackMax, gateway generico e
  baixa manual). Cinco copias divergiriam no primeiro ajuste.

- **As duas guardas sao o que torna isso correto**, e nenhuma estava no pedido:
  - **So reativa quem estava bloqueado.** O bloqueio nao deixa marca local — ele
    poe `disabled: true` na plataforma. Sem a guarda, cada pagamento faria uma
    chamada HTTP POR VEICULO do cliente para reativar quem nunca foi suspenso.
    A evidencia vem de `dunning_executions`, em UMA consulta: perguntar "houve
    bloqueio?" e depois "houve reativacao?" abre a janela em que as duas
    respostas descrevem momentos diferentes.
  - **Nao reativa quem ainda deve.** Cliente com tres faturas vencidas que paga
    UMA continua inadimplente. Reativar no primeiro pagamento ensinaria a pagar
    a mais barata para destravar o servico. A negativa TAMBEM fica registrada:
    quem abrir o historico precisa entender por que o cliente pagou e continuou
    suspenso.

- **Nao lanca, nunca.** O chamador e sempre um webhook: derrubar a resposta
  faria o gateway reentregar, e a reentrega tentaria gravar o pagamento de
  novo. Cliente suspenso e ruim; pagamento reprocessado em laco e pior.

- **A COBRANCA 12x DEIXOU DE SER POSSIVEL — sem escolher a regra.**
  `faturas-recorrentes.ts` selecionava por `valor_mensal > 0` e **nunca lia
  `clients.periodicidade`**. Medido hoje em producao: **12 clientes marcados
  como `anual`**, e para eles `valor_mensal` guarda o valor do ANO. Agora ha
  **lista de permissao** (`mensal` e vazio): o que o worker nao sabe faturar sai
  **sem cobranca e COM aviso em `warn`**. Qual e a regra do cliente anual segue
  sendo decisao comercial — o que mudou e que o silencio deixou de ser opcao.
  Lista de PERMISSAO e nao de bloqueio: no dia em que alguem cadastrar
  `trimestral`, ele fica de fora e aparece, em vez de ser cobrado como mensal
  porque ninguem lembrou de mais um `if`.

- **Guarda nova (`reativacao-ligada.test.ts`): todo caminho que marca fatura
  como paga chama a reativacao — em CODIGO, e nao em comentario.** Ela **remove
  os comentarios antes de procurar**, porque foi exatamente um comentario que
  escondeu esta falha. Os testes de unidade continuariam verdes com a funcao
  nao sendo chamada por ninguem, que era o estado ate hoje. E, seguindo a licao
  do byte 0x08, ela **afirma sobre a colheita**: prova que os arquivos existem,
  que sobrou codigo apos limpar comentarios, e reprova um trecho plantado em
  que a chamada aparece so em comentario.

- **A funcao foi quebrada em duas para caber no teto de lint** — e ficou melhor:
  `decidir()` reune, em ordem, TODAS as razoes para nao reativar. Antes elas
  estavam intercaladas com a acao, e a ultima ficava a trinta linhas da
  primeira. Teto respeitado sem subir teto.

- **O que continua faltando, e nao e codigo:** a empresa tem UM usuario, 1 de 13
  grupos de parametros preenchido, 100 dos 110 clientes sem valor mensal, zero
  tecnicos, zero vendedores e nenhum gateway configurado. Rupturas 1 e 2
  (conclusao da OS e assinatura nao iniciam nada) seguem abertas de proposito:
  dependem de a empresa escolher o gatilho da ativacao, e de o ciclo ter sido
  percorrido a mao uma vez.

- Suite: 93 arquivos, 1243 testes, verde. Lint: 0 erros, 207 avisos (no teto).

### v6.8.11 (2026-08-25) - O worker de faturas nao foi ligado, e o ensaio explica

- **`faturas-recorrentes` continua desligado, por decisao — nao por
  esquecimento.** O comentario do agendador ja separava os jobs em dois grupos:
  ligados sao os que LEEM ou entregam o que ja foi decidido; desligados sao os
  que AGEM, e cuja primeira execucao alcanca todo o passivo de uma vez, sem
  desfazer. Ele cria fatura em nome da empresa.
- **A simulacao (so leitura, a consulta do worker sem o INSERT) mostrou o
  estrago:**

      FATURAS QUE SERIAM CRIADAS: 10        total: R$ 30.132,00
      vencimento 10/08 · hoje e 25          ->  TODAS JA VENCIDAS

  Com a regua ligada horas antes, amanha as 09:00 sairiam D+1, D+5, D+10 e
  D+15 de uma vez para dez clientes reais — incluindo uma PREFEITURA com
  R$ 28.000. E o dia 10 nao e escolha da empresa: e o padrao do codigo, porque
  o cadastro esta vazio.
- **O defeito que a simulacao revelou, e que ninguem procurava:**
  `clients.periodicidade` vale **`anual` em 6 dos 10** clientes com valor, e
  `faturas-recorrentes.ts` **nunca le essa coluna** — le `valor_mensal` e gera
  mensal para todo mundo. Cobraria **doze vezes o valor certo**, todo mes.
- **A aritmetica prova**: R$ 28.000 / 40 veiculos / 12 = **R$ 58,33 por
  veiculo/mes**, que e exatamente o que os clientes de UM veiculo pagam
  (R$ 59 e R$ 60). O valor guardado em `valor_mensal` e anual.
- **E nao ha convencao de vencimento para adotar**: os 13 clientes que tem
  `dia_vencimento` usam NOVE dias diferentes (27, 30, 20, 1, 12, 23, 21, 25, 5).
- **Nada foi ligado e nada foi consertado**: falta a decisao comercial —
  cliente anual recebe UMA fatura por ano, ou DOZE de um doze avos? As duas sao
  defensaveis e mudam o que 40 veiculos da prefeitura pagam.
- Mesmo padrao dos 26 parametros orfaos de 24/08: campo que a tela grava e o
  comportamento ignora. A diferenca e que este custa dinheiro do cliente.

### v6.8.10 (2026-08-25) - O painel ficou com a tela branca, e a culpa foi minha

- **Quatro commits seguidos publicaram um `index.html` quebrado.** Ele apontava
  para `/Program Files/Git/assets/index-*.js`. O navegador pedia esse caminho,
  o nginx nao o encontrava, o **fallback do SPA devolvia o proprio index.html**
  — com `Content-Type: text/html` — e o modulo nao executava. Tela branca para
  quem abrisse o painel limpo.
- **A causa estava documentada desde a v6.0.0** e foi ignorada: `vite build
  --base /` rodado no Git Bash do Windows. O MSYS converte o argumento `/` no
  caminho da instalacao do Git antes de o Vite ve-lo; o `CLAUDE.md` avisa
  "precisa `MSYS_NO_PATHCONV=1`". `npm run build`, sem argumento, ja traz a
  base certa — e foi assim que o defeito apareceu, ao rodar o build do jeito
  que o CI roda.
- **Por que nenhuma guarda pegou.** A vizinha (`public/assets tem so o que o
  index.html referencia`) procura `assets/([A-Za-z0-9._-]+)` para saber quais
  arquivos estao vivos — e esse padrao casa dentro de
  `/Program Files/Git/assets/index-x.js` tao bem quanto em `/assets/index-x.js`.
  Ela conferia o NOME e nunca o CAMINHO.
- **Por que a minha conferencia de deploy tambem nao pegou.** Eu rodava
  `curl ... | grep -oE 'assets/index-[A-Za-z0-9_-]+\.js'` — o MESMO erro do
  detector. E o navegador de quem ja tinha o painel aberto servia o bundle do
  cache: o sintoma so aparece para quem chega limpo. **A verificacao repetia a
  cegueira que deveria denunciar.**
- **Guarda nova**: todo `src`/`href` de `assets` no `index.html` tem de comecar
  em `/assets/`. Exercitada com o caminho quebrado plantado — reprova, e a
  mensagem diz como refazer o build.
- Producao corrigida no ato, antes do commit.

### v6.8.9 (2026-08-25) - Gerar e enviar contrato: o meio do fluxo

- **O RASTOR tinha as duas pontas do contrato e nao tinha o meio.** Modelo em
  Gestao › Contratos de um lado, pagina publica de assinatura do outro, e
  nenhuma tela entre os dois: `POST /contracts/:id/generate` e
  `.../send-whatsapp` existiam desde a **v4.3** sem nada que os chamasse. A
  pagina de assinatura so era alcancavel por um link que ninguem conseguia
  produzir — e o banco confirmava, com `contracts` = 0.
- **`components/GerarContrato.jsx`**: escolhe o cliente, gera, mostra o link e
  enfileira o envio na MESMA janela. Duas telas separadas produziriam contratos
  gerados e nunca enviados — que e o mesmo que nao ter gerado, com a diferenca
  de haver um link de assinatura vivo por ai.
- **Um cliente de cada vez, sem geracao em lote.** Cada contrato e um documento
  que alguem assina; "gerar para todos" produziria 110 links vivos sem ninguem
  ter conferido um sequer.
- **A tela diz ENFILEIRADO, e nao enviado.** `send-whatsapp` grava em
  `whatsapp_queue`; quem envia e o worker `fila-whatsapp`, a cada 30s
  (conferido rodando em producao). Escrever "enviado" seria prometer o que esta
  tela nao viu acontecer — e aponta para o historico, que e onde o envio de
  verdade aparece.
- **Cliente sem e-mail vira AVISO, nao impedimento.** O contrato pode ir por
  WhatsApp, mas a clausula 2ª promete a entrega dos documentos por e-mail —
  quem gera precisa saber antes, nao depois.
- **`GET /contracts/signed` ganhou tela junto.** Sem ela, gerar era um ato sem
  retorno: ninguem via o que foi gerado, se o cliente assinou, nem quando o
  link expira. **Vencido e pendente aparecem diferentes**: mostrar os dois como
  "aguardando" faria alguem esperar por uma assinatura que nao pode mais
  acontecer.
- **A guarda cobrou a saida da excecao sozinha.** `GET /contracts/signed`
  estava em `SEM_TELA_AINDA` desde a manha ("adiado pelo dono"); ao ganhar
  tela, o teste `o que esta em SEM_TELA_AINDA ainda nao tem tela` REPROVOU e
  obrigou a tirar a linha. E exatamente o que a lista existe para fazer:
  excecao que vence nao vira comentario velho.
- Suite: 91 arquivos, 1227 testes, verde. Lint: 0 erros, 207 avisos.

### v6.8.8 (2026-08-25) - O modelo de contrato, e a prova de que ele preenche

- **`contract_templates` = 0 e `contracts` = 0 em producao.** Sem modelo nao ha
  o que gerar, e a pagina publica de assinatura entregue na v6.8.4 nao tinha o
  que mostrar. O dono forneceu um modelo generico multiempresa (626 linhas); a
  entrega o adapta ao sistema e o grava.
- **Cada `[MARCADOR]` virou `{variavel}`.** Onze marcadores de empresa
  (`[RAZAO SOCIAL DA CONTRATADA]`, `[COMARCA/UF]`, `[SITE]`...) passaram a ler
  o Cadastro da Empresa. A diferenca nao e cosmetica: marcador substituido a
  mao CONGELA o dado no dia em que alguem editou o modelo, e corrigir o CNPJ na
  tela nao mudaria o CNPJ do contrato — o defeito exato que a v6.3.0 corrigiu
  quando descobriu que a mesma empresa vivia em duas tabelas.
- **Quatro numeros que ja eram parametro deixaram de ser fixos**: aviso previo
  (13.1 e 13.2), multa e juros de atraso (12.4). Contrato dizendo 2% e a tela
  dizendo outra coisa sao duas verdades sobre a mesma cobranca.
- **O Termo de Adesao se preenche sozinho**: nome, CPF/CNPJ, endereco,
  telefone, e-mail, placa, chassi, marca/modelo, ano, cor, mensalidade, forma
  de pagamento e dia de vencimento. O que a negociacao decide — modalidade do
  equipamento, plano, valores por item — **continua em branco de proposito**:
  preencher com palpite e pior que a linha vazia.
- **As secoes de instrucao sairam.** O modelo trazia um "guia de
  personalizacao" e "notas" explicando, em voz alta, por que clausulas do
  modelo ANTIGO eram abusivas (multa de 10% nula pelo CDC, multa de fidelidade
  de 100%, mencao a crime na cobranca). Leitura util para quem monta o
  contrato, constrangedora dentro do documento que o cliente assina.
- **`[INDICE]` virou IPCA** — e isso e escolha, nao traducao: e o indice
  oficial de inflacao ao consumidor e o mais usado em servico continuado no
  varejo. Fica dito aqui em vez de decidido em silencio.
- **O texto mora em `prisma/modelos/contrato-rastreamento.md`, fora do seed.**
  Contrato de 575 linhas dentro de um `.mjs` viraria uma string que o `git
  diff` mostra como UMA linha; em arquivo proprio, cada clausula alterada
  aparece sozinha na revisao — o minimo para um documento que alguem assina.
- **`referencia`, e nao `nome`, identifica o modelo do seed** (mesma escolha do
  `seed-precos.mjs`): o nome e o que a empresa ve e pode renomear, e casar por
  nome criaria um segundo modelo a cada renomeacao.
- **O seed avisa quais campos do cadastro estao em BRANCO.**
  `variaveisDaEmpresa` devolve string vazia para parametro nao preenchido — nao
  lanca e nao avisa —, e "multa moratoria de %" e clausula quebrada num
  documento com valor juridico.
- **Provado contra producao, sem gravar contrato nenhum**: substituicao com
  cliente e veiculo reais, **zero variaveis sem substituir**, foro resolvido
  para PRESIDENTE PRUDENTE. E o aviso do seed se confirmou: a clausula 17.11
  sai como `Encarregado: **** — ****`, porque a APOLLOSAT nao preencheu o
  encarregado da LGPD.
- **Guarda nova (`modelo-padrao.test.ts`)**: toda `{variavel}` do modelo tem de
  existir na geracao — a troca e um `split().join()`, e o que ela nao conhece
  fica LITERAL no contrato assinado. As chaves sao lidas das TRES fontes de
  codigo (rota, apelidos de empresa e catalogo), e nao de lista escrita a mao —
  que foi como `variaveisDaEmpresa` ja envelheceu uma vez. Cobra tambem que
  nenhum colchete sobre, que as secoes de instrucao nao voltem, e que a
  clausula "isto NAO e seguro" continue no texto: e a defesa central deste
  contrato, e a confusao mais cara do setor.
- **Ainda falta o botao.** `POST /contracts/:id/generate` e `.../send-whatsapp`
  seguem sem tela (declarados em `SEM_TELA_AINDA`): o modelo existe e a
  geracao funciona, mas pelo painel ninguem consegue gerar nem enviar.
- Suite: 91 arquivos, 1227 testes, verde. Lint: 0 erros, 207 avisos.

### v6.8.7 (2026-08-25) - A regua de cobranca passa a existir, desligada

- **`dunning_rules` = 0 em producao.** Nao era esquecimento de codigo: a regua
  ACONTECE com o cliente final — manda WhatsApp, manda e-mail e pode suspender
  o rastreamento —, e "quando avisar, quando bloquear, por qual canal" e
  decisao comercial. Ela nasce agora porque o dono decidiu, e
  `prisma/seed-regua.mjs` registra QUAL decisao foi.
- **Cadencia escolhida** (padrao do setor): D-3, D0, D+1, D+5 por WhatsApp;
  **D+10 por e-mail**, que e o primeiro toque com cara de cobranca formal e o
  que deixa prova escrita; D+15 e D+20 avisando da suspensao, com o prazo dito.
- **Tres fatos foram levantados ANTES de perguntar, e dois mudaram a resposta:**
  - `TRACKING_SOMENTE_LEITURA=true` no `.env` de producao — a acao `bloquear`
    **falharia sempre**, e passo que so sabe falhar ensina a ignorar o
    historico. O passo de suspensao entrou **desligado**.
  - a APOLLOSAT so tem integracao de **WhatsApp** ativa (o e-mail sai pelo
    servidor da plataforma). **SMS ficou de fora**: canal nao configurado falha
    toda vez.
  - o agendador roda a regua sozinho, com `dry_run: false`, para toda empresa
    com `ativo = 1`. Regua ligada manda mensagem **de verdade**.
- **A regua nasce DESLIGADA**, e o seed diz isso na saida. Como nao ha nenhuma
  fatura no sistema, nada dispararia hoje de qualquer forma — mas assim a
  primeira fatura criada nao vira mensagem sem alguem ter lido os textos.
- **Reexecutar o seed NAO desliga o que alguem ligou.** `ativo` fica de fora do
  `update`, na regua e nos passos: ligar pela tela e uma decisao, e um script
  nao a desfaz pelas costas. E empresa que ja montou regua PROPRIA (outro nome)
  nao e tocada — sobrescrever seria trocar a politica de cobranca de um negocio
  a partir de um script.
- **Guarda nova (`regua-padrao.test.ts`): toda `{variavel}` das mensagens tem
  de existir.** `renderMessage` devolve a chave CRUA quando ela nao existe —
  nao lanca, nao avisa, nao registra. Uma letra trocada vira
  "Ola, {cliete_nome}!" no WhatsApp de 110 pessoas. Ja aconteceu aqui, com
  `{telefone}` contra `{numero}`.
- A guarda le o SEED como texto, e nao uma copia dos textos: copia criaria duas
  verdades, e o teste seguiria verde sobre a mensagem velha. Ela tambem cobra
  que a regua e o passo de bloqueio **nasçam desligados** — transformar a
  decisao em acidente exigiria mudar o teste junto. Exercitada: com
  `{cliete_nome}` plantado, reprova.
- Suite: 90 arquivos, 1222 testes, verde. Lint: 0 erros, 207 avisos.

### v6.8.6 (2026-08-25) - As 46 rotas que nenhuma tela chamava

- **A guarda de ontem media a coisa errada, e por isso nao achou nada.** Ela
  comparava PREFIXO (`/clients`), entao toda sub-rota de um modulo que ja tinha
  tela passava batido — e era exatamente ali que as orfas estavam. Trocada por
  comparacao de CAMINHO INTEIRO, segmento a segmento, com entendimento do hook
  generico (`useCrud('/plans')` cobre `/plans` e `/plans/:id`). Sem isso o
  ruido seria de 98 falsas orfas.
- **Direcao B, nova: tela que chama rota que nao existe.** Depois da
  autenticacao isso e 404, o `catch` da tela engole, e o clique nao faz nada —
  sem erro visivel. Ela achou o defeito abaixo no primeiro minuto.
- **A tela de Notificacoes nunca funcionou, em QUATRO lugares ao mesmo tempo:**

  | a tela lia | o backend manda | efeito |
  |---|---|---|
  | `n.titulo` | `assunto` | titulo em branco, sempre |
  | `n.lida` | `status` (`lido`) | tudo aparecia como nao lida |
  | `data.data?.count` | `{ unread }` | cracha travado em zero |
  | `PUT /notifications/:id` | `POST /:id/read` | o botao dava 404 |

  Ninguem percebeu porque `notifications` esta VAZIA em producao: a tela nunca
  teve o que mostrar, entao nunca teve como parecer errada.

- **E a direcao B NASCEU CEGA — terceira vez neste projeto pelo mesmo byte.**
  O `\\b` do regex virou **0x08 (backspace)** ao passar por shell, e backspace
  nao existe em codigo-fonte: zero chamadas extraidas, zero quebradas, teste
  verde. Igual a v6.6.3 (portabilidade) e a versao por prefixo desta mesma
  guarda. O que permitiu descobrir: o auto-teste provava o CASADOR, nao o
  EXTRATOR. Agora ele afirma sobre a COLHEITA (quantas chamadas foram
  extraidas, e se uma conhecida esta entre elas), e ha uma varredura por
  CODIGO de caractere — nao por regex, que precisaria conter um caractere de
  controle para procurar caractere de controle.
- **Falso positivo tambem foi tratado como defeito.** `WhatsApp.jsx` TERMINA em
  `App.jsx`, e o filtro por trecho engolia a tela inteira — quatro orfas
  falsas. E caminho com `${encodeURIComponent(x)}` nao era colhido, porque a
  classe de caracteres nao aceitava parenteses. Guarda que grita a toa e
  guarda que sera desligada.

**As 40 rotas que ganharam tela**

- **Financeiro** — dar baixa em conta a pagar e em fatura; calcular multa,
  juros e desconto de pontualidade (que a empresa configurava desde a v6.3.0 e
  **nunca via o efeito**); lista de vencidas com dias de atraso vindos da rota
  propria, e nao recalculados na tela.
- **Suporte** — responder e fechar chamado. Um modulo de suporte em que nao se
  responde e um modulo que nao existe.
- **Cliente** — a ficha ganhou abas: historico, anotacoes (ler e escrever),
  pagamentos e chamados. As quatro respondem a mesma pergunta pratica, e por
  isso ficam no mesmo lugar.
- **Rastreamento** — detalhe da ultima posicao por veiculo e eventos (ignicao,
  alarme, cerca, bateria): era a UNICA leitura de `tracking_events` no sistema,
  e ninguem a fazia.
- **Geocercas** — vincular e desvincular veiculos. A cerca vem da plataforma
  (por isso a tela nao a edita), mas **quais veiculos ela cobre e do RASTOR**:
  `geofence_vehicles` so existe deste lado. Cerca sem veiculo vinculado nao
  dispara alerta nenhum, e nada na tela explicava por que.
- **Agenda** — mover uma OS para cima/baixo na rota do dia. O cabecalho do
  proprio `Agenda.jsx` LISTAVA `/agenda/reorder` entre os endpoints usados, e
  nenhuma linha o chamava: comentario que mente e pior que comentario ausente.
- **Regua** — ligar/desligar e remover a regua. Criava-se regua e editavam-se
  passos, mas a regua em si nao podia ser DESLIGADA pelo painel — e desligar e
  o que se quer as pressas quando a cobranca automatica comeca a mandar
  mensagem errada para a base inteira.
- **Auditoria** — a historia de UM registro, juntando `trilha_de_auditoria` e
  `motivos_de_acao`. E a pergunta que se faz de verdade: nao "o que aconteceu
  hoje", mas "o que aconteceu com ESTE cliente", que e como a reclamacao chega.
- **Precos (master)** — consumo do mes por empresa, criar pacote, e o catalogo
  de modulos alimentando o formulario (a unidade sai dele: "franquia 100"
  significa coisas diferentes em notas, mensagens e consultas de placa).
- **Ainda**: desvincular chip do rastreador (havia como vincular e nao como
  desfazer); puxar UM rastreador da plataforma por nome/placa/IMEI; conferir o
  historico do gateway de SMS contra o local; enviar ARQUIVO por WhatsApp;
  comissoes pagas com o numero de quantas foram.
- **`POST /auth/logout` passou a ser chamado** — nao porque invalide token
  (JWT e stateless, e o controlador diz isso), mas porque a trilha de auditoria
  respondia "quem entrou" e nao respondia "quem saiu, e quando".

**As quatro rotas que MORRERAM**

Tela nao era a resposta certa para todas. Codigo morto que parece vivo e pior
que codigo faltando:

- `GET /sms/balance` — devolvia `{ creditos }`, exatamente o que `/sms/status`
  ja devolve, porque aquele tambem chama `svc.balance()`.
- `POST /devices/:id/assign` — montava rastreador + chip + veiculo, o mesmo que
  `POST /vehicle-assembly`, que e o que a tela Montar Veiculo usa.
- `POST /service-orders/:id/cancel` — `ctrl.cancel` e `ctrl.destroy` chamavam a
  MESMA funcao: era um segundo nome para `DELETE /service-orders/:id`.
- Os controladores orfaos sairam junto: trocar rota morta por funcao morta nao
  e limpeza.

**O que ficou declarado, com o motivo escrito**

Nove rotas em `SEM_TELA_AINDA`, cada uma com a decisao e a data — e um teste
que reprova quem deixar a excecao vencida na lista:

- gateway de cobranca e contrato (adiados pelo dono em 25/08);
- modulo fiscal (sem uso em producao);
- **corte de motor** — o codigo ja dizia que nao ter tela foi decisao, nao
  esquecimento; agora isso e cobrado por teste;
- **historico de rota** — depende de ligar a gravacao de `position_history`;
- `/sync/clients` e `/sync/geofences` — 164 linhas duplicando
  `sincronizarCadastros`. **Nao apagadas** porque provar equivalencia exige
  rodar as duas contra um Traccar real; o teste diz o que conferir antes.

**Base nova no `CrudPage`**: acoes por linha (`rowActions`), com pergunta
opcional (para "responder chamado"), faixa de erro PROPRIA acima da tabela — a
acao acontece com o modal fechado, e `formError` so aparece dentro dele — e
faixa de aviso para acao que apenas consulta. A coluna de acoes passou a
existir tambem em tabela `readOnly`, que foi o que destravou Geocercas.

- Suite: 89 arquivos, 1215 testes, verde. Lint: 0 erros, 207 avisos.

### v6.8.5 (2026-08-25) - Os dois canais falam, e o financeiro nunca falou

- **WhatsApp e e-mail foram exercitados de verdade, pela primeira vez.** Envio
  real pelo ZapMax da APOLLOSAT (HTTP 200, "Mensagem enviada") e e-mail real
  pelo relay da plataforma, provando o **remetente** — que era a duvida que
  sobrava, porque conexao e senha ja estavam provadas e relay recusa remetente.
  O ZapMax nao tem endpoint de entrega: 200 diz que o provedor aceitou, nao
  que chegou.
- **O financeiro NUNCA rodou, e isso nao era "falta a credencial".** Conferido
  nos DOIS bancos (PostgreSQL de producao e MariaDB legado): `invoices` 0,
  `payments` 0, `contracts` 0, `subscriptions` 0, `dunning_rules` 0. Com a
  credencial do Asaas na mao nada seria cobrado — **nao ha fatura para cobrar
  nem regua dizendo quando**.
- **`exercitado: true` do Asaas era falso.** O registro afirmava "roda em
  producao ha meses"; a idade do adaptador tinha sido lida como prova de uso.
  Agora `false`, com o numero que desmente e o aviso que a tela mostra. E o
  defeito exato que o campo nasceu para impedir (v6.7.0), cometido **na
  entrada que servia de referencia para as outras quatro**.
- **`/privacidade` — a LGPD ganhou tela.** As tres rotas existiam so por `curl`
  desde 24/08. Levantamento (aberto a qualquer perfil, `consentimento`
  destacado por ser a unica base que o titular revoga) e Direitos do titular
  (admin), com dossie em **JSON** — o art. 18, V pede formato estruturado, e
  achatar o aninhado em CSV perderia justamente a estrutura. A tela diz que a
  eliminacao **nao apaga tudo**: prometer isso e manter o que a lei obriga a
  guardar e pior que nao prometer.
- **`/portal/fatura/:token` — a fatura que o cliente abre.** O link da regua
  apontava para `/portal/faturas/{id}`, e o defeito maior nao era a tela
  faltando: era o **id sequencial**. Mesmo com a pagina no ar, trocar um digito
  abriria a cobranca de outro cliente. O portal existente nao servia — ele
  exige `X-Tenant-Token`, segredo DA EMPRESA, que numa pagina de navegador
  viajaria dentro do JavaScript. Entao `invoices.token_publico`, gerado **sob
  demanda**: fatura que ninguem cobrou nao precisa de porta aberta.
- **Fatura paga responde 200 dizendo que esta paga**, e nao 422: a mensagem da
  regua continua no WhatsApp depois do pagamento, e tela de erro faria parecer
  que o pagamento nao foi reconhecido. E paga nao mostra PIX nem boleto —
  oferecer meio de pagamento a quem ja pagou e convite a pagar duas vezes.
- **A simulacao da regua quase passou a escrever no banco.** `montarVariaveis`
  roda ANTES do `if (!ctx.dryRun)`; a versao ingenua gravaria token em toda
  fatura que a simulacao apenas examinou. Simulacao que altera dado deixa de
  ser simulacao. Ha teste so para isso.
- **Guarda nova (`rotas-com-tela.test.ts`): todo prefixo de rota do backend tem
  de ser citado por alguma tela.** Tres excecoes declaradas (webhooks, bot,
  health) — portas para outro programa, nao para pessoa.
- **E ela NASCEU CEGA, pega no ato de exercitar.** Passou verde com a tela de
  Privacidade apagada, porque `Sidebar.jsx` tem `path: '/privacidade'` e a
  busca por texto casou com o item de MENU. Como o menu quase sempre repete o
  caminho da API, a guarda inteira media "o menu tem um item" — e menu
  apontando para pagina que nao chama nada e o defeito que ela existe para
  pegar. Navegacao saiu da busca. Mesma licao do byte 0x08 da v6.6.3: guarda de
  texto que ninguem exercitou e indistinguivel de guarda satisfeita.
- **`SEM_TELA_AINDA` ficou vazia** — o unico morador saiu no mesmo dia em que
  entrou.
- **O saldo de placas devolvia a CREDENCIAL, e para quem nao devia.** Duas
  falhas na mesma rota, achadas ao ir construir a tela que faltava:
  - `/plates/saldo` repassava a resposta do fornecedor inteira, e o wdapi2
    **ecoa o token**: `{"qtdConsultas":1396,"token":"ee8f..."}`. Qualquer admin
    de qualquer empresa levava embora a credencial — que nao e da empresa
    dele: `PLATE_API_TOKEN` e UMA variavel de ambiente da plataforma, usada por
    todos os tenants. Quem a copiasse consultaria placas na conta do dono ate
    acabar o credito, e o unico rastro seria o saldo caindo sem consulta
    correspondente. Agora sai **lista de permissao** (`qtdConsultas` e mais
    nada): `delete corpo.token` resolveria hoje e falharia no dia em que o
    fornecedor acrescentasse `apiKey`.
  - **O perfil estava invertido.** Era `requireProfile('admin')`, e
    `requireProfile` nao da passe livre ao super_admin. O saldo do fornecedor
    — contratado pelo DONO, gasto por todas as empresas juntas — aparecia para
    o admin de cada empresa cliente e **nao aparecia para o dono**. Alem de
    inutil para quem via, expunha o volume de negocio de quem vende a quem
    compra. Passou a `super_admin`, com cartao no Painel Master: sem tela, o
    credito acabaria em silencio e a consulta de placa pararia sem ninguem
    saber por que.
  - O teste usa o **corpo real** capturado de producao, e nao um inventado —
    foi ele que revelou o problema, porque ninguem tinha olhado a resposta.

- **O erro de lint era defeito.** `require-atomic-updates` em
  `conferir-email.ts`, solto entre 219 avisos: `ultima` so e gravada DEPOIS de
  todas as conexoes, entao duas chamadas simultaneas passam as duas pela guarda
  de 24h e abrem conexao as duas — anulando a garantia de "uma conexao por
  servidor por dia", que existe porque N autenticacoes identicas sao, para o
  provedor, indistinguiveis de quem testa credencial. A rota de saude e o vigia
  chamam a mesma funcao, e o vigia acorda a cada 10 min. Corrigido com promessa
  compartilhada e `finally` que limpa ganhando ou perdendo — rodada que falhou
  e deixou a marca de pe travaria a verificacao para sempre, com sintoma de
  silencio. Lint: **0 erros**.

- **O teto de lint estava estourado antes desta entrega, e `npm run lint`
  falhava.** Medido num worktree do HEAD: **1 erro e 212 avisos**, contra o
  teto de 207 declarado em `package.json`. A entrega anterior anunciou "0
  erros, 207 avisos" e nao reconferiu depois das ultimas mudancas. Voltou a
  **0 erros / 207 avisos**, no teto exato — o erro virou correcao de verdade
  (a corrida acima) e os tres `no-await-in-loop` de `conferir-email.ts`
  ganharam `eslint-disable` COM o motivo: sao sequenciais de proposito, porque
  paralelizar abriria a rajada de autenticacoes que o arquivo existe para
  evitar.

### v6.8.4 (2026-08-25) - O contrato podia ser assinado por curl, e por mais ninguem

- **A pagina publica de assinatura NAO EXISTIA.** A API estava pronta desde a
  v4.3 e nenhuma tela a consumia. O link que ia por WhatsApp era montado assim:
  `(input.base_url ?? '') + '/api/contracts/sign/' + token`. Como **nada** no
  painel manda `base_url` (conferido), o cliente recebia o texto
  `/api/contracts/sign/abc123` — caminho relativo, que aplicativo de mensagem
  nenhum transforma em link. Com dominio, apontaria para a rota da API, que
  responde JSON.
- **O dominio vinha do CORPO DA REQUISICAO.** A correcao de 21/08 (`APP_URL`)
  pegou tres links que vao ao cliente — fatura, NPS, indicacao — e deixou o
  QUARTO de fora. `linkDeAssinatura()` entrou ao lado dos outros.
- **`/portal/contrato/:token`**, publica, sem login: o documento vem ANTES dos
  campos, nome e CPF ja preenchidos do cadastro, e o aviso de que a assinatura
  registra o IP aparece ANTES de assinar. Contrato ja assinado abre a
  confirmacao, e nao uma tela de erro — quem clica duas vezes nao errou.
- **`base_url` continua aceito e IGNORADO**: recusar devolveria 422 a uma
  integracao antiga por um campo que agora nao muda nada.
- **Guarda nova (`links-publicos.test.ts`): todo link que o backend manda ao
  cliente tem de ter rota no painel.** Ela achou o SEGUNDO orfao no mesmo dia —
  `linkDaFatura` aponta para `/portal/faturas/:id`, que o painel nao serve. E o
  link da REGUA DE COBRANCA: hoje quem clica em "pague sua fatura" cai no
  login. Registrado em `SEM_TELA_AINDA` com o motivo, e a guarda cobra que a
  excecao continue verdadeira — no dia em que a tela nascer, o teste falha e
  obriga a tirar da lista.
- Suite: 86 arquivos, 1192 testes, verde.

### v6.8.3 (2026-08-25) - O e-mail ainda autentica? A pergunta que so a conexao responde

- **As guardas de e-mail enxergavam AUSENCIA, nao RECUSA.** `empresa_sem_smtp` e
  `integracao_ativa_incompleta` acusam servidor faltando e campo em branco. O
  caso que aparece depois que o sistema esta funcionando — senha trocada no
  provedor, conta suspensa, IP bloqueado por reputacao, `secure` na porta
  errada — passa pelas duas: a tela diz "configurado", as guardas ficam em
  ZERO, e nenhum e-mail sai.
- Provado no mesmo dia: com `secure` marcado na 587, tudo preenchido e o vigia
  limpo, nada saia.
- **`workers/conferir-email.ts`** abre a conexao de verdade e acusa quem
  recusou, **com o motivo que o servidor deu** — "recusou" sem o texto do
  provedor manda o operador adivinhar entre senha, conta e reputacao.
- **Uma conexao por SERVIDOR, e nao por empresa**: com o servidor da
  plataforma, todas as empresas usam a mesma conta, e conferir uma a uma
  abriria N autenticacoes identicas ao mesmo relay — que e, para o provedor,
  indistinguivel de abuso.
- **Uma vez por dia**, e nao a cada rodada do vigia (10 min): 144
  autenticacoes diarias sem nada a enviar e o padrao de quem testa credencial,
  e alguns provedores bloqueiam por isso. O intervalo vive em memoria e zera no
  restart, de proposito — deploy e quando a configuracao muda.
- **Timeout de 20s por conexao**: servidor que aceita a porta e nao responde ao
  handshake penduraria a rodada inteira, e as outras seis verificacoes parariam
  junto.
- **A identidade do servidor nao carrega a senha** (`host:porta:modo:usuario`).
  Ela vai para log e para a mensagem do alerta; uma impressao com a senha
  acabaria no primeiro `console.log` de alguem. Ha teste so para isso.
- **O ponto cego, escrito no codigo**: se o canal de aviso for o proprio
  e-mail, o alerta de "o e-mail parou" nao sai. Por isso o Telegram existe ao
  lado, e por isso o defeito tambem aparece na rota de saude, que um monitor
  externo le sem depender de nenhum dos dois.
- Suite: 85 arquivos, 1184 testes, verde.

### v6.8.2 (2026-08-25) - Um servidor de e-mail para todas as empresas

- **Nenhuma empresa tinha SMTP, e nenhum e-mail jamais saiu** — com
  `envio-da-cobranca.ts` prometendo "e-mail SEMPRE, sem custo". Empresa nova
  nascia muda e continuava muda ate alguem lembrar de abrir uma tela que ela
  nao sabe que existe.
- **`SMTP_HOST/PORT/USER/PASS/FROM` viraram o servidor da PLATAFORMA.** Nao sao
  variaveis novas: ja existiam para o alerta do vigia a equipe — e nunca foram
  preenchidas em producao, entao aquele canal tambem nunca funcionou. Uma
  configuracao resolve os dois; duplicar em `SMTP_PADRAO_*` criaria duas
  verdades sobre a mesma conta e a chance de rotacionar so uma.
- **Uma credencial, e nao uma por empresa.** Gravar a mesma senha em N linhas de
  `tenant_integrations` da N lugares para trocar no dia da rotacao, e a empresa
  esquecida para de enviar SEM SINTOMA — porque o sintoma e silencio.
- **A linha da empresa sempre ganha**, e linha INCOMPLETA nao cai no servidor da
  plataforma: o e-mail sairia por outro remetente e ninguem entenderia por que.
- **`secure` sai da PORTA** (465 = TLS direto), sem campo proprio — e o campo
  que mais se erra, e errar da `wrong version number`, que parece erro de senha.
- **`SMTP_PASS` aceita `ENC:`**, cifrada com a APP_KEY como o `JWT_SECRET`.
- **O cartao da tela ganhou um TERCEIRO estado**: "servidor da plataforma".
  Dizer "nao configurado" para empresa cujo e-mail funciona seria repetir o
  defeito de mostrar o ultimo galho do fallback como se fosse resposta.
- **O vigia para de acusar `empresa_sem_smtp`** quando o servidor da plataforma
  existe: alerta que nunca zera leva os outros seis para o lixo junto.
- **O cache de conexao SMTP ignorava `secure`** (defeito irmao, mesmo dia): a
  primeira empresa a configurar marcou TLS na 587, o teste falhou com
  `wrong version number`, ela desmarcou, testou de novo — e falhou IDENTICO,
  porque host, porta, usuario e senha nao mudaram e o transporter velho voltou
  do cache. A conclusao natural seria "meu servidor esta errado", com a
  configuracao ja certa.
- Suite: 84 arquivos, 1179 testes, verde.

### v6.8.1 (2026-08-25) - O rate limit contava o mundo inteiro como UM IP

- **A primeira linha que a trilha gravou em producao trouxe `ip = 172.18.0.1`**,
  o gateway do Docker. A fila tem DOIS proxies (cliente → nginx do HOST →
  container `rastor-web` → API) e `trust proxy` estava em **1**: o Express
  descartava so o socket e devolvia o ultimo item do `X-Forwarded-For`, que e o
  endereco que o `rastor-web` anexou.
- **O limite de login e por IP** (5 a cada 5 min). Com um IP so para todo
  mundo, cinco senhas erradas de qualquer pessoa **travavam o login de todas as
  empresas**: o freio contra forca bruta virou o jeito mais barato de derrubar
  o painel. Valia igual para as quatro rotas publicas e para o portal.
- **Ninguem tinha visto porque o IP nunca aparecia**: era usado so para CONTAR.
  A trilha foi o primeiro lugar que o mostrou a um humano.
- O aviso estava escrito em `ip-do-cliente.ts` desde 19/08 ("se um dia houver
  mais de um proxy, o numero precisa acompanhar") e ja havia dois desde sempre.
  `auth.ratelimit.test.ts` descrevia a MESMA fila errada — cadeia de um proxy
  so —, e por isso a suite inteira concordava com o defeito.
- `src/core/ip-do-cliente.test.ts` novo, conferindo pela trilha (unico lugar
  onde o valor resolvido fica gravado). Exercitado contra o codigo antigo: com
  `1` os dois testes reprovam.
- Suite: 84 arquivos, 1171 testes, verde.

### v6.8.0 (2026-08-25) - "Quem alterou isto" passa a ter resposta

- **Nao havia trilha de auditoria.** Havia dois pedacos, e nenhum dos dois era
  uma: `motivos_de_acao` cobre so inativar/excluir/reativar, e so quando a tela
  manda o motivo; `client_status_history` cobre so o ciclo de vida do cliente.
  Alterar preco, trocar credencial de gateway, dar baixa em fatura, eliminar
  titular pela LGPD ou disparar WhatsApp para a base inteira **nao deixavam
  rastro nenhum no banco** — os dois ultimos saiam por `logger.warn`, que some
  no primeiro `docker compose down -v`.
- **`trilha_de_auditoria` + `middleware/trilha-de-auditoria.ts`**, montado
  ANTES ate das rotas publicas: as tres perguntas mais caras de uma auditoria
  acontecem sem sessao no painel — quem TENTOU entrar, quem assinou o contrato
  pelo link, e qual webhook marcou a fatura como paga.
- **A decisao que define a tabela: `campos` guarda NOME de campo, nunca valor.**
  Copiar o corpo poria `api_key`/`senha` (que vivem cifradas) em texto puro numa
  tabela que a tela mostra, e deixaria o CPF de um titular eliminado pela LGPD
  vivo aqui depois de a empresa responder que apagou. **O custo, dito na cara: a
  trilha nao diz o valor ANTERIOR.**
- **So o que muda estado.** GET viraria log de navegacao. Sucesso sempre; falha
  so em 401/403, que e evento de seguranca — 404 e 422 sao erro de digitacao.
- **O login anota a identidade de dentro do handler** (`anotarNaTrilha`): a rota
  e publica e o evento mais consultado da trilha entraria anonimo. Tentativa
  NEGADA guarda so o e-mail digitado — atribuir empresa pelo e-mail seria
  acreditar no que quem tentou entrar escreveu.
- **Guarda de TEXTO sobre `app.ts`**, alem dos testes de efeito: o gravador nao
  e chamado por rota nenhuma, e o que o faz cobrir tudo e a POSICAO dele.
  Movido para baixo, login e webhook saem da trilha **sem nada quebrar**.
- **Tela `/auditoria`** (admin da empresa e master), com filtros vindos do que
  EXISTE na trilha, exportacao e o limite escrito na propria tela. A trilha
  nasceu junto da tela de proposito — tabela que so se consulta por `psql` nao
  e prestacao de contas.
- **A guarda da LGPD reprovou a primeira versao, e estava certa**: `ip` e
  `usuario_nome` nao estavam no detector de coluna de pessoa. Catalogo e
  detector discordando e o comeco de um levantamento que descreve outro sistema.
- **Um teste que era cara ou coroa** apareceu de raspao:
  `diasAte(daquiA10Dias)` sem `agora` explicito virava 9 quando um milissegundo
  passava entre as duas leituras de relogio. Passava na maquina ociosa.
- Suite: 83 arquivos, 1169 testes, verde. Lint: 0 erros, 207 avisos.

### v6.7.0 (2026-08-23) - Os quatro gateways saem do papel

- **Efi, Mercado Pago, Cora e Banco Inter agora tem adaptador.** Cada um
  traduz o proprio vocabulario e nada fora dele sabe que existe. 94 testes
  novos, todos sobre cliente FALSO.
- **`exercitado` virou campo do registro.** `implementado` respondia duas
  perguntas ao mesmo tempo — "existe codigo?" e "esse codigo funciona?" — e
  elas se separaram quando os adaptadores passaram a ser escritos ANTES de
  haver conta. Os quatro estao `implementado: true, exercitado: false`: a
  traducao esta provada, os nomes de campo nao. Sem o campo, esse codigo
  ficaria indistinguivel do Asaas, que roda em producao ha meses. A tela mostra
  **tres** estados (em producao / nao homologado / em breve), e uma guarda
  exige que gateway ligado e nao exercitado avise por escrito.
- **`interpretarWebhook` e `resolverWebhook` eram CODIGO MORTO.** Definidas na
  v6.6.0, nada em producao as chamava — so os testes. Um gateway novo emitiria
  cobranca e nunca ficaria sabendo que ela foi paga: a fatura ficaria pendente
  para sempre, com a regua perseguindo quem ja pagou.
- **`webhook-de-gateway.ts` trata qualquer gateway por contrato**, em rota
  propria (`/webhooks/cobranca/:gateway/:tenantId`). Separada de
  `/webhooks/payments` porque aquela detecta o provedor pelo FORMATO do corpo —
  e **a Cora manda o corpo VAZIO**: nao ha como distinguir "Cora" de
  "requisicao malformada" olhando um POST sem conteudo.
- **A decisao de seguranca: SEMPRE consultar.** Nenhum dos tres novos tem
  assinatura verificavel. Sem assinatura, acreditar no corpo significa que
  qualquer POST bem formado marca fatura como paga — o defeito exato de 19/08
  no MercadoPago e no PayTrackMax. Consultando, a notificacao forjada nao
  consegue nada. Custa uma chamada HTTP por notificacao; e o preco de nao ter
  assinatura. Tres testes provam, um por gateway.
- **Bloco comum**: mTLS em `http-client.ts` (PEM em string — a chave vive
  cifrada no banco, nao em disco; um `Agent` por certificado, com a impressao
  sha256 como chave de cache) e `cache-de-token.ts` por `(gateway, tenant)` —
  token por PROCESSO faria a segunda empresa cobrar na conta da primeira, **sem
  erro nenhum**, porque do ponto de vista do gateway a requisicao esta
  autenticada.
- **O certificado que vence sozinho entrou no vigia.** O do Inter vale 1 ano e
  **nao renova no lugar**: vencido, exige gerar aplicacao nova. A cobranca
  pararia num dia futuro sem ninguem ter mexido em nada, e o erro apareceria
  como "socket hang up", que nao parece problema de credencial.
- **Armadilhas que ficaram escritas no codigo**: Cora e Efi contam em CENTAVOS
  INTEIROS, Mercado Pago e Inter em REAIS — e os quatro sao vizinhos de pasta;
  o carne da Cora leva ~40s e precisa de timeout de 90 (o padrao marcaria como
  falha um carne que deu certo, e a retentativa criaria um segundo); o
  `seuNumero` do Inter cabe 15 caracteres; o vencimento do Mercado Pago vai no
  FIM do dia com fuso `-03:00` explicito.
- **O Mercado Pago emite por `/v1/payments`, e nao pela Orders API** que a
  pesquisa recomendara: o webhook casa `data.id` (id do PAGAMENTO) contra
  `invoices.provider_id`, e a Orders API devolveria id de ORDEM. **Ler a
  documentacao do fornecedor nao bastou — foi preciso ler o que o proprio
  sistema ja faz.**
- **Guardas novas**: campo de credencial declarado tem de existir como coluna
  de `tenant_integrations` (declarar `campo: 'certificado'` daria um campo que
  o operador preenche, a tela salva e o adaptador nunca le); nenhum gateway usa
  a mesma coluna duas vezes; todo gateway tem endereco de webhook valido.
- Suite: 72 arquivos, 1021 testes, verde. Lint: 0 erros, 208 avisos.
- Pesquisa em `memory/gateways_de_cobranca_pesquisa_api.md`; o que falta (18
  itens, TODOS dependentes de conta aberta) em
  `memory/gateways_checklist_implementacao.md`.

### v6.6.3 (2026-08-23) - A guarda cega, e quatro motivos deduzidos

- **A guarda de portabilidade nunca casou com nada.** O regex que procura
  dominio fixo em `frontend/src` e `mobile/src` tinha o byte **0x08**
  (backspace literal, invisivel no editor) onde deveria ter a ancora `\b`.
  Backspace so casa com backspace, que nao existe em codigo-fonte — a
  verificacao **nasceu cega na v6.6.1**, exatamente a entrega que a anunciou
  como "passou a cobrir o frontend e o mobile". A copia de cima (backend)
  sempre esteve certa; ao duplica-la, o byte se perdeu.
- **Nada acusou porque o sintoma de um teste cego e o mesmo de um teste
  satisfeito.** Quem revelou foi o ESLint (`no-control-regex`), o unico ERRO
  de lint do projeto — solto entre 208 avisos, passou dois dias parecendo
  ruido. Lint agora: **0 erros**, 208 avisos. Corrigida, a guarda foi
  exercitada contra um dominio fixo plantado, reprovou, e o codigo real segue
  limpo.
- **Os quatro gateways nao implementados diziam o mesmo motivo**: "aguarda
  credencial de homologacao". Frase deduzida, nunca conferida, e **errada em
  dois casos**: a **Efi** nao exige certificado para cobranca (o P12 e da API
  Pix, que e outra) e a homologacao dela abre sozinha; o **Inter** TEM sandbox,
  o que falta e a conta PJ. Motivo errado nao e detalhe de texto — ele aparece
  na tela do operador e ordenou a fila de trabalho para longe do gateway de
  menor atrito.
- **Uma constante `PLANEJADO` descrevia quatro gateways diferentes.** Com
  `carne: false` e `assinatura: false`, ela so acertava o Inter: a Cora faz
  carne de 24 parcelas, a Efi faz carne, assinatura e cartao, o Mercado Pago
  faz assinatura. **Default compartilhado entre coisas diferentes nao economiza
  linha: apaga a diferenca** — e a tela de Cobrancas le exatamente isso para
  decidir o que oferecer. Cada um declara o proprio agora.
- **As credenciais cabiam nas colunas o tempo todo.** `integrations.routes.ts`
  cifra `api_key`, `api_secret`, `senha` e `token` — as quatro que Cora (3
  valores) e Inter (4) precisam. A conclusao de que "nao cabia" veio de olhar
  so o NOME das colunas: `senha` nao parece campo de chave privada, mas e
  cifrado igual.
- **Tres guardas novas**: registro x adaptador declaram as mesmas capacidades
  (montada sobre cliente falso, porque `montar()` devolve `null` sem
  credencial e o teste passaria sem comparar nada); cada gateway nao
  implementado da um motivo PROPRIO (dois iguais denunciam copia em vez de
  apuracao); e a prova de que a primeira enxerga.
- **Pesquisa das quatro APIs** em `memory/gateways_de_cobranca_pesquisa_api.md`
  e a ordem de implementacao em `memory/gateways_checklist_implementacao.md`.
- Suite: 65 arquivos, 895 testes, verde. Lint: 0 erros, 208 avisos.

### v6.6.2 (2026-08-21) - A confirmacao de status nascia atras do formulario
- **Em Chips, mudar o Status abria a confirmacao ATRAS do formulario de
  edicao.** Para quem usava, a tela travava: o clique caia no overlay de cima e
  nada dizia que havia uma pergunta esperando embaixo.
- **A causa nao estava no CSS de nenhuma das telas.** Todo modal usa
  `.ios-modal-overlay`, com o MESMO `z-index`. Entre iguais, quem pinta por
  cima e quem vem depois no DOM — isto e, quem foi escrito depois no arquivo.
  Em Clientes funcionava por acidente (a confirmacao esta escrita DEPOIS do
  formulario); `CrudPage`, `Empresas` e `Planos de Plataforma` copiaram o
  padrao e escreveram na ordem inversa. Copiaram o que estava visivel; a ordem,
  que era o que fazia funcionar, nao estava escrita em lugar nenhum.
- **`.ios-modal-overlay--acima`** torna a intencao explicita, em vez de
  depender da ordem do arquivo. Aplicada nos tres modais de acao e no
  mini-modal de "criar opcao" (que ja tinha o `zIndex` solto no JSX).
- **Guarda automatica** (`config/sobreposicao-de-modais.test.ts`): reprova
  overlay que pode ser aberto de dentro de outro overlay posterior sem a
  classe. Reconhece par mutuamente exclusivo (`x && !y` x `x && y`) e ignora
  `setX(false)`/`setX(null)`, que fecham em vez de abrir. Um terceiro teste
  prova que ela enxerga o defeito original — sem isso, "0 problemas" seria
  indistinguivel de "nao sei olhar".
- **A confirmacao dizia `Alterar status de "377"`.** Era `nome || id`, e chip
  nao tem `nome`: caia na chave interna, que nao aparece em lugar nenhum da
  lista. Agora usa a PRIMEIRA COLUNA da tela — LINHA em Chips, PLACA em
  Veiculos, NOME nas demais. Confirmar pelo que se ve na lista.
- Suite: 65 arquivos, 892 testes, verde.

### v6.6.1 (2026-08-21) - Fecha o que ficou em aberto nas entregas anteriores
- **Worker `conferir-cobrancas`** (novo, LIGADO por padrao, 07:00). O pedido
  dizia "mecanismos adicionais de consulta a API para conferencia": `sincronizar`
  existia por rota e ninguem a chamava sozinho. Webhook SE PERDE — entrega
  falha, endpoint fora do ar num deploy, token trocado sem avisar o gateway — e
  entao o cliente paga e a regua continua perseguindo quem ja pagou.
  Roda ANTES da regua (07:00 x 09:00): conferir depois de cobrar e descobrir
  que o cliente ja tinha pago DEPOIS de cobra-lo. So LE; quem grava `payments`
  segue sendo o webhook, com a chave unica que impede duplicata.
- **QR Code e linha digitavel no portal do cliente.** A imagem e a linha eram
  gravadas e nao saiam na resposta — quem abre no celular quer apontar a
  camera, nao selecionar um texto de 200 caracteres. Entrou tambem "3 de 12"
  para parcela de carne: sem isso o cliente ve doze cobrancas iguais e nao sabe
  se sao repetidas.
- **Tela de Cobrancas** (`/cobrancas`). A API estava completa e nenhuma tela a
  consumia: emitir, carne, assinatura, baixa manual e historico so existiam por
  `curl`. A tela pergunta ao backend o que o gateway sabe fazer e oferece so
  isso — sem `capacidades`, o operador escolhe "carne", clica, e descobre no
  erro. Mostra o QR Code, o que saiu por cada canal e quem deu cada baixa.
- **Dominio fixo saiu do app mobile.** Estava em QUATRO arquivos, cada um com o
  seu fallback. No app e pior que no servidor: ele e COMPILADO, entao quem
  trocasse o `app.json` acertaria so os que leem `expoConfig` e o resto viajaria
  para a loja apontando para o painel da primeira empresa. Agora ha
  `mobile/src/config.ts`, e a guarda de portabilidade passou a cobrir
  `frontend/src` e `mobile/src` — ela so olhava o backend, e foi por isso que
  deixou passar.
- **Os 13 documentos datados de 05/08 ganharam aviso de desatualizacao**, com a
  tabela do que mudou e onde esta a verdade de hoje. Nao foram reescritos: sao
  fotografias, e reescreve-las a cada mudanca faria delas mais uma documentacao
  que envelhece em silencio.
- Suite: 64 arquivos, 889 testes, verde. Lint no teto (208).

### v6.6.0 (2026-08-21) - Cobrancas: porta de gateway, PIX, carne e baixa manual
- **O modulo de cobranca ERA o Asaas.** `emitirCobranca`, `sincronizarCobranca`
  e `registrarPagamento` falavam Asaas diretamente — nome de campo, formato de
  data, vocabulario de status. Acrescentar um segundo gateway significaria um
  `if` por gateway em cada funcao, e o quinto `if` e onde o comportamento
  comeca a divergir sem ninguem notar.
- **`services/billing/porta.ts`** — o contrato que todo gateway cumpre. O
  sistema fala UMA lingua (`boleto`/`pendente`/`parcelas`/`pix`); cada gateway
  traduz a dele no proprio arquivo. Acrescentar um passa a ser um adaptador +
  uma entrada em `registro.ts`.
- **`capacidades` declaradas, e nao escondidas.** Fingir que todo gateway faz
  tudo obriga cada um a inventar um "nao suportado" na hora do uso, e a tela so
  descobre depois de o operador clicar.
- **Cora, Banco Inter, Efi e Mercado Pago entram DECLARADOS, nao implementados**,
  com o motivo. Escreve-los sem credencial de homologacao produziria codigo que
  nunca rodou uma vez — erro de campo ou de autenticacao so apareceria no dia
  em que um cliente real fosse cobrado.
- **PIX completo.** `POST /payments` nao devolve o copia-e-cola nem a linha
  digitavel do boleto: sao dois endpoints a mais, e nunca eram chamados. A
  fatura nascia com o link da pagina e nada que o cliente pudesse colar no app
  do banco. As duas chamadas extras sao tolerantes a falha — cobranca
  incompleta e melhor que cobranca nenhuma.
- **Envio na emissao.** A emissao criava a cobranca e nao avisava ninguem; so a
  regua avisava, dias depois. Agora e-mail SEMPRE (sem custo), SMS e WhatsApp
  quando a empresa liga. Falha de envio nao desfaz a cobranca, e a mensagem da
  API diz o que REALMENTE saiu.
- **Carne**: N faturas do mesmo grupo (`carne_id`, `parcela`, `total_parcelas`),
  criadas ANTES de ir ao gateway. So a primeira e emitida — doze boletos de uma
  vez enchem a caixa do cliente e criam doze cobrancas vivas no gateway. Os
  centavos da divisao vao na PRIMEIRA parcela, e nao na ultima: o cliente
  descobre a diferenca agora, e nao doze meses depois.
- **Assinaturas** deixaram de ser tabela sem comportamento. `provider_id` amarra
  ao gateway; cancelar cancela LA primeiro — encerrar so deste lado deixaria o
  gateway cobrando o cliente todo mes.
- **Baixa manual com auditoria** (`payments.origem`, `usuario_id`, `observacao`,
  `registrado_em`), so para `admin`. Transacao: fatura paga E lancamento
  gravado, ou nada. `observacao` obrigatoria com minimo real — baixa sem motivo
  e indistinguivel de erro de digitacao seis meses depois. A resposta mostra a
  diferenca entre pago e cobrado.
- **`estornado` separado de `cancelado`**: cancelado nunca foi pago, estornado
  foi pago e o dinheiro voltou. Somar os dois esconderia chargeback.
- 24 testes novos, sobre um cliente Asaas falso (nao ha credencial em ambiente
  nenhum). Suite: 64 arquivos, 888 testes, verde.

### v6.5.0 (2026-08-21) - Tabela de precos, assinaturas e controle de uso
- **A tabela comercial oficial virou dado do sistema**, editavel pelo master:
  18 faixas de mensalidade (9 com plataforma TrackMax, 9 sem) e 10 pacotes de
  modulo. Seed reaplicavel em `prisma/seed-precos.mjs`.
- **`platform_plans` ganhou faixa de verdade**: `min_veiculos`, `valor_minimo`
  (a primeira faixa e R$ 1,00 por placa com piso de R$ 50,00 — sem o piso, dez
  placas custariam R$ 10,00), `setup` (gratuito com TrackMax, R$ 199 sem) e
  `sob_consulta` (acima de 10.000 placas — marcar e diferente de gravar zero).
- **`catalogo_pacotes` + `tenant_assinaturas` generalizam `fiscal_packages` /
  `fiscal_contracts`**, que resolviam o mesmo problema para UM modulo. Cobranca
  digital, captura de notas, consulta de placa e WhatsApp precisavam do mesmo:
  repetir o par por modulo seriam cinco copias divergindo. O contrato de NF-e
  existente foi migrado; as tabelas antigas seguem de pe durante a transicao.
- **`valor_negociado` por empresa**: dar desconto a um cliente nao exige editar
  o pacote — o que mudaria o preco de todos os outros.
- **`src/modules/precos/precos.catalogo.ts`** declara quais modulos existem, em
  que unidade se conta, de onde sai a medicao e o que e gratuito por desenho
  (consulta de placa: 100/mes sem contratar nada). O PRECO fica no banco porque
  muda por decisao comercial; o MODULO fica no codigo porque exige codigo novo.
- **Uso medido da ORIGEM, nunca de contador**: NF-e conta `fiscal_notes`,
  cobranca conta fatura que foi ao gateway. Contador incrementado por chamada
  perde evento em falha e conta duas vezes em retentativa — e a diferenca so
  aparece na fatura do cliente. `consumo_eventos` cobre o que nao tinha
  registro (`plate_cache` nao serve: e cache global, sem `tenant_id`).
- **Consulta de placa passou a ser medida e barrada de verdade.** A franquia e
  conferida DEPOIS do cache: consulta que o cache respondeu nao vai ao
  fornecedor e nao custa nada.
- **Franquia esgotada tem dois significados, e eles nao se confundem**: com
  `valor_excedente`, passa e cobra; sem, PARA ate trocar de pacote.
- **Telas**: `Tabela de Preços` no menu do master (referencia completa, com o
  que o setup inclui) e a aba `Plano e módulos` no cadastro de cada empresa,
  com uso do mes, barra de consumo e aviso quando a faixa ficou desalinhada com
  a quantidade de veiculos — sem trocar nada, porque isso e decisao comercial.
- 22 testes novos. Suite: 63 arquivos, 863 testes, verde.

### v6.4.0 (2026-08-21) - Auditoria de arquitetura: o sistema volta a ser instalavel

Revisao completa de estrutura, banco, dependencias, configuracao, integracoes,
seguranca e documentacao, com uma pergunta so: **da para pegar este codigo e
reconstruir tudo noutro servidor?** Nao dava. Cinco motivos, todos silenciosos:

- **Nada aplicava `prisma/sql/`.** Os 19 deltas eram executados a mao, e nao
  havia registro de quais tinham entrado em qual banco. `prisma db push` cria a
  estrutura do schema, mas indice sobre expressao, coluna gerada e correcao de
  dado NAO sao expressaveis nele — ficavam de fora, sem aviso.
- **13 dos 19 deltas eram MySQL puro** (`AFTER`, `UNSIGNED`, `ADD INDEX`) e
  quebram no PostgreSQL, que e o banco de producao desde 19/08. Rodar a pasta
  num banco novo falhava no segundo arquivo. Conferido: o conteudo dos 13 ja
  esta nos dois schemas Prisma, entao instalacao nova recebe tudo pelo push.
- **`vehicles.sem_placa` deixou de ser coluna gerada.** Era gerada no MariaDB;
  no corte o `db push` a recriou como coluna comum, os valores vieram copiados
  e congelaram. O veiculo 403 (placa AXT7902, cadastrado em 20/08) ficou com
  ela nula e, como o PostgreSQL ordena nulo por ultimo, um veiculo COM placa
  passou a aparecer depois dos 91 sem placa — o contrario do que a coluna
  existe para fazer, degradando uma linha por vez.
- **O dominio estava escrito no codigo**, em tres funcoes que montam link para
  o CLIENTE FINAL: regua de cobranca, NPS e indicacao. Segunda instalacao
  mandaria o cliente para o painel da primeira, com o link abrindo normalmente.
- **16 variaveis usadas pelo compose nao estavam no `.env.docker.example`** —
  entre elas `DB_PROVIDER`, `PG_USERNAME`, `PG_PASSWORD` e `PG_DATABASE`, as
  quatro necessarias para instalar sobre PostgreSQL. Quem seguisse o molde do
  repositorio subia em MariaDB sem saber que havia outro caminho.

**O que passou a existir**

- **`prisma/migrar.mjs`** (`npm run db:migrar`) — migrador com registro em
  `schema_migrations`, ciente de dialeto (cabecalho `-- dialeto:` obrigatorio
  em cada delta) e com `prisma/sql/repetiveis/` para o que o push desfaz.
  Avisa quando um delta ja aplicado foi editado.
- **`deploy/vps/deploy.sh` reescrito** — le `DB_PROVIDER` e faz as tres etapas
  na ordem: schema, deltas, seed. A anterior era inteiramente MariaDB e
  instalava um sistema que nao existe mais.
- **`core/url-publica.ts` + `APP_URL`** obrigatoria, sem padrao.
- **`env.ts` fechado**: `DATABASE_URL_POSTGRES` e `UPLOADS_DIR` entraram, e um
  `superRefine` exige a URL do banco escolhido. Antes a API subia SAUDAVEL sem
  a URL do Postgres e quebrava na primeira consulta.
- **Guardas automaticas** (9 testes): `config/contrato-de-ambiente.test.ts`
  compara env.ts x compose x example; `config/portabilidade.test.ts` reprova
  dominio fixo, caminho absoluto, `process.env` solto, delta sem dialeto e
  sobra de build.
- **`deploy/vps/RUNBOOK.md` reescrito** cobrindo instalar, atualizar, backup,
  restaurar e rollback — inclusive o que o backup do banco NAO cobre (`.env`
  com o `APP_KEY`, sem o qual o dump e inutil para credencial cifrada).
- **CI roda o processo oficial** (schema, deltas, seed), e nao mais so o push.
- **CLI do Prisma declarado no Dockerfile**: estava disponivel por acidente de
  hoisting do npm, e o deploy dependia disso.

**Limpeza**

- 4 indices em duplicidade em `vehicles` (declarados duas vezes cada nos dois
  schemas); um indice que um delta cria e outro documenta que nao deve existir.
- 8 bundles e 1 CSS mortos em `public/assets` (6,6 MB) que viajavam em todo
  deploy — `tar -x` nunca apaga.
- `setup_admin.sql` e `setup_local.sql` (era MySQL, substituidos por
  `seed-base.mjs`; o segundo trazia a senha `1995` no repositorio).
- Regras de Laravel no `.gitignore`, sem nada que as usasse desde a v2.0.
- Os seeds passaram a carregar `dotenv`: sem isso iam para o MariaDB e
  relatavam sucesso.

**Prova**: banco vazio + `db:schema` + `db:migrar` + `db:semear` reproduz
producao — 905 colunas e 173 indices identicos, diferenca so na tabela de
controle. Suite: 62 arquivos, 839 testes, verde.

### v6.3.0 (2026-08-21) - Cadastro da Empresa como base central de parametrizacao
- **A mesma empresa estava em DOIS lugares.** `tenants` guardava o cadastro do
  super_admin; `tenant_settings.empresa_*` guardava o que a tela de
  Configuracoes gravava. Nada mantinha os dois iguais, e a geracao de contrato
  lia `tenants` enquanto a tela gravava na outra tabela — **corrigir o CNPJ em
  Configuracoes nao mudava o CNPJ do contrato, sem aviso nenhum.** Passou
  despercebido porque as colunas `empresa_*` nunca foram preenchidas.
- **Fonte unica: `tenants`.** As colunas `empresa_*` param de receber escrita.
  Migracao idempotente em `prisma/sql/2026-08-21-cadastro-central-da-empresa.sql`.
- **`src/modules/empresa/empresa.catalogo.ts` — a peca central.** Cada parametro
  declarado UMA vez (tipo, padrao, rotulo, destino, quem edita, qual modulo
  depende). Dele saem a validacao do PUT, o valor efetivo, a tela e o
  diagnostico de pendencias. Chave repetida em destinos diferentes **lanca na
  carga do modulo** — a causa original virou erro que impede o processo de subir.
- **13 grupos, ~70 parametros.** Contratos (vigencia, multa rescisoria, foro,
  validade do link), Cobranca (dia de vencimento, periodicidade, carencia) e
  Ordens de Servico (checklist, minimo de fotos, assinatura, garantia) nao
  existiam.
- **Nova tabela `tenant_parametros`** (tenant_id, grupo, JSONB) com unique
  (tenant_id, grupo), para o que nao tem coluna propria.
- **Uma tela so** (`components/CadastroEmpresa.jsx`), renderizada a partir do
  catalogo servido pela API, usada em Configuracoes (admin, propria empresa) e
  em Empresas › botao "C" (super_admin, qualquer uma). Grupo restrito aparece
  travado, nao escondido. A tela diz **o que falta para cada modulo funcionar** e
  marca o campo cujo valor em uso e o padrao. `Settings.jsx` caiu de 731 para
  240 linhas — a lista de campos escrita a mao era o que gravava no lugar errado.
- **Valores fixos que sairam do codigo:** multa 2% e juros 1% (`?? 2` / `?? 1`
  dentro de `invoices.service.calculate` — a tela mostrava em branco e a fatura
  cobrava assim mesmo) e os 30 dias de validade do link de assinatura. Entrou
  carencia antes dos encargos.
- **Variaveis de contrato:** eram DUAS (nome e CNPJ). Agora saem do cadastro,
  com IE, IM, endereco completo, responsavel, foro, vigencia e garantia.
- **Logo** migrou de `tenant_settings.empresa_logo_url` para `tenants.logo_url`,
  com os quatro leitores repontados (auth x2, nps, referrals).
- **Guardas:** segredo em branco nao apaga o gravado; coluna NOT NULL vazia
  devolve 422 com o nome do campo; CNPJ de outra empresa devolve 422 dizendo
  isso; gravar um parametro nao apaga os outros do grupo.
- **Duas armadilhas de CSS documentadas no codigo:** `.ios-form-row` alinha o
  valor a direita (formato Ajustes do iOS) e nao serve para grade com rotulo em
  cima; `.ios-modal-overlay` e flex, e **filho mais alto que o contedor tem o
  topo cortado e inalcancavel por rolagem**.
- 34 testes novos. Suite: 60 arquivos, 830 testes, verde. Detalhes em
  `memory/arquivo/SESSAO-ate-2026-09-16.md`.


### v6.2.0 (2026-05-09) - Porte completo RN + bug fix routers
- **Bug fix critico** no backend Node: `Router.use(middleware)` SEM path em routers montados com `api.use(router)` capturava todas as requests `/api/*`. O primeiro router com middleware no `app.ts` (tenantsRouter com requireProfile super_admin) interceptava tudo, retornando 403 em /api/clients, /api/vehicles, etc. Fix: 37 arquivos `.routes.ts` mudaram `Router.use(mws)` para `Router.use('/path-prefix', mws)`. Detalhes em `memory/bug_router_use_2026_05_09.md`.
- **Componentes-base RN**: `Screen`, `Header`, `ListItem`, `ListScreen`, `SearchBar`, `FilterChips`, `States` (Loading/Empty/Error). Toda nova tela vira one-liner reutilizando esses.
- **API client mobile** estendido com 25 listadores (clients, vehicles, devices, chips, sellers, invoices, expenses, plans, contracts, etc) + singletons (dashboard, cashflow, reports, settings, integrations, sync, whatsapp). Factory `createListResource<T>(path)` desempacota envelope automaticamente.
- **DrawerNavigator** customizado com secoes coloridas iguais ao painel web (CRM, Dispositivos, Cadastros, Rastreamento, Operacional, Financeiro, Comunicacao, Equipe, Gestao, + Admin para super_admin). Item ativo = pill azul preenchida.
- **27 telas de listagem portadas** em `mobile/src/screens/listings.tsx` (todas no mesmo arquivo, cada uma 4-12 linhas usando `<ListScreen>`).
- **11 telas placeholder** em `mobile/src/screens/placeholders.tsx` para Tracking, Sync, WhatsApp, Cashflow, Reports, Automations, Settings, Integrations, ApiDocs, BulkImport, MigrationApi - mostram dados resumidos + botao "Abrir no painel web".
- **DashboardScreen** refatorado para usar `Screen + Header`, com KPIs clicaveis e variantes super_admin vs tenant.
- **Padrao de porte documentado** em `memory/mobile_padrao_porte.md`.

### v6.1.0 (2026-05-09) - PWA mobile + base React Native
- **PWA web mobile-ready**: drawer com overlay+blur (`<=768px`), touch targets >=44pt, tabelas com scroll horizontal e 1a coluna sticky em mobile, modais viram sheet fullscreen slide-up, topbar adapta iPhone SE.
- **Manifest + apple-touch-icon**: `public/manifest.json` + 4 PNGs (180/192/512/32) + `icon.svg`. Theme color azul `#007AFF`, status bar `black-translucent`, safe-area-insets para iPhone com notch.
- **Service Worker** (`public/sw.js`): cache-first para `/assets/*` versionados, network-first com fallback offline para shell, `/api/*` sempre rede. Registrado so em PROD.
- **Sidebar bug fix**: `useEffect` de auto-expand reabria categoria fechada manualmente (deps de `menuSections` disparavam em todo render). Solucao: `useRef` para rastrear pathname e so disparar em mudanca de rota.
- **Hamburger** virou SVG real (3 linhas horizontais), antes era literal `=`.
- **`mobile/`** novo: projeto Expo + RN com Login + Dashboard + Clients portados como prova. `tsc --noEmit` limpo. Detalhes em `memory/mobile_react_native.md`.
- **Faltam ~27 telas RN** para paridade com web. Lista priorizada na memoria.

### v6.0.0 (2026-05-08) - Backend Node + Deploy VPS Contabo
- **Backend Node 22 + Prisma 5 + TypeScript 5.7** finalizado em `backend-node/` (11 lotes, 41 modulos, 60+ tabelas Prisma).
- **Compatibilidade BIT-A-BIT com PHP**: AES-256-CBC, JWT HS256, bcrypt cost 12, mesmo shape JSON, mesmas URLs.
- **Deploy real em VPS Contabo** (Ubuntu 24.04, IP 161.97.163.168) — primeiro deploy do RASTOR fora do cPanel.
- **URL producao:** https://painel.rastor.com.br (Let's Encrypt, redirect 301 HTTP->HTTPS).
- **Stack Docker** em `/opt/rastor`: 3 containers (mariadb 10.11 + api Node + nginx servindo build React).
  (Em 19/08/2026 entrou o quarto, `rastor-pg`, que passou a ser o banco — ver "Banco e infra".)
- **Sistema pre-existente preservado**: `vl01.trackmax.com.br` (farm ADB via bore tunnel + apache 8888) continua funcionando intacto. Backup nginx em `/root/nginx-backup-20260508-155316.tar.gz`.
- **Frontend**: ajustado de `/sistemas/rastor/rastor_v1/` para deploy em dominio raiz (`/api` + BrowserRouter sem basename). Build com `--base /` (precisa `MSYS_NO_PATHCONV=1` no Git Bash do Windows).
- **Sidebar visual**: refeito com pills/capsules iPhone-style com cor por categoria (em iteracao). Padrao em `memory/sidebar_apple_music_pills.md`.
- **Detalhes do deploy** em `memory/deploy_vps_2026_05_08.md`. **Operacao da VPS** em `memory/vps_acesso.md`.

### v5.5.3 (2026-05-07) - Hardening de Seguranca (10 itens da auditoria)
- **Auditoria documentada em `memory/analise_seguranca_2026_05_07.md`.**
- **Removido fallback hardcoded de DB_PASSWORD** em `api/config/database.php` — exige env, lanca RuntimeException sem fallback.
- **`migrations.php` protegido por DB_UPDATE_TOKEN** (header `X-DB-Token` ou `?token=`), `display_errors=0`, log de tentativas bloqueadas. Sem o token correto: 403.
- **CORS allowlist explicita** em `api/config/app.php` + `api/index.php` (sem `*`). Suporta `CORS_ALLOWED_ORIGINS` no env. Eco da Origin so quando consta na lista, com Vary: Origin.
- **`jwt_refresh_ttl` 14 dias → 48h.**
- **AES-256-CBC para credenciais de integracao no banco:**
  - Novos helpers `Core\Crypto::maybeEncrypt()` / `maybeDecrypt()` (backward compatible: legado em texto plano passa direto).
  - `TenantController::store/update` cifra `api_email`, `api_senha`, `api_token`, `integ_whatsapp_token`, `integ_billing_token`, `integ_smtp_senha`, `integ_sms_token` antes de gravar.
  - `TenantIntegrationsController::store/update` cifra `api_key`, `api_secret`, `senha`, `token`. `test()` decifra antes de usar.
  - `TraccarClientFactory` decifra creds (`api_*`/`api_key`/`auth_basic`) ao montar service.
  - `ClientPortalController::segundaVia` decifra `integ_billing_token` antes de chamar Asaas.
- **TLS verify TRUE por default** (`HTTP_TLS_VERIFY_DEFAULT=true` no `.env`). Override per-tenant via nova coluna `tenants.api_verify_tls TINYINT(1) DEFAULT 1` (Factory passa `setVerifyTls()`).
- **Rate limit no portal do cliente:** `ClientPortalController::authenticate` 60/IP/5min + 200/token/5min. Anti-enumeracao de CPF.
- **`VehicleController::deleteFromPlatform` migrado para Factory** (eliminou 50 linhas de cURL inline).
- **`SyncController` reescrito sobre Factory** + 3 transacoes isoladas (groups/devices/positions) com rollBack em falha. Adicionado `TraccarService::getGroups()`.
- **`portal_api_token` agora hasheado:**
  - Migration adiciona `tenants.portal_api_token_hash CHAR(64)` indexado, popula via `SHA2(portal_api_token, 256)` para legado.
  - `TenantController::generatePortalToken` grava apenas hash (zera coluna texto puro), retorna texto plano UMA vez (com aviso "nao sera mostrado novamente").
  - `ClientPortalController::authenticate` busca por `portal_api_token_hash = SHA-256(token recebido)`.
- **Bonus:** `users.must_change_password TINYINT(1) DEFAULT 0` (para o problema do MigrationController que cria users com senha fixa).
- **Migration:** `v5_5_3_security_hardening` em `migrations.php`.
- **Validacao:** `php -l` em 12 arquivos modificados sem erros; smoke test funcional roundtrip OK.
- **APP_DEBUG corrigido para `false`** no `.env`.

### v5.5.2 (2026-04-16) - Hardening Integracao TrackMax/Traccar (Batch 1+2)
- **Diretrizes aplicadas** (ver memory/project_trackmax_flutter_integration.md): 1 cliente Traccar unico, validar TLS, safeUpdateDeviceAttrs, datas UTC ISO8601.
- **HttpClient.php expandido:**
  - Novo 6o parametro `$options` com: `verify_tls`, `form` (x-www-form-urlencoded), `return_headers`, `cookie`
  - TLS default lido de env `HTTP_TLS_VERIFY_DEFAULT` (default `false` para nao quebrar producao; ativar em .env)
  - `extractCookie()` interno — prioriza JSESSIONID (padrao Traccar)
  - `utcIso8601($date=null)` — normaliza datas para YYYY-MM-DDTHH:MM:SSZ (spec Traccar)
- **TraccarClientFactory.php (novo):**
  - `forTenant($tenantId)` retorna 1 TraccarService por tenant, cached no request
  - Lookup em 3 fontes com prioridade: tenants.api_* > tenant_integrations > tracking_accounts
  - Detecta auto Bearer (v6) vs Basic auth vs versao (v5/v6)
  - `reset()` para workers que mudam contexto
- **TraccarService.php expandido:**
  - `setBearerToken()`, `setVerifyTls()` para config pos-construtor
  - `getDevice()`, `getAllDevices()`, `getPositionsInRange(deviceId, fromIso, toIso)`
  - `safeUpdateDeviceAttrs()` — GET-merge-PUT para nao sobrescrever atributos concorrentes
- **Controllers migrados (6):**
  - TrackingController: `new TraccarService()` → `TraccarClientFactory::forTenant()` (1 chamada)
  - TenantIntegrationsController: mantem `new` pois testa linha sob teste (nao config ativa)
  - SyncController: 2 blocos cURL inline → HttpClient com form/return_headers/cookie, datas pos normalizadas para UTC ISO8601
  - MigrationController: 2 blocos cURL inline → HttpClient
  - PlateController: 2 blocos cURL inline → HttpClient com verify_tls=true (wdapi2 tem TLS valido)
  - VehicleController: 2 blocos cURL inline → HttpClient (session POST + DELETE)
- **Auditoria pos-refactor:** 0 `curl_init` fora de HttpClient (antes: 12), 0 `CURLOPT_SSL_VERIFYPEER => false` hardcoded fora de HttpClient (antes: 12)
- **Compatibilidade:** 0 metodos removidos, +14 novos. Contratos de retorno de todas as funcoes preservados.
- Deploy: rastor-v5.5.2.zip

### v5.5.1 (2026-04-16) - Padronizacao Visual + Utils Compartilhadas (Fase 1-3)
- **Novos arquivos compartilhados (fonte unica):**
  - `frontend/src/utils/formatting.js`: removeAccents, formatCpfCnpj, formatPhone, copyToClipboard, MOTIVO_OPTIONS, actionBtnStyle, STATUS_BADGE_MAP
  - `frontend/src/utils/ui.jsx`: getStatusBadge, Toast
- **Mudancas de funcoes:**
  - NOVAS: actionBtnStyle(color, fontSize), Toast({message}), openRemoveModal/confirmRemove (VehicleAssembly), applyFilter (Vehicles), up(v) e copy(text) helpers locais
  - MOVIDAS para utils (antes duplicadas em 2-6 arquivos): removeAccents, formatCpfCnpj, formatPhone, copyToClipboard, MOTIVO_OPTIONS, getStatusBadge
  - REMOVIDAS: actionBtn (local CrudPage), statusBadge (local Vehicles), _toastTimer (local), handleRemove com confirm() (VehicleAssembly)
  - ALTERADAS: fetchItems(Vehicles) envia ?status=, getStatusBadge converte _ em espaco no label, copyToClipboard timeout unificado 1800ms, Toast visual unificado (preto/branco)
- **Refactor CrudPage.jsx:** removeu ~50 linhas duplicadas, consome utils
- **Vehicles.jsx:** removeAccents em todos inputs texto, barra de filtros por status (Todos/Ativos/Inativos/Suspensos/Cancelados), getStatusBadge/Toast/actionBtnStyle compartilhados
- **VehicleAssembly.jsx:** confirm() substituido por action modal com motivo obrigatorio, modal principal nao fecha ao clicar fora, click-to-copy em placa/IMEI/chip, Toast compartilhado. API: DELETE /vehicle-assembly/{id} recebe motivo_tipo + motivo_detalhe no body
- **Tenants.jsx:** consome utils, inputs upper passam por up() (removeAccents + UPPERCASE), action buttons via actionBtnStyle
- **PlatformPlans.jsx:** idem
- **Clients.jsx:** migrado para utils compartilhadas (removeu ~90 linhas de codigo duplicado), Toast unificado com padrao preto/branco
- **Bundle:** 528 kB → 524 kB (-4 kB, ~150 linhas dedup)
- **Cobertura:** 6 paginas custom + CrudPage (21 paginas) consomem da mesma fonte
- Deploy: rastor-v5.5.1.zip

### v5.5.0 (2026-03-09) - Security Hardening + AES-256 + Rate Limiting + WAF
- 195+ rotas, 40 controllers, 16 models, 38 paginas, 12 classes core
- **Seguranca - AES-256-CBC para credenciais .env:**
  - Core\Crypto: encrypt/decrypt com APP_KEY mestra (base64:256bit)
  - Core\Env: two-pass loading, auto-decrypt valores ENC: transparente
  - DB_PASSWORD, JWT_SECRET, PLATE_API_TOKEN criptografados no .env
  - encrypt-tool.php: ferramenta browser para criptografar/descriptografar (senha protegida)
- **Seguranca - WAF no .htaccess (root):**
  - Security headers: X-Content-Type-Options, X-Frame-Options, HSTS, Referrer-Policy, Permissions-Policy
  - Bloqueio SQL injection na query string (UNION SELECT, INSERT INTO, DROP TABLE, SLEEP, BENCHMARK)
  - Bloqueio XSS (<script, javascript:, onload=, document.cookie)
  - Bloqueio path traversal (../, %2e%2e), null bytes, PHP wrappers (php://, data://, phar://)
  - Bloqueio bad bots/scanners (sqlmap, nikto, nmap, acunetix, nuclei)
  - Bloqueio extensoes perigosas (.env, .sql, .bak, .yml, .json, .md)
  - Bloqueio pastas internas (.git, .claude, docs/, deploy/, frontend/, api/core/, api/config/)
  - LimitRequestBody 10MB
- **Seguranca - Scanner PHP runtime (Core\Security):**
  - scanRequest(): escaneia query string + URI + body JSON recursivamente
  - 23 regex SQL injection + 10 regex XSS + path traversal detection
  - logAttack(): log em api/storage/logs/security_YYYY-MM-DD.log
  - Integrado no index.php antes do router dispatch (bloqueia HTTP 403)
- **Seguranca - Rate Limiting no login (Core\Security):**
  - DB-based rate limiting (sem Redis, compativel com shared hosting)
  - Tabela rate_limits auto-criada na primeira chamada
  - AuthController: 5 tentativas/IP a cada 5min + 10 tentativas/email a cada 15min
  - Login OK limpa contadores automaticamente (clearRateLimit)
  - Retorna HTTP 429 quando bloqueado
- **Padrao Inativar/Ativar/Excluir seguindo Clients.jsx em TODOS modulos:**
  - CrudPage: status select no formulario editar (ATIVO/INATIVO/SUSPENSO/CANCELADO)
  - CrudPage: botao Reativar no formulario editar quando status != ativo
  - CrudPage: action modal com motivo obrigatorio (apenas inativar/excluir)
  - 3 MOTIVO_OPTIONS: Inadimplente, Servicos Cancelados, Outros
  - Grid: apenas botoes E (editar) e X (excluir)
  - Vehicles, Tenants, PlatformPlans: alinhados ao padrao
- **CrudPage - Mascaras e formatacao:**
  - removeAccents() + UPPERCASE automatico em todos campos texto
  - mask: 'cnpj' (XX.XXX.XXX/XXXX-XX), mask: 'cpf_cnpj', mask: 'phone' (com maxDigits)
  - Fornecedores, Operadoras, Sellers, Installers, Chips: mascaras configuradas
- **DeviceModels fix:** campo principal corrigido de 'fabricante' para 'nome' + migration
- **Sidebar reestruturado:** Dispositivos + Cadastros separados, Planos em Gestao
- **Migration v5_5_0:** device_models + nome, tenant_id, portas, observacao, status
- Deploy: rastor-v5.5.0.zip (159 arquivos, 7478KB)

### v5.4.0 (2026-03-09) - Rastreadores + Layout Padronizado
- 195+ rotas, 40 controllers, 16 models, 38 paginas
- **Secao Dispositivos renomeada para Rastreadores** no sidebar
- **5 novos CRUDs completos (backend + frontend):**
  - Fornecedores: nome, CNPJ, contato, telefone, email, site, observacao, status
  - APN (Access Point Name): nome, apn, usuario, senha, operadora (select dinamico), status
  - Operadoras: nome, tipo (movel/fixa/mvno), contato, telefone, site, status
  - Pacotes MB: nome, operadora (select dinamico), franquia MB, valor, periodicidade, status
  - Tecnologias: nome, descricao, status
- **CrudPage melhorado:**
  - Suporte a select dinamico com endpoint (carrega opcoes da API)
  - Suporte a type: 'textarea' (renderiza textarea)
  - Suporte a step em inputs numericos
  - **Botoes acao quadradinhos coloridos** (30x30, border-radius 8): E=Laranja, X=Vermelho
  - **Click-to-copy** em todos campos da grade com toast "Copiado!"
  - Tabela overflow visible + nowrap + auto layout (sem scrollbar)
  - Modal nao fecha ao clicar fora
  - Status badge UPPERCASE
- **Layout padronizado estilo Clientes em TODAS as telas:**
  - CrudPage (18 paginas), Vehicles, Tenants, PlatformPlans
  - Botoes acao coloridos, tabelas expandidas, modais protegidos
- **Migration v5_4_0:** 5 tabelas novas (fornecedores, apns, operadoras, pacotes_mb, tecnologias)
- **25 novas rotas API** (5 apiResource)
- **Sidebar:** "Dispositivos" -> "Rastreadores", label "Dispositivos" -> "Rastreadores", +5 itens
- **Auditoria de sincronia:** OperadoraController destroy validado, API version 5.4.0
- Deploy: rastor-v5.4.0.zip

### v5.3.0 (2026-03-08) - Clientes Reescrita Completa + v5.1 Consolidado
- 175+ rotas, 50 arquivos alterados, 35 controllers, 16 models, 33 paginas
- **Clients.jsx:** reescrita completa como pagina customizada avancada
  - CPF/CNPJ e email validacao duplicidade em tempo real via API (/clients/check-duplicate)
  - CNPJ auto-lookup (BrasilAPI) + CEP auto-lookup (ViaCEP)
  - Modal nao fecha ao clicar fora, botao X para fechar
  - Rascunho salvo em localStorage ao fechar novo cadastro
  - Mascara telefones com limite de digitos (WhatsApp 11, Fixo 10)
  - Todos campos UPPERCASE sem acentuacao (removeAccents + toUpperCase)
  - Campos FORCE_LOWERCASE: email, email_secundario, usuario_plataforma
  - Campos KEEP_ORIGINAL: forma_pagamento, periodicidade, status, tipo_cadastro
  - cleanPayload() com whitelist API_FIELDS (filtra campos antes de enviar)
  - Formas pagamento: +Cortesia, +Em Teste
  - Campo usuario_plataforma (login/email da plataforma, forcado minusculo)
  - Cadastro Ficticio (nome, email, usuario plataforma) com tipo_cadastro='ficticio'
  - **Grid:** Nome+Fantasia (2 linhas), CPF/CNPJ, WhatsApp, Email, Cidade, UF, Tipo, Status
  - **Clicar para copiar** em TODOS os campos da grade com toast "Copiado!" (incl. CPF/CNPJ)
  - **Botoes acao quadradinhos coloridos (30x30, border-radius 8):**
    V (Ver)=Azul, E (Editar)=Laranja, X (Excluir)=Vermelho, VV (Veiculos)=Verde
  - **Filtros:** Todos, Ativos, Inativos, Suspensos, Cancelados, Inadimplentes, Ficticios
  - **Status no formulario editar** (select ATIVO/INATIVO/SUSPENSO/CANCELADO/INADIMPLENTE)
  - Mudar status abre modal motivo obrigatorio (Inadimplente, Servicos Cancelados, Outros)
  - Historico de movimentos (client_status_history) com data, usuario, detalhes
  - Coluna Tipo na grade (badge FICTICIO laranja / texto COMPLETO)
- **ClientController:** 4 novos endpoints + filtros
  - GET /clients/check-duplicate (cpf_cnpj ou email, scoped por tenant)
  - GET /clients/{id}/vehicles (placas vinculadas ao cliente)
  - POST /clients/{id}/inactivate (motivo + status customizado: inativo/suspenso/cancelado/inadimplente)
  - POST /clients/{id}/reactivate (log historico)
  - DELETE /clients/{id} agora exige motivo + log historico
  - store() registra ativacao inicial no client_status_history
  - index() suporta filtro ?status=xxx e ?tipo_cadastro=ficticio
  - Busca ampliada: nome, cpf_cnpj, telefone, whatsapp, email, cidade
- **useCrud.js:** suporte generico a filters/setFilters (reutilizavel em todas paginas)
- **Validator.php:** fix critico - max/min tratava strings numericas (cep, numero) como numeros
- **Migration v5_3_1:** ENUM status de clients adicionado 'inativo' (faltava no schema original)
- **Client model:** +usuario_plataforma, +tipo_cadastro nos fillable
- **Migration v5_3_0:** usuario_plataforma, tipo_cadastro, motivo_tipo em client_status_history
- **v5.1 consolidado:** Settings, Tracking, Automacoes, Integracoes, API Portal, ApiDocs, BulkImport, acentuacao
- Deploy: rastor-v5.3.0.zip (5255KB, 134 arquivos)

### v5.0.0 (2026-03-07) - Clientes + Planos + Contratos Completos
- 170+ rotas, 108 arquivos, 35 controllers, 16 models, 33 paginas
- **Clients.jsx:** reescrita completa como pagina customizada
  - CPF/CNPJ validacao tempo real + CNPJ auto-lookup (BrasilAPI)
  - CEP auto-lookup (ViaCEP), formatacao automatica
  - Nome Fantasia (aparece para CNPJ)
  - Campos: WhatsApp, Telefone Fixo, Contato Emergencia, Email Secundario, Pais
  - Valor Mensal e Qtd Veiculos so aparecem com veiculos vinculados
  - Desconto abaixo de Periodicidade
  - Endereco em linhas individuais (sem cortar)
  - Valor Mensal na tabela de listagem (R$)
- **Plans.jsx:** novos campos
  - Periodicidade, Tempo de Contrato (meses), Modelo de Contrato (select)
  - Carencia para Cobranca (dias), Promocional (Sim/Nao)
  - Status Ativo/Inativo no formulario
- **Contracts.jsx:** reescrita completa - ferramenta de gestao de contratos
  - Editor com textarea monospace + painel de variaveis (clique para inserir)
  - Visualizar: preview com dados de exemplo, layout formatado
  - Analisar: diagnostico (metricas, variaveis usadas/nao usadas, alertas)
  - Checklist: extrai clausulas + itens padrao para tecnico
  - Exportar PDF (impressao) e Excel (.xls)
  - Criar, editar, excluir modelos
- Dashboard.jsx: secao plano redesenhada (icone + alinhamento)
- Chips.jsx: campo "Numero" removido
- Devices.jsx: "Modelo" agora e dropdown de /device-models
- Sidebar: Contratos movido de CRM para Gestao
- Migrations: v4_9_0 (clients), v4_9_1 (nome_fantasia), v4_9_2 (plans)
- Deploy: rastor-v5.0.0.zip

### v4.7.0 (2026-03-07) - Migrar em Lote + Veiculos Completo + Accept JSON
- 170+ rotas, 101 arquivos, 35 controllers, 16 models
- **BulkImportController:** importacao em lote via planilha CSV/TSV (super_admin)
  - POST /admin/bulk-import: importa veiculos, clientes, dispositivos, chips
  - Auto-detecta separador (virgula, tab, ponto-e-virgula)
  - Mapeamento de colunas da planilha para campos RASTOR
  - Verifica duplicatas (placa, cpf_cnpj, imei, iccid)
  - Retorna contagem importados/ignorados/erros com detalhes
- **BulkImport.jsx:** pagina super_admin com fluxo em 4 etapas
  - Selecionar empresa + tipo, upload planilha, mapear colunas, pre-visualizar, importar
- **Vehicles.jsx melhorado:**
  - Consulta de placa via wdapi2 com cache (PlateController)
  - Delete com 3 opcoes: Inativar / Excluir Banco / Excluir Banco+Plataforma API
  - "Excluir Banco+API" so aparece quando tenant esta em modo API
  - Tela de aviso vermelha antes de exclusao permanente
  - Botao Reativar ao editar veiculo inativo/cancelado
  - Banner de status no modal de edicao
- **Accept: application/json em TODAS chamadas HTTP externas:**
  - HttpClient.php: injetado automaticamente via array_merge
  - VehicleController: session auth POST
  - PlateController: saldo endpoint
  - SyncController, MigrationController: ja tinham
- **AuthController::me** retorna modo_operacao do tenant
- Removido botao "Consultar Placas em Lote" do Vehicles.jsx
- Sidebar super_admin: +Migrar em Lote
- Deploy: rastor-v4.7.0.zip (101 arquivos)

### v4.3.0 (2026-03-07) - Backend 100% Completo (Zero itens faltando)
- 164 rotas, 90 arquivos, 30 controllers, 16 models
- **Bot WhatsApp:** BotController com webhook publico + respostas automaticas
- **Assinatura digital:** ContractController::signPage/sign
- **Geofences:** GeofenceController - CRUD cercas virtuais + veiculos
- **Historico de rota:** TrackingController::history com calculo Haversine
- **Asaas auto-billing:** InvoiceController::store gera cobranca automaticamente
- **TenantSettingsController/TenantIntegrationsController**
- Deploy: rastor-v4.3.0.zip (483KB, 90 arquivos)

### v4.2.0 (2026-03-06) - Backend Completo (Proposta + Kraft)
- 141 rotas, 26 controllers: Chip, DeviceModel, Tracking, Report, Automation
- AutomationController: bloqueio, faturas recorrentes, WhatsApp notifications
- Deploy: rastor-v4.2.0.zip (470KB, 85 arquivos)

### v4.1.0 (2026-03-06) - Sprints 2-5
- 116 rotas, 21 controllers: OS completa, financeiro avancado, WhatsApp, contratos, suporte
- Deploy: rastor-v4.1.0.zip (460KB, 80 arquivos)

### v4.0.0 (2026-03-06) - Core Financeiro + Permissoes
- ProfileMiddleware em todas rotas, ExpenseController, ranking vendedores
- Deploy: rastor-v4.0.0.zip (448KB, 70 arquivos)

### v3.2.0 (2026-03-06) - Debug F12 + Core
### v3.1.1 (2026-03-06) - Limite veiculos
### v3.1.0 (2026-03-06) - Platform Plans
### v3.0.0 (2026-03-06) - Schema V2
### v2.3.0 (2026-03-06) - Super Admin
### v2.2.0 (2026-03-06) - Frontend React
### v2.1.0 (2026-03-06) - Debug F12
### v2.0.0 (2026-03-06) - Reescrita PHP puro
### v1.0.0 (2026-03-06) - OBSOLETO (Laravel)

## Cronologia de Desenvolvimento

| Dia | Horario | Duracao | Commits | O que foi feito |
|-----|---------|---------|---------|-----------------|
| 06/03 | 14:09-14:54 | 45 min | 2 | v1.0 - Estrutura inicial Laravel + Deploy |
| 06/03 | 15:07-16:34 | 1h27 | 2 | v2.0 - Reescrita PHP puro (sem Laravel) |
| 07/03 | 08:15-08:50 | 35 min | 3 | v4.3 - Backend 100% (35 controllers, 170 rotas) |
| 07/03 | 09:37-09:55 | 18 min | 3 | v4.4 - Frontend 30 paginas + Migracao |
| 07/03 | 10:12-11:45 | 1h33 | 5 | v4.7 - Montar veiculo, sync, placas, delete 3 opcoes |
| 08/03 | 18:27-20:03 | 1h36 | 24 | v5.3 - Clientes reescrita + filtros + acoes + grade |

**Totais:** 3 dias, ~5h54 de trabalho efetivo, 41 commits, v1.0 ate v5.3.0
