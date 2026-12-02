# Revisão de segurança multi-tenant — 16/09/2026

Escopo: `backend-node/` (Node 22 + Express 5 + Prisma 5, PostgreSQL em produção).
Foco: **isolamento entre empresas** (tenant A nunca lê, altera ou apaga dado do
tenant B) e **controle de acesso por perfil** dentro da empresa.
Fora do escopo desta rodada (outro responsável): `src/modules/bot/**` e
`src/modules/webhooks/**`.

Nada foi publicado: as correções estão no working tree da branch
`alfredo-main`, sem commit. O painel web (`public/`) **não** precisa de rebuild —
nenhuma correção mudou contrato de resposta que a tela consuma de forma
incompatível (ver "Efeitos visíveis na tela").

---

## 1. Metodologia

1. **Mapa da aplicação.** Leitura de `app.ts` e dos 58 `*.routes.ts`: ordem de
   montagem, prefixo de cada `Router.use(...)` e middleware aplicado. Um script
   conferiu que toda rota está coberta pelo `use` do próprio router (só as
   públicas intencionais e `/dashboard`, com middleware inline, ficam fora).
2. **Revisão manual em quatro frentes paralelas** (cadastros/estoque;
   OS/contratos/rastreamento/CRM; financeiro; integrações/sync/workers/caches),
   rota por rota: de onde vem cada id (URL, query, corpo), se a consulta filtra
   `tenant_id`, se FK do corpo é conferida, o que acontece com `tenantId` nulo
   (super_admin), o que a resposta expõe e se o perfil liberado bate com a
   intenção de negócio.
3. **Varredura estática de SQL cru**: todo `JOIN ... ON x.id = y.col` sem
   condição de empresa (`grep` por padrão, conferido linha a linha).
4. **Teste automatizado que não depende de lista manual**
   (`src/modules/isolamento-tenant.test.ts`): lê a pilha de rotas do próprio
   Express, chama **toda** rota autenticada que recebe id usando o id de um
   registro da empresa B e compara uma **impressão de todas as tabelas com
   `tenant_id` da empresa B** antes e depois. Achou 8 rotas que não estavam na
   revisão manual (DELETE respondendo 200 sem apagar — ver achado M-20).
5. **Sonda de produção só leitura e sem autenticação** (`/api/health`,
   `/api/clients/1`, `/api/admin/tenants`, `/uploads/payouts/`,
   `/uploads/ordens/...`): 401/401/404/404 como esperado; `/api/health` ainda
   devolvia `env: production` (corrigido no código, não publicado).
6. **Execução em contêineres isolados** no host de testes (PostgreSQL 16 em
   `tmpfs`, rede própria `rv-sec-net`), comparando a suíte completa do código
   ANTES das correções (snapshot do working tree no início da revisão) com o
   código DEPOIS.

O que foi confirmado como **já correto** antes desta rodada (e segue coberto por
teste): `requireAuth` relê usuário e tenant do banco a cada requisição (tenant do
JWT é ignorado); todo handler de rota de tenant recusa `tenantId` nulo com 403
(`tid()`/`ensureTenant()`), então super_admin não gera consulta sem filtro nem
`BigInt(null)`; `/admin/*` exige `super_admin` em todas as rotas; tokens públicos
(contrato 32 bytes, NPS 24 bytes, fatura 32 bytes, indicação `randomInt`) são
fortes e escopados ao registro; anexos de fechamento e de OS passam pela API com
checagem de empresa no registro **e** no nome do arquivo; a fila de WhatsApp e os
workers de sync, emissão e conferência processam empresa por empresa com a
credencial dela.

---

## 2. Achados

Severidade: **crítico** (acesso cruzado amplo sem pré-condição), **alto**
(cruza empresa ou dinheiro com pré-condição simples), **médio** (cruza com
pré-condição, ou abuso de perfil dentro da empresa com efeito financeiro/PII),
**baixo** (integridade, defesa em profundidade, higiene).

