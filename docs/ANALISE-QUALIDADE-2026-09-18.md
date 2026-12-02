# Análise de qualidade, acoplamento e dívida técnica — 18/09/2026

> Medido contra o código em produção (`0bcf1a6`), com `tools/analyze-code.mjs`
> (AST do TypeScript, não heurística), ESLint e leitura dirigida. Os números
> deste relatório são reproduzíveis: `npm run analyze` e `npm run lint`.

## 1. Retrato

| medida | valor | leitura |
|---|---|---|
| arquivos / linhas / funções | 237 · 56.287 · 2.422 | backend |
| complexidade ciclomática média | **3,31** | saudável |
| complexidade máxima | 40 | concentrada em poucas funções |
| funções CRÍTICAS (> 20) | 23 | 0,9% do total |
| funções ALTAS (11–20) | 117 | 4,8% |
| dependências circulares reais | **1** | ver §4 |
| pacotes de runtime | 16 | **zero sem uso** |
| arquivos de teste / casos | 213 · ~2.380 | CI verde |

A leitura importante não é a média — é a **distribuição**. 94% das funções
estão dentro do limite; o problema vive em 23 delas, quase todas em
sincronização, fiscal e HTTP.

## 2. Componentes críticos — o que quebra muita coisa junto

Ordenado por *fan-in* (quantos módulos dependem dele). São os pontos onde um
defeito ou uma mudança de contrato se espalha.

| componente | fan-in | responsabilidade | acoplamento | risco |
|---|---|---|---|---|
| `config/database.ts` | **132** | escolhe o client por `DB_PROVIDER` | todo módulo importa `prisma` daqui | **Crítico** — troca de banco ou mudança de client atinge tudo; mitigado por ser fachada fina (fan-out 2) |
| `core/response.ts` | 94 | `success` / `paginated` / `errors` | formato de resposta de toda a API | **Alto** — mudar o envelope quebra painel e app de uma vez |
| `utils/logger.ts` | 65 | pino + redação de segredos | todo log | Médio |
| `middleware/auth.ts` | 59 | valida JWT, carrega usuário, popula contexto | toda rota autenticada | **Crítico** — é a porta; defeito aqui é vazamento ou negação geral |
| `middleware/profile.ts` | 53 | autorização por perfil | toda rota com perfil | **Crítico** |
| `middleware/tenant.ts` | 49 | isolamento entre empresas | toda rota de empresa | **Crítico** |
| `config/env.ts` | 41 | contrato de ambiente (zod) | boot | Alto — recusa subir com env inválido, que é o comportamento desejado |
| `services/http-client.ts` | 21 | toda saída HTTP + trava de SSRF | integrações | Alto — complexidade 33 e é o único caminho para fora |

**Mitigação já existente**, e vale registrar porque não é óbvia: os quatro
componentes Críticos têm cobertura de guarda automática —
`isolamento-tenant.test.ts` varre **toda rota autenticada** com o id de outra
empresa ("rota nova entra na varredura sem ninguém lembrar dela"), e
`nucleo.contratos.test.ts` (67 casos) fixa o contrato de resposta.

## 3. Complexidade — o que foi feito hoje e o que sobra

### O buraco que existia

`npm run lint` tinha um teto de **quantidade** (`--max-warnings`). Ele impede a
dívida crescer em número, mas **uma função pode ir de complexidade 10 para 49
sem mexer no contador** — continua sendo um aviso. Não é hipótese: o handler de
`POST /integrations/:id/test` estava em 49 de complexidade, 105 linhas e 62
statements, com a suíte verde o tempo todo.

### O que passou a existir

`scripts/teto-de-complexidade.mjs`, dentro do `npm run lint` (logo, no CI),
afirma sobre o **pior caso** por regra. Os números são a foto de hoje e valem
"ninguém piora daqui"; a meta continua sendo a do `eslint.config.js`.

| regra | teto hoje | pior caso | folga |
|---|---|---|---|
| `complexity` | 40 | `sync.routes.ts > gravarDispositivo` | 0 |
| `max-lines-per-function` | 255 | `dashboard.service.ts > snapshot` | 0 |
| `max-statements` | 80 | `app.ts > createApp` | 0 |

