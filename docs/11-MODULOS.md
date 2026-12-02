> Revalidado contra o código em 2026-09-16: rotas, perfis, jobs e estado de produção abaixo foram conferidos. As referências `arquivo:linha` herdadas da fotografia de 05/08/2026 (commit `8ab369d`) podem estar deslocadas — confie no nome do arquivo e da rota, não no número da linha. Lista completa de rotas: `docs/arquitetura/arquitetura-rastor.json` (`api.modulos`).
>
> Itens marcados "produção (levantamento de 16/09/2026)" vêm da VPS e **não são verificáveis no código**.

# 11 — Módulos criados à parte (roadmap v6.3 e auxiliares)

Fichas dos módulos de gestão que evoluíram no backend Node (roadmap v6.3) e dos módulos auxiliares de integração. Cada ficha traz propósito, stack/arquivos, conexão com o núcleo, fluxo de dados e estado real. Visão geral em `01-ARQUITETURA.md`.

**Convenção de estado:** `EM USO` (funciona ponta a ponta), `PARCIAL` (implementado, mas depende de peça ausente para produção real), `DEMO/SEED` (existe com dados de showroom).

**Nota transversal sobre disparos:** vários módulos (régua, NPS, agenda D-1) **enfileiram** mensagens em `whatsapp_queue`. Existe um worker que consome essa fila — `backend-node/src/workers/fila-whatsapp.ts`, a cada 30 s pelo agendador (`workers/agendador.ts`), com retentativa e backoff; nasce ligado por padrão (`WORKER_FILA_WHATSAPP`). Produção (levantamento de 16/09/2026): o job está **desligado**, então a fila só anda por `POST /api/automations/process-whatsapp-queue`. Mensagem de empresa sem integração de WhatsApp cadastrada não sai de jeito nenhum. E-mail via SMTP e bloqueio via Traccar disparam de fato quando o tenant tem a integração configurada.

---

## 1. Indicadores SaaS / Strategic (`GET /reports/strategic`)

- **Propósito:** quadro estratégico de métricas SaaS: MRR, ARR, ARPU, LTV, CAC, Payback, Churn 3m/6m/12m, série mês a mês e retention cohort 12m.
- **Stack/arquivos:** endpoint dentro do módulo reports, `backend-node/src/modules/reports/reports.routes.ts:233` (`reportsRouter.get('/reports/strategic', requireProfile('admin','financeiro'), ...)`, comentário do contrato em `:220`). Página `frontend/src/pages/Strategic.jsx`, rota `frontend/src/App.jsx:134` (`strategic`).
- **Conexão com o núcleo:** consome `clients` (status, `valor_mensal`, `created_at`), comissões e marketing para CAC. Cálculos descritos em `memory/arquivo/SESSAO-ate-2026-09-16.md` (Item 1): MRR = soma de `valor_mensal` dos ativos; LTV = ARPU × tempo médio de vida; série via `WITH RECURSIVE`; cohort de 12 meses.
- **Fluxo:** leitura agregada por SQL, sem escrita. Requer perfil `admin` ou `financeiro`.
- **Estado:** EM USO / DEMO. Validado com dados de showroom (MRR ~R$ 81 mil, ARR ~R$ 972 mil), `memory/arquivo/SESSAO-ate-2026-09-16.md`.

---

## 2. Funil de Vendas / Leads (`/leads`)

- **Propósito:** pipeline kanban de 6 estágios (`novo → qualificado → proposta → negociacao → ganho/perdido`), com conversão lead→cliente em um clique.
- **Stack/arquivos:** `backend-node/src/modules/leads/leads.routes.ts` (router com `requireProfile('admin','supervisor','vendedor')` em `:16`; enums de estágio, origem e motivo de perda em `:18`-`:20`). Página `frontend/src/pages/Leads.jsx`, rota `frontend/src/App.jsx:92`. Tabela `client_leads` estendida (`estagio`, `origem`, `valor_estimado`, `motivo_perda`, `client_id`, `data_conversao`), ver `memory/project_estado_v6_3.md:84`.
- **Conexão com o núcleo:** `convert` cria um registro em `clients` a partir do lead e marca o lead como `ganho` com `client_id` (`memory/arquivo/SESSAO-ate-2026-09-16.md` Item 2). Endpoints incluem `/leads`, `/leads/funnel`, `/leads/:id/transition`, `/leads/:id/convert` (`memory/project_estado_v6_3.md:72`).
- **Fluxo:** CRUD + transição de estágio + métricas de funil (stages, origem, vendedor, win rate).
- **Estado:** EM USO / DEMO (81 leads de showroom em 6 colunas, `memory/project_estado_v6_3.md`).

