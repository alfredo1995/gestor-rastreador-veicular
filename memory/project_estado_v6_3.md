---
name: estado v6.3.0 - roadmap completo + showroom visual
description: Estado atual do RASTOR após entrega das 3 fases do roadmap de gestão (Indicadores SaaS, Funil, Régua, Agenda, App instalador, NPS, Indicação) + showroom visual no admin demo
type: project
---

# RASTOR v6.3.0 — estado atual

> **ISTO É UM RETRATO DE 10/05/2026, NÃO O ESTADO DE HOJE.** O título mente por
> herança: quando foi escrito, era o estado atual. Duas coisas aqui mandam a
> pessoa bater em porta fechada, conferidas contra o banco em 25/09/2026:
>
> - **O login `instalador@rastor.com.br / Instalador@2025` NÃO EXISTE** em
>   produção, e nunca existiu neste servidor — vinha do delta `installer_user.sql`,
>   que não foi aplicado aqui. Quem quiser entrar como instalador usa a conta de
>   teste da empresa 63; ver [[reference_credenciais]].
> - **O repositório não é mais `s5willianmax-design/rastor-v1`, nem a branch
>   `master`.** Hoje é `alfredo1995/rastor-rastreamento-veicular`, branch `main`.
>
> O resto do arquivo vale como registro do que a v6.3.0 entregou.

**Em produção:** https://painel.rastor.com.br
**Repo:** github.com/s5willianmax-design/rastor-v1 (privado)
**Branch:** master
**Último commit (10/05/2026):** showroom visual + dashboard renovado

## O que mudou desde v6.2

A partir de 09/05/2026 entrei em uma maratona de roadmap orientado pelas alavancas
de empresa de rastreamento (adquirir, reter, entregar, cobrar). Princípio:
não inflar features, atacar pontos com retorno por hora investida.

**Fase 1 — visibilidade estratégica:**
1. **Indicadores SaaS** (`/strategic`): MRR, ARR, ARPU, LTV, CAC, Payback,
   Churn 3m/6m/12m, Retention Cohort, série mês a mês. Backend
   `GET /reports/strategic`.
2. **Funil de Vendas** (`/leads`): kanban 6 estágios. Tabela `client_leads`
   estendida (estagio, origem, valor_estimado, motivo_perda). Backend com
   conversão lead→cliente em 1 clique (cria `clients` com dados do lead).
3. **Régua de Cobrança** (`/dunning`): tabelas `dunning_rules`,
   `dunning_steps`, `dunning_executions`. 7 passos default (D-3 a D+30).
   Worker `POST /dunning/run`.

**Fase 2 — operação no campo:**
4. **Agenda + Roteirização** (`/agenda`): vista dia/semana, otimização
   por endereço alfabético + horários sequenciais 08:00, confirmação D-1
   enfileira WhatsApp. Coluna `service_orders.hora_agendada` adicionada.
5. **App do Instalador**: perfil `instalador` no mobile RN tem
   `InstallerStack` próprio (sem drawer ERP), apenas Home (lista do dia)
   + Detalhe (checklist 11 itens, observações, assinatura, botão Concluir).
   Login: `instalador@rastor.com.br / Instalador@2025`.

**Fase 3 — disparo real e satisfação:**
7. **Email real (SMTP)** + **TraccarService bloquear** + **Cancelamento**
   reais na régua. nodemailer instalado. `tenant_integrations.tipo` ENUM
   ampliado pra incluir `smtp` e `email`. Quando tenant tem SMTP/Traccar
   configurado, o worker realmente envia/bloqueia.
8. **NPS pós-OS automático**: tabela `nps_responses` com token único.
   `agenda/os/:id/finish` chama `enqueueNpsForOS` que cria registro +
   enfileira WhatsApp com link `/portal/nps/<token>`. Página pública
   responde com nota 0-10 + comentário. Painel `/nps` com KPIs (score,
   promotores/neutros/detratores), histograma, lista.
9. **Programa de Indicação**: `clients.referral_code` único (ex.:
   `TM-CB585E`). Tabela `referrals`. Landing pública
   `/portal/indique/<code>` cria lead com origem=indicacao + referral.
   Painel `/referrals` com KPIs, top indicadores, botão "Creditar"
   recompensa.
10. **Tooltips em termos/siglas**: dicionário `glossary.js` com 40+
    definições, componente `<T term="MRR">` com tooltip ao hover/tap.
    Aplicado em Strategic, NPS, Leads, Dunning. Outras páginas pendentes.

**Fase 4 — showroom visual:**
11. **Dashboard renovado** (`/`): 8 cards do roadmap completo, clicáveis,
    com KPIs reais (MRR R$ 81 mil, NPS 60, Churn 0%, Funil 67 leads,
    40 indicações, etc).
12. **Status friendly na Régua**: traduções de `enfileirado_whatsapp` →
    "WhatsApp enfileirado", `email_falha` → "E-mail falhou", etc.
13. **Showroom rico** populado no tenant 1: 60 NPS com curva 70/20/10,
    40 indicações mix de status, refresh `referral_code` (6 prefixos).

## Endpoints novos (resumo)

```
/reports/strategic                          GET
/leads, /leads/funnel, /leads/:id/transition, /leads/:id/convert
/dunning/rules, /dunning/steps, /dunning/run, /dunning/executions, /dunning/stats
/agenda, /agenda/me, /agenda/week, /agenda/optimize, /agenda/reorder, /agenda/confirm-d1
/agenda/os/:id/start, /agenda/os/:id/finish
/payouts, /payouts/preview, /payouts/generate, /payouts/:id/upload-comprovante
/portal/nps/:token (public), /nps/stats, /nps
/portal/indique/:code (public), /referrals, /referrals/:id/credit, /referrals/code/:client_id
```

