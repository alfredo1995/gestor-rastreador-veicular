# RASTOR V6.8 - ERP SaaS Multi-Tenant para Rastreamento Veicular

> **Estado conferido contra o codigo em 16/09/2026** (secoes de estado atual,
> do topo ate "Convencoes de Codigo"). O "Historico de Versoes" abaixo e
> registro do que foi dito em cada entrega e NAO foi reescrito — quando ele
> discordar das secoes de cima, valem as de cima. Inventario exaustivo (374
> endpoints, 81 tabelas, integracoes, jobs, infra): `docs/arquitetura/arquitetura-rastor.json`.
> Relatorio da conferencia: `docs/VALIDACAO-DOCUMENTACAO-2026-09-16.md`.
>
> **Codigo x producao:** as secoes abaixo descrevem o CODIGO da pasta de
> trabalho, que pode estar a frente do que esta no ar. **Antes de afirmar que
> algo "ja esta no ar", confira `codigo.commit` em
> `https://painel.rastor.com.br/api/health`** e compare com o `git log` — hash
> anotado aqui envelhece no deploy seguinte, e este paragrafo mesmo passou um
> dia inteiro dizendo que producao seguia no `349b3ad` depois que ela ja tinha
> avancado. O health nao envelhece. Em 17/09/2026 ele confirmou EM PRODUCAO as
> correcoes de 16/09 (webhook do bot por empresa com token, token nos eventos
> `INVOICE_*` do Asaas, isolamento multi-tenant, backup externo cifrado) e as
> da Efi de 17/09 (QR Code do PIX em SVG, baixa pelo aviso de pagamento).
> Relatorios: `docs/REVISAO-ALTERACOES-2026-09-16.md`,
> `docs/SEGURANCA-MULTITENANT-2026-09-16.md`.

## O que e este sistema

**O RASTOR e o ERP que faz uma empresa de rastreamento veicular funcionar como
negocio — clientes, contratos, faturas, instalacoes, estoque de rastreadores e
chips —, enquanto a plataforma de rastreamento (TrackMax/Traccar) apenas diz
onde o veiculo esta.**

Essa distincao e a coisa mais importante deste arquivo, e confundir os dois
lados ja produziu defeito real:

| A plataforma (TrackMax/Traccar) sabe | O RASTOR sabe |
|---|---|
| onde o veiculo esta agora | de quem e o veiculo |
| qual IMEI reportou posicao | se o cliente pagou, e qual o plano |
| historico de rota | quem instalou, quando, e com qual chip |
| — | quando o contrato vence e quanto de comissao gerou |

A plataforma e a **fonte da verdade do dispositivo**; o RASTOR e a fonte da
verdade do **negocio**. Por isso `sync-cadastros` sobrescreve cadastro com o
que a plataforma informa, e por isso `device_assignments` (o vinculo
rastreador→veiculo) e problema do RASTOR: a plataforma nunca soube dele.

### O que o sistema cobre

- **CRM** — clientes, funil, indicacoes, historico, contratos com assinatura
- **Operacao** — ordens de servico, instaladores, agenda, montagem de veiculo
- **Estoque tecnico** — rastreadores, chips, operadoras, APNs, pacotes de dados
- **Financeiro** — faturas, regua de cobranca, contas a pagar, fluxo de caixa,
  comissoes, Asaas
- **Rastreamento** — sincronizacao de cadastros e posicoes, geocercas, historico
- **Comunicacao** — WhatsApp, SMS, e-mail, NPS, portal do cliente

### Onde esta hoje

Producao em **painel.rastor.com.br**, com tres empresas (dado de producao,
conferido em 18/09/2026 — nao verificavel no codigo; contagens envelhecem):

| Tenant | Empresa | Ambiente | Escala |
|---|---|---|---|
| 1 | RASTOR Demo | sandbox | vazia — serve de sandbox |
| 2 | COMERCIAL J PERES / **APOLLOSAT** | producao | **114 clientes, 413 veiculos, 0 faturas** (medido 29/09/2026) |
| 61 | REST LTDA | producao | vazia |
| 63 | EMPRESA TESTE TECNICO LTDA | producao | 2 clientes, 2 veiculos, 2 OS, 3 leads, 3 planos (montado em 23/09) |
| 64 | ROTEIRO TESTE RASTREAMENTO LTDA | producao | do roteiro de usabilidade (24/09) |
| 65 | **DRIVE RASTREAMENTO** | producao | vazia — a primeira com DOMINIO PROPRIO (`rastor.driverastreamento.com.br`), modo manual |
| 66 | **TESTE GERAL** | producao | a empresa de TESTE COMPLETA (25/09): seis logins, um por perfil, e dado para cada um exercitar. Modo manual, regua DESLIGADA |

A **63 e a empresa onde o CELULAR e exercitado** (criada 22/09/2026,
`ambiente: producao` — entao os scripts de simulacao a RECUSAM, de proposito).
Ela tem quatro logins: admin, instalador, vendedor, e nada ali pertence a
ninguem real.

- **Tecnico:** um ponto de instalacao, dois veiculos com rastreador e chip
  montados pela GESTAO, e duas ordens (instalacao e manutencao) atribuidas a
  ele — para abrir a OS no celular e conferir IMEI/ICCID contra o aparelho.
