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
> | 48 módulos, ~283 rotas | **58** módulos (60 `*.routes.ts`), **374** endpoints | `backend-node/src/app.ts`, `docs/arquitetura/arquitetura-rastor.json` |
> | `trust proxy` = 1 | `trust proxy` = **2** (com 1, `req.ip` era o gateway do Docker) | `backend-node/src/app.ts:83` |
> | Login **sem** rate limit no Node | Login tem rate limit: 5/IP/5min e 10/e-mail/15min; 2FA 20/IP/5min; TOTP por usuário e IP | `backend-node/src/modules/auth/auth.controller.ts:36-39`, `:106`, `auth/totp.service.ts:351-352` |
> | Boot: `bigint` → `createApp` → `listen` | Primeiro `import './observabilidade/sentry.js'`, depois `bigint`; `iniciarAgendador()` sobe os jobs internos; o shutdown chama `pararAgendador()` antes do `close` | `backend-node/src/server.ts` |
> | Públicos antes do auth: health, contratos, NPS, indicação, `POST /bot/webhook`, webhooks, portal | Entraram `registrarNaTrilha` (trilha de auditoria, antes de tudo), `faturaPublicaRouter` (`/portal/fatura/:token`), `/contracts/verificar/:impressao`, `/webhooks/cobranca/:gateway/:tenantId`, `/health/vigia`; `POST /bot/webhook` responde **410** e o bot usa `POST /bot/webhook/:tenantId` com token; depois do `authRouter` entra `registrarMotivoDaAcao` | `backend-node/src/app.ts`, `backend-node/src/modules/bot/bot.routes.ts:191-199` |
> | 6 services externos | 34 arquivos em `src/services` (gateways Asaas, Efí, Cora, Inter, Mercado Pago; NFS-e Asaas/CaptureServices; ZapMax e WPPConnect; SMS TrackMax; e-mail; `destino-permitido.ts` anti-SSRF) | `backend-node/src/services/` |
> | 12 variáveis de ambiente | 106 chaves em `env.ts` (inclui `DB_PROVIDER`, `DATABASE_URL_POSTGRES`, `APP_URL` obrigatório, `WORKER_*`, `VIGIA_TOKEN`, `TELEGRAM_*`, `SMTP_*`, `SENTRY_DSN`, `TRACKING_SOMENTE_LEITURA`, `WEBHOOK_PAGAMENTO_SEM_TOKEN`, `UPLOADS_DIR`) | `backend-node/src/config/env.ts` |
> | Prisma singleton único | Dois clients: MySQL (`@prisma/client`) ou PostgreSQL (`.prisma/client-postgres`), escolhido por `DB_PROVIDER` no boot | `backend-node/src/config/database.ts` |
> | Versão em `health.controller.ts`; engines `>=22.0.0`; `undici` ^6, `nodemailer` ^8 | Arquivo é `health.routes.ts` (versão fixa `6.0.0-node` + `codigo.commit` vindo do arquivo `COMMIT`); engines `>=22.19.0`; `undici` ^8, `nodemailer` ^9, `vitest` ^4, `@sentry/node` ^10 | `backend-node/src/modules/health/health.routes.ts:27`, `backend-node/package.json` |
> | (listas exaustivas) | Mapa verificado de endpoints, jobs, integrações e banco | `docs/arquitetura/arquitetura-rastor.json` (373 endpoints + `POST /api/bot/webhook/:tenantId`, criado em 16/09/2026 = **374**) |
> | (operação) | Instalação, atualização, backup, restauração e rollback | `deploy/vps/RUNBOOK.md` |
> | (banco) | Deltas de banco e o migrador | `backend-node/prisma/migrar.mjs`, `backend-node/prisma/sql/`, `docs/ORIENTACAO.md` §2.4 |
> | (ambiente) | Variáveis de ambiente | `.env.docker.example`, `backend-node/.env.example`, `backend-node/src/config/env.ts` |
>
> **Antes de confiar numa afirmação do corpo, confira na fonte da linha
> correspondente.**

> Gerado em 2026-08-05 · Commit 8ab369d · RASTOR (produto TrackMax Hub) · Somente leitura

# 03 · Backend Node

