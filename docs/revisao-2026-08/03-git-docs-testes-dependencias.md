# Revisão: Repositório, Documentação, Testes e Dependências

> Feita em 19/08/2026 sobre o commit `75596f1` (o HEAD avançou de `28c3e37` para `75596f1` durante a revisão, por um commit feito em paralelo; nada aqui muda por isso).
> Escopo: **somente leitura**. Nenhum arquivo foi alterado, removido ou commitado; nenhum `npm update` foi executado; o servidor de produção não foi tocado.
> Toda afirmação tem `arquivo:linha` ou a saída do comando. O que não foi confirmado está marcado **NÃO VERIFICADO**.
> Complementa `docs/revisao-2026-08/01-arquitetura-e-codigo.md` (arquitetura e código); aqui não se repete o que já está lá.

> **Estado em 16/09/2026** — retrato de 19/08, mantido como está. Reconferido no código:
>
> - **Resolvidos:** #3 (`bcrypt ^6.0.0`); #4 (`README.md` na raiz); #5 e #6 nos documentos
>   de `docs/` e na raiz (repositório e IP certos; as notas de `memory/` continuam com os
>   antigos); #10 (`npm audit` no CI — barra backend e frontend, só relata no mobile); #13
>   (`public/debug.php` removido); #18 (`.env.docker.example` sincronizado, guarda
>   `contrato-de-ambiente.test.ts`); #22 (`dashboard-design-brief.md` com aviso no topo);
>   #29 (`frontend/README.md` reescrito em 16/09); #30 (regras de Laravel fora do
>   `.gitignore`). O "histórico de 2 dias" (#24) cresceu: 408 commits em 16/09.
> - **Parciais:** #2 (continua sem `prisma migrate`, mas há `prisma/migrar.mjs` com
>   `schema_migrations` e o push não usa `--accept-data-loss`); #12 (commit publicado
>   aparece em `/api/health` via `backend-node/COMMIT` + `export-subst`; rollback por imagem
>   `rastor-api:antes-*`; ainda sem trava contra deploys concorrentes); #21 (há tags git
>   `v1.0.0`…`v6.0.0`, mas `/api/health` segue fixo em `6.0.0-node`); #23
>   (`deploy/INSTRUCOES_DEPLOY.md` marcado como obsoleto, não removido); #26 (`bloco.tmp`,
>   `setup_*.sql` e `public/test.php` saíram; `deploy/build_zip.ps1` continua).
> - **Ainda abertos:** #1 (`deploy/README_DEPLOY.txt` ainda traz o token do `migrations.php`
>   em texto puro; valores sensíveis também em `memory/arquivo/SESSAO-ate-2026-09-16.md` e
>   `memory/deploy_vps_2026_05_08.md`); #11 (`.gitattributes` sem `export-ignore`); #14
>   (sem teste no módulo `tracking`); #15 (zero testes no painel e no app); #16 (sem
>   coverage no CI); #19 (`backend-node/Dockerfile` não copia `tools/`); #20 (o changelog
>   continua no `CLAUDE.md`); #25 (`tools/package.json` com `sharp ^0.34.5`); #28 (dois
>   `docs/11-*`); #31 (`npm run lint` do painel fora do CI); #32 (sem `LICENSE`,
>   `CONTRIBUTING.md`, `CODEOWNERS`, `.nvmrc`, `.editorconfig`).
> - **Não reavaliados:** #7, #8, #9, #17, #27, #33, #34, #35.

---

## Resumo executivo

**Não, um dev novo não consegue trabalhar aqui sozinho hoje.** Ele trava antes do primeiro `npm install`, e por um motivo trivial: **o repositório não tem `README.md` na raiz** — o commit `c03b390` renomeou o README para `documentacao-tecnica.md` e nada ocupou o lugar. Quem abre o projeto no GitHub vê uma árvore de 582 arquivos sem texto de apresentação.

Quando ele procura instruções, encontra três receitas de "como rodar" que se contradizem (`FEATURES.md:24`, `docs/ONBOARDING-DEV.md:14`, `backend-node/README.md:78,92`), e **nenhuma das nove referências a repositório em arquivos `.md` aponta para este repositório** — todas mandam clonar `s5willianmax-design/rastor-v1`. Há três IPs de VPS diferentes na documentação, e só um está certo. O índice de `docs/` tem 9 links mortos e não cita 17 dos 19 documentos existentes.

O que é bom precisa ser dito: existe **CI real** (`.github/workflows/ci.yml`, matriz MariaDB × PostgreSQL, 3 jobs) que ninguém documentou; os **647 testes** têm qualidade acima da média, com o isolamento multi-tenant coberto a sério; e `docs/02-BACKEND-PHP.md`, `docs/12`, `docs/13` e `docs/07` estão corretos. O padrão de mensagens de commit dos últimos 14 commits é excelente.

Os quatro riscos concretos: **31 vulnerabilidades de dependência**, sendo 1 *critical* dentro da imagem de produção (`bcrypt@5.1.1` → `tar`); **`DB_UPDATE_TOKEN` funcional em texto plano** em `deploy/README_DEPLOY.txt:34`; **o histórico git tem 2 dias** (`git blame` é inútil antes de 18/08); e **o deploy manda 176 arquivos não-runtime para o servidor**, inclusive `memory/` com credenciais.

---

## 1. Higiene do repositório

**Tamanho.** 582 arquivos versionados, 13,9 MB de árvore de trabalho, `.git` com 11 MB.

```
$ git ls-files | wc -l                    → 582
$ git ls-files -z | xargs -0 stat -c '%s' | awk '{t+=$1} END{print t/1048576}'  → 13.9 MB
$ du -sh .git                             → 11M
```

Distribuição:

| Pasta | Arquivos | Tamanho | Observação |
|---|---:|---:|---|
| `logo/` | 10 | **3,6 MB** | 26% do repo. Arte-fonte (JPG+PNG+PDF+SVG do mesmo logo) |
| `public/` | 20 | 2,4 MB | Build do React + logos duplicados |
| `site/` | 22 | 1,9 MB | Landing page institucional (produto separado) |
| `backend-node/` | 215 | 1,6 MB | |
| `mobile/` | 34 | 1,1 MB | |
| `frontend/` | 89 | 1,0 MB | |
| `branding/` | 14 | 1,0 MB | Duplica `logo/`, `public/` e `mobile/assets/` |
| `api/` (PHP legado) | 92 | 0,6 MB | Não roda em lugar nenhum da stack atual |

**Duplicação binária confirmada por hash de blob.** O mesmo arquivo aparece em até 5 caminhos:

```
5x  branding/avatar-512.png  branding/icon-512.png  public/icon-512.png
    public/logo-vertical.png  site/assets/icon-512.png
3x  logo/LOGO RASTOR VERT V1.svg  public/icon.svg  public/logo-vertical.svg   (434 KB cada)
3x  branding/icon-192.png  public/icon-192.png  site/assets/icon-192.png
```

**O bundle compilado está versionado — e é decisão consciente, mas cara.**
`frontend/vite.config.js:74-77` define `build.outDir: '../public'`; `docker-compose.yml:145` monta `./public` dentro do container nginx (`:ro`); o deploy é `git archive`. Ou seja: **sem o bundle no git, o deploy não funciona**. É intencional.

O custo é mensurável:

```
$ git rev-list --objects --all | git cat-file --batch-check=... | awk '/public\/assets/'
15 blobs, 10,0 MB descomprimidos
```

10 MB de bundle em 15 versões, num `.git` de 11 MB. E o diff fica poluído: em `51c8a7d`, 374 das 1073 inserções (35%) e 374 das 376 remoções (99%) são o `.js` minificado.

*Veredito:* não é sujeira, é acoplamento. O bundle no git é a consequência de o deploy ser `git archive` em vez de um artefato de build. A alternativa (rodar `npm run build` no servidor ou publicar imagem com o front dentro) elimina a poluição — mas é mudança de fluxo, não de `.gitignore`.

**Arquivos que não deveriam estar versionados:**

| Arquivo | O que é | Referenciado por | Severidade |
|---|---|---|---|
| `frontend/bloco.tmp` | 79 linhas de CSS de rascunho | **ninguém** | Sujeira |
| `public/debug.php` | Diagnóstico PHP da era cPanel; token `<TOKEN-DO-DEBUG-REDIGIDO>` em `:5`; imprime `.env`, credenciais de banco e contagem de tabelas (`:79-125`) | ninguém | **Ver §Problemas #4** |
| `public/test.php` | 3 linhas: `echo PHP_VERSION` | ninguém | Sujeira |
| `deploy/build_zip.ps1` | Empacota ZIP v5.5.4 para upload no cPanel | ninguém | Obsoleto |
| `deploy/INSTRUCOES_DEPLOY.md` | Documenta deploy **Laravel** (artisan, composer, vendor) — stack descartada na v2.0.0 | ninguém | Obsoleto e enganoso |
| `deploy/README_DEPLOY.txt` | Deploy cPanel; **`DB_UPDATE_TOKEN` completo em `:34`** | ninguém | **CRÍTICO** |
| `setup_local.sql`, `setup_admin.sql` (raiz) | Bootstrap via `SOURCE api/sql/...` com hashes `$2y$` que `deploy/vps/deploy.sh:63-69` diz explicitamente que **não validam no Node** | ninguém | Armadilha |
| `docs/escopo-lancamento-rastor.docx` | Binário .docx | ninguém | Revisar |
| `docs/uso-por-tabela.sql` | Consulta avulsa | ninguém | Revisar |

Verificação: `git grep -l "<basename>" -- '*.md' '*.json' '*.yml' '*.ts' '*.js' '*.jsx' '*.sh'` → 0 ocorrências para cada um.

**O que está correto:** `.env` está fora do git (`.gitignore:3`); nenhum `node_modules`, `.log`, `.zip`, dump de banco, CSV ou planilha com dado de cliente está versionado (`git ls-files | grep -Ei '\.(log|zip|bak|tmp|sqlite|dump|csv|xlsx?)$'` → só `frontend/bloco.tmp`). Os 19 seeds em `docker/mariadb/seeds/` são sintéticos — nenhum CPF/CNPJ real (`grep -ohE "'[0-9]{11}'" docker/mariadb/seeds/*.sql` → vazio).

