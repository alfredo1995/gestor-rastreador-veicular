> Revalidado contra o código em 2026-09-16. Substitui a fotografia de 05/08/2026 (commit `8ab369d`): versões atualizadas a partir dos `package.json`, PostgreSQL como banco ativo, service worker descrito como ele é hoje (kill switch, sem offline) e o PHP/cPanel tratado como legado que não roda.

# 10 — Compatibilidades

Versões, plataformas suportadas, limites e riscos. Visão geral em `01-ARQUITETURA.md`; mapa verificado em `docs/arquitetura/arquitetura-rastor.json`.

## Versões por camada

| Camada | Tecnologia | Versão | Onde consta |
|---|---|---|---|
| Backend Node | Node.js | `>=22.19.0` (imagem `node:22-alpine`) | `backend-node/package.json` (`engines`), `backend-node/Dockerfile` |
| Backend Node | TypeScript | `^5.7.2` | `backend-node/package.json` |
| Backend Node | Express | `^5.0.0` | idem |
| Backend Node | Prisma / `@prisma/client` | `^5.22.0` | idem |
| Backend Node | Zod | `^3.23.8` | idem |
| Backend Node | jose (JWT) | `^5.9.6` | idem |
| Backend Node | bcrypt | `^6.0.0` | idem |
| Backend Node | nodemailer | `^9.0.5` | idem |
| Backend Node | undici (HTTP client) | `^8.10.0` | idem |
| Backend Node | helmet / pino / multer / pdfkit / @sentry/node | `^8.0.0` / `^9.5.0` / `^2.2.0` / `^0.20.1` / `^10.70.0` | idem |
| Backend Node | Vitest | `^4.1.11` | idem (devDependencies) |
| Banco (ativo) | PostgreSQL | 16 | `docker-compose.yml` (serviço `postgres`), `backend-node/prisma/schema.postgres.prisma` |
| Banco (plano de volta) | MariaDB | 10.11 | `docker-compose.yml` (serviço `mariadb`), `backend-node/prisma/schema.prisma` |
| Frontend | React / react-dom | `^19.2.0` | `frontend/package.json` |
| Frontend | Vite | `^7.3.1` | idem |
| Frontend | react-router-dom | `^7.13.1` | idem |
| Frontend | axios / leaflet | `^1.13.6` / `^1.9.4` | idem |
| Mobile | Expo SDK | `~54.0.33` | `mobile/package.json` |
| Mobile | React Native | `0.81.5` | idem |
| Mobile | React | `19.1.0` | idem |
| Mobile | React Navigation (native/drawer/native-stack) | `^7.x` | idem |
| Mobile | TypeScript | `~5.9.2` | idem |
| Legado (não roda) | PHP | 8.1 puro | `api/` — ver `api/LEIA-ME.md` |

O React do mobile (`19.1.0`) e o do web (`^19.2.0`) são da família 19 em versões diferentes; esperado, porque o RN 0.81 casa com a própria versão de React. Não há código React compartilhado entre os dois.

## Requisitos de runtime (backend Node)

Fonte: `backend-node/src/config/env.ts`. O boot falha se:
- `APP_KEY` não começar com `base64:`;
- `JWT_SECRET` faltar (mínimo 16 caracteres) ou a URL do banco do provider ativo faltar;
- `APP_URL` faltar (o `docker-compose.yml` também recusa carregar sem ela).

Valores `ENC:` (ex.: `JWT_SECRET`, `PLATE_API_TOKEN`, `SMTP_PASS`) são decifrados com `APP_KEY` no carregamento. Defaults relevantes: `DB_PROVIDER=mysql` (**produção usa `postgres`**, gravado pelo `gen-secrets.sh`), `JWT_TTL_MINUTES=60`, `JWT_REFRESH_TTL_MINUTES=2880` (48 h), `HTTP_TLS_VERIFY_DEFAULT=true`, `HTTP_PERMITIR_REDE_INTERNA=false`, `TRACKING_SOMENTE_LEITURA=false`, `WEBHOOK_PAGAMENTO_SEM_TOKEN=false`.

## Dois bancos, um ativo

Há dois schemas Prisma mantidos à mão em paralelo, com o mesmo conjunto de 81 modelos: `schema.postgres.prisma` (ativo) e `schema.prisma` (MariaDB). O cliente Postgres é gerado em `node_modules/.prisma/client-postgres` e carregado quando `DB_PROVIDER=postgres` (`backend-node/src/config/database.ts`); só um cliente fica ativo por processo (não há escrita dupla). Diferenças de dialeto isoladas em `backend-node/src/config/dialeto.ts`. Deltas SQL em `backend-node/prisma/sql/` declaram `-- dialeto: postgres|mysql|ambos`. O CI roda só em PostgreSQL.

