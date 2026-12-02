> ## ⚠️ Fotografia de 05/08/2026 — conferida contra o código em 16/09/2026
>
> O corpo deste arquivo é um retrato datado (commit `8ab369d`) e **não** foi
> reescrito: ele ajuda a entender COMO o sistema chegou onde está. Em 16/09/2026
> o retrato foi conferido contra o código. A tabela abaixo lista o que ele diz
> e que **não vale mais** — quando o corpo contradisser a tabela, vale a tabela.
> Referências `arquivo:linha` do corpo podem ter se deslocado desde agosto.
>
> | O retrato diz | O código diz hoje (16/09/2026) | Fonte |
> |---|---|---|
> | MariaDB 10.11 é o banco | **PostgreSQL 16 é o banco de produção** desde 19/08/2026 (`DB_PROVIDER=postgres`); o MariaDB segue no compose como plano de volta. Atenção: o *default* do código e do compose ainda é `mysql` | `docker-compose.yml` (serviços `postgres`/`mariadb`, `DB_PROVIDER`), `backend-node/src/config/database.ts:56` |
> | O backend PHP (`api/`) ainda roda no cPanel | O PHP **não roda em lugar nenhum**; é só referência de compatibilidade (crypto `ENC:`, JWT). O nginx do container nega `*.php` | `api/LEIA-ME.md`, `docker/nginx/conf.d/rastor.conf:61` |
> | **`/automations/block-overdue` NÃO bloqueia veículo** — só muda o status no CRM | Continua valendo: renomeado para `marcar-inadimplentes` em 24/08; o caminho antigo segue atendendo | `automations.routes.ts` |
> | ~283 rotas | **374** endpoints em 58 módulos. Os que faltam neste catálogo estão no apêndice "Estado em 16/09/2026" no fim do arquivo | `backend-node/src/modules/*/*.routes.ts` |
> | `POST /devices/:id/assign`, `POST /service-orders/:id/cancel`, `GET /sms/balance`, `/admin/fiscal/*` | **Removidos** (os três primeiros em 25/08/2026; `/admin/fiscal/*` virou `/admin/precos/*` + `/admin/assinaturas/*`) | `devices.routes.ts:19`, `service-orders.routes.ts:34`, `sms.routes.ts:76`, commit `54d4622` |
> | `POST /bot/webhook` público sem autenticação | Responde **410**. O bot usa `POST /bot/webhook/:tenantId` com o token da empresa (`tenant_integrations` tipo `whatsapp`, campo `api_secret`) em `x-webhook-token` ou `?token=`; `GET /bot/config` devolve `webhook_url` e `webhook_token_cadastrado` | `bot.routes.ts:191`, `:199`, `:310` |
> | Eventos `INVOICE_*` (NFS-e Asaas) aplicados sem conferir token | No código desde 16/09/2026 (deploy pendente naquela data) exigem o `asaas-access-token` da empresa, igual aos `PAYMENT_*` | `webhooks.routes.ts:150-170` |
> | (listas exaustivas) | Mapa verificado de endpoints, jobs, integrações e banco | `docs/arquitetura/arquitetura-rastor.json` (373 endpoints + `POST /api/bot/webhook/:tenantId`, criado em 16/09/2026 = **374**) |
> | (operação) | Instalação, atualização, backup, restauração e rollback | `deploy/vps/RUNBOOK.md` |
> | (banco) | Deltas de banco e o migrador | `backend-node/prisma/migrar.mjs`, `backend-node/prisma/sql/`, `docs/ORIENTACAO.md` §2.4 |
> | (ambiente) | Variáveis de ambiente | `.env.docker.example`, `backend-node/.env.example`, `backend-node/src/config/env.ts` |
>
> **Antes de confiar numa afirmação do corpo, confira na fonte da linha
> correspondente.**

# 05 - Catálogo de Endpoints da API

> Gerado em 2026-08-05 · Commit 8ab369d · RASTOR (produto TrackMax Hub) · Somente leitura

Este documento cataloga **todos** os endpoints REST do RASTOR. A fonte primária (produção) é o backend Node em `backend-node/src/modules/*.routes.ts`. Onde existe equivalente no backend PHP legado, ele é citado a partir de `api/index.php`.

Todas as rotas vivem sob o prefixo `/api` (`backend-node/src/app.ts:149` monta o router `api` em `app.use('/api', api)`). Os caminhos nas tabelas abaixo são relativos a esse prefixo (ex.: `/auth/login` = `POST /api/auth/login`).

---

## 1. Padrão de autenticação e autorização

O backend Node usa três middlewares encadeados, cada rota (ou grupo de rotas) declara sua cadeia.

| Middleware | Arquivo | O que faz |
|------------|---------|-----------|
| `requireAuth` | `backend-node/src/middleware/auth.ts:11` | Extrai `Authorization: Bearer <jwt>` (regex `Bearer\s+(.+)`), decodifica o JWT (HS256), carrega o usuário com `status='ativo'` do banco e popula o `AuthState` (userId, tenantId, perfil). Retorna 401 se token ausente/inválido/expirado ou usuário inexistente; 403 se usuário sem tenant e não `super_admin` (`auth.ts:41`). |
| `requireTenant` | `backend-node/src/middleware/tenant.ts:8` | Exige tenant ativo. `super_admin` passa sem tenant (`tenant.ts:10`); demais perfis sem `tenantId` recebem 403. |
| `requireProfile(...perfis)` | `backend-node/src/middleware/profile.ts:8` | Restringe por perfil. 401 se não autenticado, 403 se o perfil do usuário não estiver na lista permitida. |

**Perfis existentes:** `super_admin`, `admin`, `financeiro`, `supervisor`, `vendedor`, `instalador`, `suporte` (ver `CLAUDE.md`, seção "Perfis de Usuario").

**Como os middlewares são aplicados:** a maioria dos módulos aplica a cadeia via `router.use('/prefixo', requireAuth, requireTenant, requireProfile(...))`, de modo que todas as rotas-filhas herdam a proteção. A correção crítica da v6.2.0 foi justamente adicionar o prefixo de path nesse `router.use` para não interceptar `/api/*` inteiro (ver `CLAUDE.md` v6.2.0).

**CORS e headers** (`backend-node/src/app.ts:65`): allowlist explícita via `env.CORS_ALLOWED_ORIGINS`, `credentials: true`, headers permitidos incluem `Authorization`, `X-Tenant-Token`, `X-Client-Doc`, `X-DB-Token`. Requests sem `Origin` (mobile, server-to-server) passam (`app.ts:68`). Body limitado a 10 MB (`app.ts:78`).

### Categorias de auth

1. **Públicas (sem JWT)** — montadas antes dos middlewares de auth (`app.ts:96-102`): health/info, assinatura de contrato por token, NPS por token, landing de indicação por código, webhook do bot, webhook de pagamentos.
2. **Portal do Cliente** (`/portal/*`, exceto `/portal/nps` e `/portal/indique`) — autenticação própria por headers `X-Tenant-Token` + `X-Client-Doc` (CPF/CNPJ), validada dentro do handler, **não** via `requireAuth`.
3. **JWT autenticadas** — exigem `requireAuth`; a maioria também `requireTenant` e um `requireProfile(...)`.
4. **Super admin** — `requireAuth` + `requireProfile('super_admin')`, tipicamente sob `/admin/*`.

---

## 2. Rotas públicas (sem JWT)