**`.gitignore` — o que falta.** O da raiz é boilerplate de Laravel adaptado: ainda ignora `/vendor`, `/storage/pail`, `Homestead.yaml`, `.phpunit.cache` — restos de um framework abandonado em março. Faltas reais:

- `*.tmp` — é por isso que `frontend/bloco.tmp` entrou.
- `.env.local`, `.env.*.local` na raiz (o `backend-node/.gitignore:5` já tem).
- `dist/` na raiz.

Os `.gitignore` de subprojeto (`backend-node`, `frontend`, `mobile`) estão adequados — **com uma exceção grave**: `backend-node/.gitignore:9` ignora **`prisma/migrations/`**. Ver §Problemas #2.

`.gitattributes` está bem feito (EOL LF para `.sh`/`.sql`/`.conf`, com o motivo explicado nos comentários) — mas **não tem nenhum `export-ignore`**, o que tem consequência direta no deploy (§9).

---

## 2. Histórico Git e padrão de commits

**O histórico tem dois dias.**

```
$ git rev-list --count HEAD    → 28
$ git log --format='%ad' --date=short | sort | uniq -c
     21 2026-08-18
      7 2026-08-19
```

O segundo commit do repositório é `57a2047 cloning project rastor-v1` — **550 arquivos, 108.109 inserções**. Todo o desenvolvimento de março a agosto de 2026 (v1.0 → v6.3, documentado em `CLAUDE.md:296-585`) está achatado num único commit sem contexto.

**Consequência prática:**
- `git blame` em qualquer arquivo anterior a 18/08 devolve `57a2047` — não diz quem, quando nem por quê.
- `git bisect` só funciona dentro da janela de 2 dias.
- A pergunta "por que esta linha existe?" só tem resposta em `memory/arquivo/SESSAO-ate-2026-09-16.md` (1.179 linhas de diário de sessão de IA) ou em `CLAUDE.md`.
- `docs/05-API-ENDPOINTS.md:3` e mais 10 documentos citam o commit `8ab369d` como âncora — **`git cat-file -t 8ab369d` → `fatal: Not a valid object name`**. É hash do repositório antigo. A rastreabilidade da documentação inteira aponta para o vazio.

**Qualidade das mensagens — há evolução clara.**

Os 6 primeiros commits são genéricos (o pior tipo):

| Hash | Mensagem | Escopo real |
|---|---|---|
| `3f3cd67` | `Initial commit` | 1 arquivo |
| `57a2047` | `cloning project rastor-v1` | **550 arquivos, 108k linhas** |
| `54b3a06` | `Update README.md` | 1 arquivo |
| `c03b390` | `Update and rename README.md to documentacao-tecnica.md` | rename puro |
| `068bb43` | `Revise README for clarity and structure` | 1 arquivo |
| `9400cd0` | `Update README.md` | 1 arquivo |
| `9abf694` | `Replace image in README with updated version` | 1 arquivo |
| `f594540` | `Merge branch 'main' of ...` | merge de conveniência |

Os 14 seguintes (a partir de `9886ebd`) são **Conventional Commits em português, com corpo explicando o problema e a decisão**. Exemplo (`75596f1`):

> `fix(mapa): a tela agora denuncia quando as posicoes param de chegar`
> — corpo de 20 linhas explicando que "mapa parado tem cara de mapa atual", que o job resolveu a causa mas não o sintoma, e qual indicador de 3 estados foi introduzido.

Isso é acima da média do mercado. O padrão é `tipo(escopo): frase em minúsculas descrevendo o efeito`, com tipos `feat`, `fix`, `docs`, `refactor`, `build`. **Nenhum commit genérico depois de `9abf694`.**

**Commits grandes misturando assuntos.** Três casos, medidos com `git show --stat`:

| Hash | Arquivos | Linhas | Assuntos misturados |
|---|---:|---:|---|
| `8b03431` | 21 | +914/−411 | filtro de status **+** abertura do mapa **+** sincronização de geocercas — três problemas independentes, título com três frases |
| `1845335` | 20 | +1505/−172 | worker de fila **+** agendador **+** telas **+** compose |
| `b1ba3ad` | 18 | +1231/−424 | sincronização de cadastro **+** filtro por forma de pagamento |

Não é catastrófico (o corpo dos commits explica cada parte), mas cada um desses inviabiliza `git revert` cirúrgico. Parte da inflação é o bundle: em `8b03431`, 4 dos 21 arquivos são `public/assets/*`.

**Convenção de commit não está documentada em lugar nenhum.**
`git grep -ln "Conventional Commits\|padrao de commit"` → 0 resultados. Não há `CONTRIBUTING.md`, `CODEOWNERS`, template de PR, nem `LICENSE` (`git ls-files | grep -iE 'contributing|license|codeowners|pull_request'` → vazio). O padrão excelente dos últimos 14 commits vive só na cabeça de quem os escreveu.

**Branches.** `main` (default) e `feat/chips-filtros`, ambas com remoto. `docs/11-DEPLOY-AUDITORIA-2026-08.md:204` manda `git checkout melhorias/auditoria-2026-08-13` — branch que não existe mais (`git branch -a --list '*auditoria*'` → vazio).

---

## 3. Documentação existente

Auditoria arquivo por arquivo. "Atualizado?" foi verificado por amostragem contra o código real.

| Arquivo | Propósito | Linhas | Atualizado? | Divergências concretas | Ação |
|---|---|---:|---|---|---|
| **(raiz) `README.md`** | — | — | **NÃO EXISTE** | `git ls-files \| grep -i '^readme'` → vazio. `c03b390` renomeou para `documentacao-tecnica.md`, rename puro (0 linhas alteradas) | **Criar — P0** |
| `CLAUDE.md` | Instruções de IA + inventário + changelog | 610 (44 KB) | **NÃO** | `:1` "V6.2" vs v6.3.0 real; `:276` "Versao atual: v5.5.0" contradiz `:27`; `:35` VPS `169.58.49.81` vs `:320` `161.97.163.168`; `:272` produção em cPanel; `:74` "40 controllers"→41; `:152` "30+ paginas"→53; **zero menções** a `dunning`, `fiscal`, `nps`, `referrals`, `agenda`, `payouts`, `src/workers/` | Extrair changelog, depois despublicar |
| `FEATURES.md` | Sumário executivo v6.3.0 | 443 | **NÃO** | `:27` clona repo errado; `:40` `ssh root@161.97.163.168` (VPS aposentada); `:328-330` lista como pendentes 3 workers que existem (`backend-node/src/workers/`); `:299` "16 seeds"→19 | Atualizar — P1 |
| `SOBRE.md` | Apresentação comercial | 222 | Parcial | Sem data nem versão; `:212-216` marca workers como "(planejado)"; SMS/Fiscal/Asaas ausentes | Atualizar |
| `documentacao-tecnica.md` | Índice de `docs/` (era o README raiz) | 53 | Parcial | `:3` commit `8ab369d` inexistente. **O índice em si está CORRETO** (`:26-41` lista os nomes reais 00→11) — é o índice bom, no lugar errado; links relativos não resolvem a partir da raiz | **Promover a `README.md`** |
| `docs/README.md` | Índice de `docs/` | 79 | **NÃO** | **9 links mortos, 17 de 19 arquivos não citados** — ver detalhe abaixo | **Regerar — P1** |
| `docs/00-INVENTARIO.md` | Contagens | 70 | **NÃO** | `:18` branch `master`→`main`; `:19` "450 arquivos"→582; "48 módulos"→58; "56 models"→65 | Atualizar |
| `docs/01-ARQUITETURA.md` | Visão geral + mermaid | 130 | Parcial | `:39` `app.ts:94/:149` → reais `:104/:163` | Manter + retocar |
| `docs/02-BACKEND-PHP.md` | Micro-framework PHP | 300 | **SIM** | Nenhuma. 12/12 referências `arquivo:linha` conferem | **Manter** |
| `docs/03-BACKEND-NODE.md` | Anatomia da API Node | 325 | **NÃO** | `:145` afirma que `/auth/login` **não tem rate limit** — tem (`auth.controller.ts:33,36` + `auth.ratelimit.test.ts`); `:105` "48 módulos", omite `billing`, `fiscal`, `sms`; não menciona `src/workers/` | Atualizar — P1 |
| `docs/04-BANCO-DE-DADOS.md` | Models Prisma | 281 | **NÃO** | "56 models"→65; `:24,279` diz que `rate_limits`/`plan_vehicle`/`reports` estão ausentes do Prisma — os três estão lá (`schema.prisma:1264,1289,1324`) | Atualizar |
| `docs/05-API-ENDPOINTS.md` | Catálogo REST | 531 | Parcial | Cobertura boa; **238 rotas na tabela vs 314 no código**; ~40 refs de linha deslocadas — ver §5 | Atualizar (automatizar) |
| `docs/06-FRONTEND-WEB.md` | Painel React | 211 | **NÃO** | `:7,157-159` "não há biblioteca de mapa nem gráficos" — **falso** (`frontend/package.json:14` `leaflet ^1.9.4`, usado em `MapaDispositivos.jsx:2`); `:147` cita o CLAUDE.md como fonte para "≈21 páginas CrudPage" — são 18 | Atualizar — P1 |
| `docs/07-MOBILE.md` | App Expo/RN | 145 | ~90% SIM | Faltam `expo-file-system`, `expo-sharing` na lista de deps | Manter + retocar |
| `docs/08-INTEGRACOES.md` | Integrações externas | 277 | **NÃO** | `:161-175,270` "a fila WhatsApp não tem consumidor automático" — **falso** (`server.ts:15` `iniciarAgendador()`); NFS-e/CaptureServices totalmente ausente (4 services em `src/services/fiscal/`) | Atualizar — P1 |
| `docs/09-INFRAESTRUTURA-DEPLOY.md` | Docker/nginx/VPS | 147 | **NÃO** | `:11` "três serviços"→**quatro** (`postgres` em `docker-compose.yml:41`); `:91,94` lista 13 envs, faltam as 8 `WORKER_*`, `TZ`, `DB_PROVIDER`, `PG_*` — exatamente o que quebrou o deploy em `d223f56`; `:131-140` documenta só a **instalação inicial**, não o deploy de rotina | Atualizar — P1 |
| `docs/10-COMPATIBILIDADES.md` | Matriz de versões | 85 | Parcial | Versões corretas, linhas do `package.json` deslocadas; `:65` "sem workers nativos" revogado por `src/workers/agendador.ts` | Manter + retocar |
| `docs/11-DEPLOY-AUDITORIA-2026-08.md` | Runbook pontual de agosto | 333 | Parcial | **Colide no número 11**; `:204` branch inexistente; `:191` bundle `index-CBdjzjB6.js` → real `index-BkMY3eVe.js` | Arquivar |
| `docs/11-MODULOS.md` | Fichas dos módulos v6.3 | 130 | **NÃO** | `:9` declara como "pendência crítica nº 1" o worker de WhatsApp que roda ligado por padrão (`docker-compose.yml:122`); **19 de 21 refs de linha erradas**; omite `sms`, `billing`, `fiscal` | Regerar |
| `docs/12-LIMPEZA-CADASTROS.md` | Limpar cadastros fictícios | 130 | **SIM** (conteúdo) | 10/10 verificações passam. **Mas os comandos não rodam**: `:35,63,66` mandam `docker compose exec api node tools/limpar-cadastros.mjs`, e o `backend-node/Dockerfile:41-43` copia só `dist`, `node_modules/.prisma` e `prisma` — **`tools/` não existe na imagem** | Corrigir comandos |
| `docs/13-GUIA-INTEGRACAO-TRACKMAX.md` | Contrato da API TrackMax | 485 | ~SIM | Melhor documento do repositório; 5 dos 7 links da §11 apontam para arquivos inexistentes | Manter + revisar §11 |
| `docs/API_PORTAL_CLIENTE.md` | Contrato para integrador externo | 721 | **NÃO** | `:694` "não há rate limiting implementado" — **há** (`client-portal.routes.ts:27,39`, devolve 429); Base URL cPanel em 7 pontos. É **entregável a cliente externo** | Atualizar — P1 |
| `docs/ONBOARDING-DEV.md` | Onboarding de dev | 126 | **NÃO** | 7 passos quebrados — ver §"teste do dev novo" | Atualizar — P0 |
| `docs/dashboard-design-brief.md` | Design de dashboard | 263 | **N/A — é de outro sistema** | Ver abaixo | Mover ou remover |
| `docs/arquitetura-rastor.{html,json}` | Mapa navegável + dados | — | Parcial | Gerado à mão (nenhum script o produz); já registra em `divergencias_doc_vs_codigo` 9 vereditos "DIVERGE" contra o CLAUDE.md, de 05/08 — não corrigidos até hoje | Manter, marcar data |
| `backend-node/README.md` | Stack do backend | 141 | **NÃO** | `:1-5` "em migracao… o PHP continua atendendo a producao" — o Node é produção desde 08/05/2026 | Atualizar |
| `frontend/README.md` | — | 16 | **NÃO** | Template padrão do Vite, em inglês, zero conteúdo do projeto | Remover ou reescrever |
| `site/README.md` | Hospedagem da landing | 83 | ~SIM | `:18-25` a estrutura esperada omite `assets/` (17 imagens que o `index.html` referencia) | Manter + 1 linha |
| `deploy/vps/RUNBOOK.md` | Runbook VPS Docker | 101 | Parcial | `:30` clona repo errado; `:49` "16 seeds"→19; `:4` "3 containers"→4; `:77-79` define rollback como "reapontar o DNS para a VPS antiga" — a VPS antiga foi desligada | **Atualizar** (é o único deploy válido) |
| `deploy/INSTRUCOES_DEPLOY.md` | Deploy ZIP cPanel | 98 | **OBSOLETO** | Documenta **Laravel** (artisan/composer/vendor), descartado em 06/03/2026 | **Remover** |
| `deploy/README_DEPLOY.txt` | Deploy ZIP cPanel v5.5.4 | 69 | **OBSOLETO** | `:34` **`DB_UPDATE_TOKEN` completo em texto plano** | **Remover + rotacionar** |
| `memory/` (12 arquivos, 2.342 linhas) | Memória de sessão de IA | — | Misto | `SESSAO.md` (1.179 linhas) é o **estado mais atual do projeto**, e é um diário de IA; `reference_credenciais.md` aponta para a VPS aposentada; `vps_acesso.md:16` é a **única fonte correta** do servidor atual | Extrair 2, despublicar o resto |

