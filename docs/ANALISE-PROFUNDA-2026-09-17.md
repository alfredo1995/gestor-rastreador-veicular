# Análise profunda do sistema — 17/09/2026

**Escopo:** todas as funcionalidades do RASTOR (backend Node, painel web, app
mobile), o fluxo da ordem de serviço (checklist e assinatura), a conferência do
mapa de arquitetura contra o código e a capacidade de instalar o sistema do zero
em outra instância.

**Código analisado:** commit `35fdb3d` (`alfredo/main`), que é o que roda em
produção (`/api/health` → `codigo.commit: 35fdb3d`, conferido em 17/09). Depois
da análise o Alfredo publicou `303a076` (fix do `seed-demo.mjs`), que ainda não
está em produção e não altera nenhum achado abaixo.

**Método:** sete análises independentes por domínio, somente leitura, sem acesso
à produção. A instalação foi exercitada de verdade numa cópia `git archive` com
`npm ci`, build e um PostgreSQL em memória (PGlite). Os achados de maior
gravidade foram reconferidos no código antes de entrar aqui.

**Legenda:** *verificado* = lido no código; *suspeita* = depende de comportamento
externo ou de dado de produção. **✅ corrigido** marca o que já foi consertado
depois desta análise (ver "Correções aplicadas", no fim). Caminhos relativos a `backend-node/src/` salvo
indicação. Números de linha valem para `35fdb3d`.

---

## 1. Resumo executivo

| Frente | Veredito |
|---|---|
| Isolamento entre empresas | **Sólido.** Nenhum vazamento encontrado em nenhum domínio; filtros por `tenant_id`, vínculos cruzados conferidos, rotas públicas por token corretas. |
| Financeiro / cobrança | **Risco real de dinheiro.** Pagamento recuperado pela conferência não gera `payments` nem reativa; status `atrasado`/`estornado` escapam dos filtros; Mercado Pago pelo webhook antigo marca cobrança recém-criada como paga. |
| Ordem de serviço | **Sem máquina de estados e sem escopo de técnico.** OS concluída/cancelada pode ser reaberta e reconcluída; instalador vê todas as OS e cria OS com valor próprio; provas (checklist, fotos, assinatura) editáveis após concluída. |
| Checklist antes/depois | Existe (21 itens fixos), **opcional por padrão**, sem ordem entre antes e depois, e o app apaga o que já foi gravado. |
| Assinatura do cliente | Na OS: desenho PNG com evidência fraca e substituível. No contrato: nome + CPF digitados + IP + SHA-256. **Não compartilham nada.** |
| Autenticação | Sessão **irrevogável** (logout e troca de senha não derrubam token) e bloqueio de conta por terceiros via rate limit por e-mail. |
| Mapa de arquitetura | **Confiável na estrutura (>98%)**, desatualizado em perfis de acesso (7 rotas), em 1 endpoint e no estado dos achados. |
| Instalação em outra instância | **Sim, com ajustes.** O `deploy.sh` oficial **aborta em banco vazio**; o CI do repositório está parado desde 26/08; vigia do host aponta para a produção atual; seed com identidade fixa. |

### Os 10 itens para atacar primeiro

| # | Item | Seção | Esforço |
|---|---|---|---|
| 1 | Conferência de cobrança (job e botão) grava `payments`, usa `pagoEm` e reativa | 3.1 C1 | P |
| 2 | Traduzir status do gateway (`atrasado`, `estornado`) antes de gravar | 3.1 A1 | P |
| 3 | Webhook antigo do Mercado Pago: consultar status real antes de baixar | 3.1 C2 | P |
| 4 | Máquina de estados da OS (`concluir`, `start`, `PUT`, `DELETE` conferem status) | 4 C1 | P |
| 5 | Instalador: recusar campos de gestão no `create` e filtrar OS/agenda pelo técnico | 4 C2 | P |
| 6 | Travar checklist/fotos/assinatura após concluída; app não apagar checklist gravado | 4 C3/A1 | P |
| 7 | Comissão paga em dobro (botão "$" × fechamento) | 3.2 A1 | P |
| 8 | `antes-do-push/03` protegido para banco vazio + destravar CI | 6 B1/B2 | P |
| 9 | Revogação de sessão (versão de token no usuário) e rate limit que não tranca o dono | 3.4 A1/A2 | M |
| 10 | `VIGIA_URL` lido do `.env`; seed com identidade configurável | 6 A1/A2 | P |

---

## 2. Estado por funcionalidade

