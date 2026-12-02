# Plano: o glossario como camada de ensino do painel

> Levantado em 23/09/2026 contra o codigo em `311e9d8`. Os numeros deste
> arquivo NAO precisam ser conferidos a mao: rode `npm run medir:glossario` no
> `frontend/` (ou `node frontend/scripts/medir-glossario.mjs`) e ele responde
> com a medicao de agora, inclusive a fila de trabalho. **Quando este arquivo
> discordar do script, quem esta certo e o script.**
>
> Artefato com a mesma analise em formato de apresentacao:
> https://claude.ai/code/artifact/91d5deda-8c22-4ded-a5fd-cb37f7103078
> (o plano completo, para executar, e este arquivo).

## O que se quer

Um usuario novo abre uma tela do RASTOR e encontra palavras que parecem
comuns e nao sao: "baixa", "competencia", "regua", "ativacao", "fechamento".
Ele nao sabe que nao sabe — e e por isso que erra.

O painel **ja tem** o mecanismo que resolve isso: `src/utils/glossary.js`
(dicionario) + `src/components/Term.jsx` (o balao que abre no hover e no
toque). Este plano nao constroi nada novo: ele termina o que existe.

Custo total estimado: **2 a 3 dias**, sem tocar em banco, API, nginx ou
deploy — frontend entra no ar ao extrair o build.

## Estado em 23/09/2026

| medida | valor |
|---|---|
| verbetes no dicionario | 42 (+12 apelidos) |
| telas que de fato mostram um verbete | **5 de 63** |
| telas sem subtitulo no cabecalho | **43** |
| arquivos com estado vazio que orienta | 9 |
| `<T term="...">` apontando para verbete inexistente | 0 |

Os 42 verbetes sao quase todos de INDICADOR (MRR, churn, LTV, NPS, CAC): eles
nasceram junto das telas de diretoria. O vocabulario que trava o usuario novo
e o da OPERACAO, e nenhuma das dez palavras mais frequentes das telas esta no
dicionario.

### A fila de trabalho (jargao por tela, medido)

```
  91  Cobrancas.jsx        49  ServiceOrders.jsx     24  Reajustes.jsx
  55  Dunning.jsx          29  Sms.jsx               21  Fechamentos.jsx
  41  ApiDocs.jsx          26  Clients.jsx           17  Invoices.jsx
```

E por termo: gateway 103x · regua 57x · comissao 57x · baixa 49x · boleto 45x ·
ativacao 38x · inadimplencia 31x · fechamento/payout 31x · multa e juros 26x ·
periodicidade 23x · montagem 20x · reajuste e IPCA 15x · segunda via 11x ·
competencia 10x.

---

## Etapa 1 — Escrever os verbetes da operacao (meio dia)

Arquivo: `frontend/src/utils/glossary.js`, seguindo os grupos que ja existem.

**O padrao de escrita**, que os verbetes atuais ja seguem: *o que e*, depois *o
que o sistema faz com isso*, em uma ou duas frases. Quando o termo tem uma
armadilha conhecida, a armadilha entra na definicao — e ali que ela e lida.

Texto pronto para colar (revisar com quem conhece a operacao antes):