### `docs/README.md` — o índice está inteiramente deslocado

Todo nome citado no índice está **-1** em relação ao real. O índice foi escrito para uma pasta que não tem `02-BACKEND-PHP.md`.

| Linhas | Nome citado | Arquivo real |
|---|---|---|
| `:40`, `:56` | `02-BACKEND-NODE.md` | `03-BACKEND-NODE.md` |
| `:41`, `:57` | `03-BANCO-DE-DADOS.md` | `04-BANCO-DE-DADOS.md` |
| `:42`, `:58` | `04-API-ENDPOINTS.md` | `05-API-ENDPOINTS.md` |
| `:43`, `:59` | `05-FRONTEND-WEB.md` | `06-FRONTEND-WEB.md` |
| `:44`, `:60` | `06-MOBILE.md` | `07-MOBILE.md` |
| `:45`, `:61` | `07-INTEGRACOES.md` | `08-INTEGRACOES.md` |
| `:46`, `:62` | `08-INFRAESTRUTURA-DEPLOY.md` | `09-INFRAESTRUTURA-DEPLOY.md` |
| `:63` | `09-COMPATIBILIDADES.md` | `10-COMPATIBILIDADES.md` |
| `:64` | `10-MODULOS.md` | `11-MODULOS.md` |

**Só 2 dos 11 links funcionam** (`00-INVENTARIO.md`, `01-ARQUITETURA.md`). **17 de 19 arquivos existentes não são citados**, entre eles `ONBOARDING-DEV.md`, `API_PORTAL_CLIENTE.md`, `13-GUIA-INTEGRACAO-TRACKMAX.md` e `12-LIMPEZA-CADASTROS.md`.

Outras divergências: `:56` diz "API (`backend/`)" — a pasta é `backend-node/`; `:74,77` citam `backend/src/routes/` e `backend/src/services/auth.ts`, layout que não existe (o real é `src/modules/<mod>/<mod>.routes.ts`); `:27` declara o banco como "PostgreSQL / MySQL" — produção é MariaDB 10.11.

E `docs/ONBOARDING-DEV.md:67` manda o dev novo justamente para este índice.

### `docs/dashboard-design-brief.md` — CONFIRMADO: é de outro sistema

- `:1` — literalmente `# Dashboard CentralMax, Briefing Visual`.
- `:3` — "Documento de referência para replicar a aparência… **em outro sistema**". Declara-se documento de **origem**, não do RASTOR.
- `:105` — os 10 KPIs: "Atendimentos, Em Aberto, Prestadores, Beneficiários, Veículos, Empresas, Planos, Serviços, Operadores, Tickets". Os KPIs reais do RASTOR (`frontend/src/pages/Dashboard.jsx:257-269`) são Clientes Ativos, Inadimplentes, Veículos Ativos, Novos no Mês, Instalações Mês, Rastreadores em Estoque, Chips Disponíveis, Vendedores, Instaladores, OS Abertas. **Sobreposição: apenas "Veículos".**
- `:187` — tabela "Atendimentos Recentes"; no RASTOR é `faturas_recentes` (`Dashboard.jsx:281`).
- `:195` — "Sistema de Gestão 24 Horas". Vocabulário de central de assistência, não de rastreamento.

O que o RASTOR herdou é só o esqueleto visual: `frontend/src/styles/cupertino.css:1760` (`Dashboard - layout CentralMax adaptado (.cm-*)`) e `Dashboard.jsx:254`.

Isso **já era conhecido**: `docs/arquitetura-rastor.json` registra o veredito *"DIVERGE - é referência de skin visual, não doc de conteúdo"*, e `memory/arquivo/SESSAO-ate-2026-09-16.md:209` diz o mesmo. O arquivo continua em `docs/` sem qualquer aviso no topo.

### O padrão de fundo

O que documenta código congelado está intacto (`02-BACKEND-PHP.md` passa em 12/12; `12-LIMPEZA` em 10/10; `07-MOBILE` em ~90%). O que documenta a área em evolução derivou junto com o código.

E a prática — boa em si — de citar `arquivo:linha` como evidência faz **cada refatoração invalidar o documento em silêncio**: em `11-MODULOS.md`, 19 de 21 referências conferidas estavam deslocadas. Citar `arquivo` + **nome do símbolo** sobreviveria a refatoração.

---

## 4. README — o que falta

Não há o que avaliar: **o `README.md` da raiz não existe.** A lista abaixo é o que precisa existir, com a fonte de onde o conteúdo já pode ser extraído.