| Domínio | Funcionalidade | Estado |
|---|---|---|
| CRM | Clientes | parcial — cliente `excluido` segue na lista e não pode ser editado |
| CRM | Leads e conversão | parcial — conversão não atômica, sem código de indicação/histórico/venda |
| CRM | Indicações | parcial — conversão nunca automática, `indicado_client_id` nunca gravado |
| CRM | NPS | completa (marca "enviado" ao enfileirar) |
| CRM | Vendedores | completa |
| CRM | Comissões (tela) | parcial — ranking usa regra antiga; lista sem nome do cliente |
| CRM | Fechamentos | parcial — pagamento em dobro, técnico apurado pela data errada |
| Contratos | Modelos, geração, envio, PDF | parcial — sem cancelamento; CPF não conferido |
| Contratos | Assinatura e conferência pública | completa |
| Portal | Portal do cliente (`X-Tenant-Token`) | só backend; bloqueia inadimplente; sem teste |
| Portal | Fatura pública | completa |
| Comunicação | Notificações | quebrada na prática — nada cria notificação |
| Comunicação | Chamados de suporte | completa (simples) |
| Comunicação | Fila WhatsApp / bot | funciona; corrida na reserva de lote, bot sem filtro `fromMe` |
| Comunicação | SMS | envio síncrono; `sms_queue` é só histórico |
| LGPD | Privacidade | parcial — anonimização deixa campos e tabelas |
| Operação | Veículos | completa, exclusão corrompe estoque |
| Operação | Consulta de placa | completa em Veículos; quebrada na importação em lote |
| Operação | Ordens de serviço | parcial — ver seção 4 |
| Operação | Agenda / app do instalador | quebrada na prática — tela de instaladores não liga `user_id` |
| Estoque | Montar veículo | parcial — sem unicidade, desmontar duas vezes corrompe |
| Estoque | Rastreadores | parcial — zod descarta 9 campos técnicos |
| Estoque | Chips | parcial — duas fontes da verdade chip↔rastreador |
| Estoque | Operadoras, APNs, pacotes, tecnologias, fornecedores, modelos | completa |
| Rastreamento | Mapa, posições, eventos | completa |
| Rastreamento | Histórico de rota | só backend, sempre vazio (`position_history` nunca gravado) |
| Rastreamento | Comando ao rastreador | só backend, sempre 422 (`tracking_devices` nunca gravado) |
| Rastreamento | Geocercas | parcial — edição no RASTOR não chega à plataforma |
| Rastreamento | Sincronização e fila de repique | completa, com sobrescritas indevidas e corrida |
| Admin | Migração de outra plataforma | quebrada |
| Admin | Importação em lote | parcial — coluna `numero_serie` inexistente |
| Admin | Onboarding de empresa | funciona; sem modelo de contrato e régua padrão |
| Financeiro | Fatura manual, baixa manual (Cobranças) | funciona |
| Financeiro | Botão "$" em Faturas, DELETE | contorna as regras da baixa |
| Financeiro | Faturas recorrentes, emissão, régua | implementados, desligados por padrão |
| Financeiro | Conferência de cobranças | ligado, incompleto (C1) |
| Financeiro | Reajuste IPCA | funciona |
| Financeiro | Fluxo de caixa / contas a pagar | totais inconsistentes |
| Fiscal | NFS-e | funciona; automática só na baixa manual |
| Auth | Login, 2FA, refresh | funciona; sessão irrevogável |
| Plataforma | Agendador, vigia, retenção, SSRF, health | funciona |
| Mobile | App | desloga a cada 60 min (refresh nunca chamado) |

### Gateways

| Gateway | Estado |
|---|---|
| Asaas | produção; dois caminhos de webhook (antigo com token, novo com reconsulta) |
| Efí | ciclo real em produção desde 17/09; aplica o último evento, não o estado atual (suspeita de regressão com reentrega fora de ordem) |
| Mercado Pago | só API de teste; webhook antigo perigoso (C2) |
| Cora | stage completo; produção sem pagamento real |
| Inter | adaptador escrito, nunca exercitado (conta MEI) |

---

## 3. Achados por domínio

### 3.1 Financeiro, cobrança e fiscal

**Crítico**

- **C1. Pagamento recuperado pela conferência fica sem registro e sem reativação** *(verificado)*.
  `workers/conferir-cobrancas.ts:316-317` e `modules/cobrancas/cobrancas.service.ts:376-381`
  gravam só `status` e `data_pagamento: new Date()`. Não criam `payments`, não chamam
  `reativarAposPagamento`, ignoram a data informada pelo gateway. Se o aviso chegar depois,
  `modules/webhooks/webhook-de-gateway.ts:158` responde `sem_mudanca` antes de registrar o
  pagamento. **Cenário:** aviso perdido, cliente paga, fatura vira paga às 07:00, cliente
  suspenso continua suspenso e a receita cai no mês errado.
- **C2. Mercado Pago pelo webhook antigo baixa cobrança recém-criada** *(verificado; depende do endereço antigo cadastrado)*.
  `modules/webhooks/webhooks.routes.ts:434-439` trata `payment.created`/`payment.updated`
  como pago sem consultar o status.

**Alto**

- **A1.** Status `atrasado`/`estornado` gravados sem tradução pela conferência (`conferir-cobrancas.ts:316`, `cobrancas.service.ts:380`): a fatura some de "Atrasadas", da régua e da multa; estornada nunca é refaturada.
- **A2.** Job de emissão não reconhece empresa sem gateway (`workers/emissao-das-recorrentes.ts:272-273`): até ~7 min/dia por empresa em falhas falsas; sobreposição possível com faturas-recorrentes (suspeita).
- **A3.** Job de emissão manda todas as parcelas do carnê de uma vez, com aviso ao cliente (`emissao-das-recorrentes.ts:278-287`).
- **A4.** NFS-e automática só sai na baixa manual (`cobrancas.service.ts:706` é o único chamador).
- **A5.** Botão "$" de Faturas (`invoices.service.ts:207-213`) e `DELETE /invoices/:id` (aberto a financeiro, cancela fatura paga só localmente) contornam as regras da baixa.
- **A6.** Assinatura no gateway cobra em dobro com as faturas recorrentes e não dá baixa.

**Médio**
cobrança cancelada perde `provider_id` (pagamento D+1 fica sem baixa); baixa manual não cancela no gateway;
reemissão sem trava; conferência usa o gateway atual e não o da fatura; fluxo de caixa filtra por
`updated_at` e soma valor nominal; portal calcula juros diário × painel mensal (30×); faturas recorrentes
sem índice único; IPCA compartilhado aceita mês não publicado de qualquer empresa; NFS-e sem trava de
duplicata; Efí aplica último evento (suspeita); régua sem unicidade.