---

## 3. Régua de Cobrança / Dunning (`/dunning`)

- **Propósito:** automação de cobrança por passos temporais (D-3 a D+30) em canais WhatsApp/e-mail/SMS/sistema.
- **Stack/arquivos:** `backend-node/src/modules/dunning/dunning.routes.ts`. Router com `requireProfile('admin','financeiro')` (`:27`). Três tabelas: `dunning_rules`, `dunning_steps`, `dunning_executions` (modelo descrito em `:1`-`:13`). Página `frontend/src/pages/Dunning.jsx`, rota `frontend/src/App.jsx:113`.
- **Conexão com o núcleo:** a lógica mora em `dunning.worker.ts`, chamada por `POST /dunning/run` e pelo job diário. Percorre `invoices` pendentes/atrasadas, calcula `dias_offset` vs vencimento e executa passos ainda não registrados para a fatura (os já executados são carregados de uma vez de `dunning_executions`; um passo roda uma vez por fatura). Ações por canal (`executarAcao`): `whatsapp` enfileira em `whatsapp_queue`, `email` envia por SMTP, `sms` envia pelo gateway SMS TrackMax, `sistema` bloqueia rastreadores (`blockClientDevices` em `dunning.bloqueio.ts`, via `TraccarService.safeUpdateDeviceAttrs`) ou marca `clients.status='cancelado'`. Pagamento confirmado por webhook reativa (`dunning.reativacao.ts`).
- **Fluxo:** CRUD de regras e passos + `run` (com `dry_run` opcional) + `/dunning/executions` (log) + `/dunning/stats` (KPIs).
- **Estado:** EM USO, com ressalva. O worker da fila de WhatsApp existe desde 19/08/2026, e **há job diário** chamando `run` (`workers/agendador.ts`, job `regua-cobranca`, padrão 09:00). O job nasce DESLIGADO (`WORKER_REGUA_COBRANCA=false`) porque a primeira execução alcança todo o passivo de uma vez, sem desfazer — ligar é decisão de quem opera. Produção (levantamento de 16/09/2026): o job `regua-cobranca` está **desligado**.

---

## 4. Agenda + Roteirização + App do Instalador (`/agenda`)

- **Propósito:** agenda de ordens de serviço por instalador, otimização de rota e app de campo para o instalador.
- **Stack/arquivos:** `backend-node/src/modules/agenda/agenda.routes.ts`, router com `requireProfile('admin','supervisor','instalador')` (`:26`). Endpoints: `/agenda/me` (`:53`), `/agenda/os/:id/start` (`:107`), `/agenda/os/:id/finish` (`:132`), `/agenda` (`:165`), `/agenda/week` (`:206`), `/agenda/optimize` (`:263`), `/agenda/reorder` (`:310`), `/agenda/confirm-d1` (`:343`). Coluna nova `service_orders.hora_agendada`. Web: `frontend/src/pages/Agenda.jsx`, rota `frontend/src/App.jsx:107`. Mobile: `InstallerStack` para perfil `instalador` com `InstallerHomeScreen` e `InstallerOSDetailScreen` (`memory/project_estado_v6_3.md:130`-`:135`).
- **Conexão com o núcleo:** `optimize` ordena OS por endereço (alfabético) e atribui horários sequenciais 08:00, 09:00… (comentário `:8`-`:11`). `confirm-d1` enfileira lembretes em `whatsapp_queue` para clientes do dia (`:12`-`:13`). `finish` dispara `enqueueNpsForOS` automaticamente (import em `:23`, ver módulo NPS).
- **Fluxo:** listagem dia/semana → otimização/reorder → instalador inicia e conclui OS → NPS enfileirado.
- **Estado:** PARCIAL. Backend e telas EM USO com seed (30 OS para amanhã). Roteirização é por proximidade alfabética de endereço, **sem GPS real** (`:9`-`:11`). App do instalador **não empacotado** (eas build pendente). A confirmação D-1 depende do worker de WhatsApp, que passou a existir em 19/08/2026 — falta só a empresa cadastrar a integração.

