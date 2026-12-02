---
name: Vistoria de arquitetura ponta a ponta - 02/09/2026
description: Mapa da arquitetura, fluxo, modelo de dados, integracoes e matriz de cobertura das 9 etapas + rede de vendas. Medido no PostgreSQL de producao, no .env da VPS e no codigo.
type: project
---

# Vistoria de arquitetura ponta a ponta — 2 de setembro de 2026

**Como foi medido.** Leitura de codigo no HEAD local (`ae9bf30`), consulta direta ao
PostgreSQL de producao (`rastor-pg`), leitura do `.env` da VPS e da rota de saude do
vigia. Nenhum codigo foi alterado. **A suite NAO foi executada nesta vistoria** — o
`.env` local ja apontou para producao uma vez e zerou duas tabelas (30/08); o numero
de testes verdes citado abaixo e o da ultima rodada registrada, com a data.

---

## Veredito

**O codigo percorre o fluxo inteiro. Esta instalacao nao percorre nenhuma etapa dele
hoje.** Sao duas afirmacoes diferentes e a vistoria so vale se elas ficarem separadas.

Em 27/08 a pergunta era "existe?" e a resposta fechou em 48/48. Hoje a pergunta util e
outra: **"esta armado?"** — e a resposta e nao, em quase tudo, por decisao tomada
depois do incidente de 01/09.

| | codigo | producao (empresa 2, a unica real) |
|---|---|---|
| Sincronizacao | implementada, bidirecional | **desligada duas vezes**: 3 workers `false` no `.env` **e** `modo_operacao='manual'` |
| Faturamento | implementado | `WORKER_FATURAS_RECORRENTES=false` |
| Emissao de cobranca | implementada, 5 gateways | `FATURAS_EMITEM_COBRANCA=false` |
| Regua de cobranca | implementada, 8 passos | `dunning_rules.ativo=0` nas 3 empresas que tem regua |
| Bloqueio | implementado | passo D+25 `ativo=0` (as duas chaves de escrita estao LIGADAS) |
| Preco por placa | implementado | **zerado** — `plan_vehicle` da empresa 2 esta em 0 |

**A frota esta cadastrada e o produto esta parado.** Ultima posicao gravada:
**28/08 16:32** — cinco dias atras. Numa empresa de rastreamento, esse e o unico
numero que o cliente final percebe.

### O vigia esta VERDE, e isso nao e boa noticia

`GET /health/vigia` responde **0 criticos, 0 avisos**. Ele ficou verde em 02/09 sem
nada ter sido consertado: as tres verificacoes que denunciavam a plataforma
(`sincronizacao_atrasada`, `posicoes_paradas`, `rastreador_calado`) sao escopadas a
`modo_operacao='api'`, e a empresa saiu desse modo. **O alarme foi desligado junto com
o processo que ele vigiava.** A credencial da TrackMax continua recusando (401 desde
28/08).

---

## 1. Mapa da arquitetura

```
  painel React 19 (63 telas)          app RN/Expo (30+ telas)
                \                      /
                 nginx do host (SSL) -> rastor-web -> /api
                                             |
                            Express 5  ·  367 handlers  ·  59 arquivos de rota
                            56 prefixos  ·  middleware: auth -> tenant -> profile
                                             |
                            Prisma 5 -> PostgreSQL 16 (78 tabelas)
                                        MariaDB 10.11 = plano de volta, sem escrita
                                             |
        agendador EM PROCESSO (13 jobs, tick 10s, TZ America/Sao_Paulo)
```

**O agendador vive dentro da API de proposito** (`workers/agendador.ts`): crontab do
host ficaria fora do repositorio, do build e do `git archive`. A regra que ele segue
esta escrita la e vale como principio da arquitetura:

> **Nasce LIGADO o que so LE ou ENTREGA o que ja foi decidido. Nasce DESLIGADO o que
> AGE**, porque a primeira execucao alcanca todo o passivo de uma vez e nao desfaz.