| Item | Existe hoje? | Onde está o conteúdo |
|---|---|---|
| Visão geral do produto | Sim, espalhado | `SOBRE.md:5-17`, `documentacao-tecnica.md:7` |
| Arquitetura (1 parágrafo + link) | Sim | `docs/01-ARQUITETURA.md` |
| Tecnologias / versões | Sim | `docs/10-COMPATIBILIDADES.md:9-20` |
| Estrutura de pastas | Sim, desatualizada | `CLAUDE.md:51-180` |
| Requisitos (Node 22, Docker, MariaDB) | Sim | `docs/ONBOARDING-DEV.md:16` |
| **URL de clone correta** | **NÃO — todas erradas** | `git remote -v` |
| Instalação e configuração | 3 versões conflitantes | `FEATURES.md:24`, `ONBOARDING-DEV.md:14`, `backend-node/README.md:78,92` |
| Como rodar local | Sim, incompleta em 2 das 3 | `ONBOARDING-DEV.md:25-37` é a única completa |
| **Banco: schema + seeds** | Sim, só em 2 lugares | `ONBOARDING-DEV.md:39-52`, `.github/workflows/ci.yml:88-101` |
| **Como rodar os testes + pré-requisitos** | Parcial | `ONBOARDING-DEV.md:39-52`. `CLAUDE.md:10` cita "Vitest" sem ensinar |
| Build | Não explicitado | `frontend/vite.config.js:74` (outDir é `../public`, não `frontend/dist`) |
| **Deploy de rotina** | **NÃO** — só a instalação inicial | `CLAUDE.md:43` e `memory/vps_acesso.md:86` (artefatos de IA) |
| Links para `docs/` | Sim, mas o índice está quebrado | `documentacao-tecnica.md:26-41` está correto |
| Segurança / tratamento de segredo | Parcial | `ONBOARDING-DEV.md:82` |
| **Convenção de commits** | **NÃO** | Só o exemplo dos últimos 14 commits |
| **Branches / fluxo de PR** | **NÃO** | — |
| **CONTRIBUTING / CODEOWNERS** | **NÃO** | — |
| Troubleshooting | Parcial | `deploy/vps/RUNBOOK.md:85-90` ("armadilhas") |
| **LICENSE** | **NÃO** | — |
| **CI** | **NÃO documentado** | `.github/workflows/ci.yml` existe e é bom |

A correção mais barata e de maior retorno da revisão inteira: **`documentacao-tecnica.md` de volta para `README.md`**, corrigindo os links relativos (prefixo `docs/`) e acrescentando clone/rodar/testar/deploy.

---

## 5. Documentação de API

**Não existe OpenAPI, Swagger ou qualquer spec gerada.**

```
$ grep -rln "openapi\|swagger" --include=*.ts --include=*.json --include=*.md --include=*.yml . | grep -v node_modules
(vazio)
```

A documentação é `docs/05-API-ENDPOINTS.md` — **531 linhas escritas à mão**, com tabelas de método/caminho/perfil/params/consumidor e ancoragem `arquivo:linha`. É boa em estrutura e cobre até os módulos recentes (`fiscal`, `sms`, `asaas`, `dunning`, `payouts`, `nps`, `referrals`).

**Está dessincronizada.**

```
$ grep -rhoE "\.(get|post|put|delete|patch)\('/[^']*'" backend-node/src/modules --include=*.routes.ts | wc -l   → 314
$ grep -cE '^\| (GET|POST|PUT|DELETE|PATCH) ' docs/05-API-ENDPOINTS.md                                          → 238
```

**76 rotas do código não estão na tabela.**

Amostra de 10 rotas conferidas (módulo `tracking`, `docs/05:236-241`): os 6 **caminhos e perfis estão corretos**; as 6 **referências de linha estão erradas**:

| Doc diz | Real |
|---|---|
| `tracking.routes.ts:32` (`/tracking/status`) | `:33` |
| `tracking.routes.ts:43` (`/tracking/positions`) | `:68` |
| `tracking.routes.ts:59` (`/tracking/positions/:id`) | `:103` |
| `tracking.routes.ts:80` (`/tracking/events`) | `:124` |
| `tracking.routes.ts:112` (`/tracking/command`) | `:156` |
| `tracking.routes.ts:149` (`/tracking/history/:id`) | `:193` |

Outras amostras: `auth.routes.ts:8` ✓ acerta; `clients.routes.ts:16` ✓ acerta; `sync.routes.ts:20` aponta para linha em branco; `dunning.routes.ts:20` aponta para um `import`.

Ausentes da tabela (confirmado): `POST /admin/tenants/:id/test-connection`, `POST /sync/clients`, `POST /sync/geofences`, `POST /sync/device`, `GET /automations/workers`.

E `docs/API_PORTAL_CLIENTE.md` — o contrato entregue a **integrador externo** — afirma em `:694` que "não há rate limiting implementado"; há, e devolve 429 (`client-portal.routes.ts:27,39`). Um cliente lendo isso desenha a integração errada.

**Recomendação:** gerar a tabela a partir dos `*.routes.ts` (um script de ~50 linhas em `backend-node/tools/`, no mesmo estilo de `map-modules.mjs` que já existe) e rodá-lo no CI. Documento de 531 linhas mantido à mão diverge por construção.

---

## 6. Decisões de arquitetura sem registro

**Não existe pasta `docs/adr/` nem qualquer ADR.** As decisões abaixo foram identificadas no código; a coluna "Onde está registrada" é o que um dev encontraria.

| # | Decisão | Onde está registrada hoje | Suficiente? |
|---|---|---|---|
| 1 | **Node substituiu PHP** (mantendo `api/` no repo) | `CLAUDE.md:317` (1 linha), `backend-node/README.md:1-5` (que ainda diz "em migração") | **Não.** Não há registro de por que o PHP continua versionado nem de quando sai |
| 2 | **Multi-tenant por coluna `tenant_id`, escopo manual em cada query** (não `prisma.$extends`) | **Nenhum lugar.** O comportamento é inferível de `middleware/tenant.ts:8` + 802 ocorrências de `tenant_id` em `src/` | **Não.** É a decisão de maior risco do sistema |
| 3 | **Agendador no processo da API, não em cron** | Comentários em `docker-compose.yml:113-119` e `backend-node/.env.example:62-84` — **excelentes**, explicam o porquê de cada worker | **Sim**, mas enterrado num `.env.example` |
| 4 | **Bundle do frontend versionado no git** | **Nenhum lugar.** É consequência de `vite.config.js:74` + `docker-compose.yml:145` + deploy por `git archive` | **Não.** Um dev novo vai supor que é engano e tentar apagar |
| 5 | **`prisma db push` em vez de `prisma migrate`** (com `prisma/migrations/` no `.gitignore`) | `deploy/vps/RUNBOOK.md:87,89` menciona o *quê*, não o *porquê*; `deploy/vps/deploy.sh:48` usa `--accept-data-loss` | **Não.** Ver §Problemas #2 |
| 6 | **MariaDB hoje, PostgreSQL planejado** | Comentários em `docker-compose.yml:36-42,90-95` e `backend-node/.env.example:24-33` — **muito bons**, com o roteiro do corte e da volta. Reforçado pela matriz do CI | **Quase.** Falta um documento; hoje só quem abre o compose descobre |
| 7 | **`TRACKING_SOMENTE_LEITURA` como trava global de escrita na plataforma do cliente** | `backend-node/.env.example:47-53` e `docker-compose.yml:106-110` — explicação exemplar do risco (`PUT` é substituição total, sem desfazer) | **Sim** |
| 8 | **Idioma do código e da doc: português** | `docs/ONBOARDING-DEV.md:79` | Sim |
| 9 | **Dados de negócio em MAIÚSCULO sem acento** | `docs/ONBOARDING-DEV.md:81` | Sim |
| 10 | **Landing page (`site/`) no mesmo repo do ERP** | `site/README.md:1-4` descreve o artefato, não a decisão | Parcial |

Padrão observável: **as decisões recentes estão bem justificadas — mas em comentários de arquivos de configuração**, não em documentos. Isso funciona para quem já sabe onde olhar e falha para quem chega. As decisões estruturais antigas (2, 4, 5) não estão registradas em lugar nenhum.

---

## 7. Dependências

Ambiente da auditoria: Node local `v24.19.0`, npm `11.17.0`. Os 4 `package-lock.json` estão versionados, `lockfileVersion: 3`, e `npm ls --depth=0` está **limpo** nos quatro (sem `invalid`/`missing`/`extraneous`) — exceto `tools/`, que não tem `node_modules`.

**Nenhum subprojeto tem dependência de produção órfã.** Todas as declaradas têm import comprovado. (Quatro pareceriam órfãs numa varredura ingênua e não são: `dotenv` entra por side-effect em `src/config/env.ts:1`; `expo-file-system` por subpath em `mobile/src/services/anexos.ts:14`; `react-native-screens` e `react-native-reanimated` são peers obrigatórias do React Navigation, `mobile/package-lock.json:3606-3608`.)

**Confirmado:** não há Composer. `composer.json`, `composer.lock` e `vendor/` não existem em lugar nenhum — o `api/` é PHP puro com autoloader próprio (`api/autoload.php`), como o `CLAUDE.md` descreve.

### Vulnerabilidades (`npm audit`, sem aplicar nada)

| Subprojeto | Total | Só produção (`--omit=dev`) |
|---|---|---|
| `backend-node` | 17 (1 low, 4 mod, 9 high, **3 critical**) | 8 (1 low, 1 mod, 5 high, **1 critical**) |
| `frontend` | 14 (2 low, 1 mod, 11 high) | 5 (1 mod, 4 high) |
| `mobile` | 31 (1 low, 7 mod, 21 high, **2 critical**) | 31 (o Expo declara quase tudo como prod) |
| `tools` | não instalável | — |

### Pacotes que exigem ação