| Método | Caminho | Auth/Perfil | Params principais | Retorno (resumo) | Consumidor | Node (arquivo:linha) | PHP equiv. |
|--------|---------|-------------|-------------------|------------------|-----------|----------------------|-----------|
| GET | `/health` | pública | — | status do serviço | infra/monitor | `health.routes.ts:7` | — |
| GET | `/` | pública | — | info da API (app, version, status) | — | `health.routes.ts:28` | `index.php:101` (v5.5.4) |
| POST | `/auth/login` | pública | body: email, senha | JWT + user (com `modo_operacao`) | frontend web, mobile | `auth.routes.ts:8` | `index.php:117` |
| POST | `/auth/refresh` | pública | body: refresh token | novo JWT | frontend web, mobile | `auth.routes.ts:12` | `index.php:146` (sob auth no PHP) |
| GET | `/contracts/sign/:token` | pública (token na URL) | path: token | página/dados do contrato p/ assinar | portal público (link contrato) | `contracts.routes.ts:18` | `index.php:120` |
| POST | `/contracts/sign/:token` | pública (token na URL) | path: token; body: assinatura | confirma assinatura digital | portal público | `contracts.routes.ts:67` | `index.php:121` |
| POST | `/bot/webhook` | pública | — | **410** "Endereco desativado" (no código desde 16/09/2026; deploy pendente naquela data) | ninguém (endereço antigo) | `bot.routes.ts:191` | `index.php:119` |
| POST | `/bot/webhook/:tenantId` | token da empresa em `x-webhook-token` ou `?token=` (comparação em tempo constante; 401 igual para empresa inexistente, sem token ou token errado) | path: tenantId; body: payload Evolution/Baileys (`data.key.remoteJid`, `data.message.conversation`) ou `{number, message}` | resposta automática só para a empresa autenticada | provedor de WhatsApp | `bot.routes.ts:199` | — |
| POST | `/webhooks/payments` | pública; Asaas `PAYMENT_*` **e `INVOICE_*`** exigem `asaas-access-token` da empresa; Mercado Pago por `x-signature` (HMAC); PayTrackMax por `x-webhook-token` | body: payload provedor | ACK; detecta Asaas/MercadoPago/PayTrackMax pelo formato | webhook externo (gateways) | `webhooks.routes.ts:137` | `index.php:118` |
| POST | `/webhooks/cobranca/:gateway/:tenantId` | pública; `gateway` ∈ asaas, efi, mercadopago, cora, inter; nada é aceito sem reconsultar o gateway | path: gateway, tenantId | 404 para endereço inválido | Efí, Cora, Inter | `webhooks.routes.ts:109` | — |
| GET | `/portal/nps/:token` | pública (token na URL) | path: token | dados da pesquisa NPS | portal público (link NPS) | `nps.routes.ts:21` | — (roadmap; sem PHP) |
| POST | `/portal/nps/:token` | pública (token na URL) | path: token; body: nota, comentário | registra resposta NPS | portal público | `nps.routes.ts:71` | — |
| GET | `/portal/indique/:code` | pública (código na URL) | path: code | dados da landing de indicação | portal público (link indicação) | `referrals.routes.ts:25` | — |
| POST | `/portal/indique/:code` | pública (código na URL) | path: code; body: dados do indicado | cria lead + registro de indicação | portal público | `referrals.routes.ts:61` | — |

---

## 3. Portal do Cliente (`/portal/*` — headers X-Tenant-Token + X-Client-Doc)

Autenticação por headers, validada no handler (`ClientPortalController::authenticate`), com rate limit anti-enumeração de CPF (ver `CLAUDE.md` v5.5.3). Não passa por `requireAuth`.

| Método | Caminho | Auth | Params principais | Retorno (resumo) | Consumidor | Node (arquivo:linha) | PHP equiv. |
|--------|---------|------|-------------------|------------------|-----------|----------------------|-----------|
| POST | `/portal/auth` | X-Tenant-Token + X-Client-Doc | headers de auth | valida cliente e sessão | app de rastreamento / portal cliente | `client-portal.routes.ts:71` | `index.php:125` |
| GET | `/portal/invoices` | X-Tenant-Token + X-Client-Doc | — | lista de faturas do cliente | portal cliente | `client-portal.routes.ts:113` | `index.php:126` |
| GET | `/portal/invoices/:id` | X-Tenant-Token + X-Client-Doc | path: id | detalhe da fatura | portal cliente | `client-portal.routes.ts:147` | `index.php:127` |
| GET | `/portal/invoices/:id/segunda-via` | X-Tenant-Token + X-Client-Doc | path: id | boleto/PIX/link (segunda via, decifra token billing) | portal cliente | `client-portal.routes.ts:209` | `index.php:128` |
| GET | `/portal/payments` | X-Tenant-Token + X-Client-Doc | — | histórico de pagamentos | portal cliente | `client-portal.routes.ts:275` | `index.php:129` |
| GET | `/portal/subscription` | X-Tenant-Token + X-Client-Doc | — | dados da assinatura | portal cliente | `client-portal.routes.ts:305` | `index.php:130` |

Ver detalhamento de contrato desses endpoints em `docs/API_PORTAL_CLIENTE.md`.

---

## 4. Super Admin (`/admin/*`)

Cadeia: `requireAuth` + `requireProfile('super_admin')` (tenants/platform-plans não usam `requireTenant`, pois super_admin não tem tenant).

| Método | Caminho | Auth/Perfil | Params principais | Retorno (resumo) | Consumidor | Node (arquivo:linha) | PHP equiv. |
|--------|---------|-------------|-------------------|------------------|-----------|----------------------|-----------|
| GET | `/admin/stats` | super_admin | — | KPIs de plataforma | frontend web (AdminDashboard) | `tenants.routes.ts:11` | `index.php:134` |
| GET | `/admin/tenants` | super_admin | query: filtros/paginação | lista de empresas | frontend web (Tenants) | `tenants.routes.ts:12` | `index.php:135` |
| POST | `/admin/tenants` | super_admin | body: dados do tenant (cifra creds) | tenant criado | frontend web (Tenants) | `tenants.routes.ts:13` | `index.php:135` |
| GET | `/admin/tenants/:id` | super_admin | path: id | detalhe do tenant | frontend web | `tenants.routes.ts:14` | `index.php:135` |
| PUT | `/admin/tenants/:id` | super_admin | path: id; body | tenant atualizado | frontend web | `tenants.routes.ts:15` | `index.php:135` |
| DELETE | `/admin/tenants/:id` | super_admin | path: id | remoção | frontend web | `tenants.routes.ts:16` | `index.php:135` |
| POST | `/admin/tenants/:id/generate-portal-token` | super_admin | path: id | token do portal (texto plano uma vez; grava hash) | frontend web (Tenants) | `tenants.routes.ts:17` | `index.php:136` |
| GET | `/admin/platform-plans` | super_admin | — | lista de planos de plataforma | frontend web (PlatformPlans) | `platform-plans.routes.ts:10` | `index.php:137` |
| POST | `/admin/platform-plans` | super_admin | body | plano criado | frontend web | `platform-plans.routes.ts:11` | `index.php:137` |
| GET | `/admin/platform-plans/:id` | super_admin | path: id | detalhe | frontend web | `platform-plans.routes.ts:12` | `index.php:137` |
| PUT | `/admin/platform-plans/:id` | super_admin | path: id; body | atualizado | frontend web | `platform-plans.routes.ts:13` | `index.php:137` |
| DELETE | `/admin/platform-plans/:id` | super_admin | path: id | remoção | frontend web | `platform-plans.routes.ts:14` | `index.php:137` |
| POST | `/admin/bulk-import` | super_admin | body: planilha CSV/TSV, tipo, tenant | contagem importados/ignorados/erros | frontend web (BulkImport) | `bulk-import.routes.ts:174` | `index.php:138` |

---

## 5. Auth e Dashboard (autenticados)

| Método | Caminho | Auth/Perfil | Params principais | Retorno (resumo) | Consumidor | Node (arquivo:linha) | PHP equiv. |
|--------|---------|-------------|-------------------|------------------|-----------|----------------------|-----------|
| POST | `/auth/logout` | requireAuth | — | encerra sessão | frontend web, mobile | `auth.routes.ts:11` | `index.php:145` |
| GET | `/auth/me` | requireAuth | — | dados do usuário logado (+ modo_operacao) | frontend web, mobile | `auth.routes.ts:13` | `index.php:147` |
| GET | `/dashboard` | requireAuth + requireTenant | — | KPIs do tenant + uso veículos/plano | frontend web (Dashboard), mobile | `dashboard.routes.ts:9` | `index.php:150` |

---

## 6. CRM — Clientes

Cadeia base: `requireAuth` + `requireTenant` (`clients.routes.ts:9`); perfil por rota.