**Baixo**
webhook antigo do Asaas sem `data_pagamento`; `autorizar` NFS-e sempre Asaas; `payments` único sem
`tenant_id`; carnê pede id numérico; SQL só-PostgreSQL no reajuste; rate limit de webhook por IP.

### 3.2 CRM, vendas, contratos e portal

**Alto**
- **A1. Comissão de vendedor paga duas vezes** *(verificado)*: `POST /sellers/:id/commissions/pay` (`sellers.service.ts:229-235`) e o fechamento de vendedor (`payouts.routes.ts:120-127`, soma sem olhar status) não se enxergam.
- **A2. Eliminação LGPD incompleta** *(verificado)*: `privacidade.service.ts:44-49` não limpa cidade, telefones de emergência, `provider_customer_id` etc.; `whatsapp_history` e `support_messages` ficam; busca por telefone exata pode não casar máscara (suspeita).
- **A3. Fechamento de técnico apurado por `created_at`** (`payouts.routes.ts:152`): OS criada num mês e concluída no seguinte nunca é paga.
- **A4. Portal bloqueia o inadimplente** (`client-portal.routes.ts:56` exige `ativo`): quem precisa da 2ª via recebe 404.

**Médio**
conversão de lead não atômica e incompleta (`leads.routes.ts:359-391`); vendedor controla o funil inteiro
(lista, reatribui e apaga leads de colegas); contrato sem cancelamento e CPF não conferido; tela de
Comissões contradiz o modelo de comissão por ativação; **o menu web não esconde nada por perfil**
(`Sidebar.jsx:313-326` — o `CLAUDE.md` afirma o contrário); notificações nunca criadas; regenerar
fechamento mantém `pago` com valor maior; `pessoa_origem` nulo fura o índice único; cliente excluído
segue na lista; NPS marcado enviado sem envio.

**Baixo**
logo do portal lê coluna antiga; contagem duplicada no portal; leads sem paginação e data inválida vira
500; crédito de indicação aceita negativo; status de chamado livre; `BigInt()` em id inválido.

### 3.3 Operação, estoque e rastreamento

**Alto** (os itens de OS estão consolidados na seção 4)
- **A2. Fluxo do instalador não fecha** *(verificado)*: `Installers.jsx:12-18` não tem `user_id` → `/agenda/me` devolve `installer: null` e o app fica vazio; `/vehicle-assembly` só admin/supervisor; a tela de OS envia campos de gestão nulos e **toda edição do instalador recebe 403** (`ServiceOrders.jsx:277-288` × `controller.ts:80`).
- **A3. Desmontar duas vezes ou excluir veículo corrompe estoque** (`vehicle-assembly.service.ts:259-262`, `vehicles.service.ts:331,338`): rastreador instalado volta a `estoque`, ou aparelho some para sempre.
- **A4. Sem unicidade de montagem ativa** (`schema.postgres.prisma:732-733`, checagem fora da transação): mesmo IMEI em duas montagens com sync concorrente.
- **A5. Fila de repique perde reativação de quem pagou** (`fila-de-repique.ts:240-247` × `389-392`) quando a plataforma oscila.

**Médio**
sincronização devolve rastreador `cancelado`/`manutencao` a `instalado` e chip cancelado a `em_uso`;
chip↔rastreador com duas fontes da verdade; zod de devices descarta 9 campos; `POST /tracking/command`
sempre 422; **migração quebrada** (colunas inexistentes, 403 ao super_admin, "concluída" com tudo falho);
importação em lote com `numero_serie` inexistente; geocercas editadas no RASTOR sem efeito.

**Baixo**
datas inválidas viram 500; código morto `devices.service.assign`; `last_positions` aceita posição mais
antiga; veículo não desvincula cliente; cache de placa sem expiração; rotas sem tela.

### 3.4 Plataforma, autenticação e comunicação

**Alto**
- **A1. Sessão irrevogável e renovável para sempre** *(verificado)*: `logout` não invalida (`auth.controller.ts:237-240`), `requireAuth` não compara versão de token, `refresh` renova `iat`. Token em `localStorage` e sem CSP.
- **A2. Qualquer um tranca a conta de qualquer usuário** (`auth.controller.ts:39-43`): limite por e-mail checado antes da senha, inclusive para o super_admin.
- **A3. Token roubado + conta sem 2FA = sequestro** ligando o 2FA sem pedir senha (`totp.service.ts:194-257`).
- **A4. Bot pode responder às próprias mensagens em loop** (suspeita; `bot.routes.ts:226-248` não filtra `fromMe`).

**Médio**
rate limit não atômico (rajada paralela contra o 2FA); WhatsApp duplicado com envio manual + worker;
"avisar vencidas" repete a cada clique; bot sem idempotência e busca de cliente por `LIKE`; trilha de
auditoria gravável sem login e sem retenção; 401 de negócio desloga o admin; empresa nova sem modelo de
contrato e régua; app mobile desloga a cada 60 min.

**Baixo**
enumeração por tempo de resposta e por e-mail entre empresas; respostas do super_admin com hash de senha
e credenciais cifradas; `expires_in` fixo; upload de logo com erro 500; admin se auto-rebaixa; TOTP
reaproveitável na janela; SSRF residual por DNS rebinding.

**Sólido:** nenhum `Router.use` sem prefixo; `requireAuth` relê usuário e empresa; 2FA bem desenhado;
segredos nunca saem; trava SSRF abrangente; agendador e vigia robustos; error middleware não vaza stack.

---

## 4. Fluxo da ordem de serviço, checklist e assinatura

### 4.1 Fluxo atual