### Refatorado

O `switch` de `POST /integrations/:id/test` virou tabela de despacho — cada
tipo de integração é uma função com nome. **Complexidade 49 → 3**, arquivo de 4
avisos para 1, comportamento idêntico (cada ramo já produzia o mesmo par
`{ success, message }`). Teto de avisos baixou de 203 para 200.

### Fila de refatoração, por ordem de risco/benefício

| função | CC | linhas | por que dói | classificação |
|---|---|---|---|---|
| `sync.routes.ts > gravarDispositivo` | 40 | 375 | caminho de sincronização; mistura mapeamento, decisão e escrita | **Alto** |
| `dashboard.service.ts > snapshot` | — | 255 | só leitura, mas ilegível; 1 função = 1 tela inteira | Médio |
| `services/fiscal/nfse-service.ts > emitir` | 34 | 114 | emissão fiscal: erro aqui é nota errada | **Alto** |
| `services/http-client.ts > httpRequest` | 33 | 134 | única saída HTTP do sistema | **Alto** |
| `bot/bot.routes.ts > processCommand` | 31 | 107 | entrada pública (webhook) | Médio |
| `payouts.routes.ts > PUT /payouts/:id` | 29 | 62 | dinheiro; profundidade 5 | **Alto** |

Nenhuma foi tocada hoje, de propósito: são caminhos de dinheiro e integração, e
produção subiu há horas. Cada uma pede a mesma cerimônia do refactor de
integrações — uma de cada vez, com teste antes.

## 4. Dependências e acoplamento

### Circulares

**Uma real**, depois de corrigir um falso positivo:

- `sync.cadastros.ts ⇄ sync.routes.ts` — **Alto**. O worker importa
  `gravarClientes/Dispositivos/Geocercas` de um arquivo de **rotas HTTP**, e as
  rotas importam `sincronizarCadastros` do worker. É lógica de domínio morando
  na camada de transporte. Consequências práticas: `sync.routes.ts` tem 1.041
  linhas, a gravação não é testável sem subir o router, e a ordem de
  inicialização dos módulos passa a importar.
  **Conserto proposto:** extrair as funções `gravar*` para
  `sync.gravacao.ts`, que os dois passam a importar. É movimentação de código,
  sem mudança de lógica — mas são ~600 linhas do caminho de sincronização, e
  não no mesmo dia em que a produção subiu.

- ~~`zapmax-service → provedor → whatsapp-service`~~ — **falso positivo**, e foi
  corrigido na ferramenta: os dois lados usam `import type`, que o TypeScript
  apaga na compilação. Não há ciclo em tempo de execução. `analyze-code.mjs`
  passou a ignorar imports de tipo, porque relatório que acusa problema
  inexistente ensina a ignorar o relatório.

### Bibliotecas

16 pacotes de runtime, **nenhum sem uso**. Nenhum abandonado: Express 5, Prisma
5.22, zod 3, undici 8, pino 9, jose 5 — todos mantidos. `npm audit` roda no CI
como job próprio.

### Acoplamento escondido

- **Ordem de execução no deploy é contrato, e não está no código.** O
  `deploy.sh` roda `prisma db push` (3/5) **antes** do migrador (4/5), e o push
  REMOVE o que não está no schema. Por isso índices parciais e únicos vivem em
  `prisma/sql/repetiveis/`. Quebrar essa ordem apaga invariantes do banco sem
  erro nenhum. **Alto**, mitigado por comentário no RUNBOOK e nos próprios
  arquivos.
- **`.env` não chega ao processo sem recriar o contêiner.** O Compose injeta
  variável por variável; `restart` reaproveita o ambiente antigo. Quem conferir
  pelo `.env` conclui que ligou quando não ligou. **Médio**, registrado no
  `CLAUDE.md` em 18/09.
