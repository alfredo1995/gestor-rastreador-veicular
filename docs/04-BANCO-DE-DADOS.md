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
> | 56 models Prisma, provider `mysql` só | **Dois schemas mantidos à mão em paralelo**: `schema.prisma` (MariaDB) e `schema.postgres.prisma` (PostgreSQL, produção), **81 models** cada, 5 enums | `backend-node/prisma/schema.postgres.prisma:1-20` |
> | Só duas `@relation` no Prisma; demais ligações são lógicas | 4 `@relation` no schema (`tenants.platform_plan`, `users.tenant`, `totp_codigos_de_resgate.user`, `tenant_assinaturas.pacote`); **FKs reais são criadas por SQL** repetível | `schema.postgres.prisma:133,188,215,326`, `backend-node/prisma/sql/repetiveis/03-chaves-estrangeiras.sql`, `04-chaves-estrangeiras-do-fluxo.sql` |
> | Migrations via `api/migrations.php` + init do MariaDB | Estrutura por `prisma db push` (`npm run db:schema`), deltas em `backend-node/prisma/sql/*.sql` (51 arquivos com cabeçalho de dialeto) aplicados por `npm run db:migrar` com controle em `schema_migrations`; `repetiveis/` e `antes-do-push/`; seeds em `prisma/seed-*.mjs` | `backend-node/prisma/migrar.mjs`, `backend-node/package.json:19-26` |
> | Seeds em `docker/mariadb/seeds/` (19 arquivos) | **Pasta removida** (commit `ca30f23`); só resta `docker/mariadb/init/` (01, 02, 04, 05) | `docker/mariadb/init/` |
> | Tabelas `reports`, `plan_vehicle`, `rate_limits` ausentes do Prisma (NÃO DETERMINADO) | As três existem como model hoje; `audit_logs`, `api_logs`, `files`, `sms_templates`, `vehicle_documents`, `user_permissions`, `user_sessions`, `client_contacts`, `billing_providers`, `technical_history` continuam sem model | `schema.postgres.prisma` |
> | (não citado) | Models novos desde agosto, entre outros: `trilha_de_auditoria`, `atos_do_sistema`, `motivos_de_acao`, `job_runs`, `schema_migrations`, `catalogo_pacotes`, `tenant_assinaturas`, `consumo_eventos`, `tenant_parametros`, `fiscal_*`, `indices_economicos`, `reajustes`, `fila_de_sincronizacao`, `sync_marcas`, `censo_de_cadastro`, `sms_queue`, `totp_codigos_de_resgate`. Dicionário completo gerado por `npm run docs:dicionario` | `docs/DICIONARIO-DE-DADOS.md`, `docs/arquitetura/arquitetura-rastor.json` (`bancos_de_dados`) |
> | (listas exaustivas) | Mapa verificado de endpoints, jobs, integrações e banco | `docs/arquitetura/arquitetura-rastor.json` (373 endpoints + `POST /api/bot/webhook/:tenantId`, criado em 16/09/2026 = **374**) |
> | (operação) | Instalação, atualização, backup, restauração e rollback | `deploy/vps/RUNBOOK.md` |
> | (banco) | Deltas de banco e o migrador | `backend-node/prisma/migrar.mjs`, `backend-node/prisma/sql/`, `docs/ORIENTACAO.md` §2.4 |
> | (ambiente) | Variáveis de ambiente | `.env.docker.example`, `backend-node/.env.example`, `backend-node/src/config/env.ts` |
>
> **Antes de confiar numa afirmação do corpo, confira na fonte da linha
> correspondente.**

> Gerado em 2026-08-05 · Commit 8ab369d · RASTOR (produto TrackMax Hub) · Somente leitura

# 04 - Banco de Dados

## Engine e fonte de verdade

*(Corrigido em 16/09/2026: o banco de produção é **PostgreSQL 16** — serviço `postgres`/`rastor-pg` e `schema.postgres.prisma`; o MariaDB abaixo é o plano de volta.)* O banco roda em **MariaDB 10.11** (`docker/mariadb`, imagem `mariadb:10.11` no `docker-compose.yml`). O acesso pelo backend Node é via **Prisma com `provider = "mysql"`**, declarado em `backend-node/prisma/schema.prisma:11-14` (`datasource db { provider = "mysql" }`). O nome do banco em produção/legado é `tracktvo_rastor_v1`, referenciado nos seeds (`docker/mariadb/seeds/nps_create.sql:8` usa `USE tracktvo_rastor_v1;`).