| Pacote | Instalada | Última | Onde é usado | Risco | Recomendação |
|---|---|---|---|---|---|
| `bcrypt` (backend) | 5.1.1 | 6.0.0 | `src/modules/auth/auth.service.ts:1` + 5 arquivos | **CRITICAL indireto** — depende de `@mapbox/node-pre-gyp@^1.0.11` → `tar` com 12 advisories (path traversal, symlink poisoning). **É a única fonte de *critical* na imagem de produção** | Subir para `6.0.0` (elimina o `node-pre-gyp`). **Testar roundtrip de hash antes**: há requisito de compatibilidade cost 12 bit-a-bit com o PHP |
| `react-router-dom` (frontend) | 7.13.1 | 7.18.2 | `src/App.jsx:1` + 8 arquivos | **HIGH** — 10 advisories em `7.0.0–7.14.1`: XSS armazenado, open redirect via `//` e via backslash em `<Link>`, CSRF, DoS de route matching. É o núcleo do painel em produção | Subir para `7.18.2` — mesmo major, sem breaking. **Prioridade máxima do frontend** |
| `undici` (backend) | 6.25.0 | 8.10.0 | `src/services/http-client.ts:1` — transporte de **todas** as integrações externas | **HIGH** — 7 advisories: header injection via Set-Cookie, response queue poisoning por reuso de socket keep-alive (grave, dado que mantém keep-alive com plataformas de terceiros) | Fix cabe no 6.x (`>6.27.0`). Subir já; 8.x depois |
| `nodemailer` (backend) | 8.0.7 | 9.0.5 | `src/services/email/email-service.ts:9` | **HIGH** — CRLF injection em headers `List-*`; TLS não validado no fetch de token OAuth2 | Subir para `^9.0.5` |
| `axios` (frontend / mobile) | 1.13.6 / 1.16.0 | 1.19.0 | `frontend/src/services/api.js:1`, `mobile/src/services/api.ts` | **HIGH** — faixa `1.0.0–1.17.0`: SSRF por bypass de `NO_PROXY`, prototype pollution levando a auth bypass no merge de `validateStatus` | Subir os dois para `1.19.0` — sem breaking |
| `multer` (backend) | 2.1.1 | 2.2.0 | `settings.routes.ts:4`, `payouts.routes.ts:23` | **HIGH** — 2 DoS (campos aninhados; cleanup incompleto de upload abortado) | Patch, sem breaking |
| `sharp` (tools) | **não instalado** | 0.35.3 | `tools/convert-images.mjs:6` | **HIGH** — o lock pede `0.34.5`, e `sharp <0.35.0` herda 4 CVEs do libvips. **Quem rodar `npm install` hoje instala vulnerável** | Corrigir o manifesto para `^0.35.3` **antes** de instalar |
| `express` (backend) | 5.2.1 | 5.2.1 | `src/app.ts:7` + 74 | moderate indireto — `body-parser` 2.0.0–2.2.2 desabilita o limite de tamanho em silêncio | Resolvido no transitivo |
| `expo` (mobile) | 54.0.34 | 57.0.14 | `index.ts:5` | HIGH/CRITICAL indireto via `metro` → `image-size`. **Toolchain de build, não roda no device** | Fix exige `expo@57` (3 SDKs, breaking). Planejar |
| `@prisma/client` | 5.22.0 | 7.9.1 | `src/config/database.ts:1` + 32 | 2 majors atrás, sem CVE | Planejar 5→6→7. O Dockerfile gera **dois** clients (`:20-21`); validar nos dois provedores |
| `zod` | 3.25.76 | 4.4.3 | 51 arquivos | 1 major, sem CVE | Baixa prioridade (migração ampla) |
| `jose` | 5.10.0 | 6.2.9 | `src/core/jwt.ts:1` | 1 major, sem CVE | Baixa. Compat HS256 com PHP exige reteste |

### Outros achados

**O CI não roda `npm audit` em nenhum job.** `grep -c "npm audit" .github/workflows/*.yml` → `0`. Os três jobs fazem `npm ci` + lint/build/`tsc --noEmit`, mas nada barra dependência vulnerável entrando. Foi assim que 17 + 14 + 31 vulnerabilidades se acumularam sem sinal. Um `npm audit --audit-level=high --omit=dev` por subprojeto fecharia a porta.

**Duplicação de função no frontend:** dois clientes HTTP em paralelo. `axios` está centralizado em `src/services/api.js` (com interceptors de JWT e de erro), mas `fetch` nativo é usado direto em `src/pages/Clients.jsx:324,359` (BrasilAPI, ViaCEP) e `src/pages/Settings.jsx:108,126`. Essas chamadas passam por fora de toda a camada de interceptors.

**Versões de runtime consistentes** entre `backend-node/package.json` (`engines: node >=22`), `backend-node/Dockerfile:5,27` (`node:22-alpine`) e `.github/workflows/ci.yml:77,122,140` (`node-version: 22`). Duas observações: o `engines` não tem teto (dev roda Node 24, produção Node 22 — a divergência é silenciosa); e `frontend`, `mobile` e `tools` **não têm campo `engines` nenhum**.

**`mobile/` sem `babel.config.js`** (confirmado ausente). `react-native-reanimated@4` exige o plugin `react-native-worklets/plugin`; o pacote existe como transitivo, mas sem `babel.config.js` declarando-o as animações do drawer podem falhar em runtime. **NÃO VERIFICADO** se o preset do Expo SDK 54 já injeta o plugin.

---

## 8. Testes — cobertura por área crítica

**Onde estão.** 44 arquivos, **todos** em `backend-node/src/`. Zero em `frontend/`, zero em `mobile/` (`git ls-files frontend mobile | grep -Ei 'test|spec'` → vazio). 540 blocos `it()` estáticos, que viram 647 em execução porque `test-support/contrato-crud.ts` e `seguranca.multitenant.test.ts` geram casos dinamicamente.

**O que o ambiente exige.** `backend-node/vitest.config.ts` **não tem `globalSetup` nem `setupFiles`** — não cria, não migra e não limpa schema. O banco precisa estar pronto **antes**:

| Item | Valor | Fonte |
|---|---|---|
| Banco | MariaDB 10.11 **ou** PostgreSQL 16 | `.github/workflows/ci.yml:33-55` |
| `APP_KEY` | obrigatório, `base64:...` — **lança exceção no boot se faltar** | `src/config/env.ts:10-13,25` |
| `JWT_SECRET` | mín. 16 chars | `src/config/env.ts:33` |
| Tabelas | `npx prisma db push` | `ci.yml:88-94` |
| **Dados** | `node prisma/seed-base.mjs` **e** `seed-demo.mjs` — **obrigatórios**; sem eles o login falha e a suíte inteira quebra | `ci.yml:96-101`; `test-support/api.ts:86-97` chega a lançar *"O seed de demonstracao esta aplicado?"* |

`vitest.config.ts:23` usa `fileParallelism: false` — as suítes compartilham o **mesmo banco** e limpam tabelas reais.

**Está documentado?** **Sim, e bem** — em dois lugares: `docs/ONBOARDING-DEV.md:39-61` (receita "banco vazio → suíte verde", incluindo o aviso de não usar `api/sql/rastor_v2_schema.sql` porque grava o mesmo hash para os dois usuários) e `.github/workflows/ci.yml:72-110` (a mesma receita, executável, nas duas bases). **Mas:** o dev novo só chega lá se encontrar o `ONBOARDING-DEV.md`, que **não é citado por nenhum índice** (nem `docs/README.md` nem `documentacao-tecnica.md`). E `ONBOARDING-DEV.md:47` diz "331 testes" — são 647. `backend-node/README.md:110` cita `npm run test` sem nenhum pré-requisito.

### Cobertura por área

| Área | Tem teste? | Onde |
|---|---|---|
| Autenticação (login, JWT, bcrypt, refresh) | **SIM, forte** | `auth.integration.test.ts`, `auth.service.test.ts` (compat `$2y$`↔`$2b$`), `core/jwt.test.ts:86-113`, `auth.ratelimit.test.ts` |
| **Isolamento multi-tenant** | **SIM — o ponto mais forte da suíte** | `seguranca.multitenant.test.ts` (185 linhas): IDOR em GET nos 12 recursos, IDOR em PUT/DELETE, vazamento em listagens, subrecursos aninhados, **tenant forjado no token** (`:133-168`). Reforçado em `contrato-crud.ts:116-138`, que confere no **banco** o `tenant_id` de todo id devolvido |
| Autorização por perfil | **PARCIAL** | `auth.integration.test.ts:134-147` (admin barrado em `/admin/*`; perfil forjado no token é ignorado). **`financeiro`, `vendedor`, `instalador`, `suporte` essencialmente não verificados** — o helper `perfisNegados` aceita `[200, 403]`, ou seja, não prova nada |
| Financeiro (faturas, repasses) | **SIM** | `invoices.module.test.ts` (multa/juros, "vence hoje não é atraso"), `payouts.module.test.ts` (duplicidade, valor maior que devido, tenant cruzado) |
| Despesas / cashflow | **SÓ SMOKE** | `nucleo.contratos.test.ts:25`, `relatorios.portabilidade.test.ts:165` |
| Dunning / régua | **SIM, boa** | `dunning.module.test.ts` — offset negativo, regressão de fuso, `dry_run` não grava, passo não repete |
| Fiscal (NFS-e) | **SIM** | `fiscal.module.test.ts`, `fiscal.captureservices.test.ts` |
| Relatórios | **SÓ SMOKE** | `relatorios.portabilidade.test.ts` — 4 dos 5 só validam 200 + envelope (objetivo declarado: pegar SQL MySQL-only na migração) |
| **Comandos para rastreador** | **NÃO HÁ** | `POST /tracking/command` (`tracking.routes.ts:156`) bloqueia/desbloqueia veículo de cliente final. **Nenhum teste toca `/api/tracking/*`** |
| Integrações externas | **SIM, sem rede** | Zero `vi.mock`/`nock`. A técnica é servidor HTTP local real (`traccar.colecao.test.ts:31-58`) ou host inexistente (`asaas.module.test.ts:35`) para provar que a falha é registrada. **WhatsApp: só a fila, não o envio** |
| Sincronização | **SIM, a mais testada** | 6 arquivos / 92 testes em `src/modules/sync/` |
| Importação em lote | **PARCIAL** | `bulk-import.chips.test.ts` só cobre chips. Veículos, clientes e dispositivos sem teste |
| Workers / agendador | **SIM** | `workers/agendador.test.ts` (janela do job diário: sobrevive a boot às 09:04, não dispara em deploy às 15h), `workers/fila-whatsapp.test.ts` |
| **Limite de veículos por plano** | **NÃO HÁ** | `vehicles.service.ts:161-172` é regra de faturamento. `grep max_veiculos` nos testes → nada |
| Validação de entrada | **PARCIAL** | 26 asserções de 422 espalhadas; sem suíte dedicada aos schemas Zod |

**33 dos 58 módulos não têm arquivo `.test.ts` próprio** (apns, automations, bot, cashflow, client-portal, dashboard, expenses, geofences, leads, migration, notifications, nps, plans, plates, referrals, reports, sellers, service-orders, settings, support-tickets, tracking, users, vehicle-assembly, webhooks, whatsapp, entre outros). Parte é coberta indiretamente pelo contrato genérico de CRUD.

