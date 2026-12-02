<<<<<<< HEAD

# RASTOR

ERP SaaS multi-tenant para empresas de rastreamento veicular: cliente, veículo,
rastreador, chip, contrato, fatura, ordem de serviço, régua de cobrança e
relatórios.

**Em produção:** https://painel.rastor.com.br

> O RASTOR **não recebe posição de GPS nem decodifica protocolo de rastreador.**
> Ele conversa por API com a plataforma de rastreamento (Traccar / TrackMax) e
> cuida de tudo que vem depois — o cadastro, o dinheiro e a operação.

---

## Por onde começar

| Você quer | Leia |
|---|---|
| Mexer no código | **[`docs/ORIENTACAO.md`](docs/ORIENTACAO.md)** — as regras do projeto. Comece por aqui |
| Rodar o projeto local | [`docs/ONBOARDING-DEV.md`](docs/ONBOARDING-DEV.md) |
| Entender a arquitetura | [`docs/01-ARQUITETURA.md`](docs/01-ARQUITETURA.md) e o mapa verificado [`docs/arquitetura/arquitetura-rastor.json`](docs/arquitetura/arquitetura-rastor.json) (374 endpoints, 81 tabelas, integrações, jobs, infra) |
| Saber a dívida técnica atual | [`docs/revisao-2026-08/`](docs/revisao-2026-08/) |
| Publicar uma alteração | `docs/ORIENTACAO.md`, seção 7 |

---

## Arquitetura em uma tela

```
Navegador ──► nginx (SSL, host) ──► nginx (container) ──► API Node ──► PostgreSQL 16
                                          │                  │
                                    serve o painel      plataforma de
                                    React de public/    rastreamento (HTTP)
```

- Três containers: `rastor-api` (Node), `rastor-web` (nginx servindo o build do
  React e fazendo proxy de `/api/`) e `rastor-pg` (PostgreSQL 16, o único banco).
  O MariaDB legado (`rastor-db`) foi removido em 28/09/2026. O nginx do host
  termina o SSL e faz proxy para `127.0.0.1:8080`.
- **Não existe** Redis, fila externa (SQS/RabbitMQ), WebSocket nem
  armazenamento de objetos. Cache externo não há (só caches em memória do
  processo, como tokens OAuth dos gateways, e a tabela `plate_cache`); as filas
  são tabelas; o painel faz polling; os arquivos vão para um volume Docker.
- Rotinas de negócio rodam **dentro do processo da API**
  (`backend-node/src/workers/agendador.ts`), não no crontab. Só backup, teste de
  restauração e o `vigia.sh` rodam no cron do host (`scripts/cron.d-rastor`, no
  relógio do host — `CRON_TZ` não funciona ali).

## Tecnologias

| Camada | O que é |
|---|---|
| Backend | Node 22, TypeScript strict, Express 5, Prisma 5, Vitest |
| Frontend | React 19, Vite 7, design Cupertino. Build sai em `public/` |
| Mobile | React Native + Expo (não publicado nas lojas) |
| Banco | PostgreSQL 16 (único; MariaDB removido em 28/09/2026) |
| Infra | Docker Compose, nginx, VPS Ubuntu |

## Estrutura

```
backend-node/     API em produção — é aqui que se mexe
  src/modules/    um diretório por recurso (rotas, e às vezes controller+service)
  src/workers/    o agendador e os jobs
  src/core/       JWT, crypto, datas, respostas, escopo de tenant
  prisma/         schema.postgres.prisma + schema.prisma (a estrutura, nos dois) e sql/ (os deltas)
frontend/         painel React; o build vai para ../public
public/           saída do build, VERSIONADA (o deploy é git archive)
mobile/           app React Native (não publicado)
site/             site institucional rastor.com.br (hospedagem cPanel separada)
scripts/          scripts do host: backup, teste de restauração, vigia, cron.d
docs/             documentação técnica
deploy/vps/       scripts e runbook de instalação
docker/           nginx do container e init SQL do MariaDB legado
api/              backend PHP legado — MORTO, nenhum container o serve
```

## Requisitos

Node 22+, Docker, Git.

## Rodar local

Receita completa em [`docs/ONBOARDING-DEV.md`](docs/ONBOARDING-DEV.md). Resumo:

```bash
git clone https://github.com/alfredo1995/rastor-rastreamento-veicular.git
cd rastor-rastreamento-veicular

cp .env.docker.example .env            # na RAIZ: preencha ao menos DB_ROOT_PASSWORD, DB_PASSWORD,
                                       # PG_PASSWORD e APP_URL — o compose interpola o arquivo
                                       # inteiro e recusa QUALQUER comando sem as obrigatórias
docker compose up -d postgres          # o mesmo banco da produção
cd backend-node
cp .env.example .env                   # gere APP_KEY e JWT_SECRET; sem eles a API não sobe
npm install
npx prisma generate --schema prisma/schema.postgres.prisma

npm run db:schema                      # estrutura (prisma db push)
npm run db:migrar                      # o que o schema não expressa + o que o push desfaz
npm run db:semear                      # usuários e planos mínimos
npm run db:semear:demo                 # dados de demonstração (opcional)

npm run dev                            # API em :3000

cd ../frontend && npm install && npm run dev   # painel em :5173
```

