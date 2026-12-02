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
> | 48 módulos Node; services externos = traccar, asaas, whatsapp, email | **58** módulos; integrações a mais: Efí, Cora, Banco Inter, Mercado Pago, ZapMax (WhatsApp), CaptureServices (NFS-e), SMS TrackMax, IBGE (IPCA), Telegram e SMTP (alertas), Sentry | `backend-node/src/app.ts`, `backend-node/src/services/`, `backend-node/src/observabilidade/` |
> | Docker Compose com 3 serviços (`rastor-db`, `rastor-api`, `rastor-web`) | **4** serviços: `rastor-api`, `rastor-web`, `rastor-pg` (PostgreSQL 16, ativo) e `rastor-db` (MariaDB, plano de volta) | `docker-compose.yml` |
> | PWA com service worker offline | `public/sw.js` é um *kill switch* que se desregistra; `main.jsx` desregistra qualquer SW e limpa caches. **Não há modo offline** | `public/sw.js`, `frontend/src/main.jsx:12-16` |
> | `super_admin` faz bypass de tenant | Só no `requireTenant`. O `requireProfile` **não** tem bypass: super_admin recebe 403 em rota de tenant que não o liste | `backend-node/src/middleware/profile.ts:11` |
> | Públicas: portal, contrato, NPS, indicação, `POST /api/bot/webhook`, `POST /api/webhooks/payments` | `POST /api/bot/webhook` responde **410** desde 16/09/2026; o bot entra por `POST /api/bot/webhook/:tenantId` com token da empresa (`x-webhook-token` ou `?token=`). Públicas novas: `/api/portal/fatura/:token`, `/api/contracts/verificar/:impressao`, `/api/webhooks/cobranca/:gateway/:tenantId`, `/api/health/vigia` (token) | `backend-node/src/modules/bot/bot.routes.ts:191-199`, `backend-node/src/app.ts` |
> | (não citado) | Agendador de 12 jobs roda **dentro do processo da API** (`setInterval`, sem lock). Quais estão ligados em produção não é verificável no código (em 16/09/2026, na VPS: 5 de 12) | `backend-node/src/workers/agendador.ts`, `backend-node/src/server.ts` |
> | (listas exaustivas) | Mapa verificado de endpoints, jobs, integrações e banco | `docs/arquitetura/arquitetura-rastor.json` (373 endpoints + `POST /api/bot/webhook/:tenantId`, criado em 16/09/2026 = **374**) |
> | (operação) | Instalação, atualização, backup, restauração e rollback | `deploy/vps/RUNBOOK.md` |
> | (banco) | Deltas de banco e o migrador | `backend-node/prisma/migrar.mjs`, `backend-node/prisma/sql/`, `docs/ORIENTACAO.md` §2.4 |
> | (ambiente) | Variáveis de ambiente | `.env.docker.example`, `backend-node/.env.example`, `backend-node/src/config/env.ts` |
>
> **Antes de confiar numa afirmação do corpo, confira na fonte da linha
> correspondente.**

> Gerado em 2026-08-05 · Commit 8ab369d · RASTOR (produto TrackMax Hub) · Somente leitura

# 01 — Arquitetura

Porta de entrada técnica do RASTOR. Toda afirmação referencia `arquivo:linha`. Consulte também `00-INVENTARIO.md` (contagens) e `README.md` (índice geral).

## O que é o RASTOR

RASTOR é um **ERP SaaS multi-tenant de gestão para empresas de rastreamento veicular**. Ele cuida do lado de negócio da operação (CRM, vendas, faturamento recorrente, ordens de serviço, contratos, régua de cobrança, NPS, indicação, agenda de instaladores). O rastreamento de fato, isto é, a recepção de posições de GPS e a decodificação de protocolos de rastreador, é responsabilidade de plataformas externas (Traccar e TrackMax), com as quais o RASTOR **integra via API**. O sistema **não recebe GPS** diretamente; quando um tenant precisa de posições ou comandos, o RASTOR chama a plataforma de rastreamento configurada (`backend-node/src/modules/sync/sync.routes.ts:38`, `backend-node/src/modules/tracking/tracking.routes.ts`).

Cada empresa cliente é um **tenant**. Um tenant pode operar em `modo_operacao = 'api'` (sincroniza com Traccar/TrackMax) ou `'manual'` (sem sincronização; o `sync/status` retorna "modo manual" em `backend-node/src/modules/sync/sync.routes.ts:29`).

### Perfis de usuário

Sete perfis, verificados no middleware de perfil e usados em cada router (`backend-node/src/middleware/profile.ts`, invocado por exemplo em `backend-node/src/modules/dunning/dunning.routes.ts:27`):

