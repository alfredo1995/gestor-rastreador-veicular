# Auditoria de Isolamento Multi-Tenant / IDOR / BOLA / Broken Access Control

**Data:** 29/09/2026
**Escopo:** `backend-node/` — 58 módulos de rota + middlewares + workers + rotas públicas.
**Método:** leitura de código (read-only). Cada achado foi verificado no fonte; nada
saiu só de `grep`. Nenhum arquivo de código foi alterado. Este relatório é a única
escrita.

---

## Veredito geral

**O isolamento entre empresas é FORTE.** Não foi encontrado nenhum gap de
isolamento explorável (0 CRÍTICO, 0 ALTO, 0 MÉDIO de IDOR/BOLA). A cobertura foi
exaustiva: os 58 módulos foram lidos, mais os middlewares de auth/tenant/perfil,
o núcleo de permissões, os helpers de vínculo, os workers, os downloads de
arquivo e todas as rotas públicas (portal, webhooks, bot, assinatura de contrato).

O modelo de segurança está **centralizado e disciplinado**, e a razão de ele
resistir é estrutural, não sorte:

1. **`req.auth.tenantId` nunca vem do request.** Sai do JWT (`sub`) → linha do
   usuário no banco → `user.tenant_id` (`middleware/auth.ts`). Token forjado
   dizendo pertencer a outra empresa é ignorado — o teste
   `seguranca.multitenant.test.ts` prova isso.
2. **Padrão único para id do request:** `findFirst({ where: { id, tenant_id } })`
   antes de qualquer `update`/`delete`; um `update({ where: { id } })` cru só
   aparece **depois** de uma leitura escopada na mesma função. FK vinda do corpo
   passa por `core/vinculos.ts` (`exigir*DoTenant`). Escopo por dono
   (vendedor/técnico) por `core/escopo-do-dono.ts` (`soODono`).
3. **Rotas de plataforma cross-tenant** (`/admin/*`) são todas fechadas por
   `requireProfile('super_admin')`, que **não tem bypass** — nem por perfil, nem
   pela caixinha de permissão (`liberadoPelaPermissao` recusa lista só-de-admin).
4. **Suíte de teste madura e automática** já existe: `isolamento-tenant.test.ts`
   percorre a pilha do Express e ataca TODA rota autenticada com id do vizinho,
   provando no banco que nada de B foi lido nem alterado.

As únicas observações são de **robustez de teste** e **configuração** (abaixo),
não brechas ativas.

---

## Achados por risco

### CRÍTICO
Nenhum.

### ALTO
Nenhum.

### MÉDIO
Nenhum de isolamento em produção. Registra-se um ponto de **robustez da suíte
de teste** (não é vulnerabilidade viva):

#### M1 — Ponto cego no detector de vazamento do sweep automático
- **Arquivo:** `src/modules/isolamento-tenant.test.ts:286-294` (`problemaDa`) e
  `:47` / `:82-84` (lista `segredosB` / `semSegredoDeB`).
- **O que é:** a varredura automática de rotas só marca um GET como vazamento
  quando o corpo da resposta contém uma **string secreta conhecida**
  (`ISOLAMENTO_TESTE`, `SIGILO`, `CONFIDENCIAL`, CPF/IMEI/ICCID/placa/token do
  fixture). Um GET-por-id que devolvesse o registro de OUTRA empresa **sem** um
  desses marcadores passaria despercebido. Registros de B criados sem marcador:
  `fiscal_notes` (só `periodo: '1998-01'`), `dunning_steps` (só `dias_offset`),
  `device_assignments` — ver `isolamento-tenant.test.ts:135,141,143`.
- **Por que NÃO é gap vivo:** as rotas correspondentes foram verificadas à mão e
  estão escopadas: `GET /fiscal/notas/:id` (`fiscal/fiscal.routes.ts:295-308`,
  `findFirst({ id, tenant_id })`); `dunning/steps` PUT/DELETE
  (`dunning/dunning.routes.ts:180-210`, `findFirst`/`deleteMany` escopados) — e,
  por serem escrita, o sweep já os pega por "aceitou escrita".
- **Correção proposta (teste):** em `problemaDa`, para respostas GET 200, afirmar
  que o corpo **não** contém `"tenant_id":<B>` (comparar o `tenant_id` da
  resposta com `tenantB`), em vez de depender só de strings-marcador. Alternativa:
  garantir que TODO registro de B semeado carregue um marcador. Isso fecha o
  ponto cego para rotas GET-por-id futuras cujos dados não tenham texto óbvio.

### BAIXO

#### B1 — Fail-open configurável no webhook de pagamento
- **Arquivo:** `src/modules/webhooks/webhooks.routes.ts:255-262`
  (`notificacaoAutorizada`), variável `WEBHOOK_PAGAMENTO_SEM_TOKEN`.