```
[admin gera contrato] ──link por token──▶ [cliente assina: nome + CPF + IP]
                                               │ abre OS 'aberta' (instalação)
[OS 'aberta'] ◀── também POST /service-orders (admin, supervisor E instalador)
   │  ⚠ nenhum aviso ao técnico · ⚠ instalador vê TODAS as OS
[agendada]
   │  POST /agenda/os/:id/start  ⚠ não confere status nem geolocalização
[em_andamento]
   │  checklist ANTES ─┐ ⚠ DEPOIS pode vir antes do ANTES
   │  fotos            │ ⚠ montagem só admin/supervisor
   │  checklist DEPOIS ┘
   │  assinatura (desenho) ⚠ substituível, cliente não vê o que assina
   │  POST /finish → regras da empresa (todas desligadas por padrão)
[concluida]  ⚠ reabre por PUT/start · ⚠ DELETE cancela · ⚠ provas editáveis · ⚠ sem PDF
```

### 4.2 Por etapa

| Etapa | Web | Mobile | Backend | Estado |
|---|---|---|---|---|
| Criar OS | sim | não | admin/sup/instalador | parcial |
| OS nascida do contrato | — | — | idempotente | ok |
| Atribuir instalador | sim | — | valida empresa | ok |
| Aviso ao técnico | não | não | não existe | **ausente** |
| Técnico vê só as dele | não | agenda/me sim | lista sem filtro | parcial |
| Iniciar | — | sim | sem trava de status | parcial |
| Transições de status | parcial | parcial | sem máquina de estados | parcial |
| Geolocalização | não | não (sem expo-location) | colunas e validação prontas | parcial |
| Fotos | sim + momento | sim, sem momento | 8 MB, magic bytes | ok / parcial |
| Checklist antes/depois | sim | sim | 21 itens fixos no código | parcial |
| Checklist obrigatório | — | — | parâmetro, padrão **desligado** | parcial |
| Montagem / baixa de estoque | link (403 ao técnico) | não | só admin/sup | parcial |
| Assinatura na OS | canvas | canvas | PNG + nome + geo | parcial |
| PDF / comprovante da OS | não | não | não existe | **ausente** |
| Assinatura do contrato | página pública | não | nome, CPF, IP, SHA-256 | ok (básico) |
| OS + contrato no mesmo ato | não | não | não | **ausente** |

### 4.3 Achados

**Crítico**
- **C1. Sem máquina de estados** *(reconferido)*: `concluir()` (`service-orders.service.ts:523-541`) não confere status; `start` (`agenda.routes.ts:111-119`) grava `em_andamento` em qualquer OS; `PUT` reabre concluída; `DELETE` cancela concluída. Uma OS cancelada pode ser concluída e ativar cobrança e comissão.
- **C2. Instalador cria OS com `valor` e `installer_id` livres** *(reconferido)*: `recusarCamposDaGestao` só roda no `update` (`service-orders.controller.ts:138-141`), não no `create` (`:132-137`). Uma "manutenção" de R$ 5.000 criada e concluída pelo próprio técnico entra no fechamento dele.
- **C3. Provas alteráveis após concluída**: `salvarChecklist`, `removerFoto` e `registrarAssinatura` (`service.ts:777-936`) não conferem status; reassinar apaga o PNG anterior. A trilha de auditoria guarda nomes de campos, não valores.

**Alto**
- **A1.** App apaga o checklist ANTES gravado (`mobile .../InstallerOSDetailScreen.tsx:157,176,185-193`) — backend apaga e regrava a passagem inteira.
- **A2.** Técnico não é avisado e não tem escopo; app só acha OS de hoje/amanhã.
- **A3.** Instalador não conclui instalação sozinho (montagem exige admin/sup); a pendência aceita qualquer montagem ativa do veículo, não a desta OS.
- **A4.** Checklist opcional por padrão (`empresa.catalogo.ts:476-497`), sem configuração por tipo de OS, sem horário por passagem, botão "Tudo OK" marca 21 itens; `minimo_fotos` não separa antes/depois.
- **A5.** Assinatura da OS sem CPF, sem horário próprio, sem IP/user-agent, sem hash do PNG nem do conteúdo assinado; cliente não vê checklist/avarias ao assinar.

**Médio**
CPF do contrato não conferido contra o titular e sem aceite explícito; sem PDF da OS; status
`aguardando_peca` inalcançável; número da OS por `MAX(id)+1` (suspeita de repetição); OS de `retirada`
não devolve rastreador/chip ao estoque (suspeita).

### 4.4 Assinatura unificada OS + contrato — desenho proposto

**Hoje:** dois mecanismos sem nada em comum. A OS guarda um PNG em `service_orders.assinatura*`
(técnico autenticado); o contrato guarda nome/CPF/IP em `contracts.assinatura_*` com hash do texto
(`contracts.impressao`, conferência em `conferencia-do-contrato.ts:292-317`) e PDF (`contrato-pdf.ts`).
Só admin gera contrato, e a assinatura do contrato é que abre a OS — o desenho supõe contrato antes da OS.

**Cuidados jurídicos:** aceite separado por documento; texto exibido antes de assinar; hash do que foi
assinado (a OS precisa de um retrato congelado); quem assina pode não ser o titular (motorista × CNPJ);
no celular do técnico o IP é do técnico — somar OTP por SMS/WhatsApp ao cliente ou declarar a evidência
mais fraca no documento.

**Proposta mínima:**
- **Tabela `assinaturas_de_documento`** (dois schemas + delta), só INSERT: `tenant_id`,
  `documento_tipo` (`contrato` | `os_abertura` | `os_conclusao`), `documento_id`, `impressao_sha256`,
  `texto_do_aceite`, `aceite_marcado`, `signatario_nome`, `signatario_doc`, `doc_confere_titular`,
  `papel`, `imagem_arquivo`, `imagem_sha256`, `canal` (`link_publico` | `presencial_tecnico`), `ip`,
  `user_agent`, `usuario_id`, `latitude`, `longitude`, `precisao_m`, `otp_verificado_em`, `assinado_em`.