---

## 5. NPS pós-OS (`/nps`, público `/portal/nps/:token`)

- **Propósito:** pesquisa de satisfação automática ao concluir uma OS.
- **Stack/arquivos:** `backend-node/src/modules/nps/nps.routes.ts`. Router público `npsPublicRouter` com `GET/POST /portal/nps/:token` (`:21`, `:71`). Router admin `npsRouter` com `requireProfile('admin','supervisor','suporte')` (`:94`), `GET /nps/stats` (`:97`) e `GET /nps` (`:156`). Tabela `nps_responses` (token único 48 hex, nota, comentário, `whatsapp_enviado`). Web: `frontend/src/pages/Nps.jsx` (admin, rota `App.jsx:126`) e `frontend/src/pages/NpsRespond.jsx` (público, rota `App.jsx:75`).
- **Conexão com o núcleo:** helper exportado `enqueueNpsForOS(tenantId, serviceOrderId)` (`:186`) é chamado por `agenda/os/:id/finish`. Cria `nps_responses` pendente com token `crypto.randomBytes(24)` (`:211`) e enfileira WhatsApp com link `/portal/nps/<token>` (`:229`). `stats` calcula nps_score = (promotores − detratores)/respondidos (`:137`).
- **Fluxo:** OS concluída → NPS criado + WhatsApp enfileirado → cliente responde 0-10 na página pública → admin vê KPIs/histograma.
- **Estado:** PARCIAL. Registro e resposta EM USO. O convite via WhatsApp é enfileirado e o worker `fila-whatsapp` o entrega quando ligado e com integração cadastrada (em produção o worker está desligado — levantamento de 16/09/2026). NPS por e-mail para quem não tem WhatsApp continua não implementado. Seed: 60 respostas, score 60.

---

## 6. Programa de Indicação / Referrals (`/referrals`, público `/portal/indique/:code`)

- **Propósito:** indicação boca a boca; cada cliente tem um código; o indicado vira lead.
- **Stack/arquivos:** `backend-node/src/modules/referrals/referrals.routes.ts`. Router público `referralsPublicRouter` com `GET /portal/indique/:code` (`:25`) e o POST da landing (`:52`). Router admin com `/referrals/stats` (`:118`), `/referrals` (`:182`), `POST /referrals/:id/credit` (`:215`), `PUT /referrals/:id` (`:243`), `GET /referrals/code/:client_id` (`:261`). Tabela `referrals` + coluna `clients.referral_code` UNIQUE. Web: `frontend/src/pages/Referrals.jsx` (admin, `App.jsx:93`) e `frontend/src/pages/ReferralLanding.jsx` (público, `App.jsx:76`).
- **Conexão com o núcleo:** a landing valida o código contra `clients.referral_code` de um cliente `ativo` (`:29`), puxa branding do tenant (`tenants.empresa_nome`, `tenant_settings.empresa_logo_url`, `:35`-`:42`), e o submit cria `client_leads` com `origem='indicacao'` + registro em `referrals` (`:6`-`:9`). `credit` aplica a recompensa e move status para convertido.
- **Fluxo:** cliente compartilha link → indicado preenche → lead + referral pendente → admin credita recompensa.
- **Estado:** PARCIAL. Fluxo EM USO / DEMO (40 indicações no showroom). A **recompensa não vira desconto em fatura** automaticamente; é só registro/observação (`memory/project_estado_v6_3.md:105`).

---

## 7. Fechamentos / Payouts (`/payouts`)

