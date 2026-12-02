# Revisão: Arquitetura e Código

> Feita em 19/08/2026 sobre o commit `75596f1` (o HEAD avançou de `28c3e37` para `75596f1` durante a revisão; os dois foram conferidos e nada aqui muda por causa disso). Toda afirmação foi conferida no código. O que não deu para confirmar está marcado **NÃO VERIFICADO**.
> Escopo: somente leitura. Nenhum arquivo foi alterado, movido ou removido.

> **Estado em 16/09/2026** — este relatório é um retrato de 19/08 e fica como
> está. Reconferido no código para quem chega agora; não reavaliado = não rodado de novo.
>
> - **Números do resumo, hoje:** 374 endpoints em 58 módulos (não 315/51); 81 models em
>   cada schema (não 65); o `schema.postgres.prisma` é mantido **à mão** (não mais gerado);
>   CI **só PostgreSQL** (a matriz com MariaDB saiu em 19/08); o PostgreSQL é o banco de
>   **produção** desde 19/08 (a tabela §1 diz MariaDB ativo).
> - **Resolvidos:** #1 (`public/` sem `.php`; nginx nega `*.php` com 404); #2 (motivo
>   gravado por `middleware/motivo-da-acao.ts`, `CrudPage.jsx` envia `motivo_tipo`); #3
>   (as pendências de worker saíram de `11-MODULOS.md` e `ONBOARDING-DEV.md`); #6 (deltas
>   aplicados por `prisma/migrar.mjs` com controle em `schema_migrations`; `deploy.sh` sem
>   `--accept-data-loss`); #7 (onboarding aponta `alfredo1995/rastor-rastreamento-veicular`,
>   `main`); #13 (`searchTimer` com `useRef` nos 4 arquivos); #14 (`UPLOADS_DIR` no Zod,
>   `env.ts`); #15 (`DB_PROVIDER=postgres` exige `DATABASE_URL_POSTGRES`); #16
>   (`.env.docker.example` com 63 variáveis e guarda `contrato-de-ambiente.test.ts`); #21
>   (`ApiDocs.jsx` usa `/api`); `frontend/bloco.tmp` removido; §10.3 e §10.5 resolvidos.
> - **Parciais:** #9 (MRR extraído para `modules/reports/mrr.ts` com testes; o resto do
>   handler não reavaliado); #19 (`bloco.tmp` saiu; `api/sql/`, `deploy/build_zip.ps1` e o
>   proxy `/sistemas/rastor/rastor_v1/api` do `vite.config.js` continuam); #26 (`bot` e
>   `client-portal` ganharam testes).
> - **Ainda abertos:** #17 (`withCounts` sem consumidor); #18 (`map-consumidores.mjs` com
>   caminho absoluto); #20 (`varsIgnorePattern: '^[A-Z_]'`); #24 (zero testes no painel);
>   #25 (`public/assets` versionado — hoje decisão mantida, com faxina no `deploy.sh`).
> - **Não reavaliados:** #4/#5 (CLAUDE.md e `docs/README.md`: ver
>   `docs/VALIDACAO-DOCUMENTACAO-2026-09-16.md`), #8, #10, #11, #12, #22, #23 (métricas de
>   ESLint e duplicação não foram rodadas de novo).

---

## Resumo executivo

O backend Node é sólido: TypeScript strict, 315 rotas, 647 testes passando em 44 arquivos (`npx vitest run`, 136s), CI em matriz MariaDB × PostgreSQL, ESLint com limites de complexidade e comentários que explicam *por que* — não *o que*. Isso é acima da média e deve ser preservado.

Os problemas não estão na qualidade do código novo. Estão em três lugares:

1. **A documentação virou passivo.** `docs/README.md` tem 10 de 13 links quebrados; `CLAUDE.md` — o documento que orienta qualquer agente ou dev que chega — está congelado no estado anterior à criação deste repositório e não menciona 7 módulos que hoje rodam em produção (`fiscal`, `dunning`, `nps`, `referrals`, `payouts`, `agenda`, `client-portal`). Pior: `docs/11-MODULOS.md:9` ainda declara como "pendência crítica número 1" o worker de WhatsApp que foi implementado ontem.
2. **A camada de serviço só existe em 1/3 dos módulos.** 35 dos 52 arquivos `.routes.ts` consultam o Prisma diretamente; 16 módulos têm `controller` + `service`, 35 não têm nenhum dos dois. É por isso que a complexidade ciclomática se concentra em rotas (`integrations.routes.ts:179` tem 45).
3. **A história do projeto não está no repositório.** O git começa em 18/08/2026 com um commit "cloning project rastor-v1" — 28 commits no total. `git blame` não serve para nada anterior a isso, e a `docs/` cita `memory/arquivo/SESSAO-ate-2026-09-16.md` (notas de sessão de IA) como fonte autoritativa.

Um achado de segurança concreto: **`public/debug.php` é servido em texto puro** pelo nginx no domínio de produção. Um de funcionalidade: **o "motivo obrigatório" de inativação é coletado e descartado em ~21 telas.**

---

## 1. Arquitetura real encontrada

| Camada | Onde vive | Como é acionado | Depende de |
|---|---|---|---|
| **API HTTP** | `backend-node/src/app.ts:67` (`createApp`), montada em `/api` (`app.ts:163`) | `backend-node/src/server.ts:9` (`app.listen`) | Express 5, Prisma 5, Node 22 |
| **Roteamento** | 52 arquivos `backend-node/src/modules/*/*.routes.ts`, 315 rotas | Cada router declara path absoluto; `app.ts:105-161` só faz `api.use(router)` sem prefixo | — |
| **Autenticação** | `backend-node/src/middleware/auth.ts:11` — JWT HS256 → `prisma.users.findFirst` → `AsyncLocalStorage` | Por router, via `Router.use('/path', requireAuth)` | `core/jwt.ts`, `core/auth-context.ts:23` |
| **Autorização** | `backend-node/src/middleware/profile.ts:8` (`requireProfile(...perfis)`) | Por rota ou por router | `req.auth.perfil` |
| **Multi-tenant** | `backend-node/src/middleware/tenant.ts:8` só *verifica* que há tenant. O escopo é **manual em cada query** (`tenant_id` aparece 802 vezes em `src/`) | — | **Não há** `prisma.$extends` nem `$use` (confirmado: grep vazio) |
| **Agendador** | `backend-node/src/workers/agendador.ts:262` (`iniciarAgendador`), tick de 10s (`:50`) | `server.ts:15` — dentro do processo da API, **não** no crontab | `env.WORKER_*` |
| **Jobs** | `workers/fila-whatsapp.ts`, `workers/sync-posicoes.ts`, `workers/faturas-recorrentes.ts`, `modules/dunning/dunning.worker.ts` | Registrados em `agendador.ts:185-225` | Banco |
| **Fila** | Tabela `whatsapp_queue` no MariaDB. Produtores em 8 módulos (`agenda:380`, `automations:117/160/235`, `bot:188`, `contracts:360`, `dunning.worker:206`, `nps:232`, `whatsapp:60`); consumidor único em `workers/fila-whatsapp.ts` | Polling a cada 30s (`env.WORKER_FILA_WHATSAPP_SEGUNDOS`) | Banco |
| **Banco** | Prisma 5. `prisma/schema.prisma` (65 models) e `prisma/schema.postgres.prisma` (65 models, **gerado** por `tools/schema-to-postgres.mjs`) | `config/database.ts:53` escolhe o cliente por `DB_PROVIDER` | MariaDB 10.11 (ativo) / PostgreSQL 16 (profile opcional) |
| **Arquivos** | Disco local em volume Docker `rastor_uploads` (`docker-compose.yml:135`) | `multer.memoryStorage()` em `payouts.routes.ts:48` e `settings.routes.ts:32` | — |
| **Integrações externas** | `services/tracking/traccar-*.ts`, `services/billing/asaas-*.ts`, `services/fiscal/captureservices-*.ts`, `services/whatsapp/`, `services/sms/`, `services/email/` | Todas via `services/http-client.ts:48` (undici) | Credenciais AES-256-CBC no banco (`core/crypto.ts`) |
| **Webhooks** | `modules/webhooks/webhooks.routes.ts` (Asaas/pagamentos), `modules/bot/bot.routes.ts` (WhatsApp) — os 3 routers sem `requireAuth` são `client-portal`, `health` e `webhooks` | Públicos, montados antes dos middlewares (`app.ts:105-112`) | `middleware/public-rate-limit.ts` |
| **Proxy / SSL** | `docker/nginx/conf.d/rastor.conf:4` (`upstream api:3000`), `:46` (`location /api/`), SPA fallback em `:108` | Container `rastor-web` em `127.0.0.1:8080`; SSL termina no nginx do host | `deploy/vps/nginx-painel.rastor.com.br.conf` |
| **Frontend** | `frontend/src` — 53 páginas, 14 componentes, `services/api.js:4` (`baseURL: '/api'`) | Build sai em `public/` (`vite.config.js:74`), **versionado no git** | axios, leaflet, react-router 7 |
| **Mobile** | `mobile/src` — Expo 54 + RN 0.81, mesma API | `mobile/src/services/api.ts:11` → `painel.rastor.com.br/api` | — |
| **CI** | `.github/workflows/ci.yml` — 3 jobs: backend (matriz mariadb×postgres: tsc + lint + 647 testes), frontend (build), mobile (tsc) | push e PR | — |
| **Deploy** | `deploy/vps/deploy.sh` → `git archive` + `docker compose up -d --build` + `prisma db push` | Manual | — |