Nenhum achado **crítico** foi encontrado: não há rota que entregue ou altere
registro de outra empresa só trocando o id da URL.

### 2.1 Corrigidos

| # | Sev. | CWE | Onde (após correção) | Cenário (conceitual) | Teste que cobre |
|---|---|---|---|---|---|
| A-1 | alto | CWE-918 | `src/services/destino-permitido.ts:84` (`ehInternoV6`) | A trava de SSRF reconhecia IPv4 mapeado só na forma `::ffff:127.0.0.1`, mas o `URL` do Node normaliza para `::ffff:7f00:1`. Admin de qualquer empresa apontava integração/importador para `[::ffff:127.0.0.1]` ou `[::ffff:169.254.169.254]` e alcançava a rede interna do Docker e metadados da nuvem (e mandava a credencial da integração junto). Agora o endereço é lido em bytes (mapeado, compatível `::/96`, NAT64, multicast). | `services/destino-permitido.test.ts` ("recusa IPv4 mapeado escrito em hexadecimal…", URLs `[::ffff:…]`) |
| A-2 | alto | CWE-284 / CWE-639 | `src/modules/reajuste/reajuste.routes.ts:148` | `indices_economicos` não tem `tenant_id` (série única de IPCA). `POST /indices` fazia upsert: admin/financeiro de uma empresa reescrevia a variação de um mês publicado e inflava o reajuste proposto/aplicado em **todas** as empresas. Agora só acrescenta mês ausente (409 para mês existente); a importação do IBGE continua corrigindo. | `isolamento-tenant.test.ts` › "serie de indice (global) nao e reescrita por uma empresa" |
| A-3 | alto | CWE-639 / CWE-200 | `src/modules/dunning/dunning.worker.ts:238` e `:436` | A régua (rota `POST /dunning/run` e job diário) fazia `LEFT JOIN clients` sem empresa e cancelava com `clients.update({ where: { id } })`. Com fatura legada apontando para cliente de outra empresa (há caso real registrado em `invoices.service.ts`), a empresa X enviava WhatsApp/e-mail/SMS com nome e telefone do cliente da empresa Y e **cancelava** o cliente de Y. | `isolamento-tenant.test.ts` › "a regua de cobranca de B nao cancela cliente de A (worker)" |
| A-4 | alto | CWE-269 | `src/modules/sellers/sellers.routes.ts:23-26` | `vendedor` podia `POST/PUT/DELETE /sellers`: subir a própria `comissao` para 100% (lida por `comissao-da-ativacao.ts` para pagar), desativar colegas e reatribuir `user_id`. Agora só admin/supervisor. | "vendedor nao cria, nao edita e nao desativa vendedor…" |
| M-1 | médio | CWE-639 | `src/modules/sellers/sellers.service.ts:73`, controller `vendedorLogado` | Vendedor lia cadastro, meta, vendas e comissões (com nome do cliente de cada fatura) de qualquer colega trocando o id. Agora vê só o cadastro vinculado ao próprio `user_id`; lista filtrada; colega = 404. | "vendedor so enxerga o proprio cadastro…" + "supervisor segue gerindo vendedores" |
| M-2 | médio | CWE-285 / CWE-200 | `src/modules/dashboard/dashboard.routes.ts:25` | `GET /dashboard` (todos os perfis) entregava receita, despesa, lucro, faturamento mensal, faturas recentes com nome de cliente e ranking com comissão a instalador/suporte/vendedor. Agora o bloco financeiro sai só para admin/financeiro e o ranking para admin/financeiro/supervisor. | "painel inicial nao entrega financeiro a instalador, suporte e vendedor" |
| M-3 | médio | CWE-639 | 76 JOINs em 31 arquivos (ex.: `dashboard.service.ts:235`, `sellers.service.ts:207-208`, `reports.routes.ts:69,270`, `automations.routes.ts:141,184,264`, `service-orders.service.ts:145-163`, `support-tickets.routes.ts:61-71`, `vehicle-assembly.service.ts`, `tracking.routes.ts`, `agenda.routes.ts`, `contracts.routes.ts`, `vehicles.service.ts`, `devices.service.ts`, `geofences.*`, `nps.routes.ts`, `notifications.routes.ts`, `apns`/`pacotes-mb`, `reajuste.ts`, `mensalidade.ts`, `mrr.ts`, `faturas-recorrentes.ts`, `vigia.ts`) | SQL cru resolvia nome/CPF/placa/IMEI por `JOIN` sem `AND x.tenant_id = y.tenant_id`. A escrita já era validada, mas **dado legado** (ou importado) com vínculo cruzado fazia listagem, painel, relatório, régua e automação de WhatsApp de A exibirem/usarem dado de B. Todos receberam a condição de empresa no `ON`. | "linha LEGADA de A apontando para B nao resolve nome de B" (dashboard, OS, tickets, agenda, faturas) |
| M-4 | médio | CWE-285 | `src/modules/invoices/invoices.controller.ts:40`, `invoices.routes.ts:19` | A regra "baixa manual é só do admin" (`/cobrancas/faturas/:id/baixa-manual`) era contornada pelo financeiro com `POST /invoices/:id/pay` ou `PUT {status:'pago'}` — sem pagamento registrado, observação ou trilha — e o mesmo PUT desfazia um pagamento (fatura paga volta à régua/bloqueio). | "financeiro nao declara fatura paga (baixa manual e do admin)" |
| M-5 | médio | CWE-840 | `src/modules/service-orders/service-orders.controller.ts:63` | `PUT /service-orders/:id` aceitava `status` livre: `concluida` pulava checklist/fotos/assinatura/montagem/ativação/comissão de `/finish`; `cancelada` contornava o DELETE (admin/supervisor). Agora só `aberta/agendada/em_andamento`. | "ninguem conclui ou cancela ordem pelo PUT" |
| M-6 | médio | CWE-285 | `service-orders.controller.ts:78` | Instalador alterava `valor` (entra no fechamento do técnico), `seller_id` (desvia comissão), `installer_id`, `client_id`, `installation_point_id`. Agora 403 para esses campos; campos de campo seguem liberados. | "instalador nao muda valor, vendedor nem cliente da ordem" |
| M-7 | médio | CWE-639 | `src/modules/support-tickets/support-tickets.routes.ts:148` | `PUT /support-tickets/:id` gravava `user_id` do corpo sem conferir empresa; a listagem resolve `user_nome` por JOIN — oráculo de nome de usuário de outra empresa. | "ticket nao aceita responsavel (user_id) de B na edicao" |
| M-8 | médio | CWE-285 / CWE-20 | `src/modules/referrals/referrals.routes.ts:218` | Vendedor/supervisor creditavam recompensa de indicação com qualquer valor (negativo, enorme, NaN→500). Agora só admin, valor finito 0..100000. | "rotas administrativas e de dinheiro recusam o perfil errado" |
| M-9 | médio | CWE-285 | `src/modules/clients/clients.controller.ts:167` | Vendedor/supervisor reativavam inadimplente ou cliente excluído com `PUT {status:'ativo'}`, sem histórico (as rotas `/inactivate` e `/reactivate` são admin/financeiro). Agora mudança de status pelo PUT é só admin/financeiro; reenviar o status atual (o que a tela faz) continua aceito. | "vendedor e supervisor nao mudam status de cliente pela edicao" |
| M-10 | médio | CWE-918 | `src/services/email/email-service.ts:184` | O host SMTP cadastrado pela empresa ia direto ao nodemailer (TCP), sem a trava de SSRF: "testar" virava varredor de portas da rede interna. Agora passa por `exigirDestinoPermitido` (o SMTP da plataforma, vindo de env, fica de fora). | coberto pela regra de `destino-permitido.test.ts` |
| M-11 | médio | CWE-613 | `src/services/tracking/traccar-client-factory.ts:33` | Cache do cliente Traccar por tenant sem validade: credencial revogada/trocada ou empresa passada a modo manual seguia em uso até reiniciar o processo (sync, bloqueio da régua, comandos, "testar conexão"); `null` também ficava para sempre. Agora TTL de 60 s, `null` não é guardado e `invalidar(tenant)` é chamado ao gravar tenant/integração. Chave sempre foi o tenant — não havia mistura entre empresas. | — (comportamento temporal; revisado manualmente) |
| M-12 | médio | CWE-285 | `src/modules/sms/sms.routes.ts:148` | `POST /sms/send-bulk` (até 1000 números digitados, crédito da empresa) liberado a financeiro e suporte; o equivalente de WhatsApp é só admin. | "rotas administrativas e de dinheiro recusam o perfil errado" |
| M-13 | médio | CWE-200 | `src/modules/automations/automations.routes.ts:265` | `GET /automations/workers` (admin de empresa) devolvia o resultado global do agendador com listas de ids de **outras** empresas (falharam, sem integração, atrasadas). Agora listas viram contagem; a tela só exibe contadores. | "estado dos workers nao lista ids de outras empresas" |
| M-14 | médio | CWE-613 | `src/middleware/auth.ts:20` | `login`/`refresh` recusavam empresa suspensa, mas o JWT já emitido seguia válido até 1 h. `requireAuth` agora recusa (403) usuário de empresa não ativa, na mesma consulta que já carrega o usuário. | "empresa suspensa perde a sessao ja aberta" |
| M-15 | médio | CWE-840 | `src/modules/vehicles/vehicles.service.ts:229` | Limite `max_veiculos` do plano só era conferido na criação: cancelar N, criar N e reativar pelo PUT passava do contratado. Reativar agora confere a vaga. | revisado manualmente |
| B-1 | baixo | CWE-362 | `src/modules/contracts/contracts.routes.ts:171`; `src/modules/nps/nps.routes.ts:84` | Assinatura de contrato e resposta de NPS eram "confere e depois grava": requisições simultâneas assinavam duas vezes (sobrescrevendo nome/CPF/IP da prova) e abriam duas OS. Agora `updateMany` condicional ao estado. | "assinatura simultanea do mesmo contrato grava uma vez so" |
| B-2 | baixo | CWE-639 | `core/vinculos.ts:243+`; `dunning.routes.ts:161`; `fiscal.routes.ts:264`; `service-orders.service.ts:115`; `devices.service.ts:246`; `plans.service.ts:67`; `operadoras.routes.ts:61` | FKs do corpo gravadas sem conferir empresa (sem vazamento no dia, mas referência cruzada no banco): `dunning_rule_id`, `invoice_id`/`client_id` da nota fiscal, `device_id` da OS, `device_model_id` (aceita catálogo global), `modelo_contrato_id`, `fornecedor_id`. Seis helpers novos em `vinculos.ts`. | seção "escrita de A com id de B no corpo e recusada" (7 casos) |
| B-3 | baixo | CWE-285 | `src/modules/notifications/notifications.routes.ts:76` | Qualquer perfil criava notificação exibida à empresa inteira como aviso do sistema. Agora só admin (nenhuma tela usa o POST). | "rotas administrativas e de dinheiro recusam o perfil errado" |
| B-4 | baixo | CWE-285 | `src/modules/vehicles/vehicles.controller.ts:109` | Supervisor excluía veículo definitivamente (e da plataforma Traccar). Agora `excluir`/`excluir_api` só admin; supervisor segue inativando. | idem |
| B-5 | baixo | CWE-22 | `src/modules/whatsapp/whatsapp.routes.ts:100` | `?instance=` entrava no caminho da URL do WPPConnect (`/api/<sessao>/...`) sem validação. | revisado manualmente |
| B-6 | baixo | CWE-20 | `src/middleware/error.ts:93` | `BigInt(Number('abc'))` em quase toda rota → 500 "instabilidade" + evento no Sentry por requisição (varredura de id vira ruído de alerta). Agora 404 central. | "id que nao e numero responde 404, e nao 500" |
| B-7 | baixo | CWE-200 | `src/modules/health/health.routes.ts:29` | `/api/health` público devolvia `NODE_ENV`. Removido. | "/health nao diz em que ambiente o servidor roda" |
| B-8 | baixo | CWE-778 | `src/modules/reajuste/reajuste.routes.ts:98` | Reajuste gravado sem autor (lia `req.user`, que não existe). | revisado manualmente |
| B-9 | baixo | CWE-778 | `src/middleware/error.ts:69` | 404 para usuário autenticado não deixava rastro: varrer ids de outra empresa com token válido era silencioso. Novo evento `registro_nao_encontrado`. | ver seção 5 |
| M-20 | baixo | CWE-693 | `fornecedores`, `operadoras`, `tecnologias`, `apns`, `pacotes-mb`, `leads`, `dunning/rules`, `dunning/steps` (DELETE) | Achado **pela varredura automática**: `deleteMany({ id, tenant_id })` respondia 200 "removido" mesmo sem apagar nada (id de outra empresa ou inexistente). Não apagava dado alheio (impressão do banco intacta), mas mentia no status. Agora 404 quando `count = 0`. | "nenhuma devolve dado de B, nenhuma quebra, e o banco de B fica identico" |

