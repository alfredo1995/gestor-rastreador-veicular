# Validação da documentação contra o código — 16/09/2026

**Escopo:** todo arquivo `*.md` versionado fora de `node_modules/`, conferido
contra o código da árvore de trabalho (branch `alfredo-main`, incluindo as
alterações não commitadas de 16/09/2026: autenticação do webhook do bot e dos
eventos `INVOICE_*` do Asaas, e backup remoto cifrado com GPG).

**Fontes da verdade usadas:** `backend-node/src/app.ts` e `src/modules/*/*.routes.ts`,
`backend-node/prisma/schema.postgres.prisma`, `src/config/env.ts`, `src/workers/**`,
`src/services/**`, `frontend/src/App.jsx`, `frontend/src/pages/**`, `mobile/src/**` e
`mobile/app.json`, `docker-compose.yml`, `docker/`, `deploy/vps/`, `scripts/`,
`.github/workflows/ci.yml`, e o mapa `docs/arquitetura/arquitetura-rastor.json`
(gerado do código e da VPS em 16/09/2026) como conferência cruzada.

**Classificação:**
- **DESATUALIZADO**: era verdade e deixou de ser.
- **DIVERGENTE**: nunca bateu com o código, ou contradiz o próprio documento.
- **REMOVIDO**: a funcionalidade documentada não existe mais.
- **NAO_DOCUMENTADO**: existe no código e faltava no documento.

**Números de referência (código, 16/09/2026):** 374 endpoints em 58 módulos
(373 no mapa JSON + `POST /api/bot/webhook/:tenantId`, criado hoje); 81 models
Prisma em cada um dos dois schemas; 64 páginas e 69 rotas no painel web; mobile
com 6 telas próprias, 26 listagens e 10 placeholders; 4 containers; 12 jobs no
agendador da API (5 ligados em produção, conforme o levantamento da VPS, o que
não dá para verificar no código).

Nas tabelas abaixo, os números de linha dos documentos são **anteriores** à edição.

## Totais

| classificação | documentos editáveis | memory/ (não editados) |
|---|---|---|
| DESATUALIZADO | 108 | 16 |
| DIVERGENTE | 48 | 5 |
| NAO_DOCUMENTADO | 44 | 0 |
| REMOVIDO | 12 | 1 |
| **total** | **212** | **22** |

Segredos em texto puro encontrados: `CLAUDE.md` e `FEATURES.md` (senhas de login — retiradas), `deploy/INSTRUCOES_DEPLOY.md` (senha de banco legado — retirada); em `memory/` (token da API de placas, `DB_UPDATE_TOKEN`, senhas de contas de produção, senha de fallback legado — **não editados, recomendação: rotacionar e remover**). Todos continuam no histórico do git.

## Resumo por documento

| documento | status |
|---|---|
| `CLAUDE.md` | corrigido (seções de estado atual reescritas; histórico preservado) · sinalizado (senhas) |
| `README.md` | corrigido |
| `FEATURES.md` | corrigido · sinalizado (contagens de showroom não verificáveis) |
| `SOBRE.md` | corrigido |
| `documentacao-tecnica.md` | corrigido |
| `docs/00-INVENTARIO.md` … `docs/07-MOBILE.md` (8) | corrigido (retratos de 05/08 mantidos; tabela "O retrato diz / O código diz hoje" no topo) |
| `docs/05-API-ENDPOINTS.md` | corrigido (apêndice com 90 endpoints que faltavam e os removidos) |
| `docs/08-INTEGRACOES.md`, `docs/09-INFRAESTRUTURA-DEPLOY.md`, `docs/10-COMPATIBILIDADES.md`, `docs/ONBOARDING-DEV.md` | corrigido (reescritos) |
| `docs/11-DEPLOY-AUDITORIA-2026-08.md` | corrigido (histórico; nota de estado atual) |
| `docs/11-MODULOS.md`, `docs/12-LIMPEZA-CADASTROS.md`, `docs/API_PORTAL_CLIENTE.md`, `docs/ORIENTACAO.md`, `docs/README.md` | corrigido |
| `docs/13-GUIA-INTEGRACAO-TRACKMAX.md` | corrigido (§11–12) · sinalizado (§1–10 descrevem a plataforma externa) |
| `docs/DICIONARIO-DE-DADOS.md` | ok (gerado; `dicionario-de-dados.mjs --conferir` = em dia, 81 tabelas) |
| `docs/dashboard-design-brief.md` | sinalizado (é do sistema CentralMax, não do RASTOR; aviso no topo) |
| `docs/privacidade/LEIA-ME.md` | corrigido |
| `docs/privacidade/MINUTA-politica-de-privacidade.md` | corrigido (só afirmações factuais; ponto para revisão jurídica) |
| `docs/revisao-2026-08/01`, `02`, `03` | corrigido (nota "Estado em 16/09/2026" com achados resolvidos/abertos; corpo histórico mantido) |
| `backend-node/README.md` | corrigido (reescrito) |
| `backend-node/prisma/modelos/contrato-rastreamento.md` | ok (é o modelo de contrato lido por `seed-contrato.mjs`, não documentação) |
| `api/LEIA-ME.md` | corrigido |
| `deploy/INSTRUCOES_DEPLOY.md` | corrigido · sinalizado (senha do banco cPanel legado removida do texto; segue no histórico do git) |
| `deploy/vps/RUNBOOK.md` | corrigido |
| `mobile/PUBLICACAO.md` | corrigido |
| `site/README.md` | corrigido |
| `frontend/README.md` | corrigido (era o template do Vite) |
| `memory/*.md` (17) | não editados — ver seção própria |

---

## Divergências — documentos da raiz (CLAUDE.md, README, FEATURES, SOBRE, documentacao-tecnica)

