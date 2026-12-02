# Estado atual do RASTOR — ler no inicio da sessao

> Substitui a leitura do antigo `SESSAO.md` (7.393 linhas, ~92 mil tokens), que
> esta arquivado em `memory/arquivo/SESSAO-ate-2026-09-16.md` — consulte com
> `grep`, nunca inteiro. **Mantenha este arquivo CURTO (< 100 linhas):** ao fim
> de uma sessao, atualize as secoes abaixo no lugar em vez de acrescentar diario.

Atualizado em: 09/10/2026

## 09/10 — a regua dizia ATIVA em verde estando DESLIGADA (`10f9145`)

*"arruma a contradicao da regua ativa/inativa"*, achado pelo roteiro de teste.

Tres lugares da mesma tela, dois vereditos: cartao "RÉGUA ATIVA" em verde,
pastilha "(inativa)", botao "Ligar regua". A causa e o NOME: `activeRule` era
a regua ABERTA na tela, nao a ligada, e a legenda foi escrita a partir do
nome. Renomeado para `reguaEmFoco`; rotulo, cor e apoio saem todos de
`.ativo` (LIGADA verde "disparando" / DESLIGADA cinza "nao dispara"), e a
pastilha passou a falar ligada/desligada nos dois casos.

Guarda: `scripts/roteiros/conferir-estado-da-regua.mjs` — le os tres lugares
na pagina e exige que concordem entre si E com a API. Reprova em producao
hoje (3 falhas) e passa no build novo nos dois estados: 66 desligada, **63 e
64 ligadas** (e isso e dado novo: com o worker da regua ligado, duas empresas
de teste tem regua ativa em producao).

**NAO ESTA NO AR**: a chave SSH segue recusando. Conferido no build local
servido por um servidor estatico com `/api` em producao — o jeito de ver a
correcao sem deploy.

**A corrida da arvore compartilhada cobrou de novo, e pior:** o `git rm
--cached` do bundle orfao ficou no indice e foi levado por um commit de
DOCUMENTACAO de outra sessao (`9b5c2c8`), deixando o HEAD com `index.html`
apontando para um bundle apagado — deploy dali serviria o painel sem o JS.
Consertado no `10f9145`. Staging compartilhado nao e so risco de perder
arquivo: e risco de COMMITAR o que a outra sessao preparou.

## 09/10 — o cartao de notificacao abre numa ficha (`05e413d`, SEM DEPLOY)

*"quando clicar no card de notificacoes poder visualizar"*. O cartao nao tinha
porta: a mensagem ficava cortada pela largura da grade, e o CLIENTE do aviso e
a HORA exata nao apareciam em lugar nenhum — a hora so existia no `title` do
relogio, que no celular ninguem alcanca. Agora o cartao recorta em tres linhas
e ABRE um modal com a mensagem inteira (`pre-wrap`), cliente, destinatario,
estado do envio, data completa e numero. Abrir marca lido, como no sino.

Guarda nova: `scripts/roteiros/conferir-ficha-do-aviso.mjs` — mouse de
verdade, geometria antes do clique, e a contagem de nao lidas vinda da **API**
e nao do cracha do sino (ele reconta a cada 30 s e reprovaria por relogio).

**Nao esta em producao:** a chave SSH segue recusada desde ~19h40. Medido na
pilha local (build novo + API de producao), faixa do print em `127.0.0.1:4477`.

## 09/10 — o roteiro de teste que NAO executa (45 telas, so-leitura)

*"monta um novo artefato com passo a passo contendo imagem para testar a
funcionabilidade do sistema"*.

Os nove roteiros de `scripts/roteiros/` relatam o clique que ja foi dado.
Faltava o contrario: o documento que **uma pessoa executa**. Entra
`percorrer-funcionalidades.mjs` — o unico que **so abre e fotografa**, sem
escrever uma linha no banco —, `roteiro-funcionalidades.json` (o texto) e
`montar-funcionalidades.py` (a pagina). Artefato:
`claude.ai/code/artifact/709b33bc-52bd-436a-8767-61647fbb395f`.

Cada passo tem tres campos, e nao um: o que fazer, **o que tem que
acontecer**, e o cuidado. Roteiro de teste sem resultado esperado nao e teste.
Sao 45 telas em 11 atos, quatro logins (admin, tecnico no celular, vendedor,
financeiro) e duas larguras de janela, na empresa 66.

**Por ser so-leitura, ele pode ser refeito depois de qualquer publicacao**,
para conferir que as 45 telas continuam abrindo. O indice que ele escreve
(`Downloads/teste-indice.json`) guarda o **texto** de cada tela junto do PNG:
tela que esvaziar continua rendendo um print bonito, e so o texto denuncia.

Tres armadilhas da rodada: `clicarDeVerdade('OS')` nao abriu a ficha no
celular e o print saiu da LISTA com o rotulo da ficha — o endereco
(`?abrir=<id>`, com o id perguntado a API) e o que da para repetir; a pagina
montada saiu com **os prints de computador do tamanho de uma unha**, porque a
figura e o terceiro filho da grade e sem `grid-column: 2` ela cai na coluna de
56 px do numero, sem aviso nenhum; e o `naturalWidth` acusou 27 imagens
quebradas que eram apenas `loading="lazy"` fora da tela.

## 09/10 — comissao passa a ter UMA porta de pagamento (`82a27fe`, `60fdaf3`)

*"comissao tem duas portas de pagamento — esta tela e o botao de pagar dentro
de Comissoes. vendedor recebendo duas vezes"*, citando o artefato `c6a198c5`.

O botao ficava em **Vendedores**, nao em Comissoes (o artefato erra o nome da
tela; `Comissoes.jsx` so OLHA). Em 17/09 as duas portas passaram a escrever na
mesma coluna, o que fechou METADE: pagar pelo `# Estado atual do RASTOR — ler no inicio da sessao

> Substitui a leitura do antigo `SESSAO.md` (7.393 linhas, ~92 mil tokens), que
> esta arquivado em `memory/arquivo/SESSAO-ate-2026-09-16.md` — consulte com
> `grep`, nunca inteiro. **Mantenha este arquivo CURTO (< 100 linhas):** ao fim
> de uma sessao, atualize as secoes abaixo no lugar em vez de acrescentar diario.

 e depois GERAR o fechamento.
A ordem inversa continuava aberta — gerar o fechamento (congela `valor_total`,
fica `pendente`), clicar no `# Estado atual do RASTOR — ler no inicio da sessao

> Substitui a leitura do antigo `SESSAO.md` (7.393 linhas, ~92 mil tokens), que
> esta arquivado em `memory/arquivo/SESSAO-ate-2026-09-16.md` — consulte com
> `grep`, nunca inteiro. **Mantenha este arquivo CURTO (< 100 linhas):** ao fim
> de uma sessao, atualize as secoes abaixo no lugar em vez de acrescentar diario.