- **Vendedor:** cadastro em `sellers` ligado ao login por `user_id` (sem esse
  vinculo, Minhas Comissoes so sabe dizer que ele nao tem cadastro), tres
  planos como tabela de precos, e tres leads em estagios diferentes (novo,
  proposta, negociacao). Comissao lancada ainda e zero: ela nasce na ATIVACAO
  da placa, depois da OS concluida.

Ver `memory/ESTADO-ATUAL.md`.

**O que mudou em 18/09/2026, e por que a tabela encolheu:** as empresas 3
(Rastreia Sul), 4 (Guardiao), 5 (Frota Segura) e 62 (Alfredo Tester) foram
APAGADAS a pedido do dono, com tudo que pertencia a elas — clientes, veiculos,
30 faturas, 2 pagamentos e as ordens de servico. Backup imediatamente antes:
`rastor-pg-20260918-083915.sql.gz`, com copia cifrada fora da VPS.

Some com elas o que essas empresas provavam: as tres primeiras eram a unica
prova pratica de que os indices unicos sao POR EMPRESA (a placa `AFC2J64`
existia em duas ao mesmo tempo, e isso era correto — ver v6.8.20), e a 62 era
onde Cora e Efi foram homologadas, com as unicas cobrancas reais do sistema.
Quem precisar exercitar onboarding de novo usa
`backend-node/scripts/criar-empresas-de-teste.mjs`.

A empresa 2 aparecia aqui como "vazia hoje (0 clientes, 0 veiculos)" desde
18/09. **Nao era verdade, e isto mostra por que o aviso abaixo existe:** medido
no banco em 29/09/2026, ela tem **114 clientes e 413 veiculos**, com 411
posicoes sincronizadas e 60 veiculos de ignicao ligada no momento da medicao.
O que ela nao tem e FATURA (zero) — a cobranca segue desligada para ela. **Confira antes de concluir qualquer coisa
a partir de numeros deste arquivo** — a conferencia leva um comando
(`SELECT COUNT(*) ... GROUP BY tenant_id`) e ja evitou conclusao errada antes.

**Confira em qual empresa a sessao esta antes de julgar qualquer tela.** Isso ja
custou uma conclusao errada: a tela de Integracoes mostrando "manual" estava
CERTA — o login era o da RASTOR Demo, que e manual mesmo.

### Repositorio irmao

`alfredo1995/rastor-vigia-externo` (privado) — vigilancia externa do painel,
a cada 30 min, no GitHub Actions (outro repositorio: nao verificavel a partir
deste codigo). Existe porque os dois vigias deste
repositorio rodam DENTRO da VPS: se ela cair, caem junto e o silencio parece
saude. Ver `memory/ESTADO-ATUAL.md`.

### O habito que sustenta o codigo

Cada verificacao do vigia, cada indice e cada decisao estranha carrega no
codigo **o defeito real que a originou**. Nao e enfeite: e o que permite
entender em minutos algo que levaria horas, e o que impede alguem "limpar" uma
protecao sem saber o que ela evita.

Ao mexer aqui, mantenha o habito — escreva o porque, e de preferencia o
prejuizo concreto que a linha esta impedindo.

## Stack Tecnologica

**Backend Node (`backend-node/`, em producao desde 2026-05-08):**
- Node >=22.19 + TypeScript 5.7 strict (ESM) + Express 5 + Prisma 5.22 + zod
- Auth: JWT HS256 (`jose`) + bcrypt cost 12 (compat com PHP) + 2FA TOTP opcional (`/api/auth/2fa`)
- Crypto: AES-256-CBC (compat bit-a-bit com PHP via prefixo `ENC:`) para `.env` e credenciais de integracao
- HTTP Client: undici (`services/http-client.ts`, sempre `Accept: application/json`, trava de destino interno em `services/destino-permitido.ts`)
- Logs: pino/pino-http; erros opcionais no Sentry (`SENTRY_DSN`, vazio = inerte)
- Testing: Vitest 4 contra banco real (CI: PostgreSQL 16)
- `GET /api/health` devolve `version: '6.0.0-node'` FIXO; a versao real sai de `codigo.commit` (arquivo `backend-node/COMMIT`, preenchido pelo `git archive`)

**Backend PHP (legado, NAO esta mais em producao):**
- PHP 8.1.33 puro (sem framework, sem Composer). Codigo em `api/` (41 controllers, 16 models).
- **Nada ali roda.** Conferido em 21/08/2026: `index.php` no cPanel devolve
  404, a pasta tem UM commit em toda a historia (a copia inicial) e nenhum
  arquivo do Node ou do frontend a executa. O nginx do container nega `*.php`.
- **Fica no repositorio de proposito**, como especificacao executavel: os
  comentarios de `core/crypto.ts`, `core/jwt.ts` e `dashboard.service.ts`
  apontam para ele, e em 21/08 ainda havia dado `ENC:` em producao cifrado
  pelo esquema definido la. Ver `api/LEIA-ME.md` para as condicoes de apagar.
- O WAF do `.htaccess` e o scanner `Core\Security::scanRequest` do PHP **nao
  foram portados** para o Node: hoje so ha rate limit por rota (tabela
  `rate_limits`, fail-open se o banco falhar).