| Perfil | Escopo |
|---|---|
| `super_admin` | Gestão da plataforma; `tenant_id = NULL`; faz bypass de tenant (`backend-node/src/middleware/tenant.ts:10`) |
| `admin` | Acesso total dentro do tenant |
| `financeiro` | Contas a receber/pagar, régua, fechamentos |
| `supervisor` | Acompanhamento de vendas/instalações |
| `vendedor` | Cadastro de clientes, funil, comissões |
| `instalador` | Ordens de serviço, agenda do dia (app mobile) |
| `suporte` | Tickets de suporte, leitura de NPS |

O `requireAuth` carrega o usuário do banco a cada request, exige `status = 'ativo'`, e rejeita usuário sem tenant que não seja super_admin (`backend-node/src/middleware/auth.ts:24`, `:41`).

## Componentes

### Dois backends funcionalmente equivalentes

O sistema tem **dois backends** que servem o mesmo frontend, as mesmas URLs `/api`, o mesmo JWT e o mesmo schema de banco:

- **Backend PHP (legado)** em `api/`: PHP 8.1 puro, micro-framework próprio (12 classes em `api/core/`). *(Corrigido em 16/09/2026: não roda mais em lugar nenhum — ver `api/LEIA-ME.md`. Na data do retrato ainda estava no cPanel.)* Versão declarada `5.5.4` (segundo `00-INVENTARIO.md:34`).
- **Backend Node (produção atual)** em `backend-node/`: Node 22 + TypeScript 5.7 + Express 5 + Prisma 5, rodando na VPS que serve `painel.rastor.com.br`. Versão declarada `6.0.0-node` (`backend-node/src/modules/health/health.routes.ts:20`).

A evolução principal (roadmap v6.3: régua, NPS, indicação, agenda, funil, indicadores SaaS) está no Node. Compatibilidade bit-a-bit foi projetada: AES-256-CBC, JWT HS256 e bcrypt cost 12 lêem os mesmos segredos que o PHP, de modo que tokens e credenciais cifradas são intercambiáveis (ver `10-COMPATIBILIDADES.md` e `backend-node/src/config/env.ts:52` que decifra `JWT_SECRET` cifrado com `APP_KEY`).

Todas as rotas Node vivem sob o prefixo `/api`, montadas em um único `express.Router()` (`backend-node/src/app.ts:94`, `:149`). As rotas públicas (sem auth) são montadas **antes** dos routers autenticados: portal do cliente, assinatura de contrato, resposta de NPS, landing de indicação, webhook do bot e webhooks de pagamento (`backend-node/src/app.ts:96`-`:102`).

### Frontend Web (PWA)

React 19 + Vite 7 + react-router-dom 7 (`frontend/package.json:13`-`:16`). Design Cupertino (iOS). PWA standalone com manifest e safe-area insets *(corrigido em 16/09/2026: o service worker é um kill switch, sem offline — `public/sw.js`)* (documentado em `memory/arquivo/SESSAO-ate-2026-09-16.md` e `CLAUDE.md`). As rotas das telas do roadmap estão em `frontend/src/App.jsx` (por exemplo `strategic` em `:134`, `leads` em `:92`, `dunning` em `:113`, `agenda` em `:107`, `nps` em `:126`, `referrals` em `:93`). As páginas públicas `NpsRespond` e `ReferralLanding` são servidas fora do layout autenticado (`frontend/src/App.jsx:75`-`:76`).

### Mobile App (React Native / Expo)

Pasta `mobile/`: Expo SDK 54 + React Native 0.81 + React Navigation 7 (`mobile/package.json:17`-`:25`). Bundle `com.trackmax.rastor`, mesma API e mesmo JWT do web. O perfil `instalador` abre um stack simplificado (`InstallerStack`) em vez do drawer de ERP (`memory/project_estado_v6_3.md:34`-`:38`).

### Banco e infraestrutura

*(Corrigido em 16/09/2026: banco de produção é PostgreSQL 16 — `schema.postgres.prisma`, 81 models — com MariaDB como plano de volta; o compose tem quatro serviços, incluindo `rastor-pg`.)* Texto de 05/08: MariaDB 10.11, Prisma como ORM no Node (schema em `backend-node/prisma/schema.prisma`, 56 models segundo `00-INVENTARIO.md:43`). Deploy via Docker Compose com três serviços: `rastor-db` (MariaDB), `rastor-api` (Node na porta 3000, exposta só internamente) e `rastor-web` (nginx alpine servindo o build React e fazendo proxy `/api` para a API), conforme `docker-compose.yml:8`, `:31`, `:61`. O container web escuta HTTP em `127.0.0.1:8080` do host; o SSL termina no nginx do host (`docker-compose.yml:71`). Detalhes de topologia real (Mikrotik, reverse proxy `webserver-chr5`, certbot) em `memory/arquivo/SESSAO-ate-2026-09-16.md` e `09-INFRAESTRUTURA-DEPLOY.md`.

## Multi-tenant