Existem **duas descrições do MESMO banco físico**, não dois bancos distintos:

| Fonte | Papel | Onde |
|-------|-------|------|
| `schema.prisma` (56 models) | Fonte de verdade para o backend **Node** (Prisma Client) | `backend-node/prisma/schema.prisma` |
| `api/sql/rastor_v2_schema.sql` + migrations (`migration_v4`, `migration_v5`, e as embutidas em `api/migrations.php`) | Fonte de verdade para o backend **PHP** legado (sem ORM/introspecção) | `api/sql/`, `api/migrations.php`, `docker/mariadb/init/` |

O cabeçalho do próprio schema Prisma deixa isso explícito: "schema Prisma. Reflete o MariaDB existente" e "rodar `npm run prisma:pull` para introspectar todas as ~60 tabelas" (`backend-node/prisma/schema.prisma:1-5`). Ou seja, o Prisma não define o banco do zero, ele reflete o banco que o PHP já criava via SQL. Os dois backends (Node em produção na VPS, PHP legado no cPanel) apontam para instâncias com o mesmo esquema. O CLAUDE.md descreve o banco como "~60 tabelas"; o Prisma mapeia 56 models (contagem de `@@map` em `schema.prisma`), sendo o restante tabelas auxiliares que ainda não têm model Prisma (ver seção de órfãs e a ressalva sobre `audit_logs`, `api_logs`, `rate_limits`, `user_permissions`, `user_sessions`, `plan_vehicle`, `vehicle_documents` citadas no CLAUDE.md mas ausentes do schema Prisma — NÃO DETERMINADO se ainda existem no banco físico atual).

## Os 56 models do Prisma por domínio

### Multi-tenant

| Model | Propósito | Linha (schema.prisma) |
|-------|-----------|-----------------------|
| `tenants` | Empresa cliente da plataforma (raiz do isolamento multi-tenant); guarda dados cadastrais, plano, modo de operação e credenciais de integração cifradas | `20` |
| `platform_plans` | Planos da plataforma por quantidade de veículos (TrackMax/Traccar), vinculados a tenants | `126` |
| `tenant_settings` | Configuração do tenant: financeiro, bot, empresa, marketing (tabela larga com dezenas de colunas) | `674` |
| `tenant_integrations` | Integrações do tenant (Traccar, WhatsApp, SMTP, etc.) com credenciais cifradas | `762` |

### Usuários

| Model | Propósito | Linha |
|-------|-----------|-------|
| `users` | Usuários do sistema (`tenant_id` nullable para super_admin); bcrypt, perfil, comissão | `86` |

### CRM / Leads

| Model | Propósito | Linha |
|-------|-----------|-------|
| `clients` | Clientes finais do tenant; inclui `referral_code`, `tipo_cadastro`, `vendedor_id` | `159` |
| `client_status_history` | Histórico de mudança de status do cliente com `motivo_tipo` | `200` |
| `client_leads` | Funil de vendas / pipeline (kanban) com `estagio`, `origem`, `valor_estimado` | `215` |
| `client_notes` | Anotações livres por cliente | `253` |

### Veículos

| Model | Propósito | Linha |
|-------|-----------|-------|
| `vehicles` | Veículos rastreados; liga a `client_id` e `id_traccar` | `308` |

### Dispositivos / Rastreadores

| Model | Propósito | Linha |
|-------|-----------|-------|
| `devices` | Rastreadores físicos (IMEI, estoque, comodato) | `340` |
| `device_models` | Modelos de rastreador; inclui `com_bateria`, `vida_util_anos` (linha TAGMAX) | `365` |
| `device_assignments` | Vínculo device+veículo(+chip) com datas de instalação/remoção | `387` |
| `chips` | Chips de operadora (ICCID, linha, APN) | `404` |
| `fornecedores` | Fornecedores de rastreadores/chips | `429` |
| `operadoras` | Operadoras de telefonia; inclui `fornecedor_id` e `tecnologias` (CSV) | `447` |
| `apns` | APNs (Access Point Name) por operadora | `466` |
| `pacotes_mb` | Pacotes de dados MB por operadora | `483` |
| `tecnologias` | Tecnologias de conexão/dados (celular/satelital/IoT) | `500` |