- **O que é:** com `WEBHOOK_PAGAMENTO_SEM_TOKEN=true`, uma notificação de
  pagamento é aceita mesmo sem token cadastrado pela empresa. Isso permitiria a
  um POST forjado (com `provider_id` real) marcar fatura como paga, tirar cliente
  da régua e desbloquear rastreador.
- **Por que é BAIXO:** o default é `false` (recusa sem token), a exceção grava
  aviso a cada chamada e é documentada como transitória. Não é cross-tenant — a
  empresa ainda sai do banco pelo `provider_id`.
- **Correção proposta:** manter `false` em produção; considerar prazo/alerta
  automático se a flag ficar ligada por mais de N dias.

#### B2 — `tenant_id` e ids internos saem em respostas (item "exposição")
- **Onde:** respostas de CRUD devolvem a linha do Prisma inteira, incluindo
  `tenant_id`, `user_id`, `client_id`. Ex.: qualquer `success(res, registro)`.
- **Por que é BAIXO/aceitável:** são ids internos sequenciais, opacos e sem valor
  fora do contexto do próprio tenant; o próprio teste de isolamento usa
  `data.tenant_id` para validar. Segredos de verdade são cuidados:
  `integrations` usa `SAFE_SELECT` (`integrations/integrations.routes.ts:235-246`)
  e o portal remove `provider_id`/`provider_customer_id`/`notification_id`
  (`client-portal/client-portal.routes.ts:205`). O handler de erro não vaza
  detalhe interno em produção (`middleware/error.ts:233-237`).
- **Correção proposta:** nenhuma obrigatória. Se quiser reduzir superfície,
  omitir `tenant_id` do payload de saída — cosmético.

#### B3 — Dedup de chip fora do índice único (integridade, não isolamento)
- **Arquivo:** comentário em `src/modules/chips/chips.routes.ts:178-183`.
- **O que é:** a checagem de ICCID/linha duplicados é feita no código e escopada
  por tenant; o caminho de `sync` grava chips direto pelo Prisma sem essa
  checagem, e não há índice único de banco. É **risco de duplicidade de dado**,
  não cross-tenant (as escritas de sync continuam escopadas por `tenant_id`).
- **Correção proposta:** avaliar índice único `(tenant_id, iccid)` /
  `(tenant_id, linha)`. Fora do escopo desta auditoria de isolamento.

---

## Cobertura verificada — o que está confirmado SEGURO (não re-verificar)

Todos os 58 módulos foram lidos. Resumo por área.

### CRM / Operação
`clients`, `vehicles`, `devices`, `chips`, `vehicle-assembly`, `installers`,
`installation-points`, `sellers`, `leads`, `referrals`, `agenda`,
`service-orders`.
- Todo `update`/`delete` passa por `findOrFail(id, tenantId)` (ou `findFirst`
  escopado). FKs do corpo (`client_id`, `vendedor_id`, `user_id`, `device_id`,
  `chip_id`, `device_model_id`, `operadora_id`, `indicador_id`) validadas por
  `core/vinculos.ts`. Escopo vendedor/técnico via `soODono` (404, não 403).
- **Fotos de OS** (`service-orders/service-orders.anexos.ts` +
  `service-orders.service.ts:1161`): download passa pela API, `fotoDaOrdem`
  escopa `{ id, service_order_id, tenant_id }`, e há proteção de path traversal
  (`nomeDeArquivoSeguro`/`caminhoDoAnexo`, `basename` + verificação de prefixo do
  diretório). Assinatura idem.

### Financeiro
`invoices`, `cobrancas` (incl. `carnes` e `assinaturas`), `expenses`, `cashflow`,
`dunning` (incl. `dunning.worker.ts`), `payouts`, `plans`, `reajuste`,
`billing/asaas`.
- `GET /cobrancas/carnes/:carneId` (`findMany({tenant_id, carne_id})`) e
  `POST /cobrancas/assinaturas/:id/cancelar` (`cancelarAssinatura` →
  `findFirst({id,tenant_id})`, `cobrancas.service.ts:837`) — SEGUROS, apesar de
  não estarem no sweep automático.
- Worker de régua cancela cliente via `clients.updateMany({ where: { id,
  tenant_id } })` (`dunning.worker.ts:445`) — não cruza empresa (regressão de
  16/09/2026 já coberta em `isolamento-tenant.test.ts`).
- `reajuste`: `indices_economicos` é série nacional compartilhada sem
  `tenant_id`; `POST /indices` recusa sobrescrever mês existente (409) — guarda
  correta de tabela compartilhada. `aplicarReajuste` interseca `vehicle_ids` com
  candidatos escopados por tenant.
