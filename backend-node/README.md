# RASTOR - Backend Node.js (API de producao)

> Revalidado contra o codigo em 16/09/2026. A versao anterior deste arquivo
> era de maio/2026 e descrevia o backend como "em migracao do PHP", com 38
> modulos pendentes e o MariaDB como unico banco. Nada disso vale mais.

Este e o backend que atende **https://painel.rastor.com.br** (container
`rastor-api`). O PHP em `../api/` **nao roda em lugar nenhum** — ver
`../api/LEIA-ME.md`; ele so fica como referencia de formato do `ENC:` e do JWT.

Mapa exaustivo (endpoints, jobs, integracoes, variaveis):
`../docs/arquitetura/arquitetura-rastor.json`. Regras do projeto:
`../docs/ORIENTACAO.md`. Como subir do zero: `../docs/ONBOARDING-DEV.md`.

## Stack

| Camada | Escolha | Onde conferir |
|---|---|---|
| Runtime | Node.js `>=22.19.0`, ESM | `package.json` (`engines`, `"type": "module"`) |
| Linguagem | TypeScript 5.7 strict | `tsconfig.json` |
| Framework HTTP | Express 5 + helmet + cors | `src/app.ts` |
| ORM | Prisma 5, **dois schemas** (PostgreSQL e MariaDB) | `prisma/schema.postgres.prisma`, `prisma/schema.prisma`, `src/config/database.ts` |
| Validacao | Zod (inclusive das variaveis de ambiente) | `src/config/env.ts` |
| JWT | jose, HS256 | `src/core/jwt.ts` |
| Hash de senha | bcrypt custo 12 (politica e teto de 72 bytes em `core/senha.ts`) | `src/modules/users/users.service.ts`, `src/core/senha.ts` |
| HTTP externo | undici (com trava de destino interno) | `src/services/http-client.ts`, `src/services/destino-permitido.ts` |
| E-mail | nodemailer | `src/services/email/email-service.ts` |
| PDF | pdfkit | `src/modules/contracts/contrato-pdf.ts` |
| Uploads | multer | `src/modules/settings/`, `src/modules/payouts/` |
| Logs | pino + pino-http (com redacao de segredos) | `src/utils/logger.ts` |
| Erros | Sentry opcional (`SENTRY_DSN`) | `src/observabilidade/sentry.ts` |
| Testes | Vitest 4, contra banco real | `vitest.config.ts` |

## Banco de dados

- **Producao roda PostgreSQL 16** desde 19/08/2026 (`DB_PROVIDER=postgres`,
  container `rastor-pg`). O MariaDB 10.11 (`rastor-db`) continua de pe como
  plano de volta, sem receber escrita.
- **Atencao ao default:** `src/config/env.ts`, `.env.example` e o
  `docker-compose.yml` ainda usam `DB_PROVIDER=mysql` como padrao. Um `.env`
  sem a variavel sobe no MariaDB. `deploy/vps/gen-secrets.sh` grava `postgres`.
- **O Prisma cria o banco**, e nao o contrario: `prisma db push` aplica o
  schema (`npm run db:schema` para PostgreSQL, `db:schema:mysql` para MariaDB)
  e `prisma/migrar.mjs` aplica os deltas de `prisma/sql/` (controle em
  `schema_migrations`). Nao ha `prisma migrate` nem pasta `migrations/`.
- 81 models em cada schema, mantidos em paralelo a mao.

## Compatibilidade com o formato herdado do PHP

- `src/core/crypto.ts`: AES-256-CBC com prefixo `ENC:` e a mesma derivacao
  a partir de `APP_KEY` de `api/core/Crypto.php`. Permite ler credenciais ja
  gravadas em `tenants.api_*` e `tenant_integrations.*`.
- `src/core/jwt.ts`: HS256, payload `sub/tenant_id/perfil/iat/nbf/exp/jti`.
  Nao ha refresh token separado: `POST /api/auth/refresh` renova o proprio
  access token dentro de `JWT_REFRESH_TTL_MINUTES` (padrao 2880 = 48h).
- `bcrypt`: aceita hashes `$2y$` gravados pelo PHP.

## Estrutura de pastas

