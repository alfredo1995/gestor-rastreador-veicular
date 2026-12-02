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
> | "backend PHP legado do RASTOR, que ainda roda no cPanel/LiteSpeed" | Não roda: `trackmax.com.br/sistemas/rastor/rastor_v1/index.php` responde 404 (verificado em 21/08/2026, registrado em `api/LEIA-ME.md`); o compose não tem serviço PHP. O código de `api/` não mudou desde a cópia inicial, então as referências a `api/*` deste arquivo continuam valendo | `api/LEIA-ME.md`, `docker-compose.yml`, `git log -- api` |
> | `.htaccess:109` reescreve `^api` para `api/index.php`; WAF em `.htaccess:11-146` | O `.htaccess` da raiz ganhou um cabeçalho "ESTE ARQUIVO NAO PROTEGE NADA. NAO E LIDO POR NINGUEM" e as linhas deslocaram (rewrite agora em `.htaccess:190`). O WAF **não foi portado** para o nginx/Node | `.htaccess:1-8`, `.htaccess:190` |
> | Migrations: contagem e tabela de controle "NÃO DETERMINADO" | 28 migrations nomeadas; controle em `rastor_migrations` (criada em `api/migrations.php:557-563`, lida em `:573`, gravada em `:619`) | `api/migrations.php` |
> | Contagens (41 controllers, 16 models, 12 core, 3 middlewares, 5 services, 217 rotas expandidas) | Conferem com `api/` hoje | `api/controllers/`, `api/models/`, `api/core/`, `api/services/` |
> | (listas exaustivas) | Mapa verificado de endpoints, jobs, integrações e banco | `docs/arquitetura/arquitetura-rastor.json` (373 endpoints + `POST /api/bot/webhook/:tenantId`, criado em 16/09/2026 = **374**) |
> | (operação) | Instalação, atualização, backup, restauração e rollback | `deploy/vps/RUNBOOK.md` |
> | (banco) | Deltas de banco e o migrador | `backend-node/prisma/migrar.mjs`, `backend-node/prisma/sql/`, `docs/ORIENTACAO.md` §2.4 |
> | (ambiente) | Variáveis de ambiente | `.env.docker.example`, `backend-node/.env.example`, `backend-node/src/config/env.ts` |
>
> **Antes de confiar numa afirmação do corpo, confira na fonte da linha
> correspondente.**

> Gerado em 2026-08-05 · Commit 8ab369d · RASTOR (produto TrackMax Hub) · Somente leitura

# 02 · Backend PHP (legado `api/`)

Documentação do backend PHP legado do RASTOR. **Ele não roda em lugar nenhum desde 08/05/2026** (substituído por `backend-node/`); o texto original dizia "que ainda roda no cPanel/LiteSpeed". Toda afirmação abaixo está ancorada em `arquivo:linha`. Marcações:

- **[FRAMEWORK-PRÓPRIO]** — código de infraestrutura próprio em `api/core/`, reaproveitável entre projetos.
- **[APLICAÇÃO]** — código específico do domínio RASTOR (controllers, models, services, rotas).

Detalhes de integrações externas (Traccar, Asaas, WhatsApp, wdapi2) ficam em `08-INTEGRACOES.md`; aqui as classes de serviço são apenas citadas.

---

## 1. Visão geral

O backend é PHP 8.1 puro, **sem Composer, sem vendor/, sem framework**. O ponto de entrada único é `api/index.php`, que orquestra o ciclo completo do request.

| Aspecto | Onde | Referência |
|---|---|---|
| Entry point | Bootstrap, handlers de erro, CORS, security headers, definição de rotas, dispatch | `api/index.php:43` (autoload), `api/index.php:325` (dispatch) |
| Autoload próprio | PSR-4 manual via `spl_autoload_register`, mapeia namespaces para pastas | `api/autoload.php:14` [FRAMEWORK-PRÓPRIO] |
| Rewrite / WAF | `.htaccess` na raiz reescreve `^api(/.*)?$ → api/index.php` (arquivo não é lido por ninguém hoje) | `.htaccess:190` |
| Timezone | `America/Sao_Paulo` fixo | `api/index.php:40` |
| Erros | `display_errors=0`; exception handler devolve JSON 500, expõe trace só com `APP_DEBUG=true` | `api/index.php:11`, `api/index.php:13-33` |
| `.env` | Carregado por `Core\Env::load()` com auto-descriptografia de valores `ENC:` | `api/index.php:46-47` |