| arquivo:linha | afirmação | realidade no código | classificação | ação |
|---|---|---|---|---|
| CLAUDE.md:1 | "RASTOR V6.2" | histórico vai até v6.8.52; `/api/health` devolve `6.0.0-node` fixo (`health.routes.ts:27`) | DESATUALIZADO | título V6.8 + aviso de conferência |
| CLAUDE.md:37 | "com duas empresas" | a tabela logo abaixo lista cinco | DIVERGENTE | corrigido; marcado "não verificável no código" |
| CLAUDE.md:78-82 | stack Node sem 2FA, zod, Sentry, pino | `jose`, `zod`, `@sentry/node`, `pino` (`backend-node/package.json`); 2FA em `modules/auth/totp.routes.ts` | NAO_DOCUMENTADO | adicionado |
| CLAUDE.md:84-95 | PHP legado (sem citar WAF) | WAF/scanner do PHP não portados; Node só tem rate limit por rota, fail-open (`core/security.ts`) | NAO_DOCUMENTADO | adicionado |
| CLAUDE.md:99 | "PWA standalone: manifest, service worker offline" | `public/sw.js` é kill switch; `frontend/src/main.jsx:14` desregistra SW | DESATUALIZADO | corrigido |
| CLAUDE.md:107 | mobile "30+ telas portadas" | 6 telas próprias + 26 listagens (`screens/listings.tsx`) + 10 placeholders; app não publicado | DESATUALIZADO | corrigido |
| CLAUDE.md:113-114 | `DB_PROVIDER` decide o banco | default continua `mysql` em `config/env.ts:68` e `docker-compose.yml` | NAO_DOCUMENTADO | armadilha documentada |
| CLAUDE.md:118-119 | dois schemas Prisma | sem `prisma migrate`: `db push` + deltas `prisma/sql/` via `prisma/migrar.mjs` e `.manifesto` | NAO_DOCUMENTADO | adicionado |
| CLAUDE.md:121 | VPS `169.58.49.81` | correto; faltava dizer que `161.97.163.168` saiu de uso | NAO_DOCUMENTADO | adicionado |
| CLAUDE.md (ausente) | jobs/agendador | 12 jobs em `workers/agendador.ts` (defaults no `docker-compose.yml`); 5 ligados em produção (levantamento VPS) | NAO_DOCUMENTADO | tabela adicionada |
| CLAUDE.md (ausente) | cron do host | `scripts/cron.d-rastor`: backup 15 3, restauração 40 3 dom, vigia */5; relógio do host, `CRON_TZ` não funciona (comentário :17-48) | NAO_DOCUMENTADO | adicionado |
| CLAUDE.md (ausente) | integrações | 20 integrações (Efí, Cora, Inter, Mercado Pago, CaptureServices, ZapMax, SMS, IBGE, Telegram, Sentry…); provedor WhatsApp padrão = `wppconnect` (`services/whatsapp/provedor.ts:70`) | NAO_DOCUMENTADO | lista adicionada |
| CLAUDE.md:129-130 | deploy = `git archive` + `compose up --build api` | processo oficial é `./deploy/vps/deploy.sh` (push + deltas + seed); `up --build` sozinho pula os deltas | DESATUALIZADO | corrigido |
| CLAUDE.md (ausente) | backup | `scripts/backup-banco.sh:186-231`: cópia remota só cifrada (GPG) com `BACKUP_REMOTO_CIFRADO` + `BACKUP_CHAVE_ARQUIVO`; `BACKUP_REMOTO` recusado | NAO_DOCUMENTADO | adicionado |
| CLAUDE.md:135-263 | estrutura só com `api/` (PHP) e `frontend/` | `backend-node/`, `mobile/`, `site/`, `scripts/`, `deploy/vps/`, `docker/`, `docs/arquitetura/`, `.github/` ausentes | DESATUALIZADO | árvore reescrita |
| CLAUDE.md:160 | "40 Controllers" PHP | 41 arquivos em `api/controllers/` | DIVERGENTE | corrigido |
| CLAUDE.md:225 | `vite.config.js` base `/sistemas/rastor/rastor_v1/` | `base: '/'` (`frontend/vite.config.js:72`) | DESATUALIZADO | corrigido |
| CLAUDE.md:229 | cupertino.css "700+ lines" | 2743 linhas | DESATUALIZADO | corrigido |
| CLAUDE.md:238 | "30+ páginas" | 64 páginas, 69 rotas (`App.jsx`) | DESATUALIZADO | corrigido |
| CLAUDE.md:265 | "API Endpoints (195+ rotas)" com handlers PHP | 374 endpoints em 58 módulos Node | DESATUALIZADO | seção reescrita com resumo + ponteiro para o JSON |
| CLAUDE.md:273 | `POST /api/bot/webhook` público funcionando | responde 410 (`bot.routes.ts:191`); novo `POST /api/bot/webhook/:tenantId` com token `x-webhook-token`/`?token=` (`:199`) | DESATUALIZADO | corrigido |
| CLAUDE.md:272 | `POST /api/webhooks/payments` sem detalhe | token exigido também para `INVOICE_*` (`webhooks.routes.ts:150-170`); existe `/webhooks/cobranca/:gateway/:tenantId` (`:109`) | NAO_DOCUMENTADO | adicionado |
| CLAUDE.md:291 | `POST /devices/{id}/assign` | não existe (`devices.routes.ts:11-18`) | REMOVIDO | nota "não existem no Node" |
| CLAUDE.md:292 | service-orders "cancel" | `/service-orders/:id/cancel` não existe | REMOVIDO | idem |
| CLAUDE.md:315 | `/api/bot/config` GET/PUT | GET devolve também `webhook_url` e `webhook_token_cadastrado` (`bot.routes.ts:322-326`) | NAO_DOCUMENTADO | adicionado |
| CLAUDE.md:326 | `/sync/*` = status, test, execute | também clients, geofences, device, platform-user (`sync.routes.ts:595-1006`) | DESATUALIZADO | coberto pelo resumo |
| CLAUDE.md:328 | `/migration/*` plataformas, test, read, execute | reais: platforms, test-connection, read-tables, rastor-tables, mapping, execute (`migration.routes.ts:191-310`) | DIVERGENTE | nota adicionada |
| CLAUDE.md (ausente) | módulos novos | agenda, auditoria, cobranças, dunning, empresa, fiscal, leads, nps, payouts, preços, privacidade, reajuste, referrals, sms, 2FA… | NAO_DOCUMENTADO | lista de módulos |
| CLAUDE.md (ausente) | paginação | `per_page` default 20, máx. 1000 (`utils/pagination.ts:22`) | NAO_DOCUMENTADO | adicionado |
| CLAUDE.md:335 | vendedor = cadastro/comissões | vendedor também cria/edita/exclui vendedores (`sellers.routes.ts:19-22`) | NAO_DOCUMENTADO | anotado |
| CLAUDE.md:339 | "80 tabelas, 1.066 colunas" | 81 models; dicionário gerado diz 81 tabelas / 1075 colunas | DESATUALIZADO | corrigido (colunas: remete ao dicionário) |
| CLAUDE.md:351 | "Schema: `api/sql/rastor_v2_schema.sql`" | `backend-node/prisma/schema.postgres.prisma` + `schema.prisma` | DESATUALIZADO | corrigido |
| CLAUDE.md:353-374 | `user_permissions`, `user_sessions`, `client_contacts`, `vehicle_documents`, `sms_templates`, `billing_providers`, `audit_logs`, `api_logs`, `files` | nenhuma existe no schema Prisma | REMOVIDO | removidas e registradas no texto |
| CLAUDE.md (ausente) | tabelas Node | `tenant_parametros`, `catalogo_pacotes`, `tenant_assinaturas`, `consumo_eventos`, `totp_codigos_de_resgate`, `referrals`, `nps_responses`, `payouts`, `dunning_*`, `fiscal_*`, `trilha_de_auditoria`, `atos_do_sistema`, `job_runs`, `fila_de_sincronizacao`, `sms_queue`… | NAO_DOCUMENTADO | índice por assunto refeito (81) |
| CLAUDE.md:376-382 | "Deploy e Servidor": cPanel, PHP 8.1, v5.5.0, migrations.php | nada disso está no ar | DESATUALIZADO | seção rotulada como legado |
| CLAUDE.md:413 | `scripts/criar-empresas-de-teste.mjs` | caminho real `backend-node/scripts/criar-empresas-de-teste.mjs` | DIVERGENTE | corrigido |
| CLAUDE.md:420-422 | senha em texto puro das empresas de teste 3/4/5 | são logins de PRODUÇÃO; valor também em `backend-node/scripts/criar-empresas-de-teste.mjs:51,59,67` | DIVERGENTE (segredo) | valor retirado; recomendação de trocar a senha |
| CLAUDE.md:430-440 | convenções PHP (`Validator::check`, `Response::success`) | Node: zod, `core/response.ts` (`success`, `paginated`, `HttpError`), `requireAuth/requireTenant/requireProfile` | DESATUALIZADO | convenções Node escritas; PHP só como leitura |
| README.md:36,42-43 | banco MariaDB; 3 containers | PostgreSQL 16 ativo; 4 containers | DESATUALIZADO | corrigido |
| README.md:45 | "Cache não há" | caches em memória (tokens OAuth `services/billing/cache-de-token.ts`, transportes SMTP) e tabela `plate_cache` | DIVERGENTE | corrigido |
| README.md:47-48 | rotinas "não no crontab" | backup, restauração e `vigia.sh` rodam no cron do host | DIVERGENTE | corrigido |
| README.md:56-57 | mobile; banco "PostgreSQL" | mobile não publicado; MariaDB como plano de volta | NAO_DOCUMENTADO | adicionado |
| README.md:62-75 | estrutura sem `site/`, `scripts/`; `deploy/` genérico | pastas existem; runbook em `deploy/vps/` | NAO_DOCUMENTADO | corrigido |
| README.md:89 | `docker compose up -d postgres` direto | compose interpola o arquivo inteiro e exige `DB_ROOT_PASSWORD`, `DB_PASSWORD`, `APP_URL` (`docker-compose.yml:26,29,139`) — sem `.env` na raiz nenhum comando roda | DIVERGENTE | passo `cp .env.docker.example .env` adicionado |
| README.md:189-191 | "`main` é a branch que vai para produção" | produção recebe `git archive` manual; sem `.git` em `/opt/rastor`; commit visível em `/api/health` | DIVERGENTE | corrigido |
| README.md:198 | testes falham por "MariaDB local sem seed" | suíte e CI usam PostgreSQL (`.github/workflows/ci.yml:26-131`) | DESATUALIZADO | corrigido |
| README.md:200 | "Service worker antigo" | não há SW ativo (kill switch) | DESATUALIZADO | corrigido |
| FEATURES.md:4 | "Versão atual v6.3.0" | código na v6.8.x | DESATUALIZADO | corrigido |
| FEATURES.md:18,20 | MariaDB 60+ tabelas; VPS Contabo | PostgreSQL 16, 81 tabelas; VPS 169.58.49.81 | DESATUALIZADO | corrigido |
| FEATURES.md:28-34 | receita local sem banco | API não sobe sem banco/`.env` | DIVERGENTE | ponteiro para README/ONBOARDING |
| FEATURES.md:40-43 | `ssh root@161.97.163.168` + `restart web` | VPS antiga fora de uso; `deploy.sh`; `public/` é bind mount ro | DESATUALIZADO | corrigido |
| FEATURES.md:66 | `/tracking` "placeholder" | mapa Leaflet (`components/MapaDispositivos.jsx`, `Tracking.jsx:457`) | DESATUALIZADO | corrigido |
| FEATURES.md:48-104 | lista de páginas | faltavam `/cobrancas`, `/reajustes`, `/billing/asaas`, `/fiscal`, `/whatsapp/massa`, `/sms`, `/comissoes`, `/fechamentos/indicadores`, `/fechamentos/pontos`, `/auditoria`, `/privacidade`, `/info-updates`, `/minha-conta`, `/admin/precos`, `/admin/observabilidade`, portais contrato/fatura/conferir (`App.jsx`) | NAO_DOCUMENTADO | adicionadas |
| FEATURES.md:101 | `/portal/cliente/...` tela | não há rota no `App.jsx`; portal é só API `/api/portal/*` | DIVERGENTE | corrigido |
| FEATURES.md:77 | régua "Worker dispara" | canais incluem SMS; job `regua-cobranca` default desligado | NAO_DOCUMENTADO | corrigido |
| FEATURES.md:227 | payouts | faltavam `GET /payouts/:id/comprovante` e `/nf` | NAO_DOCUMENTADO | adicionados |
| FEATURES.md:251-253 | `Admin@2025`, `Super@2025`, `Instalador@2025` | as duas primeiras não valem (CLAUDE.md, conferido 28/08); `instalador@` não é criado por nenhum seed | DIVERGENTE (segredo) | senhas retiradas |
| FEATURES.md:330-343 | worker WhatsApp, cron da régua e faturas recorrentes "não existem"; `audit_logs` | existem `workers/fila-whatsapp.ts`, `regua-cobranca`, `workers/faturas-recorrentes.ts`; auditoria = `trilha_de_auditoria`; backup existe | DESATUALIZADO | nota de estado atual (texto v6.3 mantido) |
| FEATURES.md:258-274 | contagens do showroom | dado de banco demo | — | sinalizado "não verificável no código" |
| SOBRE.md:9 | "API REST documentada" para terceiros | só a API do Portal do Cliente é para terceiros | DIVERGENTE | corrigido |
| SOBRE.md:37 | clientes abrem chamados | tickets são abertos no painel pela equipe | DIVERGENTE | corrigido |
| SOBRE.md:46,74 | "technical history" | tabela não existe; histórico em `device_assignments` | REMOVIDO | corrigido |
| SOBRE.md:48,92,95 | posições em tempo real; comandos engineStop/engineStart/reset/status | sync periódico (job 120s); `POST /tracking/command` sem tela (`tracking.routes.ts:160-185`) | DIVERGENTE | corrigido |
| SOBRE.md:53 | bloqueio `disabled=true` via Traccar; WPPConnect/Wuzapi | suspensão via `dunning.bloqueio.ts`; ZapMax também; SMS | DESATUALIZADO | corrigido |
| SOBRE.md:56,108,207 | gateways Asaas, MercadoPago, PayTrackMax; boleto automático | + Efí, Cora, Inter (`services/billing/registro.ts`); emissão automática opcional (`FATURAS_EMITEM_COBRANCA=false`) | DESATUALIZADO | corrigido |
| SOBRE.md:57,106-107 | subscriptions com renovação automática; payment links | sem módulo de renovação; só leitura no portal e fatura pública | DIVERGENTE | corrigido |
| SOBRE.md:113 | webhook público do bot | por empresa, com token | DESATUALIZADO | corrigido |
| SOBRE.md:115 | tickets com anexos | sem anexo em `support-tickets` | DIVERGENTE | removido |
| SOBRE.md:125 | tooltips "em todos os termos" | componente `Term` usado em 7 páginas | DIVERGENTE | corrigido |
| SOBRE.md:158 | 12 planos (6 TrackMax + 6 Traccar) | `seed-precos.mjs`: 18 faixas e 10 pacotes | DESATUALIZADO | corrigido |
| SOBRE.md:161 | exemplos em cURL, JavaScript, PHP, Python, Java | `ApiDocs.jsx`: cURL, JavaScript, Kotlin, Dart | DIVERGENTE | corrigido |
| SOBRE.md:170-173 | "12 automações em 4 canais" | tela Automações mostra jobs do agendador (`Automations.jsx`) | DIVERGENTE | corrigido |
| SOBRE.md:180 | MariaDB, 60+ tabelas | PostgreSQL 16, 81 tabelas | DESATUALIZADO | corrigido |
| SOBRE.md:187,192-193 | WAF inline no nginx; scanner runtime; audit logs/API logs | nginx só com headers/CSP e bloqueio de arquivos (`docker/nginx/conf.d/snippets/seguranca.conf`); sem scanner; trilha de auditoria | DIVERGENTE | corrigido |
| SOBRE.md:196 | SW com shell offline | kill switch | DESATUALIZADO | corrigido |
| SOBRE.md:212-216 | worker WhatsApp, régua, faturas "planejados" | implementados, ligados por instalação | DESATUALIZADO | corrigido |
| SOBRE.md (ausente) | 2FA, NFS-e, SMS, reajuste IPCA, vigia | existem no código | NAO_DOCUMENTADO | adicionados |
| documentacao-tecnica.md:5,13-45 | "Esta pasta" + caminhos `00-INVENTARIO.md`… | arquivo está na raiz; docs em `docs/` | DIVERGENTE | caminhos `docs/...` |
| documentacao-tecnica.md:38 | integrações = Traccar, Asaas, MercadoPago, WhatsApp, SMTP, wdapi2 | 20 integrações | DESATUALIZADO | corrigido |
| documentacao-tecnica.md:43-45 | mapa `arquitetura-rastor.*` "nesta pasta" | atual em `docs/arquitetura/`; os soltos em `docs/` são a versão antiga | DIVERGENTE | corrigido |
| documentacao-tecnica.md (ausente) | ORIENTACAO, ONBOARDING, DICIONARIO, RUNBOOK | existem | NAO_DOCUMENTADO | índice ampliado |