**Frontend Web (`frontend/`, build em `public/`):**
- React 19 + Vite 7 + react-router 7 + axios + leaflet, em JSX (sem TypeScript, sem lib de UI)
- Design Cupertino (iOS) proprio em `src/styles/cupertino.css` (~2.700 linhas, claro/escuro)
- baseURL `/api`, BrowserRouter sem basename, `vite.config.js` com `base: '/'`
- 63 paginas em `src/pages/`, 69 rotas em `App.jsx` (7 publicas em `/portal/*` + `/login`).
  Conferido em 18/09/2026 — a contagem anterior dizia 69 rotas quando havia 70
- Controle de acesso por perfil e so no BACKEND. O menu esconde por perfil para
  DOIS perfis (desde 22/09/2026): instalador (Minhas Ordens, Agenda, Notificacoes,
  Minha Conta — login cai em `/service-orders`) e vendedor (Funil, Clientes,
  Tabela de Precos, Indicacoes, Minhas Comissoes, Notificacoes, Minha Conta —
  login cai em `/leads`). `Sidebar.jsx` separa tambem super_admin e modo manual.
  Os demais perfis (financeiro, supervisor, suporte) veem itens que respondem 403.
  **O menu encurtado nao e a protecao** — ela e o 403: medido em producao em
  23/09/2026, o instalador alcanca `service-orders`, `agenda` e `notifications`,
  e leva 403 em clients, vehicles, devices, chips, invoices, plans, users,
  installation-points, sellers, expenses, cashflow, contracts, leads e
  `vehicle-assembly` (GET e POST — quem monta o conjunto e a gestao)
- **PWA sem offline:** `public/manifest.json` + icones continuam (instalavel), mas
  `public/sw.js` e um KILL SWITCH que se desregistra e apaga caches, e
  `main.jsx` desregistra qualquer service worker a cada carga (desde 09/05/2026)
- Mobile-ready: drawer com overlay+blur, touch targets >=44pt, tabelas scroll horizontal sticky, modais sheet fullscreen

**Mobile App (`mobile/`, React Native — NAO publicado nas lojas):**
- Expo SDK 54 + RN 0.81 + TypeScript 5.9
- React Navigation Drawer + native-stack + AsyncStorage + axios
- Mesma API (`https://painel.rastor.com.br/api`, em `app.json > extra.apiBaseUrl`) e JWT do web
- Bundle id / package `com.trackmax.rastor`, versao 1.0.0
- Telas: 6 proprias em `mobile/src/screens/` (Login, Dashboard, Reports, Fechamentos,
  InstallerHome, InstallerOSDetail), 25 listagens `<ListScreen>` em `screens/listings.tsx`
  e 10 placeholders em `screens/placeholders.tsx`
- Defasado em relacao ao web (mapa de 16/09/2026: faltam ~20 modulos, sem refresh de token);
  publicacao adiada — ver `mobile/PUBLICACAO.md`
- **Como adicionar nova tela:** ver `memory/mobile_padrao_porte.md`

**Site institucional (`site/`):** HTML estatico + `enviar-lead.php`, em
hospedagem cPanel separada (rastor.com.br). Ver `site/README.md`.

**Banco e infra:**
- **PostgreSQL 16 e o UNICO banco desde 28/09/2026** (container `rastor-pg`),
  producao desde 19/08/2026. O **MariaDB legado foi REMOVIDO em 28/09** (container
  `rastor-db`, volume `mariadb_data` e `docker/mariadb/` apagados da VPS): ele
  sobrevivia como "plano de volta" e era uma armadilha — um `.env` sem
  `DB_PROVIDER` (default antigo `mysql`) subia a API no MariaDB VAZIO em silencio,
  com o sintoma de "um update perdeu os acessos". Agora `DB_PROVIDER` tem default
  `postgres` no `config/env.ts` e no `docker-compose.yml`, e **`DB_PROVIDER=mysql`
  e RECUSADO no boot** (`env.ts` superRefine). O vigia (`banco_ativo_sem_usuarios`,
  critico) alarma se a API acabar num banco de producao sem usuarios. Ver
  [[rastor-deploy-nao-perde-acessos]].
- **Resquicio a limpar:** `prisma/schema.prisma` (dialeto MySQL) ainda existe e o
  `@prisma/client` gerado dele e a BASE DE TIPOS de ~43 arquivos; o cliente real
  em runtime e o gerado de `prisma/schema.postgres.prisma`. Os dois schemas sao
  mantidos a mao em paralelo (81 models cada) — mudanca de estrutura vai nos DOIS
  ate a excisao do type-base MySQL (planejada). Sem `prisma migrate`: estrutura
  por `prisma db push` + deltas SQL em `prisma/sql/` aplicados por
  `prisma/migrar.mjs` (`npm run db:migrar`, controle em `schema_migrations`,
  lista oficial em `prisma/sql/.manifesto`).
- Docker Compose com **3 containers**: `rastor-pg` + `rastor-api` + `rastor-web` (nginx:alpine)
- VPS Ubuntu 24.04 `169.58.49.81` (`tec.trackmax.com.br`), compartilhada com os
  sistemas PHP TrackMax/TAGMAX do host. A VPS antiga `161.97.163.168` nao e mais usada.