### Rastreamento

| Model | Propósito | Linha |
|-------|-----------|-------|
| `geofences` | Cercas virtuais (circle/polygon) com alertas | `1039` |
| `geofence_vehicles` | N:N geofence ↔ veículo | `1058` |
| `last_positions` | Última posição por veículo | `1068` |
| `position_history` | Histórico de posições (rota) | `1087` |
| `tracking_events` | Eventos de rastreamento | `1105` |
| `tracking_commands` | Comandos enviados ao dispositivo | `1118` |
| `tracking_devices` | Vínculo do device com id na plataforma externa | `1131` |
| `tracking_accounts` | Contas Traccar/TrackMax legadas (auth_basic) | `1143` |

### Técnico / Ordens de Serviço

| Model | Propósito | Linha |
|-------|-----------|-------|
| `service_orders` | Ordens de serviço; inclui `hora_agendada` (agenda granular) | `515` |
| `service_order_items` | Itens/serviços de uma OS | `541` |
| `service_order_photos` | Fotos anexadas à OS (LongText/base64) | `554` |
| `service_order_checklists` | Checklist técnico da OS | `566` |
| `installation_points` | Pontos/oficinas de instalação parceiras | `579` |
| `installers` | Instaladores técnicos (ligados a `user_id`) | `597` |

### Vendas

| Model | Propósito | Linha |
|-------|-----------|-------|
| `sellers` | Vendedores (meta, comissão, `user_id`) | `782` |
| `seller_sales` | Vendas realizadas por vendedor | `279` |
| `seller_commissions` | Comissões a receber/recebidas | `292` |

### Financeiro

| Model | Propósito | Linha |
|-------|-----------|-------|
| `invoices` | Faturas/cobranças (provider Asaas, boleto, PIX, recorrência) | `614` |
| `payments` | Pagamentos vinculados a fatura | `265` |
| `expenses` | Contas a pagar por categoria | `639` |
| `plans` | Planos comerciais do tenant | `655` |
| `subscriptions` | Assinaturas recorrentes de cliente | `734` |
| `payment_links` | Links de pagamento (usado pelo portal do cliente) | `749` |
| `payouts` | Fechamentos mensais de vendedores/técnicos (unique por mês/pessoa) | `932` |

### Contratos

| Model | Propósito | Linha |
|-------|-----------|-------|
| `contract_templates` | Modelos de contrato com variáveis | `832` |
| `contracts` | Contratos gerados + assinatura digital (`token`, `assinatura_*`) | `958` |

### Suporte

| Model | Propósito | Linha |
|-------|-----------|-------|
| `support_tickets` | Tickets de suporte | `799` |
| `support_messages` | Mensagens/respostas dentro de um ticket | `815` |

### Roadmap v6.3 (gestão)

| Model | Propósito | Linha |
|-------|-----------|-------|
| `dunning_rules` | Régua de cobrança (configuração raiz) | `885` |
| `dunning_steps` | Passos ordenados da régua (dias_offset, canal, ação) | `899` |
| `dunning_executions` | Log de execução do worker de cobrança (anti-duplicação) | `917` |
| `nps_responses` | Respostas de NPS pós-OS (token público, nota 0-10) | `867` |
| `referrals` | Programa de indicação ("indique e ganhe") | `845` |

> `payouts` (roadmap de fechamentos) fica listado em Financeiro por afinidade de domínio, mas foi entregue no mesmo lote v6.3.

### Comunicação / Logs

| Model | Propósito | Linha |
|-------|-----------|-------|
| `notifications` | Notificações multicanal | `979` |
| `whatsapp_queue` | Fila de disparo WhatsApp (processada por worker) | `996` |
| `whatsapp_history` | Histórico de mensagens WhatsApp (entrada/saída) | `1012` |
| `plate_cache` | Cache de consulta de placas (wdapi2), sem `tenant_id` | `1026` |

## Diagrama ER (relacionamentos-chave)

