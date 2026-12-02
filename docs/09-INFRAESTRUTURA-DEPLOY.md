> Revalidado contra o código em 2026-09-16. Substitui a fotografia de 05/08/2026 (commit `8ab369d`), que descrevia 3 containers, MariaDB como banco, a VPS antiga `161.97.163.168`, o cPanel PHP como ambiente vivo e arquivos de deploy que não existem mais (`run-seeds.sh`, `nginx-painel.rastor.com.br.conf`).
>
> Passo a passo operacional: `deploy/vps/RUNBOOK.md`. Mapa verificado (código + levantamento na VPS): `docs/arquitetura/arquitetura-rastor.json`, chaves `infraestrutura`, `deploy`, `jobs_e_agendamentos`. Itens marcados "levantamento de 16/09/2026" vêm da VPS e **não são verificáveis no código**.

# Infraestrutura e Deploy

Stack Docker de 4 serviços, imagem multi-stage do backend Node, nginx interno, topologia de produção, variáveis de ambiente (nomes, nunca valores), agendamentos do host e kit de deploy em `deploy/vps/`.

Regra de segredos: valores sensíveis podem usar prefixo `ENC:` (AES-256-CBC, chave mestra `APP_KEY`), decifrados no boot por `backend-node/src/config/env.ts`. Aqui só nomes.

---

## 1. Stack Docker (`docker-compose.yml`)

Quatro serviços na rede bridge `rastor`. Subir com `docker compose up -d --build`; logs com `docker compose logs -f api`. Todos com log `json-file` limitado a 20 MB × 5.

| Serviço | Container | Imagem/Build | Portas (host) | Volumes |
|---|---|---|---|---|
| `postgres` | `rastor-pg` | `postgres:16` | `127.0.0.1:${PG_PORT_HOST:-5432}:5432` | `postgres_data` |
| `mariadb` | `rastor-db` | `mariadb:10.11` | `127.0.0.1:${DB_PORT_HOST:-3306}:3306` | `mariadb_data`; init `./docker/mariadb/init` (ro) |
| `api` | `rastor-api` | build `./backend-node/Dockerfile` | `expose 3000` (só rede interna) | `rastor_uploads` → `${UPLOADS_DIR:-/app/storage/uploads}` |
| `web` | `rastor-web` | `nginx:alpine` | `127.0.0.1:8080:80` | `./docker/nginx/conf.d` (ro), `./public` (ro), `rastor_uploads` (ro), `nginx_logs` |

- **Banco ativo = `DB_PROVIDER`.** PostgreSQL 16 é o banco de produção desde 19/08/2026; o MariaDB fica ao lado, populado, como plano de volta (trocar `DB_PROVIDER=mysql` e recriar a api). **Atenção:** o default de `DB_PROVIDER` no compose e em `env.ts` é `mysql`; o `.env` gerado por `deploy/vps/gen-secrets.sh` grava `postgres`.
- `api` depende dos **dois** bancos `healthy`; `web` depende de `api`.
- `APP_URL` é obrigatória (o compose recusa carregar sem ela); `DB_PASSWORD` e `DB_ROOT_PASSWORD` também. `PG_PASSWORD` vazia faz o container do Postgres recusar subir.
- SSL **não** termina no container: nginx do host faz 443 → `127.0.0.1:8080`.
- Produção (levantamento de 16/09/2026): `DB_PORT_HOST=3307` e `PG_PORT_HOST=5433`, porque a VPS tem MariaDB nativo na 3306. O comentário do compose sobre o vizinho `vl01.trackmax.com.br` está desatualizado: os vizinhos atuais são `tec.trackmax.com.br` e `portal-tags.trackmax.com.br`.

### Imagem do backend (`backend-node/Dockerfile`, multi-stage)
- **builder**: `node:22-alpine` + `python3 make g++ openssl`; `npm ci`; `prisma generate` para **os dois** schemas (`schema.prisma` e `schema.postgres.prisma`); `npm run build`.
- **runtime**: `node:22-alpine` + `tini openssl tzdata`; `npm ci --omit=dev`; copia `dist`, `node_modules/.prisma`, `prisma/`, `COMMIT` (preenchido pelo `git archive` via `export-subst`) e a CLI do Prisma + engines (usadas pelo `prisma db push` do deploy); usuário não-root `rastor` (uid 1001); pré-cria `/app/storage/uploads/logos`; `HEALTHCHECK` em `/api/health` (30 s); `ENTRYPOINT tini`, `CMD node dist/server.js`.