| Método | Caminho | Auth/Perfil | Params principais | Retorno (resumo) | Consumidor | Node (arquivo:linha) | PHP equiv. |
|--------|---------|-------------|-------------------|------------------|-----------|----------------------|-----------|
| GET | `/clients/check-duplicate` | admin,financeiro,supervisor,vendedor | query: cpf_cnpj ou email | flag de duplicidade (scoped tenant) | frontend web (Clients) | `clients.routes.ts:16` | `index.php:162` |
| GET | `/clients` | admin,financeiro,supervisor,vendedor | query: status, tipo_cadastro, busca | lista paginada | frontend web, mobile | `clients.routes.ts:19` | `index.php:163` |
| POST | `/clients` | admin,financeiro,supervisor,vendedor | body: dados do cliente | criado | frontend web | `clients.routes.ts:20` | `index.php:163` |
| GET | `/clients/:id` | admin,financeiro,supervisor,vendedor | path: id | detalhe | frontend web | `clients.routes.ts:21` | `index.php:163` |
| PUT | `/clients/:id` | admin,financeiro,supervisor,vendedor | path: id; body | atualizado | frontend web | `clients.routes.ts:22` | `index.php:163` |
| DELETE | `/clients/:id` | admin,financeiro | path: id; body: motivo | remoção + log histórico | frontend web | `clients.routes.ts:23` | `index.php:163` |
| GET | `/clients/:id/payments` | admin,financeiro,vendedor | path: id | pagamentos do cliente | frontend web | `clients.routes.ts:26` | `index.php:164` |
| GET | `/clients/:id/history` | admin,financeiro | path: id | histórico de status | frontend web | `clients.routes.ts:27` | `index.php:165` |
| GET | `/clients/:id/vehicles` | admin,financeiro,supervisor,vendedor | path: id | veículos vinculados | frontend web | `clients.routes.ts:28` | `index.php:166` |
| GET | `/clients/:id/tickets` | admin,suporte | path: id | tickets do cliente | frontend web | `clients.routes.ts:29` | `index.php:167` |
| GET | `/clients/:id/notes` | admin,financeiro,supervisor,vendedor | path: id | notas | frontend web | `clients.routes.ts:30` | `index.php:168` |
| POST | `/clients/:id/notes` | admin,financeiro,supervisor,vendedor | path: id; body: nota | nota criada | frontend web | `clients.routes.ts:31` | `index.php:169` |
| POST | `/clients/:id/inactivate` | admin,financeiro | path: id; body: motivo, status | inativa (status customizado) | frontend web | `clients.routes.ts:32` | `index.php:170` |
| POST | `/clients/:id/reactivate` | admin,financeiro | path: id | reativa + log | frontend web | `clients.routes.ts:33` | `index.php:171` |

---

## 7. Veículos, Dispositivos e Montagem

| Método | Caminho | Auth/Perfil | Params principais | Retorno (resumo) | Consumidor | Node (arquivo:linha) | PHP equiv. |
|--------|---------|-------------|-------------------|------------------|-----------|----------------------|-----------|
| GET | `/vehicles` | admin,supervisor | query: status | lista (JOIN client) | frontend web (Vehicles), mobile | `vehicles.routes.ts:12` | `index.php:174` |
| POST | `/vehicles` | admin,supervisor | body | criado (checa limite do plano) | frontend web | `vehicles.routes.ts:13` | `index.php:174` |
| GET | `/vehicles/:id` | admin,supervisor | path: id | detalhe | frontend web | `vehicles.routes.ts:14` | `index.php:174` |
| PUT | `/vehicles/:id` | admin,supervisor | path: id; body | atualizado | frontend web | `vehicles.routes.ts:15` | `index.php:174` |
| DELETE | `/vehicles/:id` | admin,supervisor | path: id; body (inativar/excluir/+API) | remoção (3 modos) | frontend web | `vehicles.routes.ts:16` | `index.php:174` |
| GET | `/devices` | admin,supervisor | — | lista | frontend web (Devices), mobile | `devices.routes.ts:11` | `index.php:177` |
| POST | `/devices` | admin,supervisor | body | criado | frontend web | `devices.routes.ts:12` | `index.php:177` |
| GET | `/devices/:id` | admin,supervisor | path: id | detalhe | frontend web | `devices.routes.ts:13` | `index.php:177` |
| PUT | `/devices/:id` | admin,supervisor | path: id; body | atualizado | frontend web | `devices.routes.ts:14` | `index.php:177` |
| DELETE | `/devices/:id` | admin,supervisor | path: id | remoção | frontend web | `devices.routes.ts:15` | `index.php:177` |
| ~~POST~~ | ~~`/devices/:id/assign`~~ | — | — | **REMOVIDA em 25/08/2026** (`devices.routes.ts:19`); vínculo passa pela montagem (`/vehicle-assembly`) | — | — | `index.php:178` |
| GET | `/device-models` | admin,supervisor | — | lista de modelos | frontend web (DeviceModels), mobile | `device-models.routes.ts:11` | `index.php:233` |
| POST | `/device-models` | admin,supervisor | body | criado | frontend web | `device-models.routes.ts:12` | `index.php:233` |
| GET | `/device-models/:id` | admin,supervisor | path: id | detalhe | frontend web | `device-models.routes.ts:13` | `index.php:233` |
| PUT | `/device-models/:id` | admin,supervisor | path: id; body | atualizado | frontend web | `device-models.routes.ts:14` | `index.php:233` |
| DELETE | `/device-models/:id` | admin,supervisor | path: id | remoção | frontend web | `device-models.routes.ts:15` | `index.php:233` |
| GET | `/vehicle-assembly/available` | admin,supervisor | — | devices/chips/veículos disponíveis | frontend web (VehicleAssembly) | `vehicle-assembly.routes.ts:11` | `index.php:311` |
| GET | `/vehicle-assembly` | admin,supervisor | — | montagens existentes | frontend web | `vehicle-assembly.routes.ts:12` | `index.php:310` |
| POST | `/vehicle-assembly` | admin,supervisor | body: device+chip+vehicle | monta veículo | frontend web | `vehicle-assembly.routes.ts:13` | `index.php:312` |
| DELETE | `/vehicle-assembly/:id` | admin,supervisor | path: id; body: motivo_tipo, motivo_detalhe | desmonta | frontend web | `vehicle-assembly.routes.ts:14` | `index.php:313` |

---

## 8. Cadastros de rastreadores (Chips, Fornecedores, APNs, Operadoras, Pacotes MB, Tecnologias)

Todos: `requireAuth` + `requireTenant` + `requireProfile('admin','supervisor')`. CRUD REST padrão (GET lista, POST cria, GET/:id, PUT/:id, DELETE/:id).

| Base | Perfil | Consumidor | Node (arquivo:linha do router.use) | PHP equiv. |
|------|--------|-----------|-------------------------------------|-----------|
| `/chips` | admin,supervisor | frontend web (Chips), mobile | `chips.routes.ts:13` (GET :52, POST :80, GET/:id :100, PUT :110, DELETE :128) | `index.php:230` |
| `/fornecedores` | admin,supervisor | frontend web (Fornecedores) | `fornecedores.routes.ts:11` (GET :30, POST :37, GET/:id :58, PUT :68, DELETE :85) | `index.php:236` |
| `/apns` | admin,supervisor | frontend web (Apns) | `apns.routes.ts:11` (GET :29, POST :46, GET/:id :66, PUT :76, DELETE :96) | `index.php:239` |
| `/operadoras` | admin,supervisor | frontend web (Operadoras) | `operadoras.routes.ts:11` (GET :40, POST :57, GET/:id :79, PUT :89, DELETE :113) | `index.php:242` |
| `/pacotes-mb` | admin,supervisor | frontend web (PacotesMb) | `pacotes-mb.routes.ts:11` (GET :29, POST :46, GET/:id :66, PUT :76, DELETE :96) | `index.php:245` |
| `/tecnologias` | admin,supervisor | frontend web (Tecnologias) | `tecnologias.routes.ts:11` (GET :25, POST :32, GET/:id :48, PUT :58, DELETE :75) | `index.php:248` |

Params: CRUDs recebem os campos do cadastro no body; `apns` e `pacotes-mb` retornam JOIN com operadora. Retorno: recurso ou lista paginada.

---

## 9. Operacional (Ordens de Serviço, Instaladores, Pontos de Instalação)

Base OS: `requireAuth` + `requireTenant` (`service-orders.routes.ts:8`); `broad`=admin,supervisor,instalador; `supervisorAdmin`=admin,supervisor.