| job | agenda | nasce | producao hoje |
|---|---|---|---|
| `fila-whatsapp` | 30s | ligado | ligado |
| `sync-posicoes` | 120s | ligado | **`false`** |
| `sync-eventos` | 15 min | ligado | **`false`** |
| `fila-plataforma` | 2 min | ligado | ligado (fila vazia) |
| `vigia` | 10 min | ligado | ligado |
| `sync-cadastros` | 04:00 | desligado | `false` |
| `conferir-cobrancas` | 07:00 | ligado | ligado |
| `emitir-cobrancas` | 07:30 | desligado | **`false`** |
| `regua-cobranca` | 09:00 | desligado | **`true`** (segura so a linha de banco) |
| `faturas-recorrentes` | 06:00 | desligado | `false` |
| `ipca` | 08:00 | ligado | ligado |
| `retencao-de-dados` | 03:00 | ligado | ligado, inerte (prazos em zero) |

Fora do processo, no `/etc/cron.d/rastor` (com `CRON_TZ=America/Sao_Paulo`, porque o
host roda em Berlim): backup diario 03:15, **teste de restauracao aos domingos 03:40**
e vigia externo a cada 5 min.

---

## 2. Fluxo ponta a ponta, e o estado de cada transicao

```
 venda ──► contrato ──► OS ──► montagem ──► ativacao ──► fatura ──► cobranca ──► regua ──► bloqueio
   │          │          │        │            │           │          │           │          │
 clients   contracts  service_  device_    ativado_em   invoices  provider_   dunning_   disabled
           +assinatura  orders   assign.                          _id         executions  na plataforma
                                                                                             │
                                            pagamento ◄── webhook ◄── gateway ───────────────┘
                                                │
                                          reativacao (imediata)
```

| transicao | quem faz | estado |
|---|---|---|
| assinatura → OS de instalacao | `contracts/os-da-assinatura.ts` | **implementado** (fechou a Ruptura 2) |
| conclusao da OS → montagem exigida | `service-orders/falta-montagem` | implementado, barra a conclusao |
| conclusao da OS → ativacao comercial | `service-orders/ativacao-comercial.ts` | implementado (`ativado_em`) |
| ativacao → comissao | `service-orders/comissao-da-ativacao.ts` | implementado; **inerte sem preco na placa** |
| ativacao → fatura | `workers/faturas-recorrentes.ts` | implementado, **desligado** |
| fatura → cobranca no gateway | `workers/emissao-das-recorrentes.ts` | implementado, **desligado** |
| cobranca → regua | `dunning/dunning.worker.ts` | implementado, **regra `ativo=0`** |
| regua → bloqueio | `dunning/dunning.bloqueio.ts` | implementado, **passo `ativo=0`** |
| pagamento → baixa | `webhooks` + `conferir-cobrancas` | implementado e **provado nos dois lados** |
| baixa → reativacao | `dunning/dunning.reativacao.ts` | implementado, ligado nos 5 caminhos de baixa |

**Nao ha ruptura de fluxo restante no codigo.** As tres rupturas da vistoria de 27/08
foram fechadas. O que existe hoje sao interruptores.

---

## 3. Modelo de dados

78 tabelas em producao. O que sustenta a integridade:

- **14 chaves estrangeiras** (v6.8.15), com `ON DELETE` escolhido pelo que o codigo
  realmente apaga: `CASCADE` para filho que so existe pelo pai, `SET NULL` para vinculo
  opcional, `RESTRICT` para o que envolve dinheiro ou posse.
- **4 indices unicos NORMALIZADOS e POR EMPRESA** (v6.8.20): IMEI, placa, CPF/CNPJ e
  `vehicles.id_traccar`. Normalizados porque um unique cru aceitaria `ABC1234` ao lado
  de `ABC-1234`; por empresa porque unico global vazaria dado entre tenants.
- **Indices unicos PARCIAIS** para o que se repete legitimamente: montagem
  (cancelar e voltar e venda nova), fila de sincronizacao (a ultima intencao vence),
  comissao por ativacao.
- **`device_assignments` e o historico**, e nao uma tabela de estado: remover e baixa
  logica (`status='removido'` + `data_remocao`). Nao existe `technical_history`.

**Volume medido hoje (todas as empresas):**

| | | | |
|---|---|---|---|
| clients 146 | vehicles 511 | devices 515 | chips 489 |
| device_assignments 511 | plans 22 | **plan_vehicle 108** | invoices 120 |
| service_orders 32 | contracts 4 | payments 3 | payouts 2 |
| dunning_executions 98 | whatsapp_history 27 | tracking_events 6.823 | job_runs 43.512 |
| trilha_de_auditoria 1.385 | indices_economicos 48 | **reajustes 0** | **position_history 0** |