O autoload (`api/autoload.php:17-24`) mapeia seis namespaces: `Core\ → api/core/`, `Models\ → api/models/`, `Controllers\ → api/controllers/`, `Middleware\ → api/middleware/`, `Services\ → api/services/`, `Helpers\ → api/helpers/`. Resolve o primeiro prefixo que casar e faz `require` do arquivo correspondente (`api/autoload.php:26-37`).

O CORS usa allowlist explícita, sem `*`: só ecoa a `Origin` recebida quando ela consta na lista (`api/index.php:57-67`), caindo para a primeira origem permitida quando não há match (impacto só em browser). A allowlist vem de `api/config/app.php:32-40`, com override por `CORS_ALLOWED_ORIGINS` no `.env` (`api/config/app.php:10-17`).

---

## 2. As 12 classes core `api/core/` [FRAMEWORK-PRÓPRIO]

| Classe | O que faz | Ponto central |
|---|---|---|
| `Router` | Roteador REST: verbos, params `{id}`, grupos, middleware, `apiResource` | `api/core/Router.php:130` (`dispatch`) |
| `JWT` | HS256 puro (`hash_hmac`): `encode`, `decode`, `refresh` | `api/core/JWT.php:48` (assinatura HMAC) |
| `Model` | ORM base PDO: CRUD, `paginate`, `sum`, `count`, scope multi-tenant, `fillable`/`hidden` | `api/core/Model.php:69` (`paginate`) |
| `Crypto` | AES-256-CBC com prefixo `ENC:` (`encrypt`/`decrypt`/`maybe*`) | `api/core/Crypto.php:45` (`encrypt`) |
| `Env` | Parser `.env` two-pass, resolve `${VAR}`, auto-decrypt `ENC:` via `APP_KEY` | `api/core/Env.php:57-70` (segundo passo) |
| `Security` | Rate limit em DB, scanner SQLi/XSS/path-traversal, log de ataques | `api/core/Security.php:158` (`scanRequest`) |
| `Validator` | Regras `required`, `email`, `min/max`, `in`, `unique`, `exists`, `sometimes`, `nullable` | `api/core/Validator.php:62` (`applyRule`) |
| `Request` | Abstrai HTTP: body JSON, query, headers, `bearerToken`, `ip` | `api/core/Request.php:107` (`bearerToken`) |
| `Response` | Respostas JSON padronizadas: `success`, `error`, `paginated`, injeta debug | `api/core/Response.php:10` (`json`) |
| `Database` | Singleton PDO (MariaDB), `ERRMODE_EXCEPTION`, `EMULATE_PREPARES=false` | `api/core/Database.php:16` (`getInstance`) |
| `Auth` | Estado estático do usuário/tenant autenticado no request | `api/core/Auth.php:14` (`setUser`) |
| `Debug` | Coleta queries/timeline/memória e injeta no JSON quando `APP_DEBUG=true` | `api/core/Debug.php:25` (`init`) |

### Router em detalhe (`api/core/Router.php`)

- **Verbos** — `get/post/put/patch/delete` delegam a `add()` (`api/core/Router.php:35-58`), que compõe prefixo e middleware do grupo atual antes de registrar a rota (`api/core/Router.php:20-33`).
- **Grupos** — `group(['middleware'=>..., 'prefix'=>...], $cb)` empilha opções em `$groupStack`, executa o callback e desempilha (`api/core/Router.php:82-89`). Prefixo e middleware acumulados vêm de `currentPrefix()` / `currentMiddleware()` (`api/core/Router.php:91-112`).
- **`apiResource($uri, $controller, $mws)` → 5 rotas** (`api/core/Router.php:68-77`):

  | Método | URI | Ação |
  |---|---|---|
  | GET | `/resource` | `index` |
  | POST | `/resource` | `store` |
  | GET | `/resource/{id}` | `show` |
  | PUT | `/resource/{id}` | `update` |
  | DELETE | `/resource/{id}` | `destroy` |