Backend em produção na VPS Contabo (`https://painel.rastor.com.br`). Reescrita do backend PHP puro (`api/`) para Node, preservando compatibilidade bit-a-bit de JWT, AES-256-CBC e bcrypt, mesmas URLs sob `/api` e mesmo shape JSON. A versão reportada pela própria API é `6.0.0-node` (`backend-node/src/modules/health/health.routes.ts:27` e `:130`; desde 08/09/2026 o `/api/health` também devolve `codigo.commit`), enquanto o `package.json` ainda carrega `version: "0.1.0"` (`backend-node/package.json:3`), divergência que vale registrar.

Todos os caminhos abaixo são relativos a `backend-node/`.

---

## 1. Stack e bootstrap

| Camada | Escolha | Evidência |
|---|---|---|
| Runtime | Node.js 22 LTS (`engines.node >=22.0.0`) | `package.json:51` |
| Linguagem | TypeScript 5.7 `strict: true` | `package.json:47`, `tsconfig.json:9` |
| Módulos | ESM puro (`"type": "module"`, `module`/`moduleResolution` = `NodeNext`) | `package.json:6`, `tsconfig.json:4-5` |
| Target de compilação | `ES2023` | `tsconfig.json:3` |
| Framework HTTP | Express 5 | `package.json:24` |
| ORM | Prisma 5 | `package.json:19`, `:45` |
| Testes | Vitest | `package.json:48` |

Por ser ESM, os imports internos usam extensão `.js` mesmo apontando para arquivos `.ts` (ex.: `import { createApp } from './app.js'` em `src/server.ts:2`), padrão exigido pelo `NodeNext`.

### Entry point e ordem de boot

O entry é `src/server.ts`. A sequência é:

1. `import './utils/bigint.js'` como **primeira** linha (`src/server.ts:1`): aplica um patch global em `BigInt.prototype.toJSON` para que `JSON.stringify` não lance erro ao serializar os `BigInt` que o Prisma devolve para colunas `UnsignedBigInt` (`src/utils/bigint.ts:15-17`). Os IDs cabem em `Number` (2^53) com folga.
2. `createApp()` monta o Express (`src/server.ts:7`).
3. `app.listen(env.PORT, ...)` sobe o servidor e loga porta/ambiente/versão do Node (`src/server.ts:8-10`).

```ts
// src/server.ts:7-10 (assinatura + trecho)
const app = createApp()
const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV, node: process.version }, 'rastor api online')
})
```

### Shutdown gracioso

`shutdown(signal)` fecha o servidor HTTP, desconecta o Prisma e encerra o processo; há um `setTimeout` de 10 s com `.unref()` que força a saída se o `server.close` não completar (`src/server.ts:12-24`). Registrado para `SIGTERM` e `SIGINT` (`src/server.ts:26-27`). Além disso, `unhandledRejection` apenas loga (`:28-30`) e `uncaughtException` loga como `fatal` e faz `process.exit(1)` (`:31-34`).

```ts
// src/server.ts:12-24 (assinatura + trecho)
async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, 'shutdown iniciado')
  server.close(async (err) => {
    if (err) logger.error({ err }, 'erro ao fechar servidor http')
    await disconnectPrisma()
    process.exit(err ? 1 : 0)
  })
  setTimeout(() => { logger.warn('shutdown forcado apos 10s'); process.exit(1) }, 10_000).unref()
}
```

---

## 2. Montagem da aplicação (`createApp`)

Definida em `src/app.ts:57-155`. Toda a API vive sob o prefixo `/api`, montado ao final via `app.use('/api', api)` (`src/app.ts:149`), onde `api` é um `express.Router()` criado em `src/app.ts:94`.

### Middlewares globais (nesta ordem)

| Ordem | Middleware | Config | Linha |
|---|---|---|---|
| 1 | `trust proxy` = 2 *(era 1 no retrato)* | dois proxies (nginx do host + nginx do container) para `req.ip` correto | `src/app.ts:83` |
| 2 | `x-powered-by` desabilitado | oculta assinatura do Express | `src/app.ts:61` |
| 3 | `helmet(...)` | `contentSecurityPolicy: false`, `crossOriginEmbedderPolicy: false` | `src/app.ts:63` |
| 4 | `cors(...)` | allowlist por função (ver abaixo) | `src/app.ts:65-76` |
| 5 | `express.json({ limit: '10mb' })` | body JSON até 10 MB | `src/app.ts:78` |
| 6 | `express.urlencoded({ extended: true, limit: '10mb' })` | forms até 10 MB | `src/app.ts:79` |
| 7 | `pinoHttp(...)` | log estruturado; ignora `/api/health` no autolog; nível por status | `src/app.ts:81-91` |