Por empresa:

| # | empresa | ambiente | clientes | placas | montagens ativas | faturas | OS | contratos | placas com preco |
|---|---|---|---|---|---|---|---|---|---|
| 1 | RASTOR Demo | sandbox | 12 | 24 | 24 | 10 | 24 | 0 | 24 |
| 2 | **APOLLOSAT** | **producao** | 111 | 403 | 399 | 97 | 0 | 0 | **0** |
| 3 | Rastreia Sul | sandbox | 3 | 6 | 6 | 0 | 0 | 0 | 6 |
| 4 | Guardiao | sandbox | 8 | 18 | 18 | 0 | 0 | 0 | 18 |
| 5 | Frota Segura | sandbox | 12 | 60 | 60 | 13 | 8 | 4 | 60 |

**A unica empresa real e a unica sem preco por placa.** As 393 linhas foram zeradas na
correcao do incidente de 01/09; os valores negociados de 9 clientes voltaram do
`client_notes`. As 4 sandbox tem preco porque foram simuladas.

---

## 4. Integracoes externas

| integracao | onde | credencial | exercitado |
|---|---|---|---|
| **TrackMax / Traccar** | `services/tracking/` | por empresa (`tenants.api_*`) | **recusa 401 desde 28/08** |
| **Asaas** (cobranca) | `services/billing/asaas/` | empresa 2 | **sim** — emissao, PIX, webhook e estorno provados |
| Cora, Efi, Inter, Mercado Pago | `services/billing/*/` | nenhuma | traducao provada sobre cliente falso; `exercitado: false` |
| **ZapMax** (WhatsApp) | `services/whatsapp/` | empresa 2 (`tenant_integrations`, unica linha) | sim |
| **SMTP** | `services/email/` | **servidor unico da plataforma** (`.env`) | sim, com conexao real diaria |
| SMS | `services/sms/` | nenhuma | nao |
| **IBGE / SIDRA** | `reajuste/ipca-do-ibge.ts` | publica | sim — 48 meses importados |
| wdapi2 (placas) | `plates/` | `PLATE_API_TOKEN` **vazio** | nao |
| CaptureServices (NF-e) | `services/fiscal/` | nenhuma | nao — 0 notas |

Todo segredo vive cifrado (`ENC:`, AES-256-CBC com a `APP_KEY`). **`APP_KEY` perdida =
credenciais irrecuperaveis, e o dump do banco nao basta.**

---

## 5. MATRIZ DE COBERTURA — o check-list

Duas colunas, e elas nao se confundem: **CODIGO** responde "existe e funciona?";
**OPERACAO** responde "esta armado nesta instalacao?".

### 1 · Integracao / sincronizacao

| item | codigo | operacao | onde |
|---|---|---|---|
| Sincronizacao de cadastros | IMPLEMENTADO | **DESLIGADA** | `sync/sync.cadastros.ts` · `POST /sync/execute` |
| Sincronizacao de posicoes | IMPLEMENTADO | **DESLIGADA** | `workers/sync-posicoes.ts` · `last_positions` |
| Sincronizacao de eventos | IMPLEMENTADO | **DESLIGADA** | `workers/sync-eventos.ts` · `tracking_events` |
| Sentido de escrita (RASTOR → plataforma) | IMPLEMENTADO | armado | `workers/fila-plataforma.ts` · `fila_de_sincronizacao` |
| Reprocessamento com backoff | IMPLEMENTADO | armado, fila vazia | 1/5/20/60 min, 5 tentativas |
| Tratamento de erro | IMPLEMENTADO | — | `motivo-da-falha.ts`; recusa ≠ ausencia (v6.8.37) |
| Conflito de identidade na leva | IMPLEMENTADO | — | `sync/conflito-de-identidade.ts` |
| Autenticacao na plataforma | IMPLEMENTADO | **RECUSANDO** | 401 desde 28/08 — so a senha caducou |

### 2 · Cadastros base