### Nginx interno (`docker/nginx/conf.d/rastor.conf` + `snippets/seguranca.conf`)
- Upstream `rastor_api` → `api:3000`, keepalive 32; `client_max_body_size 10m` no server, `3m` em `/api/`; gzip.
- Cabeçalhos de segurança numa fonte única (`snippets/seguranca.conf`, incluído em cada location); em `/api/` o nginx esconde (`proxy_hide_header`) os equivalentes do helmet para não duplicar.
- Bloqueia dotfiles, extensões sensíveis (`.env .sql .sh .yml .md` …) e **qualquer código de servidor** (`.php .phtml .phar .py` …) → 404.
- `/uploads/payouts/` e `/uploads/ordens/` → 404 (servidos só pela API com checagem de empresa); `/uploads/` público com cache 1 h.
- `/sw.js` sem cache; `/assets/*` cache 30 d imutável; SPA fallback em `index.html` sem cache.
- O `public/sw.js` atual é um **kill switch** que se desregistra e limpa caches; não há PWA offline.

---

## 2. Topologia de produção

- **Painel + API**: `https://painel.rastor.com.br`, VPS `169.58.49.81` (`tec.trackmax.com.br`, Ubuntu 24.04), stack em `/opt/rastor`. VPS **compartilhada**: no mesmo host rodam nginx 1.24, PHP-FPM 8.4 e MariaDB nativo dos sistemas TrackMax/TAGMAX (`tec.trackmax.com.br`, `portal-tags.trackmax.com.br`, entrada OsmAnd na 5055) e vsftpd (levantamento de 16/09/2026).
- **Site institucional**: `rastor.com.br` em hospedagem cPanel separada (`31.170.162.227`), ver `site/README.md`.
- **PHP legado (`api/`)**: não roda em lugar nenhum. A antiga URL `trackmax.com.br/sistemas/rastor/rastor_v1` responde 404 (ver `api/LEIA-ME.md`).
- **VPS antiga `161.97.163.168`**: fora de uso; o DNS não aponta mais para ela.

```mermaid
flowchart TB
    subgraph CLIENTES [Clientes]
      W[Navegador / App mobile]
      G[Gateways, provedores de WhatsApp]
    end

    subgraph VPS [VPS 169.58.49.81 - Ubuntu 24.04 - compartilhada]
      HOST[nginx do HOST\nLet's Encrypt\n443 -> 127.0.0.1:8080]
      subgraph COMPOSE [Docker Compose - rede rastor]
        WEB[rastor-web\nnginx:alpine :80\nSPA + proxy /api]
        API[rastor-api\nNode 22 :3000\n+ agendador de jobs]
        PG[(rastor-pg\nPostgreSQL 16\nATIVO)]
        DB[(rastor-db\nMariaDB 10.11\nplano de volta)]
      end
      CRON[cron do host\nbackup, restauracao, vigia.sh]
      HOST --> WEB
      WEB -- /api --> API
      API --> PG
      API -. DB_PROVIDER=mysql .-> DB
      CRON --> PG
      CRON --> DB
    end

    W -- HTTPS painel.rastor.com.br --> HOST
    G -- webhooks HTTPS --> HOST
    API -- saída --> EXT[Traccar/TrackMax · Asaas · Efí · Cora · Inter · Mercado Pago · CaptureServices · ZapMax/WPPConnect · SMS TrackMax · SMTP · wdapi2 · IBGE · Telegram · Sentry]
```

---

## 3. Variáveis de ambiente

Fonte da verdade: `backend-node/src/config/env.ts` (Zod; falha no boot se algo crítico faltar). Molde completo do compose: `.env.docker.example` (raiz). Molde para rodar o backend fora do Docker: `backend-node/.env.example`. **O bloco `environment:` do serviço `api` enumera as variáveis uma a uma: o que não estiver lá não chega ao container.**