### 2.2 Pendentes (não corrigidos) e por quê

| # | Sev. | CWE | Onde | Cenário | Por que ficou pendente |
|---|---|---|---|---|---|
| P-1 | médio | CWE-639 / CWE-285 | `service-orders.routes.ts:12` (`broad`), `service-orders.service.ts` list/show, anexos | Instalador lê **todas** as OS da empresa, com CPF/telefone do cliente e a foto de onde o rastreador foi escondido. | Restringir a "OS atribuída a mim" depende de todo instalador ter `installers.user_id` vinculado; sem esse cadastro o app do técnico pararia de funcionar. Decisão de negócio + saneamento de cadastro. |
| P-2 | médio | CWE-841 | `service-orders.service.ts` (concluir), `agenda.routes.ts` (`/agenda/os/:id/start`) | OS concluída pode ser reaberta e concluída de novo, reenviando WhatsApp ao cliente a cada vez; checklist, fotos e assinatura continuam editáveis após concluir. | Mudança de fluxo operacional (quem pode reabrir, auditoria); precisa de validação com o dono. |
| P-3 | médio | CWE-285 | `dunning.routes.ts:28` | Financeiro cria/ativa régua com ações `bloquear`/`cancelar` e roda `POST /dunning/run` real. | A confirmar se é intenção de negócio (o financeiro opera a régua hoje). |
| P-4 | médio | CWE-522 | `integrations.routes.ts` PUT + `/test`; workers Efí/Inter/Cora | Admin troca só a `url` de uma integração e aciona "testar": a chave guardada é enviada ao host novo. Ator é o admin da própria empresa (impacto em sessão roubada). | Exige desenho (pedir o segredo de novo ao trocar host, ou allowlist por gateway) e mexe na tela de Integrações. |
| P-5 | médio | CWE-287 | `client-portal.routes.ts` | Portal autentica com token da EMPRESA (embutido no app) + CPF do cliente: quem extrair o token lê faturas de qualquer cliente cujo CPF conheça (limite 200/5 min por token). | Mudança de protocolo do app de rastreamento; fora do alcance de correção pontual. |
| P-6 | médio | CWE-312 / CWE-200 | `apns.routes.ts` | Senha de APN em texto puro e devolvida a supervisor. | Normalmente é dado público de operadora; cifrar exige migração e ajuste de tela. |
| P-7 | baixo | CWE-285 | `clients.controller.ts` | Vendedor edita `valor_mensal`, `desconto` e `vendedor_id` de qualquer cliente; `/clients/:id/payments` aberto a vendedor; `findOrFail` enxerga cliente `excluido`. | A confirmar intenção comercial. |
| P-8 | baixo | CWE-285 | `leads.routes.ts`, `agenda.routes.ts` | Vendedor apaga/reatribui qualquer lead; instalador reordena agenda de outras OS e repete `confirm-d1` (WhatsApp duplicado). | A confirmar ("vendedor só vê os seus"?). |
| P-9 | baixo | CWE-639 / CWE-840 | `plates.routes.ts:129` | Cache de consulta de placa é global: empresa B recebe de graça (sem franquia) a consulta paga por A, com chassi. | Mudança de cobrança/produto. |
| P-10 | baixo | CWE-20 / CWE-840 | vários (`devices`, `chips`, `operadoras`…) ; `vehicle-assembly.service.ts` | `status` como texto livre; montagem não confere status do rastreador/chip. | Integridade, sem cruzar empresa. |
| P-11 | baixo | CWE-287 | `contracts.routes.ts` (assinatura pública) | CPF digitado na assinatura não é comparado ao do cliente; PDF público serve contrato cancelado. | Regra jurídica a definir. |
| P-12 | baixo | CWE-799 | `referrals.routes.ts` (público) | Indicação pública sem deduplicação (spam/fraude de recompensa); rate limit falha aberto se o banco cair (`core/security.ts:66`). | Já conhecido; mudança de política. |
| P-13 | baixo | CWE-200 | `empresa.routes.ts:97` | Financeiro recebe `api_email`/`integ_smtp_usuario` decifrados em `GET /empresa`. | Ajuste de tela de Cadastro da Empresa. |
| P-14 | baixo | CWE-204 | `users.service.ts` | E-mail é único no sistema inteiro: cadastrar e-mail já usado em outra empresa responde 422 "duplicado" — confirma existência. | Unicidade global é requisito do login por e-mail. |
| P-15 | baixo | CWE-367 | `destino-permitido.ts` | DNS rebinding entre validação e conexão (documentado no próprio arquivo). | Exige conectar no IP validado. |
| P-16 | info | CWE-602 | `frontend/` | Painel web sem guarda de rota por perfil (só esconde menu). | A autorização real está no backend; esta rodada garantiu o backend. |

