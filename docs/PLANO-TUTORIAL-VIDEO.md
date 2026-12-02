# Plano: tutorial em video por modulo, com assistir ou pular

> Mapeado em 23/09/2026 contra o codigo em `311e9d8`. O que esta escrito aqui
> como "testado" foi exercitado em PRODUCAO, nao deduzido — ver a secao
> "Servir video: o que foi medido".
>
> Apresentacao da mesma analise:
> https://claude.ai/code/artifact/9e468a07-9f02-496c-9048-b9fb603ef9f1
> Complementar (texto, glossario, o piso barato): `docs/PLANO-GLOSSARIO.md`.

## O que se quer

Um botao **"▷ Tutorial"** no cabecalho de cada modulo, abrindo um video curto
que a pessoa **assiste, pula, ou dispensa para sempre**. Tutorial por modulo,
nao por tela.

Minimo que ja serve: player + os 6 videos do nucleo, **~3 dias**.

## Tres peças ja existem — nao inventar layout

| peça | onde | o que falta |
|---|---|---|
| lugar do botao | `PageHeader.jsx` ja aceita `right` (nó à direita) | nada |
| folha modal com fundo escurecido | `ios-modal`, `ios-modal-overlay` (+ `--acima` para empilhar) | nada |
| preferencia salva no navegador | precedente: `rastor.dashboard.widgets`, `rastor.sidebar.expanded` | a chave nova |
| player | — | componente novo, `<video>` nativo |

## Servir video: o que foi medido (23/09/2026, em producao)

Dois arquivos foram colocados em `/app/storage/uploads/teste-midia/` (volume
`rastor_uploads`) e pedidos pelo endereco publico. Removidos ao fim (404
conferido).

| pergunta | resultado |
|---|---|
| `.mp4` sai com o tipo certo? | **sim** — `Content-Type: video/mp4` (`webm`, `gif`, `webp` tambem estao no `mime.types`) |
| arrastar a barra do video funciona? | **sim** — pedido de faixa devolveu **206** com exatamente os bytes pedidos |
| a CSP deixa tocar? | **sim** — `media-src 'self'`; o arquivo vem da propria origem |
| precisa de login para baixar? | **NAO — 200 sem token** |
| YouTube / Vimeo / Loom? | **bloqueado** — `frame-src 'none'`, e afrouxar mexe na protecao do token |

**Consequencia que manda no roteiro:** `/uploads/` e publico. Gravacao de tela
com dado de cliente real fica exposta a quem tiver a URL. **Gravar sempre na
empresa 63**, que existe para isso (ver `CLAUDE.md`).

**Consequencia operacional:** o volume **nao entra no backup** — o
`scripts/backup-banco.sh` so copia o banco. Antes de produzir midia, incluir
`rastor_uploads` na rotina, ou aceitar ter de reenviar.

## O catalogo: 15 videos, nao 75

O menu tem 75 entradas. Gravar uma por tela produziria horas de video,
metade mostrando a MESMA coisa: doze telas de cadastro simples (APN,
operadoras, pacotes MB, tecnologias, modelos, fornecedores, instaladores,
vendedores) sao o mesmo formulario com campos diferentes — **um video cobre as
doze**.

### Nucleo — a ORDEM do negocio, que e onde o usuario novo erra (abrem sozinhos)

1. **O fluxo do RASTOR em 3 minutos** — venda → contrato → OS → montagem →
   ativacao → cobranca. Conceito, quase sem tela: e o video que envelhece mais
   devagar e o que evita mais erro.
2. **Primeiro dia: plano, cliente, veiculo**
3. **Estoque: rastreador e chip**
4. **Ordem de servico e montagem** (+ pontos de instalacao)
5. **Ativacao e faturamento** — por que sem ativacao nao existe cobranca
6. **Cobranca e regua** — com o aviso de que a regua fala com cliente de verdade

### Por perfil (abre na primeira entrada daquele perfil)

7. **Tecnico em campo** — Minhas Ordens, conferir IMEI/ICCID, fotos,
   assinatura, concluir