**CORS allowlist:** a função de origin libera requests sem `Origin` (server-to-server, mobile) e, quando há `Origin`, só permite se constar em `env.CORS_ALLOWED_ORIGINS` (`src/app.ts:67-71`). `credentials: true`, métodos `GET/POST/PUT/PATCH/DELETE/OPTIONS` e headers permitidos incluem `Authorization`, `X-Tenant-Token`, `X-Client-Doc`, `X-DB-Token` (`src/app.ts:72-75`).

**pino-http:** `customLogLevel` classifica em `error` (erro ou `status >= 500`), `warn` (`status >= 400`) e `info` no resto (`src/app.ts:85-89`).

### Encerramento da cadeia

Depois de todos os routers: `notFoundHandler()` para `/api` que responde 404 padronizado (`src/app.ts:151`, definido em `src/middleware/error.ts:34-38`) e o `errorHandler` global (`src/app.ts:152`).

### Ordem dos routers: públicos ANTES dos autenticados

Os routers públicos são montados primeiro, entre `src/app.ts:95` e `:102`, antes de qualquer router que aplique `requireAuth`:

- `healthRouter` (`:95`)
- `contractsPublicRouter` — `/contracts/sign/:token` (`:97`)
- `npsPublicRouter` — `/nps/:token` público (`:98`)
- `referralsPublicRouter` — `/portal/indique/:code` (`:99`)
- `botPublicRouter` — `POST /bot/webhook` *(hoje responde 410)* e `POST /bot/webhook/:tenantId` com token da empresa
- `webhooksRouter` — `POST /webhooks/payments` (`:101`)
- `clientPortalRouter` — `/portal/*`, com auth própria por `X-Tenant-Token` + `X-Client-Doc` (`:102`)

Só a partir de `src/app.ts:103` (`authRouter`) entram os routers autenticados.

**Por que essa ordem importa (bug fix v6.2 de `Router.use` com prefixo):** cada router de módulo aplica sua proteção via `router.use('/path-prefix', requireAuth, ...)`, sempre **com** o prefixo de caminho. Isso é o oposto do bug corrigido na v6.2, em que um `Router.use(middleware)` **sem** path, num router montado com `api.use(router)`, passava a interceptar todas as requests `/api/*`. Como o `tenantsRouter` (primeiro com middleware) exigia `requireProfile('super_admin')`, ele devolvia 403 em `/api/clients`, `/api/vehicles` etc. O fix foi trocar `Router.use(mws)` por `Router.use('/prefixo', mws)` em 37 arquivos de rota. Confirmado no estado atual: `tenantsRouter.use('/admin', requireAuth, requireProfile('super_admin'))` (`src/modules/tenants/tenants.routes.ts:9`) e `clientsRouter.use('/clients', requireAuth, requireTenant)` (`src/modules/clients/clients.routes.ts:9`). Com o prefixo restrito, um router só intercepta seu próprio caminho; e como os públicos vêm antes, eles resolvem suas rotas sem esbarrar em middleware de auth de módulos posteriores.

---

## 3. Módulos (`src/modules/`)

São **48** módulos, cada um com `*.routes.ts` (e tipicamente `*.controller.ts` / `*.service.ts`), todos montados no `api` router em `src/app.ts:95-147`. Contagem de rotas aproximada e proteção por módulo (levantada lendo cada `.routes.ts`; a proteção base costuma vir num `router.use('/prefixo', ...)` e perfis podem variar por rota):