- **Anexos de fechamento** (`payouts`) já cobertos por `seguranca.anexos.test.ts`
  (download valida tenant + prefixo `tenant-` do nome).

### Infra / Admin / Plataforma
`tracking`, `geofences`, `sync`, `migration`, `settings`, `automations`,
`dashboard`, `plates`, `privacidade`, `users`, `auditoria`, e os módulos
super_admin `tenants`, `platform-plans`, `precos`, `observabilidade`,
`bulk-import`, `empresa` (admin).
- `tracking/command` e `history/:id` resolvem o veículo por `findFirst({id,
  tenant_id})` antes do comando — engineStop não mira veículo alheio.
- `geofences`: `geofence_vehicles` (sem `tenant_id`) protegido pelo dono da
  cerca; veículos adicionados re-checados por tenant.
- `migration` (perfil `admin`): INSERT via `$executeRawUnsafe` força
  `insertData.tenant_id = tid_bn`; tabela/colunas de `DEFAULT_MAPPING` (whitelist
  fixa); dados externos entram só como VALOR parametrizado. Importa só para o
  próprio tenant.
- `sync`: todo find/create/update do mapeamento escopado por `tenant_id`;
  `platform-user` valida `client_id` do tenant antes de vincular.
- `users`: `findOrFail(id, tenantId)` em todo show/update/delete; create fixa
  `tenant_id` da sessão; enum de `perfil` exclui `super_admin`.
- `privacidade` (LGPD): `clienteOuFalha(tenantId, clientId)` (`{id, tenant_id}`)
  antes de dossiê/eliminação; eliminação é transação com todo statement filtrado
  por `tenant_id`+`client_id`.
- `auditoria`: `escopoDaEmpresa` devolve `{ tenant_id }` para admin e `{}` só
  para super_admin — admin não lê a trilha de outra empresa.
- `plates/saldo` é `requireProfile('super_admin')` (não vaza o
  `PLATE_API_TOKEN` compartilhado); `plate_cache` é cache global de dado público
  por placa, por desenho.
- Super_admin: `tenants`, `platform-plans`, `precos`, `observabilidade`,
  `bulk-import`, `empresaAdminRouter` — todos com `requireProfile('super_admin')`
  no `router.use`. Cross-tenant ali é legítimo.

### Comunicação / Catálogos
`whatsapp`, `sms`, `notifications`, `nps`, `contracts`, `support-tickets`,
`apns`, `operadoras`, `pacotes-mb`, `tecnologias`, `fornecedores`,
`device-models`, `integrations`, `fiscal`.
- `sms` (`/sms/:id/delivery` — fora do sweep): `findFirst({id, tenant_id})`.
- `device-models`: regra do catálogo NULL correta — `tenant_id IS NULL` é
  legível por todos, editável/apagável por ninguém (`proprioOuFalha` recusa
  `null`; remover catálogo global só faz `device_models_ocultos`).
- `integrations`: `SAFE_SELECT` não devolve segredo; GET/PUT/DELETE por
  `findFirst({id, tenant_id})`.
- `fiscal`: `GET /fiscal/notas/:id` escopado; `POST /notas` valida
  `invoice_id`/`client_id` do tenant.

### Rotas públicas (sem login) — tenant derivado do TOKEN, nunca de parâmetro
- **`/portal/*`** (`client-portal.routes.ts`): tenant sai do hash
  `portal_api_token_hash` no banco; cliente escopado por
  `{tenant_id, cpf_cnpj}`; toda consulta filtra `tenant_id` + `client.id`.
  `/portal/invoices/:id` faz `findFirst({id, tenant_id, client_id})`.
- **`/portal/fatura/:token`** (`fatura-publica.routes.ts`): token por REGISTRO
  (`invoices.token_publico`), vale para uma fatura só; não devolve CPF nem outras
  faturas.
- **`/webhooks/payments`** e **`/webhooks/cobranca/:gateway/:tenantId`**
  (`webhooks.routes.ts`, `webhook-de-gateway.ts`): empresa sai do banco pelo
  `provider_id`/`(tenant_id, provider, provider_id)`; token conferido contra o
  segredo da empresa DONA, em tempo constante; gateway SEMPRE reconsultado.
  Token de A não marca fatura de B como paga.
- **`/bot/webhook/:tenantId`** (`bot.routes.ts`): token esperado é o da empresa
  da URL (`tenant_integrations` tipo `whatsapp`); comparação em tempo constante;
  todas as queries escopadas por `tenantId`. Endereço antigo `/bot/webhook`
  responde 410.
- **`/contracts/sign/:token`, `/contracts/verificar/:impressao`,
  `/portal/nps/:token`, `/portal/indique/:code`**: token/código opaco por
  registro; já cobertos por `seguranca.rotas-publicas.test.ts` e
  `links-publicos.test.ts` (rate limit + registro de tentativa).

