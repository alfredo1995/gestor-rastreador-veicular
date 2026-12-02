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
> | Backend Node: 48 módulos, 48 `*.routes.ts`, ~274 endpoints, 6 services, 56 models, ~13,1 mil linhas | **58** pastas de módulo, **60** `*.routes.ts`, **374** endpoints, 34 arquivos `.ts` em `src/services` (sem testes), **81** models em cada schema Prisma (`schema.prisma` e `schema.postgres.prisma`), 5 enums, ~53,2 mil linhas `.ts` fora testes + 187 arquivos `*.test.ts` | `backend-node/src/modules/`, `backend-node/prisma/` |
> | Frontend: 48 páginas, 7 componentes, 4 utils, ~14 mil linhas; runtime só axios/react/react-dom/react-router-dom | **64** páginas, **20** componentes, **8** utils, ~30,2 mil linhas; runtime inclui também `leaflet` (mapa em `MapaDispositivos.jsx`) | `frontend/src/`, `frontend/package.json` |
> | Mobile: 8 componentes-base | 9 componentes (entrou `QuadroDeAssinatura`); telas: 7 nativas, 26 listagens, 10 placeholders | `mobile/src/components/`, `mobile/src/screens/` |
> | Branch `master`, 450 arquivos versionados | 915 arquivos versionados (branch de trabalho `alfredo-main`) | `git ls-files` |
> | Dois backends funcionalmente equivalentes | Só o Node está em uso; ele cresceu muito além do PHP (agenda, auditoria, cobranças/gateways, régua, empresa, fiscal, 2FA, preços, privacidade, reajuste, SMS, observabilidade, agendador de jobs) | `backend-node/src/app.ts` |
> | (listas exaustivas) | Mapa verificado de endpoints, jobs, integrações e banco | `docs/arquitetura/arquitetura-rastor.json` (373 endpoints + `POST /api/bot/webhook/:tenantId`, criado em 16/09/2026 = **374**) |
> | (operação) | Instalação, atualização, backup, restauração e rollback | `deploy/vps/RUNBOOK.md` |
> | (banco) | Deltas de banco e o migrador | `backend-node/prisma/migrar.mjs`, `backend-node/prisma/sql/`, `docs/ORIENTACAO.md` §2.4 |
> | (ambiente) | Variáveis de ambiente | `.env.docker.example`, `backend-node/.env.example`, `backend-node/src/config/env.ts` |
>
> **Antes de confiar numa afirmação do corpo, confira na fonte da linha
> correspondente.**

# 00 — Inventário da Plataforma RASTOR

> Gerado em 2026-08-05 · Commit analisado: `8ab369d` · Plataforma: **RASTOR** (produto do **TrackMax Hub de Soluções**) · Documento **somente leitura**

RASTOR é um **ERP SaaS multi-tenant de gestão para empresas de rastreamento veicular**. Ele **não** faz recepção de GPS nem decodifica protocolos de rastreador; isso é papel das plataformas de rastreamento (Traccar/TrackMax), com as quais o RASTOR **integra via API**. Este inventário mede o que existe neste repositório (`rastor-v1`).

## Metodologia

1. Contagem automatizada de arquivos, linhas, classes e endpoints (este documento).
2. Leitura profunda por área, sempre referenciando `arquivo:linha`.
3. Como RASTOR **não é fork** de nenhum projeto, não há "delta vs upstream". Em vez disso marcamos:
   - **[FRAMEWORK-PRÓPRIO]** — micro-framework PHP em `api/core/` (Router, JWT, ORM, etc.), escrito do zero.
   - **[APLICAÇÃO]** — controllers, models, módulos Node, páginas React (código de negócio).
4. O que não for determinável pelo código é marcado **NÃO DETERMINADO** com o motivo. Nada é inferido/suposto.

## Estado do repositório

- Branch: `master` · Working tree **limpo** (0 arquivos modificados na geração).
- Arquivos versionados: **450**.

## Contagens por camada

### Backend PHP (legado, cPanel) — `api/`
| Item | Qtd |
|---|---|
| Controllers (`api/controllers/*.php`) | 41 |
| Models (`api/models/*.php`) | 16 |
| Classes core [FRAMEWORK-PRÓPRIO] (`api/core/*.php`) | 12 |
| Middlewares (`api/middleware/*.php`) | 3 |
| Services externos (`api/services/**/*.php`) | 5 |
| Arquivos `.php` (total em `api/`) | 85 |
| Linhas `.php` | ~13.443 |
| Arquivos SQL (`api/sql/*.sql`) | 5 |
| Versão declarada | `5.5.4` (`api/index.php`) |

### Backend Node (produção VPS) — `backend-node/`
| Item | Qtd |
|---|---|
| Módulos (`src/modules/*/`) | 48 |
| Arquivos de rota (`*.routes.ts`) | 48 |
| Chamadas de endpoint (`.get/.post/.put/.delete/.patch`) | ~274 |
| Services externos (`src/services/**/*.ts`) | 6 |
| Models Prisma (`prisma/schema.prisma`) | 56 |
| Enums Prisma | 5 |
| Linhas `.ts` (em `src/`) | ~13.104 |
| Versão declarada (`/health`) | `6.0.0-node` |

### Frontend Web (PWA) — `frontend/`
| Item | Qtd |
|---|---|
| Páginas (`src/pages/*.jsx`) | 48 |
| Componentes (`src/components/*.jsx`) | 7 |
| Utils (`src/utils/*`) | 4 |
| Linhas `.jsx`/`.js` | ~14.022 |
| Stack | React 19.2 · Vite 7.3 · react-router-dom 7 |

### Mobile (React Native / Expo) — `mobile/`
| Item | Qtd |
|---|---|
| Arquivos de tela (`src/screens/*.tsx`) | 8 (contendo ~40 telas; várias agrupadas em `listings.tsx`/`placeholders.tsx`) |
| Componentes-base (`src/components/*.tsx`) | 8 |
| Stack | Expo SDK 54 · RN 0.81 · React Navigation 7 |

## Observação sobre os dois backends

> **Corrigido em 16/09/2026:** o PHP não roda mais em lugar nenhum (o endereço do cPanel responde 404, ver `api/LEIA-ME.md`) e o Node deixou de ser "equivalente" — tem 374 endpoints contra 217 rotas do PHP. O parágrafo abaixo é o texto original de 05/08.

O sistema tem **dois backends funcionalmente equivalentes**: o **PHP** (legado, ainda no cPanel em `trackmax.com.br/sistemas/rastor/rastor_v1`) e o **Node** (produção atual em `painel.rastor.com.br`, na VPS). Ambos servem o mesmo frontend, mesmas URLs `/api`, mesmo JWT e mesmo schema de banco. A evolução principal está no Node. Detalhes em `02-BACKEND-PHP.md` e `03-BACKEND-NODE.md`.

## Índice dos documentos

Ver `README.md`.