## Tabelas novas no banco

```
client_leads (estendida)        - estagio, origem, valor_estimado, motivo_perda
service_orders (estendida)      - hora_agendada
clients (estendida)             - referral_code UNIQUE
operadoras (estendida)          - fornecedor_id, tecnologias (CSV)
device_models (estendida)       - com_bateria, vida_util_anos, alimentacao, caracteristicas
tenant_integrations.tipo (ENUM ampliado) - + smtp, email
payouts                         - fechamentos mensais (vendedor/tecnico)
dunning_rules + dunning_steps + dunning_executions  - regua de cobranca
nps_responses                   - pesquisas NPS
referrals                       - programa de indicacao
```

## Pendências críticas conhecidas

1. ~~**Worker WhatsApp não foi implementado.**~~ **Resolvido em 19/08/2026.**
   `src/workers/fila-whatsapp.ts` consome a fila com reserva de lote,
   retentativa com backoff e limite de tentativas. O que sobrou: nenhuma
   empresa tem integração de WhatsApp ativa em produção, então a fila anda
   mas não sai nada até alguém conectar um número.
2. ~~**Cron diário da régua não existe.**~~ **Resolvido em 19/08/2026.**
   `src/workers/agendador.ts` roda dentro da API (tick de 10s). O job da
   régua existe mas nasce **desligado** (`WORKER_REGUA_COBRANCA=false`):
   ligar é decisão de quem opera, porque a primeira rodada alcança todo o
   passivo de uma vez.
3. ~~**Cron mensal de faturas recorrentes** não existe.~~ **Resolvido em
   19/08/2026**, também desligado por padrão
   (`WORKER_FATURAS_RECORRENTES=false`). Roda diariamente, não mensalmente:
   a consulta é idempotente e assim um dia de serviço parado não perde o mês.
4. **App do Instalador não está empacotado** (eas build pendente).
5. **Recompensa de indicação não vira desconto em fatura** (só observação).
6. **Notificações push, auditoria, NPS por email** — não implementados.

## Arquivos importantes adicionados

```
backend-node/src/modules/leads/leads.routes.ts
backend-node/src/modules/dunning/dunning.routes.ts
backend-node/src/modules/agenda/agenda.routes.ts
backend-node/src/modules/payouts/payouts.routes.ts
backend-node/src/modules/nps/nps.routes.ts
backend-node/src/modules/referrals/referrals.routes.ts
backend-node/src/services/email/email-service.ts

frontend/src/pages/Strategic.jsx
frontend/src/pages/Leads.jsx
frontend/src/pages/Dunning.jsx
frontend/src/pages/Agenda.jsx
frontend/src/pages/Fechamentos.jsx
frontend/src/pages/Nps.jsx
frontend/src/pages/NpsRespond.jsx
frontend/src/pages/Referrals.jsx
frontend/src/pages/ReferralLanding.jsx
frontend/src/utils/glossary.js
frontend/src/components/Term.jsx

mobile/src/screens/InstallerHomeScreen.tsx
mobile/src/screens/InstallerOSDetailScreen.tsx
mobile/src/screens/ReportsScreen.tsx (real, era placeholder)
mobile/src/screens/FechamentosScreen.tsx
mobile/src/navigation/InstallerStack.tsx

docker/mariadb/seeds/leads_pipeline.sql
docker/mariadb/seeds/dunning_create.sql
docker/mariadb/seeds/agenda_setup.sql
docker/mariadb/seeds/installer_user.sql
docker/mariadb/seeds/nps_create.sql
docker/mariadb/seeds/referrals_create.sql
docker/mariadb/seeds/showroom_visual.sql
docker/mariadb/seeds/plans_contracts_trackmax.sql
docker/mariadb/seeds/seed_vendas_ficticias.sql
docker/mariadb/seeds/tagmax_seed.sql
docker/mariadb/seeds/ajustes_trackmax.sql
docker/mariadb/seeds/ajustes2_operadoras_tecnologias.sql

FEATURES.md (raiz)               - documentacao completa
```

## Como apresentar o showroom

Login `admin@rastor.com.br / Admin@2025` em https://painel.rastor.com.br/
e navegue:

1. **Dashboard inicial** mostra 8 cards do roadmap com indicadores reais.
2. **Gestão → Indicadores** (Strategic): MRR R$ 81 mil, ARR R$ 972 mil,
   LTV R$ 1.322, série 12 meses + cohort.
3. **CRM → Funil de Vendas** (Leads): kanban com 81 leads em 6 colunas.
4. **CRM → Indicações** (Referrals): 40 indicações + top indicadores
   clicáveis pra copiar link.
5. **Operacional → Agenda Técnicos**: 30 OS amanhã distribuídas em 30
   instaladores.
6. **Financeiro → Régua de Cobrança**: clica "Executar Agora", mostra
   851 atrasados sendo processados (hoje sem WhatsApp real).
7. **Comunicação → NPS**: score 60, 60 respostas, histograma 0-10.
8. **Fechamentos → Vendedores/Técnicos**: clica "Gerar / Atualizar Mes"
   pra criar fechamentos do mês.
9. **App mobile** (Expo): login `instalador@rastor.com.br / Instalador@2025`
   abre direto o stack simplificado com 5 OS pra amanhã.