## 2. O que NÃO existe (e às vezes se supõe que exista)

| Não existe | Prova | O que faz o papel |
|---|---|---|
| **Redis / cache em memória** | grep por `redis\|memcach\|node-cache\|lru` em `src/` → só um comentário em `core/security.ts:5` | Nada. Rate limit vai na tabela `rate_limits` |
| **Fila real (SQS/RabbitMQ/BullMQ)** | Nenhuma dependência em `package.json` | Tabela `whatsapp_queue` + polling |
| **WebSocket / SSE** | grep por `websocket\|socket.io\|EventSource\|text/event-stream` → vazio | Polling do frontend |
| **Migrations versionadas** | `ls backend-node/prisma/migrations/` → não existe | `prisma db push --accept-data-loss` (`deploy/vps/deploy.sh:48`). Sem histórico, sem rollback |
| **Escopo automático de tenant no ORM** | grep por `$extends`/`$use` → vazio | `tenant_id` escrito à mão em cada query |
| **Testes no frontend** | `frontend/package.json` não tem vitest/jest; zero arquivos `*.test.*` em `frontend/src` | `npm run build` no CI pega só erro de sintaxe |
| **Container PHP** | `docker-compose.yml` tem 4 serviços, nenhum PHP; único `Dockerfile` é `backend-node/Dockerfile`; grep por `fastcgi\|php-fpm` no nginx → vazio | — |
| **Armazenamento de objetos (S3/GCS)** | `UPLOADS_DIR` aponta para disco local | Volume Docker — **não sobrevive a `docker compose down -v`** |
| **Trava distribuída no agendador** | `agendador.ts:11-13` documenta a limitação: "se um dia a API rodar em mais de uma réplica, cada uma teria seu relógio" | Réplica única, hoje |
| **ADRs / registro de decisão arquitetural** | Nenhum diretório `adr/`, `decisions/` | `memory/` (ver §10) |

## 3. Separação de responsabilidades

**Existe, mas só em uma minoria dos módulos.** Dos 51 módulos em `backend-node/src/modules/`:

| Padrão | Qtd | Módulos |
|---|---|---|
| `routes` + `controller` + `service` (3 camadas) | **16** | auth, clients, device-models, devices, expenses, installation-points, installers, invoices, plans, platform-plans, sellers, service-orders, tenants, users, vehicle-assembly, vehicles |
| `routes` + `service` (sem controller) | **2** | chips, dashboard |
| **`routes` com tudo dentro** | **33** | agenda (395 linhas), apns, automations (249), billing (296), bot (286), bulk-import (297), cashflow, client-portal (317), contracts (373), dunning (265), fiscal (581 em 2 arquivos), fornecedores, geofences, health, integrations (273), leads (385), migration (394), notifications, nps (249), operadoras, pacotes-mb, payouts (444), plates, referrals (281), reports (433), settings, sms (272), support-tickets, sync (681), tecnologias, tracking, webhooks, whatsapp |

**35 dos 52 arquivos `.routes.ts` importam e usam `prisma` diretamente.**

O estrago concreto não é estético — é que a complexidade se acumula exatamente ali. Todas as 6 piores funções do ESLint estão em módulos sem service:

- `modules/integrations/integrations.routes.ts:179` — complexidade **45**, 82 linhas, 49 statements. Um `switch` de 6 provedores externos com credenciais, decriptação e parse de JSON dentro do handler.
- `modules/reports/reports.routes.ts:234` — **153 linhas** num handler. Calcula MRR, ARPU, ARR, churn, LTV, CAC e cohort de retenção inline (`:242-300`). Essas definições de negócio não existem em nenhum outro lugar do backend — e o frontend recalcula as suas próprias faixas de saúde em `frontend/src/pages/Dashboard.jsx:59` e `:77`.
- `modules/sync/sync.routes.ts:81` (`gravarDispositivo`) — 110 linhas, 49 statements, complexidade 17.
- `services/fiscal/nfse-service.ts:207` (`emitir`) — 94 linhas, complexidade **34**.
- `modules/contracts/contracts.routes.ts:239` — complexidade **32**.
- `modules/bot/bot.routes.ts:31` (`processCommand`) — complexidade **31**, 100 linhas.

**Camadas que existem e funcionam bem:** `core/` (crypto, jwt, dates, response, security, facetas, status-counts), `middleware/` (5 arquivos, todos pequenos e focados), `services/` por integração, `config/` (env validado por Zod), `utils/`, `test-support/`. `workers/` é recente e é o código mais bem escrito do repositório.

**Regra de negócio em componente visual (frontend):** confirmada em 8 pontos. Os que mudam decisão:
- `frontend/src/pages/Contracts.jsx:254-279` — `analyzeContract()` valida contrato por regex no navegador; `:283-305` — `generateChecklist()` embute os 9 itens do checklist que o instalador segue em campo.
- `frontend/src/pages/Clients.jsx:405-423` — `API_FIELDS` replica 24 nomes de coluna do backend no frontend; campo novo na API exige editar essa lista.
- `frontend/src/pages/Dashboard.jsx:59` e `:77` — limiares de churn (<2%, <5%) e NPS (≥50, ≥0) hardcoded no JSX.