### Assíncrono (workers, filas, webhooks)
- `dunning.worker.ts` recebe `tenantId` e escopa toda leitura/escrita
  (`isolamento-tenant.test.ts` prova que a régua de B não cancela cliente de A).
- Filas `whatsapp_queue`/`sms_queue` escopadas por `tenant_id`
  (`seguranca.filas.test.ts`).
- Webhooks: ver acima — nenhum cruza tenant.

### Camadas transversais (item 6 e 7)
- **Log de acesso não autorizado (item 7):** `middleware/error.ts` registra
  `acesso_negado` (401/403/429) e `registro_nao_encontrado` (404 a usuário
  autenticado — pega varredura de ids com token válido), com `usuario_id`,
  `tenant_id`, `perfil`, `ip`, rota (sem corpo/query, para não gravar segredo).
  Cobertura suficiente para detectar sequência de sondagem.
- **Trilha de auditoria:** `middleware/trilha-de-auditoria.ts` grava toda ação
  mutante + 401/403, escopada por tenant, guardando NOME de campo (nunca valor) —
  não vira depósito de credencial nem cópia de CPF.
- **Vazamento em erro (item 6):** 500 devolve mensagem genérica; detalhe só em
  `NODE_ENV=development`. ZodError devolve nome de campo, não valor.

---

## Recursos cobertos × NÃO cobertos pelo teste de isolamento

O fixture compartilhado `test-support/dois-tenants.ts` cria **12 recursos** de B.
`isolamento-tenant.test.ts` estende a cobertura criando ~18 recursos de B
**inline** (só naquele arquivo), e sua varredura automática ataca toda rota da
pilha do Express.

| Recurso | No fixture `dois-tenants.ts` | Coberto pelo sweep `isolamento-tenant` | Ação recomendada |
|---|---|---|---|
| clients, vehicles, devices, chips, invoices, service-orders, sellers, installers, expenses, plans, support-tickets, users | ✅ | ✅ | — |
| device-models | ❌ | ✅ (criado inline) | mover para o fixture |
| contracts / contract_templates | ❌ | ✅ (inline) | mover para o fixture |
| geofences | ❌ | ✅ (inline) | mover para o fixture |
| leads | ❌ | ✅ (inline) | mover para o fixture |
| installation-points | ❌ | ✅ (inline) | mover para o fixture |
| fornecedores, operadoras, apns, pacotes-mb, tecnologias | ❌ | ✅ (inline) | mover para o fixture |
| integrations (tenant_integrations) | ❌ | ✅ (inline) | mover para o fixture |
| dunning_rules / dunning_steps | ❌ | ✅ (inline) | mover para o fixture |
| referrals | ❌ | ✅ (inline) | mover para o fixture |
| notifications | ❌ | ✅ (inline) | mover para o fixture |
| payouts | ❌ | ✅ (inline) | mover para o fixture |
| device_assignments (montagens) | ❌ | ✅ (inline) | mover para o fixture; **sem marcador → ver M1** |
| fiscal_notes | ❌ | ✅ (inline) | mover para o fixture; **sem marcador → ver M1** |

**O que adicionar ao fixture `dois-tenants.ts` e ao `seguranca.multitenant.test.ts`:**
1. Promover ao fixture compartilhado os ~18 recursos que hoje só existem inline
   em `isolamento-tenant.test.ts`, para que `seguranca.multitenant.test.ts`
   (IDOR leitura/escrita/delete escolhidos a mão) também os exercite e para que
   qualquer teste futuro os herde.
2. **Semear TODO registro de B com um marcador** (`ISOLAMENTO_TESTE`) em pelo
   menos um campo texto — em especial `fiscal_notes` e `device_assignments`, que
   hoje nascem sem marcador — OU aplicar a correção M1 (afirmar ausência de
   `tenant_id` de B no corpo GET). Sem isso, uma rota GET-por-id que passe a
   vazar um recurso sem texto marcado não seria detectada.

---

## O que NÃO foi verificado (transparência)
- **Frontend / mobile:** fora de escopo (a auditoria é do backend; o controle de
  acesso é só no backend, por decisão do projeto).
- **PHP legado (`api/`):** não roda em produção; não auditado.
- **Correção efetiva das flags em produção** (`WEBHOOK_PAGAMENTO_SEM_TOKEN`,
  `DB_PROVIDER`): não verificável a partir do código — depende do `.env` da VPS.
- **Comportamento em runtime da suíte:** este relatório é análise estática; não
  executei os testes (regra read-only, e a suíte apaga linhas reais).

---

*Auditoria read-only. Nenhuma correção foi executada — apenas descrita.*