| Método | Caminho | Auth/Perfil | Params principais | Retorno (resumo) | Consumidor | Node (arquivo:linha) | PHP equiv. |
|--------|---------|-------------|-------------------|------------------|-----------|----------------------|-----------|
| GET | `/service-orders` | admin,supervisor,instalador | query: filtros | lista | frontend web (ServiceOrders), mobile | `service-orders.routes.ts:13` | `index.php:181` |
| POST | `/service-orders` | admin,supervisor,instalador | body | criada | frontend web | `service-orders.routes.ts:14` | `index.php:181` |
| GET | `/service-orders/:id` | admin,supervisor,instalador | path: id | detalhe | frontend web | `service-orders.routes.ts:15` | `index.php:181` |
| PUT | `/service-orders/:id` | admin,supervisor,instalador | path: id; body | atualizada | frontend web | `service-orders.routes.ts:16` | `index.php:181` |
| DELETE | `/service-orders/:id` | admin,supervisor | path: id | remoção | frontend web | `service-orders.routes.ts:17` | `index.php:181` |
| POST | `/service-orders/:id/finish` | admin,supervisor,instalador | path: id | finaliza OS | frontend web, mobile | `service-orders.routes.ts:19` | `index.php:182` |
| ~~POST~~ | ~~`/service-orders/:id/cancel`~~ | — | — | **REMOVIDA em 25/08/2026** (`service-orders.routes.ts:34`): fazia o mesmo que `DELETE /service-orders/:id` | — | — | `index.php:183` |
| POST | `/service-orders/:id/items` | admin,supervisor,instalador | path: id; body: item | adiciona item | frontend web | `service-orders.routes.ts:22` | `index.php:184` |
| DELETE | `/service-orders/:id/items` | admin,supervisor | path: id; body: item_id | remove item | frontend web | `service-orders.routes.ts:23` | `index.php:185` |
| POST | `/service-orders/:id/checklist` | admin,supervisor,instalador | path: id; body: checklist | salva checklist | frontend web, mobile | `service-orders.routes.ts:25` | `index.php:186` |
| POST | `/service-orders/:id/photos` | admin,supervisor,instalador | path: id; body: foto | adiciona foto | frontend web, mobile | `service-orders.routes.ts:27` | `index.php:187` |
| DELETE | `/service-orders/:id/photos` | admin,supervisor | path: id; body: photo_id | remove foto | frontend web | `service-orders.routes.ts:28` | `index.php:188` |
| CRUD | `/installers` | admin,supervisor | body/id | CRUD instaladores | frontend web (Installers) | `installers.routes.ts:8` (GET :10, POST :11, GET/:id :12, PUT :13, DELETE :14) | `index.php:213` |
| CRUD | `/installation-points` | admin,supervisor | body/id | CRUD pontos de instalação | frontend web (InstallationPoints) | `installation-points.routes.ts:8` (GET :10, POST :11, GET/:id :12, PUT :13, DELETE :14) | `index.php:216` |

---

## 10. Vendas (Vendedores)

Base: `requireAuth` + `requireTenant` (`sellers.routes.ts:8`).

| Método | Caminho | Auth/Perfil | Params principais | Retorno (resumo) | Consumidor | Node (arquivo:linha) | PHP equiv. |
|--------|---------|-------------|-------------------|------------------|-----------|----------------------|-----------|
| GET | `/sellers/ranking` | admin,supervisor | query: período | ranking de vendas | frontend web (Sellers) | `sellers.routes.ts:16` | `index.php:207` |
| GET | `/sellers` | admin,supervisor,vendedor | — | lista | frontend web, mobile | `sellers.routes.ts:18` | `index.php:208` |
| POST | `/sellers` | admin,supervisor,vendedor | body | criado | frontend web | `sellers.routes.ts:19` | `index.php:208` |
| GET | `/sellers/:id` | admin,supervisor,vendedor | path: id | detalhe | frontend web | `sellers.routes.ts:20` | `index.php:208` |
| PUT | `/sellers/:id` | admin,supervisor,vendedor | path: id; body | atualizado | frontend web | `sellers.routes.ts:21` | `index.php:208` |
| DELETE | `/sellers/:id` | admin,supervisor,vendedor | path: id | remoção | frontend web | `sellers.routes.ts:22` | `index.php:208` |
| GET | `/sellers/:id/commissions` | admin,financeiro,vendedor | path: id | comissões | frontend web | `sellers.routes.ts:24` | `index.php:209` |

---

## 11. Financeiro (Invoices, Expenses, Cashflow, Plans)

| Método | Caminho | Auth/Perfil | Params principais | Retorno (resumo) | Consumidor | Node (arquivo:linha) | PHP equiv. |
|--------|---------|-------------|-------------------|------------------|-----------|----------------------|-----------|
| GET | `/invoices/overdue` | admin,financeiro | — | faturas vencidas | frontend web (Invoices) | `invoices.routes.ts:11` | `index.php:191` |
| GET | `/invoices` | admin,financeiro | query: filtros | lista | frontend web, mobile | `invoices.routes.ts:13` | `index.php:192` |
| POST | `/invoices` | admin,financeiro | body | criada (auto-billing Asaas) | frontend web | `invoices.routes.ts:14` | `index.php:192` |
| GET | `/invoices/:id` | admin,financeiro | path: id | detalhe | frontend web | `invoices.routes.ts:15` | `index.php:192` |
| PUT | `/invoices/:id` | admin,financeiro | path: id; body | atualizada | frontend web | `invoices.routes.ts:16` | `index.php:192` |
| DELETE | `/invoices/:id` | admin,financeiro | path: id | remoção | frontend web | `invoices.routes.ts:17` | `index.php:192` |
| POST | `/invoices/:id/pay` | admin,financeiro | path: id | marca como paga | frontend web | `invoices.routes.ts:18` | `index.php:193` |
| GET | `/invoices/:id/calculate` | admin,financeiro | path: id | recalcula multa/juros | frontend web | `invoices.routes.ts:19` | `index.php:194` |
| CRUD | `/expenses` | admin,financeiro | body/id | CRUD contas a pagar | frontend web (Expenses) | `expenses.routes.ts:8` (GET :10, POST :11, GET/:id :12, PUT :13, DELETE :14) | `index.php:197` |
| POST | `/expenses/:id/pay` | admin,financeiro | path: id | marca como paga | frontend web | `expenses.routes.ts:15` | `index.php:198` |
| GET | `/cashflow` | admin,financeiro | query: período | fluxo de caixa consolidado | frontend web (Cashflow) | `cashflow.routes.ts:18` | `index.php:201` |
| CRUD | `/plans` | admin | body/id | CRUD planos | frontend web (Plans) | `plans.routes.ts:8` (GET :10, POST :11, GET/:id :12, PUT :13, DELETE :14) | `index.php:204` |

---

## 12. Rastreamento (Tracking, Geofences, Sync, Migration)

Tracking base: `requireAuth` + `requireTenant` (`tracking.routes.ts:12`); `adminOnly`=admin; `broad`=admin,supervisor.

| Método | Caminho | Auth/Perfil | Params principais | Retorno (resumo) | Consumidor | Node (arquivo:linha) | PHP equiv. |
|--------|---------|-------------|-------------------|------------------|-----------|----------------------|-----------|
| GET | `/tracking/status` | admin | — | status da integração | frontend web (Tracking) | `tracking.routes.ts:32` | `index.php:251` |
| GET | `/tracking/positions` | admin,supervisor | query: devices | últimas posições | frontend web, mobile | `tracking.routes.ts:43` | `index.php:252` |
| GET | `/tracking/positions/:id` | admin,supervisor | path: id | posição do veículo | frontend web | `tracking.routes.ts:59` | `index.php:253` (`vehiclePosition`) |
| GET | `/tracking/events` | admin,supervisor | query: filtros | eventos | frontend web | `tracking.routes.ts:80` | `index.php:255` |
| POST | `/tracking/command` | admin | body: comando | envia comando ao rastreador | frontend web | `tracking.routes.ts:112` | `index.php:256` |
| GET | `/tracking/history/:id` | admin,supervisor | path: id; query: intervalo | histórico de rota (Haversine) | frontend web | `tracking.routes.ts:149` | `index.php:254` |
| GET | `/geofences` | admin,supervisor | — | lista cercas | frontend web (Geofences) | `geofences.routes.ts:42` | `index.php:259` |
| POST | `/geofences` | admin,supervisor | body | criada | frontend web | `geofences.routes.ts:60` | `index.php:259` |
| GET | `/geofences/:id` | admin,supervisor | path: id | detalhe | frontend web | `geofences.routes.ts:86` | `index.php:259` |
| PUT | `/geofences/:id` | admin,supervisor | path: id; body | atualizada | frontend web | `geofences.routes.ts:111` | `index.php:259` |
| DELETE | `/geofences/:id` | admin,supervisor | path: id | remoção | frontend web | `geofences.routes.ts:139` | `index.php:259` |
| POST | `/geofences/:id/vehicles` | admin,supervisor | path: id; body: veículos | vincula veículos | frontend web | `geofences.routes.ts:156` | `index.php:260` |
| DELETE | `/geofences/:id/vehicles` | admin,supervisor | path: id; body: veículos | desvincula | frontend web | `geofences.routes.ts:186` | `index.php:261` |
| GET | `/sync/status` | admin | — | status da sincronização | frontend web (Sync) | `sync.routes.ts:25` | `index.php:305` |
| POST | `/sync/test` | admin | body: config | testa conexão plataforma | frontend web | `sync.routes.ts:58` | `index.php:306` |
| POST | `/sync/execute` | admin | body | executa sync (groups/devices/positions) | frontend web | `sync.routes.ts:85` | `index.php:307` |
| GET | `/migration/platforms` | admin | — | plataformas suportadas | frontend web (Migration) | `migration.routes.ts:189` | `index.php:316` |
| POST | `/migration/test-connection` | admin | body: creds | testa conexão de origem | frontend web | `migration.routes.ts:211` | `index.php:317` |
| POST | `/migration/read-tables` | admin | body | lê tabelas de origem | frontend web | `migration.routes.ts:240` | `index.php:318` |
| GET | `/migration/rastor-tables` | admin | — | tabelas destino RASTOR | frontend web | `migration.routes.ts:265` | `index.php:319` |
| GET | `/migration/mapping` | admin | — | mapeamento de colunas | frontend web | `migration.routes.ts:290` | `index.php:320` |
| POST | `/migration/execute` | admin | body: mapeamento | executa migração | frontend web | `migration.routes.ts:308` | `index.php:321` |

