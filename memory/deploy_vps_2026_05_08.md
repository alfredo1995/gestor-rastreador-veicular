---
name: Deploy VPS Contabo 2026-05-08
description: Registro completo do primeiro deploy do RASTOR Node em VPS Contabo Ubuntu 24.04. Decisoes, gotchas e pontos de retomada.
type: project
---

# Deploy v6.0.0 em VPS Contabo (2026-05-08)

## Estado final

- URL: **https://painel.rastor.com.br**
- Backend Node 22 + Prisma 5 em Docker (`rastor-api`)
- MariaDB 10.11 em Docker (`rastor-db`)
- Nginx alpine em Docker servindo build React + reverse-proxy `/api` (`rastor-web`)
- Nginx do HOST faz SSL termination (Let's Encrypt) e proxy 443 -> `127.0.0.1:8080`
- 41 modulos / 60+ tabelas Prisma / 11 lotes da migracao Node 100% no ar
- Login validado: `super@rastor.com.br` / `Super@2025` (super_admin) e `admin@rastor.com.br` / `Admin@2025` (tenant 1)

## VPS

- **Provedor:** Contabo Cloud VPS 10 SSD (`vmi3268600` / `iotmax`)
- **IP:** `161.97.163.168` (IPv4 + IPv6)
- **OS:** Ubuntu 24.04.4 LTS Noble Numbat (kernel 6.8)
- **Hardware:** 4 vCPU, 7.8 GB RAM, 145 GB SSD
- **DNS:** `painel.rastor.com.br` -> 161.97.163.168 (A); `vl01.trackmax.com.br` -> mesmo IP

## Sistema PRE-EXISTENTE preservado (NAO TOCAR)

A VPS ja rodava um farm/painel ADB de devices Android quando comecamos:

| Servico | Funcao | Porta |
|---|---|---|
| `bore.service` | Bore Tunnel Server (expoe ADB publico) | 7835 |
| `bore-watchdog.service` | Watchdog do bore (auto-restart) | - |
| `postboot-autofix.service` | "VL01 Post-Boot Auto-Fix" para ADB | - |
| `apache2` | Painel admin do bore | 8888 (interno) |
| `nginx` (vhost vl01) | SSL termination + proxy 443 -> 8888 | 80/443 |
| `adb` | Android Debug Bridge | 127.0.0.1:5037 |

Backup do `/etc/nginx` salvo em `/root/nginx-backup-20260508-155316.tar.gz`.
Mudancas no nginx: APENAS arquivo novo `/etc/nginx/sites-available/painel.rastor.com.br` + symlink em sites-enabled. Nada existente foi tocado.

## Stack RASTOR Docker (em /opt/rastor)

```
docker-compose.yml         (raiz - editado para 127.0.0.1:8080:80)
.env                       (chmod 600, gerado na VPS, contem segredos aleatorios)
backend-node/              (codigo fonte Node + Dockerfile)
public/                    (build React, montado em rastor-web)
docker/
  nginx/conf.d/rastor.conf (proxy /api -> api:3000)
  mariadb/init/            (scripts SQL de inicializacao)
    01_schema.sql          (rastor_v2_schema.sql)
    02_platform_plans.sql
    04_migration_v4.sql
    05_migration_v5.sql
```

3 containers + 2 volumes (`mariadb_data`, `nginx_logs`) + rede bridge `rastor_rastor`.

## Vhost nginx host (apenas referencia)

`/etc/nginx/sites-available/painel.rastor.com.br`:

- Listen 80/443 com SSL via Let's Encrypt (`/etc/letsencrypt/live/painel.rastor.com.br/`)
- HTTP -> HTTPS 301 redirect
- `proxy_pass http://127.0.0.1:8080;` para rastor-web container
- `client_max_body_size 50m`

## Gotchas encontrados (resolvidos)

### 1. Port collision 80/443

`docker-compose.yml` original mapeava `80:80` e `443:443`. Conflitaria com nginx do host. Mudado para apenas `127.0.0.1:8080:80` (so localhost), removido SSL volume mount. SSL fica no nginx host via certbot.

### 2. Init script duplicado

`api/sql/create_super_admin.sql` faz INSERT que ja esta dentro do `rastor_v2_schema.sql`. Quando rodavam ambos no docker-entrypoint-initdb.d, o segundo INSERT falhava com `Duplicate entry 'super@rastor.com.br'` e o entrypoint do MariaDB matava o container. Solucao: removido `03_super_admin.sql` do dir `docker/mariadb/init/`. Schema ja cuida do seed.

### 3. Hash bcrypt do schema veio truncado

O seed do `rastor_v2_schema.sql` insere senhas com hash `$2y$12$...`. Apos importar, `LENGTH(senha) = 2` (so `;\n`). Provavel parsing problematico do MariaDB no docker-entrypoint com aspas/escape. Fix aplicado: regerar bcrypt direto via `docker exec rastor-api node -e "..."` e UPDATE no banco. **Para deploys futuros: aplicar o UPDATE depois de subir o stack.**

### 4. Migrations PHP nao versionadas como SQL

Todas as migrations v3.1 a v5.5.3 vivem dentro do `api/migrations.php` (PHP browser-based), nao em arquivos `.sql`. Tive que extrair com `extract_migrations.js` (Node) e gerar `migrations_consolidated.sql` (143 stmts, 29 KB). **Recomendacao**: para futuros deploys, manter um `migrations_consolidated.sql` versionado, ou exportar dump direto da producao cPanel.

### 5. Frontend hardcoded `/sistemas/rastor/rastor_v1/`

`api.js` baseURL e `main.jsx` BrowserRouter basename estavam hardcoded para o path do cPanel. Trocado para `/api` e basename vazio. Build feito com `--base /` (precisa env `MSYS_NO_PATHCONV=1` no Git Bash do Windows pra evitar conversao de path).

### 6. PowerShell stdin com BOM

PowerShell here-strings (`@'...'@`) enviadas via pipe para plink injetam BOM (U+FEFF). Bash remoto reclama "command not found" na linha 1. Solucao: enviar comandos via plink **como argumento** (`plink ... 'cmd1; cmd2'`), ou criar script local + scp + executar. Stdin pipe so funciona se fizer `Out-File -Encoding ASCII`.

## Senhas geradas no deploy

Vivem em `/opt/rastor/.env` (chmod 600). Imprimi os valores no chat na conclusao do deploy. **NAO estao versionados no git** (entrada pendente de criar `.gitignore` apropriado em /opt/rastor caso o user queira git ali).

Tipos:
- `DB_PASSWORD` (32 hex)
- `DB_ROOT_PASSWORD` (32 hex)
- `APP_KEY` (base64:32 bytes random)
- `JWT_SECRET` (64 chars)
- `DB_UPDATE_TOKEN` (64 hex)
- `PLATE_API_TOKEN` mantido igual ao PHP (`ee8f94047982f92136092ac128c3e3a6`)

JWT_SECRET e APP_KEY foram gerados NOVOS (banco vazio na VPS, sem necessidade de compatibilidade com tokens emitidos pelo PHP atual). Se um dia quiser fazer switchover sem invalidar sessoes, replicar os mesmos valores do .env do cPanel.

## Como retomar (proxima sessao)

```bash
ssh root@161.97.163.168     # senha esta no chat ou no cofre do user
cd /opt/rastor
docker compose ps           # tudo healthy?
docker compose logs -f api  # logs ao vivo
docker compose restart api  # reinicia so o api (sem afetar banco)
```

## Pendencias conhecidas

- Banco vazio fora do super admin e admin demo. **Migrar dados reais** do cPanel (export dump + import no rastor-db) e ajustar URLs/integracoes nas tabelas tenant_* se aplicavel.
- Trocar senhas `Super@2025` e `Admin@2025` (sao publicas no repo, semeadas pelo schema).
- Trocar senha root SSH e desabilitar password auth (user deferiu).
- Sidebar visual ainda em iteracao - ver `memory/sidebar_apple_music_pills.md`.

## Recursos consumidos pos-deploy

- RAM: 526 MB -> 810 MB (+284 MB para 3 containers)
- Disco: 2.7 GB -> 5.0 GB (+2.3 GB Docker images + volume MariaDB)
- 7.0 GB RAM e 140 GB disco livres pos-deploy. Folga grande.