| item | codigo | operacao | onde |
|---|---|---|---|
| Clientes / veiculos / rastreadores / chips | IMPLEMENTADO | com volume real | 146 · 511 · 515 · 489 |
| Unicidade IMEI/placa/CPF-CNPJ, normalizada e por empresa | IMPLEMENTADO | armado | 4 indices unicos (v6.8.20) |
| Validacao de CPF/CNPJ com digito verificador | IMPLEMENTADO | armado | `core/documento.ts`, 3 portas |
| Integridade referencial | IMPLEMENTADO | armado | 14 FKs |
| Cadastros auxiliares (fornecedor, APN, operadora, pacote, tecnologia) | IMPLEMENTADO | usado | 5 CRUDs |
| **Usuarios** | IMPLEMENTADO | **1 usuario para 111 clientes** | `users` |

### 3 · Vinculos / montagem

| item | codigo | operacao | onde |
|---|---|---|---|
| Montagem rastreador + chip + placa | IMPLEMENTADO | 511 linhas | `vehicle-assembly/` |
| Historico de troca (baixa logica) | IMPLEMENTADO | armado | `status='removido'` + `data_remocao` |
| Troca de equipamento herda ativacao | IMPLEMENTADO | armado | `EFEITO.HERDA` (v6.8.22) |
| Estoque livre nao e desfeito pelo sync | IMPLEMENTADO | armado | criterio `estoque` (31/08) |
| **Ativacao comercial** | IMPLEMENTADO | 374 ativadas / 133 sem data | `ativado_em` |

### 4 · Comercial

| item | codigo | operacao | onde |
|---|---|---|---|
| Planos | IMPLEMENTADO | 22 | `plans` |
| **Preco por placa** | IMPLEMENTADO | **0 na empresa real** | `plan_vehicle` |
| Atribuicao em lote com total antes de aplicar | IMPLEMENTADO | disponivel | v6.8.29 |
| Vigencia e periodicidade | IMPLEMENTADO | armado | `clients.periodicidade`, lista de permissao |
| **Reajuste por IPCA** | IMPLEMENTADO | **0 aplicados** | 48 meses importados, `reajustes` vazia |

### 5 · Ordem de servico

| item | codigo | operacao | onde |
|---|---|---|---|
| Catalogo de 7 tipos, com efeito na cobranca declarado | IMPLEMENTADO | armado | `tipo-de-servico.catalogo.ts` |
| Check-list ANTES e DEPOIS, com comparacao | IMPLEMENTADO | 24 respostas (sandbox) | `service_order_checklists` |
| **Fotos com geolocalizacao e precisao** | IMPLEMENTADO | **0 fotos, nunca exercitado** | `service_order_photos` |
| Assinatura do cliente com geolocalizacao | IMPLEMENTADO | nunca exercitado | `service_orders.assinatura_*` |
| Pendencias barram a conclusao | IMPLEMENTADO | armado | `pendenciasParaConcluir` |
| Vinculo a ponto e vendedor | IMPLEMENTADO | 32 OS (sandbox) | colunas proprias, sem heuristica |

### 6 · Contrato e assinatura

| item | codigo | operacao | onde |
|---|---|---|---|
| Modelo com variaveis do cadastro da empresa | IMPLEMENTADO | 3 modelos | `contract_templates` |
| Geracao, envio por WhatsApp e pagina publica | IMPLEMENTADO | 4 assinados (sandbox) | `/portal/contrato/:token` |
| PDF sob demanda, com impressao SHA-256 | IMPLEMENTADO | armado | `contracts/contrato-pdf.ts` |
| Conferencia publica da impressao | IMPLEMENTADO | armado | `/portal/conferir` |
| Assinatura abre a OS | IMPLEMENTADO | armado | `os-da-assinatura.ts` |

### 7 · Faturamento

| item | codigo | operacao | onde |
|---|---|---|---|
| Geracao recorrente por placa | IMPLEMENTADO | **DESLIGADO** | `workers/faturas-recorrentes.ts` |
| Emissao no gateway | IMPLEMENTADO | **DESLIGADA** | `workers/emissao-das-recorrentes.ts` |
| Porta de gateway com capacidades declaradas | IMPLEMENTADO | 1 de 5 exercitado | `services/billing/porta.ts` |
| PIX, boleto, carne, assinatura | IMPLEMENTADO | PIX provado em 30/08 | `cobrancas/` |
| Baixa por webhook | IMPLEMENTADO | **provado nos dois lados** | `webhooks/` |
| Conferencia diaria contra o gateway | IMPLEMENTADO | ligado | `workers/conferir-cobrancas.ts` |
| Baixa manual auditada | IMPLEMENTADO | armado | `payments.origem` |
| Portal do cliente por token proprio | IMPLEMENTADO | armado | `/portal/fatura/:token` |