- **Params dinâmicos** — `{id}` vira grupo nomeado no regex `(?P<id>[^/]+)` (`api/core/Router.php:197-202`); os matches nomeados são expostos por `getParams()`/`getParam()` (`api/core/Router.php:117-125`).
- **Dispatch** — normaliza a URI, remove base path para funcionar em subdiretório (`api/core/Router.php:135-142`), casa método+regex, roda a pilha de middleware e então executa o handler, seja `Closure` ou `[Controller::class, 'method']` instanciando o controller (`api/core/Router.php:152-186`). Sem match: `Response::error('Rota nao encontrada.', 404)` (`api/core/Router.php:190`).
- **Resolução de middleware** — aliases `auth`/`tenant`/`profile` mapeiam para as classes de `api/middleware/` (`api/core/Router.php:228-237`); parâmetros vêm depois de `:` (ex.: `profile:admin,financeiro`), separados por vírgula (`api/core/Router.php:210-215`).

---

## 3. Camadas: fluxo de uma request

`api/index.php` monta o pipeline: define handlers de erro, carrega autoload e `.env`, inicializa `Debug`, aplica CORS e security headers, roda o **Security scanner** antes de qualquer rota, e só então despacha pelo `Router`.

```mermaid
flowchart TD
    A[".htaccess rewrite<br/>^api → api/index.php"] --> B["index.php bootstrap<br/>autoload + Env.load + Debug.init"]
    B --> C["CORS + Security Headers<br/>index.php:52-77"]
    C --> D["Security::scanRequest<br/>index.php:88 · bloqueia 403"]
    D --> E["Router::dispatch<br/>index.php:325"]
    E --> F["Match verbo + regex<br/>Router.php:152"]
    F --> G["runMiddleware<br/>auth → tenant → profile"]
    G --> H["Controller::metodo(Request, Router)"]
    H --> I["Model (PDO)<br/>tenant scope + fillable"]
    I --> J["Response::success/error/paginated<br/>JSON + debug"]
    D -->|ameaça detectada| K["Security::logAttack<br/>+ HTTP 403"]
    G -->|falha| L["HTTP 401 / 403"]
```

O scanner roda **antes** do router (`api/index.php:87-92`): se `scanRequest` retorna um tipo de ameaça, grava o ataque e responde 403 sem chegar a nenhum controller. Requests `OPTIONS` (preflight) são cortados com 204 já no bootstrap (`api/index.php:79-82`) e novamente no dispatch (`api/core/Router.php:145-149`).

---

## 4. Middlewares `api/middleware/` [APLICAÇÃO]

Todos implementam `handle(Request $request, array $params = []): void` e abortam via `Response::error()` quando a validação falha (o `exit` embutido em `Response::json` interrompe a pilha).

| Middleware | Alias | O que valida | Referência |
|---|---|---|---|
| `AuthMiddleware` | `auth` | Extrai bearer, decodifica JWT, busca `users` com `status='ativo'`, popula `Auth::setUser`. 401 sem token/inválido; 403 se usuário não-super_admin sem tenant | `api/middleware/AuthMiddleware.php:18`; busca do usuário em `:50-57`; regra super_admin em `:66-68` |
| `TenantMiddleware` | `tenant` | Exige `Auth::check()`; `super_admin` passa sem tenant; demais precisam de `Auth::tenantId()` | `api/middleware/TenantMiddleware.php:15`; bypass super_admin em `:22`; exigência de tenant em `:26` |
| `ProfileMiddleware` | `profile` | Recebe perfis permitidos como `$params`; 403 se `Auth::perfil()` não estiver na lista | `api/middleware/ProfileMiddleware.php:15`; checagem em `:23` |

A pilha padrão para rotas protegidas é `['auth','tenant']` (`api/index.php:142`); super admin usa `['auth','profile:super_admin']` (`api/index.php:133`). O `AuthMiddleware` carrega o usuário direto do banco a cada request (não confia só no payload do token), garantindo que contas desativadas percam acesso imediatamente (`api/middleware/AuthMiddleware.php:51-62`).

---

## 5. Models (16) `api/models/` [APLICAÇÃO]

Todos estendem `Core\Model` e declaram apenas `$table`, `$multiTenant` e `$fillable` (exceto `User`, que também define `$hidden`). O scope multi-tenant é aplicado automaticamente pelo `Core\Model` quando `$multiTenant = true` **e** um `tenantId` é passado: as queries recebem `AND tenant_id = ?` em `find`/`paginate`/`update`/`delete`/`count`/`sum` (`api/core/Model.php:38-41`, `:85-88`, `:257-260`, `:278-281`). `$fillable` filtra o payload em `create`/`update` via `filterFillable` (`api/core/Model.php:381-387`); `$hidden` remove campos na saída via `hideFields` (`api/core/Model.php:389-395`).