| Grupo | Variáveis |
|---|---|
| Banco | `DB_PROVIDER` (`mysql`\|`postgres`), `DATABASE_URL` (MariaDB), `DATABASE_URL_POSTGRES`, `PG_DATABASE`, `PG_USERNAME`, `PG_PASSWORD`, `PG_HOST`, `PG_PORT`, `PG_PORT_HOST`, `DB_DATABASE`, `DB_USERNAME`, `DB_PASSWORD`, `DB_ROOT_PASSWORD`, `DB_PORT_HOST`, `DB_POOL_LIMIT`, `DB_POOL_TIMEOUT` |
| Aplicação | `NODE_ENV`, `PORT`, `LOG_LEVEL`, `TZ`, `APP_KEY`, `APP_URL`, `UPLOADS_DIR` |
| Autenticação | `JWT_SECRET`, `JWT_TTL_MINUTES` (60), `JWT_REFRESH_TTL_MINUTES` (2880 = 48 h), `CORS_ALLOWED_ORIGINS` |
| Saída HTTP e travas | `HTTP_TLS_VERIFY_DEFAULT`, `HTTP_PERMITIR_REDE_INTERNA`, `TRACKING_SOMENTE_LEITURA`, `WEBHOOK_PAGAMENTO_SEM_TOKEN` |
| Integrações globais | `PLATE_API_TOKEN`, `DB_UPDATE_TOKEN` |
| Observabilidade | `VIGIA_TOKEN`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `ALERTA_EMAILS`, `SENTRY_DSN` |
| Jobs | `WORKER_FILA_WHATSAPP(_SEGUNDOS)`, `WORKER_SYNC_POSICOES(_SEGUNDOS)`, `WORKER_SYNC_EVENTOS(_SEGUNDOS)`, `WORKER_FILA_PLATAFORMA(_SEGUNDOS)`, `WORKER_VIGIA(_SEGUNDOS)`, `WORKER_SYNC_CADASTROS(_HORARIO)`, `WORKER_REGUA_COBRANCA`/`WORKER_REGUA_HORARIO`, `WORKER_FATURAS_RECORRENTES`/`WORKER_FATURAS_HORARIO`, `WORKER_EMISSAO_HORARIO`, `WORKER_CONFERIR_COBRANCAS(_HORARIO)`, `WORKER_RETENCAO(_HORARIO)`, `WORKER_IPCA(_HORARIO)`, `FATURAS_EMITEM_COBRANCA` |
| Só scripts do host (lidas do `.env`) | `ALERTA_WEBHOOK` (vigia.sh), `BACKUP_REMOTO_CIFRADO`, `BACKUP_CHAVE_ARQUIVO`, `MANTER_DIAS` (backup-banco.sh) |

Sensíveis: `APP_KEY` (perdê-la torna irrecuperáveis as credenciais `ENC:` do banco), senhas de banco, `JWT_SECRET`, `PLATE_API_TOKEN`, `DB_UPDATE_TOKEN`, `VIGIA_TOKEN`, `TELEGRAM_BOT_TOKEN`, `SMTP_PASS`, `SENTRY_DSN`.

---

## 4. Jobs e agendamentos

### Dentro do processo da API (`backend-node/src/workers/agendador.ts`)
`setInterval` em memória, **sem lock distribuído** (supõe uma réplica). Execuções gravadas em `job_runs`; estado em `GET /api/admin/observabilidade/workers` e `GET /api/automations/workers`.

| Job | Default no código | Agenda default | Produção (levantamento 16/09/2026) |
|---|---|---|---|
| `fila-whatsapp` | ligado | 30 s | desligado |
| `sync-posicoes` | ligado | 120 s | desligado |
| `sync-eventos` | ligado | 900 s | desligado |
| `fila-plataforma` | ligado | 120 s | **ligado** |
| `vigia` | ligado | 600 s | **ligado** |
| `sync-cadastros` | desligado | 04:00 | desligado |
| `conferir-cobrancas` | ligado | 07:00 | **ligado** |
| `emitir-cobrancas` | desligado (`FATURAS_EMITEM_COBRANCA`) | 07:30 | desligado |
| `ipca` | ligado | 08:00 | **ligado** |
| `regua-cobranca` | desligado | 09:00 | desligado |
| `faturas-recorrentes` | desligado | 06:00 | desligado |
| `retencao-de-dados` | ligado | 03:00 | **ligado** |

Horários do agendador seguem `TZ` do processo (`America/Sao_Paulo`).