8. **Vendedor na rua** — funil, tabela de precos, conversao, comissoes
9. **Financeiro no dia a dia** — fatura, baixa, conciliacao, despesas, caixa

### Transversais (so no botao)

10. **As telas de cadastro sao todas iguais** — cobre 12 telas
11. **Buscar, filtrar e exportar** — vale para toda lista
12. **Falar com o cliente** — WhatsApp, disparo em massa, SMS, NPS

### Sob demanda (so no botao)

13. **Contrato e assinatura digital**
14. **Reajuste anual pelo IPCA**
15. **Fechamento de comissao** — e por que pagar nos dois lugares paga duas vezes

**Regra de gentileza:** so os 6 do nucleo (e o do perfil) abrem sozinhos, UMA
vez cada. Tutorial que interrompe toda vez deixa de ser ajuda e vira
obstaculo — e a pessoa aprende a fechar sem ler, inclusive o aviso que importa.

---

## Etapa 1 — Catalogo (meio dia)

Em codigo, de proposito: entra no mesmo commit da tela que ensina, e a revisao
ve os dois juntos.

```js
// frontend/src/tutoriais/catalogo.js
export const TUTORIAIS = [
  {
    rota: '/cobrancas',
    slug: 'cobranca-e-regua',
    titulo: 'Cobrança e régua',
    arquivo: 'cobranca-e-regua-v1.mp4',   // /uploads/tutoriais/
    duracao: '2:10',
    perfis: ['admin', 'financeiro'],      // quem ve o botao
    abreSozinho: true,                    // só o núcleo e os de perfil
    telaMudouEm: '2026-09-18',            // data conferida — ver a guarda
    paginas: ['frontend/src/pages/Cobrancas.jsx'],  // o que a guarda vigia
  },
  // ...
]
```

## Etapa 2 — Player e botao (meio dia)

`<video>` nativo basta: tem controle, tela cheia e legenda sem biblioteca.

```jsx
<video controls playsInline preload="none" poster={`/uploads/tutoriais/${capa}`}>
  <source src={`/uploads/tutoriais/${arquivo}`} type="video/mp4" />
  {/* legenda serve a oficina barulhenta e a quem nao ouve */}
  <track kind="captions" srcLang="pt-BR" default
         src={`/uploads/tutoriais/${arquivo.replace('.mp4', '.vtt')}`} />
</video>
```

`preload="none"` nao e detalhe: sem ele o navegador comeca a baixar o video ao
abrir a tela, mesmo sem ninguem clicar — e quem paga e o tecnico no 4G.

Arquivos: `components/TutorialEmVideo.jsx` (novo) + o `right` do `PageHeader`.

## Etapa 3 — Assistir, pular, nao mostrar mais (2 horas)

```js
// localStorage: rastor.tutoriais
{ "cobranca-e-regua": "visto",          // assistiu ate o fim
  "estoque-rastreador-chip": "pulado",  // volta a abrir no proximo login
  "fluxo-do-rastor": "nunca" }          // nunca abre sozinho
```

A diferenca entre *pulado* e *nunca* respeita duas pessoas diferentes: quem
esta com pressa agora e quem ja sabe.

Guardar no SERVIDOR (valer em qualquer aparelho) exige coluna nova em `users` —
e aí a mudanca vai nos **dois** schemas do Prisma, com restricao nova em
`prisma/sql/repetiveis/` se houver. Comecar no navegador custa zero; o defeito
e conhecido e pequeno: trocar de celular traz o tutorial de volta uma vez.

## Etapa 4 — Colocar os videos no servidor (1 dia + gravacao)

Destino: `/uploads/tutoriais/<slug>-v<N>.mp4` (+ `.vtt` da legenda e `.jpg` da
capa). Subida, hoje:

```bash
scp cobranca-e-regua-v1.mp4 rastor-tec:/tmp/
ssh rastor-tec "docker exec rastor-api mkdir -p /app/storage/uploads/tutoriais \
  && docker cp /tmp/cobranca-e-regua-v1.mp4 rastor-api:/app/storage/uploads/tutoriais/"
```