| Model | Tabela | multiTenant | fillable | hidden |
|---|---|---|---|---|
| `Tenant` | `tenants` | **false** | 33 | — |
| `PlatformPlan` | `platform_plans` | **false** | 6 | — |
| `User` | `users` | true | 11 | sim (`User.php:15`) |
| `Client` | `clients` | true | 22 | — |
| `Vehicle` | `vehicles` | true | 18 | — |
| `Device` | `devices` | true | 15 | — |
| `DeviceAssignment` | `device_assignments` | true | 7 | — |
| `Plan` | `plans` | true | 9 | — |
| `Seller` | `sellers` | true | 8 | — |
| `Installer` | `installers` | true | 8 | — |
| `Invoice` | `invoices` | true | 15 | — |
| `ServiceOrder` | `service_orders` | true | 16 | — |
| `Expense` | `expenses` | true | 7 | — |
| `SupportTicket` | `support_tickets` | true | 7 | — |
| `ContractTemplate` | `contract_templates` | true | 4 | — |
| `Notification` | `notifications` | true | 8 | — |

`$table` está sempre na linha 9 e `$multiTenant` na linha 10 de cada arquivo (padrão idêntico). `Tenant` e `PlatformPlan` são globais (não escopados por tenant) porque representam a camada de plataforma; `Tenant.php:11-23` lista os 33 campos, incluindo credenciais de integração (`api_senha`, `integ_*`, `portal_api_token`) que são cifradas na escrita pelos controllers (ver seção 8). `User` é o único com `$hidden` (esconde a senha na serialização).

---

## 6. Controllers (41) `api/controllers/` [APLICAÇÃO]

Assinatura padrão dos métodos de rota: `(Request $request, Router $router): void`. Agrupados por área funcional.

### Autenticação e plataforma

| Controller | Responsabilidade | Métodos-chave |
|---|---|---|
| `AuthController` | Login (rate-limited), JWT, sessão | `login`, `me`, `logout`, `refresh` |
| `TenantController` | CRUD de empresas, stats, token de portal, cifra credenciais | `index/store/show/update/destroy`, `stats`, `generatePortalToken` |
| `PlatformPlanController` | CRUD de planos da plataforma (por nº de veículos) | `index/store/show/update/destroy` |
| `BulkImportController` | Importa CSV/TSV em lote (veículos, clientes, devices, chips) | `import` |
| `DashboardController` | KPIs consolidados do tenant | `index` |
| `UserController` | CRUD de usuários (perfis, bcrypt, email único) | `index/store/show/update/destroy` |

### CRM

| Controller | Responsabilidade | Métodos-chave |
|---|---|---|
| `ClientController` | CRUD de clientes + duplicidade, inativar/reativar, veículos, notas, histórico | `index/store/show/update/destroy`, `checkDuplicate`, `vehicles`, `inactivate`, `reactivate`, `payments`, `history`, `tickets`, `notes`, `addNote` |
| `ClientPortalController` | API pública do portal do cliente (auth por headers) | `auth`, `invoices`, `invoiceDetail`, `segundaVia`, `payments`, `subscription` |
| `ContractController` | Modelos de contrato, geração, assinatura digital, envio WhatsApp | `index/store/show/update/destroy`, `generate`, `signPage`, `sign`, `signed`, `sendWhatsApp` |
| `SupportTicketController` | Tickets de suporte com respostas e fechamento | `index/store/show/update/destroy`, `reply`, `close` |
| `NotificationController` | Notificações e contagem de não-lidas | `index`, `store`, `markAsRead`, `unreadCount` |

### Veículos, dispositivos e cadastros

| Controller | Responsabilidade | Métodos-chave |
|---|---|---|
| `VehicleController` | CRUD de veículos (limite por plano, delete em 3 modos) | `index/store/show/update/destroy` |
| `VehicleAssemblyController` | Montagem device+chip+veículo | `index`, `available`, `store`, `destroy` |
| `DeviceController` | CRUD de dispositivos + atribuição | `index/store/show/update/destroy`, `assign` |
| `DeviceModelController` | Cadastro de modelos de rastreador | `index/store/show/update/destroy` |
| `ChipController` | Chips de operadora | `index/store/show/update/destroy` |
| `FornecedorController` | Fornecedores de rastreadores | `index/store/show/update/destroy` |
| `ApnController` | APNs (Access Point Name) | `index/store/show/update/destroy` |
| `OperadoraController` | Operadoras de telefonia | `index/store/show/update/destroy` |
| `PacoteMbController` | Pacotes de dados (MB) por operadora | `index/store/show/update/destroy` |
| `TecnologiaController` | Tecnologias de rastreamento | `index/store/show/update/destroy` |
| `PlateController` | Consulta de placas (wdapi2) + cache + saldo | `lookup`, `saldo` |