---

## 13. Contratos, Suporte, Notificações

Contratos autenticados: `requireAuth` + `requireTenant` + `requireProfile('admin')` (`contracts.routes.ts:109`). As rotas públicas `/contracts/sign/:token` estão na seção 2.

| Método | Caminho | Auth/Perfil | Params principais | Retorno (resumo) | Consumidor | Node (arquivo:linha) | PHP equiv. |
|--------|---------|-------------|-------------------|------------------|-----------|----------------------|-----------|
| GET | `/contracts/signed` | admin | — | contratos assinados | frontend web (Contracts) | `contracts.routes.ts:131` | `index.php:219` |
| GET | `/contracts` | admin | — | templates/contratos | frontend web | `contracts.routes.ts:159` | `index.php:220` |
| POST | `/contracts` | admin | body | criado | frontend web | `contracts.routes.ts:181` | `index.php:220` |
| GET | `/contracts/:id` | admin | path: id | detalhe | frontend web | `contracts.routes.ts:198` | `index.php:220` |
| PUT | `/contracts/:id` | admin | path: id; body | atualizado | frontend web | `contracts.routes.ts:208` | `index.php:220` |
| DELETE | `/contracts/:id` | admin | path: id | remoção | frontend web | `contracts.routes.ts:225` | `index.php:220` |
| POST | `/contracts/:id/generate` | admin | path: id; body | gera contrato p/ assinatura | frontend web | `contracts.routes.ts:237` | `index.php:221` |
| POST | `/contracts/:id/send-whatsapp` | admin | path: id | envia link por WhatsApp | frontend web | `contracts.routes.ts:328` | `index.php:222` |
| GET | `/support-tickets` | admin,suporte | query: filtros | lista tickets | frontend web (SupportTickets) | `support-tickets.routes.ts:43` | `index.php:225` |
| POST | `/support-tickets` | admin,suporte | body | criado | frontend web | `support-tickets.routes.ts:77` | `index.php:225` |
| GET | `/support-tickets/:id` | admin,suporte | path: id | detalhe + mensagens | frontend web | `support-tickets.routes.ts:98` | `index.php:225` |
| PUT | `/support-tickets/:id` | admin,suporte | path: id; body | atualizado | frontend web | `support-tickets.routes.ts:125` | `index.php:225` |
| POST | `/support-tickets/:id/reply` | admin,suporte | path: id; body: mensagem | responde | frontend web | `support-tickets.routes.ts:144` | `index.php:226` |
| POST | `/support-tickets/:id/close` | admin,suporte | path: id | encerra | frontend web | `support-tickets.routes.ts:172` | `index.php:227` |
| DELETE | `/support-tickets/:id` | admin,suporte | path: id | remoção | frontend web | `support-tickets.routes.ts:185` | `index.php:225` |
| GET | `/notifications/unread-count` | requireAuth + requireTenant (sem perfil) | — | contagem não lidas | frontend web, mobile | `notifications.routes.ts:34` | `index.php:153` |
| GET | `/notifications` | requireAuth + requireTenant | query: filtros | lista | frontend web, mobile | `notifications.routes.ts:44` | `index.php:154` |
| POST | `/notifications` | requireAuth + requireTenant | body | cria notificação | frontend web | `notifications.routes.ts:70` | `index.php:155` |
| POST | `/notifications/:id/read` | requireAuth + requireTenant | path: id | marca como lida | frontend web, mobile | `notifications.routes.ts:92` | `index.php:156` |

---

## 13b. Cobrança — gate Asaas

Todos: `requireAuth` + `requireTenant` + `requireProfile('admin','financeiro')`. Regras de negócio em `backend-node/src/services/billing/asaas-gateway.ts`.

| Método | Caminho | Auth/Perfil | Params principais | Retorno (resumo) | Consumidor | Node (arquivo:linha) | PHP equiv. |
|--------|---------|-------------|-------------------|------------------|-----------|----------------------|-----------|
| GET | `/billing/asaas/status` | admin,financeiro | — | configurado? ambiente, saldo, webhook autenticado, contagem de faturas | frontend web (Asaas) | `asaas.routes.ts:45` | — (sem PHP) |
| GET | `/billing/asaas/balance` | admin,financeiro | — | saldo da conta Asaas | frontend web | `asaas.routes.ts:97` | — |
| POST | `/billing/asaas/invoices/:id/charge` | admin,financeiro | path: id; body: billing_type?, descricao? | emite cobranca (resolve o cliente no gateway antes) | frontend web | `asaas.routes.ts:116` | — |
| DELETE | `/billing/asaas/invoices/:id/charge` | admin,financeiro | path: id | cancela a cobranca no Asaas e libera nova emissao | frontend web | `asaas.routes.ts:140` | — |
| GET | `/billing/asaas/invoices/:id/pix` | admin,financeiro | path: id | QR Code + copia-e-cola PIX (grava o payload na fatura) | frontend web | `asaas.routes.ts:170` | — |
| POST | `/billing/asaas/invoices/:id/sync` | admin,financeiro | path: id | realinha a fatura ao status do Asaas | frontend web | `asaas.routes.ts:207` | — |
| POST | `/billing/asaas/sync` | admin,financeiro | body: limite (max 200) | reconciliacao das faturas em aberto | frontend web / cron | `asaas.routes.ts:235` | — |
| POST | `/billing/asaas/clients/:id/customer` | admin,financeiro | path: id | cadastra (ou reaproveita) o cliente no Asaas | frontend web | `asaas.routes.ts:275` | — |

---

## 14. Comunicação (WhatsApp, SMS, Bot, Automations)

Todos: `requireAuth` + `requireTenant` + `requireProfile('admin')` — exceto `/sms/*`, que aceita também `financeiro` e `suporte`.

| Método | Caminho | Auth/Perfil | Params principais | Retorno (resumo) | Consumidor | Node (arquivo:linha) | PHP equiv. |
|--------|---------|-------------|-------------------|------------------|-----------|----------------------|-----------|
| GET | `/whatsapp/status` | admin | — | status da sessão | frontend web (WhatsApp) | `whatsapp.routes.ts:39` | `index.php:286` |
| GET | `/whatsapp/qrcode` | admin | — | QR code de pareamento | frontend web | `whatsapp.routes.ts:50` | `index.php:287` |
| POST | `/whatsapp/send` | admin | body: numero, mensagem | envia texto | frontend web | `whatsapp.routes.ts:65` | `index.php:288` |
| POST | `/whatsapp/send-media` | admin | body: numero, mídia | envia mídia | frontend web | `whatsapp.routes.ts:94` | `index.php:289` |
| GET | `/whatsapp/history` | admin | query: filtros | histórico | frontend web | `whatsapp.routes.ts:109` | `index.php:290` |
| GET | `/sms/status` | admin,financeiro,suporte | — | configurado? saldo, enviados, falhas | frontend web (Sms) | `sms.routes.ts:38` | — (sem PHP) |
| ~~GET~~ | ~~`/sms/balance`~~ | — | — | **REMOVIDA em 25/08/2026** (`sms.routes.ts:76`): o saldo vem em `/sms/status` | — | — | — |
| POST | `/sms/send` | admin,financeiro,suporte | body: numero, mensagem, client_id?, invoice_id? | envia 1 SMS + grava em `sms_queue` | frontend web, régua de cobrança | `sms.routes.ts:100` | — |
| POST | `/sms/send-bulk` | admin,financeiro,suporte | body: numeros[] (máx. 1000), mensagem | envio em lote | frontend web | `sms.routes.ts:147` | — |
| GET | `/sms/history` | admin,financeiro,suporte | query: page, per_page, status | histórico local (paginado) | frontend web | `sms.routes.ts:203` | — |
| GET | `/sms/gateway-history` | admin,financeiro,suporte | query: limit, offset | histórico do próprio gateway | frontend web | `sms.routes.ts:226` | — |
| GET | `/sms/:id/delivery` | admin,financeiro,suporte | path: id | consulta DLR e atualiza a linha local | frontend web | `sms.routes.ts:239` | — |
| GET | `/bot/config` | admin | — | config do bot + `webhook_url` e `webhook_token_cadastrado` (o token em si nunca volta) | frontend web | `bot.routes.ts:310` | `index.php:282` |
| PUT | `/bot/config` | admin | body | atualiza config | frontend web | `bot.routes.ts:254` | `index.php:283` |
| POST | `/automations/block-overdue` | admin | — | bloqueia inadimplentes | frontend web (Automations) / cron | `automations.routes.ts:28` | `index.php:293` |
| POST | `/automations/generate-invoices` | admin | — | gera faturas recorrentes | frontend web / cron | `automations.routes.ts:78` | `index.php:294` |
| POST | `/automations/notify-overdue` | admin | — | notifica vencidas | frontend web / cron | `automations.routes.ts:122` | `index.php:295` |
| POST | `/automations/notify-due-soon` | admin | — | notifica a vencer | frontend web / cron | `automations.routes.ts:166` | `index.php:296` |
| POST | `/automations/process-whatsapp-queue` | admin | — | processa fila WhatsApp | frontend web / cron | `automations.routes.ts:209` | `index.php:297` |
| POST | `/automations/notify-payment` | admin | — | notifica pagamento | frontend web / cron | `automations.routes.ts:263` | `index.php:298` |