Todo dado de negócio é escopado por `tenant_id`. Os routers autenticados de tenant aplicam a cadeia `requireAuth → requireTenant → requireProfile(...)` (exemplo `backend-node/src/modules/dunning/dunning.routes.ts:27`). O `requireTenant` deixa `super_admin` passar sem tenant e bloqueia qualquer outro perfil sem `tenantId` (`backend-node/src/middleware/tenant.ts:10`-`:12`). Rotas de super_admin usam apenas `requireAuth + requireProfile('super_admin')` e prefixo `/admin/*` (`backend-node/src/modules/bulk-import/bulk-import.routes.ts:10`).

## Diagrama — fluxo geral

```mermaid
flowchart TB
    subgraph Clientes["Usuários"]
        OP["Operador / Admin do tenant<br/>(navegador)"]
        MOB["App do instalador<br/>(Expo / RN)"]
        CLI["Cliente final<br/>(portal público)"]
    end

    subgraph Externos["Serviços externos entrando"]
        WH["Gateways de cobrança<br/>Asaas / Mercado Pago / Efí / Cora / Inter<br/>(webhooks)"]
        BOT["WhatsApp bot<br/>(webhook)"]
    end

    subgraph Borda["Borda / rede"]
        NGX["nginx (host + container)<br/>SSL, proxy /api"]
    end

    subgraph API["API (produção: Node · legado: PHP)"]
        NODE["backend-node<br/>Express 5 · /api/*"]
        PHP["api/ PHP 8.1<br/>(legado, não roda)"]
    end

    DB[("PostgreSQL 16 (ativo)<br/>MariaDB 10.11 (plano de volta)<br/>81 tabelas")]

    subgraph Rastreio["Plataformas de rastreamento (externas)"]
        TRACCAR["Traccar / TrackMax<br/>(posições, comandos, bloqueio)"]
    end

    OP -->|HTTPS + JWT| NGX
    MOB -->|HTTPS + JWT| NGX
    CLI -->|X-Tenant-Token + X-Client-Doc| NGX
    WH -->|POST /api/webhooks/payments<br/>POST /api/webhooks/cobranca/:gateway/:tenantId| NGX
    BOT -->|POST /api/bot/webhook/:tenantId + token| NGX

    NGX -->|/api -> :3000| NODE
    NODE --> DB

    NODE <-->|REST: posições / comandos / disabled| TRACCAR
```

O portal público do cliente autentica por headers `X-Tenant-Token` (hash SHA-256 contra `portal_api_token_hash`) mais `X-Client-Doc` (`backend-node/src/modules/client-portal/client-portal.routes.ts:43`-`:48`). Os webhooks de cobrança e o webhook do bot entram sem JWT, montados antes da cadeia de auth (`backend-node/src/app.ts:100`-`:101`).

## Diagrama — dependências entre camadas

```mermaid
flowchart LR
    FEWEB["Frontend Web<br/>React 19 / PWA"] --> APIP["/api/* (Express)"]
    FEMOB["Mobile<br/>Expo / RN"] --> APIP
    PORTAL["Portal público<br/>/api/portal/*"] --> APIP

    APIP --> MW["Middlewares<br/>auth · tenant · profile · error"]
    MW --> MODS["58 módulos<br/>src/modules/*"]
    MODS --> CORE["Core<br/>crypto · jwt · response · security"]
    MODS --> SVC["Services externos<br/>traccar · asaas · whatsapp · email · http-client"]
    MODS --> PRISMA["Prisma Client"]
    PRISMA --> DB[("PostgreSQL 16<br/>(MariaDB = plano de volta)")]
    SVC --> EXT["Traccar/TrackMax · Asaas · Efí · Cora · Inter ·<br/>Mercado Pago · ZapMax · SMS · CaptureServices ·<br/>SMTP · wdapi2 · IBGE"]

    CORE --> ENV["config/env.ts<br/>(Zod + decrypt ENC:)"]
```

Os services externos ficam em `backend-node/src/services/` (`billing/asaas-service.ts`, `tracking/traccar-service.ts`, `tracking/traccar-client-factory.ts`, `whatsapp/whatsapp-service.ts`, `email/email-service.ts`, `http-client.ts`). A configuração de ambiente é validada por Zod e decifra valores com prefixo `ENC:` usando `APP_KEY` (`backend-node/src/config/env.ts:20`-`:67`).

## Para onde ir a seguir

- Contagens e forma do sistema: `00-INVENTARIO.md`.
- Compatibilidades, versões e limites de hospedagem: `10-COMPATIBILIDADES.md`.
- Módulos do roadmap (régua, NPS, indicação, agenda, funil, indicadores, portal, bulk import, sync/migração): `11-MODULOS.md`.
- Integrações externas em detalhe: `08-INTEGRACOES.md`. Infra/deploy: `09-INFRAESTRUTURA-DEPLOY.md`.