Recomendação operacional ligada a M-3/A-3: rodar em produção uma consulta de
integridade (`invoices`, `service_orders`, `support_tickets`, `device_assignments`,
`vehicles` cujo FK aponte para registro de outro `tenant_id`) e corrigir as linhas
legadas — os JOINs agora escondem o dado alheio, mas a linha continua errada.

---

## 3. Matriz de autorização (resumo)

`requireAuth` em tudo que não é público; `requireTenant` em toda rota de empresa;
`super_admin` não passa em nenhuma rota de empresa (nenhum `requireProfile` o
inclui, exceto `/auditoria`, que o trata explicitamente).

| Área | admin | financeiro | supervisor | vendedor | instalador | suporte |
|---|---|---|---|---|---|---|
| `/users`, `/plans`, `/contracts`, `/sync`, `/migration`, `/integrations`, `/settings`, `/automations`, `/whatsapp`, `/bot/config` | ✔ | – | – | – | – | – |
| `/empresa` | ✔ | ✔ (P-13) | – | – | – | – |
| `/invoices`, `/cobrancas`, `/expenses`, `/cashflow`, `/payouts`, `/fiscal`, `/reajustes`, `/indices`, `/dunning`, `/billing/asaas` | ✔ | ✔ (baixa/“pago” só admin — M-4; gateway só admin) | – | – | – | – |
| `/clients` CRUD | ✔ | ✔ | ✔ (status só admin/fin — M-9) | ✔ (idem) | – | – |
| `/vehicles`, `/devices`, `/chips`, `/vehicle-assembly`, cadastros de estoque, `/geofences`, `/installers`, `/installation-points` | ✔ | – | ✔ (exclusão definitiva de veículo só admin — B-4) | – | – | – |
| `/sellers` | ✔ | comissões: pagar | ✔ gerir | **só o próprio cadastro, leitura** (A-4, M-1) | – | – |
| `/service-orders`, `/agenda` | ✔ | – | ✔ | – | ✔ (sem valor/vendedor/cliente — M-6; P-1) | – |
| `/leads`, `/referrals` | ✔ | – | ✔ | ✔ (crédito só admin — M-8) | – | – |
| `/support-tickets` | ✔ | – | – | – | – | ✔ |
| `/sms` | ✔ | ✔ (envio em massa só admin — M-12) | – | – | – | ✔ (idem) |
| `/dashboard` | completo | completo | sem financeiro | sem financeiro e ranking | idem | idem (M-2) |
| `/notifications` | ✔ criar | ler | ler | ler | ler | ler (B-3) |
| `/admin/*` | – | – | – | – | – | – (só super_admin) |

