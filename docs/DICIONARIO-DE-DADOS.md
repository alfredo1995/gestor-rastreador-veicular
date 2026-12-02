# Dicionário de dados — RASTOR

> **Este arquivo é GERADO. Não edite à mão — sua alteração some na próxima geração.**
>
> ```
> node backend-node/prisma/dicionario-de-dados.mjs
> ```
>
> A fonte é `prisma/schema.postgres.prisma` (o banco de produção), mais os dois
> catálogos de `modules/privacidade/`. Para corrigir algo aqui, corrija lá — e o
> "por quê" de cada coluna sai dos comentários `///` do próprio schema.
>
> Ele existe porque a documentação escrita à mão já mentiu: `technical_history`
> ficou listada como tabela do sistema da v3.0 até 27/08/2026 e **nunca existiu**.
> Gerado, o dicionário não consegue descrever tabela que não há, nem esquecer
> tabela que há.

## O tamanho do modelo

| | |
|---|---|
| Tabelas | **83** |
| Colunas | **1123** |
| Tabelas com o "por quê" escrito no schema | 23 |
| Tabelas com dado pessoal | 24 |
| Tabelas que guardam credencial | 8 |

## Como ler a coluna "sensibilidade"

| Marca | O que significa | Pode sair num relatório? |
|---|---|---|
| 🔴 segredo | Credencial: chave de gateway, token, hash de senha | **Nunca.** Nem em log, nem em print, nem em dossiê de LGPD |
| 🟠 pessoal | Dado de pessoa — ver `dados-pessoais.catalogo.ts` | Sim, com base legal. É o que o titular pede no art. 18 |
| 🟡 financeiro | Valor, comissão, saldo | Sim para quem é da empresa. É para isso que o sistema existe |
| — | O resto | Sim |

Segredo vence pessoal: `users.senha` identifica a pessoa **e** é credencial, e sai
classificado como segredo — senão apareceria no dossiê que o titular pede e que vai
para fora.

## Índice