## 4. Organização de diretórios

A estrutura é legível para quem chega: `backend-node/src/{config,core,middleware,modules,services,utils,workers}` é convencional e os nomes dizem o que fazem. `modules/` por domínio é a decisão certa.

**Os 15 maiores arquivos de código:**

| Linhas | Arquivo |
|---|---|
| 2633 | `frontend/src/styles/cupertino.css` |
| 1164 | `frontend/src/pages/Clients.jsx` |
| 1075 | `frontend/src/pages/Vehicles.jsx` |
| 825 | `api/migrations.php` (legado) |
| 816 | `frontend/src/pages/Tenants.jsx` |
| 795 | `frontend/src/pages/Contracts.jsx` |
| 723 | `frontend/src/pages/Settings.jsx` |
| 700 | `backend-node/src/modules/sync/sync.mapeamento.ts` |
| 697 | `frontend/src/pages/ApiDocs.jsx` |
| 683 | `frontend/src/components/CrudPage.jsx` |
| 681 | `backend-node/src/modules/sync/sync.routes.ts` |
| 622 | `frontend/src/pages/BulkImport.jsx` |
| 609 | `frontend/src/pages/Dashboard.jsx` |
| 553 | `backend-node/src/services/fiscal/nfse-service.ts` |
| 542 | `backend-node/prisma/seed-demo.mjs` |

O peso está no frontend, não no backend. Nenhum arquivo `.ts` de produção passa de 700 linhas.

**Pastas com arquivos demais:** `frontend/src/pages/` com **53 arquivos planos**, sem subpastas por domínio. `backend-node/src/modules/` com 51 subpastas é aceitável porque cada uma é um domínio nomeado.

**Arquivos com nome de resíduo:** apenas um — **`frontend/bloco.tmp`** (79 linhas, versionado, commitado em `57a2047`). É um recorte de CSS que já existe dentro de `cupertino.css`. Nenhum `old`, `new`, `v2`, `backup`, `final` no repositório.

**Módulos duplicados:** `api/sql/*.sql` são cópias **byte a byte** de `docker/mariadb/init/*.sql` (md5 idêntico em 4 dos 5 arquivos).

**Funcionalidade espalhada:** o produtor da fila de WhatsApp está em 8 módulos diferentes, cada um montando o `create` do zero (`agenda.routes.ts:380`, `automations.routes.ts:117/160/235`, `bot.routes.ts:188`, `contracts.routes.ts:360`, `dunning.worker.ts:206`, `nps.routes.ts:232`, `whatsapp.routes.ts:60`). Não há um `enfileirar()` compartilhado — o shape da linha é reconstruído em cada ponto.

**Ferramenta com caminho absoluto para outro repositório:** `backend-node/tools/map-consumidores.mjs:15` — `const RAIZ = 'c:/Users/Alfredo Gomes/Documents/GitHub/rastor-v1'`. Confirmado: o script quebra ao rodar (`TypeError: The "path" argument must be of type string`).

## 5. Legibilidade

O backend Node é, de forma geral, **muito legível** — e isso é deliberado. `config/database.ts` (56% comentário), `core/dates.ts` (54%), `workers/agendador.ts` (as 32 primeiras linhas explicam por que o agendador não é crontab) documentam decisões, não sintaxe. É o oposto do problema.

**Onde falta:**

- **Nomes de uma letra:** 239 declarações `const`/`let` com nome de 1-3 caracteres fora de testes. Concentrados em `const r = await ...` para resultado de chamada — `asaas.routes.ts:106,136,162,192,214,262,288` (7 na mesma página), `chips.routes.ts:64,107,114`, `automations.routes.ts:86,192`. Isolado é inofensivo; num handler de 80 linhas com 4 `r` diferentes, custa releitura.
- `frontend/src/pages/Fiscal.jsx:166` — `const d = e?.response?.data`, com `e` sendo o erro na mesma linha.
- `frontend/src/pages/Settings.jsx:74,83,91,100` — quatro funções distintas, todas abrindo com `const n = (v || '').replace(/\D/g,'')`.

**Compacto demais (frontend):** 30+ linhas acima de 200 caracteres. `frontend/src/pages/Contracts.jsx:639` tem **563 caracteres** numa linha (JSX + regex + spread condicional). `frontend/src/components/Sidebar.jsx:30` tem 733. `frontend/src/pages/Dashboard.jsx:59` é um ternário duplo de 148 caracteres que repete a mesma expressão duas vezes.

**Comentário longo demais:** poucos casos, e todos no frontend. `frontend/src/pages/Dashboard.jsx:265-267` narra um incidente de produção ("os 415 equipamentos da base…") dentro de um array de configuração de cards — informação de post-mortem no lugar errado. `frontend/src/hooks/useJanelaVirtual.js:3-30` abre com 28 linhas de comentário antes do primeiro `export`.

## 6. Funções e complexidade

`cd backend-node && npx eslint src` → **201 problemas, todos warning** (por decisão registrada em `eslint.config.js:12-14`: "Os limites estão como WARN de propósito… A regra existe para impedir que a dívida CRESÇA").

| Regra | Ocorrências |
|---|---|
| `complexity` (max 10) | 86 |
| `no-await-in-loop` | 45 |
| `max-lines-per-function` (max 50) | 34 |
| `max-statements` (max 30) | 12 |
| `@typescript-eslint/no-unused-vars` | 9 |
| `max-depth` (max 4) | 7 |
| `no-useless-escape` | 4 |
| `max-params` (max 5) | 3 |
| `max-nested-callbacks` | 1 |

**Piores casos e se são justificáveis:**

| Arquivo:linha | Métrica | Justificável? |
|---|---|---|
| `modules/integrations/integrations.routes.ts:179` | complexidade 45 | **Não.** É um `switch` de 6 provedores; cada `case` deveria ser uma função `testarX()` no service do respectivo provedor |
| `services/fiscal/nfse-service.ts:207` (`emitir`) | complexidade 34, 94 linhas | **Parcialmente.** Emissão de NFS-e tem muitos ramos legítimos, mas 34 é sinal de que validação, montagem e gravação estão juntas |
| `modules/contracts/contracts.routes.ts:239` | complexidade 32, 78 linhas | **Não.** Geração de contrato com substituição de variáveis — separável |
| `modules/bot/bot.routes.ts:31` (`processCommand`) | complexidade 31, 100 linhas | **Não.** Despacho de comandos de chat pede tabela de handlers, não `if/else` encadeado |
| `services/http-client.ts:48` (`httpRequest`) | complexidade 30, 79 linhas, 6 params | **Sim, em parte.** É o wrapper único de HTTP externo (TLS, form, cookie, headers); a complexidade é real. Os 6 parâmetros posicionais, não — deveria ser um objeto |
| `modules/sync/sync.mapeamento.ts:538` (`dadosDoDispositivo`) | complexidade 28, 82 linhas | **Sim.** Normaliza payload de plataforma externa com dezenas de campos opcionais. Tem 39% de comentário explicando cada ramo |
| `modules/dashboard/dashboard.service.ts:30` (`snapshot`) | **255 linhas**, 60 statements | **Não.** É o maior corpo de função do backend; são ~18 KPIs que poderiam ser funções independentes compostas |
| `modules/reports/reports.routes.ts:234` | 153 linhas, complexidade 27 | **Não.** Ver §3 |

