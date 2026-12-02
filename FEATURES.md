# RASTOR — Documentação de Features

Sistema ERP SaaS multi-tenant para empresas de rastreamento veicular.
Versão deste sumário: **v6.3.0** (maio/2026). O código já está na v6.8.x (ver
`CLAUDE.md`, "Historico de Versoes") — em produção: https://painel.rastor.com.br.

> **Conferido contra o código em 16/09/2026.** As seções de stack, deploy,
> páginas, credenciais e pendências foram corrigidas. As contagens do
> "showroom" (clientes, faturas, NPS...) são dado de banco de demonstração e
> **não são verificáveis no código**. Inventário exaustivo e atual:
> `docs/arquitetura/arquitetura-rastor.json`.

Este documento é o sumário executivo das features implementadas e do que
ainda falta. Para detalhes de stack, deploy e operação da VPS, ver
`CLAUDE.md` (raiz) e `memory/` (estado das sessões).

---

## Stack resumida

| Camada | Tecnologia |
|---|---|
| Frontend Web | React 19 + Vite 7 + Cupertino design (iOS-style) |
| Backend | Node 22 + TypeScript 5.7 + Express 5 + Prisma 5 |
| Banco | PostgreSQL 16 em produção desde 19/08/2026 (81 tabelas); MariaDB 10.11 fica como plano de volta |
| Mobile App | React Native + Expo SDK 54 (iOS/Android) — não publicado nas lojas |
| Hospedagem | VPS Ubuntu 24.04 `169.58.49.81` (tec.trackmax.com.br), Docker Compose com 4 containers |
| Domínio | painel.rastor.com.br (Let's Encrypt) |
| Repo | github.com/alfredo1995/rastor-rastreamento-veicular (visibilidade não verificável no código) |

## Como rodar localmente

Receita completa (banco, `.env`, schema, deltas, seed): `README.md` e
`docs/ONBOARDING-DEV.md`. Sem banco preparado a API não sobe.

```bash
git clone https://github.com/alfredo1995/rastor-rastreamento-veicular.git
cd rastor-rastreamento-veicular
# Backend (depois de preparar o PostgreSQL e o .env)
cd backend-node && npm install && npm run dev
# Frontend
cd ../frontend && npm install && npm run dev
# Mobile
cd ../mobile && npm install && npx expo start
```

## Como deployar produção

A VPS `161.97.163.168` não é mais usada. O processo oficial está em
`deploy/vps/RUNBOOK.md`:

```bash
git archive HEAD | ssh rastor-tec "tar -x -C /opt/rastor"
ssh rastor-tec "cd /opt/rastor && ./deploy/vps/deploy.sh"
```

O `web` não precisa de restart: `public/` é montado read-only e entra no ar ao extrair.

---

## Páginas Web (sidebar completa)

### Dashboard
- **`/`** — Dashboard com 8 cards de gestão clicáveis (MRR/Churn/Funil/NPS/Indicações/Agenda/Cobrança/Fechamentos) + carrossel de KPIs operacionais + gráfico de receita 6 meses + faturas recentes

### CRM
- **`/leads`** — Funil de Vendas (kanban 6 estágios: novo → qualificado → proposta → negociação → ganho/perdido), conversão por origem, win rate, motivo de perda, conversão lead→cliente em 1 clique
- **`/referrals`** — Programa de Indicação. Cada cliente tem código único (ex.: `TM-CB585E`). Lista de indicações com status, recompensa, top indicadores, botão "Creditar" para aplicar desconto
- **`/clients`** — CRUD completo de clientes com CPF/CNPJ validation, BrasilAPI, ViaCEP
- **`/vehicles`** — CRUD de veículos com consulta de placa via wdapi2

### Dispositivos / Cadastros
- **`/devices`** — Rastreadores TrackMax (1700 unidades distribuídas 70% 4G / 30% 2G no showroom)
- **`/chips`** — Chips com ICCID, linha, fornecedor, pacote (1850 unidades)
- **`/device-models`** — Modelos com filtro 4G/2G/Satelital/TAG (11 modelos TrackMax + 6 TAGMAX V1-V6)
- **`/fornecedores`**, **`/operadoras`** (com fornecedor + tecnologias pills), **`/apns`**, **`/pacotes-mb`**, **`/tecnologias`** (com Conexão/Dados)

### Rastreamento
- **`/tracking`** — Posições com mapa Leaflet (`components/MapaDispositivos.jsx`)
- **`/geofences`** — Cercas virtuais
- **`/sync`** — Sincronização com plataforma Traccar/TrackMax

### Operacional
- **`/agenda`** — Agenda + Roteirização de Técnicos. Vista dia/semana, otimização de rota por endereço, confirmação D-1 (enfileira WhatsApp)
- **`/service-orders`** — Ordens de Serviço completas
- **`/installation-points`** — Pontos de Instalação

### Financeiro
- **`/invoices`** — Faturas
- **`/cobrancas`** — Emissão de cobrança por gateway (Asaas, Efí, Cora, Inter, Mercado Pago), carnê e baixa manual
- **`/reajustes`** — Reajuste de contrato por IPCA
- **`/billing/asaas`** — Gate de cobrança Asaas: saldo, saúde da integração, reconciliação das faturas em aberto (a credencial fica em `/integrations`)
- **`/fiscal`** — NFS-e (Asaas ou CaptureServices)
- **`/dunning`** — Régua de Cobrança configurável. 7 passos default (D-3, D-1, D+1, D+3, D+5, D+10 bloquear, D+30 cancelar). Worker dispara WhatsApp/E-mail/SMS/bloqueio na plataforma/cancelamento (canal por canal); o job diário `regua-cobranca` existe mas vem **desligado** (`WORKER_REGUA_COBRANCA=false`)
- **`/expenses`** — Despesas
- **`/cashflow`** — Fluxo de caixa

### Comunicação
- **`/whatsapp`**, **`/whatsapp/massa`**, **`/sms`**, **`/support-tickets`**, **`/notifications`**
- **`/nps`** — Pesquisa NPS pós-OS. KPIs (score, promotores/neutros/detratores), histograma 0-10, lista de respostas. Showroom: 60 respostas, score 60, nota média 8.4

### Equipe
- **`/sellers`**, **`/comissoes`**, **`/installers`**, **`/users`**

### Fechamentos (nova categoria)
- **`/fechamentos/vendedores`** — Fechamento mensal de comissões. KPIs, lista por pessoa, botão Pagar/Editar, anexar comprovante e NF
- **`/fechamentos/tecnicos`** — Fechamento de técnicos. Mesma UI
- **`/fechamentos/indicadores`** e **`/fechamentos/pontos`** — fechamento de quem indicou e dos pontos de instalação

### Gestão
- **`/strategic`** — Indicadores SaaS (MRR, ARR, ARPU, LTV, CAC, Payback, Churn 3m/6m/12m, Retention Cohort, série mês a mês com gráfico de barras)
- **`/plans`**, **`/contracts`** (com 4 templates pré-cadastrados)
- **`/reports`** — Relatórios (Financeiro/Vendedores/Instalações/Clientes)
- **`/automations`**, **`/settings`**, **`/integrations`**, **`/auditoria`** (trilha de auditoria), **`/privacidade`** (LGPD), **`/info-updates`** (catálogo de recursos), **`/vehicle-assembly`**, **`/sync`**
- **`/minha-conta`** — segundo fator (2FA) da própria conta

### Páginas Públicas (sem login)
- **`/portal/nps/:token`** — Cliente avalia OS (0-10 + comentário)
- **`/portal/indique/:code`** — Landing de indicação (formulário cria lead + referral)
- **`/portal/contrato/:token`** — Assinatura digital do contrato
- **`/portal/fatura/:token`** — Fatura pública (link da régua)
- **`/portal/conferir`** e **`/portal/conferir/:impressao`** — Conferir autenticidade do contrato impresso
- O portal do cliente para integração (`/api/portal/*` com `X-Tenant-Token`) é só API — não há tela `/portal/cliente` no painel (ver `docs/API_PORTAL_CLIENTE.md`)

### Super Admin (perfil `super_admin`)
- **`/admin`**, **`/admin/tenants`**, **`/admin/platform-plans`**, **`/admin/precos`**, **`/admin/observabilidade`**, **`/admin/bulk-import`**, **`/admin/migration-api`**, **`/admin/api-docs`**

---

## Mobile App (React Native)

### Por perfil de usuário

**admin / supervisor / vendedor** → Drawer ERP completo, 27+ telas portadas (Clients, Vehicles, Devices, Chips, Operadoras, Tecnologias, Reports nativo com 4 tipos, Fechamentos nativo, etc).

**instalador** → App simplificado dedicado (`InstallerStack`). Apenas:
- **Home**: lista de OS do dia atribuídas a esse instalador. KPIs (total, pendentes, concluídas), pull-to-refresh, telefone do cliente clicável (tel: + WhatsApp).
- **Detalhe**: cliente, endereço (Maps), veículo, descrição do serviço, **checklist de 11 itens** marcáveis (riscado quando completo), observações, assinatura. Botão "Iniciar OS" → status `em_andamento`. Botão "Concluir OS" → valida assinatura e checklist, status `concluida`, dispara NPS automático.

### Como compilar
```bash
cd mobile
npx expo prebuild
npx expo run:ios   # ou run:android
# Pra distribuição: npx eas build
```

---

## Features de Gestão — Roadmap (3 fases entregues)

### Fase 1 — Visibilidade estratégica

| # | Feature | Status |
|---|---|---|
| 1 | **Indicadores SaaS** (`/strategic`): MRR/ARR/LTV/CAC/Payback/Churn/Cohort | ✅ |
| 2 | **Funil de Vendas** (`/leads`): kanban 6 estágios, conversão lead→cliente | ✅ |
| 3 | **Régua de Cobrança** (`/dunning`): 7 passos default, worker, log | ✅ |

### Fase 2 — Operação no campo

| # | Feature | Status |
|---|---|---|
| 4 | **Agenda + Roteirização** (`/agenda`): vista dia/semana, otimização, D-1 | ✅ |
| 5 | **App do Instalador**: perfil dedicado no mobile, sem ERP, com checklist + assinatura | ✅ |

### Fase 3 — Disparo real e satisfação

| # | Feature | Status |
|---|---|---|
| 7 | **Email real (SMTP)** + **Traccar bloquear** + **Cancelamento auto** na régua | ✅ |
| 8 | **NPS pós-OS** automático via WhatsApp + portal público | ✅ |
| 9 | **Programa de Indicação** com landing pública + crédito de recompensa | ✅ |
| 10 | **Tooltips em termos/siglas** (40+ definições no glossary) | ✅ parcial (4 páginas) |

### Fase 4 — Showroom e dashboard de gestão

| # | Feature | Status |
|---|---|---|
| 11 | **Dashboard renovado** com 8 cards do roadmap completo, clicáveis | ✅ |
| 12 | **Status friendly na Régua** (traduções de `enfileirado_whatsapp` etc) | ✅ |
| 13 | **Showroom visual** (60 NPS, 40 indicações, 80 leads, dados realistas) | ✅ |

---

## Tabelas novas adicionadas pelo roadmap

```
client_leads      (estendida)  - estagio, origem, valor_estimado, motivo_perda, etc
payouts                        - fechamentos mensais de vendedores e tecnicos
dunning_rules                  - configuracao da regua de cobranca
dunning_steps                  - passos da regua (1 por delta de dias)
dunning_executions             - log de cada execucao do worker
nps_responses                  - respostas NPS pos-OS
referrals                      - programa de indicacao
clients.referral_code          - codigo unico (TM-XXXXXX)
service_orders.hora_agendada   - agenda granular
device_models (estendida)      - com_bateria, vida_util_anos, alimentacao, caracteristicas
operadoras (estendida)         - fornecedor_id, tecnologias
tenant_integrations.tipo       - ENUM ampliado: smtp, email
```

## Endpoints novos (resumo)

```
# Indicadores estrategicos
GET  /api/reports/strategic?meses=N

# Funil de vendas
GET    /api/leads
GET    /api/leads/funnel?meses=N
GET    /api/leads/:id
POST   /api/leads
PUT    /api/leads/:id
POST   /api/leads/:id/transition  { estagio, motivo_perda? }
POST   /api/leads/:id/convert     -> cria client + marca lead ganho
DELETE /api/leads/:id

# Regua de cobranca
GET    /api/dunning/rules
POST   /api/dunning/rules
PUT    /api/dunning/rules/:id
DELETE /api/dunning/rules/:id
GET    /api/dunning/rules/:id/steps
POST   /api/dunning/steps
PUT    /api/dunning/steps/:id
DELETE /api/dunning/steps/:id
POST   /api/dunning/run           { dry_run? }   - executa worker
GET    /api/dunning/executions
GET    /api/dunning/stats

# Agenda
GET    /api/agenda?date_from=&date_to=&installer_id=
GET    /api/agenda/me?date=          (perfil instalador)
GET    /api/agenda/week?date=
POST   /api/agenda/optimize          { date, installer_id }
POST   /api/agenda/reorder           { date, installer_id, ordered_so_ids[] }
POST   /api/agenda/confirm-d1        { date? }
POST   /api/agenda/os/:id/start
POST   /api/agenda/os/:id/finish     { observacoes?, assinatura? }

# Fechamentos
GET    /api/payouts/preview?tipo=vendedor|tecnico&periodo=YYYY-MM
GET    /api/payouts?tipo=&periodo=
POST   /api/payouts/generate         { tipo, periodo }
POST   /api/payouts
PUT    /api/payouts/:id
DELETE /api/payouts/:id
POST   /api/payouts/:id/upload-comprovante  (multipart)
POST   /api/payouts/:id/upload-nf           (multipart)
GET    /api/payouts/:id/comprovante
GET    /api/payouts/:id/nf

# NPS
GET    /api/portal/nps/:token       (publico, info do envio)
POST   /api/portal/nps/:token       (publico, { nota, comentario? })
GET    /api/nps/stats?meses=N
GET    /api/nps?limit=N

# Indicacoes
GET    /api/portal/indique/:code    (publico, info do indicador)
POST   /api/portal/indique/:code    (publico, { nome, telefone?, ... })
GET    /api/referrals/stats
GET    /api/referrals
POST   /api/referrals/:id/credit    { valor, observacao? }
PUT    /api/referrals/:id           { status?, observacao? }
GET    /api/referrals/code/:client_id
```

---

## Credenciais e contas demo

As senhas que estavam aqui foram retiradas em 16/09/2026: `Admin@2025` e
`Super@2025` **não valem mais** (conferido contra o hash em 28/08/2026, ver
`CLAUDE.md` "Credenciais"), e senha não se escreve em documento versionado.

| conta | perfil |
|---|---|
| admin@rastor.com.br | admin do tenant 1 |
| super@rastor.com.br | super_admin |
| instalador@rastor.com.br | instalador (app mobile) — não é criado por nenhum seed atual (`backend-node/prisma/`); existência em produção não verificável no código |

Tenant 1: **RASTOR Demo** (CNPJ 00.000.000/0001-00)

## Dados do showroom (tenant 1)

| Tabela | Quantidade | Detalhe |
|---|---|---|
| Clients | 600 ativos | Todos com `referral_code` único (RAS/TRK/MAX/GO/TM/VL prefix) |
| Vehicles | 1500 | Distribuídos entre clientes |
| Devices | 1700 TrackMax | 1190 4G / 510 2G; tecnologia herdada |
| Chips | 1850 | Linha 13d (5511…), ICCID 20d (8955/8988), fornecedor TrackMax |
| Sellers | 10 ativos | Cada um com user vinculado, comissões mensais |
| Installers | 30 ativos | 1 (DEMO - Joao da Silva 01) ligado ao user instalador |
| Service Orders | 2000+ | 30 agendadas pra amanhã |
| Invoices | 8000+ | 851 atrasadas, 510 D+1 |
| Leads | 80 + 1 teste | Distribuídos em 6 estágios; 8 ganhos, 67 em andamento |
| NPS Responses | 60 | 42 promotores, 12 neutros, 6 detratores. Score 60, média 8.4 |
| Referrals | 40 | 20 pendentes, 8 qualificadas, 10 convertidas (R$ 500 pago), 2 canceladas |
| Payouts | gerados sob demanda via /payouts/generate | |
| Dunning Rules | 1 default | 7 passos (D-3 → D+30) |

## Modelos de Rastreador (TrackMax)

11 modelos veicular/pessoal com protocolo TMAX:

```
TRACKMAX 4G ONE       2509   veiculo
TRACKMAX MINI 4G      2204   veiculo
TRACKMAX 4G ID        2244   veiculo
TRACKMAX SPEED 4G     2410   veiculo
TRACKMAX PRO 4G       2424   veiculo
TRACKMAX PT S20 4G    2420   pessoal
TRACKMAX PT X2 4G     2502   pessoal
TRACKMAX X1           2501   veiculo  (2G)
TRACKMAX V1           2022   veiculo  (2G)
TRACKMAX M1           2001   veiculo  (2G)
TRACKMAX V2           2222   veiculo  (2G)
```

6 TAGs Bluetooth BLE (TAGMAX V1-V6, tipo pessoal, protocolo TMAX, com
campos `com_bateria`, `vida_util_anos`, `alimentacao`, `caracteristicas`).

---

## Popular o banco

Os 19 seeds SQL que ficavam em `docker/mariadb/seeds/` **foram apagados em
31/08/2026**. Eram MariaDB puro, escritos para o banco que deixou de receber
escrita em 19/08, e o único script que os chamava (`deploy/vps/run-seeds.sh`)
saiu junto — ele estava sem chamador desde 21/08. Quem os rodasse encheria o
banco errado e não veria efeito nenhum no sistema.

Nada de estrutura se perdeu com eles: as colunas e índices que aqueles arquivos
criaram estão declarados nos dois `prisma/schema*.prisma` e nascem do
`prisma db push`.

O que popula o banco hoje, em `backend-node/prisma/`:

| Script | O que semeia | Roda no deploy? |
|---|---|---|
| `seed-base.mjs` | empresa demonstração, super admin, admin e planos mínimos | sim |
| `seed-demo.mjs` | dados de demonstração do tenant 1 | só com `--com-demo` |
| `seed-precos.mjs` | tabela comercial: 18 faixas de mensalidade e 10 pacotes | não |
| `seed-regua.mjs` | régua de cobrança de 7 passos, **desligada** | não |
| `seed-contrato.mjs` | modelo de contrato de rastreamento | não |

Os três últimos ficam de fora do deploy de propósito: régua e contrato falam
com o cliente final, e ligá-los é decisão de quem opera.

---

## Pendências honestas (não implementadas)

> **Estado em 16/09/2026:** os três itens "críticos" abaixo foram implementados
> depois da v6.3 — `workers/fila-whatsapp.ts`, job `regua-cobranca`
> (`modules/dunning/dunning.worker.ts`) e `workers/faturas-recorrentes.ts`, todos
> no agendador da API. Em produção eles estão **desligados** por decisão de
> operação (levantamento de 16/09/2026, não verificável no código). A auditoria
> hoje é `trilha_de_auditoria` (`middleware/trilha-de-auditoria.ts`) — `audit_logs`
> não existe no schema. Backup diário existe (`scripts/backup-banco.sh`, cron do host).
> O app mobile continua sem publicação.

### Crítico (bloqueia operação real 24/7) — texto original da v6.3

- **Worker WhatsApp**: enfileiramento em `whatsapp_queue` está pronto em todo lugar (régua, NPS, agenda D-1), mas **ninguém processa a fila**. `WhatsAppService.sendText()` existe; falta um worker em loop ou cron de 1 min lendo `status='pendente'` e disparando.
- **Cron diário da régua**: hoje só roda quando alguém clica "Executar Agora". Pra automatizar precisa `node-cron` no API ou crontab no host chamando `POST /dunning/run`.
- **Cron mensal de faturas recorrentes**: a régua só roda em invoices existentes. Geração mensal automática não existe.

### Alto valor (pendentes mas não bloqueantes)

- **App do Instalador empacotado**: hoje só roda no Expo dev. Pra distribuir nas lojas precisa `eas build` + assinatura iOS/Android.
- **Email do dunning realmente enviando**: o código tenta SMTP via nodemailer, mas o tenant 1 não tem SMTP real configurado (showroom usa `smtp.example.com`). Quando admin configurar via `/integrations`, vai funcionar.
- **Traccar bloquear funcionando**: idem. Veículos do showroom não têm `id_traccar`. Quando rodar `/sync` e popular, vai bloquear de verdade.
- **Recompensa de indicação virando desconto na fatura**: hoje admin clica "Creditar" e fica como observação. Não cria invoice de crédito automático.
- **NPS via Email** quando cliente não tem WhatsApp (fallback).
- **Notificações push** (PWA + mobile) — nada.
- **Auditoria** de mudanças (`audit_logs` existe mas nenhum módulo escreve).
- **Tooltips** em mais páginas (Devices/Chips/Operadoras/APN/Tecnologias têm siglas como ICCID/IMEI/MVNO/BLE/IP67 sem tooltip).

### Pequenos polimentos

- Regenerar `referral_code` ficou com prefixos repetidos rotacionando entre 6 (RAS/TRK/MAX/GO/TM/VL); funciona mas pode ser ainda mais aleatório.
- Cleanup periódico de `dunning_executions` (cresce sem TTL).
- Glossary tem 40 termos, faltam alguns (RPS, WSS, WebSocket, NFC, LoRaWAN).
- Backup automático do banco — não verificado em prod.

---

## Arquitetura — fluxos chave

### Fluxo OS → NPS → Indicação

```
Instalador conclui OS no app
   POST /agenda/os/:id/finish
      ↓
   service_orders.status = 'concluida'
   service_orders.assinatura = 'Nome do Cliente'
   service_orders.data_conclusao = NOW()
      ↓
   enqueueNpsForOS(tenantId, soId)
      ↓
   nps_responses (token, pendente)
   whatsapp_queue (texto com link /portal/nps/<token>)
      ↓
   [worker WhatsApp dispara - PENDENTE]
      ↓
   Cliente recebe WhatsApp
   Acessa /portal/nps/<token>
   Avalia 0-10 + comentário
      POST /portal/nps/<token>
      ↓
   nps_responses.nota = 9
   nps_responses.respondido_em = NOW()
      ↓
   /nps (admin) mostra resposta no painel
```

### Fluxo Lead → Indicação convertida

```
Cliente A compartilha link /portal/indique/TM-CB585E
   ↓
Lead potencial preenche formulário
   POST /portal/indique/TM-CB585E
   ↓
client_leads (origem='indicacao', estagio='novo', vendedor_id=A.vendedor)
referrals (indicador=A.id, indicado_lead_id=novo, status='pendente')
   ↓
[notificação ao vendedor - PENDENTE]
   ↓
Vendedor trabalha o lead em /leads (kanban)
estagio: novo → qualificado → proposta → negociação → ganho
   ↓
POST /leads/:id/convert -> cria client real
   ↓
Admin entra em /referrals
   POST /referrals/:id/credit { valor: 50 }
   ↓
referrals.recompensa_aplicada = 1
referrals.status = 'convertido'
   ↓
[desconto na próxima fatura - PENDENTE: hoje só registra observação]
```

### Fluxo Régua de Cobrança

```
Cron diário (PENDENTE) chama:
   POST /dunning/run
      ↓
   runWorker(tenantId):
   - busca dunning_steps ativos
   - busca invoices pendentes/atrasadas
   - calcula dias_offset (today - vencimento)
   - para cada match:
     • canal=whatsapp + WA configurado: enqueue whatsapp_queue
     • canal=email + SMTP configurado: nodemailer.sendMail
     • canal=sistema acao=bloquear: TraccarService.safeUpdateDeviceAttrs(disabled=true)
     • canal=sistema acao=cancelar: clients.status='cancelado'
   - registra cada acao em dunning_executions
```

---

## Histórico de versões

```
v6.3.0 (2026-05-10) - Roadmap completo: 3 fases + showroom visual + tooltips
v6.2.0 (2026-05-09) - Mobile RN paridade web (27 telas) + bug router fix
v6.1.0 (2026-05-09) - PWA mobile-ready + base React Native
v6.0.0 (2026-05-08) - Backend Node 22 + deploy VPS Contabo
v5.5.x (2026-04..05) - Hardening segurança PHP, AES-256, hardening Traccar
v5.4.0 (2026-03-09) - Cadastros de rastreadores, layout padronizado
v5.3.0 (2026-03-08) - Clients reescrito + filtros + duplicidade
v5.0.0 (2026-03-07) - Clientes/Planos/Contratos completos
v4.x   (2026-03-06..07) - Backend 100% (40 controllers, 195 rotas)
v2.0.0 (2026-03-06) - Reescrita PHP puro (Laravel descartado)
v1.0.0 (2026-03-06) - Estrutura inicial Laravel + deploy
```