### 8 · Comunicacao

| item | codigo | operacao | onde |
|---|---|---|---|
| Fila de WhatsApp com reserva de lote | IMPLEMENTADO | ligada, fila vazia | `whatsapp_queue` |
| Historico do que saiu | IMPLEMENTADO | 27 linhas | `whatsapp_history` (v6.8.28) |
| E-mail pelo servidor da plataforma | IMPLEMENTADO | ligado, conferido diariamente | `conferir-email.ts` |
| SMS | IMPLEMENTADO | **sem credencial** | `services/sms/` |
| NPS | IMPLEMENTADO | 52 respostas | `nps_responses` |
| Notificacoes internas | IMPLEMENTADO | **0** | `notifications` |

### 9 · Bloqueio e desbloqueio

| item | codigo | operacao | onde |
|---|---|---|---|
| Regua configuravel (dias, canal, acao) | IMPLEMENTADO | **regra `ativo=0`** | `dunning_rules` / `dunning_steps` |
| 8 passos: D-3 a D+25 | IMPLEMENTADO | 7 ativos, **bloqueio `ativo=0`** | offsets exatos, sem retroativo |
| Bloqueio na plataforma | IMPLEMENTADO | armado (`TRACKING_SOMENTE_LEITURA=false`) | `dunning.bloqueio.ts` |
| **Desbloqueio pela confirmacao do pagamento** | IMPLEMENTADO | armado, 5 caminhos | `dunning.reativacao.ts` |
| So reativa quem estava bloqueado; nao reativa quem ainda deve | IMPLEMENTADO | armado | duas guardas |
| Meia-chave vira alarme critico | IMPLEMENTADO | vigiado | `bloqueio_travado_pela_metade` |

### Rede de vendas e instalacao

| item | codigo | operacao | onde |
|---|---|---|---|
| Vendedores / tecnicos / pontos / indicadores | IMPLEMENTADO | 8 · 8 · 8 · 3 | 4 cadastros |
| Vinculo da OS ao ponto e ao vendedor | IMPLEMENTADO | armado | colunas proprias (v6.8.25) |
| Comissao por ativacao | IMPLEMENTADO | 27 comissoes (sandbox) | `comissao-da-ativacao.ts` |
| **Fechamento dos 4 papeis** | IMPLEMENTADO | 2 fechamentos | `payouts/payouts.routes.ts` |
| Relatorio de producao por periodo | IMPLEMENTADO | disponivel | `reports/` |

**Resultado: nenhum item INEXISTENTE. Nenhum PARCIAL em codigo.** A vistoria de
arquitetura fecha; a de prontidao operacional, nao.

---

## 6. Lacunas — o que a arquitetura ainda nao resolve

Nenhuma delas e "falta implementar uma tela". Sao propriedades do desenho.

**L1 · Dois interruptores para a mesma intencao, e um deles e invisivel.**
Ja custou tres vezes:

| intencao | interruptor A (`.env`, invisivel) | interruptor B (banco, visivel) | o que aconteceu |
|---|---|---|---|
| nao sincronizar | `WORKER_SYNC_*=false` | `modo_operacao` | vigia vermelho 3 dias pelo motivo errado |
| nao cobrar | `WORKER_FATURAS_RECORRENTES` | — | `FATURAS_EMITEM_COBRANCA` seguiu `true`: **32 cobrancas reais** |
| nao bloquear | `TRACKING_SOMENTE_LEITURA` | passo `ativo` | meia-chave silenciosa, hoje vigiada |

Quem mede o sistema (vigia, telas, relatorios) le o BANCO. Quem desliga costuma mexer
no `.env`. **A decisao tomada num lugar nao chega ao outro.**