```js
  // === Cobranca (operacao) ===
  COMPETENCIA: 'O mes a que a mensalidade se refere, que não é o mês do vencimento. A fatura de setembro pode vencer em outubro — e é pela competência que o sistema evita gerar a mesma fatura duas vezes.',
  BAIXA:       'Registrar que a fatura foi paga. Vem automática quando o gateway avisa o pagamento, ou é feita à mão — e, à mão, o sistema exige o motivo, que fica no histórico.',
  GATEWAY:     'A empresa que emite o boleto e o PIX e avisa quando o cliente paga (Asaas, Efi, Cora, Banco Inter, Mercado Pago). Cada empresa do sistema configura o seu.',
  REGUA:       'Régua de cobrança: sequência automática de lembretes, avisos e bloqueios em torno do vencimento. Ela age sozinha e fala com o cliente por WhatsApp e e-mail.',
  INADIMPLENCIA: 'Fatura vencida e não paga. É o que a régua persegue, e o que tira a placa de ativa quando a regra da empresa manda bloquear.',
  SEGUNDA_VIA: 'Novo documento de pagamento para uma fatura que já existe — mesma dívida, novo boleto ou PIX. Não cobra duas vezes.',
  MULTA:       'Percentual acrescido à fatura paga em atraso. Configurado por empresa, em Configurações.',
  JUROS:       'Percentual por dia de atraso, somado à multa. Configurado por empresa, em Configurações.',
  PERIODICIDADE: 'De quanto em quanto tempo a fatura nasce para aquele contrato: mensal, trimestral, anual. Escolher errado gera cobrança a mais ou a menos.',
  RECORRENTE:  'Fatura que o sistema gera sozinho a cada período, a partir do contrato — sem ninguém abrir a tela.',
  CONCILIACAO: 'Conferir o que o gateway diz ter recebido contra o que o sistema registrou como pago, e resolver a diferença.',
  CARENCIA:    'Dias entre a ativação e a primeira cobrança. Serve para instalação feita no fim do mês não virar fatura cheia no dia seguinte.',
  NFSE:        'Nota fiscal de serviço eletrônica, emitida à prefeitura. Depende de cadastro fiscal próprio da empresa.',

  // === Contrato e cliente ===
  ATIVACAO:    'O momento em que a placa passa a ser cobrada. Antes dela o veículo existe no cadastro, mas não gera fatura nem entra na receita do mês.',
  REAJUSTE:    'Correção do valor do contrato por um índice (IPCA) na data de aniversário. Muda o que o cliente paga daí em diante.',
  IPCA:        'Índice oficial de inflação do IBGE, buscado automaticamente pelo sistema e usado para reajustar contratos.',
  PORTAL_DO_CLIENTE: 'Área que o cliente final acessa com o documento dele, sem senha, para ver faturas e pegar a segunda via.',
  INDICACAO:   'Cliente que veio recomendado por outro. O sistema guarda quem indicou, para reconhecer ou premiar depois.',
  COMODATO:    'O rastreador continua sendo da empresa e fica emprestado ao cliente enquanto durar o contrato. Na retirada, volta para o estoque.',

  // === Campo e estoque ===
  MONTAGEM:    'O vínculo entre rastreador, chip e placa. Quem monta é a gestão, em Montar Veículo; o técnico recebe o conjunto pronto e confere IMEI e ICCID contra o aparelho.',
  PONTO_DE_INSTALACAO: 'Oficina ou parceiro onde o serviço é feito. O cadastro guarda quanto a empresa paga a esse ponto por instalação.',
  GEOCERCA:    'Área desenhada no mapa que dispara alerta quando o veículo entra ou sai. Ela vive na plataforma de rastreamento, não aqui.',
  MODO_MANUAL: 'Empresa sem plataforma de rastreamento ligada: o RASTOR cuida do negócio (clientes, contratos, faturas) e nenhum comando chega a aparelho nenhum.',

  // === Comissao e fechamento ===
  COMISSAO:    'O que o vendedor ganha por uma venda. Nasce na ATIVAÇÃO da placa, não no cadastro do cliente — por isso ela demora a aparecer.',
  FECHAMENTO:  'O acerto do período com um instalador ou vendedor: soma o que ele tem a receber e registra o pagamento.',
  PAYOUT:      'O mesmo que fechamento, na parte do sistema que fala inglês. Cuidado: Comissões paga pela outra porta — pagar nos dois lugares paga duas vezes.',
  META_MENSAL: 'Quanto se espera que aquele vendedor feche no mês. Serve de régua no resumo dele, e não trava nada.',
```

**Apelidos** (mesma secao `ALIASES` do arquivo) para as variantes acentuadas e
as formas que aparecem na tela — sem eles, a busca nao acha:

```js
  'COMPETÊNCIA': 'COMPETENCIA',
  'RÉGUA': 'REGUA',
  'RÉGUA DE COBRANÇA': 'REGUA',
  'ATIVAÇÃO': 'ATIVACAO',
  'INADIMPLÊNCIA': 'INADIMPLENCIA',
  'SEGUNDA VIA': 'SEGUNDA_VIA',
  'CONCILIAÇÃO': 'CONCILIACAO',
  'CARÊNCIA': 'CARENCIA',
  'NFS-E': 'NFSE',
  'COMISSÃO': 'COMISSAO',
  'INDICAÇÃO': 'INDICACAO',
  'PONTO DE INSTALAÇÃO': 'PONTO_DE_INSTALACAO',
  'GEOCERCA': 'GEOCERCA',
  'META MENSAL': 'META_MENSAL',
```

> **Melhor ainda:** fazer `lookup()` normalizar acento (`.normalize('NFD')` +
> remocao de diacriticos, como `tipo-de-servico.catalogo.ts` ja faz no
> backend) e apagar metade dos apelidos. Fica a escolha de quem executar.

### O que NAO entra, de proposito

CPF, CNPJ, CEP, SMS e PIX aparecem bastante nas telas e nao entram. Explicar o
que todo brasileiro ja sabe transforma o sublinhado pontilhado em ruido — e,
quando tudo esta sublinhado, ninguem toca em nada.

---