**`no-await-in-loop` (45):** concentrado em `bulk-import.routes.ts` (9), `sync.routes.ts` (7), `agenda.routes.ts` (4), `migration.routes.ts` (4). Em importação em lote e sincronização, o `await` sequencial costuma ser **intencional** (evita estourar o rate limit da plataforma externa) — mas nenhum desses pontos tem `eslint-disable` com explicação, ao contrário de `agendador.ts:247`, que documenta a escolha. Sem isso, não dá para distinguir decisão de descuido.

## 7. Resíduo e duplicação

### Código morto — provado

| Item | Prova |
|---|---|
| `backend-node/src/core/status-counts.ts:76` — função `withCounts` | Exportada e documentada; grep por `withCounts` em todo `src/` retorna **apenas a própria definição**. Zero consumidores, inclusive em testes |
| `frontend/bloco.tmp` | `git ls-files frontend/bloco.tmp` retorna o arquivo; conteúdo duplicado dentro de `cupertino.css` |
| `api/` inteiro (85 arquivos `.php`, 13.443 linhas) | Ver §8 |
| `api/sql/*.sql` | md5 idêntico a `docker/mariadb/init/*.sql` |
| `frontend/vite.config.js:82-84` — proxy de dev `/sistemas/rastor/rastor_v1/api` → `trackmax.com.br` | Nenhum código em `frontend/src` monta esse caminho |
| `deploy/build_zip.ps1` | Gera `rastor-v5.5.4.zip` para upload no cPanel; o deploy real é `deploy/vps/deploy.sh` (docker) |

### Duplicação real

**No frontend, a "fonte única" do CLAUDE.md cobre 8 arquivos de 67.** `frontend/src/utils/formatting.js` e `utils/ui.jsx` são importados apenas por `CrudPage.jsx`, `VincularChips.jsx`, `Clients.jsx`, `PlatformPlans.jsx`, `Tenants.jsx`, `VehicleAssembly.jsx`, `Vehicles.jsx`, `Chips.jsx`, `DeviceModels.jsx`. As ~45 páginas criadas depois (Leads, Dunning, Fiscal, Asaas, Sms, Nps, Referrals, Strategic, Fechamentos, Agenda, Reports…) refizeram tudo localmente:

| Função | Cópias locais |
|---|---|
| formatador de moeda BRL | **11** (`Asaas.jsx:16`, `Cashflow.jsx:22`, `Dashboard.jsx:37`, `Dunning.jsx:34`, `Fechamentos.jsx:5`, `Fiscal.jsx:26`, `FiscalPackages.jsx:23`, `Leads.jsx:35`, `Reports.jsx:12`, `Strategic.jsx:11`, `CrudPage.jsx:238`) |
| formatador de número | **11** (`FacetFilters.jsx:22`, `StatusFilterCards.jsx:13`, `Asaas.jsx:15`, `Dashboard.jsx:38`, `Dunning.jsx:35`, `Fechamentos.jsx:6`, `Leads.jsx:36`, `Nps.jsx:10`, `Referrals.jsx:8`, `Sms.jsx:17`, `Strategic.jsx:12`) |
| formatador de data | **8** (`Agenda.jsx:23`, `Asaas.jsx:17`, `Dunning.jsx:36`, `Fiscal.jsx:27`, `FiscalPackages.jsx:24`, `Nps.jsx:11`, `Referrals.jsx:10`, `Sms.jsx:18`) |
| mapa de cores de status | **9** (`Agenda.jsx:14`, `Asaas.jsx:19`, `Dashboard.jsx:29`, `Dunning.jsx:39`, `Fechamentos.jsx:12`, `Fiscal.jsx:31`, `Referrals.jsx:12`, `Reports.jsx:14`, `Sms.jsx:20`) |
| badge de status | **6** (`Asaas.jsx:21`, `Fiscal.jsx:42`, `InfoUpdates.jsx:12`, `Sms.jsx:22`, `Dunning.jsx:69`, `Nps.jsx:36`) |
| toast (`flash()`) | **4** (`Agenda.jsx:85`, `Dunning.jsx:123`, `Leads.jsx:140`, `Referrals.jsx:52`) |
| `formatPhone`/`formatCNPJ`/`formatCPF`/`formatCEP` | `Settings.jsx:73,82,90,99` |
| `copyToClipboard` | `ApiDocs.jsx:374` |

### Não é duplicação (verificado, para evitar refatoração equivocada)

- `services/billing/asaas-service.ts` × `asaas-gateway.ts` — o primeiro é o cliente HTTP puro, o segundo é persistência e regra. Ambos usados, complementares.
- `core/facetas.ts` × `core/status-counts.ts` — agrupamento por campo livre vs. contagem por ENUM de status. Ambos com múltiplos consumidores.
- `modules/devices/devices.service.ts:101` `condicaoDoGrupo` — parece sombrear o genérico importado como `condicaoDoGrupoGenerica`, mas é um wrapper tipado legítimo.
- `prisma/schema.prisma` × `schema.postgres.prisma` — o segundo é **gerado** por `tools/schema-to-postgres.mjs`; 65 models em ambos, nomes idênticos, mesmo mtime.

### Outros resíduos

- **9 variáveis não usadas** no backend: `middleware/public-rate-limit.ts:51`, `client-portal.routes.ts:197` (`_pid`, `_pcid`, `_nid`), `dunning.routes.ts:17` (`Prisma`), `users/users.service.ts:7`, `vehicle-assembly.service.ts:1` (`Prisma`), `services/fiscal/nfse-service.ts:79` (`agora`).
- **1 import morto no frontend:** `frontend/src/pages/Reports.jsx:3` — `import T from '../components/Term'`, `<T` nunca aparece. O ESLint não pega porque `frontend/eslint.config.js:26` tem `varsIgnorePattern: '^[A-Z_]'`, que desliga a detecção para todo import de componente React.
- **5 `catch {}` vazios no frontend:** `Layout.jsx:21`, `Settings.jsx:119`, `Settings.jsx:144`, `Migration.jsx:103`, `Tenants.jsx:703`.
- **TODOs antigos:** apenas 1 real em todo o backend — `modules/vehicles/vehicles.service.ts:233` ("TODO Lote 6 (tracking): chamar TraccarClientFactory para deletar"). Zero no frontend.

## 8. Código legado — classificação