| Módulo | Rotas (aprox.) | Proteção | Ref. principal |
|---|---|---|---|
| health | 2 | público | `health.routes.ts:7`, `:28` |
| auth | 4 | 2 públicas (login, refresh) + 2 `requireAuth` | `auth.routes.ts:8-13` |
| tenants | 6 | `requireAuth` + `requireProfile('super_admin')` (sem tenant) | `tenants.routes.ts:9` |
| platform-plans | 5 | `requireAuth` + `requireProfile('super_admin')` (sem tenant) | `platform-plans.routes.ts:8` |
| bulk-import | 1 | `requireAuth` + `requireProfile('super_admin')` | `bulk-import.routes.ts:10` |
| users | 5 | `requireAuth` + `requireTenant` + `requireProfile('admin')` | `users.routes.ts:9` |
| dashboard | 1 | `requireAuth` + `requireTenant` | `dashboard.routes.ts:9` |
| clients | 11 | `requireAuth` + `requireTenant`, perfis por rota | `clients.routes.ts:9-16` |
| vehicles | 5 | `requireAuth` + `requireTenant` + `requireProfile('admin','supervisor')` | `vehicles.routes.ts:9-10` |
| devices | 6 | `requireAuth` + `requireTenant` + `requireProfile('admin','supervisor')` | `devices.routes.ts:9` |
| device-models | 5 | `requireAuth` + `requireTenant` + `requireProfile('admin','supervisor')` | `device-models.routes.ts:9` |
| vehicle-assembly | 4 | `requireAuth` + `requireTenant` + `requireProfile('admin','supervisor')` | `vehicle-assembly.routes.ts:9` |
| service-orders | 9 | `requireAuth` + `requireTenant`, perfis por rota (admin/supervisor/instalador) | `service-orders.routes.ts:8-13` |
| installation-points | 5 | `requireAuth` + `requireTenant` + `requireProfile('admin','supervisor')` | `installation-points.routes.ts:8` |
| installers | 5 | `requireAuth` + `requireTenant` + `requireProfile('admin','supervisor')` | `installers.routes.ts:8` |
| sellers | 6 | `requireAuth` + `requireTenant`, perfis por rota | `sellers.routes.ts:8-16` |
| invoices | 7 | `requireAuth` + `requireTenant` + `requireProfile('admin','financeiro')` | `invoices.routes.ts:8` |
| expenses | 6 | `requireAuth` + `requireTenant` + `requireProfile('admin','financeiro')` | `expenses.routes.ts:8` |
| cashflow | 1 | `requireAuth` + `requireTenant` + `requireProfile('admin','financeiro')` | `cashflow.routes.ts:10` |
| plans | 5 | `requireAuth` + `requireTenant` + `requireProfile('admin')` | `plans.routes.ts:8` |
| tracking | 5 | `requireAuth` + `requireTenant`, perfis por rota (admin, admin+supervisor) | `tracking.routes.ts:12-15` |
| geofences | 8 | `requireAuth` + `requireTenant` + `requireProfile('admin','supervisor')` | `geofences.routes.ts:12` |
| sync | 3 | `requireAuth` + `requireTenant` + `requireProfile('admin')` | `sync.routes.ts:11` |
| migration | 6 | `requireAuth` + `requireTenant` + `requireProfile('admin')` | `migration.routes.ts:12` |
| fornecedores | 5 | `requireAuth` + `requireTenant` + `requireProfile('admin','supervisor')` | `fornecedores.routes.ts:11` |
| operadoras | 5 | `requireAuth` + `requireTenant` + `requireProfile('admin','supervisor')` | `operadoras.routes.ts:11` |
| tecnologias | 5 | `requireAuth` + `requireTenant` + `requireProfile('admin','supervisor')` | `tecnologias.routes.ts:11` |
| apns | 5 | `requireAuth` + `requireTenant` + `requireProfile('admin','supervisor')` | `apns.routes.ts:11` |
| pacotes-mb | 5 | `requireAuth` + `requireTenant` + `requireProfile('admin','supervisor')` | `pacotes-mb.routes.ts:11` |
| chips | 5 | `requireAuth` + `requireTenant` + `requireProfile('admin','supervisor')` | `chips.routes.ts:13` |
| contracts | 3 públicas + 10 protegidas | público: `/contracts/sign/:token`; resto `requireAuth`+`requireTenant`+`requireProfile('admin')` | `contracts.routes.ts:16`, `:109` |
| support-tickets | 6 | `requireAuth` + `requireTenant` + `requireProfile('admin','suporte')` | `support-tickets.routes.ts:13` |
| notifications | 4 | `requireAuth` + `requireTenant` (sem perfil) | `notifications.routes.ts:11` |
| automations | 8 | `requireAuth` + `requireTenant` + `requireProfile('admin')` | `automations.routes.ts:13` |
| whatsapp | 5 | `requireAuth` + `requireTenant` + `requireProfile('admin')` | `whatsapp.routes.ts:14` |
| bot | 2 públicas + 2 protegidas | público: `POST /bot/webhook` (410) e `POST /bot/webhook/:tenantId` (token `x-webhook-token`/`?token=`); `GET/PUT /bot/config` `requireAuth`+`requireTenant`+`requireProfile('admin')` | `bot.routes.ts:191`, `:199`, `:303` |
| plates | 2 | `requireAuth` + `requireTenant`, perfis por rota (admin, supervisor) | `plates.routes.ts:12` |
| client-portal | 6 públicas | sem `requireAuth`; auth por token (`X-Tenant-Token` + `X-Client-Doc`) + rate limit | `client-portal.routes.ts:19-273` |
| webhooks | 2 | público: `/webhooks/payments` (Asaas `PAYMENT_*` e `INVOICE_*` exigem token; Mercado Pago por assinatura; PayTrackMax por token) e `/webhooks/cobranca/:gateway/:tenantId` | `webhooks.routes.ts:109`, `:137` |
| settings | 4 | `requireAuth` + `requireTenant` + `requireProfile('admin')` | `settings.routes.ts:15` |
| integrations | 5 | `requireAuth` + `requireTenant` + `requireProfile('admin')` | `integrations.routes.ts:16` |
| reports | 5 | `requireAuth` + `requireTenant`, perfis por rota (admin/financeiro/supervisor) | `reports.routes.ts:10-33` |
| payouts | 8 | `requireAuth` + `requireTenant` + `requireProfile('admin','financeiro')` | `payouts.routes.ts:33` |
| leads | 8 | `requireAuth` + `requireTenant` + `requireProfile('admin','supervisor','vendedor')` | `leads.routes.ts:16` |
| dunning | 16 | `requireAuth` + `requireTenant` + `requireProfile('admin','financeiro')` | `dunning.routes.ts:27` |
| agenda | 8 | `requireAuth` + `requireTenant` + `requireProfile('admin','supervisor','instalador')` | `agenda.routes.ts:26` |
| nps | 2 públicas + 3 protegidas | público: `/portal/nps/:token`; resto `requireAuth`+`requireTenant`+`requireProfile('admin','supervisor','suporte')` | `nps.routes.ts:18`, `:94` |
| referrals | 2 públicas + 6 protegidas | público: `/portal/indique/:code`; resto `requireAuth`+`requireTenant`+`requireProfile('admin','supervisor','vendedor')` | `referrals.routes.ts:23`, `:115` |