**Qualidade: verificam comportamento, não cobertura.** Exemplos:

- `seguranca.multitenant.test.ts:62-74` — não basta o 403: depois do DELETE confere no banco que o registro do vizinho **continua existindo**. Em `:86-89`, verifica que a *mensagem* é idêntica para id do vizinho, id inexistente e id próprio (anti-enumeração).
- `auth.service.test.ts:33-42` — prova primeiro que o problema existe (`bcrypt.compare` com `$2y$` cru retorna `false`), depois que a normalização resolve, depois que senha errada continua rejeitada.
- `dunning.module.test.ts:108-115,131-136` — caso de borda de fuso e **caso negativo explícito** (a fatura de 7 dias *não* pode acionar o passo de offset 1).
- `devices.facets.test.ts:36-41` — testa o limite deliberado da regra (TRACMAX ≠ TRACKMAX é chute, e chute esconde registro).

**Dois pontos fracos reais:**
1. **29 `return` precoces** que viram no-op silencioso quando o seed não tem o dado (`invoices.module.test.ts:44,60,79`; `clients.module.test.ts:38,51,86`; `chips.facets.integration.test.ts` ×7). Num banco magro, esses casos passam sem verificar nada.
2. Relatórios: 4 de 5 sem asserção de conteúdo.

**Cobertura medida?** Não. `@vitest/coverage-v8` e o script `test:coverage` existem (`package.json:15,47`), mas **não há bloco `coverage` no `vitest.config.ts`, nenhum threshold, e o CI chama `npm test` — não `test:coverage`** (`ci.yml:110`). Nenhum relatório é publicado ou comparado entre commits.

**E2E:** não existe (`git ls-files | grep -Ei 'playwright|cypress|e2e|puppeteer'` → vazio).
**Carga:** existe, própria, em `backend-node/tools/loadtest/` (`npm run loadtest`). Estágios crescentes de 5→300 usuários, critérios explícitos (p95 > 1000 ms, erro > 1%). Manual, fora do CI.

---

## 9. Build, deploy e ambientes

**Ambientes: só existem dois.** Local e produção. `grep -i "homologa\|staging"` em `.md`/`.yml`/`.sh` → 1 resultado, num comentário de `env.ts:59`. **Não há homologação.** Toda mudança vai do laptop para `painel.rastor.com.br`.

**CI existe e é bom** — `.github/workflows/ci.yml`, versionado, roda a cada push e PR:

| Job | O que faz |
|---|---|
| `backend` (matriz `mariadb` × `postgres`) | `npm ci` → gera os 2 clients Prisma → `db push` → `seed-base` + `seed-demo` → `tsc --noEmit` → `npm run lint` → `npm test` |
| `frontend` | `npm ci` → `npm run build` (com o comentário honesto: *"O painel nao tem teste automatizado"*). **Não roda `npm run lint`, que existe** |
| `mobile` | `npm ci` → `npx tsc --noEmit` |

Lacunas: nenhum `npm audit` (§7); nenhuma medição de cobertura; nenhum job de deploy (o CI não publica nada).

**Build do frontend não é convencional e não está documentado.** `frontend/vite.config.js:74-77`: `outDir: '../public'`, `emptyOutDir: false`. O build **não** sai em `frontend/dist` — sai na `public/` da raiz, que é versionada. `docs/ONBOARDING-DEV.md:93-97` manda `cd frontend && npx vite build` e depois `scp public/index.html ...` — a partir de `frontend/`, `public/` é `frontend/public/`, que contém **só `vite.svg`**. Os comandos falham.

**Deploy de rotina — confirmado, e só documentado em artefato de IA.**

```
$ grep -rn "git archive" --include=*.md --include=*.sh --include=*.yml .
CLAUDE.md:43
memory/arquivo/SESSAO-ate-2026-09-16.md:37,172
memory/vps_acesso.md:81,86,96,103
```

O fluxo real: `git archive HEAD | ssh rastor-tec "tar -x -C /opt/rastor"` seguido de `docker compose up -d --build api`. **Nem `deploy/vps/RUNBOOK.md` nem `docs/09-INFRAESTRUTURA-DEPLOY.md` o descrevem** — os dois documentam apenas a *instalação inicial* (`bootstrap.sh` → `gen-secrets.sh` → `deploy.sh`).

**Riscos desse fluxo:**

| Risco | Evidência |
|---|---|
| **Não é rastreável.** `/opt/rastor` não é um clone git (`memory/vps_acesso.md:81`). Não há como perguntar ao servidor qual commit está no ar | `vps_acesso.md:81` |
| **Não é reproduzível na volta.** Não há rollback. `deploy/vps/RUNBOOK.md:77-79` define rollback como "reapontar o DNS para a VPS antiga" — que foi desligada | `RUNBOOK.md:77-79` |
| **Duas pessoas publicando = último a rodar ganha.** `git archive` sobrescreve arquivo por arquivo, sem detectar conflito, sem aviso. Quem publicar de um branch atrasado reverte o trabalho do outro em silêncio. **O risco é concreto:** durante esta revisão surgiu um commit novo (`75596f1`) feito em paralelo | `vps_acesso.md:86` |
| **Manda 176 arquivos não-runtime para o servidor.** `.gitattributes` **não tem nenhum `export-ignore`**, então o archive leva `api/` (92 arquivos PHP mortos), `site/`, `logo/` (3,6 MB), `docs/` e **`memory/`** — inclusive `memory/reference_credenciais.md` com senhas e IPs | `git archive HEAD \| tar -t \| grep -E '^(memory\|api\|site\|logo\|docs)/' \| wc -l` → **176** |
| **Permissões do repo sobrescrevem as do servidor** | `vps_acesso.md:103` |

**Instalação inicial, essa sim, é boa.** `deploy/vps/deploy.sh` é determinista, com 6 passos comentados, e contorna armadilhas reais — inclusive regerar os hashes bcrypt de `$2y$` para `$2b$` porque os do `01_schema.sql` não validam no Node (`:63-69`). `docker-compose.yml` tem comentários que explicam o *porquê* de cada escolha (porta variável do banco, `TZ`, `connection_limit`, profile do Postgres, cada `WORKER_*`).

**Mas `.env.docker.example` está 20 variáveis atrás do `docker-compose.yml`:**

```
DB_POOL_LIMIT  DB_POOL_TIMEOUT  DB_PORT_HOST  DB_PROVIDER  TZ  TRACKING_SOMENTE_LEITURA
PG_DATABASE  PG_HOST  PG_PASSWORD  PG_PORT  PG_PORT_HOST  PG_USERNAME
WORKER_FILA_WHATSAPP  WORKER_FILA_WHATSAPP_SEGUNDOS  WORKER_SYNC_POSICOES
WORKER_SYNC_POSICOES_SEGUNDOS  WORKER_REGUA_COBRANCA  WORKER_REGUA_HORARIO
WORKER_FATURAS_RECORRENTES  WORKER_FATURAS_HORARIO
```

Isso não é teórico: o commit `d223f56` chama-se *"fix(deploy): o compose nao entregava as chaves do agendador ao container"*. Já custou uma correção. (O `backend-node/.env.example` **está completo e é exemplar** — o problema é só o molde da raiz.)

---

## 10. Changelog e versionamento

**Não existe `CHANGELOG.md`.**

```
$ git ls-files | grep -i changelog    → (vazio)
$ find . -iname "CHANGELOG*" -not -path "*/node_modules/*"    → (vazio)
```

**O histórico de versões vive dentro do arquivo de instruções da IA.** `CLAUDE.md:296-610` — **314 linhas, 51% do arquivo** — são o changelog completo v1.0.0 → v6.2.0, com detalhe por item. É o único registro de o quê mudou e por quê nas versões v4.x e v5.x.

Um dev humano só chega lá se abrir um arquivo de 44 KB chamado `CLAUDE.md`, e mesmo então: **a última entrada é v6.2.0 de 09/05/2026** — três meses antes do HEAD. Toda a v6.3 (7 módulos novos em produção) e tudo de agosto estão fora. O resumo mais atual são 11 linhas em `FEATURES.md:429-443`, e o registro real do que aconteceu em agosto é `memory/arquivo/SESSAO-ate-2026-09-16.md` — 1.179 linhas de diário de sessão de IA.

**Não há fonte única de versão.** Seis valores conflitantes hoje:

| Fonte | Versão |
|---|---|
| `CLAUDE.md:1` / última entrada do changelog | V6.2 / v6.2.0 |
| `FEATURES.md:4` | **v6.3.0** |
| `backend-node/src/modules/health/health.routes.ts:20,32` | `6.0.0-node` |
| `api/index.php` | `5.5.4` |
| `backend-node/package.json:3` | `0.1.0` |
| `frontend/package.json:4` / `mobile/package.json:3` | `0.0.0` / `1.0.0` |

`docs/arquitetura-rastor.json` já registrava em 05/08: *"versao_real_funcional: v6.3.0 (nenhum arquivo declara isso canonicamente)"*. Nada mudou desde então.

**Não há tags git.** Nenhuma release marcada; nenhuma forma de responder "o que está no ar?" a partir do repositório.

---

## Problemas encontrados