- **Agendador sem lock distribuído.** Escalar a API para 2+ réplicas faz todo
  job rodar em duplicado — inclusive faturamento e régua. **Crítico se alguém
  escalar**, e o único aviso está num comentário. Vale virar guarda de boot.

## 5. Cobertura — onde ela protege e onde não

213 arquivos de teste, ~2.380 casos, CI verde. A cobertura **não** é uniforme,
e isso é correto: ela segue o risco.

**Bem protegido:** isolamento multi-tenant (varredura automática de toda rota),
autenticação e sessão revogável, baixa de cobrança pelos cinco caminhos,
comissão por ativação, régua (incluindo não saltar para suspensão), contratos e
assinatura, estoque com montagem única, fluxo de ponta a ponta em 8 etapas.

**Buracos reais, por ordem de gravidade:**

| área | situação | classificação |
|---|---|---|
| `dashboard.service.ts > snapshot` | 255 linhas, nenhum teste; alimenta a primeira tela que todo usuário vê | **Alto** |
| `migration` | quebrada e sem teste — decisão consciente (precisa de plataforma real) | Médio |
| `sync.routes.ts > gravarDispositivo` | coberto indiretamente por `sync.cadastros.test.ts`, não diretamente | Médio |
| `reports/strategic` | 250 linhas, CC 22, sem teste | Médio |

**Acrescentado hoje**, e só para o que mudou de comportamento: histórico de
rota (5 casos), comando ao rastreador (4), régua registrando notificação (3),
conversão de lead (5), cancelamento de contrato (5), `com_chip` (2),
provisionamento da empresa nova (1), mapa de arquitetura (2).

## 6. Manutenibilidade humana

O código atende ao requisito, e por um motivo específico: **cada decisão
estranha carrega no comentário o defeito real que a originou**. Isso não é
enfeite — é o que permite entender em minutos algo que levaria horas, e o que
impede alguém "limpar" uma proteção sem saber o que ela evita.

Os dois riscos contra essa propriedade, hoje:

1. **Arquivos grandes concentram decisão.** `vigia.ts` (1.262 linhas),
   `service-orders.service.ts` (1.079), `sync.routes.ts` (1.041). Ainda
   legíveis — são muitas funções pequenas —, mas já pedem índice.
2. **Documentação que envelhece em silêncio.** Foi medido hoje: o `CLAUDE.md`
   afirmava 69 rotas de painel quando havia 70, "cinco empresas" quando havia
   três, e a tabela de jobs dizia desligado o que estava ligado. Cada um desses
   foi corrigido, e o mapa de arquitetura ganhou **guarda automática**
   (`mapa-de-arquitetura.test.ts`) para não divergir de novo.

## 7. Resumo por gravidade

**Crítico**
- Agendador sem lock distribuído: escalar a API duplica faturamento e régua.

**Alto**
- Ciclo `sync.cadastros ⇄ sync.routes` (lógica de domínio na camada HTTP).
- `gravarDispositivo` (CC 40, 375 linhas) no caminho de sincronização.
- `emitir` (fiscal) e `httpRequest` (única saída HTTP) acima de 30.
- `PUT /payouts/:id` (dinheiro) com CC 29 e profundidade 5.
- `snapshot` do dashboard sem teste.
- Ordem `db push` → migrador como contrato não verificado.

**Médio**
- `processCommand` (webhook público) CC 31.
- `.env` sem recriar contêiner.
- `reports/strategic` e `migration` sem teste.

**Baixo**
- Arquivos acima de 1.000 linhas.
- 117 funções na faixa 11–20 de complexidade.

## 8. O que NÃO foi feito, e por quê

- **Refatorar as cinco funções críticas restantes.** São dinheiro,
  sincronização e fiscal; produção subiu hoje. Cada uma pede teste antes e
  commit próprio.
- **Quebrar o ciclo do sync.** É movimentação de ~600 linhas do caminho de
  sincronização. O conserto está descrito acima e cabe numa sessão dedicada.
- **Lock distribuído no agendador.** É mudança de arquitetura, não de código;
  precisa de decisão sobre quando (e se) a API vai escalar.