## Compatibilidade com o PHP legado

O PHP (`api/`) não roda, mas continua sendo a especificação de compatibilidade de três coisas que ainda importam:
- **AES-256-CBC com prefixo `ENC:`** (`backend-node/src/core/crypto.ts` ↔ `api/core/Crypto.php`): valores cifrados na época do PHP continuam legíveis com a mesma `APP_KEY`.
- **JWT HS256** com o mesmo formato de payload (`backend-node/src/core/jwt.ts`).
- **bcrypt**: o Node normaliza o prefixo `$2y$` do PHP ao comparar senha.

`memory/arquivo/SESSAO-ate-2026-09-16.md` registra que a `APP_KEY` de produção e a de desenvolvimento são diferentes: valor cifrado para produção precisa da chave de produção (**não verificável no código**).

As limitações da hospedagem cPanel (PHP 8.1, `disable_functions`, ModSecurity) só valem para o legado e o site institucional; não afetam o sistema em produção.

### Decisões de projeto que sobreviveram à troca de hospedagem
- **Rate limit em tabela (`rate_limits`), sem Redis** (`backend-node/src/core/security.ts`, `middleware/public-rate-limit.ts`). É *fail-open*: se o banco falhar, a requisição passa.
- **Jobs dentro do processo da API** (`backend-node/src/workers/agendador.ts`, `setInterval`, sem lock distribuído): escalar a API para 2+ réplicas executaria cada job N vezes.

## Plataformas de rastreamento suportadas via API

**Traccar** (v5 e v6) e **TrackMax** — catálogo em `GET /api/migration/platforms` (`backend-node/src/modules/migration/migration.routes.ts`). O RASTOR consome posições, eventos e comandos e faz bloqueio via `TraccarService.safeUpdateDeviceAttrs` (`backend-node/src/modules/dunning/dunning.bloqueio.ts`).

- **Modo de operação**: `tenants.modo_operacao` = `'api'` ou `'manual'`; fora de `'api'` a sincronização recusa (`backend-node/src/modules/sync/sync.routes.ts`).
- **Credenciais**: `TraccarClientFactory.forTenant` busca `tenants.api_*` → `tenant_integrations` (`tipo LIKE 'traccar%'`) → `tracking_accounts`; cifradas em repouso.
- **TLS**: default `HTTP_TLS_VERIFY_DEFAULT=true`; override por empresa em `tenants.api_verify_tls`.
- **Trava de escrita**: `TRACKING_SOMENTE_LEITURA=true` impede qualquer escrita na plataforma.

Demais integrações em `08-INTEGRACOES.md`.

## Browsers, mobile e PWA

- **PWA**: `public/manifest.json` (standalone, theme `#007AFF`, ícones 180/192/512) e meta tags de iPhone — o painel continua instalável. **Não há modo offline**: `public/sw.js` é um *kill switch* que apaga caches e se desregistra, e `frontend/src/main.jsx` desregistra qualquer service worker a cada carga (desligado desde 09/05/2026 por causa do erro "Expected JS but got HTML").
- **Web responsivo**: drawer com overlay em `<=768px`, alvos de toque `>=44pt`, tabelas com rolagem horizontal, modais em sheet (`frontend/src/styles/cupertino.css`).
- **App nativo**: Expo, bundle id `com.trackmax.rastor` (`mobile/app.json`); **não publicado** nas lojas (ver `mobile/PUBLICACAO.md`).
- **CORS**: allowlist `CORS_ALLOWED_ORIGINS`; requisição sem `Origin` (servidor-a-servidor, app) passa; cabeçalhos aceitos incluem `X-Tenant-Token`, `X-Client-Doc`, `X-DB-Token` (`backend-node/src/app.ts`).

## Dependências e riscos

- **Lockfiles versionados**: `backend-node/`, `frontend/`, `mobile/` e `tools/package-lock.json` estão no git. CI roda `npm ci` e `npm audit --omit=dev --audit-level=moderate` (barra backend e frontend; no mobile só relata). Dependabot semanal (`.github/dependabot.yml`).
- **Faixas abertas** (`^`/`~`) na maioria das dependências; os locks fixam o que o CI e a imagem instalam.
- **Default `DB_PROVIDER=mysql`**: um `.env` incompleto sobe silenciosamente no MariaDB legado.
- **Segredos em `memory/`**: `memory/reference_credenciais.md` e `memory/vps_acesso.md` estão versionados (achado da arquitetura de 16/09/2026). Rotação é pendência operacional.
- **`PLATE_API_TOKEN`**: situação em produção **não verificável no código**; sem ele a consulta de placa responde erro explícito.