| # | Sev. | Onde | Problema | Estrago concreto | Sugestão |
|---|---|---|---|---|---|
| 1 | **CRÍTICO** | `deploy/README_DEPLOY.txt:34` | `DB_UPDATE_TOKEN` completo (64 hex) em texto plano, numa URL de produção do `migrations.php`. Também `memory/deploy_vps_2026_05_08.md:106` traz o `PLATE_API_TOKEN` completo | É a chave do executor de migrations do backend PHP, que segue no ar em `trackmax.com.br`. Já está no histórico do git | **Rotacionar os dois tokens agora**, independentemente de apagar os arquivos. Depois remover `deploy/README_DEPLOY.txt` e `deploy/INSTRUCOES_DEPLOY.md` |
| 2 | **CRÍTICO** | `backend-node/.gitignore:9` + `deploy/vps/deploy.sh:48` | `prisma/migrations/` está ignorado; o schema é aplicado com `prisma db push --accept-data-loss` | Não há histórico de migração nem rollback de schema. Uma coluna removida do `schema.prisma` derruba dados de produção sem confirmação, sem registro e sem volta | Adotar `prisma migrate` e versionar `prisma/migrations/`. Enquanto isso, **nunca** rodar `deploy.sh` num banco com dado real (o `--accept-data-loss` está lá) |
| 3 | **CRÍTICO** | `backend-node/package.json` (`bcrypt@5.1.1`) | Única vulnerabilidade *critical* dentro da imagem de produção: `@mapbox/node-pre-gyp` → `tar` com 12 advisories (path traversal, symlink poisoning) | Cadeia de dependência da função que valida toda senha do sistema | Subir para `bcrypt@6.0.0` (elimina o `node-pre-gyp`). Testar roundtrip de hash antes: há requisito de compat cost 12 com o PHP |
| 4 | **ALTO** | raiz do repo | **Não existe `README.md`.** `c03b390` renomeou para `documentacao-tecnica.md` e nada ocupou o lugar | O repositório não tem porta de entrada. É o primeiro ponto de travamento de qualquer dev novo | Promover `documentacao-tecnica.md` a `README.md`, corrigindo os links relativos (prefixo `docs/`) |
| 5 | **ALTO** | 9 pontos em 5 arquivos `.md` | **Nenhuma referência a repositório aponta para este repositório.** Todas mandam clonar `s5willianmax-design/rastor-v1` (`FEATURES.md:22,27`; `ONBOARDING-DEV.md:9,11`; `RUNBOOK.md:30`; `memory/` ×4) | O dev novo não consegue clonar seguindo a documentação | Substituir por `alfredo1995/rastor-rastreamento-veicular` e trocar `master` por `main` |
| 6 | **ALTO** | `ONBOARDING-DEV.md:111` vs `FEATURES.md:40` vs `memory/vps_acesso.md:16` | **Três IPs de VPS diferentes** (`179.127.20.109:4000`, `161.97.163.168`, `169.58.49.81`). Só o último está certo | Ninguém conecta no servidor seguindo a documentação. Pior: os outros dois podem ter sido reatribuídos a terceiros | Consolidar num único documento de acesso; remover os IPs mortos |
| 7 | **ALTO** | `docs/README.md:40-64` | **9 links mortos; 17 de 19 documentos não citados.** Toda a numeração está deslocada em −1 | É para onde `ONBOARDING-DEV.md:67` manda o dev novo. Ele conclui que a documentação não existe | Regerar a partir de `documentacao-tecnica.md:26-41`, que já tem os nomes certos |
| 8 | **ALTO** | `docs/03:145`, `docs/08:161-175,270`, `docs/06:7,157-159`, `docs/API_PORTAL_CLIENTE.md:694`, `docs/11-MODULOS.md:9`, `docs/10:65` | **5 afirmações invertidas** na documentação: "login não tem rate limit" (tem), "fila WhatsApp não tem consumidor" (tem), "não há biblioteca de mapa" (há leaflet), "não há rate limiting no portal" (há, 429), "sem workers nativos" (há) | Pior que número velho: o leitor toma por verdade e decide errado. `API_PORTAL_CLIENTE.md` é **entregável a cliente externo** | Corrigir as 5 na mesma tarefa |
| 9 | **ALTO** | `frontend/package.json` (`react-router-dom@7.13.1`) + `axios` no web e no mobile + `undici`/`nodemailer` no backend | 10 advisories de roteamento (XSS armazenado, 2 open redirects), ~29 de axios (SSRF, prototype pollution → auth bypass), 7 de undici (queue poisoning keep-alive), 4 de nodemailer (CRLF, TLS não validado) | Todos em código de produção. Todos com fix **sem breaking change** | Subir `react-router-dom@7.18.2`, `axios@1.19.0` (web+mobile), `undici>6.27.0`, `nodemailer@9.0.5`, `multer@2.2.0` |
| 10 | **ALTO** | `.github/workflows/ci.yml` | O CI não roda `npm audit` em nenhum job (`grep -c` → 0) | Foi assim que 17 + 14 + 31 vulnerabilidades entraram sem sinal | `npm audit --audit-level=high --omit=dev` por subprojeto |
| 11 | **ALTO** | `.gitattributes` (sem `export-ignore`) | O `git archive` do deploy manda **176 arquivos não-runtime** para `/opt/rastor`, inclusive `memory/reference_credenciais.md` (senhas, IPs) e os 92 arquivos PHP mortos | Superfície desnecessária no servidor de produção | Adicionar `export-ignore` para `memory/`, `docs/`, `logo/`, `branding/`, `site/`, `api/`, `deploy/` |
| 12 | **ALTO** | fluxo de deploy | Dois deploys concorrentes = último a rodar ganha, sem aviso. Não há como saber qual commit está no ar. Não há rollback (`RUNBOOK.md:77-79` propõe reapontar DNS para servidor desligado) | Publicar de um branch atrasado reverte o trabalho de outra pessoa em silêncio | Gravar o SHA no servidor (`git rev-parse HEAD > /opt/rastor/VERSION`), exibi-lo em `/api/health`, e definir rollback como "publicar o SHA anterior" |
| 13 | **MÉDIO** | `public/debug.php` | Diagnóstico PHP da era cPanel, versionado. O nginx do container (`docker/nginx/conf.d/rastor.conf:39-42`) bloqueia `.env/.sql/.md/...` mas **não `.php`**; `public/` é a raiz servida | O arquivo é entregue como download em texto puro no domínio de produção, revelando o token `<TOKEN-DO-DEBUG-REDIGIDO>` e a lógica que lê `.env` e o banco. Não executa (não há PHP no container), então é vazamento de fonte, não RCE | Remover `public/debug.php`, `public/test.php`, `public/index.php`; acrescentar `.php` à lista de negação do nginx |
| 14 | **MÉDIO** | `POST /tracking/command` (`tracking.routes.ts:156`) e `vehicles.service.ts:161-172` | Duas regras caras sem nenhum teste: envio de comando de bloqueio/desbloqueio ao rastreador do cliente final, e o limite de veículos por plano | A primeira age no veículo de um cliente real; a segunda é regra de faturamento | Cobrir as duas |
| 15 | **MÉDIO** | `frontend/`, `mobile/` | **Zero testes.** 53 páginas e 8 telas sem nenhuma verificação além de `npm run build` e `tsc --noEmit` | Regressão de UI só aparece em produção | Começar por 3-4 testes de fluxo crítico (login, listagem com filtro, criação de cliente) |
| 16 | **MÉDIO** | `vitest.config.ts` | Sem bloco `coverage`, sem threshold; o CI chama `npm test`, não `test:coverage` | Ninguém sabe se a cobertura sobe ou desce. `@vitest/coverage-v8` está instalado e ocioso | Ligar coverage no CI com threshold inicial igual ao valor atual |
| 17 | **MÉDIO** | 29 pontos nos testes | `if (!x) return` transforma o caso em no-op silencioso quando o seed não tem o dado (`invoices.module.test.ts:44,60,79`; `clients.module.test.ts:38,51,86`; `chips.facets.integration.test.ts` ×7) | Em banco magro, o teste passa sem verificar nada | Trocar por `expect(x).toBeDefined()` ou `test.skipIf` explícito |
| 18 | **MÉDIO** | `.env.docker.example` | 20 variáveis atrás do `docker-compose.yml`, incluindo as 8 `WORKER_*` e `DB_PROVIDER` | Já causou o `d223f56` ("o compose nao entregava as chaves do agendador"). Quem sobe do molde recebe workers em default silencioso | Sincronizar com o compose; considerar um teste que compare as duas listas |
| 19 | **MÉDIO** | `docs/12-LIMPEZA-CADASTROS.md:35,63,66` | Manda `docker compose exec api node tools/limpar-cadastros.mjs`; o `backend-node/Dockerfile:41-43` copia só `dist`, `.prisma` e `prisma` — **`tools/` não existe na imagem** | Comando de limpeza de dados documentado que falha com "Cannot find module" | Copiar `tools/` na imagem, ou documentar via `docker run` com bind-mount |
| 20 | **MÉDIO** | `CLAUDE.md:296-610` | 51% do arquivo é o único changelog detalhado do projeto (v1.0→v6.2), dentro de um arquivo de instruções de IA — e parado em 09/05/2026 | Um dev humano não encontra o histórico; e o que encontra tem 3 meses de buraco | Extrair para `CHANGELOG.md`, mesclando com `FEATURES.md:429-443` e com o que está em `memory/arquivo/SESSAO-ate-2026-09-16.md` |
| 21 | **MÉDIO** | 6 fontes de versão | `V6.2` / `v6.3.0` / `6.0.0-node` / `5.5.4` / `0.1.0` / `0.0.0`. Sem tags git | Ninguém consegue responder "o que está em produção?" | Eleger `backend-node/package.json` como fonte, propagar para `/api/health` e criar tags |
| 22 | **MÉDIO** | `docs/dashboard-design-brief.md` | 263 linhas descrevendo o dashboard do **CentralMax** (Atendimentos, Prestadores, Beneficiários), em `docs/`, sem aviso | Quem abrir conclui que é o dashboard do RASTOR e implementa a tela errada. **Já era conhecido** (`arquitetura-rastor.json`, `memory/arquivo/SESSAO-ate-2026-09-16.md:209`) e não foi tratado | Mover para `docs/referencias/` com cabeçalho de 2 linhas, ou remover |
| 23 | **MÉDIO** | `deploy/INSTRUCOES_DEPLOY.md` | Documenta deploy **Laravel** (artisan, composer, vendor) — stack descartada em 06/03/2026 | Quem seguir procura `composer install` num projeto que nunca teve Composer | Remover |
| 24 | **BAIXO** | `git log` | Histórico de 2 dias; `57a2047` achatou 550 arquivos / 108k linhas. Os 11 docs citam o commit `8ab369d`, que não existe neste repo | `git blame` e `git bisect` inúteis antes de 18/08. A âncora de rastreabilidade da documentação inteira aponta para o vazio | Não há como recuperar. Substituir o "Commit 8ab369d" dos cabeçalhos por uma data, para não prometer rastreabilidade que não existe |
| 25 | **BAIXO** | `tools/package.json` | `sharp@^0.34.5` no manifesto; `sharp <0.35.0` carrega 4 CVEs do libvips. `node_modules` ausente | Quem rodar `npm install` hoje instala software vulnerável | Corrigir para `^0.35.3` **antes** de instalar |
| 26 | **BAIXO** | `frontend/bloco.tmp`, `setup_local.sql`, `setup_admin.sql`, `deploy/build_zip.ps1`, `public/test.php` | Versionados, referenciados por ninguém. Os dois `.sql` gravam hashes `$2y$` que `deploy.sh:63-69` diz que não validam no Node | Ruído; os `.sql` são armadilha ativa | Remover; acrescentar `*.tmp` ao `.gitignore` |
| 27 | **BAIXO** | `logo/` + `branding/` + `public/` + `site/assets/` | 3,6 MB de arte-fonte e o mesmo PNG em até 5 caminhos (confirmado por hash de blob) | 26% do repositório é o logo | Manter uma fonte só; derivar o resto no build |
| 28 | **BAIXO** | `docs/` | Dois arquivos com o número 11 (`11-MODULOS.md`, `11-DEPLOY-AUDITORIA-2026-08.md`) | Ordenação ambígua no índice | Renumerar ou mover o runbook para `docs/historico/` |
| 29 | **BAIXO** | `frontend/README.md` | Template padrão do Vite, em inglês | Zero conteúdo do projeto | Remover ou reescrever |
| 30 | **BAIXO** | `.gitignore` (raiz) | Boilerplate de Laravel: ainda ignora `/vendor`, `/storage/pail`, `Homestead.yaml`, `.phpunit.cache` | Ruído; sugere um framework que não existe | Limpar; acrescentar `*.tmp` e `.env.*.local` |
| 31 | **MELHORIA** | `.github/workflows/ci.yml:126` | O job `frontend` roda só `npm run build`; o script `npm run lint` existe e não é executado | ESLint configurado e ocioso | Acrescentar o passo |
| 32 | **MELHORIA** | repositório | Sem `LICENSE`, `CONTRIBUTING.md`, `CODEOWNERS`, template de PR, `.nvmrc`, `.editorconfig`. Convenção de commit não documentada em lugar nenhum | O padrão excelente dos últimos 14 commits vive só na cabeça de quem os escreveu | Criar `CONTRIBUTING.md` de 20 linhas com a convenção, o fluxo de branch e o comando de teste |
| 33 | **MELHORIA** | `docs/05-API-ENDPOINTS.md` | 531 linhas mantidas à mão; 76 rotas ausentes; ~40 refs de linha deslocadas | Diverge por construção | Gerar do código (script no estilo de `tools/map-modules.mjs`) e rodar no CI |
| 34 | **MELHORIA** | `docs/` inteiro | A prática de citar `arquivo:linha` faz cada refatoração invalidar o documento em silêncio (19 de 21 refs erradas em `11-MODULOS.md`) | Documentação envelhece sem ninguém perceber | Citar `arquivo` + **nome do símbolo**, que sobrevive a refatoração |
| 35 | **MELHORIA** | infraestrutura | Não há ambiente de homologação | Toda mudança vai do laptop para produção | Um segundo `docker compose` com outro `.env` já resolveria a maior parte |