| Área | Classificação | Justificativa técnica |
|---|---|---|
| **`api/` (PHP, 85 arquivos, 13.443 linhas)** | **REMOVER** (após arquivar em tag) | Provado morto: `docker-compose.yml` não monta o diretório; único `Dockerfile` é Node; grep por `fastcgi\|php-fpm` no nginx retorna vazio; `docker/nginx/conf.d/rastor.conf:46` manda `/api/` para `api:3000`; `deploy/vps/deploy.sh` nunca o toca; CI não testa PHP; frontend (`services/api.js:4`) e mobile (`api.ts:11`) apontam para o Node. **Ressalva honesta:** o histórico git deste repo começa em 18/08 e o `api/` nunca foi alterado aqui, então o git é evidência fraca — o peso está na infraestrutura. Se ainda houver instância cPanel viva em `trackmax.com.br`, isso não aparece no repositório: **NÃO VERIFICADO** externamente |
| **`.htaccess` da raiz (6.5 KB de WAF Apache)** | **REMOVER** | A stack roda nginx, que ignora `.htaccess` inteiramente. As regras de `:52-59` e `:108-109` que roteavam para `api/index.php` são inertes |
| **`api/sql/*.sql`** | **REMOVER** | Cópias byte a byte de `docker/mariadb/init/` |
| **`docker/mariadb/init/04_migration_v4.sql`, `05_migration_v5.sql`** | **DEPRECAR** | Nenhum script os invoca; `deploy/vps/deploy.sh:52-54` usa só o `01_schema.sql`, e explicitamente pelos `INSERT ON DUPLICATE` de usuário, não pelas tabelas |
| **`deploy/build_zip.ps1` e `deploy/INSTRUCOES_DEPLOY.md`** | **REMOVER** | Empacotam ZIP para cPanel; caminho de deploy abandonado |
| **`public/debug.php`, `public/index.php`, `public/test.php`** | **REMOVER — urgente** | Ver Problema #1 |
| **`backend-node/tools/map-consumidores.mjs`** | **REFATORAR** | Quebrado por caminho absoluto (`:15`) para outro repositório |
| **`frontend/src/pages/*.jsx` (as 45 sem `utils/`)** | **REFATORAR (incremental)** | Não está quebrado, mas 11 cópias do formatador de moeda garantem divergência de exibição com o tempo |
| **`frontend/src/pages/ApiDocs.jsx`** | **REFATORAR** | `:371` — `const baseUrl = window.location.origin + '/sistemas/rastor/rastor_v1'`: mostra ao usuário uma URL base do cPanel que não existe mais |
| **`backend-node/src/` (33 módulos routes-only)** | **REFATORAR (por prioridade)** | Ver §3. Não é legado — é código atual que nasceu sem camada. Começar pelos 6 piores da tabela de §6 |
| **`backend-node/src/{core,middleware,workers,services,config}`** | **MANTER** | Bem estruturado, testado e documentado |
| **`mobile/src/screens/placeholders.tsx` (10 telas)** | **MANTER com registro explícito** | São stubs conscientes ("Abrir no painel web", `:26`), não código morto. Mas nenhum documento diz que 10 das ~37 telas do app são stubs |

## 9. Divergências entre documentação e código

### As que mudam decisão

| # | Documento | Afirma | Realidade |
|---|---|---|---|
| 1 | `docs/11-MODULOS.md:9` | "Não há worker que processe essa fila em produção; esta é **a pendência crítica número 1** do projeto" | `backend-node/src/workers/fila-whatsapp.ts` existe e roda: `agendador.ts:186-193`, `env.ts:85-89` com default **`true`**. Um tech lead lendo esse doc reabre trabalho já feito |
| 2 | `docs/11-MODULOS.md:39` | Régua: "**Não há cron diário** chamando `run`; hoje é acionado manualmente" | `agendador.ts:206-213` registra o job `regua-cobranca` diário. Default é `false` (`env.ts:100-103`), mas a afirmação de que o mecanismo não existe é falsa. O commit `28c3e37` ("a regua dizia que nao dispara nada, e ja dispara") corrigiu a **tela**, não o documento |
| 3 | `docs/11-MODULOS.md:130` | Pendências transversais críticas: "(1) worker `whatsapp_queue`, (2) cron diário da régua, (3) cron mensal de faturas recorrentes" | **As três foram implementadas** em `backend-node/src/workers/` |
| 4 | `docs/ONBOARDING-DEV.md:123` | Backlog: "worker consumidor de `whatsapp_queue` + crons — hoje régua/NPS/agenda só enfileiram" | Idem |
| 5 | `docs/README.md` | Índice com 13 links | **10 quebrados.** `02-BACKEND-PHP.md` saiu do índice sem reflow, deslocando tudo em −1: cita `02-BACKEND-NODE` (real `03-`), `03-BANCO-DE-DADOS` (real `04-`), `04-API-ENDPOINTS` (real `05-`), `05-FRONTEND-WEB` (real `06-`), `06-MOBILE` (real `07-`), `07-INTEGRACOES` (real `08-`), `08-INFRAESTRUTURA-DEPLOY` (real `09-`), `09-COMPATIBILIDADES` (real `10-`), `10-MODULOS` (real `11-`). `docs/ONBOARDING-DEV.md:69-72` usa a numeração **correta** — o README é o documento errado |
| 6 | `docs/README.md:56,74,77` | Estrutura da API em **`backend/`**, rotas em `backend/src/routes/` | O diretório é `backend-node/`, e as rotas ficam em `backend-node/src/modules/<mod>/<mod>.routes.ts` |
| 7 | `CLAUDE.md:272,275,276,277` | URL `trackmax.com.br/sistemas/rastor/rastor_v1`; deploy por "ZIP via cPanel File Manager"; versão `v5.5.0`; migrations por `/api/migrations.php` | Produção é `painel.rastor.com.br` (o próprio `CLAUDE.md:40` diz isso — **o arquivo se contradiz**); deploy é `deploy/vps/deploy.sh`; API declara `6.0.0-node` em `health.routes.ts:20`; schema vem de `prisma db push` |
| 8 | `CLAUDE.md:49-129` | Árvore do projeto | Começa em `rastor-v1/` e **omite `backend-node/`** — o backend em produção. Também omite `mobile/`, `docs/`, `docker/`, `scripts/`, `site/`, `tools/` |
| 9 | `CLAUDE.md` (todo) | — | **Zero menções** a `dunning`, `nps`, `referrals`, `payouts`, `agenda`, `fiscal`, `client-portal` — 7 módulos em produção. Também não menciona PostgreSQL/`DB_PROVIDER`, o CI, nem os workers |
| 10 | `CLAUDE.md:35` × `:320` × `docs/ONBOARDING-DEV.md:111` | IP da VPS | **Três valores conflitantes:** `169.58.49.81`, `161.97.163.168`, `179.127.20.109` |
| 11 | `docs/ONBOARDING-DEV.md:9,11,12` | Clonar `github.com/s5willianmax-design/rastor-v1`, branch `master` | `git remote -v` → `github.com/alfredo1995/rastor-rastreamento-veicular`; branch `main`. **O primeiro passo do onboarding não funciona** |
| 12 | `docs/04-BANCO-DE-DADOS.md:13-16` | Prisma é **espelho** do SQL do PHP: "o Prisma não define o banco do zero, ele reflete o banco que o PHP já criava" | Inverteu-se: `deploy/vps/deploy.sh:48` faz o Prisma **criar** o banco. `deploy/vps/RUNBOOK.md:89` registra a decisão. O cabeçalho de `backend-node/prisma/schema.prisma:1-5` ainda carrega a premissa velha |

### Contagens defasadas (`docs/00-INVENTARIO.md`, `01-ARQUITETURA.md`, `03-BACKEND-NODE.md`, geradas em 05/08 e nunca regeradas)

| Afirmação | Doc | Real |
|---|---|---|
| Models Prisma **56** | `00-INVENTARIO.md:43`, `01-ARQUITETURA.md:52`, `04-BANCO-DE-DADOS.md:13` | **65** |
| Rotas **~274** / **~283** / **229** | `00-INVENTARIO.md:41`, `03-BACKEND-NODE.md:157`, `arquitetura-rastor.html:177` | **315** |
| Módulos **48** | `00-INVENTARIO.md:39`, `01-ARQUITETURA.md:113` | **51** |
| Arquivos `.routes.ts` **48** | `00-INVENTARIO.md:40` | **52** |
| Linhas `.ts` **~13.104** | `00-INVENTARIO.md:45` | **29.663** |
| Páginas React **48**, componentes **7** | `00-INVENTARIO.md:51-52` | **53** e **14** |
| Arquivos versionados **450**, branch `master` | `00-INVENTARIO.md:18-19` | **582**, branch `main` |
| "**331 testes**" | `ONBOARDING-DEV.md:47`, `.github/workflows/ci.yml:3` | **647** (executado: 44 arquivos, 136s) |