---

## 4. Assíncrono, filas e caches

- **Agendador** (`workers/agendador.ts`): todos os jobs revisados iteram empresa a
  empresa e carregam credencial daquela empresa (`fila-whatsapp`,
  `fila-plataforma`, `sync-posicoes/eventos/cadastros`, `faturas-recorrentes`,
  `emissao-das-recorrentes`, `conferir-*`, `retencao-de-dados`,
  `certificados-de-gateway`). Única mistura encontrada: a **régua** (A-3), por
  JOIN sem empresa — corrigida.
- **Filas em banco** (`whatsapp_queue`, `fila_de_sincronizacao`): consumo por
  `tenant_id`; coberto por `seguranca.filas.test.ts`.
- **Caches em memória**: `TraccarClientFactory` (por tenant; sem validade — M-11,
  corrigido); `cache-de-token` de gateway (chave gateway+tenant), sessões
  CaptureServices (por tenant), transporter SMTP (chave inclui impressão da
  senha), dispatcher mTLS — todos corretos. `plate_cache` é tabela global (P-9).
- **Estado exposto**: `/automations/workers` vazava ids de outras empresas (M-13).
- **Rate limit**: chaves por IP/e-mail/token; tabela global; falha aberta se o
  banco cair (já conhecido, P-12).