```
backend-node/
├── prisma/
│   ├── schema.postgres.prisma  # schema do banco de producao
│   ├── schema.prisma           # schema MariaDB (plano de volta)
│   ├── sql/                    # deltas (+ repetiveis/, antes-do-push/, .manifesto)
│   ├── migrar.mjs              # aplica os deltas (npm run db:migrar)
│   ├── seed-*.mjs              # base, demo, regua, contrato, precos
│   └── modelos/                # modelo de contrato padrao (Markdown)
├── src/
│   ├── server.ts               # bootstrap + agendador + graceful shutdown
│   ├── app.ts                  # Express, CORS, trilha de auditoria, montagem dos routers
│   ├── config/                 # env.ts (Zod), database.ts, dialeto.ts + testes-guarda do repo
│   ├── core/                   # crypto, jwt, totp, senha, security (rate limit), ip-do-cliente...
│   ├── middleware/             # auth, tenant, profile, error, public-rate-limit,
│   │                           # motivo-da-acao, trilha-de-auditoria
│   ├── modules/                # 58 modulos de dominio (*.routes.ts, alguns com controller/service)
│   ├── services/               # billing (Asaas, Efi, Cora, Inter, Mercado Pago), fiscal (NFS-e),
│   │                           # tracking (Traccar), whatsapp, sms, email, http-client
│   ├── workers/                # agendador em processo + 12 jobs (fila-whatsapp, vigia, ...)
│   ├── observabilidade/        # atos do sistema, alertas Telegram/e-mail, Sentry
│   ├── test-support/
│   ├── utils/                  # logger, bigint, pagination
│   └── types/express.d.ts
├── scripts/                    # exercicios e simulacoes (so contra sandbox)
├── tools/                      # analise, loadtest, migracao de dados, mapas
├── Dockerfile
└── package.json
```

A API tem **374 endpoints em 58 modulos** (373 no mapa de 16/09/2026 +
`POST /api/bot/webhook/:tenantId`). Todos sob `/api`, montados em `src/app.ts`.

## Jobs agendados

O agendador roda **dentro do processo da API** (`src/workers/agendador.ts`,
sem trava distribuida: uma replica so). Cada job liga por `WORKER_*`. Defaults
do codigo: ligados `fila-whatsapp`, `sync-posicoes`, `sync-eventos`,
`fila-plataforma`, `vigia`, `conferir-cobrancas`, `ipca`, `retencao-de-dados`;
desligados `sync-cadastros`, `regua-cobranca`, `faturas-recorrentes` e a emissao
de cobranca (`FATURAS_EMITEM_COBRANCA`). O que esta ligado **em producao** e
decidido no `.env` da VPS — nao verificavel no codigo (o mapa de 16/09/2026
registra 5 de 12 ligados).

## Webhooks publicos (sem login)

- `POST /api/webhooks/payments` — Asaas (eventos `PAYMENT_*` **e** `INVOICE_*`
  exigem o `asaas-access-token`), Mercado Pago e PayTrackMax.
- `POST /api/webhooks/cobranca/:gateway/:tenantId` — Efi, Cora, Inter, Mercado Pago.
- `POST /api/bot/webhook/:tenantId` — bot de WhatsApp. Exige o token da
  integracao `whatsapp` da empresa (`tenant_integrations.api_secret`) no header
  `x-webhook-token` ou em `?token=`. O endereco antigo `POST /api/bot/webhook`
  responde **410**. `GET /api/bot/config` devolve `webhook_url` e
  `webhook_token_cadastrado`.

## Subindo localmente (sem Docker)

Precisa de um PostgreSQL 16 acessivel.

```bash
cd backend-node
npm ci
cp .env.example .env
# Editar: DB_PROVIDER=postgres, DATABASE_URL_POSTGRES, APP_KEY, APP_URL, JWT_SECRET
npx prisma generate --schema prisma/schema.prisma
npx prisma generate --schema prisma/schema.postgres.prisma
npm run db:schema && npm run db:migrar && npm run db:semear
npm run dev
```

Acessar: http://localhost:3000/api/health

## Subindo via Docker Compose

Da raiz do projeto:

```bash
cp .env.docker.example .env      # APP_URL, DB_PASSWORD, DB_ROOT_PASSWORD e PG_PASSWORD sao obrigatorias
docker compose up -d --build
docker compose logs -f api
```

Sobe **4 containers**: `rastor-api` (Node), `rastor-pg` (PostgreSQL 16),
`rastor-db` (MariaDB 10.11) e `rastor-web` (nginx servindo `public/` + proxy
`/api`). A `api` so sobe com os dois bancos saudaveis.

Acessar: http://localhost:8080/ (o `rastor-web` publica so em `127.0.0.1:8080`).

Em servidor, o caminho oficial e `deploy/vps/deploy.sh` — ver
`deploy/vps/RUNBOOK.md`.

## Comandos uteis

```bash
npm run dev                  # tsx watch (hot reload)
npm run build                # tsc -> dist/
npm run start                # node dist/server.js
npm run lint                 # eslint com teto de avisos (--max-warnings)
npm run format               # prettier
npm test                     # vitest run (banco real)
npm run test:coverage
npm run db:schema            # prisma db push (PostgreSQL)
npm run db:schema:mysql      # prisma db push (MariaDB)
npm run db:migrar            # deltas de prisma/sql
npm run db:semear            # seed base (recusa rodar com NODE_ENV=production)
npm run db:semear:demo       # dados de demonstracao (tambem :regua e :contrato)
npm run docs:dicionario      # regenera docs/DICIONARIO-DE-DADOS.md
npm run prisma:generate
npm run map-modules
npm run analyze
npm run loadtest             # e loadtest:queries
```

## Dominio

O dominio publico de cada instalacao vem de `APP_URL` (obrigatoria; a API
recusa subir sem ela). O padrao e mesma origem: painel em `/` e API em
`/api/*`, atras do nginx do host.