As contagens de PHP em `00-INVENTARIO.md:26-34` (41 controllers, 16 models, 85 arquivos, 13.443 linhas, versão 5.5.4) estão **todas corretas** — porque o `api/` está congelado.

### Referências `arquivo:linha` quebradas

- `docs/03-BACKEND-NODE.md:3` aponta para `health.controller.ts:20` — **arquivo não existe**; só há `health.routes.ts`.
- `docs/01-ARQUITETURA.md:38` aponta o decrypt de `JWT_SECRET` para `env.ts:52` — ali há comentário sobre `TRACKING_SOMENTE_LEITURA`; o real é `env.ts:121`.
- `docs/01-ARQUITETURA.md:40` aponta `app.ts:94` e `:149` — reais: `:104` e `:163`.
- `docs/05-API-ENDPOINTS.md` acerta **todos** os endpoints amostrados (nenhum fantasma, nenhum path mudado), mas erra as linhas em até 250 (`GET /sync/status`: doc `:25`, real `:448`) e **omite ~15 rotas reais**, incluindo o módulo `/users` inteiro e todas as rotas `/facets`.

### Configuração

- **`UPLOADS_DIR` não está em nenhum `.env.example`** e não passa pelo Zod de `config/env.ts`. É lido cru em `payouts.routes.ts:36` e `settings.routes.ts:20` com fallback `/app/storage/uploads` — caminho de container. Em dev fora do Docker, uploads vão para um path inexistente (`vitest.config.ts:11` contorna isso só para os testes).
- **`DATABASE_URL_POSTGRES` escapa da validação Zod** (`env.ts:20-112` não a declara), embora `config/database.ts:15` a documente. Contraria o contrato do próprio arquivo (`env.ts:7`: "Falha duro no boot") — a falha só aparece na primeira query.
- `.env.docker.example` e `deploy/vps/.env.production.example` têm 13 variáveis cada e **não listam nenhuma das 8 `WORKER_*`**, nem `TZ`, `DB_PROVIDER`, `TRACKING_SOMENTE_LEITURA` ou os `PG_*`. Quem sobe uma VPS por esse molde não sabe que os jobs existem — e dois deles sobem **ligados** por default.

## 10. O que só existe fora do repositório

**O histórico.** `git rev-list --count HEAD` → **28 commits**. O primeiro é de 18/08/2026 e o segundo é `57a2047 "cloning project rastor-v1"`, que importou o projeto inteiro de uma vez. Tudo anterior — v1.0 até v6.3, a migração Laravel→PHP puro→Node, o corte do cPanel para VPS, as decisões de compatibilidade bit-a-bit com o PHP — **não está aqui**. `git blame` em qualquer arquivo importado devolve o mesmo commit e a mesma data.

**A documentação oficial cita notas de sessão de IA como fonte.** `docs/` referencia `memory/arquivo/SESSAO-ate-2026-09-16.md` (1.179 linhas) e `memory/project_estado_v6_3.md` em pelo menos 20 pontos, tratando-os como autoridade:
- `docs/11-MODULOS.md:9` — "(`memory/project_estado_v6_3.md:98-100`, `memory/arquivo/SESSAO-ate-2026-09-16.md`)"
- `docs/11-MODULOS.md:17` — "Cálculos descritos em `memory/arquivo/SESSAO-ate-2026-09-16.md` (Item 1): MRR = soma de `valor_mensal` dos ativos; LTV = ARPU × tempo médio de vida"
- `docs/10-COMPATIBILIDADES.md:42` — "golden test citado em `memory/arquivo/SESSAO-ate-2026-09-16.md`"
- `docs/10-COMPATIBILIDADES.md:82` — "`memory/arquivo/SESSAO-ate-2026-09-16.md` e `memory/MEMORY.md` registram que a APP_KEY mestra… esteve versionada"

Ou seja: a definição de negócio de **MRR e LTV** — que o código implementa em `reports.routes.ts:242-300` — está registrada numa nota de sessão, não numa especificação.

**O que um dev humano NÃO descobre só com o repositório:**

1. **Por que existem dois backends** e se o PHP pode ser apagado. A infraestrutura prova que nada o executa *nesta stack*; se há uma instância cPanel viva servindo clientes, isso não está em lugar nenhum.
2. **Qual é o servidor certo.** Três IPs conflitantes entre `CLAUDE.md:35`, `CLAUDE.md:320` e `ONBOARDING-DEV.md:111`.
3. **Quais dos 11 SQLs de `backend-node/prisma/sql/` já foram aplicados em produção.** Não há script que os execute, não há checklist no `RUNBOOK.md`, não há tabela de controle. Cada um tem contraparte no `schema.prisma` (verificado em `2026-08-19-whatsapp-queue-retentativa.sql` × `schema.prisma:1066-1075`), então banco novo fica correto — mas o banco existente depende de alguém lembrar.
4. **Que 10 telas do app mobile são stubs** que só abrem o painel web (`mobile/src/screens/placeholders.tsx`).
5. **Onde clonar o repositório.** O onboarding aponta para outro repo, em outra conta.
6. **Por que `public/` é versionado** e por que `vite.config.js:75` usa `emptyOutDir: false` — a decisão está registrada em 15 linhas de comentário no plugin `estaticosDaRaizEmDev()` (`vite.config.js:36-65`), mas não em nenhum doc.

**Contraponto justo:** o código novo é a exceção. `workers/agendador.ts:4-31`, `config/database.ts:8-51`, `config/env.ts:50-84`, `docker-compose.yml:34-40` e `.github/workflows/ci.yml:3-9` explicam as decisões *no ponto onde elas vivem*. Esse é o padrão que resolve o problema — falta aplicá-lo retroativamente.

---

## Problemas encontrados