- **Propósito:** fechamento mensal financeiro de vendedores e técnicos (comissões e pagamentos), com anexos de comprovante e nota fiscal.
- **Stack/arquivos:** `backend-node/src/modules/payouts/payouts.routes.ts`. Router com `requireProfile('admin','financeiro')` (`:33`). Endpoints: `GET /payouts/preview`, `GET /payouts`, `POST /payouts/generate`, `POST /payouts`, `PUT /payouts/:id`, `DELETE /payouts/:id`, `POST /payouts/:id/upload-comprovante`, `POST /payouts/:id/upload-nf`, `GET /payouts/:id/comprovante`, `GET /payouts/:id/nf` (os anexos só saem pela API; o nginx nega `/uploads/payouts/`). Uploads via `multer` para `UPLOADS_DIR/payouts` (`:35`-`:37`), MIME permitido PDF/PNG/JPG/WEBP (`:39`-`:45`). Tabela `payouts` com unique `(tenant_id, tipo, pessoa_id, periodo)`. Web: `frontend/src/pages/Fechamentos.jsx`, rotas `fechamentos/vendedores`, `fechamentos/tecnicos`, `fechamentos/indicadores`, `fechamentos/pontos`.
- **Conexão com o núcleo:** `generate` agrega valores por pessoa no período (comissões de vendedores, serviços de técnicos) e cria/atualiza `payouts` idempotentemente sem sobrescrever comprovantes/status já anexados (`:11`-`:14`).
- **Fluxo:** preview do mês → gerar/atualizar → anexar comprovante e NF → controle de status.
- **Estado:** EM USO. Requer `UPLOADS_DIR` gravável (`/app/storage/uploads` no container; volume `rastor_uploads` em `docker-compose.yml`).

---

## 8. Portal do Cliente (`/portal/*`, público)

- **Propósito:** API pública para o app/portal do cliente final consultar faturas, segunda via, pagamentos e assinatura.
- **Stack/arquivos:** `backend-node/src/modules/client-portal/client-portal.routes.ts`. Montado antes da cadeia de auth (`backend-node/src/app.ts`). Endpoints: `POST /portal/auth`, `GET /portal/invoices`, `/portal/invoices/:id`, `/portal/invoices/:id/segunda-via`, `/portal/payments`, `/portal/subscription`. À parte, sem `X-Tenant-Token`: `GET /portal/fatura/:token` (`fatura-publica.routes.ts`, link da fatura enviado ao cliente, montado antes do portal em `app.ts`).
- **Conexão com o núcleo:** autenticação por headers `X-Tenant-Token` (hash SHA-256 contra `tenants.portal_api_token_hash`) + `X-Client-Doc` (CPF/CNPJ) (`:43`-`:50`). Rate limit em duas dimensões: 60/IP/5min e 200/token/5min (`:28`, `:39`). A segunda via usa `AsaasService` (import `:10`), decifrando o token de cobrança do tenant.
- **Fluxo:** app autentica com token do tenant + documento do cliente → lê faturas/pagamentos → gera segunda via (boleto/PIX/link).
- **Estado:** EM USO. Documentação de contrato externa em `docs/API_PORTAL_CLIENTE.md`.

---

## 9. Bulk Import (`POST /admin/bulk-import`)

- **Propósito:** importação em lote (super_admin) de veículos, clientes, dispositivos e chips para qualquer tenant.
- **Stack/arquivos:** `backend-node/src/modules/bulk-import/bulk-import.routes.ts`. Router `super_admin` (`:10`). Body `{ tenant_id, entity, rows }`, entidades `vehicles|clients|devices|chips` (`:20`-`:27`). Whitelist de campos por entidade (`ALLOWED_FIELDS`, `:29`-`:34`). Web: `frontend/src/pages/BulkImport.jsx`, rota `App.jsx:87` (`admin/bulk-import`).
- **Conexão com o núcleo:** verifica duplicatas por `placa`/`cpf_cnpj`/`imei`/`iccid` e retorna `{ imported, skipped, errors, errorDetails }` (`:16`-`:17`). Escreve nas tabelas de negócio do tenant alvo.
- **Fluxo:** frontend faz o parse do CSV/TSV e envia `rows` já estruturadas; o backend filtra campos, deduplica e insere.
- **Estado:** EM USO (super_admin). O parsing de planilha e mapeamento de colunas ficam no frontend.