- **Reaproveitar:** `impressaoDoTexto`/`conferir` (`conferencia-do-contrato.ts:222-317`),
  `gravarArquivo`/`decodificarDataUrl`/`formatoRealDaImagem` (`service-orders.anexos.ts:76-163`),
  `lerGeolocalizacao`, `ipDoCliente`, gerador `contrato-pdf.ts`, canvas do web
  (`OrdemDeServicoCampo.jsx:531-647`) e `QuadroDeAssinatura` do mobile.
- **Endpoints:** `GET /service-orders/:id/documentos-para-assinar` (retrato congelado da OS + contrato
  pendente com `impressao`); `POST /service-orders/:id/assinar` com `aceites[]`, uma linha por
  documento na mesma transação, conferindo a `impressao` e marcando o contrato por
  `updateMany where status='pendente'`; `POST /contracts/sign/:token` passa a gravar na tabela nova.
- **Tela "Assinaturas" (web e mobile):** resumo da OS com avarias + aceite → contrato rolável + aceite →
  nome e CPF (aviso se diferir do titular) → um desenho, com hash por documento.

### 4.5 Plano priorizado da OS

| # | Ação | Esforço |
|---|---|---|
| 1 | Máquina de estados (`concluir`, `start`, `cancel`, `PUT`); reabrir só admin com motivo | P |
| 2 | Campos de gestão recusados no `create`; lista/detalhe/agenda filtrados pelo técnico | P |
| 3 | Checklist, fotos e assinatura travados após concluída; não apagar PNG anterior | P |
| 4 | App carrega respostas gravadas; passagem incompleta não substitui a completa | P |
| 5 | Campo `user_id` na tela de Instaladores; enviar só campos alterados na edição | P |
| 6 | Checklist obrigatório por tipo; DEPOIS exige ANTES e montagem; autor e horário por passagem | M |
| 7 | Instalador monta o conjunto da própria OS | M |
| 8 | Aviso ao técnico na atribuição; `/agenda/os/:id` no app | M |
| 9 | PDF/comprovante da OS (checklist, fotos, assinatura com hash) | M |
| 10 | Assinatura unificada OS + contrato (4.4), CPF conferido, OTP opcional | G |
| 11 | Mobile: expo-location e `momento` nas fotos | P |

---

## 5. Mapa de arquitetura × código

**Veredito:** `docs/arquitetura/arquitetura-rastor.json` é confiável na estrutura e desatualizado no
controle de acesso e no estado. O `meta.commit_analisado` diz `349b3ad`; o arquivo foi remendado em
`a478318` (entrou o webhook do bot), mas não recebeu a revisão de perfis de `4132df9` nem o endpoint do
Inter/Efí.

| Item | Mapa | Código | Situação |
|---|---|---|---|
| Endpoints | 374 | **375** | divergente |
| Perfil / público / autenticado / super_admin / portal | 306 / 19 / 12 / 31 / 6 | **308** / 19 / **11** / 31 / 6 | divergente |
| Módulos | 58 | 58 | ok |
| Tabelas (cada schema) | 81 | 81, schemas idênticos | ok |
| Jobs do agendador | 12 | 12, variáveis/defaults/horários iguais | ok |
| Crons do host | 3 | 3 | ok |
| Deltas no manifesto | 49 | 49 + 8 repetíveis + 3 antes-do-push | ok |
| Variáveis da API | 53 em `env.ts` | todas no mapa | ok |
| Integrações | 20 | todas com adaptador | ok |
| Páginas / rotas do web | 64 / 69 | 64 / 69 | ok |
| Containers / portas | 4 / 8080, 3000 | iguais | ok |
| Compose "profile postgres" | citado | não existe | divergente |
| HTML × JSON | derivado | JSON embutido idêntico; SVG diz "373" | divergente |

**Perfis desatualizados no mapa** (e em `docs/05-API-ENDPOINTS.md`):

| Rota | Mapa | Código |
|---|---|---|
| `POST/PUT/DELETE /api/sellers` | admin, supervisor, vendedor | admin, supervisor |
| `POST /api/invoices/:id/pay` | admin, financeiro | admin |
| `POST /api/sms/send-bulk` | admin, financeiro, suporte | admin |
| `POST /api/referrals/:id/credit` | admin, supervisor, vendedor | admin |
| `POST /api/notifications` | só autenticado | admin |

**Endpoint ausente:** `POST /api/cobrancas/gateway/webhook` (admin, `cobrancas.routes.ts:152`).

**O que a análise de funcionalidades revela e o mapa não mostra** — o mapa descreve o que *existe*, não
se *funciona*:

| O mapa apresenta | A análise mostrou |
|---|---|
| `POST /api/tracking/command`, `GET /api/tracking/history` | sempre 422 / sempre vazio: as tabelas `tracking_devices` e `position_history` nunca são gravadas |
| Módulo `migration` com `test-connection` e `read-tables` | a migração grava em colunas inexistentes e responde "concluída" |
| `bulk-import` | coluna `numero_serie` inexistente |
| Tabela `notifications` e rotas | nenhum fluxo cria notificação |
| `sms_queue` como fila | é só histórico; envio síncrono |
| Integrações Inter, Cora (produção), Mercado Pago | Inter nunca exercitado; Cora sem pagamento real; MP só teste |
| Portal do cliente (6 rotas `X-Tenant-Token`) | sem tela no web e sem teste |
| Perfis por rota como controle de acesso | backend correto, mas o **menu web não esconde por perfil** e o instalador não tem escopo por técnico dentro do perfil |
| Jobs de cobrança | defaults desligados; o ligado (conferir) tem o defeito C1 |
| `service_orders` com colunas de checklist/assinatura | checklist opcional e editável; assinatura sem evidência; sem PDF |