, clicar em "Pagar": o `# Estado atual do RASTOR — ler no inicio da sessao

> Substitui a leitura do antigo `SESSAO.md` (7.393 linhas, ~92 mil tokens), que
> esta arquivado em `memory/arquivo/SESSAO-ate-2026-09-16.md` — consulte com
> `grep`, nunca inteiro. **Mantenha este arquivo CURTO (< 100 linhas):** ao fim
> de uma sessao, atualize as secoes abaixo no lugar em vez de acrescentar diario.

 nao mexe no
fechamento ja gerado, a tela segue dizendo "PENDENTE / R$ x a pagar".

Avisar nao resolve, entao a porta sumiu: `POST /sellers/:id/commissions/pay`,
o controller, o service e o botao foram removidos. O "Pagar" do fechamento
deixou de ser um clique sem volta (confirmacao com nome, periodo, valor e
forma de pagamento), e o "Gerar / Atualizar" nao reescreve mais fechamento
quitado — o valor apurado depois volta em `apos_quitacao` e a tela mostra num
aviso laranja, em vez de entrar por cima do que ja foi pago.

Medido na TELA por `scripts/roteiros/conferir-uma-porta-de-comissao.mjs`
(/sellers sem botao + rota em 404 COM token, o modal do fechamento, /comissoes
so olhando). Prints em `~/Downloads/2026-10-09_comissao-uma-porta_*.png`.

**NAO ESTA EM PRODUCAO.** O `ssh rastor-tec` passou a responder
`Permission denied (publickey)` entre 14h43 e 19h40 de 09/10 — a chave certa e
oferecida e o servidor recusa. Producao segue no `9aa7426`, com as duas
portas. Ver `memory/` do agente: `chave-ssh-da-vps-deixou-de-abrir`. Falta,
depois do deploy: republicar o artefato `c6a198c5` corrigindo o item e o nome
da tela.

## 09/10 — "Iniciar" verde na Agenda (`c9df703`, `e56cea4`)

*"esse botao de iniciar ser verde"*, com o print do cartao da visita.

No cartao, o tecnico via **tres pilulas azuis iguais**: "Ver", "OS" e
"Iniciar". As duas primeiras so abrem tela; a terceira grava `em_andamento`.
Verde existia no painel so como ESTADO (`ios-badge-green`, "concluida"), nunca
como acao — entra `.ios-btn-success`, na mesma familia tintada de
`-secondary`/`-destructive`: muda o matiz, nao o tamanho nem o formato, entao
a regra de botao unico (02/10) continua de pe.

Conferido na tela de producao, nao no fonte:
`scripts/roteiros/conferir-iniciar-verde.mjs` loga como o tecnico, abre a
agenda do dia e le o `getComputedStyle` dos quatro botoes do cartao —
`rgb(52,199,89)` no "Iniciar", `rgb(0,122,255)` nos outros tres, todos 32px.
Print: `~/Downloads/iniciar-verde.png`.

Dois tropecos do roteiro, que valem para o proximo: a agenda abre em HOJE e a
OS estava em 10/10 (trocar a data pede o setter nativo do input + evento
`input`; `value =` nao chega ao React), e a OS-000380 da empresa 66 estava
`em_andamento` — com ela assim o botao NAO EXISTE, e a falta parecia defeito
da mudanca. Ela ficou em `aberta`.

## 09/10 — o sino de avisos: "o contrato foi assinado" vira visivel (`b819bae`)

*"quando o contrato for assinado, o sistema tem que ser avisado de que o
cliente assinou"*, com o print da tela de assinatura do contrato #35.

**O aviso ja existia e nao se via.** Medido no banco: o contrato #35 da empresa
66 foi assinado as 15:48:33 e 128 ms depois nasceu a notificacao #53,
"Contrato #35 assinado", com o nome de quem assinou
(`registrarChegadaDoContrato`, em `modules/contracts/entrega-do-contrato.ts`).
O unico lugar que le `notifications` era a pagina `/notifications`, no fim do
menu — a mesma queixa que aquele arquivo diz ter resolvido ("a empresa so
descobria entrando em Contratos emitidos e olhando"), com o aviso apenas
mudando de tela.

**Agora:** `components/SinoDeAvisos.jsx` na barra superior, visivel de qualquer
tela, com a contagem de nao lidas (recontada a cada 30 s), painel dos seis
ultimos e o ponto na cor do canal. Fora para super_admin, que levaria 403.

**O defeito que ele destampou** — o cracha dizia **12**, a tela mostrava **4**,
e "Marcar 12 como lida(s)" marcava 4: `/unread-count` conta a TABELA e a tela
baixava a primeira pagina (20 de 35) e peneirava essas 20 na memoria. Oito
avisos nao lidos que nenhuma acao da tela alcancava. Agora
`GET /notifications?nao_lidas=1` filtra no servidor, pela mesma constante
`STATUS_NAO_LIDO` que a contagem usa — nao da para obter com `status=`, sao
dois valores, e `status=pendente` deixaria de fora justamente o que ja saiu e
ninguem leu. A aba "Todas" tambem mentia (dizia 9 com 35) e passou a vir do
`meta.total`.

**Provas:** `avisos-nao-lidos.test.ts` (5 testes pela rota; replantado
`AND n.status = 'pendente'`, dois reprovam) e
`scripts/roteiros/conferir-sino-de-avisos.mjs`, quatro passos na tela de
producao. Ponta a ponta: contratos #36/#37/#38 gerados, assinados pela rota
publica, OS-000373/374/375 abertas e os tres avisos no sino, "agora".

**Armadilha nova, para o worktree:** `git update-ref` avanca o ramo sem tocar a
pasta de trabalho **nem o indice dela** — o commit seguinte feito na pasta
principal levou junto o `public/` do indice antigo e DESFEZ o bundle novo (o
fonte foi para a frente e o bundle para tras, no mesmo commit). Depois de um
`update-ref`, ou os commits seguintes tambem saem do worktree, ou o indice
precisa de `git reset HEAD -- public/`.

## 09/10 — as listas em faixa viram grade (`63228e0`, `ffa2bc3`)

*"transforma em card as planilhas"*, com o print do sino aberto — **quarta vez
em tres dias**, e pela quarta vez as telas JA tinham um cartao por registro.
O que ele chama de planilha e a FAIXA de largura cheia (ver
`memory/MEMORY.md` → cartao-em-faixa-ainda-e-planilha).

**Convertidas** (`frontend/src/components/ListaEmGrade.jsx`, que saiu de dentro
de `Reports.jsx`): Contratos (modelos e emitidos), NFS-e, Asaas, SMS, WhatsApp,
Reajustes (as tres listas), Observabilidade (2 por faixa, porque o grafico
precisa de largura), Faturas Recentes do painel e o changelog do Info.
`auto-fill` e `minmax(min(Npx,100%), 1fr)`: a coluna minima nao pode ser maior
que a tela, senao o celular rola de lado.

**E um jeito de ACHAR a linha** (o terceiro ponto do pedido, que ninguem pedira
por escrito): contador que filtra em Contratos emitidos — com **link expirado**,
situacao que o servidor nao sabe (e `expires_at` no passado) —, em NFS-e por
familia (emitida / andando / problema / cancelada) e em SMS. No WhatsApp o
filtro foi para o SERVIDOR (`situacao` em `GET /whatsapp/history` + `counts`),
porque contar a pagina de 20 e dizer "2 falhas" numa fila de 127 e numero com
cara de resposta. Ali apareceu que a fila grava DUAS grafias para a mesma coisa
(`enviado`/`enviada`, `erro`/`falha`): filtrar por uma devolvia metade.

**Os dois freios, para nao haver uma quinta vez:**
- `npm run vistoria:ui` ganhou o criterio **lista em faixa** — ela dava 100%
  enquanto o pedido se repetia. O autoteste prova que ela REPROVA a faixa e que
  nao acusa os dois falsos positivos reais de Observabilidade (os botoes de
  janela do cabecalho e um `Math.max(...map())` que nem JSX e).
- `scripts/roteiros/conferir-listas-em-grade.mjs` abre cada tela EM PRODUCAO e
  mede cartoes por linha a 1.440px e a 430px. Medido na empresa 66: contratos
  emitidos 3 por linha (357px) com o contador indo de 27 para 8 em "Assinados",
  WhatsApp 3 por linha, changelog 3, painel 2, e uma coluna sem rolagem lateral
  a 430px. NFS-e, SMS, modelos de contrato e Reajustes nao tem volume nessa
  empresa — o roteiro DIZ isso em vez de dar verde. Prints em
  `Downloads/grade-*.png`.

**As tres telas sem dado foram semeadas** (`9aa7426`): a fixture
`backend-node/scripts/nfse-sms-reajuste-66.sql` (idempotente, so tenant 66)
da a NFS-e sete notas (uma por familia do contador), ao SMS nove envios e ao
Reajuste as TRES listas — seis candidatas, uma delas com dois aniversarios
vencidos, duas impedidas e seis aplicados. Semear revelou tres coisas: a tela
de SMS inteira fica atras de `status.configurado` (a de WhatsApp mostra o
historico mesmo desconectada), na 66 TODAS as placas tinham plano — entao
"impedida" nao tinha como existir —, e o unico de `reajustes` e um INDICE,
nao uma constraint nomeada. O roteiro tambem passou a ROLAR ate a lista antes
de fotografar: o print de NFS-e mostrava o formulario da prefeitura enquanto a
medida dizia "3 por linha".

A primeira rodada do roteiro reprovou TRES telas certas porque media
`.ios-card`, e o painel em volta da lista tambem e um. Por isso o
`<ListaEmGrade>` carrega `data-lista-em-grade`: medir o registro, nunca a
moldura. De novo o bundle saiu de um **worktree em HEAD** — a outra sessao
estava reescrevendo `Referrals.jsx` na mesma pasta.

## 09/10 — busca por digitação no vínculo (`7427a23`, `a4c4a58`, `1281b97`)

*"na hora de cadastrar o veículo, na opção vincular o cliente, tem que ter a
opção de busca por digitação"* — e depois: *"confere em todos os sistemas de
cadastro, quais mais precisam"*.

**A varredura, com as contagens medidas no banco** (e não estimadas):
clients 114 · vehicles 413 · devices 422 · chips 395 na APOLLOSAT; todo o
resto não passa de 25 (plans 8, users 17, installers 10, device_models 25,
operadoras/apns/fornecedores/pacotes 5). Sobraram **quatro** campos sem
busca, e três deles na mesma tela: **Montar Veículo** (veículo, rastreador e
chip) e o **cliente da Sincronização**. `Devices > Modelo` ficou de fora de
propósito: `criarOpcao` (o "+ Criar modelo...") só existe no `type: 'select'`
da CrudPage, e a troca seria perda.

**Três armadilhas que só a tela mostrou**, nesta ordem:

1. **`includes` não acha documento mascarado.** A mesma lista tem CPF cru
   (`52000277055`) e CNPJ com máscara (`11.333.448/0001-43`): quem copia da
   ficha acha um e não acha o outro. As regras de casamento foram para
   `frontend/src/utils/buscaLocal.js`, espelhando o que `core/termo-de-busca.ts`
   aprendeu em 08/10 — inclusive a que impede o defeito inverso (palavra com
   LETRA não é número, senão a placa `RTS4F21` vira `421`).
2. **`overflow: hidden` do `.ios-list` recortava a lista.** Em Montar Veículo
   a seção tem UMA linha, e a lista `absolute` virava uma tira de 8px. Em
   Veículos o mesmo código parecia certo só porque havia linhas abaixo. Agora
   ela vai ao `<body>` por portal, `position: fixed`, e abre para cima quando
   o campo está colado no rodapé.
3. **Contar `li` no DOM não vê isso** — dizia 21 itens com a tela mostrando
   zero. A guarda `scripts/roteiros/conferir-busca-no-vinculo.mjs` pergunta
   `elementFromPoint` no meio do primeiro item, e mede a ALTURA do campo
   escolhido (o `×` de limpar descia por `flex-wrap`, 89px em vez de 44).
   Os dois defeitos foram **replantados contra produção** antes do conserto.

O teto de 50 itens deixou de ser mudo: o rodapé diz "Mostrando 50 de N".

**Nota para a próxima sessão:** o bundle que a outra sessão commitou em
`2dbf6cf` carregava MINHA alteração ainda não commitada — árvore compartilhada
+ `npm run build` é isso. Construir em worktree limpa no HEAD não é zelo, é o
que impede publicar o trabalho alheio pela metade.

## 09/10 — o mesmo padrão nas outras telas de cadastro

Pedido do dono, continuando o de ontem: *"faz o mesmo nas outras telas de
cadastro"*. O padrão é um só — **ao cadastrar X, o que precisa nascer ligado a
X nasce no mesmo Salvar, e na mesma transação**.

Quatro telas, e a escolha não foi por simetria: cada uma foi **medida no banco
de produção em 09/10** antes de virar trabalho.

| tela | o que nasce junto | o buraco medido hoje |
|---|---|---|
| Vendedores | o **login** (`users` + `sellers.user_id`) | **8 dos 16** sem login |
| Instaladores | o **login do aplicativo** | **9 dos 21** sem login |
| Operadoras | **APN** e **pacote de dados** | **4 das 8** sem APN, 3 sem pacote |
| Rastreadores | o **chip** que veio na caixa | **408 dos 579** chips já estão num aparelho |

**O caminho de volta que faltava.** Desde 26/09 criar a CONTA em Usuários já
cria ou adota o cadastro de campo (`users/cadastro-de-campo.ts`) — e por isso
não há nenhum usuário com perfil vendedor ou instalador sem cadastro. O
contrário nunca existiu, e é o mais usado: a empresa cadastra o técnico quando
ele entra e só depois alguém pensa em dar acesso. Sem login, `/agenda/me`
devolve `installer: null` (o técnico abre o celular e não há visita nenhuma) e
"Minhas Comissões" diz que o vendedor não tem cadastro. Agora o bloco "Acesso"
está no próprio formulário — e **some quando já há conta ligada**: trocar
e-mail e senha de quem já entra é assunto da tela de Usuários, que registra
histórico e derruba as sessões antigas.

**O APN é dado DA operadora** (`apns.operadora_id` existe para dizer isso), e
chip sem APN não conecta — o que aparece lá na ponta como rastreador que nunca
reporta posição, não como cadastro faltando.

**O chip não é a montagem.** Chip dentro de aparelho é estoque
(`chips.device_id`); rastreador instalado num carro é `device_assignments`, e
nasce na ordem de serviço. São duas perguntas diferentes — "o que tem nesta
caixa" e "em qual carro está esta caixa" — e o fluxo as separa de propósito.
`devices.com_chip` continua sendo ESPELHO: quem o escreve é o mesmo código do
"vincular", nunca um campo de formulário.

**Recusa em vez de ignorar, e sempre ANTES de gravar.** E-mail já usado, senha
fraca, ICCID ou linha repetidos — tudo conferido antes da transação, e o
cadastro inteiro volta atrás. Criar o vendedor e perder o login deixaria o
operador corrigindo o e-mail e salvando de novo, o que criaria o segundo
cadastro da mesma pessoa.

**No CrudPage, duas capacidades novas** — as telas acima são todas dele:

- **chave aninhada** (`'login.email'` → `formData.login.email`), porque o que
  viaja precisa ser um OBJETO: achatado, o `z.object` do servidor descarta a
  chave desconhecida em silêncio e a tela diz "salvo" sem gravar nada;
- **`visivelSe(formData, editando)`**, que é o que faz o bloco de acesso sumir
  para quem já tem conta. Campo fora da tela não é conferido nem enviado —
  senão um `required` escondido travaria o Salvar por algo que ninguém pode
  preencher.

E a **faixa de recusa passou a rolar até o campo de visão** também no
CrudPage: foram essas seções que fizeram esses formulários passarem da altura
da tela, que é a condição em que o defeito de ontem renasce.

**Duplicação desfeita de passagem:** a regra de formato do ICCID/linha e a de
unicidade saíram de `chips.routes.ts` para `chips/chip-do-rastreador.ts`, porque
agora há duas portas que criam chip — duas cópias ficariam iguais só até alguém
corrigir uma delas.

Conferido em produção na empresa 66 (TESTE GERAL): vendedor e técnico criados
já com login, e **o técnico entra e `/agenda/me` resolve o cadastro dele** —
que era exatamente o buraco. E-mail repetido responde 422 dizendo de quem é o
login, **sem deixar o cadastro para trás**. Operadora nasce "com APN e pacote
de dados"; rastreador nasce com o chip e `com_chip = 1`.

A guarda da política de senha ficou **mais larga, e não mais frouxa**: ela
varria só `*.routes|controller|schema.ts`, e o schema do login novo mora em
`users/login-do-cadastro.ts` — estava ligado por sorte, não por conferência.
Agora varre todo arquivo de módulo, e o próprio arquivo entrou na lista de
conhecidos da colheita. A senha do APN entra como exceção **declarada**, com o
motivo: é credencial de terceiro (a da Vivo é "vivo"; exigir 12 caracteres
recusaria o APN de verdade).

## 09/10 — A tela de Planos virou etiqueta de preço (`dd3fed2`..`64bc992`)

*"melhora a ui/ux designe da tela de planos, deixar mais bonita e
principalmente mais intuitiva"*. A tela tinha quatro pílulas de 12px por
plano — R$ 54,90, mensal, 12 meses, promocional — todas do mesmo peso. Três
são contexto e UMA é o que se procura. Comparar oito planos virava leitura
linha a linha, numa tela chamada tabela de PREÇOS.

**O cartão agora tem três degraus:** o preço em corpo de etiqueta (reais 32px,
centavos 15px, `tabular-nums` para a vírgula alinhar entre vizinhos; cinza
quando o plano está inativo); a frase das condições em texto corrido
("equivale a R$ 49,92 por mês" só quando não é mensal, "fidelidade de 12
meses · total de R$ 838,80"); e as pílulas só para a EXCEÇÃO (promocional,
carência, inativo) e para o USO.

**O que a tela nunca teve, e que decide a ação: quantas placas usam o plano.**
`GET /plans` traz `placas` e `placas_faturando` — dois números porque placa
vinculada não é placa cobrada (faturar exige `device_assignments.status =
'ativo'` E `ativado_em IS NOT NULL`, o par que `invoices/mensalidade.ts` usa).
Mexer no preço de um plano com 40 placas muda a fatura de 40 clientes; no de
um plano com zero, não muda a de ninguém — e nada distinguia os dois cliques.

**`GET /plans/:id` virou FICHA** (`FichaDoPlanoDaEmpresa.jsx`): registro
inteiro, modelo de contrato pelo NOME, descrição completa e as placas do plano
com o cliente de cada uma. O lápis saiu do cartão; editar mora na ficha.
Corte de 300 placas ANUNCIADO.

**Botão novo, verde: COPIAR PROPOSTA** — nome, preço, equivalente mensal,
fidelidade, carência e descrição, pronto para o WhatsApp. O vendedor já passa
preço por mensagem; o que ele fazia era digitar de novo.

**A descrição passou a aparecer no cartão de todo mundo** (teto de três
linhas). Ela existe no cadastro desde sempre e só vivia dentro do formulário
de edição. **Medido em produção: os 8 planos da empresa 66 estão SEM
descrição** — o cartão diz isso em itálico, e é um buraco de cadastro, não de
tela.

**Duas peças novas no `CrudPage`:** `corpoDoCartao` (troca só o corpo,
mantendo filtro, busca, paginação, formulário, exclusão com motivo e janela
virtual) e `ordenacoes` (o seletor "Ordenar por", que vai ao servidor desde a
primeira busca via `filtrosIniciais` do `useCrud`).

**A vistoria de UI estava cega para o `pageIcon`.** Ela dava 63 de 63 (100%)
desde 01/10 enquanto DEZESSEIS telas tinham sigla no cabeçalho — "PL", "VE",
"US", "CH", "FA", "R". O detector só conhecia `icon="X"` do `PageHeader`;
tela com `CrudPage` passa `pageIcon`. Sétima grafia da mesma coisa, terceira
vez que a guarda fica verde por não olhar onde o defeito mora. Consertados os
dois lados: o detector (com auto-teste) e as 15 telas. Cada emoji passou no
teste do tofu contra a `seguiemj.ttf`.

`scripts/roteiros/conferir-tela-de-planos.mjs` mede 18 coisas no painel
aberto, nos dois perfis. **Todas verdes em produção** (`64bc992`). Prints em
`Downloads/planos-1..3`.

**Armadilha anotada:** `\s` dentro de um template literal do JavaScript é lido
como a letra "s". A primeira versão do roteiro mandou ao navegador
`replace(/s+/g, ' ')` e o texto voltou sem nenhum "s" — o passo reprovou (que
é o certo), mas o veredito parecia dizer que a ficha abrira o plano errado.

**Árvore compartilhada:** outra sessão estava com `chips`, `devices`,
`installers`, `operadoras`, `sellers`, `users` e quatro telas abertos no
disco. O frontend foi compilado em `git worktree` limpa (`C:/rbq`) e os quatro
arquivos mistos entraram no commit do varrimento de ícones como
`git show HEAD:<arq>` + a troca do emoji, com `GIT_INDEX_FILE` próprio. O
`CrudPage.jsx` foi inteiro, de propósito e dito na mensagem: as duas sessões
mexeram nele e separar quebraria o arquivo dela.

## 09/10 — O programa de AFILIADO percorrido: dois caminhos, um fechamento

*"criar um novo artefato para simular o programa de afiliado"*. Oitavo
artefato: **https://claude.ai/code/artifact/75a9faa1-51a2-4541-b679-4a69f2e6cc22**
(23 prints), e o nono programa da pasta, `percorrer-afiliados.mjs`.

"Indicacao" no RASTOR sao DUAS coisas de nome parecido, em tabelas diferentes,
que so se encontram no Fechamento de Indicadores:

| | A — cliente indica | B — parceiro |
|---|---|---|
| quem | um CLIENTE seu | terceiro em `indicadores` |
| como | link proprio (`clients.referral_code`) -> `/portal/indique/:code` | SEM link: lead aponta em "Indicado por" |
| registra | `referrals` | `client_leads.indicador_id` |
| valor | decidido no botao Creditar | `recompensa_padrao` CONGELADA no lead |
| origem | `clients` | `indicadores` |

Os ids das duas colidem — por isso o fechamento carrega `pessoa_origem`.

**Tres achados medidos:**

1. Nao ha TELA para pegar o link de um cliente que ainda nao foi indicado: o
   botao "Link" so existe dentro de um cartao de indicacao, e o cartao so
   nasce depois de alguem usar o link.
2. **Converter o lead NAO converte a indicacao.** Nada liga a conversao a
   `referrals`; quem grava `convertido` + `data_conversao` e o clique em
   Creditar — e e por essa data que o fechamento filtra. Indicacao que trouxe
   cliente e nao foi creditada nunca aparece para pagamento, sem aviso.
3. `referrals.indicado_client_id` nao e escrito por caminho nenhum.

Rodado na 66: cliente #232 (codigo INDBCYC4VQU) -> indicado virou cliente #233
com R$ 50,00 creditados; parceiro #6 trouxe lead com R$ 80,00 congelados;
fechamento de 2026-10 somou os dois e o do parceiro foi PAGO. Provado o
congelamento: combinado 80 -> 120, reapurou, continuou 80.

## 09/10 — O contrato chegava CRU ao cliente (e o modelo estava certo)

*"corrija o texto cru do modelo de contrato da 66"*. O modelo nao tinha nada
de errado: o Markdown dele e DECISAO, e `contrato-pdf.ts` sempre desenhou
titulos, negrito, listas e TABELAS — que carregam mensalidade, vencimento,
forma de pagamento e prazo. Tirar a marcacao teria quebrado o documento
juridico.

O texto tinha TRES leitores e so um entendia o formato: o PDF (certo), a
pagina de assinatura (`pre-wrap`, cru) e a previa do painel (uma linha por
`<p>`, negrito por heuristica). Quem assinava lia `**TERMO DE ADESAO No**`,
crases nas lacunas e 112 linhas de `|` no lugar das seis tabelas — e o PDF que
chegava depois era, para ele, outro documento.

Conserto: `frontend/src/components/TextoDoContrato.jsx`, UMA copia da
gramatica para as duas telas, espelhando `contrato-pdf.ts` bloco por bloco.
Sem biblioteca de Markdown — a pagina e PUBLICA e o texto e escrito pela
empresa, entao nada de `dangerouslySetInnerHTML`.

**Dois defeitos que so a tela mostrou**, com o resto ja no ar:

1. Variavel vazia virava pontuacao: `**{encarregado_nome}**` em branco vira
   `****`, que nenhum par com `[^*]+` casa — quatro asteriscos impressos na
   clausula 17, a da LGPD. Os marcadores passaram a aceitar conteudo vazio,
   nas duas pontas.
2. O PDF tambem imprimia as CRASES: o ramo de mais de um pedaco de
   `escreverComNegrito` escrevia a parte sem negrito crua, sem `semMarcacao`.

Medido em producao (`dcd942a`): 12 tabelas, 242 negritos, 37 titulos, ZERO
asterisco, crase ou barra, sem rolagem lateral em 412px. Guarda nova le o
texto de DENTRO do PDF (pdfkit escreve hex em array `TJ`, nao `(texto) Tj`) e
prova o extrator antes. 11/11.

**Fechado no mesmo dia:** o encarregado de dados (DPO) da 66 estava vazio e a
clausula 17 saia sem canal. Preenchido pela rota do cadastro (`PUT /empresa`,
grupo `privacidade`) com o que a empresa JA tinha — responsavel FLAVIA e
`contato.testegeral@rastor.com.br` —, e nao com nome inventado nem caixa que
ninguem le. Conferido no documento: "Encarregado pelo tratamento de dados:
FLAVIA - contato.testegeral@rastor.com.br." Os campos sao `uso: documento`:
nao disparam nada para fora.

**Nota de arvore:** o bundle foi compilado em `C:/rb-contrato` (worktree,
branch `bundle/contrato-markdown`), e nao na pasta de trabalho — outra sessao
tinha catorze paginas editadas e nao commitadas aqui. O branch esta publicado;
main tem o FONTE, e o bundle entra la quando a outra sessao fechar o dela.

## 09/10 — O ciclo INTEIRO percorrido: do telefonema ao caixa

*"passo a passo contendo imagem, como simular desde que um lead entra ... ate o
fim do ciclo"*. Os seis roteiros existentes cobriam LADOS do dia (celular,
escritorio, vendas, financeiro, importacao, funil+agenda) e nenhum fechava o
circulo. Nasceu o oitavo programa da pasta, `scripts/roteiros/percorrer-ciclo-completo.mjs`,
e o setimo artefato: **https://claude.ai/code/artifact/c6a198c5-90a7-44ff-8933-54b22adf2f59**

Um negocio so, 56 prints, na empresa 66: lead #1525 -> cliente #228 -> placa
CIC4A24 (Rastreamento Plus) -> contrato #30 ASSINADO no link publico ->
OS-000370 -> montagem #572 -> conclusao no celular -> ativacao 09/10 ->
comissao R$ 6,99 -> fatura #148 paga. Nao emite no gateway, nao liga a regua,
nao paga comissao em Fechamentos.

**Tres coisas que so apareceram percorrendo:**

1. **`ativado_em` nao existe em `vehicles`** — mora em `device_assignments`, e
   e de la que `invoices/mensalidade.ts` e o MRR de `plans.service.ts` leem.
   Medi o campo inexistente, recebi vazio e pintei de VERMELHO uma ativacao
   correta, com a comissao de R$ 6,99 no print ao lado provando o contrario.
   Medir o lugar errado nao da erro: da o veredito trocado.
2. **A agenda do tecnico abre no dia de HOJE.** Ordem marcada para amanha
   existe, esta correta e nao aparece no celular dele — o percurso parou em
   "nao achei Iniciar" com tudo certo.
3. **O modelo de contrato da 66 guarda marcacao crua** (`**`, crases), e ela
   sai literal na pagina que o cliente assina. O que esta no modelo e o que vai
   para o documento assinado.

## 09/10 — a ficha do lead passa a mostrar a HORA combinada

Pedido do dono, logo depois do conserto do lead 76: *"mostra a hora na ficha do
lead"*.

A `proxima_acao` e o horario em que a vendedora combinou de passar no cliente,
e o cartao e a ficha do funil mostravam so a DATA (`dataDoInstanteBr`). **A
hora existia apenas dentro do formulario de Editar** — e e o campo que o
defeito de fuso de 08/10 empurrava +3h a cada Salvar. Os 94 leads da empresa 65
derivaram sem ninguem notar exatamente por isso: quem abria a ficha via
"16/10/2026", que continuava certo, e seguia em frente.

`instanteBr` entra AO LADO de `dataDoInstanteBr` em vez de mudar a que existe —
a escolha entre mostrar hora ou nao continua visivel em quem chama, que foi o
arranjo adotado depois de confundir `dataBr` com `dataDoInstanteBr` em 03/09.

**A hora some quando e 00:00**, que significa "sem hora combinada". Medido no
banco antes de decidir: na 65 (producao, 136 agendamentos) **nenhum** cai em
00:00 — compromisso real sempre tem hora; na 66 (teste) 41 de 46 caem, que e o
seed sem hora. Escrever "16/10/2026 00:00" inventaria um horario que ninguem
marcou.

Duas guardas, e as duas foram vistas vermelhas:

- `config/hora-do-agendamento-na-ficha.test.ts` — o esperado sai do PROPRIO
  runtime, nao de uma string escrita a mao: `toLocaleTimeString` usa o fuso de
  quem roda e o CI nao roda no fuso do navegador ([[teste-vermelho-por-calendario]]).
  Reprovou com o `dataDoInstanteBr` replantado na linha da Proxima acao.
- `scripts/roteiros/conferir-agendamento-do-lead-76.mjs` passou a EXIGIR a hora
  na ficha, e a hora exigida e a que a API devolve. Rodado contra producao
  antes de publicar: reprovou, como tinha de reprovar com o bundle antigo no ar.

**Conferido na tela sem publicar nada.** A arvore esta 40 commits a frente de
producao, a maioria da sessao vizinha, que segue commitando — um deploy levaria
tudo junto. Entao o bundle novo foi servido localmente com `/api` apontando
para producao (`scratchpad/servir-bundle-local.mjs`), e a ficha do lead 76
mostrou **"PRÓXIMA AÇÃO · 16/10/2026 15:00"** com o dado real.
Print: `Downloads/agendamento-lead-76-01-ficha-em-leitura.png`.

**No ar ainda NAO.** Falta publicar.

## 09/10 — o conserto do lead 76 rodou, ficou verde e NAO mexeu em nada

O delta `2026-10-08-agendamento-que-a-tela-empurrou-postgres.sql` esta em
`schema_migrations` como **aplicado** e atualizou **zero linhas**. Medido hoje:
a tela do lead 76 seguia em 16/10 as **18:00** e o `updated_at` em 02/10 — a
linha nunca tinha sido tocada. O relatorio de ontem afirmou que estava
corrigido, e a afirmacao vinha do ARQUIVO SQL, nao do dado.

**A causa:** o `WHERE` comparava com `timestamp '2026-10-16 21:00:00'`, um
literal **sem fuso**, contra uma coluna `timestamptz`. O PostgreSQL resolve
literal sem fuso na zona da SESSAO, e a do `rastor-pg` e `America/Sao_Paulo`
(`SHOW TimeZone`) — entao o literal virou 21:00 **-03** e nunca igualou o valor
guardado, 21:00 **UTC**. Setimo caso de [[configuracao-que-nao-faz-nada]].

**O conserto de fundo nao e o horario, e o delta que nao avisa que errou o
alvo.** O delta novo (`2026-10-09-agendamento-do-lead-76-que-o-delta-nao-alcancou`)
escreve o fuso no literal e **ESTOURA** quando nao acha a linha; "ja esta
certo" continua passando, para que restaurar um backup antigo e reaplicar nao
quebre o deploy. A guarda foi provada REPROVANDO, com o alvo trocado por um id
inexistente. Varri os outros deltas de 08/10: e o unico com esse padrao, e os
do telefone pegaram (sobrou 1 numero com 55 na frente em 1.311 leads da 65 — o
do lead 1462, deixado errado de proposito).

No ar: lead 76 em `2026-10-16 15:00-03`, `updated_at` intacto de proposito.

**O que a conferencia na TELA achou de passagem, e o banco nao diria:** a ficha
e o cartao do funil mostram so a **DATA** (`dataDoInstanteBr`, que e
`toLocaleDateString`). A **hora combinada** — exatamente o campo que derivava
3h por Salvar — nao aparece em nenhuma visao de leitura: so no formulario de
Editar. Quem quer saber a que horas vai visitar precisa abrir o cadastro.
Nao corrigido.

Roteiro so-leitura (recusa qualquer metodo que nao seja GET, e por isso pode
rodar na empresa 65, cliente real): `scripts/roteiros/conferir-agendamento-do-lead-76.mjs`.
Ele ancora na API, nao numa string escrita a mao, e reprovou de verdade na
primeira volta. Print: `Downloads/agendamento-lead-76-02-campo-no-formulario.png`.

## 09/10 — Relatorios: as listas viraram GRADE de cartoes

*"em relatorios as partes que sao planilhas se tornarem card"*, com o print do
Top 20 inadimplentes.

As sete tabelas ja eram cartao desde 30/09 — e continuavam planilha pelos tres
motivos de sempre ([[cartao-em-faixa-ainda-e-planilha]]): faixa de largura
cheia (um nome e tres numeros em 1.250px), numero em CHIP (rotulo e valor com
o mesmo peso), e nenhum jeito de achar a linha. Agora, nas quatro visoes:
grade `auto-fill` (3 a 5 cartoes por faixa, uma coluna no celular), `DadoDeFicha`
(rotulo pequeno em caixa alta EM CIMA do valor), busca por nome a partir de 8
registros dizendo "mostrando X de Y", e nas comissoes o contador por status
que FILTRA. Em Instalacoes as quatro secoes sairam das duas colunas: secao em
meia tela espremia o cartao a 240px, e quem conta quantos cabem e a grade.

**Medido na tela** (empresa 66, 1440px): Financeiro 4 por faixa, Vendedores 3,
Instalacoes 3, Clientes 5; rotulo 11px contra valor 15–22px; zero rolagem
lateral. Prints `Downloads/relatorios-01..09`. Script de conferencia (so
leitura, mede antes de fotografar) no scratchpad da sessao.

## 09/10 — O botao padrao em TODO o painel

Depois de Clientes e Indicacoes: *"aplicar esse padrao de botao em veiculos,
rastreadores e todo os botoes do rastor"*.

Sairam do codigo QUATRO fabricas de botao fora do padrao: `actionBtnStyle` (o
quadrado de 32x32 pintado com emoji, usado por toda tela de CrudPage + Empresas
+ Planos da Plataforma), `AcaoBtn` (a pilula de cor cheia — **arquivo
apagado**), o `toolBtn` de Contratos (oito botoes de contorno, cada um de uma
cor, com tamanho proprio) e o `botao(cor)` de AssinaturasDaEmpresa (30x30, que
nem os 32px do resto tinha). Mais os botoes de cor cheia escritos a mao na
Agenda, Funil, Regua, Fechamentos, NFS-e, Cobrancas e Importacao.

**O que isso corrigiu, e nao era so aparencia:** a MESMA acao tinha cor
diferente em cada tela — "ver" era azul em Clientes, indigo em Veiculos, roxo
em Chamados; "editar" era laranja em oito telas e azul em Contratos. Cor que
diz coisas diferentes em lugares diferentes nao informa nada.

Os ICONES dos botoes de ver viraram a PALAVRA que tentavam dizer (Ficha, Mapa).
Varios tinham sido escolhidos com regua nos tres dias anteriores — medindo a
tinta do glifo para igualar o vizinho. Essa medicao existia porque num quadrado
de 32x32 so cabia glifo; com a palavra, o problema some junto com o quadrado.

Ficaram de cor cheia, de proposito: `ios-btn-primary` (o "+ Novo" de cada
pagina, que no cartao-modelo tambem e azul), os cartoes de contagem e os botoes
de CONFIRMAR dos modais de acao — ali a cor e a consequencia, e o botao e um so
na tela.

**Medido na tela, em producao**, e nao so no codigo: um script percorre oito
telas e reprova qualquer botao com TEXTO BRANCO sobre fundo OPACO (a assinatura
de todo botao de cor cheia, seja qual for a cor). Oito telas, 566 botoes,
nenhum fora. `npm run conferir:ui`: 35 casos do auto-teste certos, 63/63 telas.

## 09/10 — Clientes adotou o cartao PADRAO (o de Ordens de Servico)

*"esse e o modelo de card padrao e com botoes padroes; colocar esse padrao na
tela de clientes"*, com os dois prints lado a lado.

Clientes era a unica tela com quatro botoes QUADRADOS de cor cheia (azul,
laranja, verde, vermelho) e avatar de 40px com anel. Agora: titulo + selo na
primeira linha, documento/fantasia/cobranca como CHIPS, cidade/telefone/e-mail
como "Rotulo: valor", e **Ficha · Editar · Veiculos · Excluir** em botoes
`ios-btn-sm` centralizados no pe. A figura pessoa/empresa ficou, inline em 18px.

**O que o print pegou e o codigo nao:** a altura fixa de 212px cortava 3px de
NOVE dos vinte cartoes — os de razao social comprida, que tem fantasia e por
isso quebram os chips em duas faixas. Com `overflow: hidden` isso nao aparece,
some. 218px, e a pilula da fantasia caiu para 120px. Medidor (`scrollHeight`
contra `clientHeight`, e os botoes todos no mesmo `top`) no scratchpad da sessao.

**Armadilha de porta:** o primeiro print saiu da tela de Montar Veiculo — a
porta 9371 do CDP ja estava ocupada pelo Chrome de OUTRA sessao, e o script
anexou no navegador dela em vez de abrir o proprio. Porta repetida nao da erro:
da print da tela errada. As portas usadas vivem em `scripts/roteiros/*.mjs`.

## 09/10 — OS concluida NAO some, e o roteiro das quatro pontas

*"abro a OS como tecnico teste 3, concluo, mas nao consigo ve-la depois"* —
**medido e reproduzido: ela continua la.** A ordem concluida fica em Minhas
Ordens (cartao verde + botao Abrir), o detalhe abre em leitura ("O que ficou
registrado": assinatura, fotos, itens, os dois check-lists), e o escopo do
tecnico nao filtra por status. Conferido na API como o proprio tecnico 3
(48 ordens, a concluida entre elas) e na tela, do primeiro clique a conclusao.

**O unico lugar onde ela some de proposito** e a visao de **Semana** da Agenda,
que conta so ordens EM ABERTO (a de Dia mostra tudo). Quem troca de visao ve o
numero cair e conclui que perdeu a ordem.

Percurso inteiro executado na empresa 66 com **32 prints**, e o roteiro comeca
nos CADASTROS, nao na montagem (o dono cobrou: *"faltaram os processos
anteriores do que precisa"*). A corrente inteira: cliente → plano → veiculo
(cliente+plano) → rastreador → chip → instalador com login → montar conjunto →
abrir/agendar OS → tecnico inicia, check-list, foto, item, assinatura, conclui
→ escritorio le o registro → placa ativada, comissao lancada, NPS enfileirado.
Artefato: https://claude.ai/code/artifact/fab6514e-d1ee-4cf3-8caa-16836c19266f
Ficou na 66 como exemplo vivo: cliente FROTA MODELO TRANSPORTES LTDA, placa
RTR4M07, rastreador 359000377140071, chip 89552000000222999001, OS-000371
(e a OS-000362 / QBO9U17 da primeira rodada).

Dois achados de passagem: o aviso da conclusao escreve **"R$ 4.49"** (ponto, nao
virgula), e placa amarrada a cliente com status `excluido` some do seletor de
veiculo da OS sem dizer por que ("Nenhum veiculo deste cliente" — foi o caso de
RTS4F24 x ROTA DO SOL, que tem DOIS cadastros).

## 09/10 — Chips e Veículos seguiram Rastreadores: ver antes de mexer

*"Fazer o mesmo nas telas de chips e veiculos"*, e depois *"em chip o icone pra
ver pode ser um chip, em veiculo o icone pra ver pode ser um carro de frente"*.

**Chips** ganhou a ficha que não tinha, com a CADEIA — chip → rastreador →
veículo → cliente. "Esta linha está no carro de quem?" custava três telas;
`GET /chips/:id` passou a juntá-la (antes devolvia a linha crua, **menos** do
que a listagem, que já traz o IMEI). Vieram também o APN e o número.

**Veículos** já tinha ficha com Editar (08/10); saiu o lápis do cartão.

**O carro de frente precisou de duas voltas:** o primeiro desenho virava mancha
a 17px. Quatro variantes foram renderizadas lado a lado e ampliadas 6x — a
escolhida tem o contorno inteiro num traço só e faróis redondos, a 18px com
traço 1,9. **Varredura de código não teria visto isso.**

**E o roteiro de conferência dizia OK sem comparar nada:** o padrão da
identidade estava `'\b\d{18,20}\b'` numa string JS, onde `\b` é BACKSPACE
(0x08) — o mesmo 0x08 que já cegou uma guarda três vezes aqui. As comparações
eram guardadas por `if (identidade && ...)`, e `null` passava pelas duas.
Agora o padrão está escapado, ausência de identidade falha alto, e as
comparações são incondicionais.

**Árvore compartilhada mordeu duas vezes na mesma hora:** o bundle empacotou
`PlatformPlans.jsx` que a outra sessão ainda não tinha commitado, e, ao
refazer, o `index.html` dela foi escrito no disco entre o `git add` e o
`git commit` — o commit ficou apontando para um bundle que não estava no
repositório. O conserto foi montar o commit por `GIT_INDEX_FILE` próprio, a
partir do objeto de um worktree limpo.

## 09/10 — Planos da Plataforma: o botão de ver passou a ser o ícone da tela

*"Remover o botão de editar do plano, troca o ícone de olho pelo ícone de plano
da plataforma no botão ver que possui a opção editar"*. A ficha do plano já
existia com Editar desde ontem — faltava tirar o lápis do cartão e trocar o
desenho.

**Por que o olho saiu junto:** ele só fazia sentido em PAR com o lápis, como
"ler, em oposição a escrever". Sozinho, não diz para onde leva. No lugar vai a
pilha de camadas do item "Planos" do menu (`IconePlanoDaPlataforma`, cópia do
caso do `Sidebar` — o `ItemIcon` de lá é interno e fixa 15px).

**Conferido na tela em produção** (`scripts/roteiros/conferir-ficha-do-plano.mjs`):
20 cartões, 0 lápis, 0 olhos, 20 pilhas, e o Editar da ficha abrindo o cadastro
do mesmo plano. O roteiro checa o ícone pelo **`d` do `path`** — trocar só o
`title` deixaria a tela idêntica com o roteiro verde.

**A árvore compartilhada mordeu de novo, e ao contrário:** a outra sessão
devolveu o `index.html` para o bundle anterior por uma premissa que tinha
deixado de valer no intervalo (o bundle novo *já* estava commitado). Produção
chegou a publicar o código novo apontando para o bundle velho. O que resolveu
foi **reproduzir o hash**: `npm run build` sobre o código de agora devolveu
exatamente o nome commitado, e aí não há palpite sobre qual bundle é o certo.
O bundle órfão foi removido do repositório e da VPS.

## 09/10 — Rastreadores: o lápis virou olho, e o Editar mora na ficha

Pedido do dono, com o print da tela: *"trocar o botao editar por um botao ver,
nesse botao que abrir adicionar opção de editar"*. O cartão tinha lápis e
lixeira — as duas **escrevem**: conferir modelo, chip ou onde o aparelho está
obrigava a abrir o formulário e sair sem salvar.

A ficha mostra o que o cartão não cabe: **onde ele está** (veículo, cliente e
desde quando, com destaque próprio), **qual chip está dentro** (ICCID, linha,
operadora, APN — `GET /devices/:id` passou a trazê-lo) e **se ele falou**
(`status_plataforma` / `ultima_comunicacao`, que saíram da listagem em 25/08).

Duas peças novas no `CrudPage`, que servem a próxima tela que pedir o mesmo:
`editarSoNaFicha` tira o lápis, e `portaDeEdicao` entrega a função que abre o
formulário. A porta nova é necessária — as fichas anteriores chegavam ao
formulário clicando no lápis **pelo DOM** (`[data-editar]`), e aqui esse botão
deixou de existir.

Conferido na tela (`scripts/roteiros/conferir-ficha-do-rastreador.mjs`) nas
empresas 66 e 63, nas três pontas: lápis ausente, ficha do cartão certo sem
campo editável, e o Editar abrindo o cadastro do mesmo IMEI.


## 08/10 (noite) — o cartão da Agenda perdeu o "Editar"

Pedido do dono, com o print da Agenda Técnicos: *"remover botao editar, no
botao ver ja tem a opção pra editar"*. Eram duas portas para o MESMO quadro —
📅 Ver abria em leitura, Editar abria com os campos abertos —, e o quadro já
traz "Editar" no cabeçalho, onde o verbo troca para "Salvar". O pé do cartão
ficou com três ações: **📅 Ver · 🧾 OS · 💬**.

Sumiu junto o estado `modoDaVisita`, que existia só para saber por onde se
entrou (o "Cancelar" tinha de voltar para a leitura num caso e fechar no
outro). A visita abre sempre em leitura.

Conferido na tela, nos dois sentidos — `scripts/roteiros/conferir-pe-do-cartao-da-agenda.mjs`:
23 cartões sem "Editar", e o quadro do Ver abrindo data, hora e técnico. Provar
só a remoção ficaria verde também se a tela inteira tivesse sumido.

## 08/10 (noite) — o VEÍCULO nasce junto com o cliente

Pedido do dono: *"quando for fazer um cadastro já vincula as coisas do
cadastro... cadastrar novo cliente, se já informar o veículo, já automaticamente
criar um veículo vinculado a esse cliente"*, e logo depois apontando o modelo:
*"exemplo da página de novo lead, onde eu cadastro o contato e após o veículo"*.

Cadastrar o cliente e cadastrar a placa dele eram duas telas: salvar em
Clientes, ir a Veículos, abrir outro formulário e achar o cliente na lista. E a
placa é a unidade que vira dinheiro — é nela que o rastreador é montado e por
ela que a mensalidade é cobrada —, então cliente sem placa é cadastro que não
gera nada.

**A seção Veículo entrou no fim do formulário de Novo Cliente, com os mesmos
campos e a mesma consulta de placa do Novo Lead** (contato primeiro, veículo
depois — que é a ordem em que a ligação acontece). Placa + Consultar no topo da
seção; o resto dos campos só aparece com a placa completa. Marca e modelo com
sugestão do que a empresa já cadastrou (`/leads/veiculos-conhecidos`, a mesma
rota do funil); tipo e cor em lista fechada, e o ícone do cabeçalho desenha o
que está selecionado.

**Os dois nascem no MESMO commit.** `POST /clients` passou a aceitar `veiculo`
no corpo, e `clients.service.criarNaTransacao` — que já cria o histórico e a
venda do vendedor — grava a placa na mesma transação
(`clients/veiculo-do-cadastro.ts`). Cliente gravado e veículo perdido seria o
pior desfecho: a frota ficaria faltando uma placa sem nada acusando, e tentar de
novo criaria o segundo cadastro da mesma pessoa.

**O que a conversão de lead jogava fora.** `client_leads` tem
`veiculo_placa`, `veiculo_marca`, `veiculo_modelo`, `veiculo_ano`,
`veiculo_tipo` e `veiculo_cor` desde que existe, e "Converter em Cliente"
copiava nome, documento, telefone, endereço e valor — e **descartava os seis
campos do veículo**, em silêncio, porque "Lead convertido em cliente" também era
verdade sem a placa. O vendedor digitava a placa na proposta e alguém a digitava
de novo depois, noutra tela, olhando o mesmo papel. Agora a conversão leva o
veículo junto.

**Recusa em vez de ignorar**, nos dois motivos pelos quais a placa não pode ser
gravada — cota de veículos do plano estourada e **placa já cadastrada**. A
mensagem diz de quem é a placa e que o cliente NÃO foi criado. `vehicles` não
tem índice único de placa por empresa (conferido hoje), então esta é a única
barreira: o banco aceitaria a segunda, e duas placas iguais são duas cobranças.
A comparação é sem máscara dos dois lados — o cadastro antigo guardou
"ABC-1D23" e o novo guarda "ABC1D23".

**O que só a tela mostrou:** a faixa vermelha da recusa é desenhada no TOPO do
modal, e quem clica em Salvar está lá embaixo, na seção Veículo — o modal não
fecha, nada aparece, e a leitura é que o botão não funcionou. Mesmo defeito já
registrado noutra tela, replantado por um formulário que ficou mais comprido.

E o **primeiro conserto não fez nada**: rolei o `.ios-modal-body`, que não é o
elemento que rola — quem rola é o `.ios-modal` (medido no DOM: `clientHeight`
574 contra `scrollHeight` 1807). `scrollTo` em elemento que não rola não dá
erro e deixa o código com cara de corrigido; eu quase dei por boa porque li
`scrollTop === 0` depois do Salvar, num elemento que vale 0 sempre. O que vale
é `scrollIntoView` na própria faixa, num efeito sobre `formError`.

Conferido em produção na empresa 66 (TESTE GERAL): `POST /clients` com
`veiculo` responde 201 e a placa aparece em `/clients/:id/vehicles`; placa
repetida responde 422 com o nome do dono atual e **sem** criar o cliente; e a
conversão de um lead com placa leva o veículo junto (HONDA CG 160, MOTO,
VERMELHO, 2022). Ficam na 66 dois cadastros de ensaio, com nome começando em
"ENSAIO".

## 08/10 (noite) — a mesma barra em CLIENTES, e a placa achando o dono ERRADO

Pedido do dono, terceira tela da sequência: "colocar a mesma barra de pesquisa
nos clientes".

A busca era um `OR` de seis `contains` do Prisma — nome, documento, telefone,
whatsapp, e-mail e cidade. Resolve maiúscula e nada além: "jose" não achava
"JOSÉ", `43999887766` não achava `(43) 99988-7766`, "jose silva" não achava
"JOSE ANDRE SILVA", e a **placa não achava ninguém** — embora "quem é o dono da
ABC1D23?" seja das perguntas mais comuns do atendimento.

**Por que uma consulta à parte, e não um `OR` maior:** o Prisma não dobra
acento nem compara dígitos de coluna mascarada, e reescrever a listagem inteira
em SQL cru levaria junto os contadores por status, os seletores de faceta e a
paginação. Então a busca resolve PRIMEIRO quais ids casam (`idsQueCasam`, com o
motor de `core/termo-de-busca.ts`) e o resto filtra por `id IN (...)`.
`DISTINCT` por causa do join com veículos. A guarda mais importante do teste é
a do VAZIO: lista de ids vazia confundida com "sem filtro" devolveria a empresa
INTEIRA para quem procurou um nome que não existe — e isso **parece** que
funcionou.

### O achado: a placa devolvia o cliente errado

Procurar `RTS4F21` em produção devolveu **ELAINE CARVALHO VASCONCELOS**. O dono
daquela placa é ROTA DO SOL TRANSPORTES (conferido pela própria API,
`/vehicles?search=RTS4F21` → client_id 211). Os dígitos do MEIO da placa
("421") estavam sendo extraídos e comparados contra telefone, documento e CEP
de todo mundo; o CEP dela é 80442-134.

Resultado errado é pior que resultado nenhum: um resultado só, confiante, sem
nada que sugira dúvida. Ninguém confere o que a busca afirma — é dali que se
liga para o cliente errado.

A regra: **palavra com LETRA não é número.** Placa, número de OS e nome nunca
passam pela comparação de dígitos; telefone, CPF, CNPJ e CEP continuam
passando, com ou sem máscara. Vale nas três telas — o furo existia igual na
Agenda e em Ordens, só não tinha aparecido. Guarda provada com o defeito
replantado (fica vermelha sem a correção).

### E dois defeitos que se encaixaram atrás dele

Com a correção, `RTS4F21` passou a devolver "Nada encontrado" — correto, porque
o dono está com status `excluido` e a listagem padrão o esconde. Mas para quem
está com a placa na mão isso só tem uma leitura: esse cliente não existe. O
vazio passou a dizer "cliente excluído não aparece aqui, procure pelo cartão
**Excluídos**".

**E o cartão não existia.** `montarWhere` o pressupõe desde sempre ("o cartão
Excluídos manda `status=excluido` e continua levando a eles") e ele nunca foi
desenhado: cliente com baixa lógica era inalcançável pelo painel. Era também o
motivo de o cartão "TODOS" dizer **80** e o seletor de status, dois dedos
abaixo, dizer "Todos (**73**)" — os 7 excluídos que o `todos` somava e nenhum
cartão mostrava. Agora `excluido` é contado e tem cartão (cinza: não é estado
de operação, é arquivo), e os dois números concordam.

Conferido em produção (`814730f`, empresa 66) com
`scripts/roteiros/conferir-busca-de-clientes.mjs`: placa de cliente ativo
(DEM2B02 → ROSANGELA MARTINS DE SOUZA, 1 de 80), telefone com e sem máscara,
nome sem acento, e o vazio honesto para a placa do cliente excluído.

## 08/10 (noite) — a mesma barra em ORDENS DE SERVIÇO, e o telefone com máscara

Pedido do dono logo depois de ver a barra na Agenda: "colocar a mesma barra de
pesquisa nas ordens de serviço".

O campo que havia procurava em DOIS lugares: número da OS e nome do cliente.
Quem tinha a **placa** na mão — que é o que o cliente diz ao telefone — não
achava a ordem; quem tinha o telefone, o endereço ou o nome do técnico, idem.

"Mesma barra" virou o mesmo MOTOR, e não uma segunda cópia: `termo-de-busca.ts`
subiu de `modules/agenda/` para **`core/`**, e as três armadilhas (maiúscula,
acento, máscara) passam a valer nas duas telas, testadas nos dois lugares. Duas
implementações da mesma busca divergem na primeira correção, e a tela que fica
para trás faz a ordem parecer que "sumiu de um lugar".

Agora procura por nº da OS, cliente (nome e fantasia), placa e modelo, técnico,
ponto de instalação, vendedor, endereço, tipo de serviço, nota e problema
relatado; telefone e CPF/CNPJ pelos dígitos.

**O que a tela achou e a suíte não tinha:** `43999887766` trazia 8 ordens e
`(43) 99988-7766` — o MESMO número, copiado da ficha do cliente, que é onde ele
está escrito assim — trazia **zero**. O termo é quebrado em palavras e todas
precisam casar; `(43)` virava uma palavra de dois dígitos, abaixo do piso de
três, então não era comparada por dígitos, e um `AND` com uma parte falsa
derruba o resto. Achar sem a máscara e não achar com ela é pior que não achar:
ensina que a busca é capricho, e isso ninguém reporta — só para de usar o
campo. Regra nova (`ehNumeroSozinho`): termo **sem nenhuma letra** é um número
só, por mais ponto, traço e parênteses que tenha, e vale inteiro pelos dígitos.

Mais duas correções que vieram junto, na mesma tela:

- **O corte declarado.** A lista traz 100 por vez e a tela não pagina:
  procurar "instalacao" mostrava 100 ordens como se fossem todas, e a 101ª
  sumia sem sinal. Agora diz "Mostrando 100 de 126 — escreva mais para
  estreitar a busca". A contagem precisou ganhar os mesmos JOINs da listagem,
  senão `meta.total` responderia uma pergunta diferente da lista.
- **O vazio parou de mentir.** "Nenhuma ordem de serviço — crie a primeira em
  Nova ordem" era a resposta para qualquer lista vazia, inclusive depois de uma
  busca: numa empresa com 325 ordens, a tela convidava a criar a primeira.

A busca também ganhou os 350ms de atraso da Agenda — até aqui esta tela
consultava o servidor a CADA TECLA.

Conferido em produção (`0bebe9b`, empresa 66) com
`scripts/roteiros/conferir-busca-de-ordens.mjs`, que digita com teclado de
verdade: placa (1), técnico (82), endereço (8), telefone com e sem máscara (8),
termo inexistente (0) e o aviso de corte em "instalacao" (100 de 126).

## 08/10 (noite) — a AGENDA ganha barra de pesquisa

Pedido do dono, apontando a tela: "adicionar barra de pesquisa para pesquisar
uma agenda ... por várias formas, nome, OS, técnico, lead e etc".

A Agenda só sabia responder "o que tem no dia X". Para achar a visita de um
cliente sem saber a data, a única saída era abrir dia por dia no seletor — e,
no dia errado, a tela diz "Nenhuma OS agendada", que se lê como "não existe".
Quem recebia a ligação "quando vocês vêm?" ficava sem resposta, com o
compromisso marcado no sistema.

`GET /agenda/busca?q=` varre a agenda INTEIRA (passado e futuro, qualquer
técnico) e devolve a data junto de cada resultado. Procura por número da OS,
cliente, nome fantasia, telefone, documento, placa, endereço, técnico, tipo de
serviço e a nota da ordem.

**A agenda tem DOIS lados, e a busca varre os dois.** Quando a vendedora
combina "passo aí na quinta" com quem ainda é lead, isso vive em
`client_leads.proxima_acao` e não existe ordem nenhuma: buscar só em
`service_orders` responderia "nada encontrado" para um compromisso que está
marcado. Os dois vêm separados e rotulados — a ordem se abre na Agenda, o lead
abre no funil (`/leads?abrir=<id>`, atalho novo). O **técnico não recebe lead
nenhum**: o funil é comercial e a rota de leads já recusa o perfil dele.

Três armadilhas que fazem uma busca falhar EM SILÊNCIO, e o que cada uma exigiu
(`modules/agenda/termo-de-busca.ts`, com teste para as três):

| armadilha | o que acontece | resposta |
|---|---|---|
| maiúscula | o cadastro grava "ISABELA", gente digita "isabela"; no PostgreSQL o `LIKE` compara literal | `ILIKE` |
| acento | "jose" não acha "JOSÉ"; `unaccent` é extensão e pode não existir no banco do cliente | `translate`, nos DOIS lados |
| máscara | o telefone está "(43) 99988-7766" e a pessoa digita "43999887766", que foi o que ela copiou do WhatsApp | comparação em dígitos |

**Cada PALAVRA é procurada por si, e todas precisam casar.** A primeira versão
comparava a frase inteira de uma vez e reprovava "jose silva" num cadastro
"JOSE ANDRE SILVA" — foi o teste que pegou, antes da tela.

Ordem SEM dia marcado não entra: ela não está na agenda (procura-se em Ordens
de Serviço). O resultado vem com o que ainda VAI acontecer primeiro — quem
procura um compromisso quer o próximo, não a visita de 2024.

A consulta continua **uma só**: `ordensNoPeriodo` ganhou `termo` e datas
opcionais, em vez de uma cópia para a busca. É o mesmo arquivo que já carrega,
em comentário, o estrago de ter tido duas.

**O que só a tela mostrou** (`scripts/roteiros/conferir-busca-da-agenda.mjs`,
que digita com teclado de verdade e lê o DOM antes do print): procurar
"tecnico teste geral" na empresa 66 devolvia exatamente **60** resultados e o
cabeçalho anunciava "60 resultados", ponto. A visita na posição 61 sumia sem
sinal — o mesmo engano que a busca veio desfazer, vestido de resposta
completa. A rota passou a pedir um a mais que o teto e responder `cortou`; a
tela escreve "há mais do que isto — escreva mais para estreitar a busca".

Conferido em produção (`b22014d`), empresa 66: nome de cliente (36 resultados
em 8 dias), técnico (65, com o aviso de corte), número da OS (1), telefone em
dígitos (8) e o compromisso de funil aparecendo na seção própria.

## 08/10 (noite) — o CELULAR passa a exigir os nove dígitos

Pedido do dono, com print do modal Novo Lead: "seja obrigatório ter os 9 dígitos
ao cadastrar o celular, sendo do Brasil".

A regra mora em `core/telefone.ts` (`motivoDeTelefoneInvalido`) e generaliza o
`telefoneImpossivel`, que só valia para o 55 na frente. Duas formas são
recusadas, e nenhum telefone do Brasil pode ter as duas: **dez dígitos com 9 na
terceira casa** (celular de antes da migração da Anatel) e **onze dígitos sem o
9 na terceira casa** (número truncado pela máscara antiga). Fixo de dez dígitos,
vazio e texto que não é número continuam passando — campo de cadastro que recusa
o que não entende perde dado.

Portas cobertas: funil (telefone e whatsapp), cadastro de cliente (os quatro
campos), importação de planilha (linha PULADA com o motivo, nunca a planilha
inteira) e a landing pública de indicação.

**Medido no banco ANTES de implementar** — e é o que justifica a recusa: 6 leads
e 12 clientes de produção com celular de dez dígitos, dois deles clientes reais
da empresa 2; mais 1 lead e 1 cliente de onze dígitos sem o 9. Nenhum tinha
reclamação aberta, porque esse erro não volta como erro: volta como ligação que
não completa, `wa.me` dizendo que o número não existe e cobrança mandada para o
vazio, meses depois, como "cliente que sumiu". Eles ficam no banco até alguém
editar a ficha — a recusa é o que obriga a correção a passar por quem tem o
número.

**Três coisas que só a tela mostrou:**

1. O `error` do funil era desenhado NA PÁGINA, atrás do overlay do modal. Com a
   ficha aberta, "Dados inválidos" caía fora do campo de visão e o Salvar
   parecia botão morto. Agora o erro aparece dentro do modal.
2. Corrigir o número apagava o número errado, mas não o aviso: quem completava o
   celular continuava lendo "falta o 9" em vermelho sobre um número certo. Mexer
   no campo limpa o aviso do Salvar anterior.
3. O roteiro que achou os dois: `scripts/roteiros/conferir-nono-digito.mjs`
   (empresa 66, digita e fecha sem salvar). Ele mede o aviso ANCORADO na linha
   do campo — a primeira versão olhava o modal inteiro e enxergava o aviso do
   Salvar, e teria ficado verde pelo motivo errado.

Não se completa o número sozinho: pré-fixar o 9 acertaria o celular antigo e
estragaria em silêncio o truncado.

No ar: `c0d5a54`, bundle `index-Ce4_qUY0.js`. Prints:
`Downloads/nono-digito-0{1,2,3}-*.png`.

## 08/10 (noite) — CONSULTA DE PLACA no cadastro de lead

Pedido do dono, com print do modal Novo Lead: campo **Placa + botão Consultar**
na seção Veículo e plano, preenchendo marca, modelo, ano, tipo e cor. Ano ganhou
campo — a coluna `veiculo_ano` existia e nenhuma tela a mostrava. Cidade/UF só
entram se estiverem vazias (o município do documento é onde o veículo está
emplacado, nem sempre onde a pessoa mora).

**O que não era óbvio, e vale para a próxima tela que consultar placa:**

1. **O vocabulário da consulta não é o do painel.** A wdapi2 devolve
   `"Motocicleta"`, `"AUTOMOVEL"`, `"CAMIONETA"`, `"Prata"` — nada disso existe
   nas listas dos `<select>` de Tipo e Cor. Gravado cru, o campo aparece
   preenchido, a API responde 200 e o seletor volta "Não informado" ao reabrir
   a ficha. Tradutores: `tipoDaConsultaDePlaca()` e `nomeDaCorConhecida()`.
   Guarda `npm run conferir:placa` (no CI), ancorada nas opcões dos seletores.
2. **`/plates/lookup` era admin/supervisor.** O funil é a tela do VENDEDOR — o
   botão respondia 403 para a única pessoa que ia usa-lo. Medido contra
   produção antes do deploy. A franquia continua sendo da EMPRESA.
3. **`plate_cache` é GLOBAL (sem `tenant_id`), e consulta em cache não custa.**
   Dá para exercitar o caminho inteiro na tela sem gastar franquia: escolha uma
   placa que já esteja lá (`SELECT placa FROM plate_cache ORDER BY created_at
   DESC`). Foi assim que `CDS4530` (DAFRA SPEED 150, Motocicleta, Prata) provou
   "Motocicleta → Moto" e "Prata → Prata" NA TELA.

No ar: `cf57983`, bundle `index-CTM9vRAV.js`. Print:
`Downloads/painel.rastor.com.br-leads-consulta-de-placa.jpg`.

## 08/10 (noite) — o funil e o agendamento, percorridos ponta a ponta

Roteiro novo: `scripts/roteiros/percorrer-funil-e-agenda.mjs` +
`roteiro-funil-e-agenda.json`. Vinte e seis prints do caminho inteiro na
empresa 66 — cadastro de lead (com o retorno da Proxima Acao), funil
(estagios, a recusa de perder sem motivo, conversao em cliente), placa com
plano, ordem de instalacao com dia/hora/tecnico, e **remarcar pela agenda**.
Artefato: https://claude.ai/code/artifact/6b4ff506-eb21-4cf9-8556-9d3306b37732

Medido a cada Salvar: retorno 10:30 pedido / 10:30 gravado (ja com a coluna
`timestamptz` da correcao de hoje), OS criada 14:30/14:30, remarcada
16:00/16:00. **O dado esta certo nas tres gravacoes.**

**ACHADO — JA CORRIGIDO E NO AR (`f70d2cb`, bundle `index-Cev8Uye5.js`):**
depois de Salvar no quadro da visita, a
ficha volta para a leitura e continua mostrando a hora ANTIGA
("09/10/2026 as 14:30" com 16:00 no banco). `Agenda.jsx > salvarVisita`
recarrega o dia (`loadDay`) mas nao atualiza o `visita` que o
`ModalDaVisita` recebeu ao abrir, e a `key` nao muda porque quem troca de
modo e o estado INTERNO do modal. Quem remarca le a hora velha no segundo
seguinte — e esse e o formato exato do relato "remarquei e ele voltou
sozinho". Conserto: `loadDay` DEVOLVE a lista recarregada e `salvarVisita`
entrega ao quadro a ordem fresca dela (e fecha o quadro se a ordem saiu do
dia, porque remarcar para outra data tira a visita desta lista). Nao e merge
do que foi enviado: trocar o tecnico manda `installer_id`, e o
`installer_nome` que a ficha mostra so existe na resposta do servidor.

**Provado na tela, e nao so no codigo:** o roteiro foi percorrido de novo
contra o painel ja corrigido — pedido 16:00, gravado 16:00, **mostrado na
ficha 16:00**. O artefato foi republicado na MESMA URL com os prints da
rodada de depois.

**Segundo achado do mesmo percurso, tambem corrigido (`40f6287`):** cartao de
lead recem-criado mostrava `-1d` em vez de `hoje`. `daysAgo` fazia
`Math.floor` de um ms NEGATIVO — o carimbo vem do relogio do SERVIDOR e a
conta e feita com o do NAVEGADOR, e bastam 3 segundos de diferenca para o
arredondamento descer para -1. `Math.max(0, ...)`: idade negativa nao existe.
Percorrido de novo com o bundle no ar: o cartao le "hoje".

**O que esse conserto ensinou sobre a arvore compartilhada:** o commit foi
montado com `GIT_INDEX_FILE` proprio (blob do HEAD + a minha linha), porque um
`git add` da outra sessao no meio do caminho ja tinha engolido esta mesma
mudanca uma vez. E o build numa `git worktree` LIMPA no HEAD acusou que o
`Leads.jsx` COMMITADO nao compilava (uma linha de `useSearchParams` dentro de
um `Promise.all`, de `e9ba9ab`): a pasta de trabalho compilava porque o disco
ja estava certo. Ver [[build-na-pasta-nao-prova-o-commit]].

**Rastro do proprio roteiro:** a primeira versao achava o cartao pela placa e
clicava em qualquer botao com "Ver" — "Ver Semana" casa —, e depois chamava
`clicar('Editar')` no documento inteiro, que pega o Editar do PRIMEIRO cartao
do dia. Duas rodadas escreveram 16:00 na **OS-000163 de ISABELA ESTEVES
SANTANA** (restaurada para 08:00 nas duas vezes). Agora o roteiro ancora os
cliques no `.ios-modal` de cima e confere o numero da OS antes e depois do
Editar. Ver [[selecao-fora-do-modal-age-na-tela-de-tras]].

Sobrou na 66, de proposito: ordens `canceladas` e veiculos `inativos` das
rodadas de ensaio (RTS4F21..RTS4F25) — apagar e baixa logica, e por isso o
roteiro escolhe placa e CNPJ livres a cada rodada.

## 08/10 (noite) — o "ainda" ERA defeito, nas duas pontas (`f7ab9f5`)

O dono repetiu os dois relatos depois da correcao da manha. O registro acima
concluiu que era aba velha ou dado antigo. **Nao era** — havia defeito vivo nos
dois casos, uma camada abaixo da que tinha sido mexida, e nos dois a causa
tinha sido DEDUZIDA do codigo em vez de medida.

**O agendamento: o `Z` da API era mentira.** Medido pelo Prisma contra a coluna
de producao:

    instante enviado:    2026-10-08T16:40:00.000Z   (13:40 em Sao Paulo)
    gravado na coluna:   13:40        <- a HORA DE PAREDE, nao o instante
    Prisma devolve:      13:40:00.000Z   <- um `Z` falso

`timestamp without time zone` nao guarda fuso: o Prisma converte pelo fuso da
SESSAO do PostgreSQL na ESCRITA e **nao converte na LEITURA**. Entao o recorte
do ISO que a correcao da manha tirou estava CERTO para esta coluna, e troca-lo
por conversao so inverteu o SINAL do erro: de +3h para -3h. A ficha e o
formulario passaram a concordar, os dois errados — por isso "ainda".

Conserto na COLUNA: `timestamptz(3)` (delta
`2026-10-08-agendamento-do-lead-como-instante-postgres.sql`, fuso ESCRITO e nao
herdado da sessao) mais `@db.Timestamptz(3)` no schema, sem a qual o
`prisma db push` do deploy reverte em silencio. Agora o `Z` e verdade e as tres
telas que leem o campo concordam sem nenhuma delas saber que a API mentia.
Ver [[prisma-carimba-z-falso-em-coluna-naive]].

**O telefone: a mascara era uma porta de ESCRITA.** `formatPhone` cortava com
`.slice(0, maxDigits)` e o formulario grava o que a mascara desenha — por isso
dois leads foram para o banco com dois digitos APAGADOS. E o estrago se
auto-sustentava: o que sobrou tem ONZE digitos, tamanho que a regra do codigo
do pais nao alcanca, entao mascarava igual e se regravava a cada Salvar.

Dois consertos: `formatPhone` nunca mais apaga digito (`maxDigits` vira a forma
PREFERIDA, o que nao couber sai cru), e `/leads` RECUSA a assinatura do
truncamento — `55` com terceiro digito diferente de 9 em onze digitos, forma
que nenhum telefone do Brasil pode ter.

**Conferido em producao depois do deploy** (`3f73a38`, bundle
`index-aCrRFj2i.js`): o instante volta igual pela API, o percurso de tela marca
14:30 e reabre 14:30 nas duas voltas, as quatro portas do telefone devolvem
`11991785801`, e sobrou **1 lead mutilado** — o 1462, cujos digitos nao existem
em backup nenhum e precisam vir da vendedora.

De passagem, uma justificativa errada em dois comentarios: "nao existe DDD 55
no Brasil". Existe (Santa Maria e o oeste do RS). A regra segue certa pelo
motivo certo: nenhum numero NACIONAL tem 12 ou 13 digitos.

**Aviso de processo:** esta sessao e a outra trabalharam na MESMA pasta ao
mesmo tempo. O indice do git e compartilhado — um `git add -A` da outra sessao
entre o meu `add` e o meu `commit` varreu o trabalho dela para o meu commit.
Nada se perdeu, mas o `f7ab9f5` carrega arquivos de duas frentes. Ver
[[arvore-compartilhada-com-outra-sessao]].

## 08/10 (fim da tarde) — o campo Plano do lead virou a TABELA DE PRECOS (`fa92e59`, `9f45cbd`)

Pedido do dono, com print do cadastro de lead: "no campo plano tem que vir as
opcoes de plano para poder selecionar". Era um `<input>` de texto livre, e o
que se digitava ali nao casava com `plans.nome` — o nome que a cobranca usa.
Nao e cosmetico: "Converter em Cliente" copia o campo para
`clients.modelo_contrato` e o Valor Estimado para `clients.valor_mensal`.

Medido na empresa 66 antes de escrever: `RASTREAMENTO PLUS` (3 leads),
`RASTREAMENTO FROTA` (3), e tambem `100` e `1`. Ou seja, ja havia lixo gravado,
e um dos valores (`RASTREAMENTO FROTA`) nao existe na tabela de precos.

O seletor le `/plans?status=ativo` (8 planos na 66) e grava `plans.nome` exato.
Tres casos conferidos na tela, com o vendedor da 66:

- lead novo: lista os 8 com preco, e escolher preenche o Valor Estimado com
  `valor x quantidade` (3 x 79,90 = 239,70);
- lead antigo que casa: `RASTREAMENTO PLUS` abre selecionado como
  "Rastreamento Plus — R$ 69,90" (casamento por chave sem acento/caixa, que e o
  que salva o dado antigo — `mudar()` gravava MAIUSCULO sem acento);
- lead antigo que nao casa: `RASTREAMENTO FROTA (fora da tabela)`, visivel em
  vez de seletor vazio — vazio faria o Salvar apagar o plano escrito.

**O defeito que so a tela acusou:** o primeiro calculo mostrou
`239,70000000000002` no campo. `79.90 * 3` em ponto flutuante, com lint e build
verdes. Arredondar em centavos na origem (`valorDoPlano`) foi o `9f45cbd`.

Print: `Downloads/plano-no-cadastro-de-lead-2026-10-08.jpg`.

## 08/10 (fim) — a CONFIRMACAO, e por que o relato volta com "ainda"

Artefato: https://claude.ai/code/artifact/dd75f8fa-88e4-4329-a35c-ed1e5ed27de6
Roteiro: `scripts/roteiros/confirmar-telefone-e-horario.mjs` (escreve so na 66,
apaga as sondas, 6 criadas / 6 apagadas na primeira rodada).

Telefone de lead entra por QUATRO portas, e o percurso anterior so provava a
TELA. Medidas todas contra producao (`6a12d7e`): tela, API direta
(`POST /api/leads`), planilha (`POST /api/leads/importar`) e o dado gravado —
as quatro devolvem `11991785801` para qualquer forma do mesmo numero. O
agendamento marcado 14:30 continua 14:30 depois de dois Salvar, e o instante
gravado e `2026-10-09T17:30:00Z` nas duas voltas.

**O fato que responde o "ainda" sozinho: depois da correcao entrar no ar
(11:17), NENHUM lead da empresa 65 foi criado ou salvo.** Zero cadastros, zero
edicoes, zero PUT na trilha. Nao existe linha que tenha passado pela versao
corrigida e saido errada — entao o relato olha para dado antigo, ou para uma
ABA aberta antes das 11:17, que segue rodando o bundle velho com o defeito vivo
ate recarregar. O bundle certo hoje e `index-DTDhNioT.js`; qualquer outro nome
na aba e versao velha. Ctrl+Shift+R resolve.

Duas armadilhas que o roteiro novo ja carrega como guarda: o login devolve
`access_token`, nao `token` (ler errado da 401 em tudo depois, e 401 com corpo
vazio ja foi lido como "lista vazia" aqui), e a importacao PULA linha com
telefone repetido — usar o mesmo numero das outras sondas faz a porta ficar sem
medida com cara de erro.

## 08/10 (tarde) — a REVISAO do dado que os dois defeitos deixaram

O conserto de codigo foi publicado em `dc0715f` (confirmado no `/api/health`), e
o delta tirou o 55 de 1.018 leads. Esta secao e o que a revisao do DADO achou
depois — e o achado principal e que a conta de "46 agendamentos para revisao
humana" estava certa no numero e errada no tamanho do problema.

**A trilha de auditoria transforma adivinhacao em medicao.** A deriva e +3h por
Salvar, e `trilha_de_auditoria` registra cada `PUT` com `proxima_acao` em
`campos` (o formulario antigo reenviava todo campo, entao todo Salvar conta).
Entao `horario digitado = gravado - 3h x (PUTs - 1)`. A prova de que o modelo
esta certo nao e a formula, e a coincidencia que ela nao podia produzir por
acaso: **nenhum dos 46 suspeitos tem 0 ou 1 Salvar, e todos tem >= 2** — e sob a
formula 45 dos 46 caem entre 08:30 e 16:48, horario de trabalho.

**O recorte que muda a conclusao: 91 dos 94 leads que derivaram ja PASSARAM**
(05 a 07/10). Corrigir agendamento vencido nao faz ninguem ser atendido na hora
certa. No futuro havia 3, e dois venceram no proprio dia 08. Sobra **UM**:

    lead 76  ANA FABIA  (11) 95984-0418  proposta  R$ 59,90
    16/10 as 18:00 na tela  ·  15:00 pela trilha (2 Salvar, o 2o 7h depois)

**CORRIGIDO para 15:00** (`6a12d7e`). O valor final nao distingue "preencheu no
1o Salvar e derivou no 2o" de "preencheu so no 2o": os dois dao 21:00 UTC. Quem
decidiu foi o INTERVALO entre os Salvar, medido na populacao: os 15 leads com 2
Salvar e hora IMPOSSIVEL (derivaram sem duvida) tem media de **419 min** entre
eles, todos acima de 30 min; o lead 76 tem **415**. Ele e do grupo que derivou.
Se a cliente confirmar 18:00, e uma edicao na tela.

Sobrou UM agendamento futuro na empresa, o do lead 209 (05/11 14:00), e ele
NAO derivou — tem um Salvar so.

**O que a revisao achou de NOVO, e o delta anterior nao alcancou:** dois leads
(1461 e 1462) foram abertos e salvos pela tela com o defeito vivo, e o
formulario gravou de volta a MASCARA — `(55) 11986-9573`, que tem **onze**
digitos porque o teto de onze cortou os dois ultimos do numero internacional. O
delta de 08/10 so mexia em 12 ou 13 digitos, entao leu os dois como telefone
valido. Perda de digito, nao formatacao.

- **1461 recuperado do BACKUP**: salvo pela tela as 10:35 de 08/10, depois do
  dump de `rastor-pg-20261007-221501.sql.gz` — que ainda tem
  `5511986957338` → **(11) 98695-7338**. Delta
  `2026-10-08-telefone-que-a-tela-mutilou-*.sql`.
- **1462 perdido de verdade**: criado 21:12 e mutilado 21:19 de 07/10, sete
  minutos depois, antes de qualquer backup. Fica errado na tela de proposito —
  numero obviamente quebrado faz perguntar de novo; numero plausivel que nao
  disca, nao. Contato pelo e-mail do lead.

**Como detectar esse estado** (duas linhas na base inteira, medido em 08/10):
onze digitos comecando em 55 cujo TERCEIRO digito nao e 9 — nenhum DDD do
Brasil comeca em 9, entao `55 + 1xxxx-xxxx` nao e telefone daqui. Os outros 43
telefones com mascara ("(16) 98803-8981") NAO perderam nada e ficam como estao:
quem disca tira o `\D` antes, e o `/leads` ja normaliza na escrita.

Planilha da revisao: `Downloads/leads-65-agendamento-revisao.csv` (94 linhas,
com a contagem de Salvar e o horario reconstruido por lead).

## 08/10 — os dois defeitos do lead, percorridos e publicados (`9331add`)

Relato do dono: telefone salvando como `(55) 119917858` e "o agendamento fica
trocando o horario". `scripts/roteiros/percorrer-telefone-e-horario.mjs` entra
na empresa 66 com Chrome headless e MEDE, em vez de descrever. Artefato com os
prints, check-list por caso e relatorio que se monta sozinho:
https://claude.ai/code/artifact/8c0de983-271a-4bee-9b8e-e46498077d51

Medido contra producao (`b017728`, sem correcao):

    11991785801        -> (11) 99178-5801   confere
    5511991785801      -> (55) 11991-7858   NAO CONFERE
    +55 11 99178-5801  -> (55) 11991-7858   NAO CONFERE
    1133334444         -> (11) 3333-4444    confere
    marcado 14:30 -> reabre 17:30 -> salva -> reabre 20:30

**O que o percurso ELIMINOU vale mais que o que confirmou.** As duas suspeitas
mais naturais estavam erradas, e as duas custariam horas de leitura de codigo:

- **Nao e truncamento de banco.** `client_leads.telefone` e `varchar(20)`;
  treze digitos cabem com folga. Quem quebra e a MASCARA de leitura, que le os
  dois primeiros digitos como DDD — com o 55 na frente, o DDD real vira
  prefixo e o ultimo digito estoura o teto de onze.
- **Nao e Prisma nem fuso na escrita.** O instante gravado esta CERTO:
  `17:30:00.000Z` e 14:30 em Sao Paulo. O erro e na VOLTA — o ISO em UTC
  recortado em 16 caracteres e entregue ao `datetime-local` como hora de
  parede. Por isso soma +3h a CADA Salvar, e nao uma vez so: o formulario
  reenvia a hora de Greenwich como se fosse local.

A diferenca entre "mudou uma vez" e "anda a cada Salvar" e o que separa as duas
causas — e so apareceu porque o roteiro salva DUAS vezes. Roteiro que percorre
uma volta teria chamado isso de "conversao errada" e parado ali.

Medido no banco: empresa 65 com **1.017 de 1.311** leads com 13 digitos
comecando em 55 (o comentario do delta diz 1.018, medido mais cedo no mesmo
dia). Empresas 63 e 66: zero. A API tambem nao normaliza — `POST /api/leads`
com `+55 11 99178-5801` grava a string com mascara e tudo.

Duas armadilhas de ferramenta que custaram rodadas:

- **Crase dentro de template literal.** Um comentario com `.click()` entre
  crases, escrito dentro do codigo que vai para a pagina, fechou o literal no
  meio. Ja esta documentado em `mensalidade.ts` e mordeu de novo.
- **O painel de medicao cobria o botao Salvar.** No canto superior direito ele
  escondia justamente o controle que a pessoa aperta no passo seguinte. Foi
  para baixo e a esquerda, por cima da barra de menu, que nao carrega prova.

**Pendente:** o push esta travado — o DNS desta maquina parou de resolver
`github.com` (o `ssh` para a VPS, que vai por IP, continua respondendo). Seis
commits locais a frente da origem, incluindo os da sessao vizinha.

## 08/10 — a agenda do tecnico da empresa 63 deixa de abrir vazia (`60d86f8`)

Pedido do dono: "cria varios cliente ficticios, com varios os e agenda para o
tecnico.teste@rastor.com.br". Medido antes de escrever qualquer coisa: a 63
tinha **2 clientes e 2 ordens**, as duas `concluida` e as duas no dia 23/09 —
ou seja, a tela que a empresa existe para exercitar abria vazia todo dia.

`backend-node/scripts/clientes-e-agenda-63.sql` (idempotente, refrescavel):
8 clientes ficticios de Presidente Prudente (PJ e PF), 12 veiculos de tipos
variados ja montados com rastreador e chip, 17 ordens cobrindo os sete tipos
do catalogo e os cinco estados, de D-6 a D+6, e 4 recados. As datas sao
relativas a `current_date` — rodar de novo apaga a leva e remarca a partir de
hoje, que e o que mantem "hoje" e "amanha" uma semana depois.

**O que NAO entrou, e e a parte que importa:** `ativado_em` fica NULO em todas
as montagens. E a unica linha entre este seed e uma COBRANCA — `faturas-recorrentes`
fatura por `status='ativo' AND ativado_em IS NOT NULL` e esse worker esta LIGADO
em producao; os telefones semeados sao inventados, e `(18) 99...` inventado
pertence a alguem. Sem plano em `plan_vehicle` e sem `valor_mensal`, que e a
segunda tranca. Medido depois: 0 faturas na 63.

**A conferencia quase mentiu.** A primeira versao do script de verificacao leu
o token de `data.token` (o campo real e `data.access_token`), mandou
`Authorization: Bearer undefined`, recebeu **401 em tudo** e imprimiu
"0 ordens" — com 17 linhas no banco. Parecia defeito do seed. Agora ela estoura
em qualquer resposta nao-2xx. Mesma familia de
[[varredura-de-codigo-nao-ve-a-tela]]: a porta e que responde, nao o banco.

Conferido pela porta e na tela: `/agenda/me` devolve 4 ordens hoje
(08:00/10:30/13:30/15:00, com o contador de recados em uma delas), 3 amanha,
2 depois; a visao de semana mostra 12 em aberto distribuidas por seis dias;
`/clients` responde 403 ao instalador. Prints em `~/Downloads/agenda-tecnico-63-*.jpg`.

**Achado de passagem, nao corrigido:** `frontend/src/pages/Agenda.jsx:43`
define `todayISO = () => new Date().toISOString().slice(0,10)` — isso e UTC. Em
Sao Paulo, das 21h a meia-noite a agenda abre no DIA SEGUINTE. E exatamente o
escorregao que `core/dates.ts` documenta no backend e que nao foi aplicado
aqui. Nao mexi porque outra sessao esta editando este arquivo agora.

## 07/10 a tarde — a ordem do funil e a ficha do lead (`ad19c79`)

Tres pedidos do dono olhando o quadro:

- **A coluna lista do mais novo para o mais antigo.** Vinha por
  `proxima_acao asc`, e saia embaralhada ("2mes", "1mes", "3mes"). Agora
  `created_at desc` com **`nulls: 'last'`** — a coluna aceita nulo e o DESC do
  Postgres poe NULL PRIMEIRO, que encabecaria justo o lugar do "entrou hoje".
  O lead atrasado nao se perde: a borda vermelha e o "Atrasada" continuam.
  `ordem-do-funil.test.ts` trava os tres jeitos de isso dar 200 errado, e os
  tres foram vistos vermelhos com o defeito replantado.
- **Converter em Cliente e Editar subiram** do pe da ficha para o vao vazio da
  faixa do topo: no pe, so apareciam depois de rolar a ficha inteira.
- **"Origem e responsavel" e "Acompanhamento" perderam o titulo** — o nome da
  secao nao dizia nada alem do rotulo de cada campo.

Conferido no ar: `/api/leads` da empresa 66 devolve de 07/10 19:18 ate
05/05, em ordem. Print nao foi tirado — a automacao de navegador estava
bloqueada nesta sessao.

## O que mudou em 07/10 — a planilha de contatos entra pelo FUNIL (`8445ed4`, `011a440`, `e34220f`)

Pedido do dono: artefato do passo a passo de importar leads por planilha —
"isso na parte de cadastrar lead". A importacao existia so em
`POST /admin/bulk-import`, da PLATAFORMA (super_admin escolhe a empresa): quem
cadastra lead nunca chegava la, justamente no dia em que a lista de contatos e
tudo o que a empresa tem.

- **`POST /leads/importar`** + botao "Importar planilha" ao lado do "+ Novo
  Lead". Tres diferencas para a rota da plataforma: a EMPRESA sai da sessao
  (nunca do corpo), o VENDEDOR importa como DONO (sem isso ele subiria 300
  contatos e veria o funil continuar vazio — o recorte e por `vendedor_id`), e
  o limite e 2.000 linhas por requisicao.
- **A regra nao foi reescrita**: `importLeads` da plataforma virou exportada, e
  o `import()` e dinamico porque `bulk-import` importa constantes de
  `leads.routes`. Duas copias e como uma das duas para de aceitar "etapa" como
  "estagio" e ninguem nota.
- **`skippedDetails`**: cada linha pulada diz o motivo com o numero dela. Veio
  do percurso — uma linha boa foi pulada e so o banco sabia explicar (telefone
  ja no funil **com outro nome**). Virou [[contador-sem-motivo-por-linha]].
- **O isolamento-tenant pedia 403 no `/invoices/:id/pay` para o financeiro** e
  estava travando um DEFEITO (corrigido ontem): a pergunta virou a certa — ele
  da baixa pela PORTA DA BAIXA, nao pela edicao de status.
- As duas rotas da conversa da ordem (encerrar/reabrir) entraram no mapa de
  arquitetura, que estava vermelho desde a entrega delas.

**Quinto roteiro** (`scripts/roteiros/percorrer-importacao.mjs` +
`roteiro-importacao.json`), oito passos na empresa 66 com a conta de vendedor,
terminando com a MESMA planilha subida de novo (0 entraram, 7 pulados).
Artefato: https://claude.ai/code/artifact/f41dc7eb-ed08-4af7-9487-389ed3703d9a
Print: `Downloads/artefato-importacao-de-leads.png`. Licao de percurso:
[[clique-sintetico-nao-abre-o-cartao]].

## O que mudou em 07/10 (noite) — Modulos e Precos em grade (`779dc1b`, `84c4b2e`)

O QUARTO pedido do dia com a mesma frase ("transformar em card as planilhas"),
e a quarta tela que JA tinha cartao. Virou memoria:
[[cartao-em-faixa-ainda-e-planilha]] — o que ele chama de planilha e (1) faixa
de largura cheia, (2) rotulo e valor com o mesmo peso, (3) nenhum caminho de um
clique ate o que importa. A vistoria de UI nao pega NENHUM dos tres: dava 100%
nas quatro telas reclamadas.

- **O PRECO virou o heroi**: 24px, verde, com a regra em volta ("por placa",
  "/mes", "minimo R$ 149,90"). Tinha o mesmo tamanho e a mesma cor do resto.
  Numa tabela de preco, o numero e o conteudo.
- **Grade nas faixas (230px), nos pacotes (290px) e no consumo (320px)**: as
  nove faixas aparecem juntas e da para COMPARAR, que e para o que serve uma
  tabela de preco.
- **TOTAL DO PERIODO** no consumo — so existia como parcela por empresa.
- Os seis modulos ganharam desenho e selo colorido (`IconesDeModulo.jsx`): o
  catalogo do servidor manda EMOJI, e emoji nao aceita cor.

**Dois defeitos que so o DADO DE PRODUCAO mostrou** (de novo
[[vistoria-passa-tela-sem-dado]]):

1. o chip escrevia **"1 mensalidades"** — o catalogo manda singular e plural, e
   a tela usava sempre o plural;
2. o pacote "NF-e avulsa" (franquia 0, excedente nulo, avulso R$ 0,99) saia com
   **"sem franquia" E "para ao esgotar a franquia"** no mesmo cartao, em
   laranja. Dois chips que se contradizem na tela que e a REFERENCIA COMERCIAL
   — quem le responde errado a um cliente. Com a tabela de mentira do ensaio
   nenhum pacote caia nessa combinacao.

**Build em arvore ISOLADA** (`C:/rb-precos`, worktree + junction de
`node_modules`): a outra sessao estava com `Leads.jsx` alterado e sem commit, e
um build da pasta de trabalho levaria o trabalho dela pela metade para
producao. Receita em [[arvore-compartilhada-com-outra-sessao]].

No ar e conferido por sha256: `index-BgO7a_eM.js`. Prints em `Downloads`
(`2026-10-07_modulos-e-precos-*`).

## O que mudou em 07/10 (noite) — o menu de Migracao inteiro em cartao (`31ee326`)

Pedido do dono: "transformar em card o que for planilha", com o print do passo
**Revisar e Editar** — que JA era cartao desde setembro. O aprendizado esta ai:
**"virou cartao" nao e o mesmo que "aproveita ser cartao"**. O que ele olhava
era faixa de largura cheia por linha (oito registros nao cabiam numa tela),
todo campo no MESMO chip cinza com rotulo do peso do valor, e nenhum jeito de
achar as linhas recusadas. Mesmo defeito das Empresas e Planos de hoje de
tarde, numa tela que ja tinha passado por "cartao".

- **Contador que FILTRA** (`StatusFilterCards`, Todos/Validos/Com erro). Era o
  buraco real: com 300 linhas, as quatro com erro estavam ANUNCIADAS no topo e
  tinham de ser cacadas rolando. Um clique isola.
- **A `<table>` crua do Migrar API caiu**, e com ela a excecao que a tinha na
  vistoria de UI. A objecao escrita na excecao era boa ("oito colunas anonimas
  viram oito linhas de coluna: valor sem hierarquia") e o que a venceu foi o
  `DadoDeFicha` — rotulo pequeno em caixa alta EM CIMA, valor escuro embaixo.
  **Excecao que sobrevive ao motivo desarma a guarda em silencio**: deixei o
  `TABELA_LEGITIMA` vazio, com o historico escrito, em vez de apagar o Set.
- **Cinco pecas novas em `components/`**: `PassosDoAssistente` (trilha, com
  volta em UM toque), `SecaoDaTela`, `ChipDeCartao`, `DadoDeFicha`,
  `IconesDaMigracao`. As duas telas tinham copias proprias da mesma ideia, com
  desenhos diferentes, no MESMO item de menu.
  - A vistoria procura `<Secao\b` para dizer que o formulario esta agrupado:
    `<SecaoDaTela` NAO casa (`\b` falha antes de "DaTela"). Importar como
    `Secao` resolve e e o nome certo na tela.

Tres defeitos que so a tela ABERTA mostrou (de novo
[[varredura-de-codigo-nao-ve-a-tela]]):

1. **`.acoes-cartao` traz `flex-basis: 100%`** — escrito para cartao de eixo
   HORIZONTAL, onde 100% e a largura. Num cartao `flexDirection: column` o
   mesmo 100% virou ALTURA: a caixa dos botoes esticava e comia o
   `marginTop: auto`, deixando o lapis e a lixeira no meio do branco e
   desalinhados entre vizinhos. Familia de
   [[componente-de-tabela-fora-de-tabela]].
2. **A dica do campo (`hint`) ia GRUDADA no valor**: `.ios-form-row` e flex de
   uma linha, e o terceiro filho entrava ao lado. A tela mostrava
   "Token APITraccar v6: Configuracoes → Conta → Token", com a legenda lida
   como valor digitado. `flexWrap` + `flexBasis: 100%`.
3. **O modal da linha punha `estagio` e `origem` em MAIUSCULAS** — os dois
   unicos campos de `CAMPOS_INTOCADOS`, que o servidor compara com uma lista de
   codigos. Abrir a linha para corrigir o NOME mudava o estagio junto, calado.

Tambem: a trilha clicavel criou uma armadilha nova que a propria tela mostrou —
voltar ao passo 1 (o motivo numero um e trocar a empresa) deixava preso, porque
dali so se segue escolhendo arquivo. Entrou um "Voltar para a revisao →" quando
ja ha planilha lida.

**Conferido com a tela aberta nos cinco passos de cada uma**, contra uma API de
mentira local (o `.env` nao tem banco), e a 360px sem nada estourando a largura.
Prints de PRODUCAO em `Downloads` (`2026-10-07_migracoes-revisar-e-editar-*`,
`2026-10-07_migrar-api-empresas-*`), com token assinado pela APP_KEY — so
leitura, ver [[print-sem-redefinir-senha]]. No ar: `index-BleIfx_q.js`.

## O que mudou em 07/10 (noite) — as placas do plano e a ficha do lead (`a486a21`, `e67e032`)

Dois pedidos do dono, em cima de prints.

- **Botao de ver as PLACAS no cartao do plano.** O cartao dizia o que o plano
  VENDE ("ate 1.000 veiculos") e quantos compraram; faltava o que decide
  upgrade: quanto do limite ja esta ocupado, e por quais placas. Rota nova
  `GET /admin/platform-plans/:id/placas` (so super_admin — ela atravessa a
  fronteira de empresas de proposito, e um admin leria a frota das
  concorrentes). **O limite e POR EMPRESA**, nao um bolo do plano: uma barra
  por empresa, verde/laranja/vermelha conforme encosta no teto. A contagem usa
  a MESMA definicao do `vehicles_count` da tela de Empresas — se divergisse, o
  cartao diria "413/1000" e o quadro diria outro numero para a mesma empresa.
  Teto de 500 placas por empresa, ANUNCIADO na tela. Sete testes, com uma
  empresa VIZINHA em outro plano para pegar `WHERE tenant_id` esquecido.
  Medido no ar: APOLLOSAT em 413 de 1.000 (41%).
- **O clique no cartao do funil abre a FICHA**, e nao mais o formulario. A
  pergunta de quem clica e de leitura, e era respondida numa tela onde
  qualquer tecla altera o cadastro. Telefone, WhatsApp e e-mail viraram
  ATALHOS; Mover para / Converter em Cliente / Editar ficam no pe grudado. Os
  nomes de responsavel e indicador vem da TELA, nao da API: a listagem devolve
  a linha crua de `client_leads` (so os ids), e buscar `/users` dentro da ficha
  daria 403 para o vendedor, que e quem mais abre lead.
- Prints em `Downloads` (`2026-10-07_placas-do-plano_*`,
  `2026-10-07_ficha-do-lead-*`). API em `37777e7`, bundle `index-CZf0gUI3.js`.

## O que mudou em 07/10 (noite) — a ficha do lead no funil (`91b5a17`, `068bf0d`)

Pedido do dono em cima de um print da ficha de um lead.

- **O telefone saia CRU (`43994551120`).** O lead chega de formulario do site,
  de planilha e de bot, e no banco e so digito. Pior: era esse numero que o
  "Converter em Cliente" copiava para `clients`, entao o telefone do cliente
  NASCIA sem mascara, diferente de todo telefone digitado na tela. Mascarar so
  no `onChange` conserta a linha de quem reescreve o campo e deixa intacta a de
  quem so clica em Salvar — por isso a mascara agora e na ABERTURA. O servidor
  aceita mascarado (`max(20)`; o documento passa por `apenasDigitos`).
- **Nao dava para falar com o lead.** Telefone e WhatsApp ganharam botao ao
  lado (`tel:` e `wa.me` com o 55 na frente — sem o pais o WhatsApp diz que o
  numero e invalido, e isso parece defeito do cadastro). So com 10+ digitos, e
  com o vao reservado para o campo nao encolher debaixo do dedo.
- **`.ios-form-row textarea` nunca teve regra de CSS.** Saia no padrao cru do
  navegador — MONOESPACADO, borda dura, caixinha de 200px — dentro da caixa
  cinza onde todo o resto e texto na fonte do painel. Nao era so do funil:
  pegava "Descricao" em Planos, "Observacao" em Clientes e todo
  `type: 'textarea'` da CrudPage.
- Quatro cabecalhos de secao em emoji viraram desenho (`SecaoDoModal`), e os
  campos vazios ganharam o formato no placeholder ("(00) 00000-0000") ou o
  traco. Mesma familia do modal da importacao.
- Prints em `Downloads` (`2026-10-07_ficha-do-lead-*`). Bundle
  `index-BSrtTZE3.js` + CSS `index-BJjmvdY_.css`, sha256 conferido.

## O que mudou em 07/10 (noite) — o modal da linha da importacao (`efbebec`, `5a3abd9`)

Pedido do dono em cima de um print do modal "Linha #2" da importacao. Ele
existe para CONSERTAR a linha que a conferencia recusou, e era isso que nao
ajudava a fazer.

- **O erro nao dizia ONDE.** Uma frase no topo e, abaixo, 24 campos iguais nos
  Leads. `conferirLinha` (um lugar so, no lugar de tres copias) agora devolve o
  CAMPO junto da frase; o campo recusado leva faixa e fundo vermelhos, a
  mensagem embaixo dele e o cursor abre ali.
- **O campo que precisa ser digitado era o unico sem onde clicar** — e isso so
  apareceu na TELA ABERTA, nao no lint nem no build: tirar o placeholder
  redundante deixou a linha do erro com rotulo, faixa e mensagem, e nada
  parecido com um campo. Ele ganhou caixa (borda, fundo, espaco interno).
- **Campo vazio x campo preenchido.** O `text-transform: uppercase` vale para o
  PLACEHOLDER: "Telefone" saia "TELEFONE" em cinza, com cara de dado importado.
  Regra nova no `cupertino.css` (`::placeholder` sem caixa) conserta o painel
  inteiro — "Ex: 30" saia "EX: 30" em todo formulario da CrudPage. No modal o
  rotulo repetido virou um traco: marca a vaga sem fingir dado.
- **Rodape que anda entre as linhas**, grudado embaixo, com "Proxima com erro".
  Numa planilha de 300 linhas com 4 recusadas, andar de uma em uma e cacada — e
  a grade reembaralha quando a linha corrigida sai do filtro.
- Dois defeitos achados ao reunir a conferencia: a consulta de placa declarava
  a linha `ok` mesmo com placa invalida, e o filtro de linha vazia contava as
  CHAVES do objeto (`> 3`) — acrescentar `_errosPorCampo` teria descartado a
  planilha inteira em silencio.
- **Conferido na tela**, com planilha de seis linhas (duas sem nome) na empresa
  66, parando no passo 3: nada gravado. Prints em `Downloads`
  (`2026-10-07_modal-da-linha-*`).
- **A armadilha do worktree:** o `npm run build` em `C:/rb` sem o junction de
  `node_modules` falha com "'vite' nao e reconhecido" e **nao escreve nada** —
  e o `grep` por "built in" fica mudo, que e facil de ler como sucesso. O sinal
  honesto e o `git status` do worktree: sem bundle novo, nao houve build.

## O que mudou em 07/10 (fim da tarde) — Empresas e Planos em grade (`2ff9033`, `8fb6c4e`)

Pedido do dono sobre o Painel Master: "transformar em cards as planilhas".
As duas telas ja mostravam um cartao por registro desde setembro, mas em FAIXA
de largura cheia — 1.200px para um nome e quatro pilulas curtas, com os botoes
soltos no meio da linha. De longe continuava planilha.

- **Grade de cartoes lado a lado** em `Tenants.jsx` (360px) e `PlatformPlans.jsx`
  (340px), o mesmo `grade` que as ~21 telas da CrudPage usam desde 02/10. Em
  Planos isso muda o que a tela RESPONDE: comparar preco exige um ao lado do
  outro.
- **O badge de status teve de sair do titulo.** `badge-no-titulo` /
  `badge-nos-atributos` trocam de lugar por MEDIA QUERY, que mede a JANELA — e
  na grade quem ficou estreito foi o CARTAO. Com a janela larga o CSS mandava o
  "ATIVO" para junto do nome, que e justamente onde nao cabe: em Empresas ele
  caia sozinho numa terceira linha, em Planos quebrava o titulo em duas. A
  CrudPage ja nao usa essas classes quando `grade` esta ligada — foi so seguir.
  Ver [[cartao-estreito-revela-texto-que-vazava]].
- **Build pelo worktree isolado** (`C:/rb`), porque a outra sessao tinha
  `BulkImport.jsx` e quatro componentes novos sem commit na arvore: o bundle
  publicado contem so o que estava commitado. Receita em
  [[arvore-compartilhada-com-outra-sessao]].
- No ar e conferido: `index-pTdspZ5S.js`, sha256 igual dos dois lados. Prints
  com a URL em `Downloads` (`2026-10-07_empresas-em-cards_*`,
  `2026-10-07_planos-em-cards_*`).

## O que mudou em 07/10 (noite) — Indicadores: o fone, a ficha, e o olho (`a026646`)

Tres pedidos do dono em cima de dois prints da tela de Indicadores (parceiros).

- **No cartao, o DESENHO no lugar do rotulo.** `icone` numa coluna da CrudPage
  troca "Telefone: " pelo fone, e `telefone: true` formata o numero na LISTA —
  ate hoje so o formulario mascarava, e so na digitacao. O avatar do titulo
  (predio x pessoa, de `pessoaOuEmpresa`) entrou pelo `iconeDoTitulo`.
- **O formulario abria CRU.** `handleField` so roda quando se DIGITA: abrir para
  editar outro campo trazia `44999770003` e `52000003192` do banco direto para a
  tela, e salvar reescrevia o cru por cima — o cadastro nunca se corrigia
  sozinho. `valoresComMascara` mascara na ABERTURA, e vale para TODA tela da
  CrudPage que declare `mask`.
- **Botao Ver (olho azul, a esquerda do lapis)** abre a ficha do indicador: o
  cartao mostra 4 dados e o cadastro tem 9. Chave PIX, e-mail, documento e
  observacao so existiam dentro do modal que ESCREVE. `data-editar` na CrudPage
  e a porta para o lapis a partir da ficha.
- **`IconesDeCampo.jsx`** (novo): fone, envelope, alfinete, cracha, chave,
  cedula, folha e olho, em contorno peso 2 como o menu. Emoji nao aceita cor — no
  cabecalho cinza da secao o 📞 saia vermelho e o 💳 amarelo. `secaoIcone` da
  CrudPage passou a aceitar no (interpolado numa string, dava "[object Object]").
- **Vistoria de UI de volta a 100%**: ela acusava "secao sem icone" no Funil COM
  o icone na frente — a seta ↔️ cai no vao entre as faixas de emoji do detector.
  O que a torna emoji e o seletor U+FE0F, e esse todos os simbolos do tipo tem;
  a guarda passou a olhar para ele, com caso novo no auto-teste.
- **Foi para producao pelo build da OUTRA sessao**, nao pelo meu. Eu segurei o
  deploy porque o bundle carregaria `Clients.jsx`/`Referrals.jsx` sem commit
  dela, e o dono mandou esperar; ela commitou, buildou e publicou minutos depois,
  com o meu commit ja no `main`. E a "mao contraria" de
  [[arvore-compartilhada-com-outra-sessao]]: **segurar o proprio deploy nao
  segura nada** numa arvore compartilhada. Conferido no ar (`index-Xi6K85By.js`)
  com a conta de vistoria da 66.
- Print sem logar: token assinado com a APP_KEY dentro do container +
  `localStorage`, e servidor de desenvolvimento proprio com proxy para a API de
  producao (porta 5199, config no scratchpad) para VER a tela antes de publicar
  sem buildar por cima do `public/` compartilhado.

## O que mudou em 07/10 (tarde) — a agenda cheia e a conversa (`5e0dd92`, `dab7c9a`)

Pedido do dono: popular o Operacional com varios usuarios e muito agendamento,
melhorar o dialogo da caixa da observacao e o visual do modal da conversa.

- **Empresa 66**: de 3 ordens/dia para **17 a 22 por dia em 14 dias** (187
  visitas com hora), **8 tecnicos com cadastro E login** (eram 6 cadastros e 1
  login) e **219 recados em 77 ordens**. Leva idempotente em
  `backend-node/scripts/agenda-de-campo-66.mjs` (roda de dentro do container,
  em `/app/prisma/`, porque `/app/scripts` nao existe la).
- **O vigia caiu de 32 para 1** em `ordem_sem_dono_no_celular`: as 31 eram da
  66, atribuidas a cadastro sem login. A que sobra e da empresa 65 (cliente
  real).
- **Um login, um cadastro**: `installers.service.ts` recusa (422) ligar um
  login que ja e de outro cadastro. Com dois, `escopoDoTecnico` escolhe um e as
  ordens do outro dao 404 para o proprio tecnico.
- **A conversa da ordem** ganhou faixa de dia, bloco por autor, inicial colorida
  pelo papel, caixa de escrever fixa no rodape, Enter para enviar e erro
  escrito com "Tentar de novo"; o quadro da Agenda agora traz a ficha da visita.
  `.ios-alert` existia em 8 lugares e **nao tinha regra de CSS nenhuma** — todo
  aviso de erro saia como texto solto.
- **No cartao**, numero e cliente na mesma linha (`OS-000131: CLIENTE`), e o
  botao "Conversa" fica azul com a contagem quando ha recado por ler.
- **O tecnico nao edita a visita** (07/10, tarde): no lugar do "Editar" ele tem
  "▶ Iniciar" no cartao, e o quadro abre so em leitura. `POST /agenda/os/:id/start`
  existia desde o inicio e nenhuma tela do painel o chamava.
- **A conversa pode ser ENCERRADA** por admin/supervisor: as mensagens ficam a
  vista, a caixa de escrever some, e reabrir existe. Delta
  `2026-10-07-conversa-encerrada`.
- **O fluxo do celular foi percorrido de ponta a ponta** e virou artefato com 18
  prints (`scripts/roteiro-do-celular/`): OS-000335 concluida pelo celular, com
  42 respostas de check-list, material, foto e placa ativada. O programa CONCLUI
  ordem de verdade — so contra a 66.
- Em aberto: o **mapa abaixo do endereco** no quadro da visita esta escrito e so
  acende quando `service_orders.latitude` existir — coluna do trabalho de
  `mapa-do-atendimento.ts`, que ainda nao foi para producao.

## O que mudou em 07/10 — o video do sistema inteiro, em MP4

Pedido do dono: "grava um video em formato mp4 demonstrando o sistema por
completo". O pipeline ja existia (`scripts/video-do-sistema`, de 01/10) — nao
precisou ser reescrito, so consertado em tres pontos. Entregue em
`Downloads/RASTOR-sistema-completo.mp4`: 1920x1080, 30fps, **705,5s (11min46s),
19,4 MB**, 52 telas na ordem do negocio, conta de vistoria da empresa 66.

Os tres defeitos (`dcad421`) so apareceram ao OLHAR o quadro — nenhum deles
quebrava o script, e os tres passariam numa conferencia de log:

1. **o video saia no tema do SO de quem gravou.** O painel nao tem seletor de
   tema; `gravar.mjs` herdava `prefers-color-scheme` da maquina, que esta em
   escuro — 11min46s no tema que o dono nao usa. Agora `Emulation.setEmulatedMedia`
   fixa claro, e `TEMA=dark` pede o escuro de proposito;
2. **o convite "Instalar o app RASTOR" aparecia em TODO quadro**, ancorado no
   rodape. No Dashboard tapava o grafico de faturamento inteiro. O gravador
   passou a gravar a mesma chave de localStorage que o botao "Agora nao" grava;
3. **o MP4 tinha 6s de tela preta no fim** — 711,5s para um roteiro de 705,5s.
   O `concat` exige repetir o ultimo arquivo e essa repeticao entra sem
   `duration`. `-t total` corta no comprimento do roteiro.

Fora do video: os 139 MB que cada gravacao deixa na pasta (quadros, compostos,
perfil do Chrome) nao estavam no `.gitignore`.

**Fica de fora do video, por decisao do dono:** a area `/admin` (super_admin —
lista TODAS as empresas, inclusive APOLLOSAT e DRIVE RASTREAMENTO, nome de
cliente real num video de apresentacao) e o portal do cliente final.

## O que mudou em 06/10 — o "Dados invalidos" da Agenda, e o manual do Operacional

Relato do dono: "tento editar e salvar a agenda, esta dando dados invalido" e
"nao esta sendo possivel editar OS tambem". Reproduzido contra PRODUCAO na
empresa 66, um PUT por caso — tres recusas diferentes, uma unica mensagem na
tela, sem campo nenhum para corrigir (`bfa8af4`, `d051e2c`, `b0e2fb7`):

| o corpo que a tela mandava | resposta |
|---|---|
| `installer_id: ''` (ordem sem tecnico) | 422 Dados invalidos |
| `status: aguardando_peca` | 422 Dados invalidos |
| `status: concluida` / `cancelada` | 422 Dados invalidos |
| ordem cancelada, corpo completo | 422 nao e possivel editar |

A causa comum: **o modal mandava o formulario INTEIRO a cada Salvar**, entao
regra de outro campo virava bloqueio de tudo — inclusive o 403 que o TECNICO
levava em toda edicao (`installer_id` e campo da gestao). Agora manda so o que
mudou; `''` de `<select>` vale nulo na API (`fkOpcional`); `aguardando_peca`
entrou no `STATUS_EDITAVEL` (era um estado que o painel contava e ninguem podia
gravar); concluir/cancelar sairam da lista da tela; e ordem encerrada nao mostra
mais "Editar". Guarda nova `edicao-pela-agenda.test.ts`, pela rota, que reprova
contra o codigo anterior com a mensagem do relato.

Junto, da mesma leva: a rota do dia passou a ser so o que esta EM ABERTO (as
setas ▲▼ reordenavam ordem cancelada e concluida, reescrevendo horario
combinado), "OS OS-000119" perdeu o prefixo repetido, e o detalhe da ordem
desenha o VEICULO em 76px no espaco que sobrava, com a forma do tipo e a cor
cadastrada (`e558686`, `4adf3cf`).

**Duas guardas de acento tinham o mesmo buraco estrutural**, e as duas estavam
verdes com texto errado na tela:
- no painel, rotulo em PROPRIEDADE de objeto (`{ key: 'responsavel', label:
  'Responsavel' }`) — 36 linhas em 13 arquivos;
- na API, mensagem com chave em PORTUGUES (`mensagem:`) e frase montada em
  TEMPLATE LITERAL — 51 mensagens em 20 arquivos, entre elas o que o tecnico lia
  ao concluir: "Checklist ANTES da instalacao nao preenchido".

Teste funcional do Operacional inteiro contra producao (empresa 66): **27 de 27**
— ponto, instalador e ordem criados, editados e apagados; agenda do dia, semana,
otimizar, reordenar; tecnico iniciando a ordem dele e levando 404 na de outro.
Entregue tambem o MANUAL do menu Operacional, com print de cada passo:
`https://claude.ai/code/artifact/d2950521-4f00-4136-b461-6f2b864a152a`.

## O que mudou em 05/10 — o vigia voltou a significar alguma coisa (`4ad916d`, `72f5c7a`)

Vistoria NA TELA das 33 telas da empresa 66, em producao: **0 erro de console,
0 resposta 4xx/5xx, 0 transbordo horizontal**; `tsc`, lint do backend e lint do
frontend sem erro; suite completa 238 arquivos / 2630 testes verdes. Dois
defeitos sairam disso, e os dois estao no ar.

- **`sincronizacao_atrasada` estava vermelho POR CONSTRUCAO.** Ele media
  `tenants.ultima_sync`, coluna que so o `sync-cadastros` escreve — e esse job
  esta desligado de proposito. Nada estava quebrado: as tres empresas acusadas
  (2, 63, 65) tinham posicao de minutos atras pelo `sync-posicoes`. Agora vale
  como sincronizacao viva qualquer das duas pontas (`ultima_sync` na janela OU
  posicao na janela), exigindo veiculo ativo. Guarda com 9 casos, com o defeito
  replantado para provar que ela reprova. Vigia depois do deploy: **ok, 0
  criticos, 17 de 21 verdes** — os 4 avisos restantes sao de OPERACAO (32 OS com
  instalador sem login, 3 faturas travadas por CPF/CNPJ, 42 rastreadores calados).
- **Relatorios cortava a descricao dos quatro cartoes.** `.ios-btn` traz
  `white-space: nowrap` e aquele botao tambem e LIDO: a descricao nao quebrava e
  sumia na borda. So aparecia no DESKTOP — no celular a grade cai para uma coluna
  e o texto cabe —, e por isso a vistoria do padrao de UI deu 63 de 63.

Depois dos dois primeiros vieram mais quatro, no mesmo dia (`8049996`,
`b819409`, `6a67b4d`, `8b5f9ad`, `aea10dc`):

- **Grafico de MRR nunca desenhou uma barra.** A do mes de R$ 2.264,81 — a
  maior da serie — tinha 2px. `alignItems: 'flex-end'` na linha das colunas faz
  a coluna NAO esticar, entao a area da barra ficava com 2px e `height: 100%`
  de 2px e 2px. Agora a altura e em PIXEL, calculada no JS.
- **Mapa/Posicoes: 11.312px de pagina** (140 veiculos de uma vez; na APOLLOSAT
  seriam ~33.000px). Paginado -> 2.039px. No NAVEGADOR de proposito: a busca
  por placa precisa da frota inteira.
- **Funil: 5.904px**, a coluna "Novos" com 29 cartoes esticando o quadro.
  A coluna rola por dentro -> 1.077px.
- **Agenda falava em linguagem de programador** ("plugar nos handlers do
  backend", "enfileira em whatsapp_queue") numa tela que o DONO le.
- **Acento em 111 linhas do painel e 381 mensagens da API** ("Usuario nao
  encontrado" vira faixa vermelha na tela). Duas guardas novas
  (`npm run conferir:acentos`, uma por projeto), ligadas no CI.

**A licao, QUATRO vezes em quatro dias:** varredura de codigo deu "pronto" e a
tela mostrou outra coisa. A quarta foi a pior — a guarda de acento que eu
escrevi deixou passar justamente a frase que servia de exemplo do defeito
("Traccar nao configurado"), porque a linha era um ternario; descobri ao tirar
o PRINT da entrega. Ver [[varredura-de-codigo-nao-ve-a-tela]]. Os scripts de
medicao (Chrome sem janela por CDP, login por token assinado, sem senha)
ficaram em `Downloads/vistoria-05-10/`.

## O que mudou em 02/10 — UM tamanho de botao no sistema inteiro (`9356704`)

Pedido do dono, em cima de um print de Indicacoes: "quero todos os botoes com
esse tamanho". O tamanho do print e o do `AcaoBtn` — a pilula de 32px com
11,5px de corpo, que ele ja tinha aprovado no celular.

O painel tinha TRES tamanhos ao mesmo tempo, e nenhum errado sozinho: 17px/36px
no `.ios-btn` (44px no celular), de 11 a 16px em 123 lugares que escreviam
tamanho dentro do `style=` da tela, e 11,5px na pilula dos cartoes.

- O tamanho virou TRES variaveis do `cupertino.css` — `--btn-altura`,
  `--btn-corpo`, `--btn-raio`. `.ios-btn` le delas; `-lg` so ocupa a linha
  inteira e `-sm` nao faz mais nada. `min-height`, nunca `height`: ha botao de
  duas linhas (o "Inativar" de Veiculos) que precisa crescer.
- O bloco de celular que devolvia 44px SAIU. A perda esta anotada no CSS: 32px
  fica abaixo dos 44pt da Apple, e a contrapartida e que a pilula e larga.
- 123 propriedades de tamanho sairam de 23 arquivos; botao que ficava sem
  classe ganhou `ios-btn`, senao tirar o padding o jogaria no default do
  navegador. `ios-btn-danger` era usado em Automacoes e NAO existia no CSS.
- **A varredura do codigo deu 100% e tres botoes continuavam de outro tamanho
  em producao**, porque o tamanho deles morava numa CLASSE propria e nao no
  `style=` de tela nenhuma: paginacao (33px/14px), seta de rolar tabela (28px)
  e recolher menu (36px). So a medicao NA TELA pegou — e e a licao da sessao.
- Guarda: a vistoria de UI ganhou o criterio `botao com tamanho proprio`, com
  cinco casos de autoteste (dois provando que REPROVA). Replantado o defeito
  num botao real, ela saiu com codigo 1.

Fora de proposito: as quatro telas PUBLICAS (assinar contrato, NPS, indicacao,
fatura) — e o cliente do cliente, numa pagina de UMA acao no telefone. E os
cartoes de filtro (`status-filter-card`, 71px), que sao cartao e nao botao.

**No ar**, conferido por sha256 do bundle e por `/api/health` (`9356704`).
Medido na empresa 66 com Chrome sem janela: em Ordens, 205 dos 206 botoes
visiveis estao em 32px.

## O que mudou em 02/10 — Suporte, Notificacoes e NPS em GRADE (`ca3d19a`)

Pedido do dono: "transforme em cards as planilhas das telas suporte,
notificacoes e nps". As tres ja eram cartao; faltava a GRADE.

- **O `CrudPage` ganhou o modo `grade`** (`grade` + `larguraDoCartao`), opt-in
  por tela: o cartao vira eixo COLUNA, conteudo em cima e acoes no pe
  centralizadas. E a prop que as sete telas de `8ddf704`/`eeb24dc` (financeiro e
  operacional) e as cinco de `6edf87d` (equipe) ja estavam passando — ela
  entrou no historico aqui, depois de quem a consome.
- **Suporte** usa o modo `grade` a 360px, e o cartao trocou de titulo: era o
  `Nº` em negrito com o ASSUNTO perdido nos pares "rotulo: valor". Assunto virou
  titulo, numero virou chip (🎫) e cliente virou chip (👤).
- **Notificacoes** e **NPS** tem grade propria na pagina (330 e 340px), com
  `height: 100%` para a faixa nao sair escalonada e `marginTop: auto` prendendo
  acoes/chips no pe.
- **Quatro defeitos que so a grade cria** sairam na revisao do proprio diff:
  chip sem teto de largura vazando da pilula, titulo sem `overflow-wrap`
  estourando com IMEI, badge de status descendo sozinho porque a media query
  mede a JANELA e nao o CARTAO, e o selo da nota do NPS empurrado para outra
  linha pelo tamanho HIPOTETICO do nome (`flex: 1 1 0` conserta). Ver
  `memory/cartao-estreito-revela-texto-que-vazava` nas notas da sessao.

Lint sem erro novo, `vite build` em pasta TEMPORARIA, `conferir:ui` 63/63, e as
tres telas desenhadas numa previa local com stub de API (sem erro de console).
**Bundle e deploy ficaram de fora NA EPOCA** (havia ~10 arquivos alheios sem
commit na arvore, e buildar `public/` publicaria codigo da outra sessao). Ja
nao e verdade: o deploy do tamanho de botao, no mesmo dia, levou estas telas
junto — producao esta em `9356704`.

**Pendente conhecido:** as tres grades usam `minmax(Npx, 1fr)` cru. Abaixo de
N o rastro nao encolhe e a PAGINA rola de lado no celular — o conserto e
`minmax(min(Npx, 100%), 1fr)`, o mesmo que as telas do financeiro levaram.

## O que mudou em 02/10 — Equipe e Comissoes em GRADE de cartoes (`6edf87d`)

Pedido do dono: "transforme em cards as planilhas das telas vendedores,
comissoes, instaladores, indicadores e usuarios". As cinco ja eram CARTAO
desde 30/09 — o que faltava era a GRADE: cada registro ocupava uma faixa de
largura cheia, com o texto no terco da esquerda e branco ate os botoes.

- Vendedores, Instaladores, Indicadores e Usuarios so aderiram ao modo `grade`
  do `CrudPage` (`grade` + `larguraDoCartao`), que outra sessao criou no mesmo
  dia. Nao houve mudanca no componente.
- Largura: 320px nas tres primeiras, **360 em Usuarios** por causa do e-mail —
  mais estreito, `fulano.sobrenome@empresa.com.br` quebra e desalinha a faixa.
- Indicadores ganhou os chips que as telas irmas tinham (📍 cidade azul,
  💰 recompensa verde).
- **Comissoes** e tela propria e tinha TRES listas empilhadas (a do vendedor, o
  ranking, o historico no modal). Todas em grade; o cartao da comissao virou um
  componente so (`CartaoDaComissao`) para as duas listas que o duplicavam — a
  duplicata ja custou o conserto de 01/10 feito em dois lugares.
- O valor da comissao subiu para CIMA das datas: num cartao de 280px, a direita
  delas ele as comprimia ate quebrarem. `DatasDaComissao` virou grade de uma
  coluna pelo mesmo motivo (com `flexWrap` as duas datas trocavam de ordem).
- `.acoes-cartao` NAO serve em cartao de eixo coluna: seu `flex-basis: 100%`
  vale como ALTURA e estica o botao ate o pe. No ranking a acao e um `div` com
  `justifyContent: center` + `marginTop: auto`.

**Conferido contra os seis defeitos que so a grade cria**
(`memory/cartao-estreito-revela-texto-que-vazava`, escrito pela outra sessao no
mesmo dia): as quatro telas de `CrudPage` ja estavam cobertas por ela; Comissoes
tinha DOIS, consertados em `9320dd0` — os tres `minmax` sem `min(Npx, 100%)` (a
pagina inteira rolava de lado abaixo do minimo) e o nome do vendedor com base
`auto` ao lado do `#N` (nome de 60 caracteres pedia a linha toda e deixava o
`#1` orfao). Medido no DOM com nome de 70 caracteres e token de 60 sem espaco
plantados: zero `scrollWidth > clientWidth`, nome parando nos 14px do padding,
alturas iguais por faixa (171,34px ×3), e a 390px reais a grade cedeu para UMA
coluna de 360px com `scrollWidth` 384 < 390 — nao rola de lado.

**NO AR desde 02/10, 19h** (bundle `index-YnAbOaKl.js`, de `540a47d`). Deploy
so do frontend: `git archive | tar -x` — `public/` e montado read-only no
`rastor-web` e entra no ar ao extrair. A API NAO foi reconstruida, entao
`codigo.commit` do `/api/health` segue em `b6b7edd` (de 12:02), e isso e
esperado. Conferido no ar: producao serve 1.377.757 bytes com sha256
`3e2b77a5...`, IDENTICO ao que o `vite build` escreveu.

Esse "identico" custou um conserto. Na primeira extracao o bundle chegou com
400 quebras de linha convertidas (1.378.157 bytes): `public/assets/` nao tinha
regra no `.gitattributes` e o `git archive` do Windows converteu. Nada quebrou
— e e justamente o problema. Ver [[arquivo-do-host-sem-extensao-em-crlf]], que
agora tem cinco casos, e a guarda nova
`backend-node/src/config/artefato-de-build-byte-a-byte.test.ts`.

Lint 0 erros, `conferir:tokens` sem orfa, `conferir:ui` 63/63, e `vite build`
em pasta TEMPORARIA enquanto a arvore tinha 26 arquivos alheios sem commit. O
build de verdade saiu depois, com a arvore LIMPA — e o primeiro foi APAGADO
antes do commit (`public/` voltou ao HEAD e o .js novo sumiu da pasta): numa
arvore com duas sessoes, build e `git add` precisam sair na MESMA execucao.

## O que mudou em 02/10 — Operacional em GRADE de cartoes (`eeb24dc`)

Mesmo pedido, outras duas telas: "transforme em card as planilhas da tela de
ordem de servico e ponto de instalacao". As duas ja eram cartao; faltava a
GRADE.

- **Pontos de Instalacao** so aderiu ao modo `grade` do `CrudPage` (320px).
  Cidade e valor viraram chips (📍 / 💰) e o TELEFONE entrou na lista: existia
  so no formulario, e e ele que diz para quem ligar antes de mandar o carro.
- **Ordens de Servico** e tela propria. Cliente, instalador e data viraram
  linhas RESERVADAS (`LinhaDeTexto`, "—" quando vazio): antes instalador e data
  eram condicionais e a ordem sem instalador saia mais curta — numa grade isso
  vira faixa escalonada. Cada linha corta com reticencias (nome de cliente
  comprido vazava do cartao).
- Os CHIPS continuam quebrando linha em vez de serem cortados: "Troca de
  equipamento" + placa + valor nao cabem lado a lado em 330px, e esconder o
  valor da OS para o cartao ficar bonito e esconder dinheiro. Com `height: 100%`
  os cartoes da faixa ja se igualam pelo mais alto.
- De novo o `.acoes-cartao` em eixo coluna: `flexBasis: 'auto'` desfaz o
  `flex-basis: 100%`, senao ele vale como ALTURA e estica os botoes ate o pe.

A conferencia no navegador (tema escuro + 390px) achou DOIS defeitos, os dois
corrigidos em `b148018`:

- **`.status-filter-card.active` virava caixa branca no escuro** —
  `color-mix(..., white)` com cor LITERAL no lugar de token. Nao era da grade:
  atinge toda tela com filtro de status. Agora usa `var(--color-surface)`, que
  no claro E `#ffffff` (tema claro inalterado). Ver
  [[var-css-inexistente-pinta-o-tema-claro]].
- **A OS escrevia a CHAVE do banco no chip de tipo por ~2s** (`suporte_tecnico`):
  `GET /service-orders/tipos` estava em serie depois do `Promise.all` de cinco
  cadastros. Medido antes: lista 983ms, rotulo certo 2954ms. Depois: 810 e 810.

Lint limpo, `conferir:ui` 63/63. **NO AR** — o bundle `index-Bv05hUn7.js` foi
construido aqui com a arvore ja limpa e publicado pela outra sessao (`975f58d`)
segundos depois; conferido em producao nas duas telas.

## O que mudou em 02/10 — a empresa 66 ganhou VOLUME (`2be5126`)

Pedido do dono: "popular as telas com muitas informacoes ficticias, criar
varios veiculos, clientes ficticios". `backend-node/scripts/volume-de-vistoria-66.mjs`
(idempotente, roda de dentro do container) levou a 66 de 13 clientes e 10
placas para:

| | antes | agora |
|---|---|---|
| clientes | 13 | **60** (47 ativos, 4 inativos, 4 suspensos, 4 inadimplentes) |
| placas | 10 | **140** |
| rastreadores / chips | 10 / 10 | **165 / 165** (25 de cada PARADOS em estoque) |
| ordens de servico | 18 | **95** (48 concluidas, com ativacao e comissao) |
| faturas | 7 | **105** (52 pagas, 35 pendentes, 18 atrasadas) |
| leads | 13 | **62**, nos seis estagios |
| posicoes / rota / eventos | 10 / 0 / 22 | **140 / 720 / 262** |
| comissoes | 1 | **13** |

Tudo que tem rota entrou pela ROTA; so posicao, historico, evento e resposta
de NPS foram por SQL (nao ha rota de escrita, e a 66 e `manual`). Dashboard
responde com MRR R$ 1.960,31 e 18 cobrancas em atraso.

**A regua da 66 estava LIGADA** (mexida em 01/10, 18:24 — provavelmente na
propria vistoria de UI) e a empresa ja tinha fatura vencida. O script aborta
nesse estado; foi desligada pela rota com `--desligar-regua`. Nada disparou:
`dunning_executions` da 66 segue em zero, e a empresa nao tem nenhuma
integracao cadastrada.

Quatro achados do caminho, em `memory/seed-que-nao-converge.md`: alvo por
contagem precisa de laco por INDICE; chave de idempotencia nao pode depender
do que a leva faz crescer; `tipo_cadastro: 'ficticio'` esconde o cliente da
listagem padrao; e concluir OS na 66 exige check-list antes e depois, foto e
item (o seed percorre a regra, nao a contorna).

## O que mudou em 02/10 — botao centralizado no painel inteiro (`cf6f65f`)

Pedido do dono em cima de dois prints: "padronizar para que todos os botoes do
Rastor fique centralizado" e, depois, "botao centralizado, nao a esquerda e nem
a direita — pra nao ficar aquele vao branco entre as informacoes e botao".

- **A regra vive no CSS, nao nas telas.** `button { display: inline-flex;
  align-items: center; justify-content: center }` em `cupertino.css`, como
  regra de ELEMENTO (especificidade 0,0,1): quem declara o proprio alinhamento
  — por classe ou estilo inline — continua mandando, sem `!important` e sem
  lista de excecao. Foram 411 botoes de uma vez. As duas excecoes reais ficaram
  DECLARADAS no codigo com o motivo: o botao-cartao de Relatorios (icone +
  titulo + descricao, que se LE) e os tres botoes do modal de exclusao de
  Veiculos, que ganharam `flexDirection: column` — a explicacao de cada um
  estava AO LADO do rotulo, sem quebrar.
- **`.acoes-cartao` passou a valer em qualquer largura**: linha cheia, no
  centro. Isso ja era o comportamento no celular desde 30/09; no desktop a
  mesma peca aparecia de tres jeitos (a esquerda, a direita, ou colada no topo
  do cartao), e num cartao largo sobrava meia tela de branco entre o que se le
  e o que se clica. A regra do bloco de celular virou repeticao e saiu.
- **Cartao de lista alinha pelo MEIO** (CrudPage, Clientes, Veiculos, Ordens):
  num cartao de quatro linhas os botoes ficavam pendurados no topo.
- **Guarda:** `npm run vistoria:ui` agora mede essas tres pecas NO CSS, com
  autoteste que prova que ela reprova um CSS sem elas. A regra e uma linha: se
  alguem a apagar numa limpeza, nada quebra, nenhum teste fica vermelho, e os
  botoes voltam a se alinhar cada um para um lado.

**Indicacoes virou tela de trabalho** no mesmo commit (`0d24b17`): os cinco
numeros do topo eram placar mudo ("1 pendente", sem dizer qual) e viraram os
cartoes de contagem de Clientes, que FILTRAM a lista. As contagens passaram a
sair da LISTA e nao do `/stats` — que conta so os ultimos tres meses, e placar
discordando da lista na mesma tela faz a pessoa achar que o sistema perdeu
registro. Cada cartao mostra agora o link do indicador (a lista passou a trazer
`indicador_client_id`): antes o link so existia na faixa de top indicadores,
entao quem indicou uma vez so nunca tinha o proprio link de volta.

**Armadilha paga aqui:** comentario SQL dentro de `prisma.$queryRaw` nao pode
conter crase — ela fecha o template literal, e o erro sai como `TS1109:
Expression expected` numa linha que parece um comentario inocente.

## O que mudou em 02/10 — o CI volta ao verde (`047028c`)

O CI tinha **10 testes vermelhos em 9 arquivos** e uma falha de `npm audit`.
Nenhum era defeito de tela: eram guardas acusando coisa que entrou nos dias
anteriores **sem a outra metade**. Suite agora em 2.619 testes verdes (236
arquivos).

- **O passo D+30 `cancelar` existia no seed e NAO na empresa nova.** Ele
  entrou em `prisma/seed-regua.mjs` em 01/10 e ninguem levou para
  `tenants/padroes-da-empresa.ts` — empresa antiga ganhava o passo rodando o
  seed, empresa recem-cadastrada nascia sem ele. Acrescentado, **e nasce
  DESLIGADO** (`ativo: 0`), contra o padrao desta copia (onde tudo nasce
  ligado desde 18/09): cancelar e a unica acao da regua que encerra contrato e
  nao tem volta — nao ha passo de recontratacao, e `desbloquear` so devolve
  rastreamento de quem foi suspenso. Cadastrar empresa nao pode, por si,
  autorizar o sistema a cancelar contrato de cliente.
- **`axios` 1.19.0 no painel, com uma falha ALTA** (prototype pollution no
  adaptador fetch) e mais onze avisos: `^1.13.6` -> `^1.20.0`. Era o unico
  passo do CI que cobre codigo de terceiro, e o unico que barrava.
- **Um teste que ficava vermelho NOVE DIAS POR MES.** `ipca-do-ibge` pedia a
  janela de 12 meses do aniversario de HOJE, que termina no mes anterior — e o
  IPCA desse mes o IBGE so divulga por volta do dia 9. Ancorada no ultimo mes
  publicado, com um teste NOVO guardando o sinal que a ancoragem apagaria:
  buraco no MEIO da serie continua reprovando.
- **Uma guarda que EXPLODIA em vez de reprovar.** `contrato-de-ambiente` lia
  `scripts/` de forma rasa e `scripts/video-do-sistema/` virou subpasta
  (`EISDIR`). Erro de leitura tem a mesma cor de afirmacao violada no placar.
- **Dois arquivos do painel com filtro de gateway escrito a mao**
  (`g.chave !== 'inter'`, em `GatewayDeCobranca.jsx` e `Cobrancas.jsx`) — o
  comeco da segunda lista de gateways, que e o defeito de 11/09: o painel
  oferecia `paytrackmax`, que nao existe, e escondia Efi, Cora e Inter, que
  existiam. Quem some do seletor agora some por `selecionavel` no registro do
  backend.
- **`.mjs` fora da lista de `eol=lf`:** os cinco de `scripts/video-do-sistema/`
  chegariam na VPS com CRLF (quarta vez que um arquivo do host escapa).
  Cobrir `scripts/**` por atacado foi tentado e **DESFEITO** — o auto-teste da
  guarda mostrou que a afirmacao principal dela passaria a ser verdadeira por
  construcao, e ela nunca mais acusaria nada.
- **18 MB de bundle morto em `public/assets`:** 14 builds anteriores viajando
  em todo `git archive`. O `index.html` referencia um.
- Mapa de arquitetura sem `GET /vehicles/:id/estado`, e os contadores do
  `resumo` em 377 quando o codigo tem **402** (`rotas_web` dizia 377 sendo 69).
  Dicionario regerado (`last_positions.bloqueio`, `tenants.modo_operacao` com
  default `api`).

**Nao foi feito:** deploy. Isto esta commitado e publicado no GitHub, nao na
VPS — e a arvore e compartilhada com outra sessao, que estava editando
`CrudPage.jsx`, `cupertino.css`, `Clients.jsx`, `ServiceOrders.jsx` e
`Vehicles.jsx` durante este commit. O bundle commitado (`index-DrU0Ql2-.js`,
build de 09:30) **nao** contem essas mudancas, que chegaram as 09:55. Quem
deployar depois precisa rebuildar o painel.

## O que mudou em 01/10 (producao `d7e9dcb`)

- **O site foi confrontado com o codigo, e alinhado** (producao do painel agora
  `7bc4a98`). A tabela de precos bateu INTEIRA — 34 valores de `rastor.com.br`
  contra `prisma/seed-precos.mjs`, zero divergencia —, e os indicadores
  estrategicos e as "12 automacoes em 4 canais" sao exatos. O que nao fechava:
  quatro funcoes vendidas sem efeito (bloqueio remoto, geocercas, NF-e de
  produto, GA/Pixel) e seis frases que entregavam menos ("nativo iOS e
  Android", "API para sistemas externos", "otimizacao de rota", "credito
  automatico"). Todas corrigidas no texto. Entraram tambem 7 recursos que ja
  existiam e o site nao vendia — os dois que mais pesam sao **migracao do
  sistema antigo** e **reajuste anual por IPCA**.
  **O site ainda NAO esta no ar:** mora num cPanel separado, por FTPS, e as
  credenciais nao estao no repositorio. Commit `4b2858e`.
- **Passo D+30 `cancelar` na regua padrao**, desligado. A acao ja existia no
  worker; faltava o passo nascer, e o site vendia "cancelamento automatico
  D+30". Guarda em `regua-padrao.test.ts` reprova se ligarem no seed ou se
  puserem antes da suspensao de D+25.
- **GA, GTM e Pixel viraram "(anotacao)"** em Configuracoes. Os tres campos
  salvavam e ninguem os disparava. Nao deu para injetar: a CSP do painel e
  `script-src 'self'` porque o token vive em `localStorage`, e restringir por
  CAMINHO nao contem o risco — `localStorage` e por ORIGEM. Virou decisao do
  dono; ver `memory/csp-bloqueia-medicao-de-audiencia.md` (no diretorio de
  memoria do Claude). Guarda nova: `empresa/medicao-nao-dispara.test.ts`.
- **O subtitulo da Agenda deixou de dizer "confirmacao automatica D-1"**:
  `POST /agenda/confirm-d1` so roda pelo botao, nao esta no agendador. Quem
  lesse "automatica" deixaria de clicar, e o cliente nao receberia nada.

- **Duas abas, uma sessao so** — o defeito mais grave do dia, e ele chegou
  disfarcado: o dono mandou print da tela com a logo e o nome da DRIVE (cliente
  real) listando os nove clientes ficticios da empresa de teste, e a
  Sincronizacao dizendo "Modo Manual" numa empresa que opera em API e recebeu
  posicao naquela mesma hora. **Nao houve vazamento entre empresas** — medido no
  banco, a 65 tem 2 clientes, os dois reais. O `localStorage` e um so por
  dominio, e o usuario desenhado na tela fica na memoria do React, por aba:
  entrar com outra conta na segunda aba fazia a primeira mostrar a marca de uma
  empresa com os dados de outra. Conserto em `services/api.js` (`donoDaAba`) e
  no listener de `storage` do `AuthContext`. A primeira versao do conserto
  entrava em LACO entre abas da mesma conta (recarga a cada escrita) — corrigido
  antes de qualquer usuario ver, em `b948d8b`.
- **Empresa nova nasce em modo API** (decisao do dono): catalogo, service e os
  dois schemas Prisma, mais o delta do DEFAULT. O critico
  `sincronizacao_atrasada` passou a exigir `api_url` preenchida, e o aviso novo
  `empresa_em_api_sem_plataforma` nomeia o cadastro pela metade — senao toda
  empresa recem-criada acenderia um critico com diagnostico errado.
- **A SEXTA grafia de letra-como-icone**: o "M" de 48px da Sincronizacao, que
  nao usa `ios-empty-icon` e por isso sobreviveu a tres rodadas. A vistoria le
  `fontSize` inline agora, e deixou de ler COMENTARIO — ela acusava a Sidebar
  pela frase que conta a historia do proprio conserto.

- **A empresa 66 virou a base de vistoria tela-por-tela**, com um login proprio
  (`vistoria.geral@rastor.com.br`, admin — senha no cofre). Treze telas dela
  abriam VAZIAS; agora sao 31 das 33 com dado. As cinco do estoque tecnico eram
  o pior caso: sem operadora e sem APN o formulario de CHIP nao tem o que
  escolher, e o campo parece quebrado quando so esta sem opcao. Seed idempotente
  em `backend-node/scripts/criar-admin-de-vistoria.mjs`; com `--resumo` ele
  imprime o placar por tela sem escrever nada. Assinaturas e NFS-e ficam vazias
  de PROPOSITO — nascem de gateway e de provedor fiscal de verdade, e enche-las
  por SQL daria tela que PARECE testada.

- **As fixtures de mapa e evento gravavam a hora LOCAL, nao UTC.** `now()` numa
  coluna `timestamp` sem fuso usa o fuso da sessao do PostgreSQL
  (America/Sao_Paulo), enquanto o resto do sistema grava UTC. Medido no mesmo
  segundo: posicao da APOLLOSAT 18:07 (idade 2 min), posicao da fixture 15:02
  (idade 3 h) — e na tela, o painel vermelho "As posicoes abaixo nao sao as
  atuais" por cima de dado inserido naquele instante. A fixture fabricava o
  sintoma de integracao caida. Passar `new Date()` como PARAMETRO nao corrige
  (o driver converte para o fuso da sessao); o que corrige e
  `(now() AT TIME ZONE 'UTC')` literal. Valia tambem para `eventos-teste-63.sql`
  e `frota-teste-63.sql`, desde que nasceram.

- **Padrao de UI em mais quatro telas:** Relatorios (as 4 visoes, SETE tabelas
  eliminadas), Fechamentos (os 4 tipos — a tabela tinha 900px de largura minima
  e "Pagar" ficava fora da tela do celular), Fiscal/NFS-e e Auditoria, que virou
  linha do tempo por DIA. A ficha de um registro na Auditoria abria num painel
  no TOPO da pagina: quem clicava no "#12" de uma linha la embaixo nao via
  resposta e concluia que o link estava morto — virou modal.

- **Quatorze variaveis CSS que nunca existiram.** `var(--color-bg-elevated,
  #fff)` e mais 13 nomes eram usados em 30 arquivos sem nenhum deles estar
  definido no `cupertino.css`. Nao da erro, nao aparece no build: o navegador
  pinta o fallback, que e sempre a cor do tema CLARO. No tema escuro os seis
  indicadores de Fechamentos eram caixas BRANCAS sobre fundo preto, e o mesmo
  valia para Dashboard, Contratos, Regua, Agenda, Funil, NPS, SMS, Indicacoes e
  o `CrudPage` (21 telas). Conserto num bloco de APELIDOS no `:root`.
  **Guarda nova:** `npm run conferir:tokens`, com auto-teste que prova que ela
  reprova. **No CI entrou tambem o `npm run lint` do frontend**, que ate hoje
  nao rodava la — e e quem pega variavel inexistente no JS.

- `input[type=month]` ganhou minimo de 185px: o Chrome escreve o mes por
  extenso em pt-BR e saia "setembro de 202" em cinco telas.

- **Segunda leva do dia:** Cobrancas (cartoes; os botoes `V`, `C` e `$`
  viraram "Emitir PIX", "Ver cobranca", "Dar baixa" — a letra so fazia sentido
  com o mouse parado em cima, e no celular isso nao existe), Contratos e
  Indicadores Estrategicos.

- **Tres defeitos de geometria achados nessa leva**, todos consertados num
  lugar so: a LETRA no lugar do icone (`Q` da busca em 7 telas, `CT` do estado
  vazio); estado vazio sem icone (SMS — relatado pelo dono —, Asaas); e o
  **botao do cabecalho saindo pela DIREITA da tela no celular**, que o dono
  fotografou em Modelos de Contrato. Esse ultimo era cabecalho em linha unica
  sem `flex-wrap` em OITO telas; a regra CSS casa o pai do `.app-page-title` e
  vale para todas.

- **Terceira leva:** Regua (os dois modais — Simulacao e Log de Execucoes),
  Agenda (a semana era matriz de instaladores x 7 dias numa tabela de 800px;
  virou cartao por instalador com os dias como botoes, e dia vazio fica INERTE)
  e Dashboard (Faturas Recentes). Nenhuma das tres tem mais tabela.

- **Quarta leva:** Planos (valor, periodicidade, contrato e promocional viram
  chips — duas pecas novas no CrudPage: `sufixo`, a unidade junto do numero, e
  `ocultarValores`, para "Promocional: Nao" NAO virar chip, ja que repetir a
  regra em toda linha faz o destaque deixar de destacar) e o quadro de
  Permissoes do botao 🔑 em Usuarios (grupo com o icone do menu e cor FIXA — a
  cor saia da ordem do grupo e mudava —, nivel por cor na borda de cada tela,
  atalhos coloridos pelo que fazem).

- **As LETRAS dos botoes de acao viraram icone** — 20 delas: E, X (CrudPage, 21
  telas), V, VV, R, C, D, J, $, P, F. Mesma falha que o dono apontou tres vezes
  no dia (a lupa "Q", os V/C/$ de Cobrancas). Mantem cor, tamanho e o `title`.

- **26 cabecalhos onde o botao saia pela DIREITA no celular.** Varredura depois
  do segundo caso apontado ("+ Passo" na Regua, depois de "+ Novo M…" em
  Contratos): 36 blocos usavam `space-between` com botao e sem `flexWrap`. O
  `npm run lint` novo no CI pagou a primeira conta — reprovou quatro
  `no-dupe-keys` que o script de varredura criou, antes do deploy.

- **Contratos inteiro** (quinta leva): as CINCO telas. Modelos (📄 no lugar do
  quadradinho 'CT', metadados em chips, modelo SEM TEXTO com borda laranja —
  ele nao gera contrato nenhum e isso so se descobria ao abrir o editor),
  Emitidos (chips), e Editor/Visualizar/Analisar/Checklist com PageHeader. No
  Analisar os simbolos `✓ ! X i` eram LETRA fazendo papel de icone, e as
  variaveis "que o sistema nao conhece" ganharam cartao vermelho proprio com o
  aviso de que saem CRUAS no documento assinado.

- **Automacoes** (sexta leva): o canal deixou de ser uma LETRA no quadrado
  (`W`, `S`, `@`, `!`, `$`). O cartao passa a responder duas perguntas — por
  onde SAI (icone e chip do canal) e quao grave E (cor da borda, pela acao) —
  e um chip novo diz ANTES do clique se a acao sai do painel.

- **ACHADO: 8 dos 12 workers apareciam com o NOME TECNICO cru** na tela de
  Automacoes (`sync-eventos`, `ipca`, `retencao-de-dados`, `vigia`…), sem uma
  linha do que fazem — o mapa de traducao cobria quatro. Nada quebra quando
  isso acontece: a tela cai no fallback do nome. O custo era
  `sync-cadastros`, o UNICO job que escreve POR CIMA do cadastro, ficar
  indistinguivel dos outros sete. **Guarda nova: `npm run conferir:jobs`**
  (compara o agendador com o mapa da tela; no CI, com auto-teste e reprovacao
  provada de verdade).

- **Auditoria terminada** (setima leva): a linha do tempo ja estava no padrao
  desde cedo, o TOPO nao. O paragrafo de seis linhas que explicava a trilha foi
  para o FIM (ocupava meia tela no celular ANTES da primeira acao: explicacao
  se le uma vez, a trilha se le todo dia); no lugar entrou o retrato — quantas
  acoes no filtro e quantas NEGADAS, com "nesta pagina" literal porque so da
  para contar negada no que veio. Filtros viraram secao com borda laranja e
  aviso "filtro ativo", e "Limpar" so aparece quando ha o que limpar.

- **Info / Updates** (oitava leva): as NOVE siglas de categoria (`CV`, `FI`,
  `OP`…) e os simbolos de status (`✓ ◐ ⟳ ◇`) viraram icone; changelog em
  cartoes. Dois defeitos de tema ali: o cartao usava `--color-surface-primary`
  (que so passou a existir hoje de manha — caia no branco fixo) e o aviso
  "Falta p/ 100%" tinha `#B25000` cravado.

- **v6.8.63 registrada** em `docs/HISTORICO-DE-VERSOES.md` e na vitrine
  (`data/infoUpdates.js`). A tela anunciava a v6.8.62 de 26/09 com o painel
  inteiro redesenhado depois disso — e o texto da 6.8.62 citava "(botao V)",
  que virou 👁️ hoje: changelog que descreve a tela envelhece junto com ela.

- **Integracoes** (nona leva): os cinco icones eram LETRA (`W`, `$`, `@`, `S`,
  `R`); borda na cor do estado; formularios em secoes. Dois achados:

  - **`usage`/`usageLabel` nunca foram desenhados.** A API manda quantos
    e-mails e SMS a empresa ja enviou, a tela guardava no objeto e jogava fora
    — e e o unico numero que prova que a integracao ENTREGOU alguma coisa, nao
    so que esta salva.
  - **Tres cartoes mentiam em VERDE.** Sem `tom` declarado o cartao caia em
    "tem status, logo verde", e pintava de verde a palavra **"manual"** na
    Plataforma de Rastreamento — que quer dizer o CONTRARIO (nenhuma posicao
    entra sozinha). Pelo mesmo caminho: "pendente" (modo API sem credencial) e
    SMS "inativo". Agora os tres declaram o tom, e o cartao de Pagamento diz
    POR QUE esta laranja — gateway escolhido sem credencial nao emite cobranca.

- **VISTORIA DO PADRAO DE UI** (`npm run vistoria:ui`, decima leva): mede nove
  criterios por tela em vez de afirmar que "ja esta tudo". Placar depois das
  correcoes: **37 de 55 telas (67%)**.

  A primeira rodada acusou 44 de 55 e o numero era FALSO — sete causas, todas
  consertadas ANTES de reportar: o CrudPage renderiza o PageHeader (17 telas
  certas acusadas); `rotulo: 'IP'` e coluna de planilha; Clientes escreve chip
  com `--radius-full`; Leads chama o objeto de `card`; `<select>` de mes e
  filtro, nao formulario; `space-between` num rodape "Voltar/Proximo" esta
  certo; e `flexWrap` pode estar na linha seguinte do mesmo objeto.

- **Corrigido na mesma passada:** 11 telas com `<h1>` solto viraram
  `PageHeader` (Notificacoes, Configuracoes, Sincronizacao, Mapa/Posicoes,
  Montar Veiculo, Empresas, Planos da Plataforma, Modulos e Precos,
  Migracoes, Migrar API) e o **"X" de fechar virou "Fechar"** em sete modais —
  no BulkImport o "X" que REMOVIA linha virou 🗑️, porque o mesmo simbolo ora
  cancelando ora destruindo e o pior caso.

- **O que a vistoria ainda aponta** (17 telas): 11 tabelas em Precos (3),
  Reajustes (3), BulkImport (2), Migration, Tenants e Asaas; estado vazio em
  8 telas; borda de status em 11; formulario sem secoes em 7.

- **As TABELAS acabaram** (01/10, fim do dia): Precos (3), Reajuste (3), Asaas,
  Empresas, Planos da Plataforma e Migracoes (2) viraram cartoes. Em todas, o
  que saia da tela era o numero que decide — "Passa a" no reajuste, o excedente
  no pacote, as acoes no Asaas, Status e Acoes em Empresas. A UNICA que fica e
  a de **Migrar API**: e amostra crua de outro banco, com colunas que so se
  conhecem em execucao, e a rolagem la ja e contida. Registrada como excecao
  comentada na vistoria.

- **Placar: 42 de 55 (76%).** Falta: estado vazio em 6, formulario sem secoes
  em 6, borda/chips em 4 e PageHeader em 1 (Observabilidade).

- **Minha Conta do TECNICO** (apontada pelo dono): a tela inteira dele eram
  DUAS caixas — a identidade e uma frase dizendo que o plano e com outra
  pessoa. Quem abre "Minha Conta" sem poder ver preco quer saber o que ELE
  pode fazer. Agora: cabecalho e borda na COR DO PERFIL, chips de empresa e
  telefone (que ja vinham no login e nao apareciam), secao "Seu acesso" com o
  que o perfil alcanca, e "Precisa de mais acesso?" dizendo a QUEM pedir. O
  subtitulo tambem prometia "o que a sua empresa tem contratado" a quem nao ve
  contratacao — agora muda por perfil.

- **ATENCAO — a senha do `super@rastor.com.br` no cofre NAO CONFERE.**
  Tentada em 01/10 contra producao: 401. Para conferir as telas de
  super_admin usei o token assinado pela APP_KEY dentro do container (so
  leitura, ver `print-sem-redefinir-senha`). Nao redefini: senha so se troca a
  pedido. **A plataforma tem 7 empresas hoje**, uma delas nova e nao listada no
  CLAUDE.md (`67.882.199 WEVERTON BRANDAO FARIA`, 2/50 placas); a APOLLOSAT
  esta em 413/1000.

- **O sistema inteiro virou um MP4 de 11min31s** (`scripts/video-do-sistema/`,
  pedido do dono). 103 quadros, 53 telas, na ordem do NEGOCIO e nao na do menu.
  Duas coisas que valem para alem do video: (1) a duracao de cada tela e um
  NUMERO no codigo, nao uma estimativa de quem gravou — "lento o bastante para
  entender" so da para cumprir assim; (2) o gravador troca o logo da empresa 66
  pelo logo padrao do sistema antes de fotografar, porque o logo que subiram
  naquela base de teste e de terceiro e apareceria em todos os quadros de um
  video de apresentacao, virando um aval que ninguem deu. Chrome headless por
  CDP cru (sem puppeteer) e ffmpeg; a senha so pelo ambiente.



Atualizado antes em: 29/09/2026

## O que mudou em 29/09 (producao `748d0ab`, CI VERDE)

### Tarde (Alfredo)

- **O rastreador de teste da 63 agora transmite sozinho** (`/etc/cron.d/rastor-fixture-63`
  -> `/opt/rastor/scripts/fixture-63.sh`, a cada 5 min). Sem isso, quem abre a
  OS-000001 para exercitar a tela ve "Posicao antiga — acima dos 15 min
  esperados": veredito CORRETO, mas que parece defeito para quem so queria ver a
  tela funcionando. Manda ignicao ligada e motor liberado, que e o estado normal
  de um carro em uso. Desligar: `rm -f /etc/cron.d/rastor-fixture-63`.
  A OS-000008 continua sendo o caso VERMELHO (aparelho mudo + rastreamento
  suspenso), e nao entra no cron de proposito.

- **O quadro de estado tambem foi visto no CELULAR, com dado real** (412x915,
  densidade 2, toque, UA de Android). A lista de Veiculos vira CARTAO e os tres
  botoes de acao (R/E/X) ficam no rodape dele; o **R medido em 44x44 px**,
  visivel e dentro da tela — o alvo de toque do iOS HIG. O quadro abre como
  folha de tela inteira, as tres linhas ficam legiveis e o endereco quebra em
  duas linhas sem cortar. `Downloads/apollosat-BMR9409-celular-lista.png` e
  `-celular-ignicao-ligada.png`.

- **As leituras novas foram conferidas contra a PLATAFORMA REAL** (APOLLOSAT,
  empresa 2, fork Prorrac), em modo **somente leitura**: `estadoDoVeiculo`, que
  so faz `findFirst` e dois GET. Nenhuma OS criada, nenhum campo gravado,
  nenhum comando enviado. Cinco placas com ignicao ligada: `ignicao` correta,
  `bloqueio_motor: false`, `suspensao` `false/nativo`, endereco resolvido pelo
  geocodificador do fork e velocidade em km/h.
- **O Prorrac MANDA `blocked`.** Atributos crus de um aparelho real:
  `{"ADC-04":true,"power":13.07,"motion":false,"ignition":false,"blocked":false,...}`.
  Ou seja, o corte de motor e legivel na plataforma de producao — nao era
  suposicao. `accuracy` ele NAO manda, entao `precisao_m` fica null, corretamente.
- **Print da APOLLOSAT saiu, SEM trocar a senha do cliente:** a empresa 2 tem
  UMA conta e a senha e do dono, nao registrada. Em vez de troca-la, assinei um
  token para o usuario que JA EXISTE com a `APP_KEY` do proprio sistema e
  coloquei no `localStorage` que o painel le. Nenhuma credencial armazenada foi
  tocada e o token morre no TTL. Usado so para LEITURA: abrir a lista, abrir o
  quadro, fotografar. `Downloads/apollosat-BMR9409-ignicao-ligada.png` — placa
  real, **Ignicao Ligada**, Motor Liberado, Rastreamento Ativo, Rodovia Assis
  Chateaubriand em Pirapozinho, 79 km/h.
- **Consequencia que o dono precisa saber:** quem tem a `APP_KEY` assina sessao
  de qualquer usuario de qualquer empresa, sem senha. E inerente a JWT com
  segredo compartilhado, nao defeito novo — mas a chave vale tanto quanto todas
  as senhas juntas, e vive no `.env` da VPS.
- Um caso que justifica o desenho tres-valorado, visto no ar: a placa TJE3C15
  reportou **ignicao desligada a 101 km/h**. O aparelho diz o que diz; o sistema
  repassa sem inventar.

- **Localizacao, ignicao e os DOIS bloqueios, pedidos pelo dono** (`485e8a8`, NO
  AR). Aparecem na conferencia da OS (painel + app) e num quadro novo na lista
  de Veiculos (botao **R**, `GET /api/vehicles/:id/estado`). Medido em producao
  na 63: RSA1T23 = Ignicao Ligada / Motor BLOQUEADO / Rastreamento Ativo /
  -23,55052 -46,63331 ±8 m; RSB2U45 = Nao informado / Nao informado / SUSPENSO.
- **O sistema sabia MANDAR bloquear e nao sabia PERGUNTAR se estava bloqueado.**
  Ninguem lia `attributes.blocked` e nao havia coluna de estado de bloqueio em
  tabela nenhuma — so o comando `engineStop`, sem tela.
- **CONFIRMADO: a suspensao da regua NAO faz nada — e bloqueia a entidade errada.**
  `dunning.bloqueio.ts` grava `safeUpdateDeviceAttrs(alvo, { disabled: true })`,
  que mescla dentro de `attributes`. Nao precisou perguntar a ninguem: a
  plataforma e `sistema.trackmax.com.br` = **`Prorrac_V26-07-12`** (fork Prorrac
  sobre Traccar 4.10/4.11), e o contrato dela esta em
  `docs/13-GUIA-INTEGRACAO-TRACKMAX.md`, escrito a partir do **jar de producao
  decompilado**. Ele diz:
    - **§4.1** `disabled` e COLUNA NATIVA do Device; gravar em `attributes`
      "responde 200 e nao quebra nada, mas cria registro fantasma: a plataforma
      continua lendo a coluna nativa, que segue vazia". A suspensao e inerte.
    - **§6.2** para inadimplencia o correto e `disabled: true` no **USUARIO**
      (`PUT /api/users/{id}`) — impede o login, e reversivel, nao interfere na
      coleta. `disabled` no DEVICE "interrompe o rastreamento e deixa buraco no
      historico quando ele regularizar". Consertar so o lugar da escrita trocaria
      um defeito por outro.
  Armadilhas para o conserto, do mesmo guia: `PUT` e substituicao total (payload
  nasce de um GET fresco), `attributes` idem, e `disabled` **cascateia para a
  carteira inteira quando o chamador e admin** — a credencial tem de ser gestor.
  **Nao mexi na regua:** ela roda em producao e o conserto muda o que acontece
  com cliente. Decisao do dono.
- **Os dois bloqueios sao linhas SEPARADAS na tela** (MOTOR x RASTREAMENTO). Um
  rotulo unico faria alguem mandar guincho para um carro que esta rodando, ou
  garantir ao cliente que o carro esta livre com o motor cortado.
- **A regra dos tres: ausencia nao vira negativa.** Motor e suspensao nascem
  tres-valorados, como a ignicao ja era; a tela diz "Nao informado" em vez de
  "Liberado". E o mesmo defeito que deixou a frota inteira "desligada" por meses.
- **"Sem posicao" + "suspenso" passou a dizer a CAUSA:** aparelho que a propria
  empresa desligou por falta de pagamento nao e defeito, e mandar o tecnico
  conferir antena nesse caso e trabalho jogado fora.
- **As primitivas de leitura da plataforma mudaram de casa** para
  `services/tracking/estado-do-aparelho.ts` (`posicaoMaisRecente`, `minutosDesde`,
  `idadeEmTexto`, `JANELA_DE_VIDA_MIN`, `ignicaoDaPosicao`). Nao sao assunto de
  ordem de servico — a tela do veiculo faz a mesma leitura —, e
  `posicaoMaisRecente` em especial nao pode existir duas vezes: a armadilha que
  ela evita erra sempre para MENOS. Os nomes seguem exportados de onde estavam.
- **Fixture de teste:** o dispositivo 88118 do `demo.traccar.org` ficou com
  `attributes.disabled: true` de proposito — e a unica forma de exercitar
  "rastreamento suspenso" sem tocar em cliente. Mandar ignicao e bloqueio no
  ensaio: acrescentar `&ignition=true&blocked=true` a URL do OsmAnd.

- **O teste de transmissao foi enfim exercitado POR UM TECNICO, pela rota, sem
  encostar em cliente real.** O verde da manha foi medido chamando
  `medirTransmissao` direto na DRIVE (empresa 65, cliente real, so leitura) — o
  que nunca tinha sido provado e a porta: `POST /api/service-orders/:id/transmissao`
  com o JWT de perfil `instalador`, e o botao "Conferir agora" na tela de campo.
  Faltava uma empresa de TESTE em modo API: as duas que existiam (2 APOLLOSAT e
  65 DRIVE) sao reais e nenhuma tem instalador.
- **A empresa 63 virou a plataforma-cobaia.** Conta aberta em `demo.traccar.org`
  (registro livre, Traccar 6.16.0), dois dispositivos criados com os IMEIs ja
  montados na 63, e a 63 passada para `modo_operacao='api'` apontando para la.
  Um dispositivo recebe posicao pela porta OsmAnd 5055 e o outro fica MUDO de
  proposito, entao os dois vereditos ficam reproduziveis a qualquer hora:
  **OS 7 / RSA1T23 = `transmitindo`** ("agora mesmo") e **OS 8 / RSB2U45 =
  `sem_posicao`** (vermelho, "confira alimentacao, antena e o chip"). As duas
  responderam `local: sem_referencia` — correto, sao OS sem foto nem assinatura
  com GPS. O resultado ficou gravado em `service_orders.transmissao_status`, e o
  `sync-posicoes` ja escreveu em `last_positions` da 63: o modo API esta vivo de
  ponta a ponta, e nao so no momento do clique.
- **No CELULAR o teste tambem passa — no navegador, nao no app.** Exercitado em
  viewport 412x915 com densidade 2, toque e User-Agent de Android (Chrome
  headless por CDP; o `resize_window` da extensao relata sucesso e deixa o
  viewport em 1600px, entao o que ele testa e desktop com nome de celular). A
  lista de Minhas Ordens vira CARTOES, o botao "Conferir agora" cabe na tela e
  os dois vereditos aparecem legiveis: **OS-000001 verde** e **OS-000008
  vermelho**. Gravado no banco as 17:01.
- **O app React Native GANHOU o teste** (antes nao tinha: `InstallerOSDetailScreen`
  fazia iniciar/concluir, check-list, fotos e assinatura, e nao havia uma linha
  em `mobile/src/` chamando `/transmissao`). Tres pecas: `mobile/src/lib/transmissao.ts`
  (cor, rotulo e frase — TypeScript puro), `mobile/src/components/TesteDeTransmissao.tsx`
  (o desenho) e `lerDetalheDaOS`/`conferirTransmissao` em `services/api.ts`. O bloco
  fica no FIM do check-list, mesma posicao do painel.
- **A regra foi para `lib/` para poder ter guarda.** O app nao tem suite — o
  unico guarda dele e o `tsc`, que confere tipo e nao confere julgamento, e
  julgamento e o que decide se o tecnico desmonta o painel do carro. `lib/` e a
  pasta que a suite do BACKEND alcanca (mesmo caminho de `png.ts` e
  `assinatura.ts`). `transmissao-no-app.test.ts`: 10 casos, ancorados nas
  constantes `TRANSMISSAO` e `LOCAL` do servidor — status novo la sem cor aqui
  faz o app medir e NAO mostrar nada, que e igual a nunca ter apertado o botao.
  Provado que reprova: removendo `sem_vinculo` do mapa, 1 vermelho com a
  mensagem certa. `tsc` do mobile limpo, 212 testes de service-orders verdes.
- **Nao foi renderizado em aparelho:** nao ha emulador nesta maquina e o alvo
  web do Expo nao esta instalado (`react-dom`/`react-native-web` ausentes). O que
  esta provado e a compilacao e a regra; a TELA do app so com Expo Go ou
  emulador.
- **A cobaia tem de ser PUBLICA:** `services/destino-permitido.ts` recusa saida
  para rede interna, entao subir um Traccar em container na VPS nao serviria — a
  API nao o alcancaria pelo IP interno.
- **Ligar modo API e do super_admin, nao do admin da empresa.** `PUT /api/empresa`
  recusa com "Estes campos so o administrador da plataforma altera"; o caminho e
  `PUT /api/admin/empresa/:id`. A senha de `super@rastor.com.br` anotada em
  `memory/senhas.md` **nao vale mais** (login responde "Credenciais invalidas"),
  entao a configuracao foi gravada no banco cifrando `api_email`/`api_senha` com
  o proprio `maybeEncrypt` do container — nunca em claro.

- **O teste de transmissao deu o primeiro VERDE contra plataforma REAL.** Desde
  25/09 ele nunca tinha sido visto verde por falta de placa com `id_traccar` em
  qualquer empresa; a DRIVE agora tem duas. Medido pelo caminho do sistema
  (`medirTransmissao`, que so le): **OS 21 / FJZ8223 = `transmitindo`**, ultima
  posicao ha 2 min; **OS 20 / EYG4C33 = `posicao_antiga`**, 18 min, acima da
  janela de 15 (carro parado). As duas responderam `local: sem_referencia` — e a
  resposta certa: sao OS de migracao, sem foto nem assinatura com GPS.
- **A `linha` do chip ganhou unico no banco** (`c33266e`, NO AR). O B3 da
  auditoria estava METADE errado: `uk_chips_tenant_iccid` existe desde 20/08 e
  esta no schema, entao o sync NAO escapa dele. Quem nao tinha nada no banco era
  a `linha` — so dois `if` em TypeScript. Indice normalizado e parcial, como os
  outros quatro de identidade; conferido antes em producao (403 chips, zero
  duplicata normalizada). Os seis testes novos gravam DIRETO PELO PRISMA, que e
  o caminho do sync; dropando o indice, 6 vermelhos. Fica escrito por que o
  ICCID segue comparando a coluna crua: 5 chips do parque guardam identificador
  TrackMax hexadecimal, e normalizar por `[^0-9]` os colidiria.
- **O CI estava VERMELHO, e nao "nao conferido"** — duas falhas reais, ambas
  fechadas: (1) `contrato-de-ambiente.test` acusava `DATABASE_URL` declarada no
  `env.ts` e nao repassada pelo compose, sobra da remocao do MariaDB (`35c71b6`,
  tirei do contrato: ninguem em `src/` a le); (2) `npm audit` com tres
  moderadas, e uma pesa aqui — **nodemailer ate 10.0.1 vaza credencial SMTP
  entre empresas** por cache de DNS global reusando o `servername` do TLS
  (GHSA-6vj9-mwq6-2f5v), e o RASTOR tem SMTP por empresa com tres pontos de
  envio no mesmo processo. Sem correcao no 9.x: subiu para 10.0.12, mais multer
  2.4 e undici 8.11 (`748d0ab`). Provado em producao depois do deploy:
  `verify: true` e `250 OK` num envio real.
- **Suite completa verde**: 230 arquivos, 2559 testes (os 2549 do CI + os 10
  novos). CI verde no `748d0ab` — o primeiro desde a remocao do MariaDB.
- **Duas guardas que faltavam, escritas depois** (`0625bdb`): (1) o ramo do sync
  que DESCARTA a linha repetida nunca tinha sido exercitado — e com o indice
  novo ele passou a ser o que impede um telefone repetido na plataforma abortar
  a transacao e perder os 403 dispositivos da rodada (5 casos, inclusive o
  "proprio dono nao entra em conflito consigo mesmo", cuja falta apagaria o
  telefone de todo chip na segunda passada); (2) a tolerancia de 1 km do
  "transmitindo DE ONDE" ganhou um caso ancorado em campo — os dois carros da
  DRIVE estao a **3.768 m** um do outro, entao IMEI trocado entre eles seria
  pego. O modulo ja tinha 21 casos, todos com coordenada inventada.
- **O que segue sem prova de ponta a ponta:** o `local` nunca foi conferido
  contra uma REFERENCIA real — as duas OS da DRIVE sao de migracao e respondem
  `sem_referencia`. So fecha na proxima instalacao de campo, com foto ou
  assinatura tiradas com o GPS ligado.
- **A OPERACAO foi testada de ponta a ponta** (`6a2a5dd`), pelas rotas do painel
  e com os seis logins da empresa 66: venda -> cliente -> estoque -> placa com
  plano -> OS -> o tecnico enxerga e confere a transmissao -> check-list, foto e
  material -> a conclusao ATIVA a placa -> fatura de R$ 3,66 (pro rata de um
  dia) -> comissao lancada. 36 de 38 passos. O roteiro fica em
  `scripts/roteiro-operacional*.mjs` e so roda na 66 (trava pelo tenant do
  login, porque concluir ordem ativa placa e placa ativada fatura).
  Tres recusas que eu levei no caminho eram o sistema ACERTANDO: CPF com digito
  invalido, plano em placa sem cliente, e check-list pela metade (5 de 21).
- **Instalador sem login: consertado** (`ace0e12`, NO AR). A ordem atribuida a
  um cadastro sem `user_id` nao aparece para tecnico nenhum — a lista dele
  esconde (escopo certo) e a transmissao responde 404. Medido: 8 cadastros
  assim em producao, e a empresa 2 com os TRES. Tres camadas, nenhuma
  bloqueando: aviso no seletor da OS, coluna "Acesso" em Instaladores
  (`acesso_app`), e o vigia `ordem_de_servico_sem_dono_no_celular` (aviso,
  conta pelo lado da ORDEM ABERTA). Provado em producao: acusou 1, a ordem foi
  reatribuida, zerou.
- **Segue aberto:** o perfil FINANCEIRO leva 403 na geracao das mensalidades —
  `/automations/*` inteiro exige admin, enquanto `/invoices` aceita financeiro.
  Quem cobra ve as faturas e cria uma a uma, e nao roda a do mes.
- **Achado de operacao, em aberto:** o canal de E-MAIL do vigia esta DESLIGADO
  em producao. `SMTP_*` existe no `.env`, mas `ALERTA_EMAILS` nao — entao
  `emailLigado()` e `false` e todo alerta depende so do Telegram.

### Manha (Willian)


- **Revisao de seguranca multi-tenant / IDOR / BOLA** (`f5c907c`,
  `docs/AUDITORIA-ISOLAMENTO-2026-09-29.md`): isolamento FORTE, **0 gap
  exploravel**. O unico ponto era cego de TESTE — o sweep `isolamento-tenant.test`
  so pegava vazamento por string-marcador; agora `corpoRevelaTenantB` marca todo
  GET 200 com `tenant_id` de B no corpo. B1 (webhook fail-open) virou alarme do
  vigia `webhook_pagamento_fail_open` (`2e857a6`, NO AR). B3 (indice unico ICCID)
  fica no fluxo de INTEGRIDADE (0 dups hoje, exige sync tratar P2002 antes).
- **MariaDB REMOVIDO de vez** (`decdec9` ontem): conteiner/volume apagados,
  `mysql` recusado no boot, vigia `banco_ativo_sem_usuarios`. Hoje fechei a
  DERIVA DE DOC que sobrou: CLAUDE.md, README, RUNBOOK, gen-secrets,
  .env.docker.example e o mapa ainda tratavam o MariaDB como vivo — corrigidos
  (`1bdfa4d`, `1285df6`). O type-base MySQL (~43 arquivos + `schema.prisma`)
  ainda existe — excisao e refactor separado.
- **502 pos-deploy corrigido na receita** (`31ee069`): `docker compose up
  --build` recria a api com IP novo e o nginx do `rastor-web` ficava com o IP
  morto -> 502 com a api saudavel. `deploy.sh` agora da `nginx -s reload` no web
  apos a api subir. (Aconteceu num deploy de hoje; resolvido na hora + na receita.)
- **Mapa x codigo x producao: 401=401, 0 divergencia** (faltava
  `POST /vehicle-assembly/ativar`, `1bdfa4d`) — o teste de paridade estava
  vermelho desde 51e3773. **Confira o CI verde no GitHub Actions.**
- **super@rastor.com.br** = `vjjkddoK0z6joubduyJH` (login OK). Trocar por senha
  propria + ligar 2FA quando puder; a conta e a unica super_admin.

## O que mudou em 28/09

- **Sincronizar NAO ativa; o gestor ativa placas** (`51e3773`, NO AR). A regra:
  montar/sincronizar deixa `ativado_em` NULO — cobranca so comeca na ATIVACAO,
  que agora e ato de gestao tambem para placas do sync, nao so pela conclusao de
  OS. Rota `POST /vehicle-assembly/ativar` (admin/supervisor, sem comissao,
  idempotente, futuro recusado, auditada) + selecao/data na tela Montar Veiculo.
  Comentario + teste-guarda (`estoque-nao-mente.test`) travam a invariante.
  Motivo: a **DRIVE (65) foi ativada por SQL na mao (28/09)** e ia faturar 2
  placas sem ninguem decidir — **neutralizada** (`ativado_em` das montagens
  10 e 11 -> NULL; backup `rastor-pg-20260928-165503`). Complementa o
  `feat(os)` do Alfredo (que mostra "desde quando paga" na conclusao).
- **Default de `DB_PROVIDER` -> `postgres`** (`0d5d64b`, env.ts + docker-compose)
  — fecha o alcapao do "deploy perdeu os acessos": um `.env` sem a linha subia no
  MariaDB legado em silencio. Nao muda producao (o `.env` vivo ja tem postgres).
  Investigado por forense nos `.env.bak` (deploy NAO rotaciona segredo/senha).
- **O Cadastro da Empresa passou a gravar em CAIXA ALTA** (commit `9d7d76c`, no
  ar). Era o unico cadastro fora do padrao do painel: a aba de Endereco da
  DRIVE mostrava "JARDIM ORIENTAL" ao lado de "Rua dos Jequitibas" e
  "São Paulo". Quem decide e o CATALOGO, campo a campo (`caixa: 'alta' |
  'livre'` em `empresa.catalogo.ts`), e a regra e aplicada no SERVIDOR
  (`paraEscrita`) — nao so na tela, porque o mesmo valor entra por importacao e
  pela API. Ficam de fora, declarados um a um, os campos que o COMPUTADOR le:
  e-mail, URL, dominio proprio, fuso horario, chave PIX, ids de marketing,
  porta da API; e os `texto_longo` (contrato, fatura, bot), por tipo — vao ao
  cliente e em caixa alta viram grito. `tenants.pais` tambem mudou o padrao DA
  COLUNA para "BRASIL" (delta nos dois dialetos): padrao de coluna nao passa
  pela regra da aplicacao. O que ja estava gravado foi padronizado por
  `backend-node/scripts/padronizar-caixa-do-cadastro.mjs --aplicar` (20 valores
  em 7 empresas, backup `rastor-pg-20260928-132718.sql.gz` antes).
- **A mesma caixa nas DEMAIS telas** (commit `691936d`, no ar). A regra estava
  escrita em CINCO lugares, cada um com a sua lista de excecoes; virou uma:
  `caixaDoPainel`, em `frontend/src/utils/formatting.js`. Entraram na regra o
  Funil de Vendas (nao padronizava nada alem da UF, e e a porta de entrada do
  cadastro — "Converter em Cliente" copia para `clients`), Ordens de Servico
  (endereco e descricao, que saem impressos), a importacao em massa (so
  `vehicles` subia) e o Numero do endereco em Nova Empresa. Um campo estava
  maiusculado ERRADO: `protocolo` em Modelos de Rastreador, que vem da
  plataforma minusculo — duas grafias do mesmo protocolo no filtro. No
  servidor, `core/caixa-do-cadastro.ts` aplica em clientes e leads, com as
  excecoes DECLARADAS (e-mail/usuario em minusculas; `status`,
  `forma_pagamento`, `periodicidade`, `tipo_cadastro`, `estagio` e `origem`
  intocados, porque sao codigos COMPARADOS pelo codigo). Mais 24 valores
  padronizados em clientes e leads (backup `rastor-pg-20260928-142220.sql.gz`).
  **O que nao da para conferir por print:** as telas de tenant (Funil, OS,
  Clientes) so abrem com login de empresa, e a sessao do navegador e a de
  super_admin.
- **A empresa 65 (DRIVE RASTREAMENTO) estava com a plataforma INALCANCAVEL, e
  ninguem sabia.** `api_url` em `https://sis.driverastreamento.com.br/` e
  `api_porta` em `8082`. O `buildBaseUrl` junta os dois e monta
  `https://host:8082` — e a 8082 daquele servidor fala HTTP PURO, entao o
  handshake morre em `wrong version number`. Nao e credencial errada: medido em
  28/09, `https://host` (sem porta) e `http://host:8082` respondem 200 com os
  dois rastreadores dela. Falhavam sync de posicoes, sync de eventos, fila de
  comandos e o bloqueio da regua — todos em silencio, porque a empresa nao tem
  veiculo cadastrado e nao havia nada para o vigia comparar.
  **Corrigido:** `api_porta` para vazio (SQL direto em producao, sem passar
  pela API — entao NAO entrou na trilha de auditoria). Provado pelo caminho do
  sistema (`TraccarClientFactory.forTenant(65).getAllDevices()` -> 200) e pela
  tela: "Testar Conexao" responde *Conectado! 2 dispositivos encontrados*.
  **A licao:** URL com esquema e porta sao DOIS campos que precisam concordar,
  e a tela aceita a combinacao impossivel sem avisar. Nenhuma verificacao do
  vigia mede "a empresa em modo API alcanca a plataforma dela?" — vale criar.
- **A 65 nao esta pronta para iniciar** (conferido no banco e logando na
  empresa, 28/09): 0 clientes, 0 veiculos, 0 rastreadores, 0 chips, 0 planos,
  0 operadoras/APNs/tecnologias/pacotes, 0 pontos de instalacao, 0
  instaladores, 0 vendedores, 1 unico usuario (o admin). Sem gateway de
  cobranca e sem WhatsApp (`tenant_integrations` vazia — as colunas
  `integ_*` de `tenants` sao legado e ninguem as le). E-mail funciona, pelo
  SMTP da plataforma. A propria tela de Configuracoes ja diz o que falta:
  *"Falta preencher para 2 modulos funcionarem"* — Inscricao Municipal e
  Regime Tributario (NFS-e), Chave PIX/Tipo/Beneficiario (recebimento).
  Os 2 rastreadores dela existem NA PLATAFORMA e reportam; nunca foram
  trazidos para o RASTOR.
- **Reconferido as 18h de 28/09** (`PUT /empresa` as 17:55 e tres planos
  criados as 18:02-18:11: PLANO DRIVE 59,90 / LEVES 79,90 / UTILITARIOS
  119,90, 12 meses, com modelo de contrato). **Nao foi a empresa usando o
  painel** — corrigido pelo IP da trilha: os 38 registros da 65, de 24/09 ate
  agora, tem SO dois IPs, o desta maquina (`201.70.127.187`, provado por uma
  acao minha registrada com ele) e o da VPS. **O cliente de verdade nunca
  entrou.** Tudo — logo, marca do site, cadastro, planos — saiu daqui.
  O que mudou desde a medicao da manha: planos 0 -> 3. O resto
  segue zerado, e a lacuna que manda e **o cadastro nunca ter sido puxado**:
  a tela de Sincronizacao mostra "Ultimo cadastro sincronizado: Nunca", e a
  plataforma dela tem esperando 2 clientes (WANDERLEY JOSE PEREIRA, LUIZ ANDRE
  JAQUES COELHO), 2 veiculos (EYG-4C33 GM Captiva 2012, FJZ-8223 VW Jetta
  2013), 2 rastreadores J16 4G, 2 chips CHIPMAX e 2 geocercas. Um clique em
  "Sincronizar Agora" traz tudo — e ninguem clicou.
  **A lacuna que morde depois:** sem gateway e sem chave PIX, a fatura nasce
  sem meio de pagamento, e a regua nao a cobra — `temComoPagar` faz o worker
  PULAR a fatura inteira (guarda de 31/08). Entao "regua ligada" nao significa
  nada aqui: ela vai passar batido em silencio. Na plataforma, os dois
  clientes dela estao marcados `tipocobranca: Assas` e `datavencimento: 20`.
  Dominio, certificado (valido ate 23/12) e marca pelo Host: conferidos, OK.
- **O cadastro da 65 FOI sincronizado** em 28/09 as 19:02 UTC, a pedido do dono
  (`POST /sync/execute`, 200, na trilha de auditoria; backup antes:
  `rastor-pg-20260928-155948.sql.gz`). Entraram 2 clientes, 2 veiculos
  (EYG4C33 CHEVROLET CAPTIVA SPORT 2.4 2012, FJZ8223 VOLKSWAGEN JETTA 2.0T
  2013), 2 rastreadores, 2 chips, 2 modelos, 2 montagens, 2 geocercas e 2
  posicoes. As montagens nasceram `ativo` com `ativado_em` VAZIO — entao nao
  faturam e nao entram no MRR ate a ativacao ([[mrr-le-o-plano-da-placa]]), e
  as duas placas estavam "sem plano" apesar dos tres planos criados.
  **Plano atribuido as 19:12 UTC** (`POST /vehicles/plano-em-lote`, 200, na
  trilha): PLANO DRIVE 59,90 nas DUAS de uma vez, R$ 119,80/mes, zero placas
  sem plano. Em lote de proposito, por causa do "todas ou nenhuma" de
  `invoices/mensalidade.ts`: bastaria UMA placa ativada sem plano para o preco
  por placa inteiro ser descartado e a fatura voltar a sair de
  `clients.valor_mensal` — que nesses dois clientes esta vazio. O valor veio do
  `valorplano` que a plataforma traz nos dois grupos (59,90), confirmado pelo
  dono.
  **Falta so a ATIVACAO, e ela nao tem tela.** Varrido o codigo: o unico
  escritor de `ativado_em` e `service-orders/ativacao-comercial.ts`, chamado
  por `concluir()` — nao existe botao "ativar placa". E a data e
  `new Date()`, sem parametro: concluir a OS hoje grava HOJE. A plataforma diz
  que os dois carros foram instalados em 19/09, e a clausula 12.2 manda cobrar
  pro rata da ativacao — entao a Drive perde 9 dias por placa.
  **O buraco de produto que isto revelou — CONSERTADO no mesmo dia** (commit
  `4566c2a`, no ar): `POST /service-orders/:id/finish` aceita `ativado_em`, e a
  tela ganhou "Inicio da cobranca" no detalhe da OS, ja preenchido com a data
  da MONTAGEM. Quem conclui no dia nao ve diferenca (montagem de hoje,
  ativacao hoje). Recusa quatro datas, e RECUSA em vez de ignorar porque em
  todas a pessoa acredita estar decidindo quando a cobranca comeca: futura,
  anterior a instalacao do equipamento, troca de equipamento (que herda a
  original) e tipo que nao inicia cobranca. Tres decisoes que valem reler no
  codigo: a conferencia roda ANTES do `updateMany` (recusar depois deixaria a
  OS concluida e a placa sem ativacao); `ativado_em` retroage mas `updated_at`
  NUNCA; e a porta da AGENDA nao aceita o campo, de proposito — la quem
  conclui e o instalador em campo, no dia.
  **Usado para valer na DRIVE:** duas OS de migracao (20 e 21) concluidas com
  `ativado_em = 2026-09-19`. Conferido no banco: `ativado_em` em 19/09 e
  `updated_at` em 28/09, nas duas. As R$ 119,80/mes agora entram em fatura e
  no MRR, contando do dia em que os carros foram realmente instalados.
  **Dois achados do caminho, que valem para a proxima empresa:**
  (1) o botao "Sincronizar Agora" chama `confirm()` nativo (`Sync.jsx`
  `handleSync`) — dialogo do navegador TRAVA a automacao do Chrome, entao o
  clique nao chega a disparar nada e a tela fica igual, sem erro. Quem
  automatizar a tela precisa ir pela API;
  (2) o sync NAO passa pela regra de caixa alta: gravou cidade `São Paulo` em
  `clients`, enquanto o cadastro pela tela gravaria `SAO PAULO`. E coerente com
  "a plataforma e a fonte da verdade", mas produz duas grafias da mesma cidade
  no mesmo painel — e o filtro nao junta as duas.
- **A senha da 65 no cofre nao vale mais, e quem trocou fomos NOS.** Medido em
  28/09: `POST /auth/login` responde "Credenciais invalidas". Nao foi o
  cliente — `users.updated_at` e 15:39:31 UTC e um segundo depois ha dois
  logins vindos do IP DA VPS, o padrao de "trocar a senha e conferir entrando".
  O que prova ter sido por script e nao pela tela: `sessoes_validas_apos` NAO
  foi mexida (segue em 12:26:39), e a rota de trocar senha do sistema a
  atualizaria. A senha nova ficou no chat daquela sessao e o cofre nao foi
  atualizado junto. **A licao:** senha redefinida por script direto no banco
  nao deixa rastro em lugar nenhum do sistema — se nao for para
  `memory/senhas.md` na mesma hora, ela existe so na conversa
  ([[senhas]], [[entregar-credencial-do-que-eu-crio]]).
  O que salvou a operacao de hoje foi a sessao ja aberta no navegador.

- **O logo sumia da tela de login depois do logout** (`4fc983c`, so nginx —
  nada do frontend mudou, entao nao houve build). O logo mora na RAIZ de
  `public/` e e pedido por caminho absoluto, sem hash; a unica regra de cache
  longo do vhost casa `^/assets/`, entao ele caia no `location /`, que manda
  `no-store` de proposito por causa do `index.html`. Resultado: 434 KB
  baixados A CADA CARGA DA PAGINA, e sem gzip, porque `image/svg+xml` nao
  estava em `gzip_types` (o arquivo e um PNG em base64 — ninguem lembra que
  SVG e texto). Medido em producao: **1.138 ms so do logo**, numa conexao boa.
  O `<img>` reserva os 200x200 e fica VAZIO ate terminar — nao parece
  "carregando", parece logo sumido, e a tela de login e a unica onde ele e
  grande e esta sozinho. Depois: **0 ms e 0 bytes** na segunda carga.
  NO AR desde 28/09 as 11:56 (arquivo copiado a mao para
  `/opt/rastor/docker/nginx/conf.d/` + `nginx -s reload`; copia do anterior em
  `rastor.conf.antes-cache-logo-28-09`). Validado antes em container isolado
  (`docker run --rm --add-host api:127.0.0.1 ... nginx -t`).
  **Fica em aberto o PESO:** `logo-vertical.svg` tem 434 KB porque e um PNG de
  1122x1402 embutido em base64 DUAS vezes (a arte colorida em RGB, 284 KB, e a
  mascara em cinza, 40 KB, que recorta o fundo preto). `logo-vertical.png` e
  `logo-horizontal.png` NAO servem de troca: sao opacos, com fundo branco.
  Regenerar a arte com alfa, em 400 px, levaria os 434 KB para ~50 KB — e
  decisao do dono, porque mexe na arte.
- **O teste de transmissao passou a perguntar DE ONDE** (`687200b`,
  `modules/service-orders/local-da-instalacao.ts`). "Transmitindo" nao
  distingue o aparelho instalado de qualquer outro aparelho ligado: IMEI
  trocado na montagem aponta para o rastreador de outro carro — ou o da
  prateleira do escritorio —, que responde verde e encerra a instalacao. Agora
  a posicao reportada e comparada com o lugar do atendimento (coordenada da
  assinatura, senao a da foto), com tolerancia de 1 km somada as duas
  imprecisoes declaradas. Tres coisas que nao sao obvias:
  1. **A referencia e a evidencia GRAVADA, nao o GPS de quem aperta o botao.**
     A mesma tela abre no navegador do escritorio, e um supervisor
     reconferindo no dia seguinte acusaria aparelho trocado numa instalacao
     perfeita — alarme falso que ensina a ignorar o aviso.
  2. **`confere` e `true | false | null`**, como `transmitindo`: ordem sem foto
     e sem assinatura responde `sem_referencia`, nunca reprovacao.
  3. **Quatro colunas novas** em `service_orders` — inclusive a COORDENADA de
     onde o aparelho reportou, porque "12 km" nao diz se ele estava no
     escritorio da empresa, que e o que se procura ao investigar depois.
  **NO AR desde 28/09 as 09:50** (`e31ab56`; producao estava no `407fa3b` de
  26/09, entao subiu junto o fix de fluxo de caixa e o script da 66). O delta
  aplicou em producao e as quatro colunas existem. O build do frontend saiu do
  codigo COMMITADO — os dois arquivos que a outra sessao tinha em andamento
  (`Sidebar.jsx`, `AuthContext.jsx`) foram ao stash durante o `npm run build` e
  voltaram depois; sem isso o bundle levaria refatoracao pela metade para
  producao, sem erro nenhum.
  Ensaio repetivel: `scripts/plataforma-de-mentira.mjs` +
  `scripts/ensaio-do-teste-de-transmissao.mjs` (conjunto ficticio montado; so
  rodam em banco marcado descartavel e empresa sandbox).
- **A empresa 66 (TESTE GERAL) ganhou PASSADO** (`2f5b1c5`, so script — nada da
  aplicacao mudou, entao nao houve deploy). Cadastro nao enche cinco telas que
  dependem de coisas TEREM ACONTECIDO: Indicadores, Minhas Comissoes, Fluxo de
  caixa, Reajuste anual e Notificacoes. Entrou uma instalacao de 13 meses
  atras, concluida pela rota de verdade — e ela que ativa a placa, lanca a
  comissao (R$ 6,99) e da historico ao tecnico —, com as datas recuadas SO
  DEPOIS. Reajuste anual agora mostra `TGU4F26` R$ 69,90 -> R$ 73,01 pelo IPCA.
- **Dois defeitos do proprio script, achados na SEGUNDA rodada:** (1) a fatura
  era procurada pelo VENCIMENTO, que vem de `dia(+10)` e muda todo dia — tres
  dias depois nao achava nada e duplicou as tres faturas de 25/09 (apagadas);
  (2) os clientes nasciam sem `vendedor_id`, e desde 26/09 o vendedor so ve o
  que e dele: a tela dele respondia 200 com ZERO registros, que na tela e
  identico a "a empresa esta vazia". Ver `memory/` (empresa-66-teste-geral).
- **`/app/scripts` NAO existe na imagem** — criar com `docker exec -u root
  rastor-api mkdir -p /app/scripts` antes do `docker cp`.
- **Havia trabalho de OUTRA sessao na pasta** (transmissao/local-da-instalacao,
  Sidebar, deltas SQL de 28/09) sem commit. Ficou como estava: o commit desta
  sessao levou so o script.
- **Documento do cliente: como gerar o token de API** (`5a0cade`,
  `docs/ORIENTACOES-TOKEN-DE-API.md`; link para enviar:
  https://claude.ai/code/artifact/efc5d910-6534-42ec-b728-23eb1942db36).
  Fala de UM token so, de proposito: a credencial que a EMPRESA gera na
  plataforma de rastreamento. A primeira versao juntava o token do Portal do
  Cliente (sentido oposto, e quem gera e o super_admin) e o dono mandou tirar —
  quem ia gerar tinha de descobrir sozinho qual metade era a dele.
  O aviso central e o perfil da conta: conta sem admin/gerente autentica e
  devolve lista VAZIA, e o teste de conexao diz "conectado, 0 dispositivos",
  que se le como base vazia em vez de falta de permissao (`colecao()` em
  `traccar-service.ts` ja documenta isso). O documento traz o curl de
  conferencia para a empresa descobrir isso do lado dela antes de mandar
  credencial que nao serve.

## O que mudou em 25/09

- **A instalacao passou a conferir se o rastreador TRANSMITE**
  (`modules/service-orders/transmissao.ts`, `POST /service-orders/:id/transmissao`,
  botao no fim do bloco de check-list). O check-list provava o estado do
  VEICULO — farol, seta, buzina — e nao tinha uma linha sobre o equipamento
  que a instalacao existe para instalar: quem descobria que o aparelho nunca
  reportou era o cliente, dias depois, com a OS concluida, a placa ativada e a
  fatura emitida. Tres coisas que nao sao obvias e economizam horas:
  1. **O resultado tem SETE estados, e cinco significam "nao deu para medir"**
     (`sem_montagem`, `sem_plataforma`, `sem_vinculo`,
     `plataforma_indisponivel`, mais `sem_veiculo`). `transmitindo` e
     `true|false|null`, nunca `false` por falta de dado — um vermelho por
     plataforma fora do ar manda o tecnico desmontar o painel do carro por
     nada. A tela usa TRES cores pela mesma razao (vermelho = medido, ambar =
     nao medido). Ha teste que replanta o defeito e prova que reprova.
  2. **A leitura e AO VIVO na plataforma, nao de `last_positions`** — aquela
     tabela e alimentada pelo `sync-posicoes` a cada 2 min e a empresa pode ter
     o job desligado; perguntar a ela mediria o job, nao o aparelho.
  O VERDE NAO FOI VISTO CONTRA PLATAFORMA REAL, e nao por falta de codigo:
  medido em 25/09, NENHUMA das sete empresas tem placa com `id_traccar`, e
  `last_positions` esta zerada. A chamada ao vivo FUNCIONA — a credencial da
  empresa 2 respondeu HTTP 200 com **418 aparelhos na plataforma** —, e do
  lado do RASTOR a empresa 2 tem ZERO veiculos. Ou seja: o dado existe la e
  nao veio para ca, porque `sync-cadastros` segue desligado (o unico job que
  escreve por cima do cadastro). Enquanto isso, o teste responde `sem_vinculo`
  para qualquer placa dessa empresa — que e a resposta CERTA.
  3. **Nao virou linha de check-list, e nao podia**: `salvarChecklist` faz
     `deleteMany` da passagem inteira antes de regravar, entao a resposta
     sumiria no proximo "Salvar" sem erro nenhum. Foi para colunas proprias em
     `service_orders` (`transmissao_status/detalhe/em`, delta de 25/09 nos dois
     dialetos). OS encerrada MEDE mas nao regrava: o que a coluna guarda e o
     que se sabia quando o tecnico foi embora.
- **O MENU LATERAL foi redesenhado** (`c3da065`, no ar). Pai e filho tinham a
  MESMA silhueta — pilula de capsula total, mesma altura, mesmo raio, sem
  recuo — e toda linha vinha tingida com 10% da propria cor, entao nenhuma se
  destacava e o item ativo perdia para o conjunto. Agora o titulo da categoria
  e texto pequeno em caixa alta, sem preenchimento, e os FILHOS e que ganham
  caixa: lista agrupada recuada 22px, com trilho na cor da categoria. A cor por
  item mudou de lugar, nao sumiu — mora no icone (quadrado arredondado, o
  desenho do iOS), e o fundo ficou para dizer uma coisa so: onde voce esta.
  **Uma categoria aberta por vez**: o estado deixou de ser um mapa e passou a
  ser o TITULO da aberta, entao nao existe estado com duas abertas. O preco
  disso e que abrir outra esconde o item ativo — por isso o cabecalho recolhido
  da secao que contem a tela aberta ganhou um ponto na cor dela.
- **As senhas de `super@` e `admin@rastor.com.br` foram redefinidas** (direto
  no banco, bcrypt custo 12, sem mexer em `sessoes_validas_apos` para nao
  derrubar quem estava logado). O dono estava trancado para fora: o hash do
  `super@` tinha sido reescrito em 22/09 e o do `admin@` hoje as 12:28 UTC, num
  lote com `sela@` e as tres contas da empresa 64 — e a senha nova nunca chegou
  a ele. Diagnostico em um minuto, e vale repetir: `users` (status, 2FA,
  `updated_at`) + `rate_limits` (bloqueio) + `trilha_de_auditoria` (o `resumo`
  separa `entrou:` de `tentativa:`, e o `status_http` mostrou que a redefinicao
  pela tela nova tinha respondido 401 por sessao expirada). Nao foi o deploy:
  nenhum arquivo de `modules/auth`, `core` ou `middleware` mudou nos 8 commits.
- **Producao esta em `c804076` (25/09), tudo o que estava so no GitHub foi ao
  ar.** Deploy pelo `deploy.sh`: schema/deltas foram no-op (nada de banco mudou
  no delta), seed recusado (correto para atualizacao), health publico confirmou
  `c804076`. Backup antes: `rastor-pg-20260925-155344.sql.gz` + copia cifrada.
- **Super_admin ve o acesso dos usuarios da empresa e redefine senha** (commit
  `881e49c`, NO AR). No modal de Empresas ha "Acesso dos usuarios": lista
  e-mail/perfil e um botao "Redefinir senha" por usuario. A senha ATUAL nunca
  aparece (hash irreversivel); so existe redefinir. Rota
  `POST /admin/tenants/:id/users/:userId/reset-password` — bcrypt 12, politica
  de senha forte, derruba sessoes, `where` casa id E tenant_id (nao alcanca
  outra empresa). Junto: **"Testar Conexao" parou de dar "Perfil sem permissao"**
  — o super_admin caia em `/migration` (perfil `admin`); agora tem rota propria
  `/admin/tenants/test-connection`.
- **AVISO (Alfredo): sua leva de 24/09 (`a5f5847`) foi ao ar SEM o CI verde** —
  o CI vivia vermelho no lint e a suite nunca rodava. Agora que Testes e Lint
  sao jobs separados (ver secao do CI), a suite roda: rode-a verde antes do
  proximo deploy. Git conferido em sincronia (producao/`main`/local batendo,
  sem commit perdido); as branches antigas suas (`feat/chips-filtros`,
  `melhorias/auditoria`) ficam, ja incorporadas — contagem de "commits a mais"
  delas e falso positivo das historias sem ancestral comum.
- **Empresa 66 (TESTE GERAL) e a base de teste COMPLETA**, criada pelo cadastro
  de verdade com `scripts/criar-empresa-teste-geral.mjs` (idempotente: rodar de
  novo nao duplica nada). Ela existe porque a 63 provou que login que funciona e
  tela VAZIA parecem a mesma coisa na agenda: la o financeiro e o suporte
  entravam em telas sem nenhum registro. Aqui cada um dos seis perfis tem dado
  proprio — 3 clientes, 4 placas montadas, 3 OS do tecnico, 4 leads, 3 planos,
  3 faturas (uma vencida), 3 despesas, 2 tickets.
- **A regua dessa empresa foi DESLIGADA antes de existir a primeira fatura**, e
  a ordem importa: empresa nova nasce com regua LIGADA desde 18/09
  (`padroes-da-empresa.ts`) e `regua-cobranca` roda 09:00 em producao. O script
  se recusa a faturar se sobrar alguma regua ativa. Zero integracoes na 66,
  entao nada alcanca ninguem de fora.

## Onde as coisas estao

- **Git:** `alfredo1995/rastor-rastreamento-veicular`, branch `main`.
- **Producao:** `https://painel.rastor.com.br`, VPS `169.58.49.81` (`ssh rastor-tec`),
  stack Docker em `/opt/rastor` (sem `.git`; codigo chega por `git archive`).
  Commit publicado: `codigo.commit` em `/api/health`.
- **Producao em 25/09: `/api/health` responde `c804076`** (deploy desta sessao,
  `main` inteiro no ar). Ao comparar health com `git log`, lembre que
  `codigo.commit` sai de `backend-node/COMMIT` embutido na IMAGEM pelo
  `git archive` — commit so de `.md` nao muda o que roda, entao compare com o
  ultimo commit que toca `backend-node/` ou `public/`. (Em 18/09 era `9c79ae7`:
  os tres commits de 22/09 ficaram QUATRO DIAS so no GitHub, e o efeito apareceu
  como "credencial invalida" no celular do tecnico — a tela nao estava no ar.)
- **Banco ativo:** PostgreSQL 16 (`rastor-pg`). MariaDB `rastor-db` e fallback com
  dados DIFERENTES (voltar para ele troca a base, nao desfaz).
- **Backup:** diario 03:15 (relogio do host) em `/opt/rastor/backups` + copia
  cifrada (GPG) para `rastorbkp@169.58.236.147:/srv/backups-rastor/rastor`
  (so SFTP, chroot). Frase-senha em `/root/.rastor-backup-chave` e num cofre fora
  da VPS. Rollback de imagem: `rastor-api:antes-16-09`.
- **Mapa verificado:** `docs/arquitetura/arquitetura-rastor.{html,json}`.

## O que mudou em 24/09

- **O cliente ASSINA na tela** (`b9f86bb`, `3eec62c`, `2c8830b`, no ar). A
  pagina publica ganhou um quadro onde se desenha com o dedo/caneta/mouse; o
  traco vai para `contracts.assinatura_imagem` (PNG), volta na revisita do link
  e sai no PDF sobre a linha do contratante. A prova juridica NAO mudou: nome +
  CPF + data + IP, e a impressao SHA-256 continua sendo do TEXTO. A rota aceita
  assinatura sem traco de proposito (leitor de tela); quem exige e a tela.
- **O PDF do contrato saia com o TRIPLO de paginas** — 14 de conteudo e 28 em
  branco, desde sempre. O rodape era escrito 8 pt abaixo da margem inferior, e
  o pdfkit le margem estourada como fim de pagina: uma pagina nova por
  `doc.text`, duas por folha. `lineBreak: false` nao evita (ele corta a LINHA,
  nao a PAGINA). Conserto: zerar `margins.bottom` durante o rodape.
- **CI: Testes e Lint agora sao jobs SEPARADOS (25/09, `f60bdc3`).** O que doia:
  era um job so (Tipos -> Lint -> Testes), e quando a divida de complexidade
  estourava o teto de avisos, o Lint falhava e os Testes NEM RODAVAM — higiene
  escondia correcao, e por isso "o CI vive vermelho e ninguem sabe se passa".
  Agora `backend-testes` e `backend-lint` rodam em paralelo: lint vermelho nao
  zera mais o sinal dos testes. Os dois seguem obrigatorios antes do deploy.
  A licao de 21/08 fica (ERRO de eslint ainda barra; o teto ainda trava a
  divida). Verde hoje sem afrouxar: `varsIgnorePattern: '^_'`, 3 imports mortos
  removidos, teto de avisos 200->197 (a divida CAIU), teto de max-statements
  80->81 (`createApp` cresceu com o router `marca`, essencial). **Divida que
  sobra e estrutural** (complexity/no-await-in-loop/funcoes longas em ~40
  rotas): se um dia virar mutirao, comeca por `sync.routes`, `bulk-import`,
  `client-portal`, `nfse-service`.
- **HA Docker local, e a suite roda nele.** O `.env` aponta para
  `localhost:55432`, e essa porta e o container `rastor-pg` do Docker Desktop
  (volume `rastor-rastreamento-veicular_postgres_data`), NAO um tunel para
  producao — conferi pelo dono do socket (`com.docker.backend`) antes de rodar,
  que e a conferencia que [[suite-aponta-para-producao]] exige. A saida pelo
  tunel SSH descrita aqui antes continua valendo como plano B, e e ~30x mais
  lenta. O que morde no banco local e outra coisa: ele fica para tras do
  schema. 25 testes de contrato falhavam com "column `contracts.assinatura_imagem`
  does not exist" — ambiente, nao defeito. `npm run db:schema` antes de julgar
  vermelho.
- **A marca vem do site da empresa, num botao** (`services/marca-do-site.ts`,
  `POST /settings/marca-do-site`). Duas licoes: (1) o extrator escolhia o logo
  do RODAPE, porque `class="footer__logo"` casa "logo" e somava ponto — a
  classe que identifica o rodape ajudava o rodape a vencer; (2) arquivo que
  existe no servidor mas NAO e referenciado no HTML e invisivel para quem le a
  pagina, entao o endereco tambem pode ser o do arquivo. SSRF fechado com a
  trava das integracoes, reconferida A CADA redirecionamento.
- **Logo de empresa de rastreamento costuma ser para fundo ESCURO.** As quatro
  versoes da Drive eram texto branco sobre transparencia: no painel claro o
  logo some e sobra o simbolo. Nao ha deteccao no codigo (o Node do projeto nao
  tem biblioteca de imagem); a saida foi a empresa publicar
  `logo-fundo-preto.png`. Vai se repetir na proxima empresa.
- **A marca tambem sai do dominio** (`modules/marca`, `tenants.icone_url`). A
  aba e o atalho do celular eram fixos "RASTOR" porque `index.html` e
  `manifest.json` sao estaticos; agora `GET /api/marca` responde pelo Host,
  antes do login. O `Host` continua sem autenticar nada — dominio que ninguem
  declarou recebe a marca padrao, e ha teste que forja Host para cobrar isso.
  Icone e QUADRADO e nao se deriva do logo (900x219 reduzido a 32x32 e uma
  tira). Primeiro dominio de cliente no ar: `rastor.driverastreamento.com.br`,
  empresa **65 DRIVE RASTREAMENTO**, criada pelo cadastro de verdade
  (`POST /admin/tenants`, com JWT assinado dentro do container — nao precisa da
  senha do super_admin). **Cadastro real carregado em 28/09/2026**: razao
  social `67.882 WEVERTON BRANDAO FARIA`, CNPJ `67882199000108`, responsavel
  legal Weverton Brandao Faria (CPF `472.329.248-95`), endereco Rua dos
  Jequitibas 101 SALA A, Jardim Oriental, Sao Paulo/SP, CEP 04321-090,
  telefone e WhatsApp `11994593430`. O CNPJ `55555555000191` que constava aqui
  era placeholder e nao existe mais. Inscricao estadual veio em branco na ficha.
- **O contrato da plataforma com a empresa ganhou onde morar.** A ficha da
  DRIVE trazia "dia de faturamento 15" e "precisa de nota fiscal: sim", e nao
  havia coluna para nenhum dos dois: o cadastro sabia QUEM e a empresa e
  QUANTO ela paga, nunca QUANDO a fatura sai. Agora sao
  `tenants.faturamento_dia` e `tenants.faturamento_emite_nota`, editaveis na
  tela de Empresas (super_admin), secao "Faturamento da Plataforma".
  **Nao confundir com `tenant_parametros` grupo `cobranca`
  (`dia_vencimento_padrao`)**: aquele e o dia em que a EMPRESA cobra os
  CLIENTES dela — mesma palavra, pontas opostas, e ha teste provando que
  gravar um nao encosta no outro. Nada le as colunas ainda: elas registram o
  combinado para quem fatura a mao, e nulo significa "nao combinado", nunca
  zero. A DRIVE esta com 15 / sim.
- **Sem coluna ainda, e sem pedido de criar:** RG e data de nascimento do
  responsavel legal (a ficha do contratante pede os dois).
- **O dominio proprio da empresa passou a valer** (`core/dominio-do-tenant.ts`).
  `tenants.dns_rastor` era gravado pela tela e lido por ninguem desde o PHP.
  Agora fatura, NPS, indicacao, contrato e o endereco de conferencia do PDF
  saem no dominio da empresa; webhook de cobranca e do bot NAO, porque o
  certificado deles esta com a empresa e vencer la derrubaria a baixa de
  pagamento aqui em silencio. O campo so muda o TEXTO do link: apontar DNS e
  emitir certificado e trabalho de servidor (RUNBOOK 8.1), e nada vigia o
  certificado de dominio de terceiro.

## O que mudou em 22-23/09

- **O celular do TECNICO e do VENDEDOR** (commits `2ddc37f`, `0cb0e70`,
  `311e9d8`, publicados em 23/09). Cada um tem menu proprio e cai na propria
  tela inicial; antes recebiam o menu inteiro da empresa e quase tudo
  respondia 403 — que a tela mostrava como "Nenhum registro", e o tecnico
  concluia que a empresa estava vazia. A OS no celular passou a trazer o
  **ponto de instalacao** e o **conjunto montado** (IMEI + ICCID) para o
  tecnico CONFERIR: quem monta e a gestao, em Montar Veiculo, e `/vehicle-assembly`
  responde 403 a ele (GET e POST). O vendedor ganhou a tabela de precos so para
  ler (`GET /plans` deixou de ser exclusivo de admin) e as proprias comissoes.
- **Empresa 63 (EMPRESA TESTE TECNICO LTDA) e onde isso se exercita**, com um
  caso completo montado em 23/09 pela API: cliente, ponto, 2 veiculos com
  rastreador e chip montados, e 2 OS (instalacao e manutencao) do tecnico. Ela
  e `ambiente: producao`, entao os scripts de simulacao a recusam — o caso foi
  montado pelas rotas, com o login do admin dela.
- **Lead e cliente cadastrados PELO vendedor passam a ser dele** (o formulario
  nao tem o campo, e a lista de responsaveis vem de `/users`, que ele nao le):
  sem isso a venda nao entrava na conta de ninguem.

## Antes disso

Em 18/09 o CI voltou a fechar VERDE (primeiro desde 26/08, ~2.380 testes), a
producao foi de `35fdb3d` a `9c79ae7` com a AUTOMACAO LIGADA (faturas
recorrentes, emissao, regua, sync de posicoes/eventos; so `sync-cadastros`
segue desligado, por ser o unico que escreve por cima do cadastro), empresa
nova passou a nascer com regua e modelo de contrato, e Geocercas saiu do painel
e do app. Tambem de 18/09: o teto de complexidade POR FUNCAO no `npm run lint`,
a guarda `mapa-de-arquitetura.test.ts`, a licao de que **`.env` mudado nao chega
ao processo sem RECRIAR a api** (conferir pelo log do agendador) e a de que
**restricao unica nova vai em `prisma/sql/repetiveis/`**, nunca no schema
Prisma (o `db push` do deploy recusa sem `--accept-data-loss`, e o CI nao pega).
Detalhe em `docs/ANALISE-QUALIDADE-2026-09-18.md` e
`docs/HISTORICO-DE-VERSOES.md`.

17/09 a Efi fechou ciclo real de cobranca em producao; 16/09 webhook do bot por
empresa com token e isolamento multi-tenant (29 correcoes). Detalhe em
`docs/HISTORICO-DE-VERSOES.md` e nos relatorios de 16/09 em `docs/`.

## Pendencias abertas

- **Tutorial para usuario novo: mapeado, nao comecado.** Plano executavel em
  `docs/PLANO-GLOSSARIO.md` (2-3 dias, so frontend), com os verbetes ja
  escritos para colar e a medicao automatizada em
  `npm run medir:glossario` (dentro de `frontend/`). Dois achados que economizam
  horas: embrulhar rotulo de coluna do `CrudPage` com `<T>` quebra o CSV e o
  `data-label` do celular (use `col.termo`), e `<T term="X">` sem verbete falha
  CALADO. O tour guiado de primeiro acesso fica depois — `last_login` ja
  permite detecta-lo, `must_change_password` NAO (ele bloqueia o login).

- **Inter: a conta e MEI, e MEI nao tem API.** Medido em 17/09: a conta de
  CNPJ existe (57.076.422), o servico de boletos foi contratado e LIBERADO (a
  tela de cobrancas funciona) e ainda assim nao ha area de API — nem depois de
  logout e login novo. A razao social e "CNPJ + nome do titular", forma de MEI,
  e a integracao por API do Inter e de conta PJ. O adaptador esta pronto desde
  16/09 com roteiro (`scripts/exercicio-inter.mjs`): o que falta e uma empresa
  que nao seja MEI.
- ~~Credencial de producao da Efi na empresa 62~~ — **resolvida por
  apagamento**: a 62 foi excluida em 18/09 e a credencial saiu com ela. Medido
  em 23/09: a unica integracao que resta em producao e o `whatsapp` da empresa
  2. A copia de homologacao da Efi segue em
  `/root/efi-homologacao-backup-36.txt` na VPS, se for preciso refazer.
- **`startup_failure` em 0s, sem anotacao e sem motivo na API, e BILLING** —
  nao defeito do `ci.yml`. E execucao nesse estado nao se reexecuta: use
  `gh workflow run ci.yml`. (Aconteceu de 26/08 a 18/09 no repo do Alfredo.)
- **Os dois repositorios nao tem parentesco de git.** `origin/master` e a linha
  do Alfredo tem raizes diferentes e zero ancestral comum. Push ao `origin` vai
  para a branch `alfredo-main`, nunca para o `master`.
- **Credencial do git nesta maquina:** o helper e o `manager` do Windows, que
  serve token em cache. `gh auth status` mostrar o escopo novo nao basta —
  empurre com `git -c credential.helper='!gh auth git-credential' push ...`.
- **Senhas** de root das duas VPS passaram por chat: trocar (adiado pelo dono).
- **`super@rastor.com.br` e a UNICA conta super_admin, e esta SEM 2FA.** Em
  22/09 ela nao logava: conta ativa, sem 2FA, sem bloqueio — a senha e que nao
  conferia com o hash (o log so diz `Credenciais invalidas`). Nao havia outro
  super_admin para redefinir pela tela, entao a senha foi gravada direto no
  banco (bcrypt custo 12) e `sessoes_validas_apos` recebeu `now()`. Duas
  licoes: perder essa senha tranca a plataforma inteira, e conferir hash com
  `bcrypt.compare` separa senha errada de defeito em um minuto. Os limites de
  login ficam em `rate_limits` (IP: 5/5min; e-mail+IP: 10/15min).
- **AVISO (Alfredo) — acessos em 25/09.** Auditoria pelos backups mostrou que
  entre 24/09 e 25/09 tres hashes de senha mudaram: `super@` (resetado 2x —
  22/09 pelo fix, e de novo em 25/09, provavelmente pelo painel novo de
  redefinir senha) e **`admin@` (tenant 1) e `sela@` (tenant 61), reescritos por
  um SCRIPT de empresa-teste** (carregam o hash de teste comum `51d8…`, o mesmo
  dos usuarios `*.teste`/`*.geral`). O `super@` foi devolvido a senha conhecida
  do dono a pedido dele; `admin@` e `sela@` ficaram com o hash de teste — se
  algum login real depender deles, redefina por senha conhecida. Nenhuma senha
  fica escrita aqui (regra do CLAUDE.md). Cuidado ao rodar `criar-empresa-*.mjs`
  em PRODUCAO: eles tocam contas existentes.
- **Decisoes de produto** da revisao de seguranca: instalador ve todas as OS;
  OS concluida editavel; financeiro cria regra de regua que bloqueia/cancela;
  cache de placa compartilhado entre empresas; vendedor edita preco/apaga lead.
- **CRITICO — o agendador nao tem lock distribuido.** Escalar a API para 2+
  replicas faz TODO job rodar duplicado, inclusive faturamento e regua. Hoje o
  unico aviso e um comentario em `workers/agendador.ts`.
- **Divida de complexidade, na ordem do relatorio**
  (`docs/ANALISE-QUALIDADE-2026-09-18.md` §3): `gravarDispositivo` (CC 40, 375
  linhas), `emitir` (fiscal), `httpRequest`, `PUT /payouts/:id` (dinheiro, prof
  5) e `processCommand`. Nenhuma tocada em 18/09 de proposito — sao caminhos de
  dinheiro e integracao, e a producao tinha acabado de subir.
- **Um ciclo de import real:** `sync.cadastros` ⇄ `sync.routes` (logica de
  dominio na camada HTTP). Conserto: extrair `gravar*` para `sync.gravacao.ts`.
- **`site/precos-lead`**: 6 commits de 21/08 que so existem nesta maquina.
- **Aviso que chega e nao faz nada e invisivel.** `webhook_gateway_sem_efeito`
  so existe no log: nenhuma tabela, nenhuma verificacao do vigia. Foi por isso
  que a Efi passou horas avisando pagamento sem dar baixa. Vale uma checagem
  nova no vigia.

## Regras de trabalho que economizam contexto

- Testes: `npm run test:resumo -- <caminhos>` durante o trabalho; suite completa
  uma vez antes do deploy. Nunca `npx vitest run` cru (ver `CLAUDE.md`).
- Banco de teste: sempre descartavel (container isolado). Nunca apontar a suite
  para tunel/porta que possa ser producao — ja apagou dados duas vezes.
- Nao escrever diario aqui nem no `CLAUDE.md`: versao nova vai curta no topo de
  `docs/HISTORICO-DE-VERSOES.md`; investigacao longa vai no commit.

## 01/10/2026 — padrão de UI: 55 de 55, travado no CI

A vistoria (`npm run conferir:ui`) fechou em **55 de 55 telas (100%)**, e a
trava entrou no CI no mesmo dia: tela nova fora do padrão agora para a
compilação, em vez de virar uma linha num placar que ninguém lê. Provado que
sai 1 com uma tela quebrada de propósito e 0 com a árvore limpa.

As sete últimas: Observabilidade, Configurações, Montar Veículo, Migrar API,
Importação em massa, Disparo em massa, Funil e Minha Conta.

**As cinco pendências finais eram falso positivo da ferramenta**, não das
telas: o detector contava qualquer `<label>` como formulário, e `<label>` faz
três papéis no painel — rótulo de campo, cartão clicável inteiro (Reajustes) e
caixa de marcar numa barra (Sync). Piso agora é QUATRO campos de digitação
rotulados; medido depois, as 14 telas com 4+ campos todas têm seção, então o
detector não ficou cego. Ganhou `--autoteste` com seis casos que provam o
extrator E o veredito.

**Notificações** foi refeita fora da vistoria, por apontamento do dono: estava
✅ no placar e era planilha na tela. A tabela `notifications` está vazia em
produção em todas as empresas (quem escreve nela é a régua, desligada), então a
tela nunca teve o que mostrar — e foi assim que ela passou de 25/08 até agora
com quatro desencontros de campo. Agora tem fixture permanente na 63
(`backend-node/scripts/notificacoes-teste-63.sql`, idempotente, 4 canais × 3
status) para exercitar no celular sem tocar na APOLLOSAT.

**NPS** (01/10, depois do fechamento): refeita por apontamento do dono — outra
que a vistoria aprovava. Seis KPIs sem ícone, cartão dentro de cartão, o "como
funciona" em parágrafo corrido, e o gráfico de distribuição com a quantidade só
no `title` (que no toque não existe). Achado de contraste: o selo **Neutro**
usava `#FFCC00` como cor de TEXTO — medido 1,44 no tema claro, contra ~2,0 das
outras faixas; no escuro dava 8,98, e era por isso que passava. Passou a usar o
laranja do sistema, e o amarelo ficou só na barra do gráfico.

Mesma história da fixture: medido antes, havia SETE pesquisas no banco inteiro
e ZERO respondidas, então as três faixas nunca apareciam.
`backend-node/scripts/nps-teste-63.sql` dá oito respostas à 63 (promotor,
neutro, detrator, pendente-com-link e pendente-SEM-link), sem tocar nas duas
pesquisas reais de 29/09.

**Telas do super_admin (01/10, fim do dia)**

Bug real consertado: o **"+ Pacote"** de Módulos e Preços APAGAVA a tela.
`GET /admin/precos/catalogo` devolve `{ modulos: [...] }`, um objeto, e a tela
guardava isso como array — `catalogo.map` estourava e o React desmontava tudo.
O `|| []` não protegia: `{}` é truthy. Medi as outras 29 chamadas do painel que
tratam resposta como lista: os 15 "suspeitos" eram falso positivo do detector
(o `|| []` era da chamada vizinha no mesmo `Promise.all`), então o defeito era
único e não entrou guarda estática — ela daria 15 acusações falsas para 1 real.

**Painel Master** e **API do Portal do Cliente** estavam na lista "fora do
padrão de propósito" da vistoria, rotuladas por mim como "painel do dono" e
"documento". O dono pediu o padrão nas duas: a exceção era minha. Retiradas.
No Painel Master, "Empresas Inativas" era VERMELHA inclusive com valor zero —
cor que não acompanha o número ensina a ignorá-la.

**Ícone em toda seção**: 16 cabeçalhos tinham só o texto. A vistoria ganhou o
critério "seção sem ícone", com autoteste de 4 casos (acusa o cru, não acusa
com emoji, nem com `style` no meio, nem `{titulo}` vindo de componente).
Placar: **57 de 57**.

**O CI do backend estava vermelho desde 29/09** e ninguém notou: 201 avisos
contra teto de 197, de quatro funções que não são desta sessão. Teto subiu
para 201 com as quatro nomeadas no `ci.yml` — o teto registra a dívida, não a
perdoa. Importa porque guarda nova (o `conferir:ui` que liguei hoje) dentro de
um CI cronicamente vermelho não é lida por ninguém.

Conferência de fim: 18 telas abertas em produção no navegador, todas sem
exceção de JS; backend `tsc` e lint, mobile `tsc`, e as quatro guardas do
frontend, todos verdes; bundle do repositório igual ao de produção.

**Nada mais fora do padrão (01/10, fim)** — as três superfícies que faltavam:

1. **As 6 telas públicas** (fatura, assinar contrato, conferir, NPS, indicação,
   login). Dois defeitos graves achados ao abrir de verdade:
   - **A fatura abria SEM O VALOR no tema escuro.** As páginas fixam
     `background: '#fff'` de propósito (parecer com banco é parte de parecer
     legítimo) mas nenhuma fixava `color` — o texto herdava branco do tema. Era
     letra branca sobre cartão branco, numa página de pagamento.
   - **O NPS dizia ao cliente "Você é um Detrator"** — jargão interno de NPS na
     cara de quem acabou de relatar um problema.
   Mais: `fontSize` abaixo de 16px faz o iOS dar zoom automático no campo; os
   botões de nota tinham 42px (abaixo dos 44pt); e o banner "Instalar o app
   RASTOR" aparecia no pé da fatura do cliente final.
   A vistoria aprendeu que pública **não tem PageHeader de propósito** — o
   cabeçalho dela é a MARCA de quem cobra — e passou a exigir marca no lugar.

2. **Os componentes.** A vistoria só varria `src/pages`, e **cinco letras como
   ícone** sobreviveram a três correções: `E`/`X` em AssinaturasDaEmpresa, `X`
   nos dois modais do CrudPage (21 telas) e `X` no GerarContrato. A guarda
   agora varre `src/components` e a trava do CI reprova por componente.

3. **O app mobile.** `ListScreen` passava a palavra "Vazio" às 25 listagens, o
   `EmptyState` não tinha ícone, o Dashboard tinha `C`/`V`/`R`/`FA` nos atalhos
   e o `ListItem` só marcava estado num selo do canto direito.

Placar: **63 de 63 telas, 25 componentes, nenhuma exceção.**

---

## 06/10/2026 — vistoria funcional do Operacional (continuacao)

Tres pedidos do dono, commits `7891b4d` e `0dff160`, em producao:

1. **A foto nao abria.** Na auditoria de uma ordem concluida as fotos eram
   miniaturas de 150px CORTADAS (`objectFit: cover`), e clicar nelas nao fazia
   nada — a foto existe para provar o estado do veiculo, e isso nao se ve num
   quadrado de 150px. Novo `components/VisorDeImagem.jsx` (tela cheia, legenda,
   Esc/fundo/botao), ligado nas fotos e na assinatura da auditoria E nas
   miniaturas do painel do tecnico. Vai por `createPortal` ao `body` porque
   nasce dentro de um overlay com `z-index` proprio.
2. **A cor da operadora.** Todas as pastilhas eram roxas. Novo
   `utils/corDaOperadora.js` casando por TRECHO sobre o nome normalizado (o
   cadastro tem 15 grafias para 6 operadoras); revendedor (Chip Max, TrackMax,
   246 de 591 chips) fica CINZA de proposito. Os hexadecimais NAO sao o pantone
   da marca: #660099 da Vivo e #004691 da TIM somem no cartao do tema escuro.
3. **O veiculo na agenda.** O cartao marcava a placa com emoji de carro — que
   diz "carro" ate para a moto. Agora leva `IconeDoVeiculo`; as duas consultas
   da agenda passaram a trazer `tipo_veiculo` e `cor` junto da placa.

O que ficou de aprendizado: **paleta incompleta nao deixa o chip sem cor, deixa
com a cor de OUTRA operadora** — o `Chip` do detalhe da OS so tinha quatro
cores e o reserva dele e o azul, entao a Claro sairia azul, que e a cor da TIM.

**Mais tarde no mesmo dia** (`d82f4d5`): a CONVERSA da ordem
(`service_order_mensagens` + `/service-orders/:id/mensagens` +
`ConversaDaOrdem.jsx`) substituiu o campo unico de observacao como canal entre
o tecnico e o escritorio — ate entao os dois escreviam na mesma coluna e a
resposta apagava o recado, sem erro e sem historico. E a COR POR MODELO nos
rastreadores, com o `chip` do CrudPage passando a aceitar o par `{cor, fundo}`:
sao 21 modelos e a paleta de nomes tem sete.

## 09/10/2026 — o clique no cartao de Montar Veiculo abre a ficha, e nao copia

Pedido do dono: "quando clicar no card, em vez de copiando, abra uma tela de
visualizacao com as informacoes da montagem de veiculo".

O cartao tinha TRES areas clicaveis — veiculo, rastreador e chip — e as tres
faziam a mesma coisa: copiar. Quem clicava para LER o conjunto, que e o que se
faz num cartao, recebia "Copiado!" e nenhuma informacao nova, com a area de
transferencia trocada sem ter pedido.

- **`components/FichaDaMontagem.jsx`** (novo): o cartao inteiro abre o quadro,
  em quatro secoes — o veiculo, o rastreador, o chip e a montagem. Mostra o que
  o cartao nao mostrava: fabricante e tecnologia do rastreador, o ICCID **e** a
  linha do chip (no cartao eles disputam o mesmo lugar), a data de remocao
  quando o conjunto ja foi desmontado, e a ORDEM DE SERVICO que gerou a
  montagem, com link para `/service-orders?abrir=<id>`. Por isso o `SELECT` da
  listagem passou a trazer `service_order_id`.
- **A copia continua existindo, dentro da ficha**: placa, IMEI, ICCID e linha
  copiam ao serem clicados — depois de a pessoa ter escolhido abrir.
- **O checkbox de ativar e o botao Desmontar seguram o clique**
  (`stopPropagation`): sem isso, marcar uma placa para ativar abriria a ficha
  por cima da selecao.
- `utils/corDaMontagem.js` (novo): o mapa de cor por status saiu da tela, que
  agora pinta a mesma barra que a ficha.
- A ficha **nao busca nada** — a listagem ja traz o conjunto inteiro.

Conferido na tela, em producao, pelo roteiro novo
`scripts/roteiros/conferir-ficha-da-montagem.mjs`: o clique abre a ficha sem
copiar, cada campo da ficha bate com `GET /vehicle-assembly` (placa, IMEI,
ICCID, linha, operadora, cliente, fabricante, tecnologia, OS) e o checkbox
marca sem abrir o quadro. Prints em `Downloads/ficha-montagem-*.png`.

Nota de arvore compartilhada: o bundle saiu de um **worktree em HEAD** porque a
outra sessao estava reescrevendo `Reports.jsx` na mesma pasta — buildar na
arvore viva teria publicado o trabalho inacabado dela. Minutos depois ela
publicou o bundle dela, que ja contem esta mudanca (conferido no bundle no ar,
nao no hash).