### Cron do host (`scripts/cron.d-rastor` → `/etc/cron.d/rastor`, instalado à mão)
| Linha | Script |
|---|---|
| `15 3 * * *` | `scripts/backup-banco.sh` |
| `40 3 * * 0` | `scripts/testar-restauracao.sh` |
| `*/5 * * * *` | `scripts/vigia.sh` (curl em `/api/health` e `/`; falha → `ALERTA_WEBHOOK`) |

**Os horários são do relógio do host (Berlim, CEST/CET), não de Brasília.** `CRON_TZ` nunca funcionou no cron do Ubuntu (Vixie 3.0pl1) e é reprovado por `backend-node/src/config/agendamento-do-host.test.ts`. `scripts/conferir-sync-diaria.sh` existe mas não está no cron versionado.

### Backup (`scripts/backup-banco.sh`)
Dump do PostgreSQL (`pg_dump --clean --if-exists --no-owner`) e do MariaDB (`mysqldump --single-transaction`) em `/opt/rastor/backups`, gzip, validação do dump, retenção `MANTER_DIAS` (14). Cópia externa **cifrada com GPG** (AES256, frase-senha em `BACKUP_CHAVE_ARQUIVO`) enviada para `BACKUP_REMOTO_CIFRADO`; a volta (decifrar + `gzip -t`) é conferida antes do envio. A variável antiga `BACKUP_REMOTO` (cópia em claro) agora é **recusada** com erro. Produção (levantamento de 16/09/2026): sem cópia externa configurada — backups só na própria VPS.

---

## 5. Kit de deploy (`deploy/vps/`)

| Arquivo | O que faz |
|---|---|
| `bootstrap.sh` | Provisiona VPS Ubuntu nova (root, idempotente): upgrade, Docker CE + compose plugin, nginx do host + certbot, ufw (OpenSSH/80/443), cria `/opt/rastor`. |
| `gen-secrets.sh` | Gera `.env` de instalação nova (recusa sobrescrever): `APP_URL` obrigatória como argumento; `openssl` gera `APP_KEY`, `JWT_SECRET`, `DB_PASSWORD`, `DB_ROOT_PASSWORD`, `PG_PASSWORD`, `DB_UPDATE_TOKEN`, `VIGIA_TOKEN`; grava `DB_PROVIDER=postgres`; `umask 077`. |
| `deploy.sh` | Implantação oficial (nova e atualização): exige `.env` com `APP_KEY`/`JWT_SECRET`/`APP_URL`; escolhe container e schema pelo `DB_PROVIDER`; passo 0 remove deltas SQL fora de `backend-node/prisma/sql/.manifesto` e bundles velhos de `public/assets`; `docker compose up -d --build` (ou `--sem-build`); espera banco; `prisma db push`; deltas (`prisma/migrar.mjs`); seed base (`--com-demo` opcional); verificação. |
| `nginx-painel.modelo.conf` | Modelo do vhost do nginx **do host** (`SEU_DOMINIO`): HTTP 80 → `127.0.0.1:8080`, `client_max_body_size 5m`; `certbot --nginx` acrescenta o 443. |
| `sshd-endurecimento.conf` | Drop-in do sshd: só chave pública. Aplicado em 08/09/2026 (RUNBOOK §8). |
| `RUNBOOK.md` | Instalar, atualizar, mudança de banco, backup, restaurar, rollback, trocar PG↔MariaDB, verificações, SSH, migrar de servidor. |

### Fluxo de atualização (produção)

```mermaid
flowchart LR
    A[máquina dev\ngit archive HEAD] -->|ssh tar -x| B[/opt/rastor]
    B --> D[deploy.sh\nup --build + db push\n+ deltas + seed base]
    D --> V[curl /api/health]
```

Pontos de atenção:
- Não há CI/CD de deploy: `.github/workflows/ci.yml` só testa (backend em PostgreSQL, build do frontend, `tsc` do mobile, `npm audit`).
- `git archive | tar -x` **não remove** arquivos apagados do repositório e não preserva `chmod +x` (por isso o cron chama `bash script.sh`).
- O frontend entra no ar ao extrair (`public/` montado ro); a API exige rebuild da imagem.
- Rollback de código: tags de imagem `rastor-api:antes-*` (RUNBOOK §6).
- Arquivos do host instalados à mão: `scripts/cron.d-rastor`, `scripts/logrotate.d-rastor`.