- Não há Redis nem WebSocket no backend.

---

## 5. Registro de acesso negado

Já existia (`middleware/error.ts`): evento `acesso_negado` (warn) para todo
`HttpError` 401/403/429 — método, rota sem query, IP real, usuário, tenant,
perfil, user-agent; sem corpo nem token.

Acrescentado nesta rodada:

- `registro_nao_encontrado` (warn) para **404 de usuário autenticado** — é a
  resposta dada ao id de outra empresa (igual a inexistente, de propósito).
  Distinguir "de outra empresa" exigiria consulta extra sem filtro de tenant;
  o sinal de varredura é a sequência de 404 do mesmo `usuario_id`.
- `id_ilegivel` (warn) para id não numérico (antes 500 + Sentry).
- Recusas de `vinculos.ts` (FK de outra empresa no corpo) saem como 404 e entram
  no mesmo evento.

Busca sugerida em produção: `docker compose logs api | grep -E '"evento":"(acesso_negado|registro_nao_encontrado)"'`.

---

## 6. Testes

Arquivo novo: `backend-node/src/modules/isolamento-tenant.test.ts` (67 testes),
faixa de IP `FAIXA_ISOLAMENTO_TENANT`, limpeza por `tenant_id` com guarda contra
filtro vazio e verificação de que a empresa de teste não ficou no banco.