---

## Divergências — docs/00 a docs/07

| arquivo:linha | afirmação | realidade no código | classificação | ação |
|---|---|---|---|---|
| 00..07:9 (aviso nos 8) | verdade do banco no CLAUDE.md | PostgreSQL 16 em produção (`config/database.ts:56`); default `mysql` | DESATUALIZADO | tabela "O retrato diz / O código diz hoje" no topo |
| 00:58-65 | 48 módulos, ~274 endpoints, 6 services, 56 models, ~13,1 mil linhas | 58 módulos, 60 `*.routes.ts`, 374 endpoints, 34 arquivos de service, 81 models ×2, ~53,2 mil linhas + 187 testes | DESATUALIZADO | tabela do topo |
| 00:70-74 | 48 páginas, 7 componentes, 4 utils | 64 / 20 / 8; `leaflet` | DESATUALIZADO | tabela do topo |
| 00:80 | 8 componentes-base mobile | 9 (`QuadroDeAssinatura.tsx`) | DESATUALIZADO | tabela do topo |
| 00:37-38 | 450 arquivos versionados | 915 | DESATUALIZADO | tabela do topo |
| 00:85, 01:52-54 | PHP ainda no cPanel; dois backends equivalentes | PHP não roda; nginx nega `*.php` (`rastor.conf:61`) | DESATUALIZADO | nota + tabela |
| 01:63 | PWA com SW offline | kill switch (`public/sw.js`, `main.jsx:12-16`) | DIVERGENTE | corrigido |
| 01:71,101,136 | MariaDB, ~56 tabelas, 3 serviços | PostgreSQL 16, 81 tabelas, 4 serviços | DESATUALIZADO | corrigido (diagramas) |
| 01:38 | super_admin ignora checagem de tenant | só em `requireTenant`; `requireProfile` sem bypass (`middleware/profile.ts:11`) | DIVERGENTE | tabela do topo |
| 01:111, 03:111, 05:66, 05:495 | `POST /bot/webhook` público | 410 (`bot.routes.ts:191`); `/bot/webhook/:tenantId` com token (`:199`) | DESATUALIZADO | linhas reescritas |
| 01:132-137, 03:251-260 | serviços externos = Traccar, Asaas, WhatsApp, e-mail | + Efí, Cora, Inter, Mercado Pago, ZapMax, CaptureServices, SMS, IBGE, Telegram, Sentry | NAO_DOCUMENTADO | tabela + diagramas |
| 01 (ausente) | agendador | 12 jobs (`workers/agendador.ts`, iniciado em `server.ts`) | NAO_DOCUMENTADO | tabela do topo |
| 02:24 | PHP "ainda roda no cPanel/LiteSpeed" | não roda | DESATUALIZADO | corrigido |
| 02:41 | rewrite em `.htaccess:109` | hoje `.htaccess:190`; arquivo diz que não protege nada | DESATUALIZADO | corrigido |
| 02:310,318 | nº de migrations e tabela de controle "não determinados" | 28 migrations; `rastor_migrations` (`api/migrations.php:557-619`) | NAO_DOCUMENTADO | resolvido no texto |
| 03:24 | versão em `health.controller.ts` | `health.routes.ts:27`; `/api/health` traz `codigo.commit` | DIVERGENTE | corrigido |
| 03:87 | `trust proxy` = 1 | 2 (`app.ts:83`) | DESATUALIZADO | corrigido |
| 03:221 | login sem rate limit | 5/IP/5min e 10/e-mail/15min (`auth.controller.ts:27-39`); 2FA (`:106`) | DESATUALIZADO | corrigido |
| 03:46-50 | boot: bigint → createApp → listen | Sentry primeiro, `iniciarAgendador()`, `pararAgendador()` no shutdown (`server.ts`) | DESATUALIZADO | tabela do topo |
| 03:105-115 | routers públicos | + trilha de auditoria, `faturaPublicaRouter`, `/contracts/verificar`, `/webhooks/cobranca/:gateway/:tenantId`, `/health/vigia`, motivo da ação | NAO_DOCUMENTADO | tabela do topo |
| 03:123-176 | 48 módulos, ~283 rotas | 58 módulos, 374 endpoints | DESATUALIZADO | tabela do topo |
| 03:165 | webhooks com 1 rota | 2 rotas; `PAYMENT_*` e `INVOICE_*` com token (`webhooks.routes.ts:109,137`) | DESATUALIZADO | corrigido |
| 03:270-287 | 12 variáveis de ambiente | 106 chaves em `env.ts` | DESATUALIZADO | tabela do topo |
| 03:243 | um cliente Prisma | dois, escolhidos por `DB_PROVIDER` (`config/database.ts`) | DESATUALIZADO | tabela do topo |
| 03:34, 03:305-306 | engines >=22.0.0, undici ^6, nodemailer ^8 | >=22.19.0, undici ^8, nodemailer ^9, vitest ^4, @sentry/node ^10 | DESATUALIZADO | tabela do topo |
| 04:26-35 | só MariaDB, 56 models | 2 schemas mantidos à mão, 81 models cada (`schema.postgres.prisma:1-20`) | DESATUALIZADO | nota + tabela |
| 04:164 | só 2 `@relation`, demais vínculos lógicos | 4 `@relation`; FKs reais em `prisma/sql/repetiveis/03-*` e `04-*` | DIVERGENTE | tabela do topo |
| 04:248-286 | migrations via `migrations.php`; seeds em `docker/mariadb/seeds` | `db push` + `migrar.mjs` (51 SQL) + `schema_migrations`; pasta de seeds apagada (commit `ca30f23`) | REMOVIDO | nota + tabela |
| 04:300 | `reports`, `plan_vehicle`, `rate_limits` fora do Prisma | os três são models | DESATUALIZADO | tabela do topo |
| 05:161 | `POST /devices/:id/assign` | removida em 25/08 (`devices.routes.ts:19`) | REMOVIDO | linha riscada |
| 05:203 | `POST /service-orders/:id/cancel` | removida em 25/08 (`service-orders.routes.ts:34`) | REMOVIDO | linha riscada |
| 05:338 | `GET /sms/balance` | removida em 25/08 (`sms.routes.ts:76`) | REMOVIDO | linha riscada |
| 05:535-539 | `/admin/fiscal/{pacotes,contratos,consumo}` | removidas (commit `54d4622`); hoje `/admin/precos/*`, `/admin/assinaturas/*` | REMOVIDO | seção substituída |
| 05:543-545 | `INVOICE_*` aceitos sem token | token exigido desde 16/09 (`webhooks.routes.ts:150-170`) | DESATUALIZADO | corrigido |
| 05:67 | `/webhooks/payments` único webhook de pagamento | + `POST /webhooks/cobranca/:gateway/:tenantId` (`:109`) | NAO_DOCUMENTADO | linha adicionada |
| 05:344 | `GET /bot/config` só config | + `webhook_url`, `webhook_token_cadastrado` (`bot.routes.ts:310`) | NAO_DOCUMENTADO | corrigido |
| 05 (todo) | catálogo "de todos" os endpoints | 90 endpoints reais faltavam (2FA, users, empresa, preços, cobranças, auditoria, privacidade, reajuste, sync, chips, subrotas de OS…) | NAO_DOCUMENTADO | apêndice por módulo |
| 06:26,190 | sem biblioteca de mapa | `leaflet` + `MapaDispositivos.jsx` (`Tracking.jsx:2`) | DIVERGENTE | corrigido |
| 06:48 | qualquer 401 desloga | tenta refresh único em `/api/auth/refresh` (`api.js:28-108`) | DESATUALIZADO | corrigido |
| 06:63-70 | 3 rotas públicas | 7 (`App.jsx:90-102`) | DESATUALIZADO | tabela do topo |
| 06:73-124 | rotas autenticadas | ~15 novas (`/cobrancas`, `/fiscal`, `/auditoria`…); `/api-docs` de empresa saiu | DESATUALIZADO | tabela do topo |
| 06:176-177 | login/logout só locais | login com 2FA (`AuthContext.jsx:100`); logout chama `POST /auth/logout` | DESATUALIZADO | tabela do topo |
| 06:24,141,182 | css ~2189 linhas, CrudPage ~560, `per_page` 15 | 2743, 1374, `perPage` configurável | DESATUALIZADO | tabela do topo |
| 07:392 | sem captura de câmera | `expo-image-picker` + assinatura (`InstallerOSDetailScreen.tsx:91-139`) | DIVERGENTE | corrigido |
| 07:377 | axios ^1.16.0, lista de dependências | axios ^1.20.0 + `expo-file-system`, `expo-image-picker`, `expo-sharing`, `react-native-svg` | DESATUALIZADO | tabela do topo |