**Afirmações do `CLAUDE.md` que o código contradiz:**
- "vendedor hoje também pode criar/editar/excluir vendedores" — falso desde `4132df9`.
- "374 endpoints… 306 por perfil, 12 só autenticados" — são 375 / 308 / 11.
- "o web esconde menu, não guarda rota" — o menu não esconde por perfil (`Sidebar.jsx:313-326`).
- "Telas: 6 próprias em `screens/`" — o caminho é `mobile/src/screens/`.

**Outros documentos:** `docs/03-BACKEND-NODE.md` §3 ainda descreve 48 módulos e ~283 rotas;
`docs/arquitetura-rastor.json`/`.html` na raiz de `docs/` são de 05/08 (schema antigo, 229 rotas) e
ninguém aponta para eles; `docs/VISTORIA TÉCNICA E MAPEAMENTO DE ARQUITETURA` é um Markdown sem
extensão com o texto de um pedido, não um mapa.

**Não existe gerador do mapa** no repositório. `backend-node/tools/map-modules.mjs` extrai endpoints e
perfis em outro formato. Recomendação: remendar agora (perfis, endpoint novo, `commit_analisado`,
achados vencidos, SVG) e criar um `--conferir` de endpoints e perfis no CI, como já existe para o
dicionário de dados.

---

## 6. Instalação em outra instância

**Veredito: instalável, com ajustes.** Compila, o painel gerado é idêntico ao versionado, e o caminho
completo funcionou num PostgreSQL em memória: schema, 49 deltas (idempotentes), seed de produção, API no
ar, login do super_admin, criação de empresa nova e login do admin dela. **Mas o `deploy.sh` oficial
para no meio em qualquer banco vazio.**

**Não testado aqui:** imagem Docker e `docker compose`, `prisma db push` real (usado o SQL equivalente),
nginx/certbot/cron/logrotate do host, backup e restauração com `pg_dump`, MariaDB.

### 6.1 Parte prática

| Passo | Resultado |
|---|---|
| `git archive HEAD` | ok, 23 MB, `COMMIT` preenchido; nenhum arquivo local faltando |
| backend `npm ci` + `prisma generate` (2 schemas) + `tsc` | ok, 0 vulnerabilidades |
| frontend `npm ci` + `build` | ok; `public/` idêntico ao versionado (só CRLF) — **não exige build** |
| `migrar.mjs --antes-do-push` em banco vazio | **falha**: `relation "plan_vehicle" does not exist` |
| schema → `migrar.mjs` | ok (29 aplicados, 20 de dialeto mysql pulados, 8 repetíveis); 2ª rodada 0 |
| `seed-base.mjs --producao` | ok: empresa 1, `super@`, `admin@`, 6 planos |
| API → `/api/health` → login → `POST /admin/tenants` | ok; empresa nova recebe **id 2** |

**CI:** em `alfredo1995/rastor-rastreamento-veicular`, todos os runs desde 26/08 terminam em
`startup_failure` em 0 s (inclusive Dependabot — problema de conta/Actions, não do YAML). Último run
executado: 25/08, testes falharam. Último verde: 21/08. **O commit em produção nunca passou pelo CI.**

### 6.2 Bloqueios e ajustes

**Bloqueante**
- **B1.** `deploy/vps/deploy.sh:201` roda `migrar.mjs --antes-do-push` com `set -e`, e
  `prisma/sql/antes-do-push/03-plan-vehicle-uma-placa-um-plano.sql:37` cria índice numa tabela que
  ainda não existe (o comentário da linha 35 está errado). Correção: `DO $$ … IF to_regclass(...)` como
  no arquivo `02`. *Reconferido.*
- **B2.** CI parado há três semanas: nenhuma garantia de que o HEAD sobe em banco limpo.

**Alto**
- **A0. Suite de testes sem trava contra banco de produção** *(achado depois da análise, 17/09)*.
  Numa máquina de desenvolvimento, `DATABASE_URL_POSTGRES` apontava para `127.0.0.1:55432`, que
  era um túnel SSH (`ssh -f -N -L 55432:127.0.0.1:5433`) para o PostgreSQL de produção. A suite
  faz `deleteMany` em tabelas reais e nada a impedia de rodar ali. **Corrigido no mesmo dia:**
  `globalSetup` do vitest (`backend-node/scripts/trava-do-banco-de-teste.mjs`) recusa banco sem
  marca de descartável; a marca é gravada por `npm run test:marcar-banco -- --banco <nome>`, que
  recusa banco com volume de produção; o CI marca o banco antes de `npm test`; guarda em
  `src/config/suite-so-em-banco-descartavel.test.ts`.
- **A1.** `scripts/vigia.sh:51` fixa `VIGIA_URL` no padrão `https://painel.rastor.com.br` **antes** de ler o `.env` (`:58`): o vigia de outra instância monitora a produção atual e diz "ok". *Reconferido.*
- **A2.** `prisma/seed-base.mjs` cria `super@rastor.com.br`, `admin@rastor.com.br` e "RASTOR Demo" fixos, imprime a senha em texto puro, e a Demo nasce `ambiente=producao` numa base nova.
- **A3.** Deltas com ids de produção (`2026-08-26-periodicidade…`, `2026-08-28-anuais…`, `2026-09-01-…`, `2026-09-16-empresa-62…`): inertes em base vazia, mas perigosos se a nova instância criar empresas antes de recebê-los — **a primeira empresa real recebe o id 2**.
- **A4.** `memory/` vai inteira no `git archive` (credenciais e acesso à VPS). Entregar o código a outra empresa entrega isso.