- **Varredura automática**: todas as rotas autenticadas com id (lidas da pilha do
  Express; >120 alvos) chamadas com id de B — nenhuma pode devolver texto de B
  (nome, CPF, IMEI, ICCID, placa, token), responder 5xx ou aceitar escrita; e a
  impressão de **todas** as tabelas com `tenant_id` de B tem de ser idêntica
  antes e depois.
- **id-1 / id / id+1** de registros de A tentados com token de B.
- **35 listagens** de A sem nenhum dado de B.
- **Escrita com FK de B no corpo** (7 casos) conferida no banco.
- **Dado legado cruzado** (fatura/OS/ticket de A apontando para B) não aparece
  em painel, OS, tickets, agenda, faturas; régua de B não cancela cliente de A.
- **Perfis**: vendedor/instalador/suporte/financeiro/supervisor (casos das
  seções M e B), com controles positivos (admin e supervisor continuam podendo).
- **Estado compartilhado**: série de índice, workers, empresa suspensa, corrida
  de assinatura; id ilegível; `/health`.
- `services/destino-permitido.test.ts`: IPv6 mapeado/compatível/NAT64/multicast.

Execução: contêineres isolados no host de testes, PostgreSQL 16 em tmpfs, banco
recriado do zero (`db:schema`, `db:migrar`, `db:semear`, `db:semear:demo`).