Total aproximado: ~283 rotas somando todos os routers, incluindo os secundários (`*PublicRouter`).

### Sete módulos que evoluíram além do CLAUDE.md

Os módulos abaixo não constam no inventário de controllers do `CLAUDE.md` (que descreve o backend PHP) e representam capacidades novas do backend Node:

| Módulo | O que agrega | Ref. |
|---|---|---|
| agenda | Agenda e roteirização de técnicos; 8 rotas para instaladores/supervisores | `agenda.routes.ts:26` |
| dunning | Régua de cobrança automatizada; o mais denso (~16 rotas) | `dunning.routes.ts:27` |
| leads | Funil de vendas / pipeline (CRM comercial) | `leads.routes.ts:16` |
| nps | Pesquisa NPS com landing público por token + stats no admin | `nps.routes.ts:18`, `:94` |
| payouts | Fechamentos financeiros de vendedores/técnicos (com upload de arquivo) | `payouts.routes.ts:33-35` |
| referrals | Programa de indicação com landing público `/portal/indique/:code` | `referrals.routes.ts:23`, `:115` |
| client-portal | Portal do cliente com auth própria por header + rate limit | `client-portal.routes.ts:19-273` |

`payouts` e `settings` também usam `multer` para upload, gravando em `process.env.UPLOADS_DIR` com fallback `/app/storage/uploads` (`payouts.routes.ts:35`, `settings.routes.ts:20`).

---

## 4. Autenticação

### JWT HS256 via `jose`