---

## Divergências — docs/08 a docs/13, portal, onboarding, orientação, privacidade

| arquivo:linha | afirmação | realidade no código | classificação | ação |
|---|---|---|---|---|
| 08-INTEGRACOES:193-203 | fila de WhatsApp sem consumidor | `workers/fila-whatsapp.ts` (30 s, backoff) | DESATUALIZADO | reescrito (produção: desligado, levantamento VPS) |
| 08-INTEGRACOES:168 | Mercado Pago e PayTrackMax sem conferir origem | HMAC `x-signature` (MP) e token (PayTrackMax); sem token recusa (`webhooks.routes.ts:234`) | DESATUALIZADO | corrigido |
| 08-INTEGRACOES:166 | Asaas sem token cadastrado aceito | recusa, salvo `WEBHOOK_PAGAMENTO_SEM_TOKEN=true` (`:247`) | DESATUALIZADO | corrigido |
| 08-INTEGRACOES (ausente) | `INVOICE_*` do Asaas | token conferido (`webhooks.routes.ts:162`) | NAO_DOCUMENTADO | documentado |
| 08-INTEGRACOES (ausente) | webhook do bot por empresa | `bot.routes.ts:191,199,310` | NAO_DOCUMENTADO | documentado |
| 08-INTEGRACOES (ausente) | Efí, Cora, Inter, MP, `/webhooks/cobranca`, CaptureServices, ZapMax, IBGE, Telegram, Sentry | `services/billing/registro.ts`, `services/fiscal/*`, `zapmax-service.ts`, `ipca-do-ibge.ts`, `observabilidade/*` | NAO_DOCUMENTADO | documentado |
| 08-INTEGRACOES:274-275 | BrasilAPI/ViaCEP em `Settings.jsx` | `Clients.jsx`, `components/CadastroEmpresa.jsx`, `utils/cep.js` | DESATUALIZADO | corrigido |
| 08-INTEGRACOES:88 | banco MariaDB | PostgreSQL | DESATUALIZADO | corrigido |
| 08-INTEGRACOES (ausente) | provedor padrão WhatsApp | `provedor.ts:70` = `wppconnect` | NAO_DOCUMENTADO | documentado |
| 09-INFRA:24,32-46 | 3 serviços; api depende só do MariaDB | 4 serviços; api depende dos dois bancos | DESATUALIZADO | reescrito |
| 09-INFRA:71-72,101 | produção MariaDB; cPanel vivo; vizinho vl01 | 169.58.49.81, Postgres; PHP morto; vizinhos tec/portal-tags | DESATUALIZADO | reescrito |
| 09-INFRA:110-131 | 13 variáveis | ~63 no `.env.docker.example` | DESATUALIZADO | tabela por grupo |
| 09-INFRA:143-148 | `run-seeds.sh`, `nginx-painel.rastor.com.br.conf`, deploy em 6 passos | não existem; `nginx-painel.modelo.conf` e `deploy.sh` reescrito | REMOVIDO | reescrito |
| 09-INFRA:50 | Dockerfile gera um cliente Prisma | gera os dois + CLI + COMMIT | DESATUALIZADO | corrigido |
| 09-INFRA (ausente) | 12 jobs, cron no relógio do host, backup GPG | `agendador.ts`, `cron.d-rastor`, `backup-banco.sh:186-207` | NAO_DOCUMENTADO | documentado |
| 10-COMPAT:30-38 | Node >=22.0, bcrypt ^5, nodemailer ^8, undici ^6 | >=22.19.0, ^6.0.0, ^9.0.5, ^8.10.0 | DESATUALIZADO | corrigido |
| 10-COMPAT:40,92 | MariaDB; SW com cache offline | Postgres 16; kill switch | DESATUALIZADO | corrigido |
| 10-COMPAT:63-76 | limites do cPanel; "sem workers" | só para o legado; há agendador | DESATUALIZADO | reescrito |
| 10-COMPAT:99 | lockfiles "não determinado" | 4 `package-lock.json` versionados | DIVERGENTE | corrigido |
| 11-DEPLOY-AUD:305-310 | postgres atrás de profile; 61 models | sem profile; 81 models | DESATUALIZADO | nota de estado atual |
| 11-MODULOS:56 | bloqueio em `dunning.routes.ts`; canais whatsapp/email/sistema | `dunning.worker.ts` (inclui SMS) e `dunning.bloqueio.ts` | DESATUALIZADO | corrigido |
| 11-MODULOS:58 | régua ligada em produção | desligada (levantamento VPS) | DIVERGENTE | corrigido e marcado |
| 11-MODULOS:95,105,129 | payouts sem comprovante/nf; portal sem fatura pública; sync = 3 rotas | existem; 7 rotas de sync | NAO_DOCUMENTADO | corrigido |
| 11-MODULOS:149 | pendências worker WhatsApp / régua / recorrentes | existem | DESATUALIZADO | corrigido |
| 12-LIMPEZA:14-28 | sem backup; cron `0 3`; só mysqldump | pg_dump + mysqldump; cron `15 3` com `bash` | DESATUALIZADO | corrigido |
| 12-LIMPEZA:35-66 | `docker compose exec api node tools/limpar-cadastros.mjs` | runtime do Dockerfile não copia `tools/` — comando falha | DIVERGENTE | aviso adicionado |
| 13-GUIA:411-485 | bloqueio em `dunning.routes.ts`; `deleteDevice` sem chamador; sem simulação/fila | `dunning.bloqueio.ts:138`; `deleteDevice` em `vehicles.service.ts:376` e `fila-plataforma.ts:101`; `dry_run`, fila, `TRACKING_SOMENTE_LEITURA` | DESATUALIZADO | corrigido |
| 13-GUIA (ausente) | `enableUser`/`disableUser` | PUT parcial (`traccar-service.ts:221-222`), sem chamador | NAO_DOCUMENTADO | sinalizado |
| 13-GUIA:446 | `docs/03-API.md` | não existe | DIVERGENTE | sinalizado |
| API_PORTAL:7,513-715 | base `trackmax.com.br/sistemas/rastor/rastor_v1` | `painel.rastor.com.br/api` | DESATUALIZADO | corrigido (7 ocorrências) |
| API_PORTAL:692-697 | "não há rate limiting" | 60/IP e 200/token a cada 5 min, 429 (`client-portal.routes.ts:28,39`) | DIVERGENTE | corrigido |
| API_PORTAL:80-90,155-310 | formato do meta/campos da fatura | `response.ts:36`; campos PIX/parcela; sem JOIN de cliente | DESATUALIZADO | corrigido |
| API_PORTAL:701-709 | token consultável | só hash; exibido uma vez (`tenants.service.ts:456-465`) | DESATUALIZADO | corrigido |
| ONBOARDING:35,62-66 | MariaDB; `db push` mysql; 331 testes | Postgres (`db:schema`, `db:migrar`, `db:semear`); ~187 arquivos de teste | DESATUALIZADO | reescrito |
| ONBOARDING:109-135 | topologia webserver-chr5/tmax-rastor, SSH em IP:porta, 3 containers | 169.58.49.81, 4 containers | DIVERGENTE | reescrito; host/porta SSH retirados |
| ONBOARDING:111-116 | deploy do frontend por scp | `git archive` + `public/` versionado | DESATUALIZADO | corrigido |
| ONBOARDING:142-144 | 5 jobs; faltam rate limit de login e HMAC | 12 jobs; ambos existem | DESATUALIZADO | corrigido |
| ORIENTACAO:102-104 | `deploy.sh` reescreve senha do super_admin | não sobrescreve (`deploy.sh:220-222`) | DESATUALIZADO | reescrito como histórico |
| ORIENTACAO:296-298 | 684 testes; CI MariaDB × PostgreSQL | só Postgres (`ci.yml:37-40`) | DESATUALIZADO | corrigido |
| ORIENTACAO:341-349 | 2 relações; sem UNIQUE de placa/IMEI/CPF | `prisma/sql/repetiveis/03,04,06` | DESATUALIZADO | corrigido |
| ORIENTACAO:431-437 | 5 jobs, régua ligada | 12 jobs, régua desligada por padrão | DESATUALIZADO | tabela refeita |
| ORIENTACAO:445-465 | 2 itens no cron; caminho absoluto exige +x | 3 itens com `bash`, relógio do host | DESATUALIZADO | corrigido |
| ORIENTACAO:481-484 | README com links mortos; sem README na raiz | links ok; README existe | DESATUALIZADO | removido |
| ORIENTACAO:531-533 | CLAUDE.md congelado sem backend-node | cobre até v6.8.52 | DESATUALIZADO | suavizado |
| docs/README:24-26,93-94,100-103 | índice quebrado; `arquitetura-rastor.*` na raiz de docs; `backend/src/routes` | `docs/arquitetura/`; `backend-node/src/modules` | DIVERGENTE | corrigido |
| privacidade/LEIA-ME:77-78 | falta worker de retenção e trilha | `workers/retencao-de-dados.ts`; `trilha_de_auditoria` + `/api/auditoria` | DESATUALIZADO | corrigido |
| privacidade/LEIA-ME:64 | três prazos | quatro (`retencao_nps_dias`, `empresa.catalogo.ts:562`) | DESATUALIZADO | corrigido |
| MINUTA:94-98 | rotina não bloqueia rastreamento sozinha | régua suspende rastreamento e cancela cliente quando ligada | DIVERGENTE | corrigido (revisão jurídica) |
| MINUTA:104,173-176 | `{{retencao_cadastro}}`; falta trilha; "25 testes" | parâmetro inexistente; trilha existe | DIVERGENTE | corrigido |
| dashboard-design-brief (todo) | brief de dashboard | descreve o CentralMax, não o RASTOR | DIVERGENTE | aviso no topo |