**Médio**
`.env.docker.example` com placeholders que derrubam a API, `WORKER_SYNC_CADASTROS=true` contra o padrão,
`ALERTA_EMAILS` com e-mails reais, CRLF quando gerado no Windows; armadilha `DB_PROVIDER` default `mysql`;
duas instâncias no mesmo host exigem editar código (nomes de container e porta 8080 fixos); runbook §9
("migrar de servidor") esquece o `sed SEU_DOMINIO` e os uploads; `bootstrap.sh` não prepara fuso, cron,
logrotate nem usuário.

**Baixo**
domínio fixo no mobile; `SMS_BASE_URL_PADRAO` fixo; MariaDB sobe obrigatoriamente; `/api/health` 200
com banco vazio. Integrações sem credencial ficam inertes e não derrubam a subida.

### 6.3 Roteiro mínimo para VPS nova (hoje)

`[ND]` = não documentado ou documentado errado.

1. Ubuntu 22.04/24.04, root, DNS apontado. `bash deploy/vps/bootstrap.sh`.
2. `[ND]` `timedatectl set-timezone America/Sao_Paulo`.
3. Código em `/opt/rastor` (archive gerado em Linux ou com `core.autocrlf=false`). `[ND]` Não levar `memory/` se a dona for outra empresa.
4. `./deploy/vps/gen-secrets.sh https://painel.novaempresa.com.br`; guardar `APP_KEY`. `[ND]` Acrescentar `VIGIA_URL` e `ALERTA_EMAILS` próprios; enquanto A1 não for corrigido, exportar `VIGIA_URL` na linha do cron.
5. `[ND]` Primeira vez, no lugar do `deploy.sh`:
   ```
   docker compose up -d --build
   docker exec rastor-api node_modules/.bin/prisma db push --schema prisma/schema.postgres.prisma --skip-generate
   docker exec rastor-api node prisma/migrar.mjs
   ```
6. `docker exec -e SEED_SUPER_SENHA=… -e SEED_ADMIN_SENHA=… rastor-api node prisma/seed-base.mjs --producao`. `[ND]` Limpar histórico/log (a senha é impressa).
7. `[ND]` Trocar o e-mail do super_admin pela tela, criar a empresa real, decidir o destino da "RASTOR Demo".
8. nginx do host com `sed SEU_DOMINIO` + `certbot --nginx`.
9. `/etc/cron.d/rastor` e `/etc/logrotate.d/rastor`.
10. Conferir `/api/health`, `migrar.mjs --lista`, um backup e um teste de restauração.
11. Integrações por empresa, na tela.

### 6.4 Como provar a instalação de verdade

1. Destravar o GitHub Actions e corrigir o teste que falhou em 25/08.
2. Job de CI "instalação do zero" em `ubuntu-latest`: `gen-secrets.sh` → `deploy.sh` → seed → health → login → criar empresa → backup → restauração (teria pego B1 em 27/08).
3. Ensaio numa VPS descartável de outro provedor, seguindo só o runbook, incluindo a §9 com dump real.
4. Teste de portabilidade que reprove `tenant_id = <número>` em `prisma/sql/`; correções de dado de produção fora do migrador.

---

## 7. O que está sólido

- Isolamento multi-tenant em todas as rotas lidas, com testes dedicados (`seguranca.multitenant`, `seguranca.vinculo-cruzado`, `isolamento-tenant`).
- Rotas públicas por token (contrato, NPS, fatura, indicação) com resposta uniforme, rate limit e dados mínimos.
- Baixa manual de cobrança: só admin, transação, motivo, trilha.
- Webhooks por gateway com reconsulta e busca por `(tenant_id, provider, provider_id)`; token e HMAC em tempo constante.
- Unicidade por empresa de IMEI, placa, documento, ICCID e `id_traccar`.
- Assinatura de contrato e resposta de NPS com gravação condicional contra corrida; impressão SHA-256 conferível.
- 2FA, cifragem de credenciais, trava SSRF, agendador e vigia.
- Os dois schemas Prisma idênticos; deltas idempotentes; painel versionado reproduzível.

---

## 8. Correções aplicadas (17/09/2026, após a análise)

Base conferida antes de mexer: produção roda `35fdb3d`, com o código-fonte da
VPS idêntico ao commit e os 228 arquivos do `dist` idênticos aos compilados
aqui. Impacto medido no banco de produção em leitura: faturas e OS só existem
nas empresas de teste 5 e 62; nenhuma fatura paga sem `payments`.

| Achado | O que mudou | Provado por |
|---|---|---|
| 3.1 C1 — pagamento recuperado sem registro | Conferência diária e botão "Conferir" passam pela mesma baixa do webhook (`modules/cobrancas/baixa-pelo-gateway.ts`): gravam `payments` com a data do gateway, reativam o cliente e usam o gateway que **emitiu** a fatura | 4 testes novos; defeito replantado (com o arquivo de produção, os 4 falham) |
| 3.1 A1 — `atrasado` gravado na fatura | Tradução única em `services/billing/status-da-fatura.ts` (`atrasado`→`pendente`, `estornado`→`cancelado`), aplicada nos cinco caminhos que gravavam | teste da tradução + testes de conferência e de "Conferir" |
| 3.1 C2 — Mercado Pago pelo webhook antigo | `payment.created`/`payment.updated` passam a consultar o gateway antes de qualquer baixa | teste de `payment.created` autenticado que não vira pagamento |
| 4 C1 — OS sem máquina de estados | `concluida` e `cancelada` travam edição, itens, checklist, fotos, assinatura, conclusão, cancelamento e o "Iniciar"; concluir e cancelar são condicionais no banco (`updateMany`) | `modules/service-orders/ordem-encerrada.test.ts` |
| 4 C2 — instalador cria OS com valor | `valor` e `seller_id` recusados na criação para o perfil instalador | mesmo arquivo de teste |
| 4 C3 — provas editáveis após concluída | Coberto pela trava acima (inclui não apagar a assinatura anterior) | mesmo arquivo de teste |
| 6 B1 — `deploy.sh` aborta em banco vazio | `antes-do-push/03` ganhou guarda `to_regclass`; a versão MariaDB foi separada em arquivo próprio e registrada no `.manifesto` | `migrar.mjs --antes-do-push` num PostgreSQL vazio: falha antes, passa depois |
| 6 A0 — suíte sem trava contra produção | `globalSetup` do vitest exige banco marcado como descartável | cenários exercitados (sem marca, nome errado, volume de produção, porta sem banco) |