---

## 15. Consultas, Configuração e Relatórios (Plates, Settings, Integrations, Reports)

| Método | Caminho | Auth/Perfil | Params principais | Retorno (resumo) | Consumidor | Node (arquivo:linha) | PHP equiv. |
|--------|---------|-------------|-------------------|------------------|-----------|----------------------|-----------|
| GET | `/plates/lookup` | admin,supervisor | query: placa | dados da placa (wdapi2 + cache) | frontend web (Vehicles) | `plates.routes.ts:63` | `index.php:301` |
| GET | `/plates/saldo` | admin | — | saldo de créditos da API | frontend web | `plates.routes.ts:124` | `index.php:302` |
| GET | `/settings` | admin | — | config do tenant | frontend web (Settings) | `settings.routes.ts:85` | `index.php:270` |
| PUT | `/settings` | admin | body | atualiza config | frontend web | `settings.routes.ts:94` | `index.php:271` |
| POST | `/settings/logo` | admin | multipart: logo | upload de logo | frontend web | `settings.routes.ts:119` | — (sem PHP) |
| DELETE | `/settings/logo` | admin | — | remove logo | frontend web | `settings.routes.ts:159` | — (sem PHP) |
| GET | `/integrations` | admin | — | lista integrações | frontend web (Integrations) | `integrations.routes.ts:55` | `index.php:273` |
| GET | `/integrations/stats` | admin | — | contagem SMS/Email/WhatsApp | frontend web | `integrations.routes.ts:66` | `index.php:274` |
| POST | `/integrations` | admin | body (cifra creds) | criada | frontend web | `integrations.routes.ts:78` | `index.php:275` |
| GET | `/integrations/:id` | admin | path: id | detalhe | frontend web | `integrations.routes.ts:128` | `index.php:276` |
| PUT | `/integrations/:id` | admin | path: id; body | atualizada | frontend web | `integrations.routes.ts:142` | `index.php:277` |
| DELETE | `/integrations/:id` | admin | path: id | remoção | frontend web | `integrations.routes.ts:166` | `index.php:278` |
| POST | `/integrations/:id/test` | admin | path: id | testa integração (decifra creds) | frontend web | `integrations.routes.ts:177` | `index.php:279` |
| GET | `/reports/financial` | admin,financeiro | query: período | relatório financeiro | frontend web (Reports) | `reports.routes.ts:33` | `index.php:264` |
| GET | `/reports/sellers` | admin,supervisor | query: período | relatório de vendas | frontend web | `reports.routes.ts:92` | `index.php:265` |
| GET | `/reports/installations` | admin,supervisor | query: período | relatório de instalações | frontend web | `reports.routes.ts:139` | `index.php:266` |
| GET | `/reports/clients` | admin,financeiro | query: filtros | relatório de clientes | frontend web | `reports.routes.ts:186` | `index.php:267` |
| GET | `/reports/strategic` | admin,financeiro | query: período | indicadores estratégicos (MRR/ARR/LTV/CAC) | frontend web | `reports.routes.ts:233` | — (sem PHP) |

---

## 16. Roadmap — módulos novos sem equivalente PHP

Estes módulos existem apenas no backend Node (não há rotas correspondentes em `api/index.php`).

### 16.1 Leads (funil de vendas)
Base: `requireAuth` + `requireTenant` + `requireProfile('admin','supervisor','vendedor')`.

| Método | Caminho | Params principais | Retorno (resumo) | Consumidor | Node (arquivo:linha) |
|--------|---------|-------------------|------------------|-----------|----------------------|
| GET | `/leads` | query: filtros | lista de leads | frontend web (roadmap) | `leads.routes.ts:64` |
| GET | `/leads/funnel` | query: período | métricas do funil | frontend web | `leads.routes.ts:108` |
| GET | `/leads/:id` | path: id | detalhe | frontend web | `leads.routes.ts:201` |
| POST | `/leads` | body | cria lead | frontend web | `leads.routes.ts:214` |
| PUT | `/leads/:id` | path: id; body | atualiza | frontend web | `leads.routes.ts:255` |
| POST | `/leads/:id/transition` | path: id; body: etapa | move de estágio | frontend web | `leads.routes.ts:292` |
| POST | `/leads/:id/convert` | path: id | converte em cliente | frontend web | `leads.routes.ts:321` |
| DELETE | `/leads/:id` | path: id | remoção | frontend web | `leads.routes.ts:377` |

### 16.2 Dunning (régua de cobrança)
Base: `requireAuth` + `requireTenant` + `requireProfile('admin','financeiro')`.

| Método | Caminho | Params principais | Retorno (resumo) | Consumidor | Node (arquivo:linha) |
|--------|---------|-------------------|------------------|-----------|----------------------|
| GET | `/dunning/rules` | — | lista de réguas | frontend web (roadmap) | `dunning.routes.ts:41` |
| POST | `/dunning/rules` | body | cria régua | frontend web | `dunning.routes.ts:59` |
| PUT | `/dunning/rules/:id` | path: id; body | atualiza régua | frontend web | `dunning.routes.ts:78` |
| DELETE | `/dunning/rules/:id` | path: id | remove régua | frontend web | `dunning.routes.ts:95` |
| GET | `/dunning/rules/:id/steps` | path: id | passos da régua | frontend web | `dunning.routes.ts:108` |
| POST | `/dunning/steps` | body | cria passo | frontend web | `dunning.routes.ts:131` |
| PUT | `/dunning/steps/:id` | path: id; body | atualiza passo | frontend web | `dunning.routes.ts:155` |
| DELETE | `/dunning/steps/:id` | path: id | remove passo | frontend web | `dunning.routes.ts:175` |
| POST | `/dunning/run` | body: dry_run | executa worker | frontend web / cron | `dunning.routes.ts:405` |
| GET | `/dunning/executions` | query: filtros | logs de execução | frontend web | `dunning.routes.ts:418` |
| GET | `/dunning/stats` | query: período | KPIs de cobrança | frontend web | `dunning.routes.ts:443` |

### 16.3 Agenda (roteirização de técnicos)
Base: `requireAuth` + `requireTenant` + `requireProfile('admin','supervisor','instalador')`.

| Método | Caminho | Params principais | Retorno (resumo) | Consumidor | Node (arquivo:linha) |
|--------|---------|-------------------|------------------|-----------|----------------------|
| GET | `/agenda/me` | — | OS do instalador logado | mobile (instalador) | `agenda.routes.ts:53` |
| POST | `/agenda/os/:id/start` | path: id | instalador inicia OS | mobile | `agenda.routes.ts:107` |
| POST | `/agenda/os/:id/finish` | path: id | instalador conclui OS (dispara NPS) | mobile | `agenda.routes.ts:132` |
| GET | `/agenda` | query: data/instalador | lista de OS | frontend web (roadmap) | `agenda.routes.ts:165` |
| GET | `/agenda/week` | query: semana | grade 7 dias x instaladores | frontend web | `agenda.routes.ts:206` |
| POST | `/agenda/optimize` | body | otimiza rota por endereço | frontend web | `agenda.routes.ts:263` |
| POST | `/agenda/reorder` | body: ordem | reordena (drag-and-drop) | frontend web | `agenda.routes.ts:310` |
| POST | `/agenda/confirm-d1` | body | lembretes WhatsApp D-1 | frontend web / cron | `agenda.routes.ts:343` |