| # | Severidade | Onde (arquivo:linha) | Problema | Estrago concreto | Sugestão |
|---|---|---|---|---|---|
| 1 | **CRÍTICO** | `public/debug.php` (versionado); `docker/nginx/conf.d/rastor.conf:40-43`, `:108` | O bloco de extensões bloqueadas não inclui `.php`, e o `location /` faz `try_files $uri` — como o arquivo existe no docroot e não há handler PHP, o nginx **entrega o código-fonte**. Idem `public/index.php`, `public/test.php` | `GET https://painel.rastor.com.br/debug.php` devolve 251 linhas de fonte: o token `<TOKEN-DO-DEBUG-REDIGIDO>` (`:5`), a lógica de leitura do `.env` (`:89-105`), a senha de demonstração `<SENHA-DEMO-REDIGIDA>` em texto (`:155`), o DSN PDO e a lista de tabelas críticas (`:132`). Não executa (não há PHP), mas publica o mapa interno num endereço adivinhável | Apagar os 3 arquivos de `public/`. Adicionar `php` à lista de `rastor.conf:40` como defesa em profundidade |
| 2 | **ALTO** | `frontend/src/components/CrudPage.jsx:162-176`; `Tenants.jsx:94-104`; `PlatformPlans.jsx:78-88`; `Vehicles.jsx:257-262` | O modal exige motivo (`disabled={… \|\| !motivoTipo}`) e depois chama `crud.update(id, {status:'inativo'})` / `crud.remove(id)` **sem enviar `motivo_tipo`** | O `client_status_history` fica sem motivo em ~21 telas (todas as que usam `CrudPage`) + Tenants + PlatformPlans + Vehicles. Só `Clients.jsx:515-524` e `VehicleAssembly.jsx:114-118` enviam de fato. O backend só tem o endpoint em `clients.controller.ts:59-65` — auditoria de inativação é ilusória fora de Clientes | Decidir: ou os endpoints passam a aceitar motivo e o front envia, ou o modal para de exigir o que descarta |
| 3 | **ALTO** | `docs/11-MODULOS.md:9`, `:39`, `:130`; `docs/ONBOARDING-DEV.md:123` | Declaram como pendência crítica os 3 workers que **já existem** em `backend-node/src/workers/` | Retrabalho garantido: quem planeja pelo doc reabre trabalho concluído. E quem lê ":39" acredita que a régua nunca dispara sozinha — mecanismo que hoje existe e é ligável por variável de ambiente | Atualizar as 4 afirmações. Adicionar seção "Agendador" apontando para `agendador.ts` e `env.ts:71-111` |
| 4 | **ALTO** | `CLAUDE.md` (todo o arquivo, última alteração no commit de importação) | Descreve o projeto no estado anterior a este repositório: árvore sem `backend-node/`, URL do cPanel (`:272`), deploy por ZIP (`:275`), versão v5.5.0 (`:276`), migrations PHP (`:277`), e **zero menção** a 7 módulos em produção | É o documento que orienta todo agente e todo dev novo. Contradiz a si mesmo (`:40` vs `:272`) e leva a decisões erradas sobre onde mexer e como publicar | Reescrever a partir do estado real, ou reduzir a um ponteiro para `docs/` |
| 5 | **ALTO** | `docs/README.md` (índice) | 10 de 13 links quebrados por deslocamento de −1 após remover `02-BACKEND-PHP.md` do índice sem reflow; `:56`/`:74`/`:77` citam diretório `backend/` inexistente | A porta de entrada da documentação não abre nada. `ONBOARDING-DEV.md` — que tem a numeração certa — nem é citado no índice | Corrigir os 10 links, incluir os 9 arquivos ausentes do índice, resolver a colisão `11-DEPLOY-AUDITORIA-2026-08.md` × `11-MODULOS.md` |
| 6 | **ALTO** | `deploy/vps/deploy.sh:48`; `backend-node/prisma/sql/` (11 arquivos) | Schema aplicado por `prisma db push --accept-data-loss`, sem histórico nem rollback. Os 11 deltas SQL não são executados por nenhum script — grep por `prisma/sql` em `.sh`/`.yml`/`.json` retorna só comentários | Banco novo fica correto (cada delta tem contraparte no `schema.prisma`). **Banco de produção existente depende de alguém lembrar**, sem registro do que já foi aplicado. `--accept-data-loss` num banco povoado pode dropar coluna | Curto prazo: seção no `RUNBOOK.md` + loop no `deploy.sh` (os SQLs são idempotentes, usam `IF NOT EXISTS`). Médio prazo: adotar `prisma migrate` |
| 7 | **ALTO** | `docs/ONBOARDING-DEV.md:9,11,12` | Manda clonar `s5willianmax-design/rastor-v1` na branch `master`; o real é `alfredo1995/rastor-rastreamento-veicular` na `main` | O primeiro passo do onboarding falha. Mesmo erro em `FEATURES.md:22,27` e `deploy/vps/RUNBOOK.md:30` | Corrigir os 4 arquivos |
| 8 | **MÉDIO** | `backend-node/src/modules/integrations/integrations.routes.ts:179` | Complexidade **45**, 82 linhas, 49 statements, aninhamento 5 (`:198`). Testa 6 provedores externos com decriptação, parse de JSON e tratamento de erro no handler | Toda integração nova aumenta a função. Um erro num `case` (ex.: `catch {}` silencioso em `:201`) é invisível na revisão | Extrair `testarConexao()` para o service de cada provedor; o handler vira um mapa `tipo → fn` |
| 9 | **MÉDIO** | `backend-node/src/modules/reports/reports.routes.ts:234-386` | 153 linhas, complexidade 27. MRR, ARPU, ARR, churn, LTV, CAC e cohort calculados inline num handler HTTP | As definições financeiras do produto vivem num route handler, sem service e sem teste unitário (só o smoke de `relatorios.portabilidade.test.ts`). O frontend recalcula suas próprias faixas em `Dashboard.jsx:59,77` — duas fontes para a mesma pergunta | Extrair `reports.service.ts` com funções puras testáveis; frontend consome os números prontos |
| 10 | **MÉDIO** | `backend-node/src/modules/dashboard/dashboard.service.ts:30` | Função `snapshot` com **255 linhas** e 60 statements — o maior corpo do backend | ~18 KPIs num único bloco; mexer num quebra a leitura dos outros e obriga a reler tudo | Quebrar em funções por KPI e compor com `Promise.all` |
| 11 | **MÉDIO** | 35 de 52 `.routes.ts` usam `prisma` diretamente | Não há camada de serviço em 33 dos 51 módulos | Regra de negócio inseparável do transporte HTTP: não dá para chamar de um worker nem testar sem subir o Express. A régua já precisou disso (`dunning.worker.ts` existe separado justamente por isso) | Extrair service ao mexer no módulo, começando pelos 6 da tabela de §6 |
| 12 | **MÉDIO** | `frontend/src/pages/*.jsx` — 11 cópias de `fmtBRL`, 11 de `fmtNum`, 8 de data, 9 de mapa de status, 6 de badge, 4 de toast | `utils/formatting.js` e `utils/ui.jsx` são consumidos por 8 arquivos de 67 | Duas telas exibem o mesmo valor com formatação diferente e ninguém percebe. Já é o caso: os separadores e casas decimais variam entre `Reports.jsx:12` e `Strategic.jsx:11` | Migrar as páginas para `utils/` conforme forem tocadas; regra de lint proibindo `Intl.NumberFormat` fora de `utils/` |
| 13 | **MÉDIO** | `frontend/src/components/CrudPage.jsx:268`; `Vehicles.jsx:276-283`; `Tenants.jsx:154`; `VehicleAssembly.jsx:129` | `let searchTimer = null` declarado no corpo do componente: reinicializa a cada render, então `clearTimeout(searchTimer)` sempre limpa `null` | O debounce **não debounça**: cada tecla dispara uma requisição de listagem. `CrudPage` sozinho serve 21 telas | Trocar por `useRef` |
| 14 | **MÉDIO** | `backend-node/src/config/env.ts` (ausente); `payouts.routes.ts:36`; `settings.routes.ts:20` | `UPLOADS_DIR` lido cru de `process.env` com fallback `/app/storage/uploads`, fora do Zod e de todo `.env.example` | Em dev fora do Docker, upload de logo e anexo de fechamento grava num caminho inexistente. Contorno existe só para os testes (`vitest.config.ts:11`) | Declarar no schema Zod com default por plataforma; documentar no `.env.example` |
| 15 | **MÉDIO** | `backend-node/src/config/env.ts:20-112` | `DATABASE_URL_POSTGRES` não é validada, apesar de `config/database.ts:15` documentá-la | Quebra o contrato do arquivo ("falha duro no boot", `env.ts:7`): com `DB_PROVIDER=postgres` e URL ausente, a API sobe e só falha na primeira query — com a stack já no ar | Adicionar ao schema, obrigatória quando `DB_PROVIDER=postgres` |
| 16 | **MÉDIO** | `.env.docker.example`, `deploy/vps/.env.production.example` (13 variáveis cada) | Não listam nenhuma das 8 `WORKER_*`, nem `TZ`, `DB_PROVIDER`, `TRACKING_SOMENTE_LEITURA`, `PG_*` | Quem sobe VPS por esse molde não sabe que existem jobs agendados — e dois sobem **ligados** (`WORKER_FILA_WHATSAPP`, `WORKER_SYNC_POSICOES`). `docker-compose.yml:111-114` avisa que o que não estiver no bloco não chega ao container | Sincronizar os dois exemplos com `backend-node/.env.example` |
| 17 | **BAIXO** | `backend-node/src/core/status-counts.ts:76` | `withCounts` exportada, documentada, **zero consumidores** (grep em todo `src/`, testes inclusos) | Código morto que sugere um padrão que ninguém segue | Remover |
| 18 | **BAIXO** | `backend-node/tools/map-consumidores.mjs:15` | `const RAIZ = 'c:/Users/Alfredo Gomes/…/rastor-v1'` — caminho absoluto para outro repositório | Quebra ao executar (`TypeError` confirmado). Ninguém além da máquina original consegue rodar | Derivar de `import.meta.url` |
| 19 | **BAIXO** | `frontend/bloco.tmp` (79 linhas, versionado); `api/sql/*.sql` (md5 idêntico a `docker/mariadb/init/`); `deploy/build_zip.ps1`; `frontend/vite.config.js:82-84` | Resíduos versionados | Ruído: um dev novo tenta entender por que existem | Remover |
| 20 | **BAIXO** | `frontend/eslint.config.js:26` — `varsIgnorePattern: '^[A-Z_]'` | Desliga `no-unused-vars` para todo import de componente React | `Reports.jsx:3` importa `Term` sem usar e o lint não vê. Vale para 53 páginas | Restringir o padrão |
| 21 | **BAIXO** | `frontend/src/pages/ApiDocs.jsx:371` | `const baseUrl = window.location.origin + '/sistemas/rastor/rastor_v1'` | A tela de documentação da API mostra ao usuário uma URL base que não existe no domínio atual | Trocar por `/api` |
| 22 | **BAIXO** | `Layout.jsx:21`, `Settings.jsx:119,144`, `Migration.jsx:103`, `Tenants.jsx:703` | 5 `catch {}` vazios | Falha de rede em consulta de CNPJ/CEP some sem sinal; o usuário vê o campo em branco e não sabe por quê | Ao menos um `console.warn` |
| 23 | **MELHORIA** | 45 `no-await-in-loop`, concentrados em `bulk-import.routes.ts` (9), `sync.routes.ts` (7) | Nenhum tem `eslint-disable` com justificativa, ao contrário de `agendador.ts:247` | Não dá para distinguir sequencialidade **intencional** (respeitar rate limit da plataforma) de N+1 acidental. Numa importação de 500 linhas a diferença é minutos vs. segundos | Marcar os intencionais com `eslint-disable-next-line` + motivo; corrigir o resto |
| 24 | **MELHORIA** | `frontend/package.json` | Zero testes no frontend (nenhum vitest/jest, nenhum `*.test.*`) | 53 páginas com regra de negócio (§3) sem rede de proteção. O CI só faz `npm run build` | Começar por testes das funções puras de `utils/` |
| 25 | **MELHORIA** | `public/assets/*` versionado; `frontend/vite.config.js:74-75` (`emptyOutDir: false`) | Build commitado; 3 commits recentes tocaram `frontend/src` sem rebuildar (`6434fda`, `c78d709`, `9886ebd`) | Nesses commits o painel publicado divergiu do fonte. Cada rebuild vira blob de ~950 KB e ponto permanente de conflito de merge | Tirar `public/assets/` do versionamento e gerar no deploy |
| 26 | **MELHORIA** | 33 de 51 módulos sem arquivo de teste próprio | Cobertura desigual | Mitigado de verdade por `nucleo.contratos.test.ts` (piso comum de 10 módulos), `seguranca.multitenant.test.ts` (IDOR com 2 tenants reais), `seguranca.rotas-publicas.test.ts` e `relatorios.portabilidade.test.ts`. Sem teste algum: `bot` (complexidade 31), `client-portal` (público!), `leads`, `migration`, `plates` | Priorizar `client-portal` e `bot` — são superfície pública |