Implementado em `src/core/jwt.ts` usando a lib **`jose`** (não `jsonwebtoken`), com `SignJWT`, `jwtVerify` e `decodeJwt` (`src/core/jwt.ts:1`). O segredo é `env.JWT_SECRET` codificado em bytes (`src/core/jwt.ts:26`). Payload compatível com o `Core\JWT.php`: `sub`, `tenant_id`, `perfil`, e automaticamente `iat`, `nbf`, `exp`, `jti` (`src/core/jwt.ts:28-42`).

```ts
// src/core/jwt.ts:28-31 (assinatura + trecho)
export async function encode(payload: Pick<RastorJwtPayload, 'sub' | 'tenant_id' | 'perfil'>): Promise<string> {
  const now = Math.floor(Date.now() / 1000)
  const exp = now + env.JWT_TTL_MINUTES * 60
  return new SignJWT({ ... })
```

- `decode(token)` verifica assinatura + `HS256` e retorna `null` em falha (`src/core/jwt.ts:44-51`).
- `refresh(token)` aceita token expirado (verifica só a assinatura, com `clockTolerance` alta), e reemite desde que dentro da janela `JWT_REFRESH_TTL_MINUTES` a partir do `iat` original (`src/core/jwt.ts:57-78`).

### bcrypt cost 12

Login compara com `bcrypt.compare` e comenta a compatibilidade `$2y$`/`$2a$` do PHP (`src/modules/auth/auth.service.ts:1`, `:41`). Novos hashes usam `bcrypt.hash(senha, 12)` — cost 12 confirmado em `src/modules/users/users.service.ts:79` e `:127`.

### Fluxo de login

`src/modules/auth/auth.service.ts:31-93`: busca user por email, `bcrypt.compare`, valida `status = 'ativo'` e status do tenant (super_admin dispensa tenant), atualiza `last_login` sem bloquear a resposta, agrega branding (logo/nome do tenant) e emite o token via `encode`. Mensagens genéricas para não vazar existência de email (`:38`, `:42`).

> **Corrigido em 16/09/2026:** o login do painel TEM rate limit hoje (`auth.controller.ts:36-39`: 5/IP/5min e 10/e-mail/15min; 2FA em `:106`). A nota original abaixo descreve o estado de 05/08.
>
> Nota: `core/security.ts` traz `rateLimit`/`clearRateLimit` (DB-based, tabela `rate_limits` auto-criada), mas neste backend Node ele está ligado **apenas** ao portal do cliente (`client-portal.routes.ts:28` e `:39`), e **não** à rota `/auth/login` (`auth.controller.ts:14-24` não invoca `rateLimit`). Diferente do PHP, onde o login é rate-limited. Vale sinalizar como consequência de segunda ordem: o brute-force no login do painel não está limitado nesta camada de aplicação (pode haver mitigação no Nginx, NÃO DETERMINADO aqui).

### Middlewares de auth/tenant/profile

- **`requireAuth`** (`src/middleware/auth.ts:11-68`): extrai `Bearer`, `decode`, carrega o user (`status: 'ativo'`) do banco via Prisma, converte `BigInt`→`Number`, monta o `AuthState`, atribui a `req.auth` e executa `next()` **dentro** de `runWithAuth(state, ...)` para popular o AsyncLocalStorage.
- **`requireTenant`** (`src/middleware/tenant.ts:8-13`): super_admin passa direto; demais exigem `tenantId`.
- **`requireProfile(...allowed)`** (`src/middleware/profile.ts:8-14`): fábrica que barra se `req.auth.perfil` não está na lista.

```ts
// src/middleware/auth.ts:66-67 (trecho)
req.auth = state
runWithAuth(state, () => next())
```

### Contexto por request com AsyncLocalStorage

`src/core/auth-context.ts` mantém o `AuthState` por request via `AsyncLocalStorage` (`:23`), equivalente ao `Core\Auth` estático do PHP, acessível em qualquer ponto da chamada sem passar `req`. Expõe `runWithAuth`, `tryGet`, `get` e o helper `Auth` com `user()/id()/tenantId()/perfil()/check()` (`src/core/auth-context.ts:39-45`).

---

## 5. Camada de dados (acesso ao Prisma)