⚠️ **As três etapas de banco, nesta ordem, sempre.** `db push` reconcilia o
banco com o schema e **desfaz o que não conhece** — índice sobre expressão,
coluna gerada. `db:migrar` roda depois porque `prisma/sql/repetiveis/` existe
para reconstruir exatamente isso.

⚠️ **`DB_PROVIDER=postgres` no `.env`.** Desde 28/09/2026 o padrão do código já é
`postgres` e `mysql` é recusado no boot (o MariaDB foi removido) — sem a variável
os scripts `.mjs` já sobem no banco certo.

⚠️ `npm run build` no `frontend/` **não cria `frontend/dist`** — ele escreve em
`../public/`, que é versionada. Isso é intencional: o deploy usa `git archive`.
Ver `docs/ORIENTACAO.md` §7.3.

## Configuração

Toda variável é validada por Zod em `backend-node/src/config/env.ts`, e a API
**falha no boot** se faltar algo essencial. O molde de produção é
`.env.docker.example` — as 63 variáveis, conferidas por teste contra o `env.ts`
e o `docker-compose.yml`. Para desenvolvimento há `backend-node/.env.example`.

Numa VPS nova o `.env` não se escreve a mão: `deploy/vps/gen-secrets.sh
https://painel.suaempresa.com.br` gera tudo que a instalação exige, com
segredos frescos.

⚠️ Variável nova precisa entrar **também** no bloco `environment:` do
`docker-compose.yml` — ele enumera uma a uma, e o que não estiver lá não chega
ao container.

## Banco de dados

Produção roda **PostgreSQL** desde 19/08/2026 (`DB_PROVIDER=postgres`) e é o
único banco desde 28/09/2026 — o MariaDB foi removido.

- `prisma/schema.postgres.prisma` (produção) e `prisma/schema.prisma` (type-base MySQL legado) — a estrutura. Toda
  mudança entra **nos dois**.
- `prisma/sql/` — os deltas, um arquivo por mudança. A primeira linha declara o
  dialeto (`-- dialeto: postgres|mysql|ambos`); sem ela o migrador recusa o
  arquivo e o teste reprova o commit.
- `prisma/sql/repetiveis/` — o que o `prisma db push` desfaz (índice sobre
  expressão, coluna gerada). Roda depois do push, toda vez.
- `prisma/migrar.mjs` (`npm run db:migrar`) — aplica e registra em
  `schema_migrations`. Faz parte do `deploy.sh`.

Detalhes e o porquê de cada regra: `docs/ORIENTACAO.md` §2.4.

## Testes

```bash
cd backend-node && npm test           # exige o PostgreSQL local populado (ver acima)
```

Os de `seguranca.*.test.ts` cobrem isolamento entre empresas, IDOR e rotas
públicas. **São os que não podem quebrar.** Frontend e mobile não têm testes.

## Deploy

```bash
git archive HEAD | ssh <host> "tar -x -C /opt/rastor"
ssh <host> "cd /opt/rastor && ./deploy/vps/deploy.sh"
```

`deploy.sh` é o processo oficial: build → schema → **deltas** → seed →
verificação. Publicar só com `docker compose up -d --build api` pula a
aplicação dos deltas, e a estrutura fica para trás sem aviso.

Instalação do zero, backup, restauração e rollback:
[`deploy/vps/RUNBOOK.md`](deploy/vps/RUNBOOK.md).

`tar -x` **não apaga nada**: arquivo removido no commit tem de ser apagado à
mão no servidor. As conferências obrigatórias estão em `ORIENTACAO.md` §7.

## Segurança

Multi-tenant com escopo **manual** — não há filtro automático no ORM, cada
consulta escreve `tenant_id`. É a fonte mais comum de defeito aqui.
Ver `ORIENTACAO.md` §2.1 e `docs/revisao-2026-08/02-seguranca-e-banco.md`.

## Commits

Conventional Commits, em português: `tipo(escopo): o que mudou`, com o corpo
explicando **por quê**. Tipos: `feat` `fix` `refactor` `docs` `test` `perf`
`security` `chore` `build` `ci`. Antes de commitar: `tsc --noEmit`, `eslint`,
`vitest run`.

## Branches

`main` (no GitHub `alfredo1995/rastor-rastreamento-veicular`) é a branch de trabalho.
O que está em produção é o que foi enviado por `git archive` — não há deploy
automático nem `.git` em `/opt/rastor`; confira `codigo.commit` em `GET /api/health`.

## Problemas comuns

| Sintoma | Causa |
|---|---|
| API não sobe | `APP_KEY` ou `JWT_SECRET` ausente no `.env` — falha no boot de propósito |
| Testes falham em massa | PostgreSQL local sem schema/deltas/seed |
| Painel publicado ≠ código | Faltou rodar o build e commitar `public/` |
| Alteração não aparece | Cache do navegador — `Ctrl+Shift+R`. Não há mais service worker ativo: `public/sw.js` é um kill switch que se desregistra |
| Data errada por um dia | Coluna `DATE` comparada com data local; use `core/dates.ts` |
| Variável de ambiente ignorada | Não foi declarada no `docker-compose.yml` |

---

Software proprietário. Todos os direitos reservados.
=======
# rastor-veicular-novo
RASTOR ERP SaaS multi-tenant para rastreamento veicular - versao limpa (remocao de referencias a william)
>>>>>>> ded488841cd32af1a3709deb3e54e0e43ea4006f