**L2 · Nao ha registro do que o sistema fez para fora.** A pergunta "o que este sistema
fez ontem?" nao tem onde ser respondida: a trilha e middleware de HTTP (worker nao faz
requisicao), `job_runs` so tem o agregado, o `logger` morre no primeiro
`docker compose down -v`, e o vigia so olha estado QUEBRADO — cobrar preco errado nao e
estado quebrado, e ato certo sobre dado errado. **Peca em andamento**
(`observabilidade/atos.ts`), local e nao commitada.

**L3 · `tenants.ambiente` e lido por 5 scripts e por nenhum worker.** A trava de 01/09
fechou a porta de ESCRITA (script nao inventa dado em empresa real). A porta de LEITURA
continua aberta: o faturamento le `plan_vehicle` sem saber de onde o preco veio.

**L4 · Mudanca por SQL nao deixa rastro.** A trilha e HTTP. As duas ultimas mudancas de
producao (`modo_operacao`, `ambiente`) existem so no `memory/`.

**L5 · Producao esta um commit atras do repositorio.** `9049e7f` (v6.8.40) no ar,
`ae9bf30` no repo. A 14a verificacao do vigia (`cobranca_bloqueada_pelo_cadastro`,
v6.8.41) **existe no codigo e nao existe no ar**.

**L6 · Evidencia de campo nunca foi exercitada.** `service_order_photos` = 0. Foto com
geolocalizacao e o que defende o instalador numa disputa, e o caminho nunca rodou.

**L7 · `position_history` = 0.** Historico de rota indisponivel; ligar e decisao de
volume e retencao ao mesmo tempo (~290 mil linhas/dia).

**L8 · Reajuste nunca produziu efeito.** 48 meses de IPCA e `reajustes` vazia.

**L9 · Sete excecoes de `SEM_TELA_AINDA` com justificativa vencida** — dizem "aguarda
credencial de gateway... zero faturas, zero contratos", e isso deixou de ser verdade em
28/08. A guarda confere que a rota nao tem tela, nao que o motivo continua valido.

**L10 · Uma pessoa opera 111 clientes.** 1 usuario na empresa real.

---

## 7. Plano priorizado

**Impede o cliente ver o que ele paga**

1. **Senha da TrackMax** (2 min, so o dono). A conta esta ativa e a plataforma viva; so
   a credencial caducou. Sem isso o mapa segue em 28/08.
2. **Religar o sync depois da senha**: `modo_operacao='api'` **e** os tres
   `WORKER_SYNC_*`. As duas metades, ou o vigia volta a mentir — em qualquer direcao.

**Impede confiar no que esta ligado**

3. **Publicar o commit que esta parado** (`ae9bf30`). Um `git archive` + `--build`.
4. **Fechar o livro-razao dos atos** (L2): guardas, verificacao de volume anomalo,
   tela, e o teste que prova que a autoria atravessa a rota.
5. **Fazer os workers consultarem `tenants.ambiente`** (L3) — ou, no minimo, marcar a
   origem do preco em `plan_vehicle`.

**Impede voltar a faturar**

6. **Decidir o preco real da empresa 2.** `plan_vehicle` esta em 0; sem isso o
   faturamento nao tem o que cobrar, e foi assim que o preco simulado entrou.
7. **Cliente 102 (Pirapozinho)**: nota diz R$ 28.000, cadastro diz `mensal`, e a
   apuracao de 26/08 diz que o valor e ANUAL. Restaurar como mensal cobraria 12x de uma
   prefeitura.

**Divida sem juros**

8. Exercitar uma OS de ponta a ponta com foto e assinatura na empresa real (L6).
9. Decidir sobre `position_history` (L7) e sobre o primeiro reajuste (L8).
10. Rever as 7 excecoes vencidas de `SEM_TELA_AINDA` (L9).
11. Cadastrar a equipe (L10).

---

## O que esta vistoria mudou em relacao a de 27/08

- Aquela media **existencia** e fechou 48/48. Esta mede **armamento**, e a maioria esta
  desarmada — por decisao, e nao por defeito.
- Tres numeros da pagina publicada em 31/08 deixaram de ser verdade: preco por placa
  (393 → **0**), regua (`rodando` → **`ativo=0`**) e vigia (`13 · 1 quebrada` →
  **13 no ar, 0 quebradas, e 14 no codigo**).
- A ruptura que sobrava (assinatura → OS) foi fechada e nao estava registrada aqui.