---

## Divergências — subprojetos, deploy e revisões de 2026-08

| arquivo:linha | afirmação | realidade no código | classificação | ação |
|---|---|---|---|---|
| backend-node/README:1-5 | backend "em migração"; PHP atende produção | Node em produção; PHP não roda | DESATUALIZADO | reescrito |
| backend-node/README:14,32-33,40 | Prisma introspecta MariaDB; esquema único | dois schemas; `db push` (`db:schema`); Postgres | DIVERGENTE | corrigido |
| backend-node/README:58-63 | tenants/clients/vehicles TODO; 37 módulos restantes | 58 módulos montados em `app.ts` | REMOVIDO | corrigido |
| backend-node/README:79 | `DATABASE_URL` MariaDB | `DB_PROVIDER=postgres` + `DATABASE_URL_POSTGRES` (`env.ts:54,379`) | DESATUALIZADO | corrigido |
| backend-node/README:97-100 | 3 containers; `http://localhost/` | 4; web em `127.0.0.1:8080` (`docker-compose.yml:273`) | DESATUALIZADO | corrigido |
| backend-node/README:102-113 | lista de comandos | faltavam `db:schema`, `db:migrar`, `db:semear*`, `docs:dicionario`, `loadtest`, `analyze`, `map-modules` | NAO_DOCUMENTADO | adicionado |
| backend-node/README:115-135 | plano de migração em 11 lotes | concluído | REMOVIDO | removido |
| backend-node/README (ausente) | agendador, webhooks, bot por empresa, `INVOICE_*`, default mysql | `agendador.ts`, `bot.routes.ts:191,199`, `env.ts:68` | NAO_DOCUMENTADO | adicionado |
| api/LEIA-ME:11 | 1 commit na pasta | 2 (57a2047 + bc6a777) | DESATUALIZADO | esclarecido |
| api/LEIA-ME:19-27 | só 3 arquivos Node citam o PHP | também `http-client.ts:8`, `whatsapp-service.ts:13`, `asaas-service.ts:8`, middlewares | NAO_DOCUMENTADO | adicionado |
| api/LEIA-ME (ausente) | riscos | `api/debug.php:59` token fixo que emite JWT admin; `encrypt-tool.php`; nginx nega `*.php` | NAO_DOCUMENTADO | aviso adicionado |
| deploy/INSTRUCOES_DEPLOY:1 | deploy Laravel v1.0 sem aviso | stack abandonada; caminho real `deploy/vps/deploy.sh` | DESATUALIZADO | faixa OBSOLETO |
| deploy/INSTRUCOES_DEPLOY:63 | senha do banco cPanel legado em texto | segredo em arquivo versionado | DIVERGENTE (segredo) | retirada; segue no histórico |
| RUNBOOK:28-30,567 | cron do host é defeito; só backup fica | backup, restauração e `vigia.sh` + logrotate instalados à mão | DIVERGENTE | corrigido |
| RUNBOOK:134-135 | ordem do deploy.sh | + passo 0 (faxina de SQL fora do manifesto e bundles), espera healthy, `--antes-do-push`, push sem `--accept-data-loss` (`deploy.sh:99-235`) | DESATUALIZADO | corrigido |
| RUNBOOK:141-142 | `tar -x` não remove; apagar à mão | passo 0 cobre deltas SQL e `public/assets` | DESATUALIZADO | corrigido |
| RUNBOOK:148,274,289 | `git -C /opt/rastor rev-parse/checkout` para rollback | sem `.git` no servidor; commit via `COMMIT`/`/api/health`; rollback por imagens `rastor-api:antes-*` | DIVERGENTE | corrigido |
| RUNBOOK:201 | cron `0 3 * * *` (horário de Brasília implícito) | `15 3 * * *` no relógio do host; `CRON_TZ` nunca funcionou (`cron.d-rastor:17-69`) | DESATUALIZADO | corrigido |
| RUNBOOK:206-217 | backup GPG (já atualizado hoje) | faltava: `BACKUP_REMOTO` recusado, nada sai sem chave legível, `.gpg` locais apagados, sem poda remota (`backup-banco.sh:186-231`) | NAO_DOCUMENTADO | adicionado |
| RUNBOOK:224 | volume de uploads `rastor_uploads` | real `rastor_rastor_uploads`; `rastor_uploads` é órfão vazio — o comando documentado não salvava nada | DIVERGENTE | corrigido |
| RUNBOOK:246,251 | nomes dos dumps `…-HHMM`, `rastor-db-…` | `rastor-pg-AAAAMMDD-HHMMSS.sql.gz`, `rastor-AAAAMMDD-HHMMSS.sql.gz` (`backup-banco.sh:87,108`) | DIVERGENTE | corrigido; PGPASSWORD |
| RUNBOOK:344-350 | troca da senha de root pendente | trocada em 08/09 (memory) | DESATUALIZADO | atualizado, "não verificável no código" |
| RUNBOOK:352 | `sshd-endurecimento.conf` aplicado | cabeçalho do arquivo ainda diz "NAO ESTA APLICADO" | DIVERGENTE (config) | anotado; config não editada |
| RUNBOOK:484 | banco ~19 MB, uploads ~108 KB | 26 MB / 192 KB (mapa 16/09) | DESATUALIZADO | datado |
| RUNBOOK (ausente) | webhook do bot mudou; `INVOICE_*` com token | código de hoje | NAO_DOCUMENTADO | seção operacional |
| mobile/PUBLICACAO:42-43 | "Hoje ele é PWA" | instalável, sem offline (kill switch) | DESATUALIZADO | esclarecido |
| mobile/PUBLICACAO:56 | `config/portabilidade.test.ts` | `backend-node/src/config/portabilidade.test.ts` | DIVERGENTE | corrigido |
| mobile/PUBLICACAO:65-74 | checklist antes do `eas build` | sem `eas.json`; permissões via `expo-image-picker`; RECORD_AUDIO bloqueada (`app.json`) | NAO_DOCUMENTADO | adicionado |
| site/README:4 | single-page HTML+CSS | + JS inline (`index.html:1984+`) e `enviar-lead.php`; publicado em rastor.com.br | DESATUALIZADO | corrigido |
| site/README:115 | contato = mailto suporte | também comercial@ (`index.html:1885,1938`) | DESATUALIZADO | corrigido |
| site/README:118-122 | "domínio sugerido" | já é rastor.com.br | DESATUALIZADO | corrigido |
| site/README (ausente) | rate limit de leads | IP de `CF-Connecting-IP`/`X-Forwarded-For` sem validar proxy (`enviar-lead.php:76`) | NAO_DOCUMENTADO | adicionado |
| frontend/README:1-16 | template do Vite em inglês | nada sobre o projeto | DIVERGENTE | reescrito |
| revisao 01:10,34,41 | 315 rotas, 65 models, schema postgres gerado, CI em matriz, MariaDB ativo | 374 / 81 / mantido à mão / CI só Postgres / Postgres em produção | DESATUALIZADO | nota de estado |
| revisao 01 #1,2,3,6,7,13,14,15,16,21 | achados abertos | resolvidos no código | DESATUALIZADO | marcados resolvidos |
| revisao 02 #1-9,11,13,14,17,19,20,22,25-27,29 | achados abertos | resolvidos (`ip-do-cliente.ts`, `destino-permitido.ts`, `logger.ts:19`, `seguranca.conf:100`…) | DESATUALIZADO | marcados resolvidos |
| revisao 03 #3,4,5,6,10,13,18,22,29,30 | achados abertos | resolvidos (bcrypt ^6, README raiz, npm audit no CI…) | DESATUALIZADO | marcados resolvidos |