---

## 10. Migração e Sync com plataforma de rastreamento (`/migration`, `/sync`)

- **Propósito:** conectar o tenant a uma plataforma de rastreamento (Traccar v5/v6 ou TrackMax), migrar dados de lá e sincronizar veículos/dispositivos/posições.
- **Stack/arquivos:**
  - **Sync:** `backend-node/src/modules/sync/sync.routes.ts`, router `requireProfile('admin')` (`:11`). `GET /sync/status` retorna "modo manual" se `tenants.modo_operacao !== 'api'` (`:29`), senão monta `TraccarClientFactory.forTenant` e conta veículos/clientes/dispositivos (`:38`). Web: `frontend/src/pages/Sync.jsx`, rota `App.jsx:143`.
  - **Migração:** `backend-node/src/modules/migration/migration.routes.ts`, router `requireProfile('admin')` (`:12`). Catálogo de plataformas em `:19`; endpoints `/migration/platforms` (`:189`), `/migration/test-connection` (`:211`), `/migration/read-tables` (`:240`), `/migration/rastor-tables` (`:265`), `/migration/mapping` (`:290`), `/migration/execute` (`:308`). Web: `frontend/src/pages/Migration.jsx`, rota `App.jsx:88` (`admin/migration-api`).
- **Conexão com o núcleo:** ambos usam a plataforma externa via `TraccarClientFactory`/`httpRequest` (`sync.routes.ts:7`-`:8`, `migration.routes.ts:8`). Sync escreve datas normalizadas em UTC ISO8601 (`utcIso8601`, `sync.routes.ts:8`). É o ponto onde o RASTOR de fato conversa com Traccar/TrackMax; ele consome, não recebe GPS.
- **Fluxo (migração):** listar plataformas → testar conexão → ler tabelas de origem → mapear para tabelas RASTOR → executar. **Fluxo (sync):** endpoints `GET /sync/status`, `POST /sync/test`, `/sync/clients`, `/sync/geofences`, `/sync/device`, `/sync/execute`, `/sync/platform-user`. Além das rotas manuais há os jobs `sync-posicoes`, `sync-eventos`, `sync-cadastros` e `fila-plataforma` (em produção só `fila-plataforma` está ligado — levantamento de 16/09/2026). Escrita na plataforma respeita `TRACKING_SOMENTE_LEITURA`.
- **Estado:** EM USO para tenants em `modo_operacao='api'`. Desabilitado em modo manual. Depende de credenciais de plataforma configuradas no tenant (ver `10-COMPATIBILIDADES.md`).

---

## Resumo de estado e pendências reais

| Módulo | Estado | Pendência real |
|---|---|---|
| Indicadores SaaS | EM USO/DEMO | — (leitura pura) |
| Funil / Leads | EM USO/DEMO | — |
| Régua / Dunning | EM USO | Job diário `regua-cobranca` existe mas está desligado em produção; WhatsApp depende do job `fila-whatsapp` (desligado em produção) |
| Agenda + App Instalador | PARCIAL | Sem GPS real; app não empacotado; D-1 depende de worker |
| NPS | PARCIAL | Convite WhatsApp depende de `fila-whatsapp` ligado + integração; NPS por e-mail ausente |
| Indicação / Referrals | PARCIAL | Recompensa não vira desconto em fatura |
| Fechamentos / Payouts | EM USO | Requer `UPLOADS_DIR` gravável |
| Portal do Cliente | EM USO | — |
| Bulk Import | EM USO | Parse de planilha no frontend |
| Migração / Sync | EM USO (modo api) | Requer credenciais de plataforma |

Pendências transversais (revisadas em 16/09/2026): (1) worker de `whatsapp_queue`, (2) job diário da régua, (3) job de faturas recorrentes e a auditoria **existem no código** (`workers/fila-whatsapp.ts`, job `regua-cobranca`, `workers/faturas-recorrentes.ts`, módulo `auditoria` + trilha) — os três jobs estão desligados em produção. Continuam pendentes: (4) publicação do app (mobile não publicado), (5) recompensa de indicação como desconto em fatura, push e NPS por e-mail.
