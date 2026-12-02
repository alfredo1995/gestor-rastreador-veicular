> Revalidado contra o código em 2026-09-16. Substitui a versão de 05/08/2026, que mandava subir MariaDB, falava em 331 testes, em 5 jobs, em deploy do frontend por `scp` e descrevia uma topologia de produção (`webserver-chr5` / `tmax-rastor` / `179.127.20.109:4000`) que não é a atual.

# Onboarding do Desenvolvedor — RASTOR

> **RASTOR**, produto do **TrackMax Hub de Soluções e Tecnologias** · Leia isto e `docs/ORIENTACAO.md` antes de tocar no código.

RASTOR é o ERP SaaS multi-tenant de **gestão** para empresas de rastreamento. Ele integra por API com a plataforma de rastreamento (Traccar/TrackMax); **não** recebe GPS nem decodifica protocolo.

## 1. Acesso ao código (GitHub)

- Repositório privado: `github.com/alfredo1995/rastor-rastreamento-veicular` (branch principal `main`).
- O responsável precisa te adicionar como **colaborador** (Settings → Collaborators).
- `git clone https://github.com/alfredo1995/rastor-rastreamento-veicular.git`
- Nada de `push --force` / `reset --hard` sem combinar. Regras de commit em `docs/ORIENTACAO.md`.

## 2. Rodar localmente

Pré-requisitos: Node `>=22.19`, Docker (recomendado), PostgreSQL 16 (via Docker ou nativo).

**Opção A — Docker (mais simples):**
```
cp .env.docker.example .env   # preencha os segredos; APP_URL é obrigatória
docker compose up -d --build  # sobe rastor-pg + rastor-db + rastor-api + rastor-web
# app em http://localhost:8080  ·  api em /api
```
O banco usado é o de `DB_PROVIDER` (`postgres` para espelhar a produção; o default do código é `mysql`). A `api` só sobe com os **dois** bancos saudáveis.

**Opção B — sem Docker:**
```
# Backend Node
cd backend-node && npm ci
npx prisma generate --schema prisma/schema.postgres.prisma
cp .env.example .env          # DB_PROVIDER=postgres, DATABASE_URL_POSTGRES, APP_KEY, APP_URL, JWT_SECRET
npm run dev                   # http://localhost:3000/api

# Frontend (proxy /api -> 127.0.0.1:3000)
cd ../frontend && npm ci && npm run dev

# Mobile (opcional, não publicado)
cd ../mobile && npm ci && npx expo start
```

**Banco vazio? Caminho completo, do zero até a suíte verde (o mesmo do CI):**

```
cd backend-node
npx prisma generate --schema prisma/schema.prisma
npx prisma generate --schema prisma/schema.postgres.prisma
npm run db:schema          # prisma db push no schema PostgreSQL
npm run db:migrar          # deltas SQL de prisma/sql (o push não sabe fazer tudo)
npm run db:semear          # empresa, super admin, admin, planos padrão
npm run db:semear:demo     # dados de demonstração
npm test                   # Vitest (~187 arquivos *.test.ts, contra banco real)
```

Para MariaDB: `npm run db:schema:mysql` e `DB_PROVIDER=mysql`. O `db:semear` é obrigatório: sem ele a suíte não consegue autenticar. **Com `NODE_ENV=production` o seed base se recusa a rodar**, porque as senhas padrão estão no repositório.

Credenciais do seed **local**: `super@rastor.com.br` / `Super@2025` e `admin@rastor.com.br` / `Admin@2025`. Não valem para produção.

> Não use `api/sql/rastor_v2_schema.sql` para bootstrap. Ele grava o **mesmo
> hash** para os dois usuários (o de `Super@2025`), e a suíte falha no login.

O backend PHP legado (`api/`) **não roda em lugar nenhum**; trabalhe no **backend Node** (`backend-node/`).

## 3. Documentação é a fonte de verdade