## Etapa 2 — Ensinar o `CrudPage` a explicar coluna (2 a 3 horas)

**Esta etapa vem ANTES de espalhar**, por dois motivos: destrava 20 telas de
uma vez (as que sao geradas por `CrudPage`), e o jeito intuitivo de fazer
quebra duas coisas em silencio.

O caminho errado e embrulhar o rotulo: `label: <T term="...">Competência</T>`.
Isso estraga:

1. **O CSV.** A exportacao monta o cabecalho com `rotulo: c.label ?? c.key`
   (`CrudPage.jsx:642`). Com um elemento no lugar do texto, a planilha sai com
   cabecalho invalido.
2. **A tabela no celular.** O rotulo tambem vai para `data-label={col.label}`
   (`CrudPage.jsx:828`), e o CSS usa esse atributo para escrever o nome do
   campo ao lado do valor no cartao. Um elemento vira `[object Object]` em cada
   linha — no aparelho do tecnico, que e onde o painel mais se usa.

A correcao mantem o rotulo como texto em todos os caminhos:

```diff
- <th key={col.key} data-label={col.label}>{col.label}</th>
+ <th key={col.key} data-label={col.label}>
+   {col.termo ? <T term={col.termo}>{col.label}</T> : col.label}
+ </th>
```

E a coluna passa a declarar o termo separadamente:

```js
{ key: 'competencia', label: 'Competência', termo: 'COMPETENCIA' }
```

---

## Etapa 3 — Marcar os termos, tela por tela (1 a 2 dias)

Na ordem da fila medida (Cobrancas, Dunning, ServiceOrders, Clients,
Comissoes, Reajustes, Fechamentos, Invoices, VehicleAssembly).

**Regra de dosagem:** a PRIMEIRA aparicao do termo na tela leva o sublinhado;
as demais, nao. Repetir o marcador na mesma tela cansa e anula o efeito.

---

## Etapa 4 — Subtitulo e estado vazio (meio dia)

O balao explica UMA PALAVRA; o subtitulo explica A TELA. Sao 43 telas sem ele
(`npm run medir:glossario -- --paginas`, no `frontend/`, lista quais).

**Nem todas as 43 precisam.** Seis sao telas publicas, sem o cabecalho interno:
`Login`, `AssinarContrato`, `ConferirContrato`, `FaturaPublica`, `NpsRespond` e
`ReferralLanding` — la o que orienta e o proprio texto da pagina, escrito para
quem nao e usuario do sistema. **O alvo real sao 37 telas internas.**

E os estados vazios deixam de dizer "Nenhum registro" para dizer o proximo
passo — *"Cadastre um plano antes: é dele que sai o preço da mensalidade"* —,
que e o momento em que a pessoa esta parada, olhando, disposta a ler.

---

## Etapa 5 — A guarda, para nao envelhecer (2 horas)

Sem isto, o glossario volta em seis meses ao estado de hoje. Um teste de
frontend que reprova:

1. `<T term="X">` apontando para termo que nao existe no dicionario. **Hoje
   isso falha calado**: `lookup()` devolve `null` e o componente renderiza o
   texto sem explicacao nenhuma — ninguem ve o defeito na tela.
2. Verbete escrito e nunca usado em tela nenhuma (dicionario que so cresce).
3. Tela nova sem `subtitle`.

O script `frontend/scripts/medir-glossario.mjs` ja responde (1) e (3); vira
teste quem transformar a saida em asserção.

### Armadilha ja encontrada

`src/pages/Reports.jsx` **importa `T` e nunca usa**. O lint nao pega: a regra
e `'no-unused-vars': ['error', { varsIgnorePattern: '^[A-Z_]' }]`, e qualquer
nome iniciado por maiuscula — todo componente React — fica isento. Ou seja: a
ferramenta que pegaria isso esta configurada para ignorar exatamente esse caso.

---

## Check-list de execucao

- [ ] Etapa 1 — ~28 verbetes novos + apelidos (ou `lookup()` sem acento)
- [ ] Etapa 1b — revisao do texto por quem conhece a operacao
- [ ] Etapa 2 — `col.termo` no `CrudPage`, sem tocar em `data-label` nem no CSV
- [ ] Etapa 3 — telas na ordem da fila (Cobrancas primeiro)
- [ ] Etapa 4 — 43 subtitulos + estados vazios que dizem o proximo passo
- [ ] Etapa 5 — guarda automatica + `Reports.jsx` (import morto)
- [ ] `npm run lint` e `npm run build` no `frontend/`
- [ ] Deploy: `git archive` + `deploy/vps/deploy.sh` (ver `deploy/vps/RUNBOOK.md`)

## Midia animada (video MP4, GIF) — TESTADO no servidor em 23/09/2026