Achados das revisões que **continuam abertos** (conferidos no código): rev. 01 #17, 18, 20, 24, 25; rev. 02 #15, 18, 21, 23, 24, 28, 30 (ex.: `GET /dashboard` sem `requireProfile`; sem revogação de `jti`); rev. 03 #1, 11, 14, 15, 16, 19, 20, 25, 28, 31, 32 (token de 64 hex em `deploy/README_DEPLOY.txt`, sem `export-ignore`, `tools/` fora do Dockerfile, lint do frontend fora do CI). Complexidade ESLint da rev. 01 (#8, 10-12, 22, 23) não reavaliada (eslint estourou tempo no OneDrive).

---

## Divergências em memory/ (não editadas)

| arquivo:linha | afirmação | realidade no código | classificação | ação |
|---|---|---|---|---|
| MEMORY.md:4-5 | `vistoria_2026_08_27` e `project_estado_v6_3` = "estado atual" | ambos superados | DESATUALIZADO | não editado |
| vps_acesso.md:113-115 | acessar o banco pelo `rastor-db` (MariaDB) | banco ativo é `rastor-pg` | DESATUALIZADO | não editado |
| vps_acesso.md:146-156 | schema por container node descartável, URL mysql, `--accept-data-loss` | `deploy.sh`: push no `rastor-api`, schema postgres, sem accept-data-loss | DESATUALIZADO | não editado |
| vps_acesso.md:170-173 | sem cron de backup; senha root pendente | `cron.d-rastor` existe; o próprio arquivo (L42-52) diz senha trocada | DESATUALIZADO / contraditório | não editado |
| deploy_vps_2026_05_08.md:13,22,59,68 | 3 containers, 161.97.163.168, MariaDB, body 50m | 4, 169.58.49.81, Postgres, modelo nginx 5m | DESATUALIZADO (histórico) | não editado |
| deploy_vps_2026_05_08.md:106 | valor do token da API de placas | segredo em arquivo versionado | DIVERGENTE (segredo) | não editado — rotacionar/remover |
| SESSAO.md:3512, 7104, 7163 | token de placas e `DB_UPDATE_TOKEN` em texto | segredos versionados | DIVERGENTE (segredo) | não editado — rotacionar/remover |
| SESSAO.md:5567; vistoria_arquitetura_2026_09_02.md:88 | `/etc/cron.d/rastor` com `CRON_TZ=America/Sao_Paulo` | `CRON_TZ` nunca funcionou | DIVERGENTE | não editado |
| SESSAO.md:4400, 5463, 5537 | `BACKUP_REMOTO` é o destino externo | substituído por `BACKUP_REMOTO_CIFRADO` + `BACKUP_CHAVE_ARQUIVO`; antigo recusado | DESATUALIZADO | não editado |
| SESSAO.md:6679, 6688; project_estado_v6_3.md:10-11 | repo `s5willianmax-design/rastor-v1`, branch master | `alfredo1995/rastor-rastreamento-veicular`, main | DESATUALIZADO | não editado |
| project_estado_v6_3.md:114 | auditoria não implementada | `trilha_de_auditoria` + `modules/auditoria` | DESATUALIZADO | não editado |
| project_estado_v6_3.md:145-156 | `docker/mariadb/seeds/*.sql` | pasta não existe; seeds em `prisma/seed-*.mjs` | REMOVIDO | não editado |
| reference_credenciais.md:33-36 | senhas em texto de logins de produção (empresas 3/4/5) | segredo versionado | DIVERGENTE (segredo) | não editado — sinalizado |
| reference_credenciais.md:126 | recarregar nginx do `rastor-web` após mudar `public/` | bind mount ro, não precisa | DESATUALIZADO | não editado |
| analise_seguranca_2026_05_07.md:24 | cita a senha de fallback do banco legado | segredo em texto (PHP morto) | DIVERGENTE (segredo, histórico) | não editado |
| vistoria_2026_08_27.md:17-19 | "sistema está FATURANDO… régua ligada" | régua, recorrentes e emissão desligadas em produção (16/09) | DESATUALIZADO | não editado |
| vistoria_arquitetura_2026_09_02.md:75-86 | fila-whatsapp e régua ligadas | ambas desligadas; 5 de 12 ligados | DESATUALIZADO | não editado |
| gateways_de_cobranca_pesquisa_api.md:5-8; gateways_checklist_implementacao.md:1-5 | 4 gateways `implementado: false` | os 5 `implementado: true` (`registro.ts:119,170,197,241`) | DESATUALIZADO | não editado |
| mobile_react_native.md:11,51,114-116 | 3 telas; `ClientsScreen.tsx`; permissões pendentes | 6 telas próprias + 26 listagens + 10 placeholders; sem `ClientsScreen.tsx`; `expo-image-picker` declarado | DESATUALIZADO | não editado |
| mobile_padrao_porte.md:136-139 | sem câmera; telas só leitura | `expo-image-picker` e `QuadroDeAssinatura`; OS do instalador grava | DESATUALIZADO | não editado |
| bug_router_use_2026_05_09.md:21 | 37 routers | 58 módulos (padrão continua válido) | DESATUALIZADO (contagem) | não editado |
| feedback_estilo_user.md:19 | deploy = scp + rebuild api + restart web | `git archive` + `deploy.sh`; web sem restart | DESATUALIZADO | não editado |
| sidebar_apple_music_pills.md, incidente_2026_09_01_cobranca_simulada.md, gateways_o_que_pedir_em_cada_banco.md | — | coerentes / retratos datados | ok | não editado |