Apenas as `@relation` declaradas no Prisma são FKs formais no schema. O restante das ligações abaixo (`clients → vehicles`, `sellers → seller_sales`, etc.) são **relações lógicas por coluna `*_id`**, resolvidas em query, sem FK/`@relation` no arquivo. As duas relações Prisma explícitas estão em `tenants.users` / `users.tenant` (`schema.prisma:68` e `:101`) e `tenants.platform_plan` / `platform_plans.tenants` (`schema.prisma:69` e `:137`).

```mermaid
erDiagram
    platform_plans ||--o{ tenants : "platform_plan_id"
    tenants ||--o{ users : "tenant_id (relation)"
    tenants ||--o{ clients : "tenant_id (logico)"
    tenants ||--o{ vehicles : "tenant_id (logico)"
    tenants ||--o{ invoices : "tenant_id (logico)"
    tenants ||--o{ sellers : "tenant_id (logico)"
    tenants ||--o{ service_orders : "tenant_id (logico)"
    clients ||--o{ vehicles : "client_id"
    clients ||--o{ invoices : "client_id"
    clients ||--o{ client_status_history : "client_id"
    clients ||--o{ client_notes : "client_id"
    clients ||--o{ referrals : "indicador_client_id"
    clients ||--o{ subscriptions : "client_id"
    sellers ||--o{ seller_sales : "seller_id"
    sellers ||--o{ seller_commissions : "seller_id"
    users ||--o| sellers : "user_id"
    users ||--o| installers : "user_id"
    invoices ||--o{ payments : "invoice_id"
    invoices ||--o{ payment_links : "invoice_id"
    invoices ||--o{ dunning_executions : "invoice_id"
    invoices ||--o{ whatsapp_queue : "invoice_id"
    service_orders ||--o{ service_order_items : "service_order_id"
    service_orders ||--o{ service_order_photos : "service_order_id"
    service_orders ||--o{ service_order_checklists : "service_order_id"
    service_orders ||--o{ nps_responses : "service_order_id"
    installers ||--o{ service_orders : "installer_id"
    vehicles ||--o{ device_assignments : "vehicle_id"
    devices ||--o{ device_assignments : "device_id"
    chips ||--o| device_assignments : "chip_id"
    geofences ||--o{ geofence_vehicles : "geofence_id"
    vehicles ||--o{ geofence_vehicles : "vehicle_id"
    vehicles ||--o{ last_positions : "vehicle_id"
    vehicles ||--o{ position_history : "vehicle_id"
    dunning_rules ||--o{ dunning_steps : "dunning_rule_id"
    dunning_steps ||--o{ dunning_executions : "dunning_step_id"
    contract_templates ||--o{ contracts : "template_id"
    clients ||--o{ contracts : "client_id"
    support_tickets ||--o{ support_messages : "ticket_id"
    client_leads ||--o{ referrals : "indicado_lead_id"
```

Referências de linha das ligações citadas no diagrama:
- `tenants.platform_plan_id` FK Prisma: `schema.prisma:36` e relation `:69`.
- `users.tenant_id` FK Prisma: `schema.prisma:88` e relation `:101`.
- `vehicles.client_id`: `schema.prisma:311`; `invoices.client_id`: `:617`.
- `device_assignments.device_id/vehicle_id/chip_id`: `schema.prisma:390-392`.
- `seller_sales.seller_id`: `schema.prisma:282`; `seller_commissions.seller_id`: `:295`.
- `dunning_steps.dunning_rule_id`: `schema.prisma:902`; `dunning_executions.dunning_step_id`: `:921`.
- `nps_responses.service_order_id`: `schema.prisma:871`.
- `referrals.indicador_client_id/indicado_lead_id`: `schema.prisma:848-849`.
- `geofence_vehicles.geofence_id/vehicle_id` (unique par): `schema.prisma:1060-1061` e `@@unique` `:1064`.

## Enums do Prisma (5)

O schema declara exatamente 5 enums:

| Enum | Valores | Linha |
|------|---------|-------|
| `tenants_status` | `ativo`, `suspenso`, `cancelado`, `inativo` | `75` |
| `users_perfil` | `super_admin`, `admin`, `financeiro`, `supervisor`, `vendedor`, `instalador`, `suporte` | `107` |
| `users_status` | `ativo`, `inativo` | `117` |
| `platform_plans_plataforma` | `trackmax`, `traccar` | `142` |
| `platform_plans_status` | `ativo`, `inativo` | `147` |