### Resultados

| Rodada | tsc | lint (teto 203) | vitest |
|---|---|---|---|
| **Antes** (snapshot do working tree no início da revisão) | — | 201 avisos | 188 arquivos: 180 ok / 8 falhos · 2114 testes: 2106 ok / 8 falhos |
| **Depois** (com as correções) | 0 erros | 200 avisos, 0 erros | 189 arquivos: 181 ok / 8 falhos · 2193 testes: 2185 ok / 8 falhos |
| Testes novos rodando contra o código **antes** | — | — | `isolamento-tenant` + `destino-permitido`: **28 falham** / 49 passam |
| Testes novos rodando contra o código **depois** | — | — | 77/77 passam (o arquivo novo rodou duas vezes seguidas sem sobra no banco) |

Os 8 arquivos falhos são **os mesmos nas duas rodadas** (`comm` entre as
listas: nenhuma falha nova, nenhuma sumida) e são de ambiente, não de código:
`fim-de-linha-do-host` (sem `git` no contêiner), `portabilidade` (delta
`2026-09-16-empresa-62-e-sandbox.sql` de outro trabalho fora do `.manifesto`),
`waf-historico` (2), `tenants.module` (catálogo sem pacote `nfe` no seed),
`fluxo-de-ponta-a-ponta` (2 + limpeza), e `assinatura-do-app` /
`service-orders.campo` / `rotas-com-tela`, que importam `mobile/src` — com
`mobile/` copiado, esses três passam nas duas versões (158 testes de
`service-orders` + `rotas-com-tela` + `fluxo`, mesmo resultado antes e depois).

Duas guardas existentes foram ajustadas por consequência direta das correções:
`config/nome-de-cliente-por-empresa.test.ts` (lista `AINDA_ABERTO` de junções
sem empresa zerada — a dívida declarada foi quitada) e a varredura de
`isolamento-tenant.test.ts` pegou um erro de sintaxe SQL introduzido e corrigido
durante a própria revisão (`geofences.routes.ts`).

---

## 7. Efeitos visíveis na tela (sem rebuild necessário)

- Vendedor: botões de criar/editar/excluir em Vendedores passam a receber 403;
  a lista mostra só o próprio cadastro.
- Financeiro: "dar baixa" em Faturas passa a receber 403 (usar Cobranças › baixa
  manual com admin).
- Instalador/suporte/vendedor: painel inicial mostra R$ 0,00 e listas vazias nos
  cartões financeiros (a tela já trata campo nulo).
- Reajustes: "gravar mês" em mês que já existe responde 409 com explicação.
- Suporte/financeiro: SMS em massa passa a 403.