---

## Divergências fora da documentação (código/config — não editados, só registrados)

| onde | problema |
|---|---|
| `backend-node/src/app.ts` (comentários dos routers) | citam `/devices/:id/assign`, `/migration/{test,read}`, `POST /bot/webhook (sem auth)`, `npsPublicRouter = /nps/:token` — todos desatualizados |
| `docs/arquitetura/arquitetura-rastor.json` | (a) 373 endpoints, sem `POST /api/bot/webhook/:tenantId`; (b) bot webhook "sem autenticação" e `INVOICE_*` "sem token" (corrigidos hoje); (c) "API recusa per_page > 100" — o teto é 1000 (`utils/pagination.ts:22`); (d) ZapMax como provedor padrão — o padrão é `wppconnect` (`provedor.ts:70`); (e) `sync-posicoes` grava `position_history` — contestado pelo validador |
| `deploy/vps/sshd-endurecimento.conf` | cabeçalho diz "NAO ESTA APLICADO"; na VPS está aplicado |
| `scripts/backup-banco.sh` (comentário) | ainda mostra a linha de cron `0 3` |
| `.env.docker.example` (`PG_PORT_HOST=`) | comentário diz "vazio não publica nada", mas `${PG_PORT_HOST:-5432}` no compose publica 5432 quando vazio |
| `backend-node/Dockerfile` | não copia `tools/`; `docker compose exec api node tools/limpar-cadastros.mjs` (doc 12) falha |
| `backend-node/.env.example` | `DB_PROVIDER=mysql`, embora produção e CI sejam Postgres |
| `backend-node/scripts/criar-empresas-de-teste.mjs:51,59,67` | senha das contas de teste de produção em texto |

---

## Não verificável no código

- Quais jobs estão ligados em produção, containers em execução, tamanhos de volume, IPs, DNS, portas 3307/5433, SSH endurecido, troca da senha de root — vêm do levantamento da VPS de 16/09/2026 e estão marcados assim nos documentos.
- Empresas, contas e contagens de dados em produção e no showroom (CLAUDE.md "Onde está hoje", FEATURES.md).
- Repositório irmão `rastor-vigia-externo`, destino/chave do backup remoto, hospedagem cPanel do site.
- Contrato da API TrackMax/Traccar (guia 13, §1–10) e limites do gateway de SMS.
- Se ícones/splash do app ainda são os de desenvolvimento; se `Contracts.jsx` escapa texto antes de `document.write`; se o hex de 64 caracteres em `deploy/README_DEPLOY.txt` é o token de `migrations.php`.
- Contagens de testes são aproximadas (grep), não execução da suíte.