O `PrismaClient` é um **singleton** exportado como `prisma` (`src/config/database.ts:11-15`). Em não-produção ele é cacheado em `globalThis` para não vazar conexões sob `tsx watch` (`src/config/database.ts:9`, `:17`). O log do Prisma é `['warn','error']` em dev e `['error']` no resto (`src/config/database.ts:14`). `disconnectPrisma()` faz `$disconnect()` de forma defensiva e é chamado no shutdown (`src/config/database.ts:19-25`).

Padrão por módulo: `routes → controller → service`, com os services importando `prisma` diretamente (ex.: `src/modules/auth/auth.service.ts:2`). Consultas usam a API tipada do Prisma (`findFirst`, `update`, `include`, `select`), e há uso de raw SQL parametrizado em `core/security.ts` (`$executeRaw`, `$queryRaw`) para o rate limit. Como o Prisma devolve `BigInt` para colunas `UnsignedBigInt`, os services convertem para `Number` e o patch de `bigint.ts` cobre a serialização em respostas. A modelagem das tabelas é tratada em `04-BANCO-DE-DADOS.md`; aqui fica só o padrão de acesso.

---

## 6. Services externos

Seis arquivos de service em `src/services/`, cobertos em detalhe em `08-INTEGRACOES.md`:

| Service | Responsabilidade | Ref. |
|---|---|---|
| `http-client.ts` | Wrapper HTTP sobre **undici** (`Agent`+`request`), compatível com `HttpClient.php`; opções `verify_tls`/`form`/`return_headers`/`cookie` e helper `utcIso8601` | `src/services/http-client.ts:1`, `:40`, `:145` |
| `billing/asaas-service.ts` | Integração Asaas (cobrança), classe `AsaasService` sobre `undici` | `src/services/billing/asaas-service.ts:1`, `:7` |
| `tracking/traccar-service.ts` | Cliente Traccar/TrackMax, classe `TraccarService` | `src/services/tracking/traccar-service.ts:8` |
| `tracking/traccar-client-factory.ts` | `TraccarClientFactory` que resolve 1 cliente por tenant | `src/services/tracking/traccar-client-factory.ts:19` |
| `whatsapp/whatsapp-service.ts` | Envio via WhatsApp, classe `WhatsAppService` | `src/services/whatsapp/whatsapp-service.ts:10` |
| `email/email-service.ts` | SMTP via **nodemailer**; `getTransporter(tenantId)`, `sendEmail`, `isEmailConfigured` | `src/services/email/email-service.ts:9`, `:71`, `:88`, `:112` |

O `http-client` reaproveita `Agent`s por flag `verify_tls`, com default vindo de `env.HTTP_TLS_VERIFY_DEFAULT` (`src/services/http-client.ts:28-38`, `:48`).

---

## 7. Configuração e variáveis de ambiente

Centralizado em `src/config/env.ts`, que carrega `.env` (`dotenv/config`), decifra valores com prefixo `ENC:` usando `APP_KEY` e valida o shape com Zod, falhando duro no boot se algo crítico faltar (`process.exit(1)` em `:64`). O `APP_KEY` precisa começar com `base64:` ou o boot lança erro (`src/config/env.ts:10-13`).

Variáveis lidas de `process.env` (nomes; **valores nunca documentados aqui**):

| Variável | Uso | Decifra `ENC:`? | Ref. |
|---|---|---|---|
| `APP_KEY` | chave mestra AES-256 (`base64:...`) | — | `env.ts:10`, `:25` |
| `NODE_ENV` | ambiente (`development`/`test`/`production`) | não | `env.ts:21`, `:47` |
| `PORT` | porta HTTP (default 3000) | não | `env.ts:22`, `:48` |
| `LOG_LEVEL` | nível do pino | não | `env.ts:23`, `:49` |
| `DATABASE_URL` | string de conexão do Prisma | não | `env.ts:27`, `:51` |
| `JWT_SECRET` | segredo HS256 | **sim** (`decryptIfNeeded`) | `env.ts:28`, `:52` |
| `JWT_TTL_MINUTES` | validade do token (default 60) | não | `env.ts:29`, `:53` |
| `JWT_REFRESH_TTL_MINUTES` | janela de refresh (default 2880 = 48 h) | não | `env.ts:30`, `:54` |
| `CORS_ALLOWED_ORIGINS` | allowlist CSV → array | não | `env.ts:32`, `:55` |
| `HTTP_TLS_VERIFY_DEFAULT` | verificação TLS padrão (default `true`) | não | `env.ts:37`, `:56` |
| `PLATE_API_TOKEN` | token da consulta de placas (wdapi2) | **sim** | `env.ts:42`, `:57` |
| `DB_UPDATE_TOKEN` | token para operações de migration/db | não | `env.ts:43`, `:58` |