**Pela tela do sistema nao passa hoje:** a location `/api/` tem
`client_max_body_size 3m` (posta ali para o logo de 2,1 MB), entao video de
4 MB recebe **413**. Tela de upload para super admin e +1 dia e mexe nesse
limite — enquanto subir por `scp`, nada muda na infraestrutura.

Nome versionado (`-v2`) porque o cache de `/uploads/` e de 1 hora: arquivo novo
com nome novo entra no ar na hora.

## Etapa 5 — A guarda contra o video que mente (2 a 3 horas)

**E a peça que decide se isto sobrevive.** Video envelhece sozinho: a tela
muda, o video continua no ar, e o tutorial ensina com confianca um caminho que
nao existe mais — pior que nao ter tutorial, porque o usuario confia. E o que
mata quase todo tutorial em video de sistema interno em um ano.

O git sabe quando cada tela mudou:

```bash
git log -1 --format=%cI -- frontend/src/pages/Cobrancas.jsx
# mais nova que `telaMudouEm` do catalogo  ->  video desatualizado, teste REPROVA
```

Efeito pratico: quem mexe na tela descobre **no mesmo commit** que existe um
video ensinando aquela tela, e decide — regravar, ou carimbar a data nova
depois de conferir que o video continua verdadeiro. Ninguem precisa lembrar de
nada.

**Regra de conteudo que dobra a vida do video:** grave o PORQUE e a ORDEM, nao
o clique. "Ativacao vem antes de cobranca, e por isso" continua verdade depois
de qualquer redesenho; "clique no botao azul do canto" morre na primeira
mudanca de layout.

## Especificacao de gravacao

| item | recomendacao | por que |
|---|---|---|
| formato | MP4 (H.264) + AAC | toca em tudo, servidor ja serve certo |
| resolucao | 1280x720 | legivel no celular sem pesar |
| duracao | 1 a 3 min | acima disso ninguem termina — e provavelmente sao dois videos |
| peso | ate 5 MB | e a conta do 4G da oficina |
| audio | narracao + legenda `.vtt` | metade assiste sem som |
| nome | `slug-v2.mp4` | vence o cache de 1 h |
| onde gravar | **empresa 63**, dado ficticio | `/uploads/` e publico |

O maior custo deste plano **nao e o codigo**: com roteiro, gravacao e corte,
cada video bem feito leva 30 a 60 min; quinze deles sao 2 a 3 dias — e esse
custo volta a cada mudanca de tela.

## Custo

| entrega | tempo | depende de |
|---|---|---|
| catalogo + player + botao + pular | 1,5 a 2 dias | nada (so frontend) |
| guarda contra video velho | 2 a 3 h | o catalogo |
| `/uploads/` no backup | 1 h | nada |
| gravar os 6 do nucleo | 1 dia | empresa 63 montada (feito) |
| gravar os 9 restantes | 1,5 a 2 dias | pode ser aos poucos |
| tela de upload (opcional) | +1 dia | subir o limite de 3 MB da API |

Tela sem video nao mostra botao nenhum — entao os nove restantes podem entrar
um por semana sem deixar buraco visivel.

## MUDANCA DE FORMATO — 23/09/2026, depois de ver a animacao pronta

Os 15 deixaram de ser "video a gravar" e passaram a ser **animacao**, escrita
e commitada. O dono viu o primeiro tocando e aprovou o formato; o restante
seguiu no mesmo motor.

- **O conteudo esta em `frontend/src/tutoriais/cenas.js`**: 15 tutoriais, 47
  cenas, ~26 minutos no total. Sete tipos de cena cobrem tudo (comparacao,
  corrente, fichas, juncao, passos, estado, aviso) — escrever um tutorial novo
  e escrever texto, nao desenhar.
- **Pre-visualizacao tocando**, com o player e os tres botoes:
  https://claude.ai/code/artifact/e0c93fb0-6b59-4712-b889-faa8cdd8c4aa
- `catalogo.js` ganhou `formato: 'animacao'` em todos, e `duracaoAlvo` passou
  a ser a soma REAL das cenas (a guarda reprova se divergir mais de 25%).