| Tabela | O que é | Colunas | Sensibilidade |
|---|---|---|---|
| [`apns`](#apns) | — | 11 | 🔴 segredo |
| [`atos_do_sistema`](#atos-do-sistema) | O QUE O SISTEMA FEZ PARA FORA, POR CONTA DA EMPRESA. | 12 | 🟡 financeiro |
| [`cashflow`](#cashflow) | — | 10 | 🟡 financeiro |
| [`catalogo_pacotes`](#catalogo-pacotes) | Preco de cada pacote de modulo — NF-e, cobranca digital, captura de notas, | 14 | 🟡 financeiro |
| [`censo_de_cadastro`](#censo-de-cadastro) | A medicao periodica do tamanho do cadastro de cada empresa. | 5 | — |
| [`chips`](#chips) | — | 16 | 🟡 financeiro |
| [`client_leads`](#client-leads) | — | 35 | 🟠 pessoal 🟡 financeiro |
| [`client_notes`](#client-notes) | — | 6 | — |
| [`client_status_history`](#client-status-history) | — | 9 | — |
| [`clients`](#clients) | — | 40 | 🟠 pessoal 🟡 financeiro |
| [`consumo_eventos`](#consumo-eventos) | Uso dos modulos que nao tinham registro proprio — consulta de placa, | 8 | — |
| [`contract_templates`](#contract-templates) | — | 7 | — |
| [`contracts`](#contracts) | — | 16 | 🔴 segredo 🟠 pessoal |
| [`device_assignments`](#device-assignments) | — | 12 | — |
| [`device_models`](#device-models) | — | 16 | — |
| [`device_models_ocultos`](#device-models-ocultos) | Modelos do catalogo GLOBAL que uma empresa nao quer mais ver. | 5 | — |
| [`devices`](#devices) | — | 34 | 🟡 financeiro |
| [`dunning_executions`](#dunning-executions) | — | 7 | — |
| [`dunning_rules`](#dunning-rules) | — | 8 | — |
| [`dunning_steps`](#dunning-steps) | — | 12 | — |
| [`expenses`](#expenses) | — | 10 | 🟡 financeiro |
| [`fila_de_sincronizacao`](#fila-de-sincronizacao) | Caixa de saida (e de entrada) da conversa com a plataforma de rastreamento. | 13 | — |
| [`fiscal_contracts`](#fiscal-contracts) | A contratacao em si, por CNPJ. Guarda o CNPJ no proprio contrato, e nao | 10 | 🟠 pessoal |
| [`fiscal_notes`](#fiscal-notes) | Cada nota pedida, com o que voltou do provedor. Existe mesmo quando a | 25 | 🟡 financeiro |
| [`fiscal_packages`](#fiscal-packages) | Catalogo de pacotes, mantido pela plataforma (super_admin). O preco e a | 9 | 🟡 financeiro |
| [`fiscal_settings`](#fiscal-settings) | Dados que a prefeitura exige e que nao mudam a cada nota: servico | 24 | — |
| [`fornecedores`](#fornecedores) | — | 12 | 🟠 pessoal |
| [`geofence_vehicles`](#geofence-vehicles) | — | 4 | — |
| [`geofences`](#geofences) | — | 16 | — |
| [`indicadores`](#indicadores) | Quem INDICA cliente para a empresa sem ser cliente dela: mecanico, | 13 | 🟠 pessoal 🟡 financeiro |
| [`indices_economicos`](#indices-economicos) | A variacao mensal de um indice economico. | 7 | — |
| [`installation_points`](#installation-points) | — | 15 | 🟠 pessoal 🟡 financeiro |
| [`installers`](#installers) | — | 11 | 🟠 pessoal 🟡 financeiro |
| [`invoices`](#invoices) | — | 31 | 🔴 segredo 🟠 pessoal 🟡 financeiro |
| [`job_runs`](#job-runs) | Uma linha por rodada de job do agendador. | 8 | — |
| [`last_positions`](#last-positions) | — | 14 | 🟠 pessoal |
| [`motivos_de_acao`](#motivos-de-acao) | Por que um registro foi inativado, excluido ou reativado. | 9 | — |
| [`notifications`](#notifications) | — | 11 | — |
| [`nps_responses`](#nps-responses) | — | 10 | 🔴 segredo 🟠 pessoal |
| [`operadoras`](#operadoras) | — | 13 | 🟠 pessoal |
| [`pacotes_mb`](#pacotes-mb) | — | 11 | 🟡 financeiro |
| [`payment_links`](#payment-links) | — | 7 | — |
| [`payments`](#payments) | — | 14 | 🟡 financeiro |
| [`payouts`](#payouts) | — | 18 | 🟡 financeiro |
| [`plan_vehicle`](#plan-vehicle) | — | 8 | — |
| [`plans`](#plans) | — | 13 | 🟡 financeiro |
| [`plate_cache`](#plate-cache) | — | 4 | — |
| [`platform_plans`](#platform-plans) | — | 16 | 🟡 financeiro |
| [`position_history`](#position-history) | — | 11 | 🟠 pessoal |
| [`rate_limits`](#rate-limits) | — | 5 | — |
| [`reajustes`](#reajustes) | Um reajuste APLICADO a uma placa. | 13 | 🟡 financeiro |
| [`referrals`](#referrals) | — | 14 | 🟡 financeiro |
| [`reports`](#reports) | — | 11 | — |
| [`schema_migrations`](#schema-migrations) | Registro de quais deltas de `prisma/sql/` ja entraram neste banco. | 5 | — |
| [`seller_commissions`](#seller-commissions) | — | 13 | 🟡 financeiro |
| [`seller_sales`](#seller-sales) | — | 7 | 🟡 financeiro |
| [`sellers`](#sellers) | — | 11 | 🟠 pessoal 🟡 financeiro |
| [`service_order_checklists`](#service-order-checklists) | — | 9 | — |
| [`service_order_items`](#service-order-items) | — | 7 | 🟡 financeiro |
| [`service_order_mensagens`](#service-order-mensagens) | A CONVERSA da ordem de servico: um recado por linha, com autor e hora. | 8 | 🟠 pessoal |
| [`service_order_photos`](#service-order-photos) | — | 10 | 🟠 pessoal |
| [`service_orders`](#service-orders) | — | 41 | 🟠 pessoal 🟡 financeiro |
| [`sms_queue`](#sms-queue) | — | 16 | 🟠 pessoal |
| [`subscriptions`](#subscriptions) | — | 13 | 🟡 financeiro |
| [`support_messages`](#support-messages) | — | 7 | 🟠 pessoal |
| [`support_tickets`](#support-tickets) | — | 10 | — |
| [`sync_marcas`](#sync-marcas) | Ate onde cada leitura incremental ja chegou. | 5 | — |
| [`tecnologias`](#tecnologias) | — | 7 | — |
| [`tenant_assinaturas`](#tenant-assinaturas) | O que CADA empresa contratou, e por quanto. | 12 | 🟡 financeiro |
| [`tenant_integrations`](#tenant-integrations) | — | 14 | 🔴 segredo |
| [`tenant_parametros`](#tenant-parametros) | Parametros da empresa que nao tem coluna propria — contratos, ordens de | 6 | 🟡 financeiro |
| [`tenant_settings`](#tenant-settings) | — | 48 | 🟡 financeiro |
| [`tenants`](#tenants) | — | 65 | 🔴 segredo 🟠 pessoal |
| [`totp_codigos_de_resgate`](#totp-codigos-de-resgate) | Codigos de resgate do segundo fator — a saida para quem perdeu o celular. | 6 | 🔴 segredo |
| [`tracking_accounts`](#tracking-accounts) | — | 8 | — |
| [`tracking_commands`](#tracking-commands) | — | 7 | — |
| [`tracking_devices`](#tracking-devices) | — | 6 | — |
| [`tracking_events`](#tracking-events) | — | 8 | — |
| [`trilha_de_auditoria`](#trilha-de-auditoria) | Quem fez o que, e quando — uma linha por acao que mudou estado. | 15 | 🟠 pessoal |
| [`users`](#users) | ATENCAO: existe um indice que este schema NAO consegue declarar — | 19 | 🔴 segredo 🟠 pessoal 🟡 financeiro |
| [`vehicles`](#vehicles) | — | 26 | — |
| [`whatsapp_history`](#whatsapp-history) | — | 8 | 🟠 pessoal |
| [`whatsapp_queue`](#whatsapp-queue) | — | 13 | 🟠 pessoal |

---

## As tabelas

### `apns`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `nome` | String (VarChar(100)) | não | — | — |
| `apn` | String (VarChar(100)) | não | — | — |
| `usuario` | String (VarChar(100)) | sim | — | — |
| `senha` | String (VarChar(100)) | sim | 🔴 segredo | senha do ponto de acesso da operadora — credencial de terceiro |
| `operadora_id` | BigInt | sim | — | — |
| `observacao` | String (Text) | sim | — | — |
| `status` | String (VarChar(20)) | não | — | padrão `"ativo"` |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id])`

### `atos_do_sistema`


> O QUE O SISTEMA FEZ PARA FORA, POR CONTA DA EMPRESA.
>
> ─── A cegueira que isto fecha (incidente de 01/09/2026) ──────────────
> Entre 30/08 e 01/09 o RASTOR emitiu 32 cobrancas reais no Asaas e disparou
> 24 e-mails para clientes de uma empresa de verdade, sobre um preco que um
> script de simulacao tinha inventado. Levou TRES DIAS para alguem perceber,
> e quem percebeu foi a propria empresa — que, sem reconhecer o sistema,
> avisou a base de que a cobranca era golpe.
>
> O dado nao estava escondido: estava em `logger.info({evento:
> 'cobrancas_emitidas'})`, que vive no log do container e some no primeiro
> `docker compose down -v`. Nenhuma TABELA registrava o ato.
>
> A trilha de auditoria nao alcanca isto, e nao e falha dela: ela e um
> middleware de HTTP, e worker nao faz requisicao. Ela responde "quem alterou
> este cadastro"; esta tabela responde **"o que o sistema fez sozinho"**.
>
> ─── A decisao que define esta tabela: aponta, nunca copia ────────────
> Guarda o TIPO do ato, para QUEM (por id), quanto em dinheiro, quem
> ordenou e se deu certo. Nunca o conteudo: nao ha texto de mensagem, nao ha
> e-mail de destino, nao ha telefone. Mesma regra da trilha de auditoria, e
> pelos mesmos dois motivos — nao virar a maior brecha do sistema, e nao
> sobreviver ao CPF de um titular que a LGPD mandou eliminar.
>
> O custo, dito na cara: para ver o texto do que saiu, vai-se a tabela do
> modulo (`whatsapp_history`, `payments`, `dunning_executions`). Esta aqui da
> a LINHA DO TEMPO cruzada, que e o que nao existia em lugar nenhum.
>
> `resumo` e frase curta e tambem nao carrega destino: diz "e-mail +
> whatsapp", nunca o endereco. Ver `observabilidade/atos.ts`.

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `ato` | String (VarChar(40)) | não | — | Do catalogo fechado em `observabilidade/atos.ts`. Texto livre aqui faria a contagem por tipo depender de quem digitou. |
| `entidade` | String (VarChar(40)) | sim | — | A tabela do alvo (`invoices`, `clients`, ...) e o id dentro dela. |
| `registro_id` | String (VarChar(40)) | sim | — | — |
| `cliente_id` | BigInt | sim | — | Quem sofreu o ato. Separado de `registro_id` porque a pergunta mais cara e "o que este sistema fez com ESTE cliente", e o alvo direto nem sempre e ele (uma fatura, uma ordem de servico). |
| `valor` | Decimal (Decimal(12, 2)) | sim | 🟡 financeiro | Quanto de dinheiro o ato move. Nulo quando nao move. |
| `ordenante` | String (VarChar(60)) | não | — | `worker:emissao-das-recorrentes` ou `usuario` — QUEM mandou fazer.  E o campo que separa "uma pessoa clicou" de "a maquina decidiu sozinha", que era exatamente a diferenca invisivel no incidente: as 32 cobrancas sairam de uma rodada diaria, sem ninguem ter pedido naquele dia. |
| `usuario_id` | BigInt | sim | — | — |
| `ok` | Boolean | não | — | — |
| `resumo` | String (VarChar(200)) | sim | — | Frase curta, NUNCA conteudo nem destino. |
| `criado_em` | DateTime | não | — | — |

**Índices:**

- `@@index([tenant_id, criado_em], map: "idx_atos_data")`
- `@@index([tenant_id, ato, criado_em], map: "idx_atos_tipo")`
- `@@index([tenant_id, cliente_id, criado_em], map: "idx_atos_cliente")`

### `cashflow`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `tipo` | String (VarChar(20)) | não | — | — |
| `descricao` | String (VarChar(255)) | não | — | — |
| `valor` | Decimal (Decimal(10, 2)) | não | 🟡 financeiro | — |
| `data` | DateTime (Date) | não | — | — |
| `invoice_id` | BigInt | sim | — | — |
| `expense_id` | BigInt | sim | — | — |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id])`

### `catalogo_pacotes`


> Preco de cada pacote de modulo — NF-e, cobranca digital, captura de notas,
> consulta de placa, WhatsApp. Generaliza `fiscal_packages`, que resolvia o
> mesmo problema para um modulo so.
>
> O PRECO mora aqui, no banco, porque muda por decisao comercial e quem
> decide nao abre editor de codigo. Quais MODULOS existem e como se mede o
> uso de cada um mora em src/modules/precos/precos.catalogo.ts, porque isso
> exige codigo novo de qualquer forma.

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `modulo` | String (VarChar(30)) | não | — | — |
| `nome` | String (VarChar(120)) | não | — | — |
| `descricao` | String (VarChar(255)) | sim | — | — |
| `franquia` | Int | não | — | padrão `0` · Unidades inclusas no mes. Zero = pacote sem franquia (so avulso). |
| `valor_mensal` | Decimal (Decimal(10, 2)) | não | 🟡 financeiro | padrão `0` |
| `valor_excedente` | Decimal (Decimal(10, 2)) | sim | 🟡 financeiro | NULO = o pacote NAO admite excedente: estourou a franquia, o modulo para ate trocar de pacote. E a diferenca entre "cobra mais" e "nao deixa passar", e ela precisa ser explicita. |
| `valor_avulso` | Decimal (Decimal(10, 2)) | sim | 🟡 financeiro | Preco por unidade para quem nao tem pacote. Nulo = nao ha venda avulsa. |
| `ordem` | Int | não | — | padrão `0` |
| `status` | String (VarChar(20)) | não | — | padrão `"ativo"` |
| `referencia` | String (VarChar(60)) | sim | — | Marca o que veio da tabela oficial, para o seed atualizar o preco sem tocar em pacote criado a mao para um cliente. |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |
| `assinaturas` | tenant_assinaturas[] | não | — | — |

**Índices:**

- `@@index([modulo, status])`

### `censo_de_cadastro`


> A medicao periodica do tamanho do cadastro de cada empresa.
>
> Existe porque estado nao guarda o que existia ontem: em 03/09/2026 a empresa
> 2 passou de 403 veiculos a ZERO e as 16 verificacoes do vigia ficaram
> verdes, porque o estado resultante era coerente — os rastreadores voltaram
> ao estoque junto, entao nao havia nenhum instalado sem veiculo. A unica
> pista era o VOLUME, e volume exige ter medido antes.
>
> Sem chave estrangeira para `tenants` de proposito: a serie e o registro de
> que a empresa TINHA aquele tamanho, e apagar a empresa nao pode apagar a
> prova de quanto ela tinha.

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `entidade` | String (VarChar(40)) | não | — | 'vehicles', 'clients', 'devices' — o codigo decide o que vale medir. |
| `quantidade` | Int | não | — | — |
| `medido_em` | DateTime (Timestamp(3)) | não | — | — |

**Índices:**

- `@@index([tenant_id, entidade, medido_em], map: "censo_de_cadastro_busca_idx")`

### `chips`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `device_id` | BigInt | sim | — | Rastreador em que este chip esta. A montagem com veiculo vive em device_assignments; isto aqui e so "o chip esta dentro deste aparelho". |
| `iccid` | String (VarChar(30)) | sim | — | — |
| `numero` | String (VarChar(20)) | sim | — | — |
| `telefone` | String (VarChar(20)) | sim | — | — |
| `linha` | String (VarChar(20)) | sim | — | — |
| `operadora` | String (VarChar(50)) | sim | — | — |
| `multioperadora` | Int (SmallInt) | sim | — | padrão `0` |
| `fornecedor` | String (VarChar(100)) | sim | — | — |
| `valor` | Decimal (Decimal(10, 2)) | sim | 🟡 financeiro | — |
| `pacote_dados` | String (VarChar(50)) | sim | — | — |
| `apn` | String (VarChar(100)) | sim | — | — |
| `status` | String (VarChar(20)) | não | — | padrão `"disponivel"` |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id])`
- `@@unique([device_id], map: "uk_chips_device")`
- `@@unique([tenant_id, iccid], map: "uk_chips_tenant_iccid")`

### `client_leads`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `nome` | String (VarChar(255)) | não | 🟠 pessoal | — |
| `cpf_cnpj` | String (VarChar(20)) | sim | 🟠 pessoal | — |
| `telefone` | String (VarChar(20)) | sim | 🟠 pessoal | — |
| `whatsapp` | String (VarChar(20)) | sim | 🟠 pessoal | — |
| `email` | String (VarChar(255)) | sim | 🟠 pessoal | — |
| `email_secundario` | String (VarChar(255)) | sim | 🟠 pessoal | — |
| `endereco` | String (VarChar(255)) | sim | 🟠 pessoal | — |
| `cidade` | String (VarChar(255)) | sim | 🟠 pessoal | — |
| `estado` | String (VarChar(2)) | sim | — | — |
| `cep` | String (VarChar(10)) | sim | 🟠 pessoal | — |
| `veiculo_modelo` | String (VarChar(255)) | sim | — | — |
| `veiculo_marca` | String (VarChar(100)) | sim | — | — |
| `veiculo_ano` | String (VarChar(4)) | sim | — | — |
| `veiculo_quantidade` | Int | não | — | padrão `1` |
| `veiculo_placa` | String (VarChar(10)) | sim | — | — |
| `veiculo_tipo` | String (VarChar(20)) | sim | — | O TIPO do veiculo que o lead quer rastrear (CARRO, MOTO, CAMINHAO...).  Existe para o icone do funil parar de desenhar um carro para tudo: ate 07/10/2026 o cartao do lead chamava `IconeDoVeiculo` com `null`, porque `client_leads` nao tinha tipo nem cor — e quem olhava o quadro via carro onde havia caminhao e moto.  Guarda o CODIGO em maiusculas, da mesma lista de `vehicles.tipo_veiculo` (`frontend/src/utils/tipoDoVeiculo.js`): valor fora dela e tratado como "nao declarado", nunca como tipo novo. |
| `veiculo_cor` | String (VarChar(30)) | sim | — | A COR do veiculo, pelo nome (BRANCO, PRATA, VERMELHO...), como em `vehicles.cor`. E a cor com que o icone do lead e pintado; sem ela o desenho herda a cor do texto, que e o certo para "nao sei a cor" — e diferente de "e cinza". |
| `plano` | String (VarChar(255)) | sim | — | — |
| `vendedor_id` | BigInt | sim | — | — |
| `estagio` | String (VarChar(30)) | não | — | padrão `"novo"` |
| `origem` | String (VarChar(50)) | sim | — | — |
| `valor_estimado` | Decimal (Decimal(10, 2)) | não | 🟡 financeiro | padrão `0` |
| `status` | String (VarChar(20)) | não | — | padrão `"novo"` |
| `motivo_perda` | String (VarChar(50)) | sim | — | — |
| `motivo_detalhe` | String (Text) | sim | — | — |
| `proxima_acao` | DateTime (Timestamptz(3)) | sim | — | Quando a vendedora combinou o proximo contato ou a visita. E a UNICA coluna de instante que uma tela deixa DIGITAR a hora (o `<input type="datetime-local">` do funil), e por isso a unica em que a diferenca entre "instante" e "hora de parede" aparece para quem usa.  `@db.Timestamptz` NAO e enfeite, e nem pode ser normalizado para o `timestamp(3)` que o Prisma usa por padrao. Medido em 08/10/2026: como `timestamp without time zone`, o Prisma gravava o instante convertido pelo fuso da SESSAO do PostgreSQL e na leitura devolvia a hora de parede carimbada com `Z` — um `Z` falso. A tela convertia esse `Z` e o agendamento abria 3h antes do combinado, a cada vez. Com `timestamptz` o `Z` passa a ser verdade e as tres telas que leem este campo (formulario, ficha e cartao do funil) concordam.  Tirar a anotacao faz o `prisma db push` do deploy reverter a coluna em silencio e o defeito volta. A guarda e `agendamento-e-instante.test.ts`. |
| `observacao` | String (Text) | sim | — | — |
| `client_id` | BigInt | sim | — | — |
| `data_conversao` | DateTime | sim | — | — |
| `indicador_id` | BigInt | sim | — | O parceiro (tabela `indicadores`) que trouxe este lead. Nulo = ninguem, ou indicacao de CLIENTE, que continua em `referrals`. |
| `indicador_recompensa` | Decimal (Decimal(10, 2)) | sim | — | A recompensa CONGELADA na conversao. Copia de `indicadores.recompensa_padrao` no dia em que o lead virou ganho: sem ela, subir o valor combinado hoje mudaria o fechamento de meses ja pagos. |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id])`
- `@@index([tenant_id, estagio])`
- `@@index([tenant_id, indicador_id])`

### `client_notes`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `client_id` | BigInt | não | — | — |
| `user_id` | BigInt | sim | — | — |
| `nota` | String (Text) | não | — | — |
| `created_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id, client_id])`

### `client_status_history`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `client_id` | BigInt | não | — | — |
| `status_anterior` | String (VarChar(30)) | sim | — | — |
| `status_novo` | String (VarChar(30)) | não | — | — |
| `motivo` | String (Text) | sim | — | — |
| `motivo_tipo` | String (VarChar(50)) | sim | — | — |
| `user_id` | BigInt | sim | — | — |
| `created_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id, client_id])`

### `clients`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `id_externo` | Int | sim | — | — |
| `nome` | String (VarChar(255)) | não | 🟠 pessoal | — |
| `nome_fantasia` | String (VarChar(255)) | sim | 🟠 pessoal | — |
| `cpf_cnpj` | String (VarChar(20)) | sim | 🟠 pessoal | — |
| `telefone` | String (VarChar(20)) | sim | 🟠 pessoal | — |
| `whatsapp` | String (VarChar(20)) | sim | 🟠 pessoal | — |
| `telefone_fixo` | String (VarChar(20)) | sim | — | — |
| `contato_emergencia` | String (VarChar(100)) | sim | — | — |
| `telefone_emergencia` | String (VarChar(20)) | sim | — | — |
| `email` | String (VarChar(255)) | sim | 🟠 pessoal | — |
| `email_secundario` | String (VarChar(255)) | sim | 🟠 pessoal | — |
| `endereco` | String (VarChar(255)) | sim | 🟠 pessoal | — |
| `numero_endereco` | String (VarChar(20)) | sim | — | — |
| `complemento` | String (VarChar(100)) | sim | 🟠 pessoal | — |
| `bairro` | String (VarChar(100)) | sim | 🟠 pessoal | — |
| `cidade` | String (VarChar(100)) | sim | 🟠 pessoal | — |
| `estado` | String (VarChar(2)) | sim | — | — |
| `cep` | String (VarChar(10)) | sim | 🟠 pessoal | — |
| `pais` | String (VarChar(50)) | sim | — | padrão `"Brasil"` |
| `referencia` | String (VarChar(255)) | sim | — | — |
| `usuario_plataforma` | String (VarChar(100)) | sim | — | — |
| `referral_code` | String (VarChar(20)) | sim | — | — |
| `provider_customer_id` | String (VarChar(100)) | sim | — | — |
| `tipo_cadastro` | String (VarChar(20)) | não | — | padrão `"completo"` |
| `forma_pagamento` | String (VarChar(20)) | sim | — | — |
| `periodicidade` | String (VarChar(20)) | sim | — | — |
| `dia_vencimento` | Int (SmallInt) | sim | — | — |
| `vencimento_plataforma` | String (VarChar(50)) | sim | — | — |
| `plano_plataforma` | String (VarChar(50)) | sim | — | — |
| `obs_financeiro` | String (Text) | sim | — | — |
| `valor_mensal` | Decimal (Decimal(10, 2)) | sim | 🟡 financeiro | — |
| `desconto` | Decimal (Decimal(10, 2)) | sim | 🟡 financeiro | — |
| `quant_veiculos` | Int | sim | — | — |
| `vendedor_id` | BigInt | sim | — | — |
| `modelo_contrato` | String (VarChar(100)) | sim | — | — |
| `status` | String (VarChar(20)) | não | — | padrão `"ativo"` |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id])`

### `consumo_eventos`


> Uso dos modulos que nao tinham registro proprio — consulta de placa,
> captura de notas.
>
> A NF-e NAO entra aqui: `fiscal_notes` ja registra cada emissao com o
> `periodo` gravado, e dois registros do mesmo fato divergem — a diferenca
> apareceria na fatura do cliente.

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `modulo` | String (VarChar(30)) | não | — | — |
| `periodo` | String (VarChar(7)) | não | — | YYYY-MM, gravado no momento do evento. Derivar de `created_at` na leitura faria evento das 21h de 31/01 cair em fevereiro: a coluna e sem fuso e o container roda em America/Sao_Paulo. |
| `quantidade` | Int | não | — | padrão `1` |
| `referencia` | String (VarChar(120)) | sim | — | Placa consultada, id do documento capturado. Permite conferir a conta com o cliente sem depender de log. |
| `excedente` | Int (SmallInt) | não | — | padrão `0` · 1 quando passou da franquia. Gravado na hora, como em `fiscal_notes`, para nao ter de recontar o mes inteiro na hora de faturar. |
| `created_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id, modulo, periodo])`

### `contract_templates`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `nome` | String (VarChar(255)) | não | — | — |
| `referencia` | String (VarChar(50)) | sim | — | — |
| `conteudo` | String (Text) | não | — | — |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id])`

### `contracts`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `template_id` | BigInt | sim | — | — |
| `client_id` | BigInt | não | — | — |
| `conteudo` | String (Text) | não | — | — |
| `token` | String (VarChar(64)) | não | 🔴 segredo | abre a pagina publica de ASSINATURA. Vazado, um terceiro assina pelo cliente. |
| `status` | String (VarChar(20)) | não | — | padrão `"pendente"` |
| `assinado_em` | DateTime | sim | — | — |
| `assinatura_ip` | String (VarChar(45)) | sim | 🟠 pessoal | — |
| `assinatura_nome` | String (VarChar(255)) | sim | 🟠 pessoal | — |
| `assinatura_cpf` | String (VarChar(20)) | sim | 🟠 pessoal | — |
| `assinatura_imagem` | String (Text) | sim | 🟠 pessoal | O TRACO DE PROPRIO PUNHO, desenhado na pagina publica de assinatura.  Data URL `data:image/png;base64,...`, e SO isso — a rota recusa qualquer outro tipo. A coluna vai direto para o `src` de uma `<img>` e para o PDF; aceitar `data:text/html` aqui seria abrir XSS na via do cliente.  E a IMAGEM achatada, nunca a sequencia de pontos do gesto: coordenada com tempo seria dado biometrico comportamental (LGPD Art. 5o, II), que exige base legal propria.  Nulo em contrato assinado antes da v6.8.41 e em quem assinou sem desenhar (a rota aceita; quem exige o traco e a tela). A prova juridica continua sendo nome + CPF + data + IP — esta coluna acrescenta, nao substitui. Ver prisma/sql/2026-09-24-assinatura-desenhada.sql. |
| `expires_at` | DateTime | sim | — | — |
| `impressao` | String (VarChar(64)) | sim | — | SHA-256 do `conteudo`, para quem tem o documento poder conferir.  NAO e fonte de verdade: e INDICE. A conferencia publica usa esta coluna para achar o candidato e entao RECALCULA o hash de `conteudo` antes de confirmar — coluna adulterada nao produz confirmacao falsa, produz "nao confere". A verdade continua sendo o texto congelado.  Nulo em contrato gerado antes da v6.8.24. Ver prisma/sql/2026-08-27-impressao-do-contrato.sql. |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id])`
- `@@index([client_id])`
- `@@index([impressao])`

### `device_assignments`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `service_order_id` | BigInt | sim | — | A ordem de servico em que o tecnico montou este conjunto. Ate 26/08/2026 a OS e a montagem nao se conheciam, e a ativacao comercial adivinhava o vinculo pelo `vehicle_id` — o que erra em veiculo com troca de rastreador ou com segunda OS. |
| `device_id` | BigInt | não | — | — |
| `vehicle_id` | BigInt | não | — | — |
| `chip_id` | BigInt | sim | — | — |
| `data_instalacao` | DateTime (Date) | sim | — | — |
| `data_remocao` | DateTime | sim | — | — |
| `ativado_em` | DateTime | sim | — | — |
| `status` | String (VarChar(20)) | não | — | padrão `"ativo"` |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id, device_id])`
- `@@index([tenant_id, vehicle_id])`

### `device_models`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | sim | — | — |
| `nome` | String (VarChar(255)) | sim | — | — |
| `fabricante` | String (VarChar(100)) | sim | — | — |
| `modelo` | String (VarChar(100)) | sim | — | — |
| `tipo` | String (VarChar(50)) | sim | — | — |
| `protocolo` | String (VarChar(50)) | sim | — | — |
| `com_bateria` | Int (SmallInt) | sim | — | padrão `1` |
| `vida_util_anos` | Int | sim | — | — |
| `alimentacao` | String (VarChar(100)) | sim | — | — |
| `caracteristicas` | String (Text) | sim | — | — |
| `portas` | String (VarChar(50)) | sim | — | — |
| `observacao` | String (Text) | sim | — | — |
| `status` | String (VarChar(20)) | não | — | padrão `"ativo"` |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id])`

### `device_models_ocultos`


> Modelos do catalogo GLOBAL que uma empresa nao quer mais ver.
>
> Excluir um modelo com `tenant_id IS NULL` nao pode apagar a linha: ela e a
> mesma para todas as empresas. Entao a exclusao vira uma linha aqui, e o
> modelo some so para quem pediu. Ver prisma/sql/2026-08-19-modelos-ocultos.sql

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `device_model_id` | BigInt | não | — | — |
| `usuario_id` | BigInt | sim | — | — |
| `created_at` | DateTime | sim | — | — |

**Índices:**

- `@@unique([tenant_id, device_model_id], map: "uk_modelo_oculto")`

### `devices`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `imei` | String (VarChar(20)) | não | — | — |
| `identificador` | String (VarChar(50)) | sim | — | — |
| `device_model_id` | BigInt | sim | — | — |
| `modelo` | String (VarChar(50)) | sim | — | — |
| `fabricante` | String (VarChar(50)) | sim | — | — |
| `tecnologia` | String (VarChar(50)) | sim | — | — |
| `tecnico` | String (VarChar(100)) | sim | — | — |
| `local_instalacao` | String (VarChar(255)) | sim | — | — |
| `data_instalacao` | DateTime (Date) | sim | — | — |
| `info_instalacao` | String (Text) | sim | — | — |
| `central` | String (VarChar(100)) | sim | — | — |
| `contato_central` | String (VarChar(100)) | sim | — | — |
| `acionar_pr` | String (VarChar(255)) | sim | — | — |
| `info_complementar` | String (Text) | sim | — | — |
| `consumo_km_l` | Decimal (Decimal(6, 2)) | sim | — | — |
| `comodato` | Int (SmallInt) | sim | — | padrão `0` |
| `fornecedor` | String (VarChar(100)) | sim | — | — |
| `data_compra` | DateTime (Date) | sim | — | — |
| `valor` | Decimal (Decimal(10, 2)) | sim | 🟡 financeiro | — |
| `com_chip` | Int (SmallInt) | sim | — | padrão `0` |
| `contingencia` | String (VarChar(100)) | sim | — | — |
| `lote` | String (VarChar(50)) | sim | — | — |
| `observacoes` | String (Text) | sim | — | — |
| `status` | String (VarChar(30)) | não | — | padrão `"estoque"` |
| `status_plataforma` | String (VarChar(20)) | sim | — | — |
| `ultima_comunicacao` | DateTime | sim | — | — |
| `foto` | String (VarChar(255)) | sim | — | — |
| `position_id` | BigInt | sim | — | — |
| `geofence_ids` | String (VarChar(255)) | sim | — | — |
| `atributos_plataforma` | String (Text) | sim | — | — |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id])`
- `@@index([tenant_id, imei])`

### `dunning_executions`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `invoice_id` | BigInt | não | — | — |
| `dunning_step_id` | BigInt | não | — | — |
| `executado_em` | DateTime | não | — | — |
| `status` | String (VarChar(40)) | não | — | padrão `"sucesso"` · 40 e nao 20: quatro valores que o codigo grava passavam do limite antigo — `plataforma_somente_leitura` (26), `sem_integracao_whatsapp` (23), `sem_integracao_traccar` e `rastreamento_reativado` (22). O INSERT falhava e derrubava a rodada INTEIRA da regua daquela empresa. Ver prisma/sql/2026-08-26-regua-status-que-nao-cabia.sql. |
| `detalhes` | String (Text) | sim | — | — |

**Índices:**

- `@@index([tenant_id, invoice_id, dunning_step_id])`
- `@@index([tenant_id, invoice_id])`
- `@@index([executado_em])`

### `dunning_rules`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `nome` | String (VarChar(100)) | não | — | — |
| `descricao` | String (VarChar(255)) | sim | — | — |
| `ativo` | Int (SmallInt) | não | — | padrão `1` |
| `is_default` | Int (SmallInt) | não | — | padrão `0` |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id, ativo])`

### `dunning_steps`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `dunning_rule_id` | BigInt | não | — | — |
| `ordem` | Int | não | — | padrão `0` |
| `dias_offset` | Int | não | — | — |
| `canal` | String (VarChar(20)) | não | — | padrão `"whatsapp"` |
| `acao` | String (VarChar(30)) | não | — | padrão `"notificar"` |
| `assunto` | String (VarChar(255)) | sim | — | — |
| `mensagem` | String (Text) | sim | — | — |
| `ativo` | Int (SmallInt) | não | — | padrão `1` |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id, dunning_rule_id, ordem])`

### `expenses`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `descricao` | String (VarChar(255)) | não | — | — |
| `categoria` | String (VarChar(50)) | sim | — | — |
| `valor` | Decimal (Decimal(10, 2)) | não | 🟡 financeiro | — |
| `data` | DateTime (Date) | sim | — | — |
| `fornecedor` | String (VarChar(255)) | sim | — | — |
| `status` | String (VarChar(20)) | não | — | padrão `"pendente"` |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id])`

### `fila_de_sincronizacao`


> Caixa de saida (e de entrada) da conversa com a plataforma de rastreamento.
>
> Existe porque essa conversa nao tinha memoria: deu errado, virava uma linha
> de log e acabava. Uma escrita perdida numa madrugada em que a plataforma
> recusa conexao — 211 vezes em 9h, medido em 27/08/2026 — nao era tentada de
> novo por ninguem, e a empresa ficava acreditando que tinha suspendido o
> servico de quem nao paga.
>
> O motivo completo, inclusive por que a recusa da trava de somente leitura
> NAO entra aqui, esta em prisma/sql/2026-08-27-fila-de-sincronizacao.sql.

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `operacao` | String (VarChar(40)) | não | — | `saida.*` o RASTOR fala; `entrada.*` o RASTOR pergunta. |
| `alvo` | String (VarChar(120)) | não | — | padrão `"-"` · Id do aparelho na plataforma. `-` nas de entrada, que valem para a empresa inteira — nunca NULL: NULL nao colide com NULL num indice unico, e a dedupe deixaria de valer justo para as linhas que mais se repetem. |
| `carga` | String (Text) | sim | — | — |
| `status` | String (VarChar(20)) | não | — | padrão `"pendente"` · pendente \| executando \| concluido \| erro |
| `tentativas` | Int (SmallInt) | não | — | padrão `0` |
| `erro` | String (Text) | sim | — | — |
| `proxima_tentativa` | DateTime | sim | — | Nulo significa "pode ir agora". |
| `origem` | String (VarChar(60)) | sim | — | — |
| `concluido_em` | DateTime | sim | — | — |
| `created_at` | DateTime | não | — | — |
| `updated_at` | DateTime | não | — | — |

**Índices:**

- `@@index([tenant_id, status, proxima_tentativa], map: "idx_fila_sinc_fila")`
- `@@index([status, proxima_tentativa], map: "idx_fila_sinc_status")`

### `fiscal_contracts`


> A contratacao em si, por CNPJ. Guarda o CNPJ no proprio contrato, e nao
> so o vinculo com a empresa: o documento que aparece na nota e o que foi
> contratado, e se o cadastro da empresa mudar depois, o contrato continua
> dizendo sob qual CNPJ o servico foi vendido.

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `cnpj` | String (VarChar(20)) | não | 🟠 pessoal | — |
| `package_id` | BigInt | não | — | — |
| `status` | String (VarChar(20)) | não | — | padrão `"ativo"` |
| `inicio` | DateTime (Date) | não | — | — |
| `fim` | DateTime (Date) | sim | — | Vigencia aberta enquanto NULO. |
| `observacao` | String (Text) | sim | — | — |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id, status])`

### `fiscal_notes`


> Cada nota pedida, com o que voltou do provedor. Existe mesmo quando a
> emissao falha: sem esse rastro nao ha como responder "a nota daquela
> fatura saiu?" sem ir consultar a prefeitura uma por uma.

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `client_id` | BigInt | sim | — | — |
| `invoice_id` | BigInt | sim | — | — |
| `provider` | String (VarChar(30)) | não | — | padrão `"asaas"` |
| `provider_id` | String (VarChar(100)) | sim | — | — |
| `status` | String (VarChar(30)) | não | — | padrão `"pendente"` · Status do provedor: SCHEDULED, SYNCHRONIZED, AUTHORIZED, PROCESSING_CANCELLATION, CANCELED, CANCELLATION_DENIED, ERROR. |
| `status_descricao` | String (Text) | sim | — | — |
| `numero` | String (VarChar(60)) | sim | — | — |
| `rps_serie` | String (VarChar(20)) | sim | — | — |
| `rps_numero` | String (VarChar(60)) | sim | — | — |
| `codigo_verificacao` | String (VarChar(100)) | sim | — | — |
| `valor` | Decimal (Decimal(10, 2)) | não | 🟡 financeiro | padrão `0` |
| `deducoes` | Decimal (Decimal(10, 2)) | não | — | padrão `0` |
| `descricao_servico` | String (Text) | sim | — | — |
| `competencia` | DateTime (Date) | sim | — | — |
| `pdf_url` | String (VarChar(500)) | sim | — | — |
| `xml_url` | String (VarChar(500)) | sim | — | — |
| `erro` | String (Text) | sim | — | — |
| `excedente` | Int (SmallInt) | não | — | padrão `0` · 1 quando a nota passou da franquia do pacote — e o que permite cobrar o excedente depois sem recontar tudo. |
| `periodo` | String (VarChar(7)) | não | — | Competencia usada para a contagem da franquia (YYYY-MM). Fica gravada porque o mes da contagem e o do PEDIDO, e a data de competencia pode ser futura. |
| `motivo_cancelamento` | String (Text) | sim | — | — |
| `cancelada_em` | DateTime | sim | — | — |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@unique([provider, provider_id], name: "uniq_provider_nota", map: "uniq_provider_nota")`
- `@@index([tenant_id, status])`
- `@@index([tenant_id, periodo])`
- `@@index([tenant_id, invoice_id])`

### `fiscal_packages`


> Catalogo de pacotes, mantido pela plataforma (super_admin). O preco e a
> franquia vivem aqui; quem contrata aponta para uma linha desta tabela.

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `nome` | String (VarChar(100)) | não | — | — |
| `descricao` | String (VarChar(255)) | sim | — | — |
| `notas_incluidas` | Int | não | — | padrão `0` · Franquia mensal de notas emitidas. |
| `valor_mensal` | Decimal (Decimal(10, 2)) | não | 🟡 financeiro | padrão `0` |
| `valor_excedente` | Decimal (Decimal(10, 2)) | sim | 🟡 financeiro | Preco por nota acima da franquia. NULO = pacote NAO admite excedente: estourou a franquia, a emissao para ate trocar de pacote. E a diferenca entre "cobra mais" e "nao deixa passar", e ela precisa ser explicita. |
| `status` | String (VarChar(20)) | não | — | padrão `"ativo"` |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

### `fiscal_settings`


> Dados que a prefeitura exige e que nao mudam a cada nota: servico
> municipal, aliquota, descricao padrao. Um por empresa.

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `provider` | String (VarChar(30)) | não | — | padrão `"asaas"` · Por onde a nota sai: "asaas" ou "captureservices". A franquia do pacote e a mesma nos dois — o provedor troca o transporte, nao a regra de quantas notas cabem no mes. |
| `municipal_service_id` | String (VarChar(60)) | sim | — | Quando a prefeitura publica lista de servicos, manda-se o ID; quando nao publica, o codigo. O nome vai sempre. |
| `municipal_service_code` | String (VarChar(60)) | sim | — | — |
| `municipal_service_name` | String (VarChar(255)) | sim | — | — |
| `descricao_servico` | String (Text) | sim | — | — |
| `aliquota_iss` | Decimal (Decimal(5, 2)) | não | — | padrão `0` |
| `iss_retido` | Int (SmallInt) | não | — | padrão `0` |
| `deducoes` | Decimal (Decimal(10, 2)) | não | — | padrão `0` |
| `observacoes` | String (Text) | sim | — | — |
| `dias_para_emitir` | Int | não | — | padrão `0` · Dias entre o pedido e a data de competencia da nota (0 = hoje). |
| `inscricao_municipal` | String (VarChar(30)) | sim | — | Inscricao municipal do emitente (sIM). |
| `tributacao_rps` | String (VarChar(10)) | não | — | padrão `"T"` · Codigo de tributacao do RPS (sTributacaoRPS). "T" = tributado no municipio. |
| `aliquota_pis` | Decimal (Decimal(5, 2)) | não | — | padrão `0` |
| `aliquota_cofins` | Decimal (Decimal(5, 2)) | não | — | padrão `0` |
| `aliquota_csll` | Decimal (Decimal(5, 2)) | não | — | padrão `0` |
| `aliquota_ir` | Decimal (Decimal(5, 2)) | não | — | padrão `0` |
| `aliquota_ibs` | Decimal (Decimal(5, 2)) | não | — | padrão `0` · Reforma tributaria (sIBS/sCBS). So vao para o provedor no layout 2026. |
| `aliquota_cbs` | Decimal (Decimal(5, 2)) | não | — | padrão `0` |
| `layout_2026` | Int (SmallInt) | não | — | padrão `0` · 1 = usa a operacao eNFSe2026 (com IBS/CBS) em vez de eNFSe. |
| `email_notificacao` | String (VarChar(255)) | sim | — | Copia da nota emitida (sEmail). Vazio manda para o e-mail do cliente. |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

### `fornecedores`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `nome` | String (VarChar(100)) | não | 🟠 pessoal | — |
| `cnpj` | String (VarChar(20)) | sim | — | — |
| `contato` | String (VarChar(100)) | sim | 🟠 pessoal | — |
| `telefone` | String (VarChar(20)) | sim | 🟠 pessoal | — |
| `email` | String (VarChar(255)) | sim | 🟠 pessoal | — |
| `site` | String (VarChar(255)) | sim | — | — |
| `observacao` | String (Text) | sim | — | — |
| `status` | String (VarChar(20)) | não | — | padrão `"ativo"` |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id])`

### `geofence_vehicles`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `geofence_id` | BigInt | não | — | — |
| `vehicle_id` | BigInt | não | — | — |
| `created_at` | DateTime | sim | — | — |

**Índices:**

- `@@unique([geofence_id, vehicle_id], name: "geofence_vehicle_unique")`

### `geofences`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `id_externo` | Int | sim | — | Id da cerca na plataforma: e por ele que a sincronizacao sabe se ja existe aqui, em vez de criar copia a cada rodada. |
| `nome` | String (VarChar(255)) | não | — | — |
| `descricao` | String (VarChar(255)) | sim | — | — |
| `tipo` | String (VarChar(20)) | não | — | padrão `"circle"` |
| `coordenadas` | String (Text) | sim | — | — |
| `area_plataforma` | String (Text) | sim | — | Area no formato que a plataforma devolve (CIRCLE/POLYGON, WKT). Faltava aqui e existia no MySQL: `sync.geocerca.ts` grava neste campo, entao o corte para PostgreSQL quebrava a sincronizacao de geocercas. |
| `raio` | Int | sim | — | — |
| `cor` | String (VarChar(7)) | não | — | padrão `"#FF0000"` |
| `alerta_entrada` | Int (SmallInt) | não | — | padrão `1` |
| `alerta_saida` | Int (SmallInt) | não | — | padrão `1` |
| `velocidade_max` | Int | sim | — | — |
| `status` | String (VarChar(20)) | não | — | padrão `"ativo"` |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id])`
- `@@unique([tenant_id, id_externo], map: "uk_geofences_externo")`

### `indicadores`


> Quem INDICA cliente para a empresa sem ser cliente dela: mecanico,
> despachante, corretor de seguro, frentista. Ate 26/09/2026 indicador so
> podia ser CLIENTE (`referrals.indicador_client_id`), e o parceiro que mais
> traz placa nao tinha onde ser cadastrado — nem para saber quanto trouxe,
> nem para pagar o que se combinou com ele.

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `nome` | String (VarChar(255)) | não | 🟠 pessoal | — |
| `cpf_cnpj` | String (VarChar(20)) | sim | 🟠 pessoal | — |
| `telefone` | String (VarChar(20)) | sim | 🟠 pessoal | — |
| `email` | String (VarChar(255)) | sim | 🟠 pessoal | — |
| `cidade` | String (VarChar(100)) | sim | 🟠 pessoal | — |
| `chave_pix` | String (VarChar(120)) | sim | 🟠 pessoal | Para onde vai a recompensa. E dado pessoal: CPF, telefone ou e-mail. |
| `recompensa_padrao` | Decimal (Decimal(10, 2)) | sim | 🟡 financeiro | Quanto se combinou pagar por cliente indicado que FECHOU. Nulo = sem valor combinado, e nao zero: zero seria "combinamos nao pagar". |
| `observacao` | String (Text) | sim | — | — |
| `status` | String (VarChar(20)) | não | — | padrão `"ativo"` |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id, status])`

### `indices_economicos`


> A variacao mensal de um indice economico.
>
> SEM `tenant_id` de proposito: o IPCA e nacional. Uma copia por empresa
> permitiria que duas empresas discordassem sobre quanto o IPCA variou em
> marco, e o indice deixaria de ser o que o contrato promete — "indice
> oficial" — para virar opiniao de quem digitou.

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `indice` | String (VarChar(20)) | não | — | `ipca` hoje. A coluna existe porque a clausula 12.3 preve substituicao ("ou, na sua extincao, por indice oficial que o substitua"). |
| `competencia` | DateTime (Date) | não | — | Primeiro dia do mes de competencia. Dia fixo em 1 para o mes ser chave. |
| `variacao_pct` | Decimal (Decimal(8, 4)) | não | — | Variacao do MES, em pontos percentuais. 0.44 significa 0,44%. Pode ser negativa: deflacao existe, e o contrato nao a exclui. |
| `fonte` | String (VarChar(255)) | sim | — | — |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@unique([indice, competencia], map: "uk_indice_competencia")`

### `installation_points`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `nome` | String (VarChar(255)) | não | — | — |
| `responsavel` | String (VarChar(255)) | sim | 🟠 pessoal | — |
| `endereco` | String (VarChar(255)) | sim | — | — |
| `cidade` | String (VarChar(255)) | sim | — | — |
| `estado` | String (VarChar(2)) | sim | — | — |
| `telefone` | String (VarChar(20)) | sim | 🟠 pessoal | — |
| `valor_por_instalacao` | Decimal (Decimal(10, 2)) | sim | 🟡 financeiro | — |
| `status` | String (VarChar(20)) | não | — | padrão `"ativo"` |
| `latitude` | Decimal (Decimal(10, 7)) | sim | — | Onde o ponto fica no mapa. Preenchidas UMA vez, quando o endereco e gravado (ver `services/geocodificacao.ts`): consultar o geocodificador a cada abertura de tela sairia caro e deixaria o mapa na mao da rede do navegador. Nulo = sem endereco, endereco nao reconhecido, ou cadastro anterior a 06/10/2026 — e a tela diz "sem mapa" em vez de cravar um pino em (0,0), que cai no meio do oceano. |
| `longitude` | Decimal (Decimal(10, 7)) | sim | — | — |
| `geocodificado_em` | DateTime | sim | — | Separa "nunca tentamos" de "tentamos e nao achamos" — sem ela o sistema reconsultaria para sempre todo endereco que o geocodificador nao conhece. |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id])`

### `installers`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `user_id` | BigInt | sim | — | — |
| `nome` | String (VarChar(255)) | não | 🟠 pessoal | — |
| `telefone` | String (VarChar(20)) | sim | 🟠 pessoal | — |
| `cidade` | String (VarChar(100)) | sim | 🟠 pessoal | — |
| `valor_instalacao` | Decimal (Decimal(10, 2)) | sim | 🟡 financeiro | — |
| `codigo` | String (VarChar(20)) | sim | — | — |
| `status` | String (VarChar(20)) | não | — | padrão `"ativo"` |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id])`

### `invoices`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `client_id` | BigInt | sim | — | — |
| `valor` | Decimal (Decimal(10, 2)) | não | 🟡 financeiro | — |
| `status` | String (VarChar(20)) | não | — | — |
| `vencimento` | DateTime (Date) | sim | — | — |
| `provider` | String (VarChar(30)) | sim | — | — |
| `provider_id` | String (VarChar(100)) | sim | — | — |
| `provider_customer_id` | String (VarChar(100)) | sim | — | — |
| `notification_id` | String (VarChar(100)) | sim | — | — |
| `cpf_cliente` | String (VarChar(20)) | sim | 🟠 pessoal | — |
| `telefone_cliente` | String (VarChar(20)) | sim | 🟠 pessoal | — |
| `periodo_inicio` | DateTime (Date) | sim | — | O PERIODO que esta fatura cobre — diferente de `vencimento`, que e quando o dinheiro deve entrar. Os dois se confundem no caso simples e se separam justo no que importa: quem ativou no dia 20 recebe uma fatura de onze dias que vence no dia 10 do mes seguinte.  Sem eles o pro rata die da clausula 12.2 nao tem denominador, e a pergunta "esta competencia ja foi cobrada?" continuaria sendo deduzida do vencimento — proxy que erra sempre que o dia de vencimento muda. |
| `periodo_fim` | DateTime (Date) | sim | — | — |
| `recorrente` | Int (SmallInt) | sim | — | padrão `0` |
| `proximo_vencimento` | DateTime (Date) | sim | — | — |
| `link_boleto` | String (VarChar(500)) | sim | — | — |
| `qr_code` | String (Text) | sim | — | — |
| `descricao` | String (VarChar(255)) | sim | — | Meio escolhido: boleto, pix, cartao ou indefinido. O que a cobranca diz ao cliente. Parcela de carne precisa dizer "Mensalidade (3/12)" — informacao que nao da para reconstruir depois. |
| `data_pagamento` | DateTime | sim | — | Quando o dinheiro entrou. Diferente de `updated_at` (muda a cada edicao) e de `vencimento` (quando DEVERIA ter entrado). |
| `meio_pagamento` | String (VarChar(20)) | sim | — | — |
| `pix_qrcode_imagem` | String (Text) | sim | — | PNG do QR Code em base64. `qr_code` (acima) guarda o COPIA-E-COLA — os dois nomes se parecem e sao coisas diferentes: um se cola, o outro se aponta a camera. |
| `pix_expira_em` | DateTime | sim | — | — |
| `linha_digitavel` | String (VarChar(80)) | sim | — | Vem de chamada SEPARADA no gateway, e por isso nunca era buscada. |
| `carne_id` | String (VarChar(40)) | sim | — | Carne: o grupo. Um carne e um conjunto de faturas, nao uma entidade a parte — tabela propria teria id, tenant e nada mais. |
| `parcela` | Int | sim | — | — |
| `total_parcelas` | Int | sim | — | — |
| `pdf` | String (VarChar(500)) | sim | — | — |
| `token_publico` | String (VarChar(64)) | sim | 🔴 segredo | abre a fatura SEM login (v6.8.5). Quem tem o token ve valor, vencimento e meio de pagamento daquele cliente. Gerado sob demanda, justamente para fatura que ninguem cobrou nao ter porta aberta. |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id])`
- `@@index([provider, provider_id], map: "idx_invoices_provider")`

### `job_runs`


> Uma linha por rodada de job do agendador.
>
> Existe porque o estado do agendador vivia SO na memoria do processo: depois
> de qualquer restart, `GET /automations/workers` dizia "nunca rodou" para os
> jobs diarios, e a tela de Sincronizacao mostrava isso. Em 21/08/2026 o
> sistema tinha sincronizado as 04:00 e a tela afirmava o contrario — a pior
> especie de defeito cosmetico, porque leva a concluir que o sistema parou.
>
> Serve tambem para o `diaAtendido`: sem persistir, um restart entre 04:00 e
> 04:55 (a janela diaria) faria o job diario rodar DE NOVO. Para a
> `regua-cobranca` isso e a leva inteira de cobrancas saindo duas vezes.

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `nome` | String (VarChar(60)) | não | — | — |
| `dia_atendido` | String (VarChar(10)) | sim | — | Dia civil local que esta rodada atendeu, `YYYY-MM-DD`. Nulo em job de intervalo. |
| `iniciado_em` | DateTime | não | — | — |
| `concluido_em` | DateTime | não | — | — |
| `ok` | Boolean | não | — | — |
| `resultado` | String (Text) | sim | — | Resumo do retorno, em JSON. Cortado: o que interessa e o numero, nao o dump. |
| `erro` | String (Text) | sim | — | — |

**Índices:**

- `@@index([nome, concluido_em])`

### `last_positions`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `vehicle_id` | BigInt | não | — | — |
| `latitude` | Decimal (Decimal(10, 7)) | não | 🟠 pessoal | — |
| `longitude` | Decimal (Decimal(10, 7)) | não | 🟠 pessoal | — |
| `velocidade` | Int | sim | — | padrão `0` |
| `ignicao` | Int (SmallInt) | sim | — | — |
| `bloqueio` | Int (SmallInt) | sim | — | O motor esta cortado? 1 bloqueado, 0 livre, NULL quando o aparelho nao sabe responder.  Mesma regra de tres valores da `ignicao`, e pelo mesmo motivo: gravar 0 a partir de silencio afirmaria "este carro esta livre" sobre um aparelho que nunca respondeu — e quem le a tela trata isso como fato apurado.  Vem de `attributes.blocked` (ver `bloqueioDaPosicao`). Existe aqui, e nao so na consulta por veiculo, porque a LISTA do mapa precisa dela: perguntar a plataforma veiculo a veiculo para desenhar 400 cartoes nao e opcao. |
| `curso` | Int | sim | — | — |
| `altitude` | Int | sim | — | — |
| `endereco` | String (VarChar(255)) | sim | 🟠 pessoal | — |
| `data_hora` | DateTime | sim | — | — |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@unique([tenant_id, vehicle_id], map: "uk_last_positions_veiculo")`
- `@@index([tenant_id, updated_at], map: "idx_last_positions_tenant_updated")`

### `motivos_de_acao`


> Por que um registro foi inativado, excluido ou reativado.
> O painel sempre exigiu esse motivo e ate 19/08/2026 o descartava em ~24
> telas. Ver middleware/motivo-da-acao.ts e
> prisma/sql/2026-08-19-motivo-de-acao.sql.

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | sim | — | — |
| `usuario_id` | BigInt | sim | — | — |
| `entidade` | String (VarChar(60)) | não | — | — |
| `registro_id` | String (VarChar(40)) | não | — | — |
| `acao` | String (VarChar(20)) | não | — | — |
| `motivo_tipo` | String (VarChar(60)) | sim | — | — |
| `motivo_detalhe` | String (Text) | sim | — | — |
| `created_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id, entidade, registro_id], map: "idx_motivos_entidade")`
- `@@index([tenant_id, created_at], map: "idx_motivos_data")`

### `notifications`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `client_id` | BigInt | sim | — | — |
| `tipo` | String (VarChar(30)) | sim | — | — |
| `canal` | String (VarChar(30)) | sim | — | — |
| `assunto` | String (VarChar(255)) | sim | — | — |
| `mensagem` | String (Text) | sim | — | — |
| `destinatario` | String (VarChar(255)) | sim | — | — |
| `status` | String (VarChar(20)) | não | — | padrão `"pendente"` |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id])`

### `nps_responses`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `client_id` | BigInt | sim | — | — |
| `service_order_id` | BigInt | sim | — | — |
| `token` | String (VarChar(64)) | não | 🔴 segredo | abre a pesquisa de satisfacao daquele cliente sem login |
| `nota` | Int (SmallInt) | sim | — | — |
| `comentario` | String (Text) | sim | 🟠 pessoal | — |
| `whatsapp_enviado` | Int (SmallInt) | não | — | padrão `0` |
| `respondido_em` | DateTime | sim | — | — |
| `created_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id, client_id])`
- `@@index([tenant_id, service_order_id])`
- `@@index([tenant_id, respondido_em])`

### `operadoras`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `nome` | String (VarChar(100)) | não | — | — |
| `tipo` | String (VarChar(10)) | não | — | padrão `"movel"` |
| `fornecedor_id` | BigInt | sim | — | — |
| `tecnologias` | String (Text) | sim | — | — |
| `contato` | String (VarChar(100)) | sim | 🟠 pessoal | — |
| `telefone` | String (VarChar(20)) | sim | 🟠 pessoal | — |
| `site` | String (VarChar(255)) | sim | — | — |
| `observacao` | String (Text) | sim | — | — |
| `status` | String (VarChar(20)) | não | — | padrão `"ativo"` |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id])`

### `pacotes_mb`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `nome` | String (VarChar(100)) | não | — | — |
| `operadora_id` | BigInt | sim | — | — |
| `franquia_mb` | Int | sim | — | — |
| `valor` | Decimal (Decimal(10, 2)) | sim | 🟡 financeiro | — |
| `periodicidade` | String (VarChar(20)) | não | — | padrão `"mensal"` |
| `observacao` | String (Text) | sim | — | — |
| `status` | String (VarChar(20)) | não | — | padrão `"ativo"` |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id])`

### `payment_links`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `invoice_id` | BigInt | sim | — | — |
| `url` | String (VarChar(500)) | não | — | — |
| `status` | String (VarChar(20)) | não | — | padrão `"ativo"` |
| `expires_at` | DateTime | sim | — | — |
| `created_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id, invoice_id])`

### `payments`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `invoice_id` | BigInt | sim | — | — |
| `valor` | Decimal (Decimal(10, 2)) | não | 🟡 financeiro | — |
| `metodo` | String (VarChar(30)) | sim | — | — |
| `status` | String (VarChar(20)) | sim | — | — |
| `data_pagamento` | DateTime | sim | — | — |
| `origem` | String (VarChar(20)) | não | — | padrão `"gateway"` · `gateway` (webhook ou consulta) ou `manual` (o gestor deu baixa). Sem isto, conferir a conta com o extrato do gateway exigiria adivinhar quais lancamentos passaram por ele. |
| `usuario_id` | BigInt | sim | — | Quem deu a baixa. Nulo quando veio do gateway — la nao ha usuario. |
| `observacao` | String (Text) | sim | — | — |
| `registrado_em` | DateTime | sim | — | Quando foi REGISTRADO, que nao e quando foi PAGO. A diferenca e o que uma auditoria pergunta primeiro. |
| `provider` | String (VarChar(30)) | sim | — | — |
| `provider_id` | String (VarChar(100)) | sim | — | — |
| `created_at` | DateTime | sim | — | — |

**Índices:**

- `@@unique([provider, provider_id], name: "uniq_provider_payment", map: "uniq_provider_payment")`
- `@@index([tenant_id, invoice_id])`

### `payouts`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `tipo` | String (VarChar(20)) | não | — | — |
| `pessoa_id` | BigInt | não | — | — |
| `pessoa_origem` | String (VarChar(20)) | sim | — | — |
| `pessoa_nome` | String (VarChar(255)) | não | — | — |
| `periodo` | String (VarChar(7)) | não | — | — |
| `valor_total` | Decimal (Decimal(10, 2)) | não | 🟡 financeiro | padrão `0` |
| `valor_pago` | Decimal (Decimal(10, 2)) | não | 🟡 financeiro | padrão `0` |
| `status` | String (VarChar(20)) | não | — | padrão `"pendente"` |
| `forma_pagamento` | String (VarChar(30)) | sim | — | — |
| `ciclo` | String (VarChar(20)) | não | — | padrão `"mensal"` |
| `comprovante_url` | String (VarChar(500)) | sim | — | — |
| `nf_url` | String (VarChar(500)) | sim | — | — |
| `observacao` | String (Text) | sim | — | — |
| `data_pagamento` | DateTime | sim | — | — |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@unique([tenant_id, tipo, pessoa_origem, pessoa_id, periodo])`
- `@@index([tenant_id, periodo])`
- `@@index([tenant_id, tipo])`

### `plan_vehicle`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `vehicle_id` | BigInt | não | — | — |
| `plan_id` | BigInt | não | — | — |
| `client_id` | BigInt | não | — | — |
| `vendedor_id` | BigInt | sim | — | — |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@unique([tenant_id, vehicle_id], map: "uq_plan_vehicle_placa")`
- `@@index([tenant_id])`
- `@@index([vehicle_id])`
- `@@index([plan_id])`
- `@@index([client_id])`

### `plans`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `nome` | String (VarChar(255)) | não | — | — |
| `descricao` | String (Text) | sim | — | — |
| `valor` | Decimal (Decimal(10, 2)) | não | 🟡 financeiro | — |
| `periodicidade` | String (VarChar(20)) | sim | — | padrão `"mensal"` |
| `tempo_contrato` | Int | sim | — | — |
| `modelo_contrato_id` | BigInt | sim | — | — |
| `carencia_dias` | Int | sim | — | padrão `0` |
| `promocional` | Int (SmallInt) | sim | — | padrão `0` |
| `status` | String (VarChar(20)) | não | — | padrão `"ativo"` |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id])`

### `plate_cache`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `placa` | String (VarChar(10)) | não | — | — |
| `response_json` | String (Text) | não | — | — |
| `created_at` | DateTime | sim | — | — |

### `platform_plans`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `plataforma` | platform_plans_plataforma | não | — | — |
| `nome` | String (VarChar(255)) | não | — | — |
| `max_veiculos` | Int | não | — | — |
| `valor` | Decimal (Decimal(10, 2)) | não | 🟡 financeiro | — |
| `valor_por_veiculo` | Decimal (Decimal(10, 2)) | não | 🟡 financeiro | padrão `0.00` |
| `min_veiculos` | Int | não | — | padrão `0` · Onde a faixa comeca. Sem ele, "51 a 100" e indistinguivel de "ate 100". |
| `valor_minimo` | Decimal (Decimal(10, 2)) | sim | 🟡 financeiro | Piso da cobranca por placa: `max(qtd * valor_por_veiculo, valor_minimo)`. Nulo quando a faixa tem valor fixo. |
| `setup` | Decimal (Decimal(10, 2)) | não | — | padrão `0.00` · Implantacao. Gratuita para quem usa a plataforma TrackMax. Mora no PLANO, e nao numa constante, porque a regra e por tabela de preco. |
| `sob_consulta` | Int (SmallInt) | não | — | padrão `0` · "Acima de 10.000 placas" nao tem preco de tabela. Marcar e diferente de gravar zero: zero seria cobrar nada. |
| `ordem` | Int | não | — | padrão `0` |
| `referencia` | String (VarChar(60)) | sim | — | Marca as faixas vindas da tabela oficial, para o seed atualizar o preco sem tocar em plano criado a mao para um cliente. |
| `status` | platform_plans_status | não | — | padrão `ativo` |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |
| `tenants` | tenants[] | não | — | — |

### `position_history`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `vehicle_id` | BigInt | não | — | — |
| `latitude` | Decimal (Decimal(10, 7)) | não | 🟠 pessoal | — |
| `longitude` | Decimal (Decimal(10, 7)) | não | 🟠 pessoal | — |
| `velocidade` | Int | sim | — | padrão `0` |
| `ignicao` | Int (SmallInt) | sim | — | — |
| `curso` | Int | sim | — | — |
| `altitude` | Int | sim | — | — |
| `endereco` | String (VarChar(255)) | sim | 🟠 pessoal | — |
| `data_hora` | DateTime | não | — | — |

**Índices:**

- `@@index([tenant_id, vehicle_id, data_hora])`
- `@@index([data_hora])`

### `rate_limits`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `action` | String (VarChar(50)) | não | — | — |
| `identifier` | String (VarChar(100)) | não | — | — |
| `expires_at` | DateTime | não | — | — |
| `created_at` | DateTime | não | — | — |

**Índices:**

- `@@index([action, identifier], name: "idx_rate_action_id")`
- `@@index([expires_at], name: "idx_rate_expires")`

### `reajustes`


> Um reajuste APLICADO a uma placa.
>
> E historico, e nao configuracao: cada linha guarda de quanto para quanto, em
> que data, por qual fator e com base em que janela. Aumento de preco e
> exatamente o que o cliente contesta, e "o sistema calculou" nao e resposta —
> tem de dar para refazer a conta anos depois.
>
> O valor VIGENTE de uma placa e o `valor_novo` do reajuste mais recente dela.
> Guardar o valor final, e nao so o fator, evita que a fatura dependa de
> remultiplicar N fatores toda vez — e de o resultado mudar por arredondamento
> conforme a ordem.

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `vehicle_id` | BigInt | não | — | — |
| `vigencia` | DateTime (Date) | não | — | O aniversario que este reajuste atende — a data em que ele passou a valer. |
| `janela_inicio` | DateTime (Date) | não | — | Janela do indice usada, para a conta ser refazivel. |
| `janela_fim` | DateTime (Date) | não | — | — |
| `indice` | String (VarChar(20)) | não | — | — |
| `variacao_pct` | Decimal (Decimal(8, 4)) | não | — | Acumulado da janela, em pontos percentuais. |
| `valor_anterior` | Decimal (Decimal(10, 2)) | não | 🟡 financeiro | — |
| `valor_novo` | Decimal (Decimal(10, 2)) | não | 🟡 financeiro | — |
| `usuario_id` | BigInt | sim | — | — |
| `observacao` | String (Text) | sim | — | — |
| `created_at` | DateTime | sim | — | — |

**Índices:**

- `@@unique([tenant_id, vehicle_id, vigencia], map: "uk_reajuste_placa_vigencia")`
- `@@index([tenant_id, vehicle_id])`

### `referrals`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `indicador_client_id` | BigInt | não | — | — |
| `indicado_lead_id` | BigInt | sim | — | — |
| `indicado_client_id` | BigInt | sim | — | — |
| `codigo_usado` | String (VarChar(20)) | não | — | — |
| `status` | String (VarChar(20)) | não | — | padrão `"pendente"` |
| `recompensa_valor` | Decimal (Decimal(10, 2)) | não | 🟡 financeiro | padrão `0` |
| `recompensa_aplicada` | Int (SmallInt) | não | 🟡 financeiro | padrão `0` |
| `observacao` | String (Text) | sim | — | — |
| `data_indicacao` | DateTime | sim | — | — |
| `data_conversao` | DateTime | sim | — | — |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id, indicador_client_id])`
- `@@index([tenant_id, status])`
- `@@index([codigo_usado])`

### `reports`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `user_id` | BigInt | não | — | — |
| `tipo` | String (VarChar(50)) | não | — | — |
| `data_inicio` | DateTime (Date) | não | — | — |
| `data_fim` | DateTime (Date) | não | — | — |
| `arquivo` | String (VarChar(255)) | sim | — | — |
| `formato` | String (VarChar(10)) | não | — | padrão `"pdf"` |
| `status` | String (VarChar(20)) | não | — | padrão `"gerando"` |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id])`

### `schema_migrations`


> Registro de quais deltas de `prisma/sql/` ja entraram neste banco.
> Quem a gerencia e `prisma/migrar.mjs`, nao o Prisma.
>
> ELA PRECISA ESTAR DECLARADA AQUI, e a razao e a mesma que o migrador
> existe para tratar: `prisma db push` reconcilia o banco com o schema e
> APAGA o que nao conhece. Sem esta declaracao, o push do deploy seguinte
> derrubaria a tabela — e o migrador, sem registro, reaplicaria os 19 deltas
> do zero num banco que ja os tem.
>
> Descoberto em 21/08/2026, no segundo deploy: "You are about to drop the
> `schema_migrations` table, which is not empty (20 rows)". So apareceu
> porque o deploy novo NAO usa `--accept-data-loss` — o antigo usava, e teria
> apagado em silencio.

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `nome` | String (VarChar(160)) | não | — | 🔑 |
| `soma` | String (VarChar(32)) | não | — | — |
| `dialeto` | String (VarChar(10)) | não | — | — |
| `situacao` | String (VarChar(20)) | não | — | — |
| `aplicado_em` | DateTime | não | — | — |

### `seller_commissions`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `seller_id` | BigInt | não | — | — |
| `invoice_id` | BigInt | sim | — | A comissao passa a nascer na ATIVACAO da montagem, e nao no cadastro do cliente. Ver prisma/sql/2026-08-27-comissao-por-ativacao.sql.  `device_assignment_id` e a UNIDADE: um indice unico PARCIAL (em repetiveis/08, porque o Prisma nao expressa unicidade parcial) garante uma comissao por montagem. Por montagem e nao por placa — cliente que cancela e volta dois anos depois e venda nova, com montagem nova.  `origem`: 'cadastro' (caminho antigo) ou 'ativacao'. Padrao 'cadastro' porque linha gravada por codigo que nao conhece a coluna e, por definicao, do caminho antigo. |
| `device_assignment_id` | BigInt | sim | — | — |
| `vehicle_id` | BigInt | sim | — | — |
| `origem` | String (VarChar(20)) | sim | — | padrão `"cadastro"` |
| `valor` | Decimal (Decimal(10, 2)) | não | 🟡 financeiro | — |
| `status` | String (VarChar(20)) | não | — | padrão `"pendente"` |
| `data_receber` | DateTime (Date) | sim | — | — |
| `data_recebido` | DateTime (Date) | sim | — | — |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id, seller_id])`
- `@@index([tenant_id, vehicle_id])`

### `seller_sales`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `seller_id` | BigInt | não | — | — |
| `client_id` | BigInt | não | — | — |
| `valor` | Decimal (Decimal(10, 2)) | não | 🟡 financeiro | — |
| `data` | DateTime (Date) | sim | — | — |
| `created_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id, seller_id])`

### `sellers`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `user_id` | BigInt | sim | — | — |
| `nome` | String (VarChar(255)) | não | 🟠 pessoal | — |
| `telefone` | String (VarChar(20)) | sim | 🟠 pessoal | — |
| `cidade` | String (VarChar(100)) | sim | 🟠 pessoal | — |
| `comissao` | Decimal (Decimal(5, 2)) | não | 🟡 financeiro | padrão `0.00` |
| `meta_mensal` | Decimal (Decimal(10, 2)) | sim | — | — |
| `status` | String (VarChar(20)) | não | — | padrão `"ativo"` |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id])`

### `service_order_checklists`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `service_order_id` | BigInt | não | — | — |
| `item` | String (VarChar(255)) | não | — | — |
| `chave` | String (VarChar(60)) | sim | — | — |
| `status` | Int (SmallInt) | não | — | padrão `0` |
| `observacao` | String (Text) | sim | — | — |
| `momento` | String (VarChar(10)) | não | — | padrão `"antes"` · A passagem a que esta resposta pertence: 'antes' ou 'depois'.  ANTES  = o que ja estava quebrado quando o tecnico chegou (avaria          preexistente). E o que o catalogo de itens sempre significou. DEPOIS = o que continua funcionando quando ele saiu — a unica prova de          que a instalacao nao quebrou nada.  NOT NULL porque aqui o momento e ESTRUTURAL: uma passagem inteira e uma ou outra, e nao existe resposta solta fora das duas. |
| `created_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id, service_order_id])`

### `service_order_items`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `service_order_id` | BigInt | não | — | — |
| `descricao` | String (VarChar(255)) | não | — | — |
| `valor` | Decimal (Decimal(10, 2)) | sim | 🟡 financeiro | — |
| `quantidade` | Int | não | — | padrão `1` |
| `created_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id, service_order_id])`

### `service_order_mensagens`


> A CONVERSA da ordem de servico: um recado por linha, com autor e hora.
>
> Ate 06/10/2026 o tecnico e o escritorio escreviam na MESMA coluna de texto
> (`service_orders.observacoes`) — quem salvasse por ultimo apagava o recado
> do outro, sem aviso. Ver o delta `2026-10-06-recados-da-ordem-*.sql`.

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `service_order_id` | BigInt | não | — | — |
| `user_id` | BigInt | sim | — | Nulo quando a conta foi apagada: o recado fica, o vinculo cai. |
| `autor_nome` | String (VarChar(150)) | sim | 🟠 pessoal | O nome GRAVADO no momento do recado: conta apagada ou renomeada nao pode deixar a conversa sem autor. |
| `autor_perfil` | String (VarChar(30)) | sim | — | — |
| `texto` | String (Text) | não | 🟠 pessoal | — |
| `created_at` | DateTime | não | — | padrão `now(` |

**Índices:**

- `@@index([tenant_id, service_order_id, id])`

### `service_order_photos`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `service_order_id` | BigInt | não | — | — |
| `arquivo` | String (Text) | não | 🟠 pessoal | — |
| `descricao` | String (VarChar(255)) | sim | — | — |
| `latitude` | Decimal (Decimal(10, 7)) | sim | 🟠 pessoal | — |
| `longitude` | Decimal (Decimal(10, 7)) | sim | 🟠 pessoal | — |
| `precisao_m` | Int | sim | — | — |
| `momento` | String (VarChar(10)) | sim | — | 'antes', 'depois', ou NULO quando o tecnico nao classificou.  Aceita nulo de proposito, diferente do check-list: na foto o momento e um ROTULO. Ele fotografa o painel amassado na chegada e o rastreador escondido na saida, mas tambem a nota fiscal e o chassi, que nao sao nem uma coisa nem outra. Forcar um rotulo errado seria o defeito da ignicao, que gravava zero para quem nao respondeu. |
| `created_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id, service_order_id])`

### `service_orders`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `numero_os` | String (VarChar(20)) | sim | — | — |
| `tipo_servico` | String (VarChar(50)) | sim | — | — |
| `contract_id` | BigInt | sim | — | O contrato que originou esta ordem. Nulo quando a OS foi aberta a mao, que segue sendo caso legitimo (manutencao, retirada, correcao). |
| `client_id` | BigInt | sim | — | — |
| `vehicle_id` | BigInt | sim | — | — |
| `device_id` | BigInt | sim | — | — |
| `installation_point_id` | BigInt | sim | — | Onde o servico foi prestado, e quem vendeu. Ver prisma/sql/2026-08-27-os-ponto-e-vendedor.sql.  O ponto ja era cadastro, e o relatorio de instalacoes o atribuia procurando o NOME do ponto dentro de `endereco`, que e texto livre — "CENTRO" casava com todo endereco que contivesse a palavra.  `seller_id` aponta para `sellers` (quem RECEBE comissao), e NAO para `users` como faz `clients.vendedor_id`: vendedor sem conta no painel existe, e `seller_commissions`/`payouts` operam sobre `sellers.id`. |
| `seller_id` | BigInt | sim | — | — |
| `installer_id` | BigInt | sim | — | — |
| `endereco` | String (VarChar(255)) | sim | 🟠 pessoal | — |
| `valor` | Decimal (Decimal(10, 2)) | sim | 🟡 financeiro | — |
| `latitude` | Decimal (Decimal(10, 7)) | sim | — | Onde o servico foi prestado, no mapa. O par gemeo de `installation_points.latitude/longitude`, e pelo mesmo motivo: desenhar endereco exige coordenada, e a ordem so tinha texto.  Preenchidas UMA vez, quando `endereco` e gravado (ver `modules/service-orders/mapa-do-atendimento.ts`). Nulo = sem endereco, endereco que o geocodificador nao reconheceu, ou ordem anterior a 07/10/2026 — e a tela diz "sem mapa" em vez de cravar um pino em (0,0).  NAO confundir com `assinatura_latitude`: aquela e onde o CLIENTE assinou, medida pelo celular do tecnico no fim do servico; esta e o endereco do atendimento, resolvido a partir do texto. Uma prova o que aconteceu, a outra diz para onde ir. |
| `longitude` | Decimal (Decimal(10, 7)) | sim | — | — |
| `geocodificado_em` | DateTime | sim | — | Separa "nunca tentamos" de "tentamos e nao achamos" — sem ela, endereco com referencia ("EM FRENTE AO POSTO") seria reconsultado para sempre. |
| `conversa_encerrada_em` | DateTime | sim | — | A CONVERSA DA ORDEM FOI ENCERRADA? (07/10/2026)  Nulo = aberta. Com data, ninguem escreve mais recado nela — nem a gestao, nem o tecnico —, e a API recusa (`modules/service-orders/recados.ts`).  Pedido do dono: "a parte da mensagem e para encerrar a conversa e nao poder mais mandar mensagem". Encerrar NAO apaga nem esconde nada: a conversa inteira continua a vista, com autor e hora. O que fecha e a porta de escrita, e e isso que faz o combinado virar registro.  `conversa_encerrada_nome` fica gravado ao lado do id pelo mesmo motivo de `service_order_mensagens.autor_nome`: conta de funcionario e apagada ou renomeada, e "quem encerrou" precisa continuar respondido depois disso. |
| `conversa_encerrada_por` | BigInt | sim | — | — |
| `conversa_encerrada_nome` | String (VarChar(150)) | sim | — | — |
| `data_agendada` | DateTime | sim | — | — |
| `hora_agendada` | String (VarChar(5)) | sim | — | — |
| `data_inicio` | DateTime | sim | — | — |
| `data_conclusao` | DateTime | sim | — | — |
| `assinatura` | String (VarChar(255)) | sim | 🟠 pessoal | — |
| `assinatura_nome` | String (VarChar(150)) | sim | 🟠 pessoal | — |
| `assinatura_latitude` | Decimal (Decimal(10, 7)) | sim | 🟠 pessoal | — |
| `assinatura_longitude` | Decimal (Decimal(10, 7)) | sim | 🟠 pessoal | — |
| `assinatura_precisao_m` | Int | sim | — | — |
| `checklist_forma` | String (VarChar(10)) | sim | — | — |
| `transmissao_status` | String (VarChar(30)) | sim | — | O rastreador estava falando quando o tecnico foi embora?  Guarda o que se SABIA no fim da instalacao, e nao o estado de agora — medir de novo uma semana depois responde outra pergunta (o aparelho pode ter emudecido, ou ter sido arrancado num furto). Ver `modules/service-orders/transmissao.ts`.  Sao tres colunas e nao um booleano porque "nao transmite" e "nao sei" nao podem ter a mesma cara: o status diz QUAL elo faltou (`sem_montagem`, `sem_plataforma`, `sem_vinculo`, `plataforma_indisponivel`, `sem_posicao`, `posicao_antiga`, `transmitindo`) e o detalhe traz a frase medida, com a idade da ultima posicao. Nulo = ninguem rodou o teste; nao se deduz reprovacao dele. |
| `transmissao_detalhe` | String (VarChar(255)) | sim | — | — |
| `transmissao_em` | DateTime | sim | — | — |
| `transmissao_local_status` | String (VarChar(30)) | sim | — | E o rastreador CERTO? — "transmitindo" nao responde isso.  IMEI trocado na montagem (um digito, ou o aparelho de cima da caixa) aponta para um rastreador que esta noutro carro ou na prateleira do escritorio. Esse aparelho ESTA ligado, entao reporta posicao, entao o teste de transmissao fica verde e a instalacao e encerrada. A unica pista disponivel em campo e que a posicao dele nao fica onde o tecnico esta.  `transmissao_local_status`: confere, divergente, sem_referencia (a ordem nao tem coordenada de foto nem de assinatura para comparar), sem_coordenada (a posicao veio sem GPS) ou nao_medido. `transmissao_distancia_m` e a distancia em metros ate a evidencia do atendimento.  A coordenada vai junto porque a distancia sozinha nao reconstroi nada: "12 km" nao diz se o aparelho estava no escritorio da empresa, e e isso que se procura ao investigar a troca depois. Ver `modules/service-orders/local-da-instalacao.ts`. |
| `transmissao_distancia_m` | Int | sim | — | — |
| `transmissao_latitude` | Decimal (Decimal(10, 7)) | sim | 🟠 pessoal | — |
| `transmissao_longitude` | Decimal (Decimal(10, 7)) | sim | 🟠 pessoal | — |
| `descricao_problema` | String (Text) | sim | — | — |
| `observacoes` | String (Text) | sim | — | — |
| `status` | String (VarChar(50)) | não | — | — |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id])`
- `@@index([tenant_id, installation_point_id])`
- `@@index([tenant_id, seller_id])`

### `sms_queue`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `client_id` | BigInt | sim | — | — |
| `invoice_id` | BigInt | sim | — | — |
| `numero` | String (VarChar(20)) | não | 🟠 pessoal | — |
| `cliente_nome` | String (VarChar(255)) | sim | 🟠 pessoal | — |
| `texto` | String (Text) | não | 🟠 pessoal | — |
| `status` | String (VarChar(20)) | não | — | padrão `"pendente"` |
| `provider_id` | String (VarChar(64)) | sim | — | — |
| `provider_mt_id` | String (VarChar(64)) | sim | — | — |
| `entrega_status` | String (VarChar(30)) | sim | — | — |
| `operadora` | String (VarChar(60)) | sim | — | — |
| `erro` | String (Text) | sim | — | — |
| `enviado_em` | DateTime | sim | — | — |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id, status])`
- `@@index([tenant_id, provider_id])`

### `subscriptions`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `client_id` | BigInt | não | — | — |
| `valor` | Decimal (Decimal(10, 2)) | não | 🟡 financeiro | — |
| `periodo` | String (VarChar(20)) | sim | — | — |
| `status` | String (VarChar(20)) | não | — | padrão `"ativa"` |
| `proximo_vencimento` | DateTime (Date) | sim | — | — |
| `provider` | String (VarChar(30)) | sim | — | O id da assinatura NO gateway. Sem ele, cancelar aqui deixaria a assinatura viva la, cobrando o cliente todo mes. |
| `provider_id` | String (VarChar(100)) | sim | — | — |
| `meio_pagamento` | String (VarChar(20)) | sim | — | — |
| `descricao` | String (VarChar(255)) | sim | — | — |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id, client_id])`

### `support_messages`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `ticket_id` | BigInt | não | — | — |
| `user_id` | BigInt | sim | — | — |
| `mensagem` | String (Text) | não | — | — |
| `arquivo` | String (VarChar(255)) | sim | 🟠 pessoal | — |
| `created_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id, ticket_id])`

### `support_tickets`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `client_id` | BigInt | sim | — | — |
| `user_id` | BigInt | sim | — | — |
| `assunto` | String (VarChar(255)) | sim | — | — |
| `descricao` | String (Text) | sim | — | — |
| `prioridade` | String (VarChar(20)) | sim | — | padrão `"media"` |
| `status` | String (VarChar(20)) | não | — | padrão `"aberto"` |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id])`

### `sync_marcas`


> Ate onde cada leitura incremental ja chegou.
>
> Sem isto, "reprocessar" nao tem de onde recomecar: ou se rele uma janela
> fixa (e se perde o que for mais antigo que ela) ou se rele tudo — 36 mil
> eventos por dia na frota da APOLLOSAT, medido em 27/08/2026.

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `tenant_id` | BigInt | não | — | — |
| `recurso` | String (VarChar(40)) | não | — | 'eventos', e o que vier depois. |
| `ate` | DateTime | sim | — | — |
| `ultimo_id` | BigInt | sim | — | O maior id ja gravado. O tempo sozinho nao basta: dois eventos no mesmo segundo fazem um corte `>` perder o segundo deles e um `>=` traze-lo repetido. |
| `atualizado_em` | DateTime | não | — | — |

**Índices:**

- `@@id([tenant_id, recurso])`

### `tecnologias`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `nome` | String (VarChar(100)) | não | — | — |
| `descricao` | String (Text) | sim | — | — |
| `status` | String (VarChar(20)) | não | — | padrão `"ativo"` |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id])`

### `tenant_assinaturas`


> O que CADA empresa contratou, e por quanto.

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `modulo` | String (VarChar(30)) | não | — | — |
| `pacote_id` | BigInt | sim | — | NULO = contratado no avulso: paga por unidade usada, sem franquia. |
| `valor_negociado` | Decimal (Decimal(10, 2)) | sim | 🟡 financeiro | Preco combinado com ESTA empresa. Nulo = vale o do pacote. Existe porque desconto negociado e comum, e sem um lugar para ele alguem editaria o pacote — mudando o preco de todo mundo. |
| `status` | String (VarChar(20)) | não | — | padrão `"ativo"` |
| `inicio` | DateTime (Date) | não | — | — |
| `fim` | DateTime (Date) | sim | — | Vigencia aberta enquanto NULO. |
| `observacao` | String (Text) | sim | — | — |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |
| `pacote` | catalogo_pacotes | sim | — | — |

**Índices:**

- `@@index([tenant_id, status])`

### `tenant_integrations`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `tipo` | String (VarChar(30)) | não | — | — |
| `url` | String (VarChar(255)) | sim | — | — |
| `api_key` | String (Text) | sim | 🔴 segredo | credencial de integracao, cifrada ENC: |
| `api_secret` | String (Text) | sim | 🔴 segredo | credencial de integracao, cifrada ENC: |
| `usuario` | String (VarChar(255)) | sim | — | — |
| `senha` | String (Text) | sim | 🔴 segredo | credencial de integracao, cifrada ENC: |
| `token` | String (Text) | sim | 🔴 segredo | credencial de integracao, cifrada ENC: |
| `session_id` | String (VarChar(100)) | sim | — | — |
| `config_extra` | String (Text) | sim | — | — |
| `status` | String (VarChar(20)) | não | — | padrão `"ativo"` |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id, tipo])`

### `tenant_parametros`


> Parametros da empresa que nao tem coluna propria — contratos, ordens de
> servico, cobranca. Uma linha por grupo, o formato de cada grupo declarado e
> validado em src/modules/empresa/empresa.catalogo.ts.
>
> O indice unico (tenant_id, grupo) NAO e decorativo: sem ele duas gravacoes
> concorrentes criam duas linhas do mesmo grupo e a leitura passa a devolver
> uma delas ao acaso — o parametro muda sozinho entre dois F5.

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `grupo` | String (VarChar(40)) | não | — | — |
| `valores` | Json | não | 🟡 financeiro | — |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@unique([tenant_id, grupo], map: "tenant_parametros_tenant_grupo_key")`

### `tenant_settings`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `chave` | String (VarChar(50)) | sim | — | — |
| `valor` | String (Text) | sim | 🟡 financeiro | — |
| `multa_atraso` | Decimal (Decimal(5, 2)) | sim | 🟡 financeiro | — |
| `juros_atraso` | Decimal (Decimal(5, 2)) | sim | 🟡 financeiro | — |
| `chave_pix` | String (VarChar(255)) | sim | — | — |
| `pix_tipo` | String (VarChar(20)) | sim | — | — |
| `pix_beneficiario` | String (VarChar(255)) | sim | — | — |
| `bot_whatsapp_ativo` | Int (SmallInt) | sim | — | padrão `0` |
| `texto_bot_whatsapp` | String (Text) | sim | — | — |
| `hora_inicio_disparo` | String (VarChar(5)) | sim | — | — |
| `hora_fim_disparo` | String (VarChar(5)) | sim | — | — |
| `timezone` | String (VarChar(255)) | sim | — | padrão `"America/Fortaleza"` |
| `moeda` | String (VarChar(5)) | sim | — | padrão `"BRL"` |
| `dias_bloqueio` | Int | sim | — | — |
| `dias_notificacao` | Int | sim | — | — |
| `texto_contrato` | String (Text) | sim | — | — |
| `texto_fatura` | String (Text) | sim | — | — |
| `texto_fatura_atraso` | String (Text) | sim | — | — |
| `empresa_nome` | String (VarChar(255)) | sim | — | — |
| `empresa_nome_fantasia` | String (VarChar(255)) | sim | — | — |
| `empresa_cnpj` | String (VarChar(20)) | sim | — | — |
| `empresa_ie` | String (VarChar(30)) | sim | — | — |
| `empresa_im` | String (VarChar(30)) | sim | — | — |
| `empresa_cpf_responsavel` | String (VarChar(14)) | sim | — | — |
| `empresa_responsavel` | String (VarChar(255)) | sim | — | — |
| `empresa_email` | String (VarChar(255)) | sim | — | — |
| `empresa_email_financeiro` | String (VarChar(255)) | sim | — | — |
| `empresa_telefone` | String (VarChar(20)) | sim | — | — |
| `empresa_whatsapp` | String (VarChar(20)) | sim | — | — |
| `empresa_site` | String (VarChar(255)) | sim | — | — |
| `empresa_logo_url` | String (VarChar(500)) | sim | — | — |
| `empresa_cep` | String (VarChar(10)) | sim | — | — |
| `empresa_endereco` | String (VarChar(255)) | sim | — | — |
| `empresa_numero` | String (VarChar(20)) | sim | — | — |
| `empresa_complemento` | String (VarChar(100)) | sim | — | — |
| `empresa_bairro` | String (VarChar(100)) | sim | — | — |
| `empresa_cidade` | String (VarChar(100)) | sim | — | — |
| `empresa_uf` | String (VarChar(2)) | sim | — | — |
| `empresa_pais` | String (VarChar(50)) | sim | — | padrão `"Brasil"` |
| `google_analytics_id` | String (VarChar(50)) | sim | — | — |
| `google_tag_manager_id` | String (VarChar(50)) | sim | — | — |
| `facebook_pixel_id` | String (VarChar(50)) | sim | — | — |
| `link_afiliado` | String (VarChar(500)) | sim | — | — |
| `newsletter_ativo` | Int (SmallInt) | sim | — | padrão `0` |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id])`

### `tenants`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `empresa_nome` | String (VarChar(255)) | não | — | — |
| `nome_fantasia` | String (VarChar(255)) | sim | 🟠 pessoal | — |
| `cnpj` | String (VarChar(20)) | não | 🟠 pessoal | — |
| `email` | String (VarChar(255)) | não | 🟠 pessoal | — |
| `telefone` | String (VarChar(20)) | sim | 🟠 pessoal | — |
| `endereco` | String (VarChar(255)) | sim | 🟠 pessoal | — |
| `bairro` | String (VarChar(255)) | sim | 🟠 pessoal | — |
| `cidade` | String (VarChar(255)) | sim | 🟠 pessoal | — |
| `estado` | String (VarChar(2)) | sim | — | — |
| `cep` | String (VarChar(10)) | sim | 🟠 pessoal | — |
| `site` | String (VarChar(255)) | sim | — | — |
| `dns_rastor` | String (VarChar(255)) | sim | — | — |
| `logo` | String (VarChar(255)) | sim | — | — |
| `plano` | String (VarChar(255)) | não | — | padrão `"basico"` |
| `platform_plan_id` | BigInt | sim | — | — |
| `status` | tenants_status | não | — | padrão `ativo` |
| `modo_operacao` | String (VarChar(20)) | sim | — | padrão `"api"` · `api` (o padrao desde 01/10/2026) ou `manual`.  Quem contrata o RASTOR ja tem plataforma de rastreamento; nascer em `manual` fazia a empresa nova digitar a mao o que a plataforma entrega. A porta de verdade e `tenants.service.ts` — este default so vale para INSERT direto (seed, script, SQL), e os dois concordam de proposito. |
| `ambiente` | String (VarChar(20)) | não | — | padrão `"producao"` · Esta empresa pode receber dado INVENTADO por script?  `producao` (o padrao) ou `sandbox`. Nasceu em 01/09/2026, depois de `simular-empresa.mjs` rodar contra a empresa 2 — real, 110 clientes — e gravar preco arbitrado por faixa de frota em 393 placas. O faturamento cobrou 32 clientes de verdade em cima disso.  SANDBOX E OPT-IN, e essa e a decisao. O padrao protege: empresa nova nasce `producao` e os scripts a recusam sem ninguem precisar lembrar de nada. O contrario — marcar as reais — deixaria a proxima empresa real desprotegida no dia em que fosse criada, que e exatamente o modo como a trava antiga falhou: ela era `if (TENANT === 2)`, uma lista de ids que envelhece na primeira empresa nova.  Nao e derivavel do dado: em 28/08 a empresa 2 tinha ZERO faturas, igual as de teste. Qualquer heuristica de "parece vazia, entao e sandbox" teria aprovado justamente o caso que causou o estrago. |
| `api_plataforma` | String (VarChar(50)) | sim | — | — |
| `api_url` | String (VarChar(255)) | sim | — | — |
| `api_porta` | String (VarChar(10)) | sim | — | — |
| `api_email` | String (Text) | sim | — | SEGREDOS CIFRADOS: `Text`, e nao `VarChar(255)`.  Eram 255, e a chave do Asaas (~178 chars) vira 284 depois de cifrada — nenhuma cabia. Oito tentativas de cadastrar deram HTTP 500 com "Estamos passando por uma instabilidade", e a vistoria lia isso como "ninguem contratou gateway". Ver prisma/sql/2026-08-28-segredo-cifrado-nao-cabe-em-255.sql. |
| `api_senha` | String (Text) | sim | 🔴 segredo | senha da plataforma de rastreamento (TrackMax/Traccar), cifrada ENC: |
| `api_token` | String (Text) | sim | 🔴 segredo | token da plataforma de rastreamento, cifrado ENC: |
| `api_verify_tls` | Int (SmallInt) | sim | — | padrão `1` |
| `ultima_sync` | DateTime | sim | — | — |
| `integ_whatsapp_url` | String (VarChar(255)) | sim | — | — |
| `integ_whatsapp_token` | String (Text) | sim | 🔴 segredo | token do provedor de WhatsApp, cifrado ENC: |
| `integ_whatsapp_session` | String (VarChar(100)) | sim | — | — |
| `integ_billing_tipo` | String (VarChar(30)) | sim | — | — |
| `integ_billing_url` | String (VarChar(255)) | sim | — | — |
| `integ_billing_token` | String (Text) | sim | 🔴 segredo | chave do gateway de cobranca (Asaas), cifrada ENC: — a que apareceu num print |
| `integ_smtp_host` | String (VarChar(255)) | sim | — | — |
| `integ_smtp_porta` | String (VarChar(10)) | sim | — | — |
| `integ_smtp_usuario` | String (VarChar(255)) | sim | — | — |
| `integ_smtp_senha` | String (Text) | sim | 🔴 segredo | senha do servidor de e-mail, cifrada ENC: |
| `integ_smtp_criptografia` | String (VarChar(10)) | sim | — | — |
| `integ_smtp_remetente` | String (VarChar(255)) | sim | — | — |
| `integ_sms_provedor` | String (VarChar(30)) | sim | — | — |
| `integ_sms_url` | String (VarChar(255)) | sim | — | — |
| `integ_sms_token` | String (Text) | sim | 🔴 segredo | token do gateway de SMS, cifrado ENC: |
| `integ_sms_remetente` | String (VarChar(50)) | sim | — | — |
| `numero` | String (VarChar(20)) | sim | 🟠 pessoal | — |
| `complemento` | String (VarChar(100)) | sim | 🟠 pessoal | — |
| `pais` | String (VarChar(50)) | sim | — | padrão `"BRASIL"` |
| `responsavel` | String (VarChar(255)) | sim | 🟠 pessoal | — |
| `cpf_responsavel` | String (VarChar(14)) | sim | — | — |
| `data_abertura` | DateTime (Date) | sim | — | — |
| `email_financeiro` | String (VarChar(255)) | sim | — | — |
| `whatsapp` | String (VarChar(20)) | sim | — | — |
| `logo_url` | String (VarChar(500)) | sim | — | — |
| `icone_url` | String (VarChar(500)) | sim | — | O icone QUADRADO da empresa — aba do navegador, atalho no celular, PWA.  Nao e o `logo_url`: aquele e horizontal (900x219 no primeiro caso real) e vira uma tira ilegivel quando o navegador o reduz a 32x32. Era por isso que a aba continuava dizendo "RASTOR" mesmo com o logo da empresa dentro do painel — a marca chegava depois do login, e nao antes.  Um PNG quadrado grande basta para todos os tamanhos: o navegador reduz bem, e o que ele nao faz e inventar o recorte quadrado de uma imagem larga. Nulo = usa o icone do RASTOR, como sempre foi. |
| `inscricao_estadual` | String (VarChar(30)) | sim | — | — |
| `inscricao_municipal` | String (VarChar(30)) | sim | — | — |
| `regime_tributario` | String (VarChar(30)) | sim | — | — |
| `faturamento_dia` | Int (SmallInt) | sim | — | O dia do mes em que a PLATAFORMA fatura esta empresa.  Nao confundir com `tenant_parametros` grupo `cobranca` (`dia_vencimento_padrao`): aquele e o dia em que a EMPRESA cobra os CLIENTES dela. Sao as duas pontas opostas da mesma palavra, e gravar uma no lugar da outra muda o vencimento das faturas de quem nao pediu nada.  Nasceu em 28/09/2026 com a ficha da DRIVE RASTREAMENTO (empresa 65), que trazia "dia de faturamento 15" e "precisa de nota fiscal: sim" — dois campos do contrato sem nenhuma coluna no sistema.  Editavel so pelo super_admin, e por isso fora de `empresa.catalogo.ts`: no catalogo, a propria empresa mudaria pela tela de Cadastro da Empresa o dia em que ela e cobrada.  Nulo e o normal nas empresas anteriores a esta data: ninguem declarou. Quem for ler para faturar trata nulo como "nao combinado", nunca zero. |
| `faturamento_emite_nota` | Int (SmallInt) | sim | — | A fatura que a PLATAFORMA emite para esta empresa sai com nota fiscal? 1 = sim, 0 = nao, NULO = nao combinado.  Tres estados, e nao booleano, porque "acordamos que nao emite" e "ninguem perguntou" levam a acoes diferentes de quem fatura a mao. SMALLINT segue `api_verify_tls`, que e como este schema ja escreve sim/nao nos dois bancos. Ver `faturamento_dia` para o resto do porque. |
| `cnae` | String (VarChar(20)) | sim | — | — |
| `portal_api_token` | String (VarChar(64)) | sim | 🔴 segredo | segredo DA EMPRESA para o portal do cliente. Desde a v5.5.3 so o hash e gravado; a coluna em texto puro fica zerada e sobrevive por compatibilidade. |
| `portal_api_token_hash` | String (Char(64)) | sim | 🔴 segredo | SHA-256 do token do portal — e por ele que a busca acontece |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |
| `users` | users[] | não | — | — |
| `platform_plan` | platform_plans | sim | — | — |

**Índices:**

- `@@index([portal_api_token_hash], name: "tenants_portal_api_token_hash_idx")`

### `totp_codigos_de_resgate`


> Codigos de resgate do segundo fator — a saida para quem perdeu o celular.
>
> ─── Por que uma tabela, e nao uma coluna com a lista ─────────────────
> Cada codigo tem estado PROPRIO: e de uso unico, e o dia em que foi gasto e
> a informacao que interessa. Numa coluna JSON, marcar um como usado seria
> reescrever a lista inteira — e duas sessoes gastando codigos ao mesmo tempo
> se sobrescreveriam, com a ultima escrita apagando o consumo da outra.
>
> ─── Por que HASH, e nao o codigo ─────────────────────────────────────
> Eles sao equivalentes a senha: quem tiver a lista entra sem o celular.
> Guardados como bcrypt, o dump do banco nao os entrega — a mesma decisao de
> `users.senha`.

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `user_id` | BigInt | não | — | — |
| `codigo_hash` | String (VarChar(255)) | não | 🔴 segredo | bcrypt do codigo de resgate. Cada um entra sem o celular, entao vale uma senha — e por isso e guardado como hash, e nao em claro. |
| `usado_em` | DateTime | sim | — | Nulo = disponivel. A consulta e sempre "os nao usados deste usuario". |
| `created_at` | DateTime | não | — | — |
| `user` | users | não | — | — |

**Índices:**

- `@@index([user_id, usado_em])`

### `tracking_accounts`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `url` | String (VarChar(255)) | sim | — | — |
| `auth_basic` | String (Text) | sim | — | — |
| `versao` | String (VarChar(10)) | sim | — | padrão `"v6"` |
| `status` | String (VarChar(20)) | não | — | padrão `"ativo"` |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id])`

### `tracking_commands`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `vehicle_id` | BigInt | não | — | — |
| `comando` | String (VarChar(50)) | não | — | — |
| `parametros` | String (Text) | sim | — | — |
| `status` | String (VarChar(30)) | não | — | — |
| `created_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id, vehicle_id])`

### `tracking_devices`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `vehicle_id` | BigInt | sim | — | — |
| `device_id` | BigInt | sim | — | — |
| `platform_device_id` | String (VarChar(50)) | sim | — | — |
| `created_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id, vehicle_id])`

### `tracking_events`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `vehicle_id` | BigInt | sim | — | — |
| `tipo` | String (VarChar(50)) | sim | — | — |
| `descricao` | String (Text) | sim | — | — |
| `data_hora` | DateTime | sim | — | — |
| `created_at` | DateTime | sim | — | — |
| `id_externo` | BigInt | sim | — | O id do evento NA PLATAFORMA. E o que permite reler uma janela ja lida — que e o que toda retentativa faz — sem gravar o mesmo alarme duas vezes.  O indice que o garante e UNICO PARCIAL (`WHERE id_externo IS NOT NULL`) e vive em prisma/sql/2026-08-27-fila-de-sincronizacao.sql: o Prisma 5 nao expressa unicidade parcial, e um `@@unique` aqui proibiria mais de uma linha SEM id externo — que e o caso de todo evento de outra origem. |

**Índices:**

- `@@index([tenant_id, vehicle_id])`
- `@@index([tenant_id, data_hora], map: "idx_tracking_events_data")`

### `trilha_de_auditoria`


> Quem fez o que, e quando — uma linha por acao que mudou estado.
>
> `motivos_de_acao` (acima) responde SO por inativar, excluir e reativar, e
> so quando a tela mandou o motivo. Alterar preco, trocar credencial de
> gateway, dar baixa em fatura, eliminar titular pela LGPD ou disparar
> WhatsApp para a base inteira nao deixavam rastro nenhum no banco.
>
> A decisao que define a tabela: `campos` guarda os NOMES dos campos que a
> requisicao trouxe, nunca o conteudo. Copiar o corpo poria credencial em
> texto puro numa tabela que a tela mostra, e deixaria o CPF de um titular
> eliminado vivo aqui depois de a empresa responder que apagou. O custo
> aceito e que a trilha nao diz o valor ANTERIOR.
>
> Ver middleware/trilha-de-auditoria.ts.

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | sim | — | Nulo em rota publica (login, webhook, assinatura de contrato pelo link). |
| `usuario_id` | BigInt | sim | — | — |
| `usuario_nome` | String (VarChar(120)) | sim | 🟠 pessoal | Congelado no momento da acao: o usuario pode ser renomeado ou desligado depois, e a trilha tem de continuar dizendo quem era naquele dia. |
| `perfil` | String (VarChar(30)) | sim | — | — |
| `metodo` | String (VarChar(10)) | não | — | — |
| `rota` | String (VarChar(200)) | não | — | — |
| `entidade` | String (VarChar(60)) | não | — | — |
| `registro_id` | String (VarChar(40)) | sim | — | — |
| `acao` | String (VarChar(40)) | não | — | — |
| `campos` | String (Text) | sim | — | Nomes dos campos enviados, separados por virgula. NUNCA os valores. |
| `resumo` | String (VarChar(200)) | sim | — | Frase curta que so o modulo sabe escrever ("412 destinatarios"). Ver `anotarNaTrilha`. |
| `status_http` | Int | não | — | Sucesso, ou a recusa (401/403) que e evento de seguranca. |
| `ip` | String (VarChar(45)) | sim | 🟠 pessoal | — |
| `criado_em` | DateTime | não | — | — |

**Índices:**

- `@@index([tenant_id, criado_em], map: "idx_trilha_data")`
- `@@index([tenant_id, entidade, registro_id], map: "idx_trilha_registro")`
- `@@index([tenant_id, usuario_id, criado_em], map: "idx_trilha_usuario")`

### `users`


> ATENCAO: existe um indice que este schema NAO consegue declarar —
> `users_email_lower_key`, UNIQUE sobre LOWER(email). O Prisma 5 nao suporta
> indice em expressao, entao `prisma db push` o DESFAZ quando roda.
>
> Ele existe porque no PostgreSQL o `@unique` abaixo diferencia maiusculas, e
> portanto deixa passar "Joao@x.com" ao lado de "joao@x.com" — o que no
> MariaDB (collation `_ci`) nunca foi possivel. Ver
> prisma/sql/repetiveis/01-email-sem-diferenciar-maiuscula.sql

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | sim | — | — |
| `nome` | String (VarChar(255)) | não | 🟠 pessoal | — |
| `email` | String (VarChar(255)) | não | 🟠 pessoal | — |
| `senha` | String (VarChar(255)) | não | 🔴 segredo | hash bcrypt. Nao sai nem em dossie de LGPD: e credencial, nao dado do titular. |
| `must_change_password` | Int (SmallInt) | não | — | padrão `0` |
| `telefone` | String (VarChar(20)) | sim | 🟠 pessoal | — |
| `perfil` | users_perfil | não | — | padrão `admin` |
| `permissoes` | String (Text) | sim | — | Permissoes POR TELA desta conta, em JSON: {"clientes":"ver","faturas":"alterar",...}. NULO = vale o padrao do perfil (`core/permissoes.catalogo.ts`), que e o comportamento de antes de 26/09/2026 — conta antiga nao muda nada ate alguem abrir o cadastro dela e salvar permissoes. Preenchido, e a ultima palavra dentro das telas do catalogo; as administrativas (Usuarios, Configuracoes, Integracoes...) nao estao no catalogo e seguem so do admin. |
| `comissao` | Decimal (Decimal(5, 2)) | não | 🟡 financeiro | padrão `0.00` |
| `status` | users_status | não | — | padrão `ativo` |
| `last_login` | DateTime | sim | — | — |
| `sessoes_validas_apos` | DateTime | sim | — | Sessoes emitidas ANTES deste instante nao valem mais.  Ate 17/09/2026 nao havia como derrubar um token: `logout` so limpava o navegador, e trocar a senha nao invalidava nada. Um token vazado (XSS, maquina compartilhada, print) seguia renovavel por `/auth/refresh` para sempre — cada renovacao gera um `iat` novo e a janela recomeca. So desativar o usuario, suspender a empresa ou trocar `JWT_SECRET` (que derruba todo mundo) resolviam.  `requireAuth` e `/auth/refresh` comparam o `iat` do token com esta coluna. Sair da conta e trocar a senha gravam `now()` aqui. |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |
| `totp_segredo` | String (Text) | sim | 🔴 segredo | segredo do segundo fator, em base32 e cifrado ENC:. Quem o tiver gera os codigos de 6 digitos daquela conta indefinidamente — ele vale MAIS que a senha, porque nao expira e a pessoa nao tem como perceber que vazou. |
| `totp_ativado_em` | DateTime | sim | — | Quando o segundo fator passou a valer — e nao um booleano.  Separa segredo GERADO de segredo CONFIRMADO: entre pedir o QR Code e digitar o primeiro codigo, o segredo ja esta gravado e o 2FA ainda NAO vale. Sem essa distincao, quem fechasse a tela no meio ficaria trancado para fora com um segredo que nenhum aplicativo guardou. E responde "desde quando?", que e o que se pergunta numa auditoria de acesso. |
| `tenant` | tenants | sim | — | — |
| `totp_resgates` | totp_codigos_de_resgate[] | não | — | — |

**Índices:**

- `@@index([tenant_id])`

### `vehicles`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `client_id` | BigInt | sim | — | — |
| `placa` | String (VarChar(10)) | sim | — | — |
| `marca` | String (VarChar(100)) | sim | — | — |
| `modelo` | String (VarChar(100)) | sim | — | — |
| `cor` | String (VarChar(30)) | sim | — | — |
| `ano` | String (VarChar(4)) | sim | — | — |
| `ano_fabricacao` | String (VarChar(4)) | sim | — | — |
| `ano_modelo` | String (VarChar(4)) | sim | — | — |
| `municipio` | String (VarChar(100)) | sim | — | — |
| `uf` | String (VarChar(2)) | sim | — | — |
| `chassi` | String (VarChar(50)) | sim | — | — |
| `renavam` | String (VarChar(20)) | sim | — | — |
| `tipo` | String (VarChar(50)) | sim | — | padrão `"carro"` |
| `tipo_veiculo` | String (VarChar(50)) | sim | — | — |
| `combustivel` | String (VarChar(50)) | sim | — | — |
| `id_traccar` | BigInt | sim | — | — |
| `nome_plataforma` | String (VarChar(255)) | sim | — | — |
| `descricao_plataforma` | String (VarChar(255)) | sim | — | — |
| `contato_plataforma` | String (VarChar(255)) | sim | — | — |
| `categoria` | String (VarChar(30)) | sim | — | — |
| `status` | String (VarChar(20)) | não | — | padrão `"ativo"` |
| `sem_placa` | Int (SmallInt) | sim | — | — |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id])`
- `@@index([tenant_id, nome_plataforma], map: "vehicles_tenant_nome_plataforma_index")`
- `@@index([tenant_id, sem_placa, placa], map: "vehicles_tenant_ordem_index")`

### `whatsapp_history`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `numero` | String (VarChar(20)) | sim | 🟠 pessoal | — |
| `direcao` | String (VarChar(20)) | sim | 🟠 pessoal | — |
| `mensagem` | String (Text) | sim | 🟠 pessoal | — |
| `texto` | String (Text) | sim | — | — |
| `status` | String (VarChar(20)) | sim | — | — |
| `created_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id])`

### `whatsapp_queue`


*Sem comentário no schema.*

| Coluna | Tipo | Nulo | Sensibilidade | Observação |
|---|---|---|---|---|
| `id` | BigInt | não | — | 🔑 padrão `autoincrement(` |
| `tenant_id` | BigInt | não | — | — |
| `numero` | String (VarChar(20)) | não | 🟠 pessoal | — |
| `cliente_nome` | String (VarChar(255)) | sim | 🟠 pessoal | — |
| `texto` | String (Text) | não | 🟠 pessoal | — |
| `invoice_id` | BigInt | sim | — | — |
| `status` | String (VarChar(20)) | não | — | padrão `"pendente"` |
| `tentativas` | Int (SmallInt) | não | — | padrão `0` |
| `erro` | String (Text) | sim | — | — |
| `proxima_tentativa` | DateTime | sim | — | — |
| `enviado_em` | DateTime | sim | — | — |
| `created_at` | DateTime | sim | — | — |
| `updated_at` | DateTime | sim | — | — |

**Índices:**

- `@@index([tenant_id, status])`
- `@@index([tenant_id, status, proxima_tentativa], map: "idx_wq_fila")`