---

## O teste do desenvolvedor novo

Um dev experiente clona o repositório hoje. Em ordem, onde ele trava:

**1. Abre o repositório no GitHub. Não há `README.md`.**
Vê 582 arquivos e 15 pastas sem nenhum texto de apresentação. Não sabe o que o projeto é, qual pasta é a que roda, nem por onde começar.
→ *Pergunta:* "Onde eu começo?"

**2. Chuta `docs/README.md`. É um índice com 9 links mortos.**
Clica em `02-BACKEND-NODE.md` — 404. Em `03-BANCO-DE-DADOS.md` — 404. Sete dos nove. Conclui, razoavelmente, que a documentação foi apagada.
→ *Pergunta:* "A documentação existe?"

**3. Não descobre sozinho que existe `docs/ONBOARDING-DEV.md`.**
É o melhor documento para ele, e **nenhum índice o cita** — nem `docs/README.md`, nem `documentacao-tecnica.md`. Só chega lá listando a pasta manualmente.
→ *Pergunta:* "Tem um guia de onboarding?"

**4. Acha o `ONBOARDING-DEV.md`. O primeiro comando falha.**
`:11` manda `git clone https://github.com/s5willianmax-design/rastor-v1.git`. Não é este repositório. `:12` diz que a branch é `master`; é `main`. As nove referências a repo em todos os `.md` apontam para o mesmo lugar errado.
→ *Pergunta:* "Qual é o repositório?"

**5. Tenta a receita do `FEATURES.md:24`. Ela não menciona banco nenhum.**
`cd backend-node && npm install && npm run dev`. O processo morre no boot: `src/config/env.ts:10-13` exige `APP_KEY` e lança exceção sem ela. Não há `.env`, e a receita não manda criar um.
→ *Pergunta:* "Por que não sobe?"

**6. Volta ao `ONBOARDING-DEV.md:39-52`, que é correto, e o banco sobe.**
`prisma generate` → `db push` → `seed-base` → `seed-demo` → `npm test`. **Funciona.** O documento diz "331 testes"; passam 647. Ele estranha, mas segue.
Ninguém lhe disse que existe `.github/workflows/ci.yml` fazendo exatamente isso a cada push — nenhum documento cita o CI.

**7. Quer rodar o painel. Roda. Quer buildar. O build "some".**
`npm run build` no `frontend/` não cria `frontend/dist`. `vite.config.js:74` aponta `outDir: '../public'` — o build sobrescreve a pasta `public/` da **raiz**, que está versionada. Ele vê 950 KB de JS minificado aparecerem no `git status` e supõe que quebrou alguma coisa.
→ *Pergunta:* "Eu deveria commitar isso? É engano?"
**Resposta que ninguém escreveu:** sim, deve — o deploy é `git archive` e o nginx serve `./public`. É decisão consciente, registrada em lugar nenhum.

**8. Vai ver como se publica. Encontra três respostas e nenhuma serve.**
- `deploy/INSTRUCOES_DEPLOY.md` fala de Laravel, artisan e composer — stack morta desde março.
- `deploy/README_DEPLOY.txt` fala de upload de ZIP no cPanel — e vaza um token de produção.
- `deploy/vps/RUNBOOK.md` é bom, mas descreve **instalação em servidor novo**, e manda clonar o repo errado.

O deploy de rotina que a equipe realmente usa (`git archive HEAD | ssh ... && docker compose up -d --build api`) está documentado **só em `CLAUDE.md:43` e `memory/vps_acesso.md:86`** — um arquivo de instrução de IA e um diário de sessão.
→ *Pergunta:* "Como eu publico uma alteração?"

**9. Tenta acessar o servidor. Três IPs, dois errados.**
`ONBOARDING-DEV.md:111` dá `179.127.20.109:4000`; `FEATURES.md:40` dá `161.97.163.168`; só `memory/vps_acesso.md:16` tem o certo (`169.58.49.81`, porta 22).
→ *Pergunta:* "Qual é o servidor?"

**10. Pega a primeira tarefa e tenta entender o código.**
`git blame` no arquivo devolve `57a2047 cloning project rastor-v1` — 550 arquivos, 108 mil linhas, 18/08. Todo o histórico de março a agosto está achatado ali. Abre a documentação para compensar e lê, com confiança:
- que a fila de WhatsApp "não tem consumidor" (tem, roda ligado por padrão),
- que o login "não tem rate limit" (tem, com teste),
- que "não há biblioteca de mapa" (há leaflet, com tela usando).

E `docs/11-MODULOS.md:9` ainda chama de "pendência crítica número 1" um worker implementado anteontem.
→ *Pergunta:* "Em que eu posso confiar — no código ou na doc?"
(A resposta certa está escrita, em `ONBOARDING-DEV.md:75`: *"Se a doc divergir do código, o código vence."* Ele só não sabia que precisaria dela em cinco lugares no primeiro dia.)

**11. Abre `docs/dashboard-design-brief.md` para mexer no dashboard.**
Lê 263 linhas sobre "Atendimentos", "Prestadores" e "Beneficiários", de um "Sistema de Gestão 24 Horas". Nada disso existe no RASTOR — é o briefing do CentralMax, outro sistema.
→ *Pergunta:* "Isso é o nosso dashboard?"

**12. Quer saber o que mudou na última versão.**
Não há `CHANGELOG.md`. Não há tags. O `/api/health` diz `6.0.0-node`, o `FEATURES.md` diz `v6.3.0`, o `package.json` diz `0.1.0`, o PHP diz `5.5.4`. O único changelog detalhado está nas linhas 296-610 de `CLAUDE.md` — e para em 09/05, três meses atrás.
→ *Pergunta:* "Qual versão está em produção?"

---

### O que ele teria que perguntar, consolidado

1. Onde começo? (não há README)
2. Qual é a URL do repositório? (todas as documentadas estão erradas)
3. A documentação existe? (o índice tem 9 links mortos)
4. Qual receita de instalação é a válida? (há três, duas quebradas)
5. Devo commitar o bundle do frontend? (sim, e ninguém explicou por quê)
6. Como publico uma alteração? (só está em arquivo de IA)
7. Qual é o IP do servidor? (há três)
8. Em que eu confio quando a doc contradiz o código? (em cinco pontos no primeiro dia)
9. Qual versão está no ar? (seis respostas)
10. `docs/dashboard-design-brief.md` é nosso? (não é)

**Nenhuma dessas perguntas é sobre o código.** O backend Node é bom, os testes são bons, o CI é bom, os comentários de decisão no `docker-compose.yml` e no `.env.example` são exemplares. O que falta é a camada de 200 linhas que liga tudo isso a uma pessoa que chega — e ela está quase toda pronta, espalhada em `documentacao-tecnica.md`, `ONBOARDING-DEV.md` e `ci.yml`. Falta juntar, corrigir dez fatos e colocar na porta de entrada.