### 16.4 Payouts (fechamentos de vendedores/técnicos)
Base: `requireAuth` + `requireTenant` + `requireProfile('admin','financeiro')`.

| Método | Caminho | Params principais | Retorno (resumo) | Consumidor | Node (arquivo:linha) |
|--------|---------|-------------------|------------------|-----------|----------------------|
| GET | `/payouts/preview` | query: período | prévia sem persistir | frontend web (roadmap) | `payouts.routes.ts:142` |
| GET | `/payouts` | query: filtros | lista + KPIs | frontend web | `payouts.routes.ts:155` |
| POST | `/payouts/generate` | body | gera em lote | frontend web | `payouts.routes.ts:188` |
| POST | `/payouts` | body | cria payout único | frontend web | `payouts.routes.ts:250` |
| PUT | `/payouts/:id` | path: id; body | atualiza | frontend web | `payouts.routes.ts:287` |
| DELETE | `/payouts/:id` | path: id | remoção | frontend web | `payouts.routes.ts:323` |
| POST | `/payouts/:id/upload-comprovante` | path: id; multipart: file | anexa comprovante | frontend web | `payouts.routes.ts:352` |
| POST | `/payouts/:id/upload-nf` | path: id; multipart: file | anexa nota fiscal | frontend web | `payouts.routes.ts:359` |

### 16.5 NPS (autenticado — público na seção 2)
Base: `requireAuth` + `requireTenant` + `requireProfile('admin','supervisor','suporte')`.

| Método | Caminho | Params principais | Retorno (resumo) | Consumidor | Node (arquivo:linha) |
|--------|---------|-------------------|------------------|-----------|----------------------|
| GET | `/nps/stats` | query: período | score NPS + distribuição | frontend web (roadmap) | `nps.routes.ts:97` |
| GET | `/nps` | query: filtros | lista de respostas | frontend web | `nps.routes.ts:156` |

Função interna `enqueueNpsForOS(tenantId, serviceOrderId)` (`nps.routes.ts:186`) é chamada por `agenda` ao finalizar OS.

### 16.6 Referrals (programa de indicação — autenticado; público na seção 2)
Base: `requireAuth` + `requireTenant` + `requireProfile('admin','supervisor','vendedor')`.

| Método | Caminho | Params principais | Retorno (resumo) | Consumidor | Node (arquivo:linha) |
|--------|---------|-------------------|------------------|-----------|----------------------|
| GET | `/referrals/stats` | query: período | KPIs do programa | frontend web (roadmap) | `referrals.routes.ts:118` |
| GET | `/referrals` | query: filtros | lista de indicações | frontend web | `referrals.routes.ts:182` |
| POST | `/referrals/:id/credit` | path: id | credita recompensa | frontend web | `referrals.routes.ts:215` |
| PUT | `/referrals/:id` | path: id; body | atualiza status | frontend web | `referrals.routes.ts:243` |
| GET | `/referrals/code/:client_id` | path: client_id | código de indicação do cliente | frontend web | `referrals.routes.ts:261` |

---

## 17. Quem consome o quê

**Frontend Web (React PWA, `frontend/src/pages/`)** consome a maior parte da API. Mapeamento por página:

| Grupo de endpoints | Páginas do frontend web |
|--------------------|-------------------------|
| `/admin/*` (tenants, platform-plans, stats, bulk-import) | `AdminDashboard`, `Tenants`, `PlatformPlans`, `BulkImport` (super_admin) |
| `/dashboard` | `Dashboard` |
| `/clients/*` | `Clients` |
| `/vehicles`, `/vehicle-assembly`, `/plates/*` | `Vehicles`, `VehicleAssembly` |
| `/devices`, `/device-models`, `/chips`, `/fornecedores`, `/apns`, `/operadoras`, `/pacotes-mb`, `/tecnologias` | `Devices`, `DeviceModels`, `Chips`, `Fornecedores`, `Apns`, `Operadoras`, `PacotesMb`, `Tecnologias` |
| `/service-orders/*`, `/installers`, `/installation-points` | `ServiceOrders`, `Installers`, `InstallationPoints` |
| `/sellers/*` | `Sellers` |
| `/invoices/*`, `/billing/asaas/*`, `/expenses/*`, `/cashflow`, `/plans` | `Invoices`, `Asaas`, `Expenses`, `Cashflow`, `Plans` |
| `/tracking/*`, `/geofences/*`, `/sync/*`, `/migration/*` | `Tracking`, `Geofences`, `Sync`, `Migration` |
| `/contracts/*`, `/support-tickets/*`, `/notifications/*` | `Contracts`, `SupportTickets`, `Notifications` |
| `/whatsapp/*`, `/sms/*`, `/bot/config`, `/automations/*` | `WhatsApp`, `Sms`, `Automations` |
| `/settings/*`, `/integrations/*`, `/reports/*` | `Settings`, `Integrations`, `Reports` |

**Mobile (React Native, `mobile/src/screens/`)** consome o subconjunto listado como "mobile" nas tabelas: `POST /auth/login`, `GET /auth/me`, `POST /auth/logout`, `GET /dashboard`, listagens (`/clients`, `/vehicles`, `/devices`, `/device-models`, `/chips`, `/sellers`, `/invoices`, `/service-orders`), `/notifications*` e, no roadmap do instalador, `/agenda/me` e `/agenda/os/:id/{start,finish}` + `/service-orders/:id/{finish,checklist,photos}`. As telas placeholder (Tracking, Sync, WhatsApp, Cashflow, Reports, etc.) mostram resumo e remetem ao painel web (ver `CLAUDE.md` v6.2.0).

**Portal público / links por token** consome as rotas públicas da seção 2 e o portal do cliente da seção 3:
- Assinatura de contrato: `GET/POST /contracts/sign/:token`.
- Pesquisa NPS: `GET/POST /portal/nps/:token`.
- Landing de indicação: `GET/POST /portal/indique/:code`.
- App/portal do cliente (autenticado por `X-Tenant-Token` + `X-Client-Doc`): `/portal/auth`, `/portal/invoices*`, `/portal/payments`, `/portal/subscription`.

**Webhooks externos** (server-to-server, sem JWT):
- Gateways de pagamento **Asaas / MercadoPago / PayTrackMax** → `POST /webhooks/payments` (o handler detecta o provedor pelo payload, `webhooks.routes.ts:28`).
- **Bot WhatsApp** → `POST /bot/webhook/:tenantId` com token da empresa (`bot.routes.ts:199`); o antigo `POST /bot/webhook` responde 410.
- **Gateways Efí, Cora, Inter** → `POST /webhooks/cobranca/:gateway/:tenantId` (`webhooks.routes.ts:109`).

**Jobs/cron** (chamadas internas autenticadas como admin) tipicamente acionam `/automations/*`, `/dunning/run` e `/agenda/confirm-d1`.

---

## 18. Notas de cobertura Node vs PHP

- **Presentes nos dois backends:** auth, tenants(admin), users, platform-plans, dashboard, clients (todos os subrecursos), vehicles, devices, device-models, vehicle-assembly, chips, fornecedores, apns, operadoras, pacotes-mb, tecnologias, service-orders, installation-points, installers, sellers, invoices, expenses, cashflow, plans, tracking, geofences, sync, migration, contracts (+ sign público), support-tickets, notifications, automations, whatsapp, bot (+ webhook), plates, webhooks(payments), settings (exceto `/settings/logo`), integrations, reports(financial/sellers/installations/clients), bulk-import, portal do cliente.
- **Apenas no Node (roadmap / recentes):** `reports/strategic`, `settings/logo` (GET/DELETE), e os módulos **leads, dunning, agenda, payouts, nps, referrals** (incluindo suas rotas públicas `/portal/nps/:token` e `/portal/indique/:code`).
- **`sellers/:id/commissions/pay` nao existe mais no Node** (removida em 09/10/2026). Era a segunda porta de pagamento da mesma comissao, e em 04/09/2026 ela e o fechamento pagaram o mesmo vendedor duas vezes. Quem quita comissao hoje e `PUT /payouts/:id` com `status: 'pago'`, e so ele — ver `sellers.routes.ts`. No PHP legado a rota existe e chama `payCommission` (`index.php:210`).
- **NÃO DETERMINADO:** os campos exatos de body de cada POST/PUT não foram inventariados aqui rota a rota; a coluna "Params principais" resume o essencial observável nas rotas. Para o contrato de request/response detalhado do portal do cliente, ver `docs/API_PORTAL_CLIENTE.md`.