Os demais campos "status/estagio/tipo" em outras tabelas são `VarChar` livres, não enums Prisma (ex.: `clients.status` é `VarChar(20)` em `schema.prisma:192`, `client_leads.estagio` é `VarChar(30)` em `:235`). Isso reflete uma escolha histórica: o enum de `clients.status` já causou bug quando faltava o valor `inativo` (registrado no MEMORY.md como migration v5_3_1), e a modelagem migrou para `VarChar` para evitar ALTERs de enum.

## Colunas customizadas relevantes (confirmadas)

Todas confirmadas no `schema.prisma`:

| Coluna | Model | Tipo | Linha | Observação |
|--------|-------|------|-------|------------|
| `referral_code` | `clients` | `VarChar(20)` unique | `183` | Programa de indicação; gerado por prefixo (RAS/TRK/MAX...) |
| `estagio` | `client_leads` | `VarChar(30)` default `novo` | `235` | Estágio do funil (novo/qualificado/proposta/negociacao/ganho/perdido); há índice `@@index([tenant_id, estagio])` em `:249` |
| `hora_agendada` | `service_orders` | `VarChar(5)` | `527` | Agenda granular; adicionado por `docker/mariadb/seeds/agenda_setup.sql` |
| `com_bateria` | `device_models` | `TinyInt` default `1` | `373` | Linha TAGMAX (TAGs BLE); acompanha `vida_util_anos:374`, `alimentacao:375`, `caracteristicas:376` |
| `fornecedor_id` | `operadoras` | `UnsignedBigInt` nullable | `452` | FK lógica para `fornecedores`; acompanha `tecnologias` (CSV) em `:453` |

## Migrations e seeds

### Sistema de migrations (PHP, via browser)

O backend PHP não versiona migrations em arquivos SQL numerados; ele as executa por um script acessado pelo navegador: **`api/migrations.php`** (renomeado de `db-update.php` porque o ModSecurity do cPanel bloqueava o nome antigo, conforme MEMORY.md). Uma tabela `rastor_migrations` rastreia o que já rodou. O script é protegido por `DB_UPDATE_TOKEN`. No deploy Docker, as migrations foram consolidadas e importadas via `docker-entrypoint-initdb.d` (init dir do MariaDB).

### Init (`docker/mariadb/init/`) — roda uma vez na criação do banco

| Arquivo | O que cria |
|---------|-----------|
| `01_schema.sql` | Schema V2 completo (todas as tabelas base + seed de super_admin e tenant demo). Corrige `users.tenant_id` nullable e ENUM de perfil com `super_admin`, remove FK de tenant |
| `02_platform_plans.sql` | Tabela `platform_plans` + os 12 planos pré-cadastrados (6 TrackMax + 6 Traccar) |
| `04_migration_v4.sql` | Tabela `installation_points` (oficinas parceiras) e ajustes v4 |
| `05_migration_v5.sql` | `geofences`, assinatura de contratos, direção em `whatsapp_history` |

> Não há `03_*` no init: o `03_super_admin.sql` foi removido por causar duplicidade (o `01_schema.sql` já faz o seed do super_admin), conforme SESSAO.md do deploy 2026-05-08.

### Seeds (`docker/mariadb/seeds/`) — dados de demonstração/produção do tenant 1

> **Removido:** a pasta `docker/mariadb/seeds/` não existe mais (commit `ca30f23`). Os seeds atuais são `backend-node/prisma/seed-base.mjs`, `seed-demo.mjs`, `seed-regua.mjs`, `seed-contrato.mjs` e `seed-precos.mjs`. A tabela abaixo é histórica.

Todos idempotentes e escopados ao tenant 1 (`RASTOR Demo`):