- Nginx do host faz SSL (Let's Encrypt) e proxy 443 -> `127.0.0.1:8080` do `rastor-web`,
  que serve `public/` e faz proxy `/api/` -> `api:3000`
- Sem Redis/filas externas: filas sao tabelas (`whatsapp_queue`, `sms_queue`, `fila_de_sincronizacao`)

**Jobs (agendador dentro do processo da API, `src/workers/agendador.ts`, sem lock
distribuido — nao escalar a API para 2+ replicas):**

| job | variavel | default no codigo | producao (lido do agendador em 18/09/2026, nao verificavel no codigo) |
|---|---|---|---|
| fila-whatsapp | `WORKER_FILA_WHATSAPP` | ligado, 30s | **ligado** |
| sync-posicoes | `WORKER_SYNC_POSICOES` | ligado, 120s | **ligado** |
| sync-eventos | `WORKER_SYNC_EVENTOS` | ligado, 900s | **ligado** |
| fila-plataforma | `WORKER_FILA_PLATAFORMA` | ligado, 120s | **ligado** |
| vigia (checagens de invariantes -> Telegram + e-mail) | `WORKER_VIGIA` | ligado, 600s | **ligado** |
| sync-cadastros | `WORKER_SYNC_CADASTROS` | desligado, 04:00 | desligado (o unico que SOBRESCREVE cadastro) |
| conferir-cobrancas | `WORKER_CONFERIR_COBRANCAS` | ligado, 07:00 | **ligado** |
| emitir-cobrancas | `FATURAS_EMITEM_COBRANCA` | desligado, 07:30 | **ligado** |
| ipca (IBGE) | `WORKER_IPCA` | ligado, 08:00 | **ligado** |
| regua-cobranca | `WORKER_REGUA_COBRANCA` | desligado, 09:00 | **ligado** |
| faturas-recorrentes | `WORKER_FATURAS_RECORRENTES` | desligado, 06:00 | **ligado** |
| retencao-de-dados | `WORKER_RETENCAO` | ligado, 03:00 | **ligado** |

**Em 18/09/2026 a automacao foi LIGADA em producao**, para que a primeira
empresa cadastrada funcione sozinha: faturas recorrentes, emissao de cobranca,
regua, e sincronizacao de posicoes e eventos. So `sync-cadastros` ficou de
fora, por ser o unico que escreve por cima do cadastro do RASTOR. Conferido no
log do agendador (`job registrado`, campo `ligado`), e nao no `.env`: o Compose
injeta variavel por variavel, entao `.env` mudado sem **recriar** a api nao
chega ao processo. Copia do `.env` anterior: `/opt/rastor/.env.antes-workers-18-09`.

Cron do HOST (`scripts/cron.d-rastor` -> `/etc/cron.d/rastor`, instalado a mao):
backup `15 3 * * *`, teste de restauracao `40 3 * * 0`, `vigia.sh` a cada 5 min.
**Roda no relogio do host** (hoje CEST): `CRON_TZ` nao e suportado pelo cron do
Ubuntu e nunca funcionou.

**Integracoes externas** (credenciais por empresa em `tenant_integrations`, cifradas `ENC:`):
Traccar/TrackMax (rastreamento), Asaas (cobranca + NFS-e), Efi, Cora, Banco Inter,
Mercado Pago, PayTrackMax (webhook legado), CaptureServices (NFS-e SOAP), ZapMax
Brasil e WPPConnect (WhatsApp; `wppconnect` e o padrao quando a integracao nao indica), SMS TrackMax, SMTP por empresa, wdapi2 (placas,
`PLATE_API_TOKEN`), IBGE SIDRA (IPCA), Telegram e SMTP da operacao (vigia), Sentry.
Detalhe em `docs/08-INTEGRACOES.md` e no JSON de arquitetura.

## Deploy producao

- **URL:** https://painel.rastor.com.br
- **Passo a passo oficial:** `deploy/vps/RUNBOOK.md` (instalar, atualizar, backup,
  restauracao, rollback, migrar de servidor)
- **Detalhes operacionais:** ver `memory/vps_acesso.md` (servidor ATUAL) e
  `memory/deploy_vps_2026_05_08.md` (historico do primeiro deploy, na VPS antiga)
- **Dominio proprio por empresa (desde 24/09/2026):** `tenants.dns_rastor` faz os
  links que vao ao CLIENTE FINAL sairem no dominio dela (`core/dominio-do-tenant.ts`);
  webhooks continuam em `APP_URL`, de proposito. O campo so muda o TEXTO do link —
  DNS e certificado sao trabalho de servidor: `RUNBOOK.md` secao 8.1. O dominio
  **nao** autentica ninguem: a empresa sai do JWT, nunca do `Host`.
  A MARCA tambem sai do dominio: `GET /api/marca` (publica) entrega nome, logo e
  `icone_url` para a aba e o manifesto do PWA, antes de existir login. Primeiro
  dominio de cliente no ar: `rastor.driverastreamento.com.br` (empresa 65).
- **Codigo nao chega por git pull:** `git archive HEAD | ssh rastor-tec "tar -x -C /opt/rastor"`,
  depois `./deploy/vps/deploy.sh` no servidor (compose up --build, `prisma db push`, deltas,
  seed base) ou so `docker compose up -d --build api` — o container roda o codigo da imagem.
  `tar -x` nao apaga arquivo removido do repositorio; o `deploy.sh` so faxina
  deltas SQL fora do manifesto e bundles antigos de `public/assets`.
- **Frontend:** `public/` (build do Vite) e versionado e montado read-only no
  `rastor-web` — entra no ar ao extrair, sem rebuild.
- **Stack viva em:** `/opt/rastor` na VPS
- **Subir:** `cd /opt/rastor && docker compose up -d`
- **Logs:** `docker compose logs -f api`
- **Backup:** `scripts/backup-banco.sh` (dump em `/opt/rastor/backups`, 14 dias).
  Copia fora da VPS so cifrada com GPG: `BACKUP_REMOTO_CIFRADO` + `BACKUP_CHAVE_ARQUIVO`;
  a variavel antiga `BACKUP_REMOTO` (dump em claro) agora e recusada.
- **CI:** `.github/workflows/ci.yml` (backend em Postgres: tsc, lint, Vitest;
  frontend: build; mobile: tsc; npm audit). Nao ha deploy automatico.

## Estrutura do Projeto
```
rastor-v1/
├── backend-node/                      # API em producao (Node + TS + Express + Prisma)
│   ├── src/
│   │   ├── server.ts                  # Boot: Sentry, banco, agendador, listen :3000
│   │   ├── app.ts                     # Monta os ~58 routers sob /api (publicos antes do auth)
│   │   ├── config/                    # env.ts (zod), database.ts (escolhe client por DB_PROVIDER), dialeto.ts + testes-guarda do repo
│   │   ├── core/                      # jwt, crypto (ENC:), response, security (rate limit), totp, senha, documento...
│   │   ├── middleware/                # auth, tenant, profile, error, public-rate-limit, trilha-de-auditoria, motivo-da-acao
│   │   ├── modules/<modulo>/          # <modulo>.routes.ts + controller/service + testes (58 modulos)
│   │   ├── services/                  # http-client, billing/{asaas,efi,cora,inter,mercadopago}, fiscal, whatsapp, sms, email, tracking
│   │   ├── workers/                   # agendador + jobs (ver tabela acima) + checagens do vigia
│   │   └── observabilidade/           # sentry, telegram, email de alerta, atos_do_sistema
│   ├── prisma/                        # schema.postgres.prisma (producao) + schema.prisma (type-base MySQL legado), sql/ (deltas), migrar.mjs, seeds, dicionario-de-dados.mjs
│   ├── scripts/                       # criar-empresas-de-teste, aceites, simulacoes (so contra sandbox)
│   ├── tools/                         # migrar-dados-para-postgres, loadtest, analyze-code...
│   ├── COMMIT                         # $Format$ preenchido pelo git archive (versao no /api/health)
│   └── Dockerfile                     # node:22-alpine multi-stage, usuario nao-root
├── frontend/                          # React 19 + Vite 7 (build -> ../public)
│   └── src/
│       ├── main.jsx                   # BrowserRouter + AuthProvider; desregistra service workers
│       ├── App.jsx                    # 69 rotas + PrivateRoute + SmartDashboard
│       ├── styles/cupertino.css       # Design system iOS
│       ├── services/api.js            # Axios /api + Bearer + refresh single-flight + carregarTodos()
│       ├── contexts/AuthContext.jsx   # login, login/2fa, logout (localStorage rastor_token/rastor_user)
│       ├── hooks/useCrud.js
│       ├── components/                # Layout, Sidebar, Topbar, CrudPage, GatewayDeCobranca, GerarContrato, MapaDispositivos...
│       └── pages/                     # 64 paginas
├── public/                            # Build do Vite (versionado) + manifest.json + sw.js (kill switch) + icones
├── mobile/                            # Expo + React Native (nao publicado)
├── site/                              # Site institucional rastor.com.br (cPanel separado)
├── api/                               # Backend PHP LEGADO — nao roda; referencia de crypto/JWT (ver api/LEIA-ME.md)
├── docker/                            # nginx/conf.d (rastor.conf + snippets/seguranca.conf)  [mariadb/init removido em 28/09/2026]
├── docker-compose.yml                 # rastor-pg, rastor-api, rastor-web (rastor-db/MariaDB removido em 28/09/2026)
├── deploy/vps/                        # bootstrap.sh, deploy.sh, gen-secrets.sh, RUNBOOK.md, modelos nginx/sshd
├── deploy/                            # (legado) build_zip.ps1 + ZIPs do cPanel, nao versionados
├── scripts/                           # scripts do HOST: backup-banco, testar-restauracao, vigia.sh, cron.d, logrotate.d
├── docs/                              # documentacao (arquitetura/ = mapa verificado; DICIONARIO-DE-DADOS.md gerado)
├── memory/                            # notas operacionais e de decisao (datadas)
├── .github/                           # workflows/ci.yml + dependabot.yml
└── .htaccess                          # HISTORICO — nginx nao le .htaccess. Ver o topo do arquivo.
```

## API Endpoints (376 endpoints em 58 modulos)

Tudo sob `/api`. A lista completa (metodo, caminho, perfis) esta em
`docs/arquitetura/arquitetura-rastor.json` (`api.modulos`) — gerada do codigo em
16/09/2026 com 373 endpoints, antes de `POST /api/bot/webhook/:tenantId` existir.
A fonte da verdade e `backend-node/src/app.ts` + `src/modules/*/*.routes.ts`.
Nao duplique a lista aqui: ela envelhece.

Por tipo de acesso (contagem de 16/09/2026, do mapa; ela envelhece a cada rota nova):
306 por perfil, 31 super_admin, 12 so autenticados, 19 publicos, 6 do portal do cliente.
Desde entao entraram `POST /api/bot/webhook/:tenantId`,
`POST /api/cobrancas/gateway/webhook`, `POST /api/service-orders/:id/reabrir` e
`POST /api/contracts/:id/enviar` (WhatsApp + e-mail do cadastro num botao so;
`/send-whatsapp` continua de pe para a tela antiga — ver
`modules/contracts/entrega-do-contrato.ts`) e
`POST /api/service-orders/:id/transmissao` (o rastreador esta falando? Responde
**200 mesmo quando nao esta**: aparelho mudo e medicao bem-sucedida, nao erro
da chamada. O veredito vem em `status`/`transmitindo`, e `transmitindo` e
`null` — nunca `false` — quando nao deu para medir. Ver
`modules/service-orders/transmissao.ts`).

### Publicas (sem login)
| Metodo | URI | Autenticacao |
|--------|-----|--------------|
| GET | /api/, /api/health | nenhuma (`version` fixa `6.0.0-node`) |
| GET | /api/health/vigia | header `x-vigia-token` = `VIGIA_TOKEN` (sem ele: 404) |
| POST | /api/auth/login, /api/auth/login/2fa, /api/auth/refresh | rate limit por IP/e-mail |
| POST | /api/webhooks/payments | token do webhook por empresa (`asaas-access-token` / `x-webhook-token`); vale para eventos `PAYMENT_*` **e** `INVOICE_*` (NFS-e) do Asaas desde 16/09/2026. `WEBHOOK_PAGAMENTO_SEM_TOKEN=true` aceitaria empresa sem token (default false) |
| POST | /api/webhooks/cobranca/:gateway/:tenantId | Efi, Cora, Inter, Mercado Pago (reconsulta no gateway / HMAC no MP) |
| POST | /api/bot/webhook/:tenantId | token por empresa: `tenant_integrations` tipo `whatsapp`, campo `api_secret`, via header `x-webhook-token` ou `?token=`; sem token cadastrado recusa |
| POST | /api/bot/webhook | **desativado: responde 410** (endereco antigo, sem empresa nem token) |
| GET/POST | /api/contracts/sign/:token (+ `/pdf`), GET /api/contracts/verificar/:impressao | token opaco do link |
| GET/POST | /api/portal/nps/:token, /api/portal/indique/:code, GET /api/portal/fatura/:token | token opaco do link |
| * | /api/portal/{auth,invoices,invoices/:id,invoices/:id/segunda-via,payments,subscription} | `X-Tenant-Token` (hash SHA-256) + `X-Client-Doc` |

### Super Admin (`/api/admin/*` inteiro exige super_admin)
`/admin/stats`, `/admin/tenants` (CRUD + gerar token do portal etc.),
`/admin/platform-plans`, `/admin/empresa/:id`, `/admin/precos`, `/admin/assinaturas`,
`/admin/gateways`, `/admin/observabilidade/workers`, `/admin/bulk-import`.
Tambem `/api/auditoria/*` e `/api/plates/saldo` aceitam super_admin.

### Modulos autenticados (por perfil)
agenda, apns, auditoria, automations, billing (`/billing/asaas`), bot (`/bot/config`),
cashflow, chips, clients, cobrancas, contracts, dashboard, device-models, devices,
dunning (regua), empresa, expenses, fiscal (NFS-e), fornecedores, geofences (API sem tela
desde 18/09/2026 — a cerca e da plataforma; ver `SEM_TELA_AINDA` em `rotas-com-tela.test.ts`),
installation-points, installers, integrations, invoices, leads, migration, notifications,
nps, operadoras, pacotes-mb, payouts (fechamentos), plans, plates, privacidade (LGPD),
reajuste (`/reajustes`, `/indices`), referrals, reports, sellers, service-orders,
settings, sms, support-tickets, sync, tecnologias, tracking, users, vehicle-assembly,
vehicles, whatsapp, e `/auth/me`, `/auth/logout`, `/auth/2fa/*`.

Notas que ja enganaram:
- **Nao existem no Node:** `POST /devices/:id/assign`, `/service-orders/:id/cancel`,
  `/migration/test` e `/migration/read` (os reais sao `test-connection` e `read-tables`).
- `GET /api/bot/config` devolve tambem `webhook_url` (endereco a cadastrar no provedor)
  e `webhook_token_cadastrado` (booleano; o token nunca sai).
- `requireTenant` deixa super_admin passar, mas `requireProfile` nao tem bypass:
  super_admin recebe 403 nas rotas de empresa que nao o listam.
- Paginacao: `per_page` default 20, maximo 1000 (`utils/pagination.ts`; acima disso 422).

## Perfis de Usuario
- `super_admin` - Gestao da plataforma, CRUD tenants (tenant_id=NULL)
- `admin` - Acesso total dentro do tenant
- `financeiro` - Contas a receber/pagar
- `supervisor` - Acompanhamento vendas/instalacoes
- `vendedor` - Cadastro clientes, comissoes (NAO cria nem edita vendedores desde
  16/09/2026: `sellers.routes.ts` exige admin ou supervisor)
- `instalador` - Ordens de servico e agenda de campo
- `suporte` - Tickets de suporte

## Banco de Dados (81 tabelas)

**O mapa completo e `docs/DICIONARIO-DE-DADOS.md`, e ele e GERADO** do schema
Prisma de producao (`node backend-node/prisma/dicionario-de-dados.mjs`, ou
`npm run docs:dicionario`). Ele traz, por coluna, o tipo, se aceita
nulo, o comentario `///` que explica por que a coluna existe, e a
**sensibilidade** — quais nao podem sair num relatorio ou num print.
Numero de colunas: consulte o cabecalho do dicionario (nao repita aqui).

A lista abaixo e um indice por assunto, e envelhece: quando ela discordar do
dicionario, quem esta certo e o dicionario, porque ele nao consegue descrever
tabela que o schema nao tem. Foi assim que `technical_history` ficou aqui da
v3.0 ate 27/08/2026 sem nunca ter existido — e, ate 16/09/2026, tambem
`user_permissions`, `user_sessions`, `client_contacts`, `vehicle_documents`,
`sms_templates`, `billing_providers`, `audit_logs`, `api_logs` e `files`, que
vinham do schema PHP e nao existem no Prisma.

- Schema: `backend-node/prisma/schema.postgres.prisma` (producao) e `schema.prisma` (MariaDB). `api/sql/rastor_v2_schema.sql` e so do PHP legado.
- **Plataforma/Multi-Tenant:** tenants (modo_operacao, api_*), tenant_settings, tenant_parametros, tenant_integrations, platform_plans, catalogo_pacotes, tenant_assinaturas, consumo_eventos
- **Usuarios/Auth:** users (tenant_id nullable), totp_codigos_de_resgate, rate_limits
- **CRM/Vendas:** clients, client_status_history, client_leads, client_notes, sellers, seller_sales, seller_commissions, referrals, nps_responses, payouts
- **Veiculos:** vehicles, plan_vehicle, plate_cache, censo_de_cadastro
- **Dispositivos/Rastreadores:** devices, device_models, device_models_ocultos, device_assignments, chips, fornecedores, operadoras, apns, pacotes_mb, tecnologias
  - O historico de troca de rastreador, chip e veiculo vive em
    `device_assignments`: remover uma montagem e baixa logica
    (`status='removido'` + `data_remocao`), entao a linha antiga fica.
    (`technical_history` **nao existe**.)
- **Rastreamento:** tracking_accounts, tracking_devices, tracking_commands, tracking_events, last_positions, position_history, geofences, geofence_vehicles, fila_de_sincronizacao, sync_marcas
- **Tecnico:** service_orders, service_order_items, service_order_photos, service_order_checklists, installation_points, installers
- **Planos/Reajuste:** plans, indices_economicos, reajustes
- **Financeiro:** invoices, payments, subscriptions, payment_links, expenses, cashflow, dunning_rules, dunning_steps, dunning_executions
- **Fiscal (NFS-e):** fiscal_packages, fiscal_contracts, fiscal_settings, fiscal_notes
- **Contratos:** contract_templates, contracts (assinatura digital)
- **Suporte:** support_tickets, support_messages
- **Mensageria:** notifications, whatsapp_queue, whatsapp_history, sms_queue
- **Auditoria/Operacao:** trilha_de_auditoria, atos_do_sistema, motivos_de_acao, job_runs, schema_migrations, reports

## Deploy e Servidor (legado cPanel — NAO e mais usado)
Ate maio/2026 o sistema rodava em `https://trackmax.com.br/sistemas/rastor/rastor_v1`
(PHP 8.1 LiteSpeed, banco `tracktvo_rastor_v1`, deploy por ZIP no cPanel, migrations
por `/api/migrations.php`). Nada disso esta no ar (conferido 21/08/2026: 404).
O deploy atual esta em "Deploy producao", acima. O nome `tracktvo_rastor_v1`
sobrevivia como nome do banco MariaDB de fallback no `docker-compose.yml` ate o MariaDB ser removido em 28/09/2026.

## Credenciais

**As senhas que estavam escritas aqui NAO VALEM MAIS.** Conferidas contra o banco
em 28/08/2026 comparando o hash bcrypt: as senhas de demo antigas de
`super@` e `admin@` foram trocadas em algum momento, e a documentacao continuou
afirmando as antigas.
Documentacao que promete uma senha errada manda a pessoa bater numa porta fechada
e concluir que o sistema esta quebrado.

| conta | perfil | empresa | senha |
|---|---|---|---|
| super@rastor.com.br | super_admin | plataforma | trocada, nao documentada |
| admin@rastor.com.br | admin | 1 · RASTOR Demo | trocada, nao documentada |
| apollopneus.2@hotmail.com | admin | 2 · APOLLOSAT | do dono |

(Contas e empresas sao dado de producao: nao verificavel no codigo.)

**Segundo fator (2FA) desde 08/09/2026**, na tela `Minha Conta`. Cada um liga na
PROPRIA conta: nenhuma rota de `/auth/2fa` aceita id de usuario, entao um admin
nao liga nem desliga o de outra pessoa — ligar exigiria entregar o segredo a
ele, e desligar seria remover a protecao de terceiro. Quem perde o celular usa
um dos dez codigos de resgate (mostrados UMA vez, guardados como hash); quem
perde os dois perde a conta, e ela e recriada.

**Senha nova nao se escreve aqui.** Quem precisar de acesso pede ao dono, ou o
super_admin redefine pela tela de Usuarios. O que este arquivo guarda e QUAIS
contas existem e a que empresa cada uma pertence — isso nao vaza nada e e o que
realmente se procura ao abrir esta secao.

### Empresas de teste (criadas em 28/08/2026, APAGADAS em 18/09/2026)

Tres empresas ficticias — 3 (Rastreia Sul), 4 (Guardiao) e 5 (Frota Segura) —
criadas pelo cadastro de verdade (`backend-node/scripts/criar-empresas-de-teste.mjs`)
para exercitar o ONBOARDING, o caminho que uma empresa nova percorre no primeiro
dia e que nunca tinha sido percorrido: ate entao existiam DUAS empresas, uma do
seed e outra vinda de migracao.

**Nao existem mais**: foram apagadas em 18/09/2026, junto com a 62, a pedido do
dono (ver a tabela de empresas no topo deste arquivo). Portes diferentes eram
decisao — tres copias do mesmo tamanho exercitariam a mesma tela tres vezes —, e
o script continua la para quem precisar refazer o percurso.

Se elas forem recriadas, **troque a senha**: a que o script usa esta no historico
do git, e as contas entram no painel de PRODUCAO.

- **Tenant Demo:** RASTOR Demo (CNPJ: 00.000.000/0001-00)

## Convencoes de Codigo
Backend Node (o que vale hoje):
- **Modulos:** `src/modules/<nome>/<nome>.routes.ts` (+ `.controller.ts`/`.service.ts` quando cresce); router exportado e montado em `app.ts`
- **Router com middleware:** SEMPRE com prefixo — `router.use('/clients', requireAuth, requireTenant)`; `Router.use(mw)` sem path captura todo `/api` (ver `memory/bug_router_use_2026_05_09.md`)
- **Acesso:** `requireAuth` -> `requireTenant` -> `requireProfile('admin', ...)` por rota
- **Validacao:** zod; **Respostas:** `success()`, `paginated()`, `HttpError`/`errors` de `core/response.ts`
- **Tabelas:** snake_case plural (clients, service_orders), iguais nos dois schemas Prisma
- **Senhas:** bcrypt cost 12 (`core/senha.ts` aplica politica e teto de 72 bytes) - NUNCA base64
- **Credencial de integracao:** gravar com `maybeEncrypt`, ler com `maybeDecrypt` (`core/crypto.ts`)
- **Testes:** Vitest ao lado do codigo (`*.test.ts`), contra banco real
- **Frontend:** Cupertino (iOS) design, useCrud hook, CrudPage component
- **HTTP externo:** sempre por `services/http-client.ts` (injeta `Accept: application/json`)
- **Comentario:** escreva o porque e o defeito real que a linha evita (ver "O habito que sustenta o codigo")

PHP legado (so para ler `api/`): namespaces `Core\`, `Models\`, `Controllers\`...,
`Validator::check()`, `Response::success()`, controllers `(Request $request, Router $router): void`.

## Historico de Versoes

Fica em `docs/HISTORICO-DE-VERSOES.md` (v1.0 ate a atual), fora do `CLAUDE.md`
para nao pesar no contexto de toda sessao. **Nao reintroduza historico aqui:**
registre versao nova la, no topo, de forma curta. Estado da ultima sessao de
trabalho: `memory/ESTADO-ATUAL.md`.

## Como rodar os testes sem gastar contexto

**A suite apaga linhas reais e so roda em banco MARCADO como descartavel**
(trava em `scripts/trava-do-banco-de-teste.mjs`, desde 17/09/2026). Motivo: o
`.env` de uma maquina apontava para `127.0.0.1:55432`, que era um **tunel SSH
para o PostgreSQL de producao**. Antes de marcar, confira que a porta do `.env`
e um banco local (`docker compose ps`), nunca um `ssh -L`. Marcar e uma vez por banco:

```bash
cd backend-node
npm run test:marcar-banco -- --banco rastor    # recusa banco com volume de producao
npm run test:resumo -- src/modules/clients     # so o que foi tocado, durante o trabalho
npm run test:resumo                             # suite completa: UMA vez, antes do deploy
```

`test:resumo` (`scripts/testar-resumo.mjs`) roda o Vitest com `LOG_LEVEL=fatal`,
grava a saida INTEIRA em `backend-node/.teste.log` e imprime so o resumo e as
falhas. Nao rode `npx vitest run` cru dentro do Claude Code: cada requisicao de
teste imprime uma linha de log JSON e a saida vai inteira para o contexto.
"Defeito replantado" so para guarda critica, e rodando apenas aquele arquivo.