---

## 19. Nota fiscal de servico (NFS-e) — servico opcional

Contratado por CNPJ. Sem contrato ativo, toda emissao responde **422** com um
campo `motivo` legivel por maquina (`sem_contrato`, `contrato_vencido`,
`franquia_esgotada`, `sem_configuracao`, `sem_provedor`) — a tela precisa
distinguir "nao contratou" de "acabou a franquia" para oferecer a acao certa.

### Empresa (perfis admin, financeiro)

| Metodo | Rota | O que faz | Ref |
|---|---|---|---|
| GET | `/fiscal/status` | contratou? franquia? configurado? | `fiscal.routes.ts:66` |
| GET/PUT | `/fiscal/config` | dados exigidos pela prefeitura | `fiscal.routes.ts:93` |
| GET | `/fiscal/servicos-municipais` | lista da prefeitura (vazia = usar codigo) | `fiscal.routes.ts:139` |
| GET | `/fiscal/notas` | historico paginado (filtros: status, periodo) | `fiscal.routes.ts:161` |
| POST | `/fiscal/notas` | emite (`invoice_id` ou `client_id`) | `fiscal.routes.ts:184` |
| GET | `/fiscal/notas/:id` | consulta + sincroniza com o provedor | `fiscal.routes.ts:214` |
| POST | `/fiscal/notas/:id/autorizar` | antecipa emissao agendada | `fiscal.routes.ts:229` |
| POST | `/fiscal/notas/:id/cancelar` | cancela (exige `motivo`) | `fiscal.routes.ts:238` |
| GET | `/fiscal/consumo` | franquia x excedente x erro no periodo | `fiscal.routes.ts:249` |

### Plataforma (super_admin)

> **REMOVIDO:** as rotas `/admin/fiscal/{pacotes,contratos,consumo}` não existem mais (commit `54d4622`, 14/09/2026). A contratação da NF-e virou um módulo do catálogo geral: `/admin/precos/catalogo`, `/admin/precos/tabela`, `/admin/precos/pacotes`, `/admin/precos/consumo` e `/admin/assinaturas/:tenantId` (ver apêndice). Falta também nesta seção `POST /fiscal/provedor/testar`.

### Webhook

`INVOICE_CREATED`, `INVOICE_AUTHORIZED`, `INVOICE_CANCELED`, `INVOICE_ERROR`
chegam na mesma `/webhooks/payments`, com o objeto `invoice` no corpo. A nota e
localizada pelo id do provedor; evento sobre id desconhecido e ignorado.
**No código desde 16/09/2026 (deploy pendente naquela data) o evento so e aplicado com o `asaas-access-token` da empresa
dona da nota** (antes nao conferia nada), igual aos eventos `PAYMENT_*`
(`webhooks.routes.ts:150-170`).

### Duas regras que valem registrar

- **Nota recusada (`ERROR`) NAO consome franquia** — nada foi emitido.
- **Nota cancelada CONTINUA consumindo** — a emissao aconteceu. Devolver o
  credito abriria a porta para emitir e cancelar sem limite.

---

## Apêndice — Estado em 16/09/2026 (conferido contra o código)

Total real: **374 endpoints** em 58 módulos (`backend-node/src/modules/*/*.routes.ts`; 373 no mapa `docs/arquitetura/arquitetura-rastor.json` + `POST /bot/webhook/:tenantId`, criado em 16/09/2026). Perfis e detalhes por rota: ver o JSON (`api.modulos`).

### Removidos desde o retrato

| Rota | Quando / onde |
|---|---|
| `POST /devices/:id/assign` | 25/08/2026 — `devices.routes.ts:19` |
| `POST /service-orders/:id/cancel` | 25/08/2026 — `service-orders.routes.ts:34` |
| `GET /sms/balance` | 25/08/2026 — `sms.routes.ts:76` (saldo em `/sms/status`) |
| `/admin/fiscal/pacotes`, `/admin/fiscal/contratos`, `/admin/fiscal/consumo` | 14/09/2026 — commit `54d4622` (substituídos por `/admin/precos/*` e `/admin/assinaturas/*`) |
| `POST /bot/webhook` (funcional) | 16/09/2026 — responde 410; usar `/bot/webhook/:tenantId` |

### Endpoints que existem e não estão nas seções acima (90)

| Módulo | Rotas |
|---|---|
| auth (2FA) | `POST /auth/login/2fa` (pública), `GET /auth/2fa`, `POST /auth/2fa/iniciar`, `POST /auth/2fa/confirmar`, `POST /auth/2fa/desligar` |
| health | `GET /health/vigia` (exige `x-vigia-token`; sem `VIGIA_TOKEN` responde 404) |
| users | `GET /users`, `POST /users`, `GET /users/:id`, `PUT /users/:id`, `DELETE /users/:id` (admin) |
| tenants (super_admin) | `GET /admin/gateways`, `POST /admin/tenants/:id/test-connection`, `GET/PUT /admin/tenants/:id/gateway`, `POST /admin/tenants/:id/gateway/testar` |
| empresa | `GET /empresa`, `PUT /empresa`, `GET /empresa/catalogo` (admin, financeiro); `GET /admin/empresa/catalogo`, `GET/PUT /admin/empresa/:id` (super_admin) |
| precos (super_admin) | `GET /admin/precos/catalogo`, `GET /admin/precos/tabela`, `POST /admin/precos/pacotes`, `PUT /admin/precos/pacotes/:id`, `GET /admin/precos/consumo`, `GET/POST /admin/assinaturas/:tenantId`, `PUT /admin/assinaturas/item/:id` |
| observabilidade (super_admin) | `GET /admin/observabilidade/workers` |
| cobrancas | `GET/PUT /cobrancas/gateway`, `POST /cobrancas/gateway/testar`, `GET /cobrancas/faturas/:id`, `GET /cobrancas/faturas/:id/pagamentos`, `POST /cobrancas/faturas/:id/{emitir,cancelar,sincronizar,baixa-manual}`, `POST /cobrancas/carnes`, `GET /cobrancas/carnes/:carneId`, `GET/POST /cobrancas/assinaturas`, `POST /cobrancas/assinaturas/:id/cancelar` |
| webhooks | `POST /webhooks/cobranca/:gateway/:tenantId` |
| bot | `POST /bot/webhook/:tenantId` |
| client-portal | `GET /portal/fatura/:token` (pública, link da régua) |
| contracts | `GET /contracts/sign/:token/pdf`, `GET /contracts/verificar/:impressao` (públicas); `GET /contracts/variaveis`, `GET /contracts/:id/pdf` |
| clients / devices / device-models / chips | `GET /clients/facets`, `GET /devices/facets`, `GET /device-models/facets`, `POST /device-models/sync`, `GET /chips/facets`, `GET /chips/para-vincular`, `POST /chips/vinculos`, `DELETE /chips/:id/vinculo` |
| vehicles | `POST /vehicles/plano-em-lote` |
| service-orders | `GET /service-orders/tipos`, `GET /service-orders/:id/pendencias`, `GET /service-orders/:id/checklist-modelo`, `DELETE /service-orders/:id/items/:itemId`, `GET/DELETE /service-orders/:id/photos/:photoId`, `GET/POST /service-orders/:id/assinatura` |
| sync | `POST /sync/clients`, `POST /sync/geofences`, `POST /sync/device`, `POST /sync/platform-user` |
| fiscal | `POST /fiscal/provedor/testar` |
| whatsapp | `POST /whatsapp/massa` |
| automations | `POST /automations/marcar-inadimplentes`, `GET /automations/workers` |
| payouts | `GET /payouts/:id/comprovante`, `GET /payouts/:id/nf` |
| reajuste | `GET /reajustes`, `GET /reajustes/preview`, `POST /reajustes/aplicar`, `GET /indices`, `POST /indices` |
| privacidade | `GET /privacidade/catalogo`, `GET /privacidade/titular/:clientId`, `POST /privacidade/titular/:clientId/eliminar` |
| auditoria | `GET /auditoria`, `GET /auditoria/filtros`, `GET /auditoria/:entidade/:registroId` |

Observações:

- `DELETE /service-orders/:id/items` e `DELETE /service-orders/:id/photos` (com id no corpo, só admin/supervisor) continuam existindo ao lado das novas versões com id no caminho, que aceitam também `instalador`.
- `/referrals/code/:client_id` está no código como `/referrals/code/:clientId`.
- Referências `arquivo:linha` das seções 2–19 são de 05/08/2026 e se deslocaram.