Pergunta do dono: da para fazer tutorial em video, GIF ou algo animado? **Da,
e sem mudar nada de infraestrutura** — desde que a midia seja servida pela
PROPRIA origem do painel. Isto nao e deducao: foi exercitado em producao,
colocando dois arquivos em `/app/storage/uploads/teste-midia/` (volume
`rastor_uploads`) e pedindo pelo endereco publico. Resultado:

| pergunta | medido |
|---|---|
| nginx serve `.mp4` com o tipo certo? | sim — `Content-Type: video/mp4` |
| `.gif` e `.webm`? | sim — `image/gif`, `video/webm` estao no `mime.types` |
| da para arrastar a barra do video (seek)? | sim — pedido de faixa devolveu **206** com exatamente os bytes pedidos |
| a CSP deixa tocar? | sim — `media-src 'self'` cobre a propria origem; `img-src 'self'` cobre GIF/WebP |
| precisa de login para baixar? | **nao — respondeu 200 sem token nenhum** |

Os arquivos de teste foram removidos ao fim (`404` conferido).

### As quatro consequencias praticas

1. **`/uploads/` e publico.** Quem tiver o endereco baixa o arquivo sem
   sessao. Logo: **nunca gravar tela com dado de cliente real** — nome, CPF,
   placa, telefone. Grave na empresa 63, que existe para isso e nao tem
   ninguem real dentro ([[nunca-testar-com-cliente-real]] no memory).
2. **O volume nao entra no backup.** `scripts/backup-banco.sh` so copia o
   banco; nenhum script do host toca em `rastor_uploads`. Video gravado la
   some se o servidor for refeito. Antes de produzir midia: incluir o volume
   na rotina, ou aceitar ter de reenviar.
3. **MP4 sim, GIF quase nunca.** O mesmo trecho de tela de 60 segundos dá algo
   como 2 a 5 MB em MP4 (H.264) e 15 a 40 MB em GIF, porque GIF nao comprime
   movimento — e o tecnico abre isso no 4G da oficina. GIF so vale para um
   detalhe de 3 a 5 segundos, sem som, tipo "onde fica este botao".
4. **`preload="none"`** no `<video>`, sempre. Sem isso o navegador comeca a
   baixar o video quando a tela abre, mesmo que ninguem clique em tocar.

### Onde a midia deve morar

- **`/uploads/tutoriais/`** (volume, entregue por `docker cp`): fora do git,
  servido direto pelo nginx, cache de 1h. **Recomendado** — com nome de
  arquivo versionado (`ativar-placa-v2.mp4`) para trocar sem esperar cache.
- **`public/`**: NAO. A pasta e versionada no git; um video de 20 MB fica no
  historico para sempre, em todo clone.
- **YouTube, Vimeo, Loom**: bloqueado. A CSP tem `frame-src 'none'`, e afrouxar
  isso mexe na protecao do token da sessao, que vive no `localStorage`.

### Animacao sem arquivo nenhum

Para o caso de "mostrar o caminho do clique", ha uma saida mais barata que
video e que nao tem nenhuma das quatro consequencias acima: **animar em CSS ou
SVG dentro do proprio painel** — o halo piscando sobre o botao certo, a seta
que desliza do menu ate o campo. Nao tem arquivo, nao tem download, nao
envelhece por resolucao de tela e funciona no 4G. E o que o tour guiado de
primeiro acesso usaria.

**Lembrete que vale mais que todos os anteriores:** video envelhece sozinho.
Cada tela que muda invalida o trecho gravado, e ninguem regrava — e ai o
tutorial ensina, com confianca, um caminho que nao existe mais. Por isso ele
fica por ultimo no plano, e so para o que muda pouco (o fluxo do negocio),
nunca para "onde fica o botao".

## O que este plano NAO resolve

- **A ordem entre as telas.** O glossario ensina o que cada coisa e; nao ensina
  que plano vem antes de cliente, e ativacao antes de cobranca. Isso e o tour
  guiado de primeiro acesso — 4 a 6 dias, e fica mais barato DEPOIS desta
  etapa, porque o texto ja estara escrito. O `last_login` ja permite detectar o
  primeiro acesso sem mudanca de banco; `must_change_password` **nao** serve
  para isso (hoje ele bloqueia o login).
- **O aplicativo do celular** (`mobile/`, React Native) nao tem este
  componente. O painel aberto no navegador do celular, que e como o tecnico
  usa hoje, recebe tudo isto.
- **Quem nao toca em nada.** Tooltip e opcional por natureza; para esse usuario
  quem trabalha e o subtitulo e o estado vazio — por isso a etapa 4 nao e
  acessorio.