---

## Pendências que não são seguras de mudar sozinho

Estes itens exigem decisão humana ou acesso a informação que não está no repositório. **Não devem ser tocados por refatoração automática.**

1. **Apagar `api/` e o `.htaccess` da raiz.** A infraestrutura deste repositório prova que nada os executa. O que **não** dá para provar daqui: se ainda há uma instância cPanel em `trackmax.com.br/sistemas/rastor/rastor_v1` servindo cliente real. Confirmar fora do repo antes; depois criar uma tag (`legado-php-final`) e remover.

2. **Aplicar os 11 SQLs de `backend-node/prisma/sql/` em produção.** São idempotentes (`IF NOT EXISTS`), mas não há registro do que já foi aplicado. Rodar `prisma db push` no banco de produção é **pior**: `--accept-data-loss` pode dropar coluna. Precisa de conferência manual do estado atual do banco antes.

3. **Ligar `WORKER_REGUA_COBRANCA` ou `WORKER_FATURAS_RECORRENTES`.** `env.ts:79-83` documenta por que nascem desligados: a primeira rodada alcança **todo o passivo de uma vez**, cobra cliente real e bloqueia rastreador, sem desfazer. É decisão de operação com a base conferida — nunca efeito colateral de deploy.

4. **Resolver a divergência do "motivo obrigatório" (Problema #2).** Há dois caminhos incompatíveis: estender os endpoints genéricos para aceitar motivo (mexe em ~21 telas e no schema de histórico) ou remover a exigência do modal (perde intenção de auditoria). É decisão de produto.

5. **Corrigir `CLAUDE.md`.** Reescrever exige saber o que continua verdade sobre a operação — os três IPs conflitantes (`:35`, `:320`, `ONBOARDING-DEV.md:111`) só podem ser resolvidos por quem tem acesso à VPS.

6. **Rotacionar a `APP_KEY`.** `docs/10-COMPATIBILIDADES.md:82` registra que a chave mestra — a que decifra todas as credenciais de integração — esteve versionada. Rotacionar exige recriptografar todo o conteúdo `ENC:` no banco, em ordem, com janela de indisponibilidade. **NÃO VERIFICADO** se ainda está exposta em algum histórico.

7. **Migrar de `db push` para `prisma migrate`.** A primeira migration precisa ser um baseline do banco real de produção, não do `schema.prisma`. Errar isso derruba a produção.

8. **Extrair services dos 33 módulos routes-only.** Faça incrementalmente, ao mexer em cada módulo. Uma refatoração em massa dos 33 sem teste por módulo (§26: 33 não têm teste próprio) troca dívida conhecida por risco desconhecido.