### Segunda rodada (mesmo dia, lotes 1 a 4)

| Achado | O que mudou |
|---|---|
| 3.2 A1 — comissão paga duas vezes | A apuração do fechamento soma só comissão `pendente`, e quitar o fechamento marca as do período como pagas. Os dois caminhos passam a escrever na mesma coluna |
| 3.1 A5 — botão "$" e DELETE de fatura | O botão faz a baixa inteira (pagamento, data, reativação, nota); fatura paga não é baixada de novo nem cancelada pelo DELETE |
| 3.1 M6 — juros do portal 30× maiores | Portal e painel usam a mesma conta (`encargosDeAtraso`): juros por mês, com carência |
| 3.1 M5 — fluxo de caixa | Receita pela `data_pagamento`; despesas por categoria somam só o que foi pago |
| 3.1 A4 — NFS-e só na baixa manual | Sai também na baixa por gateway (módulo `nota-automatica.ts`) |
| 3.4 A1 — sessão irrevogável | Coluna `users.sessoes_validas_apos` + delta: sair da conta e trocar a senha derrubam os tokens, inclusive o refresh |
| 3.4 A2 — qualquer um trancava a conta | O limite de conta passou a ser por (e-mail + IP), com teto global cinco vezes maior |
| 3.4 A4 — bot em laço | Webhook ignora `fromMe` e eventos de envio |
| 3.2 A4 — portal bloqueava inadimplente | Inadimplente e suspenso entram; cancelado segue fora |
| 3.2 A3 — fechamento do técnico | Apurado pela `data_conclusao`, como o de ponto já era |
| 3.2 M4 — ranking de comissões | Soma `seller_commissions`, a mesma tabela que o fechamento paga |
| 4 A2 — técnico sem escopo (decisão) | Campo "Usuário do app" na tela de Instaladores; com o vínculo, a lista traz só as ordens dele. Sem vínculo, nada muda |
| 4 C1 — reabrir OS (decisão) | `POST /service-orders/:id/reabrir`: só admin, com motivo gravado em `motivos_de_acao`. Não desfaz ativação nem comissão |
| 3.2 A2 — eliminação LGPD incompleta | Mais nove campos do cadastro, histórico de WhatsApp, mensagens de suporte e anotações; busca por telefone em todas as formas |
| 6 A1 — vigia da instância nova | `vigia.sh` lê o `.env` antes de decidir o endereço; `VIGIA_URL` entrou no molde |
| 6 M1 — molde do `.env` | `ALERTA_EMAILS` sem endereços reais; `WORKER_SYNC_CADASTROS=false`, como o código |

**Decidido não mexer agora:** a **migração de outra plataforma** (3.3 M5) grava
em colunas que não existem e responde "concluída" com tudo falhando. Consertar
exige uma plataforma real para validar o mapeamento; meio conserto ali é pior
que o estado atual, porque daria a impressão de que a importação funciona.

**Continuam em aberto**, entre os itens de maior gravidade: reabrir OS concluída
CI parado (6 B2), o app do técnico que desloga a cada 60 minutos, as
notificações que nada cria, o histórico de rota e o comando ao rastreador (que
nunca funcionaram), a importação em lote com coluna inexistente e a migração de
plataforma.

### A suíte completa, medida dos dois lados

Para separar o que as correções causaram do que o banco local causa, a suíte
completa rodou **duas vezes, cada uma num PostgreSQL em memória recém-criado**
(schema, deltas, seed base e demo), sem nada mais usando o banco:

| | Testes | Falhas | Arquivos com falha |
|---|---|---|---|
| Código em produção (`6cafb3f`) | 2.240 | 16 | 12 |
| Com as correções | 2.350 | 16 | 11 |

As falhas são **as mesmas dez em ambos os lados**, com as mesmas mensagens:
`unexpected message from server`, a duplicidade que perde o nome do campo, o
500 no lugar do 409. É o PGlite encerrando a conexão depois de um erro de chave
única esperado — e, como o Prisma é um só no processo e os arquivos rodam em
sequência, os seguintes caem em cascata (`PrismaClientInitializationError` no
`afterAll`). Os três arquivos que divergem entre as duas execuções passam
quando rodados sozinhos: 57 testes, zero falhas de teste.

Ou seja: **nenhuma falha nova foi introduzida**, e as 110 verificações a mais
do lado direito são os testes escritos junto com as correções.

**Limite dos testes locais:** o PostgreSQL usado aqui é o PGlite, que encerra a
conexão depois de um erro de chave única esperado. As três falhas de
`asaas.module` são disso e já existiam antes das correções; a proteção contra
pagamento duplicado, que depende justamente do P2002, **não foi provada
localmente** — depende do CI, hoje parado.