Fora do `env.ts`, há dois `process.env` diretos: `UPLOADS_DIR` (fallback `/app/storage/uploads`) em `payouts.routes.ts:35` e `settings.routes.ts:20`.

O suporte a `ENC:` reusa `maybeDecrypt` de `src/core/crypto.ts:56-64`, que decifra AES-256-CBC (formato `ENC:base64(iv||ciphertext)`) compatível bit-a-bit com o `Crypto.php` do PHP (`src/core/crypto.ts:3-9`, `:38-50`).

---

## 8. Dependências principais

Runtime (`package.json:18-33`):

| Pacote | Função |
|---|---|
| `express` ^5 | framework HTTP e roteamento (`src/app.ts:1`) |
| `@prisma/client` ^5.22 | client ORM tipado (`src/config/database.ts:1`) |
| `prisma` ^5.22 (dev) | CLI de introspecção/geração (`package.json:45`) |
| `jose` ^5.9 | assinar/verificar JWT HS256 (`src/core/jwt.ts:1`) |
| `bcrypt` ^5.1 | hash/compare de senha, cost 12 (`auth.service.ts:1`) |
| `zod` ^3.23 | validação de env e de payloads (`env.ts:2`, controllers) |
| `undici` ^6.21 | client HTTP nativo para services externos (`http-client.ts:1`) |
| `nodemailer` ^8 | envio de email SMTP (`email-service.ts:9`) |
| `helmet` ^8 | headers de segurança (`app.ts:3`) |
| `cors` ^2.8 | CORS com allowlist (`app.ts:2`) |
| `pino` ^9 + `pino-http` ^10 | logging estruturado JSON e log de request (`app.ts:4`) |
| `multer` ^2.1 | upload multipart (payouts, settings) |
| `dotenv` ^16 | carregar `.env` (`env.ts:1`) |

Dev/build relevantes: `typescript` 5.7, `tsx` (dev/watch), `vitest` (testes), `eslint`+`@typescript-eslint`, `prettier`, `pino-pretty`, `@types/*` (`package.json:34-49`).

---

## 9. Fluxo de uma request (mermaid)

```mermaid
flowchart TD
    A[HTTP request Nginx -> Node] --> B[trust proxy / x-powered-by off\napp.ts:60-61]
    B --> C[helmet\napp.ts:63]
    C --> D[cors allowlist\napp.ts:65-76]
    D --> E[express.json 10mb + urlencoded\napp.ts:78-79]
    E --> F[pino-http log\napp.ts:81-91]
    F --> G[app.use '/api' -> api Router\napp.ts:149]
    G --> H{rota publica?\napp.ts:95-102}
    H -- sim --> I[health / contracts-sign / nps / referrals /\nbot-webhook / webhooks / client-portal]
    I --> Z[controller -> service -> prisma]
    H -- nao --> J[router de modulo\n.use '/prefixo', requireAuth]
    J --> K[requireAuth: decode jose + carrega user\nauth.ts:11-68]
    K -- invalido --> X[errorHandler 401/403\nerror.ts:7]
    K -- ok --> L[runWithAuth: AsyncLocalStorage\nauth-context.ts:25]
    L --> M[requireTenant\ntenant.ts:8-13]
    M --> N[requireProfile perfis\nprofile.ts:8-14]
    N -- negado --> X
    N -- ok --> Z
    Z --> O[success / paginated\nresponse.ts:8-46]
    O --> P[JSON success:true]
    X --> Q[JSON success:false]
    Z -. erro/Zod/HttpError .-> X
```

Respostas de sucesso saem por `success()` / `paginated()` (`src/core/response.ts:8`, `:12`) no shape `{ success, message, data }` / `{ success, data, meta }`. Erros passam pelo `errorHandler`: `HttpError` vira status próprio, `ZodError` vira 422 com `errors`, e o resto vira 500 (com `error` só em `development`) — `src/middleware/error.ts:7-32`.