### Financeiro

| Controller | Responsabilidade | Métodos-chave |
|---|---|---|
| `InvoiceController` | Faturas: gerar, calcular, marcar pago, atrasadas | `index/store/show/update/destroy`, `markAsPaid`, `calculate`, `overdue` |
| `ExpenseController` | Contas a pagar (despesas) | `index/store/show/update/destroy`, `markAsPaid` |
| `CashflowController` | Fluxo de caixa consolidado | `index` |
| `PlanController` | Planos de rastreamento do tenant | `index/store/show/update/destroy` |
| `SellerController` | Vendedores: ranking, comissões, pagamento | `index/store/show/update/destroy`, `ranking`, `commissions`, `payCommission` |
| `WebhookController` | Webhooks de pagamento (Asaas/MercadoPago/PayTrackMax) | `payments` |

### Operacional e técnico

| Controller | Responsabilidade | Métodos-chave |
|---|---|---|
| `ServiceOrderController` | Ordens de serviço: itens, checklist, fotos, finalizar/cancelar | `index/store/show/update`, `finish`, `cancel`, `destroy`, `addItem`, `removeItem`, `saveChecklist`, `addPhoto`, `removePhoto` |
| `InstallerController` | Instaladores | `index/store/show/update/destroy` |
| `InstallationPointController` | Pontos de instalação | `index/store/show/update/destroy` |

### Rastreamento e integrações

| Controller | Responsabilidade | Métodos-chave |
|---|---|---|
| `TrackingController` | Posições, eventos, histórico (Haversine), comandos | `status`, `positions`, `vehiclePosition`, `events`, `history`, `sendCommand` |
| `GeofenceController` | Cercas virtuais + associação de veículos | `index/store/show/update/destroy`, `addVehicles`, `removeVehicles` |
| `SyncController` | Sincronização com plataforma (Traccar/TrackMax) | `status`, `test`, `execute` |
| `MigrationController` | Migração de dados de plataformas externas | `platforms`, `testConnection`, `readTables`, `rastorTables`, `mapping`, `execute` |
| `WhatsAppController` | Status, QR code, envio de texto/mídia, histórico | `status`, `qrcode`, `send`, `sendMedia`, `history` |
| `BotController` | Bot WhatsApp (webhook público + config) | `webhook`, `config`, `updateConfig` |
| `AutomationController` | Bloqueio inadimplentes, faturas, notificações, fila WhatsApp | `blockOverdue`, `generateInvoices`, `notifyOverdue`, `notifyDueSoon`, `processWhatsAppQueue`, `notifyPayment` |

### Configuração e relatórios

| Controller | Responsabilidade | Métodos-chave |
|---|---|---|
| `TenantSettingsController` | Configurações do tenant (empresa, financeiro, marketing) | `index`, `update` |
| `TenantIntegrationsController` | CRUD de integrações + teste de conexão (cifra credenciais) | `index/store/show/update/destroy`, `stats`, `test` |
| `ReportController` | Relatórios financeiro/vendedores/instalações/clientes | `financial`, `sellers`, `installations`, `clients` |

O mapeamento rota → controller está inteiro em `api/index.php:100-322`. Rotas públicas (sem auth): info da API, `POST /auth/login`, `POST /webhooks/payments`, `POST /bot/webhook`, assinatura de contrato por token, e os 6 endpoints do portal do cliente (`api/index.php:116-130`).

---

## 7. Services (5) `api/services/` [APLICAÇÃO]

Camada de integração externa. Detalhes protocolares em `08-INTEGRACOES.md`; resumo aqui:

| Service | Papel | Referência |
|---|---|---|
| `HttpClient` | Wrapper cURL sem dependências; injeta `Accept: application/json`, `verify_tls` por request, form-encoding e captura de cookie/headers; helper `utcIso8601()` | `api/services/HttpClient.php:26` (`request`) |
| `TraccarClientFactory` | Garante **um** `TraccarService` por tenant no request; lookup em 3 fontes (`tenants.api_*` → `tenant_integrations` → `tracking_accounts`), com cache estático | `api/services/tracking/TraccarClientFactory.php:29` (`forTenant`) |
| `TraccarService` | Cliente Traccar/TrackMax: devices, posições, comandos, `safeUpdateDeviceAttrs` (GET-merge-PUT) | `api/services/tracking/TraccarService.php` |
| `AsaasService` | Cobrança Asaas (construtor recebe `apiKey` + flag sandbox) | `api/services/billing/AsaasService.php:12` |
| `WhatsAppService` | Envio via API WhatsApp (`sendText`, `sendMedia`, `sendDocument`, QR code, instâncias) | `api/services/whatsapp/WhatsAppService.php:13` |

Princípio central do `HttpClient`: todas as chamadas HTTP externas passam por ele (0 `curl_init` inline nos controllers após o hardening da v5.5.2), sempre com `Accept: application/json` (`api/services/HttpClient.php:41`) e TLS controlável por request (`api/services/HttpClient.php:36`, default lido de `HTTP_TLS_VERIFY_DEFAULT`).

---

## 8. Segurança

### 8.1 Scanner de runtime — `Core\Security`

`scanRequest()` roda no bootstrap, antes do router (`api/index.php:88`), varrendo query string, URI e body JSON recursivamente (`api/core/Security.php:158-179`, recursão limitada a profundidade 5 em `:181-201`). Detecta:

- **SQL injection** — 23 padrões regex (`UNION SELECT`, `INSERT INTO`, `DROP TABLE`, `SLEEP(`, `BENCHMARK(`, `information_schema`, `' OR 1=1`, stacked queries, etc.) em `api/core/Security.php:115-138`.
- **XSS** — 10 padrões (`<script`, `javascript:`, handlers `on*=`, `document.cookie`, `<iframe`, `<svg ... on*=`) com decode de entidades/URL antes de casar (`api/core/Security.php:140-151`, `:213-225`).
- **Path traversal** — `../`, `..\`, `%2e%2e` sobre a URI decodificada (`api/core/Security.php:227-231`).

Ao detectar, `logAttack()` grava em `api/storage/logs/security_YYYY-MM-DD.log` (IP, URI, user-agent) e a request morre com 403 (`api/core/Security.php:267-285`; disparo em `api/index.php:89-92`).

### 8.2 Rate limiting

DB-based, sem Redis (compatível com hospedagem compartilhada). `rateLimit($action,$identifier,$max,$window)` cria a tabela `rate_limits` sob demanda, limpa expirados e conta tentativas na janela (`api/core/Security.php:21-60`); é **fail-open** (libera em caso de erro de DB, `:56-59`). No login: 5/IP a cada 5 min e 10/email a cada 15 min, com `clearRateLimit` após sucesso e HTTP 429 quando bloqueado (`api/controllers/AuthController.php:21-24`, `:35-37`, `:54-55`).

### 8.3 WAF no `.htaccess`

Camada de borda antes do PHP (`.htaccess`):

- **Security headers globais** — `X-Content-Type-Options`, `X-Frame-Options`, `Strict-Transport-Security` (1 ano), `Referrer-Policy`, `Permissions-Policy`; remove `X-Powered-By`/`Server` (`.htaccess:11-27`).
- **Bloqueio de pastas/arquivos sensíveis** — `.git`, `.env`, `.claude`, `docs/`, `deploy/`, `frontend/`, e as internas da API (`api/config`, `api/core`, `api/models`, `api/middleware`, `api/services`, `api/sql`, `api/controllers`) em `.htaccess:40-60`.
- **WAF na query string** — SQLi (`.htaccess:67-73`), path traversal (`:76-78`), XSS (`:81-83`), null bytes (`:86-88`), PHP wrappers/RFI (`:91-92`).
- **Bad bots** — bloqueia `sqlmap`, `nikto`, `nmap`, `acunetix`, `nuclei`, etc. por user-agent (`.htaccess:97-98`).
- **Extensões perigosas** — `Require all denied` para `.env`, `.sql`, `.bak`, `.yml`, `.json`, `.md`, etc. (`.htaccess:125-129`); arquivos ocultos exceto `.htaccess` (`:132-136`).
- **Limite de body** — 10 MB (`.htaccess:142`, `:146`).

Os security headers também são reforçados no PHP em `api/index.php:74-77`.

### 8.4 Criptografia AES-256-CBC — `Core\Crypto`

Valores sensíveis são gravados como `ENC:base64(iv.ciphertext)` (`api/core/Crypto.php:14`, `:45-60`). A chave mestra é a **`APP_KEY`** (`base64:` + 32 bytes) parseada em `api/core/Crypto.php:27-39`. Fluxos:

- **`.env`** — `Core\Env` faz two-pass: primeiro extrai `APP_KEY`, depois descriptografa todo valor `ENC:` de forma transparente para o resto do app (`api/core/Env.php:54-70`). `APP_KEY` é lida de volta por `Env::getAppKey()` (`api/core/Env.php:83-86`).
- **Colunas do banco** — `maybeEncrypt()`/`maybeDecrypt()` são backward-compatible (texto plano legado passa direto) e usam `Env::getAppKey()` (`api/core/Crypto.php:111-149`). Aplicadas em `TenantController`, `TenantIntegrationsController` e `ClientPortalController` para campos `api_senha`, `integ_*`, `api_key`, `api_secret`, tokens.

### 8.5 Onde ficam as credenciais (localizações, sem valores)

- **`APP_KEY`** (chave mestra AES): credencial presente em `.env:12`; consumida em `api/core/Crypto.php:27` e `api/core/Env.php:55`.
- **`DB_PASSWORD`**: credencial presente em `.env:19`; exigida sem fallback em `api/config/database.php:10-15`.
- **`JWT_SECRET`**: credencial presente em `.env:22`; lida em `api/config/app.php:26` e usada em `api/core/JWT.php:18`.
- **`PLATE_API_TOKEN`** (wdapi2): credencial presente em `.env:25`.
- **`DB_UPDATE_TOKEN`** (guarda das migrations): credencial presente em `.env:33`; validada em `api/migrations.php:22-34`.
- **Config de DB** (host/user/db): `api/config/database.php:18-24`, todos com override por env.

Nenhum valor de credencial é reproduzido nesta documentação.

---

## 9. Sistema de migrations via browser — `api/migrations.php`

Migrations rodam por HTTP, sem CLI (o servidor cPanel tem `shell_exec` desabilitado). Renomeado de `db-update.php` na v5.5.4 porque o ModSecurity/OWASP CRS bloqueava o nome antigo (`api/migrations.php:5-8`).

Funcionamento:

1. **Acesso protegido** — exige `DB_UPDATE_TOKEN`. Sem token no `.env`, responde 503 e bloqueia tudo (`api/migrations.php:22-28`). O token pode vir por `?token=` ou header `X-DB-Token`, comparado com `hash_equals` (timing-safe); divergência resulta em 403 + log em `api/storage/logs/db_update_blocked_*.log` (`api/migrations.php:30-50`). `display_errors=0` para nunca vazar stack trace (`api/migrations.php:14`).
2. **Registro declarativo** — cada migration é uma chave única mapeando para um array de comandos SQL (`api/migrations.php:58` em diante). Muitas usam padrão idempotente: `CREATE TABLE IF NOT EXISTS`, ou checagem em `INFORMATION_SCHEMA.COLUMNS` + `PREPARE/EXECUTE` para adicionar coluna só se não existir (`api/migrations.php:82-86`), e `INSERT ... SELECT ... WHERE NOT EXISTS` para seeds (`api/migrations.php:88-107`).
3. **Rastreamento** — a tabela `rastor_migrations` marca o que já foi executado, evitando reaplicação: criada em `api/migrations.php:557-563`, lida em `:573`, gravada com `INSERT IGNORE` em `:619`. São 28 migrations nomeadas.

O bootstrap carrega o mesmo autoload e `Core\Env` do app principal (`api/migrations.php:18-19`), então valores `ENC:` do `.env` já vêm descriptografados para a conexão de DB.

---

### NÃO DETERMINADO

- ~~Contagem exata das migrations e tabela de controle~~ — resolvido em 16/09/2026 (ver seção 9).
- Regras de validação específicas por controller (ex.: quais campos cada `store`/`update` valida) não foram exaustivamente inventariadas; a mecânica de validação está coberta em `Core\Validator`.