**Leia `docs/` antes de ler código.** Índice em `docs/README.md`. Destaques:
- `ORIENTACAO.md` — as regras do projeto.
- `docs/arquitetura/arquitetura-rastor.json` e `.html` — mapa verificado (373+ endpoints, jobs, integrações, infra).
- `01-ARQUITETURA.md`, `03-BACKEND-NODE.md`, `04-BANCO-DE-DADOS.md`, `05-API-ENDPOINTS.md`, `06-FRONTEND-WEB.md`.
- `08-INTEGRACOES.md` — gateways, WhatsApp, SMS, NFS-e, Traccar/TrackMax.
- `09-INFRAESTRUTURA-DEPLOY.md` — Docker, nginx, jobs, cron, VPS.

Se a doc divergir do código, **o código vence** — e a doc deve ser corrigida na mesma tarefa.

## 4. Convenções

- Idioma de código, comentários e doc: **português (BR)**.
- Toda afirmação técnica com `arquivo:linha`.
- Dados de negócio no banco: MAIÚSCULO sem acento (nomes, cidades, placas).
- **Nunca** commitar credenciais. Se achar uma, reporte como `<arquivo>:<linha>` sem copiar o valor.
- Visual: **Cupertino** (design iOS). Toda tela nova precisa ser responsiva (celular + tablet).
- Mudança estrutural (novo endpoint/tabela/tela) → atualizar `docs/` na mesma tarefa.
- Alteração com risco em produção → apresentar plano antes de aplicar.

## 5. Produção (VPS)

- Painel: **https://painel.rastor.com.br**. Não há login demo em produção (o seed recusa `NODE_ENV=production`).
- Servidor: VPS `169.58.49.81` (`tec.trackmax.com.br`), compartilhada com sistemas PHP da TrackMax. O nginx **do host** termina o SSL e faz proxy para `127.0.0.1:8080` (container `rastor-web`). Stack em `/opt/rastor`, 4 containers: `rastor-api`, `rastor-web`, `rastor-pg` (PostgreSQL 16, ativo), `rastor-db` (MariaDB, plano de volta). Detalhe em `docs/09-INFRAESTRUTURA-DEPLOY.md`.
- **Deploy** (não há CI/CD de deploy): da máquina de desenvolvimento, `git archive HEAD | ssh <host> tar -x -C /opt/rastor` e, no servidor, `./deploy/vps/deploy.sh`. O bundle do frontend (`public/`) é versionado no git e entra no ar ao extrair; a API exige rebuild da imagem. Passo a passo em `deploy/vps/RUNBOOK.md` §2.
- `git archive | tar -x` **não apaga** arquivos removidos do repositório — ver RUNBOOK.
- Regra de ouro: alteração não versionada **na VPS** é o pior cenário (some no próximo deploy). Traga tudo para o git.

## 6. Acesso SSH à VPS

Somente por chave pública (senha desligada no sshd desde 08/09/2026 — `deploy/vps/sshd-endurecimento.conf`, RUNBOOK §8). O dev gera a própria chave (`ssh-keygen -t ed25519`) e envia só a **pública** ao responsável, que a autoriza no servidor. Host, porta e alias de SSH ficam fora deste repositório público de documentação (**não verificável no código**; notas operacionais em `memory/vps_acesso.md`).

## 7. Backlog atual (pendências)

**Operação:** o agendador (`backend-node/src/workers/agendador.ts`) tem **12 jobs** dentro da API; em produção só 5 estão ligados (`fila-plataforma`, `vigia`, `conferir-cobrancas`, `ipca`, `retencao-de-dados` — levantamento de 16/09/2026). Desligados: `fila-whatsapp`, `sync-posicoes`, `sync-eventos`, `sync-cadastros`, `emitir-cobrancas`, `faturas-recorrentes`, `regua-cobranca`. Estado em Gestão → Automações e `GET /api/admin/observabilidade/workers`. Backup só na própria VPS enquanto `BACKUP_REMOTO_CIFRADO` não for configurado.
**Segurança:** refresh de JWT com janela deslizante e logout sem revogação; rate limit em tabela *fail-open*; sem WAF no Node; `memory/` com credenciais versionadas. (Feitos: rate limit no login, SSH só por chave, token/assinatura em todos os webhooks de pagamento, token por empresa no webhook do bot e nos eventos `INVOICE_*` do Asaas.)
**Produto:** recompensa de indicação vira desconto na fatura, push notifications, publicação do app mobile.