| Arquivo | O que popula |
|---------|-------------|
| `populate_trackmax.sql` | Dados de PRODUÇÃO TrackMax do tenant 1: modelos de rastreador, fornecedores, operadoras, APNs, pacotes de dados, tecnologias |
| `ajustes_trackmax.sql` | Pós-populate: remove modelos de outros fabricantes, define protocolo `TMAX`, recria `pacotes_mb` (1 por operadora) |
| `ajustes2_operadoras_tecnologias.sql` | Adiciona `operadoras.fornecedor_id` + `operadoras.tecnologias` (CSV) e categoria de Conexão/Dados em `tecnologias.descricao` |
| `tagmax_seed.sql` | Linha TAGMAX (TAGs BLE): colunas extras em `device_models`, operadora TAG MAX, APN `tagmax.br` |
| `plans_contracts_trackmax.sql` | 4 planos (Mensal/Trimestral/Anual/Bienal) + `contract_templates` oficiais |
| `showroom_seed.sql` | Volume de apresentação (~21.000 registros): ~600 clientes, ~1500 veículos, ~8000 faturas etc., cada registro com marcador `DEMO_SHOWROOM` para isolamento |
| `showroom_cleanup.sql` | Remove todos os registros marcados como DEMO do tenant 1 (ordem reversa de FKs) |
| `seed_vendas_ficticias.sql` | Cria 1 user vendedor por seller, liga `sellers.user_id`, distribui `clients.vendedor_id`, gera `seller_sales` + `seller_commissions` de maio/2026 |
| `payouts_create.sql` | Cria tabela `payouts` (fechamentos mensais) |
| `leads_pipeline.sql` | Estende `client_leads` (estagio, origem, valor_estimado, campos de veículo) e popula ~80 leads em 6 estágios |
| `agenda_setup.sql` | Adiciona `service_orders.hora_agendada` e popula ~30 OS para o dia seguinte entre instaladores |
| `installer_user.sql` | Cria user demo `instalador@rastor.com.br` (perfil instalador) ligado ao primeiro installer ativo |
| `dunning_create.sql` | Cria `dunning_rules`/`dunning_steps`/`dunning_executions` + régua padrão de 7 passos |
| `nps_create.sql` | Cria `nps_responses` |
| `referrals_create.sql` | Programa de indicação: gera `clients.referral_code` e cria tabela `referrals` |
| `sms_create.sql` | Cria `sms_queue` (registro local dos envios pelo gateway de SMS) |
| `asaas_gate.sql` | Gate de cobranca: `clients.provider_customer_id`, `payments.provider`/`provider_id` e a chave unica que impede pagamento duplicado |
| `showroom_visual.sql` | Curvas ricas: 60 respostas NPS (70/20/10), 40 indicações mix de status, limpa fila WhatsApp antiga |

## Tabelas órfãs / heurística de uso

**Metodologia (heurística, não prova):** para cada model do Prisma procurei referência em `backend-node/src` (via `prisma.<model>`) e nos controllers/models/services PHP (`api/`) pelo nome literal da tabela. Um model sem nenhuma referência seria candidato a órfão.

**Resultado:** todos os 56 models têm ao menos uma referência em código Node ou PHP. Não encontrei model completamente órfão. As tabelas de menor acoplamento (apenas 1 referência de cada lado) são candidatas a "baixo uso", não órfãs:

- `tracking_devices` (node: 1, php: 1) — vínculo com plataforma externa; usado só no fluxo de sync.
- `tracking_commands` (node: 1, php: 1) — comandos ao dispositivo.
- `payment_links` (node: 1, php: 1) — só no portal do cliente.
- `subscriptions` (node: 1, php: 2) — assinatura recorrente; pouco exercitada.
- `tracking_accounts` (node/php presentes) — descrita como "legacy" no próprio `TraccarClientFactory` (fonte de lookup de prioridade mais baixa).

NÃO DETERMINADO se essas tabelas de baixo uso estão de fato populadas ou exercitadas em produção; a heurística mede referência em código-fonte, não tráfego real. Também NÃO DETERMINADO o status das tabelas citadas no CLAUDE.md porém ausentes do `schema.prisma` (`audit_logs`, `api_logs`, `reports`, `files`, `sms_templates`, `plan_vehicle`, `vehicle_documents`, `user_permissions`, `user_sessions`, `client_contacts`, `rate_limits`, `billing_providers`, `technical_history`): existem na descrição PHP do banco mas não foram mapeadas no Prisma, então podem existir no banco físico sem cobertura Node.