- A guarda agora confere tambem: tutorial marcado como animacao sem cenas,
  cena escrita fora do catalogo, tipo de cena que o player nao desenha, e fala
  com tempo depois do fim da propria cena (erro facil ao encurtar uma cena).

**O que a animacao resolve e o video nao:** nao ha arquivo para hospedar —
logo, nao passa pelo volume que esta fora do backup, e nao fica publico a quem
descobrir o endereco. Pesa kilobytes em vez de megabytes no 4G. Ja nasce
legendado, porque sem audio a narracao E a legenda. E ensina a ordem e o
porque, que sobrevivem a qualquer redesenho de tela.

**O que continua valendo para video:** quatro assuntos ganhariam com uma
gravacao curta mostrando a tela de verdade — telas de cadastro, buscar e
filtrar, contrato e reajuste. O catalogo aceita os dois no mesmo item
(`formato` + `arquivo`), e a narracao desses ja esta escrita em
`docs/NARRACAO-TUTORIAL-VIDEO.md`.

## O que JA esta preparado (23/09/2026, sem implementar)

O dono pediu para deixar tudo pronto e **nao implementar ainda**. Esta
commitado e conferido:

| preparado | onde | estado |
|---|---|---|
| catalogo dos 15 tutoriais | `frontend/src/tutoriais/catalogo.js` | pronto — **ninguem importa**, e dado inerte; `arquivo: null` em todos |
| datas das telas para a guarda | o mesmo arquivo, campo `telaMudouEm` | preenchidas com `git log -1` de cada pagina |
| guarda de envelhecimento | `frontend/scripts/conferir-tutoriais.mjs` | roda: `npm run conferir:tutoriais` |
| envio do video ao servidor | `scripts/enviar-tutorial.sh` | pronto, com conferencia de que o arquivo esta servindo |
| roteiros de gravacao | `docs/ROTEIROS-TUTORIAL-VIDEO.md` | os 15, com o que dizer e o que NAO fazer |
| **conteudo dos 15, em cenas** | `frontend/src/tutoriais/cenas.js` | **escrito** — 47 cenas, ~26 min, nada importado por tela nenhuma |
| narracao palavra por palavra | `docs/NARRACAO-TUTORIAL-VIDEO.md` | os 6 do nucleo, para o dia em que houver gravacao |

Nada disso muda o comportamento do painel: o catalogo nao e importado por
nenhuma tela, entao nao entra no bundle. Conferido com `npm run lint`
(0 erros) e `npm run build` (bundle identico).

**Falta, no dia de implementar:** o componente do player (que desenha os sete
tipos de cena), o botao via `right` do `PageHeader`, e os tres estados em
`localStorage`. **Gravacao nao e mais pre-requisito de nada** — o conteudo dos
15 ja existe. As quatro
primeiras linhas da tabela acima ja respondem por ~1 dia do trabalho.

## Check-list

- [x] `frontend/src/tutoriais/catalogo.js` com os 15 itens (feito em 23/09, `arquivo: null`)
- [ ] `components/TutorialEmVideo.jsx` + botao via `right` do `PageHeader`
- [ ] estados `visto` / `pulado` / `nunca` em `rastor.tutoriais`
- [ ] `preload="none"` e `<track kind="captions">` no player
- [x] guarda: data do ultimo commit da pagina x `telaMudouEm` (`npm run conferir:tutoriais`)
- [ ] `rastor_uploads` na rotina de backup
- [ ] gravar na empresa 63 — nunca com dado de cliente real
- [ ] `npm run lint` e `npm run build` no `frontend/`
- [ ] deploy: `git archive` + `deploy/vps/deploy.sh`

## A ordem que eu recomendo, e ela contraria o pedido de proposito

Antes dos 3 dias de video, o **meio dia** de subtitulo e tela vazia
(`docs/PLANO-GLOSSARIO.md`) alcanca as 63 telas, funciona para quem nao
assiste video e nunca envelhece. O video convence mais quem chega; o texto e o
que sustenta depois — e escrever o texto primeiro ja produz o roteiro dos
videos.
