> Revalidado contra o código em 2026-09-16 (branch `alfredo-main`, árvore de trabalho com as correções de webhook do dia). Substitui a fotografia de 05/08/2026 (commit `8ab369d`), que dizia, entre outras coisas, que a fila de WhatsApp não tinha consumidor e que os webhooks de MercadoPago/PayTrackMax não conferiam origem — as duas afirmações deixaram de ser verdade.
>
> Lista exaustiva e estruturada (hosts, credenciais, quem usa): `docs/arquitetura/arquitetura-rastor.json`, chave `integracoes`. Validação da documentação: `docs/VALIDACAO-DOCUMENTACAO-2026-09-16.md`.

# Integrações Externas

Este documento cataloga cada integração externa do RASTOR: propósito, onde vive no código, como autentica (apenas a localização da credencial, nunca o valor), o fluxo de dados e quem dispara a chamada.

Convenção de credenciais: valores sensíveis (tokens, senhas, chaves de API, certificados) são gravados no banco ou no `.env` com prefixo `ENC:` e decifrados em runtime via AES-256-CBC com a chave mestra `APP_KEY` (`maybeEncrypt`/`maybeDecrypt` em `backend-node/src/core/crypto.ts`). A quase totalidade das credenciais é **por empresa** (tabela `tenant_integrations`, campos `api_key`, `api_secret`, `token`, `usuario`, `senha`, `url`, `config_extra`).

Só o backend Node (`backend-node/`) roda. O PHP em `api/` não executa em lugar nenhum e não é citado como implementação viva.

Toda saída HTTP passa por `backend-node/src/services/http-client.ts` (undici, TLS configurável, mTLS para Cora/Inter) e pela trava de destino `services/destino-permitido.ts` (`HTTP_PERMITIR_REDE_INTERNA=false` em produção recusa loopback/rede interna/metadados de nuvem).

---

## Visão geral

| # | Integração | Direção | Código principal | Credencial |
|---|---|---|---|---|
| 1 | Traccar / TrackMax (plataforma de rastreamento) | saída | `services/tracking/traccar-service.ts`, `traccar-client-factory.ts` | por empresa: `tenants.api_*` > `tenant_integrations` tipo `traccar%` > `tracking_accounts` |
| 2 | Asaas (cobrança + NFS-e) | saída + webhook | `services/billing/asaas-service.ts`, `asaas-gateway.ts`, `asaas/asaas.adaptador.ts` | `tenant_integrations` tipo `asaas` (fallback `tenants.integ_billing_token`) |
| 3 | Efí Bank | saída + webhook | `services/billing/efi/*` | `tenant_integrations` (client_id/client_secret) |
| 4 | Cora | saída (mTLS) + webhook | `services/billing/cora/*` | `tenant_integrations` (client_id, certificado, chave) |
| 5 | Banco Inter | saída (mTLS) + webhook | `services/billing/inter/*` | `tenant_integrations` (client_id/secret, certificado, chave) |
| 6 | Mercado Pago | saída + webhook assinado | `services/billing/mercadopago/*` | `tenant_integrations` (access_token, segredo do webhook) |
| 7 | PayTrackMax | só webhook | `modules/webhooks/webhooks.routes.ts` | `tenant_integrations` tipo `paytrackmax` campo `api_secret` |
| 8 | CaptureServices (portalenfse.com.br) NFS-e | saída (SOAP) | `services/fiscal/captureservices-*.ts`, `nfse-service.ts` | `tenant_integrations` tipo `captureservices` |
| 9 | WhatsApp — WPPConnect | saída | `services/whatsapp/whatsapp-service.ts` | `tenant_integrations` tipo `whatsapp` |
| 10 | WhatsApp — ZapMax Brasil | saída | `services/whatsapp/zapmax-service.ts` | `tenant_integrations` tipo `whatsapp`, `config_extra.provedor='zapmax'` |
| 11 | Bot WhatsApp (webhook de entrada) | entrada | `modules/bot/bot.routes.ts` | `tenant_integrations` tipo `whatsapp` campo `api_secret` |
| 12 | SMS TrackMax | saída | `services/sms/sms-service.ts` | `tenant_integrations` tipo `sms` |
| 13 | SMTP (e-mail do cliente final) | saída | `services/email/email-service.ts` | `tenant_integrations` tipo `smtp`, fallback `SMTP_*` do `.env` |
| 14 | wdapi2 (consulta de placa) | saída | `modules/plates/plates.routes.ts` | `.env` `PLATE_API_TOKEN` (global) |
| 15 | IBGE SIDRA (IPCA) | saída | `modules/reajuste/ipca-do-ibge.ts` | pública |
| 16 | Telegram (alertas de operação) | saída | `observabilidade/telegram.ts` | `.env` `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` |
| 17 | SMTP de operação (alertas do vigia) | saída | `observabilidade/email.ts` | `.env` `SMTP_*`, `ALERTA_EMAILS` |
| 18 | Sentry | saída | `observabilidade/sentry.ts` | `.env` `SENTRY_DSN` (vazio = inerte) |
| 19 | Traccar/TrackMax como origem de migração | saída | `modules/migration/migration.routes.ts` | digitada no formulário, não persistida |
| 20 | BrasilAPI (CNPJ) e ViaCEP (CEP) | saída, do navegador | `frontend/src/pages/Clients.jsx`, `components/CadastroEmpresa.jsx`, `utils/cep.js` | pública |

---

## 1. Traccar / TrackMax (rastreamento via API) — integração central

O RASTOR **gere** (cadastro, cobrança, contratos, ordens de serviço) e a plataforma de rastreamento (Traccar ou o fork TrackMax) **rastreia**. Posição, evento, comando e bloqueio passam por aqui.

### Onde no código
| Arquivo | Papel |
|---|---|
| `backend-node/src/services/tracking/traccar-service.ts` | `TraccarService`: wrapper REST (devices, positions, reports/route, reports/events, commands, users, permissions, groups, geofences), `safeUpdateDeviceAttrs` (GET-merge-PUT). |
| `backend-node/src/services/tracking/traccar-client-factory.ts` | `TraccarClientFactory.forTenant(tenantId)`: 1 cliente por empresa, cache em memória do processo (Map global; `reset()` só é chamado em teste). |
| `backend-node/src/modules/sync/fila-de-repique.ts` | Escrita que falhou vai para `fila_de_sincronizacao` e é repetida pelo job `fila-plataforma`. |

### Como autentica
`forTenant` procura credenciais nesta ordem: (1) `tenants.api_*` quando `modo_operacao='api'` (`api_url`, `api_porta`, `api_email`, `api_senha`, `api_token`, `api_verify_tls`, decifrados); (2) `tenant_integrations` com `tipo LIKE 'traccar%'` e `status='ativo'`; (3) `tracking_accounts.auth_basic` (legado). Token → `Bearer` (v6); senão Basic `email:senha`. TLS por empresa (`tenants.api_verify_tls`), default de `HTTP_TLS_VERIFY_DEFAULT`.

### Trava de escrita
`TRACKING_SOMENTE_LEITURA=true` (`backend-node/src/config/env.ts`) impede qualquer PUT/POST/DELETE na plataforma — de tela, automação ou job. Recusas por essa trava **não** entram na fila de repique.

### Quem chama
Usam `TraccarClientFactory` diretamente: `tracking`, `sync` (clients, geofences, device, platform-user, execute), `vehicles`, `device-models` (`POST /device-models/sync`), `dunning` (bloqueio, `dunning.bloqueio.ts`), `tenants` (teste de conexão) e os jobs `sync-posicoes`, `sync-eventos`, `sync-cadastros`, `fila-plataforma` (ver `docs/03-BACKEND-NODE.md` e a chave `jobs_e_agendamentos` do JSON de arquitetura).

```mermaid
sequenceDiagram
    participant U as Usuário (painel/app) ou job
    participant R as RASTOR API (Node)
    participant F as TraccarClientFactory
    participant DB as PostgreSQL (tenants / tenant_integrations / tracking_accounts)
    participant T as Plataforma de rastreamento (Traccar/TrackMax)

    U->>R: GET /api/tracking/positions (ou job sync-posicoes)
    R->>F: forTenant(tenantId)
    F->>DB: lookup credenciais (3 fontes, decifra ENC:)
    F-->>R: TraccarService configurado
    R->>T: GET /api/positions (Bearer ou Basic)
    T-->>R: posições / status
    R-->>U: JSON normalizado
    Note over R,T: escrita bloqueada se TRACKING_SOMENTE_LEITURA=true
```

---

## 2. Gateways de cobrança (Asaas, Efí, Cora, Inter, Mercado Pago)

### Porta única
`backend-node/src/services/billing/porta.ts` define o contrato (`GatewayDeCobranca`) e `registro.ts` lista os cinco gateways — todos com `implementado: true` — com os campos de credencial que a tela de Cobranças monta. Cada empresa escolhe o gateway ativo; `credencial-do-tenant.ts` grava só campos declarados. Tokens OAuth (Efí, Cora, Inter) ficam em cache em memória (`cache-de-token.ts`).

| Gateway | Host | Autenticação | Credencial em `tenant_integrations` |
|---|---|---|---|
| Asaas | `https://api.asaas.com/v3`; sandbox `https://api-sandbox.asaas.com/v3` (quando a `url` contém `sandbox`) | header `access_token` | `api_key` = chave; `api_secret` = token do webhook. Fallback legado `tenants.integ_billing_token`/`integ_billing_url` |
| Efí Bank | `https://cobrancas.api.efipay.com.br`; homologação `https://cobrancas-h.api.efipay.com.br` | OAuth2 client_credentials (Basic → Bearer) | `api_key` = client_id, `api_secret` = client_secret |
| Cora | `https://matls-clients.api.cora.com.br`; stage `https://matls-clients.api.stage.cora.com.br` | mTLS + OAuth2 client_credentials | `api_key` = client_id, `api_secret` = certificado PEM, `token` = chave privada PEM |
| Banco Inter | `https://cdpj.partners.bancointer.com.br`; sandbox `https://cdpj-sandbox.partners.uatinter.co` | mTLS + OAuth2 client_credentials | `api_key`/`api_secret` = client_id/secret, `token` = certificado, `senha` = chave |
| Mercado Pago | `https://api.mercadopago.com` (credencial `TEST-` decide o ambiente) | Bearer access_token | `api_key` = access_token, `api_secret` = segredo do webhook |

### Asaas em detalhe
- `asaas-gateway.ts`: `carregarConfigAsaas`, `resolverCustomer` (procura `clients.provider_customer_id`, depois busca por CPF/CNPJ no Asaas, só então cria), `emitirCobranca`, `sincronizarCobranca`, `registrarPagamento`. `ritmo-do-asaas.ts` controla o ritmo de chamadas.
- Rotas `/api/billing/asaas/*` (`modules/billing/asaas.routes.ts`): `status`, `balance`, `invoices/:id/charge` (POST/DELETE), `invoices/:id/pix`, `invoices/:id/sync`, `sync` (reconciliação em lote), `clients/:id/customer`.
- NFS-e pelo Asaas: `services/fiscal/nfse-service.ts` quando `fiscal_settings.provider` aponta para o Asaas (ver seção 4).
- Emissão e envio da cobrança a partir das faturas: `modules/cobrancas` e `services/billing/envio-da-cobranca.ts`. Emissão automática das recorrentes só com `FATURAS_EMITEM_COBRANCA=true` (default `false`).

### Rede de segurança para webhook perdido
Job `conferir-cobrancas` (`workers/conferir-cobrancas.ts`, diário 07:00) consulta, só leitura, o status das cobranças em aberto no gateway e corrige a fatura. O vigia tem a checagem `webhook_de_cobranca_mudo` (`workers/conferir-webhook-de-cobranca.ts`) e `certificado_de_gateway_vencendo` (`workers/certificados-de-gateway.ts`, Cora/Inter).

---

## 3. Webhooks de pagamento e de nota fiscal

> **Estas rotas movem dinheiro.** Um POST aceito marca fatura como paga, o que tira o cliente da régua de cobrança e pode desbloquear rastreador.

Rotas públicas (sem JWT), com rate limit por IP (`middleware/public-rate-limit.ts`, `LIMITES.webhookPagamento` = 120/IP/min), em `backend-node/src/modules/webhooks/webhooks.routes.ts`.

### `POST /api/webhooks/payments` — Asaas, Mercado Pago, PayTrackMax
Detecta o provedor pelo formato do corpo:

| Ramo | Detecção | Autenticação |
|---|---|---|
| Asaas cobrança | `event` começa com `PAYMENT` | header `asaas-access-token` (ou `x-webhook-token`) comparado em tempo constante com `tenant_integrations.api_secret` (tipo `asaas`) |
| Asaas nota fiscal | `event` começa com `INVOICE` | **mesmo token do Asaas** — no código desde 16/09/2026 (deploy pendente naquela data). Antes este ramo não conferia nada e um POST forjado com o `provider_id` de uma nota reescrevia `fiscal_notes` |
| Mercado Pago | `action` + `data.id` | assinatura `x-signature` (HMAC-SHA256 do manifesto `id:<data.id minúsculo>;request-id:<x-request-id>;ts:<ts>;` com `api_secret`) |
| PayTrackMax | `provider==='paytrackmax'` (corpo ou header `x-provider`) | header `x-webhook-token` vs `tenant_integrations.api_secret` (tipo `paytrackmax`) |

**Sem token cadastrado a notificação é recusada (401).** A exceção é `WEBHOOK_PAGAMENTO_SEM_TOKEN=true` (default `false`, `config/env.ts`), escapatória temporária que aceita e registra aviso `webhook_sem_token` em toda chamada.

Idempotência: pagamento gravado em `payments` com chave única `(provider, provider_id)`; reentrega é reconhecida, não duplica. Notificação de fatura desconhecida responde 200 para o provedor não reenviar para sempre. Pagamento confirmado chama `reativarAposPagamento` (`modules/dunning/dunning.reativacao.ts`).

### `POST /api/webhooks/cobranca/:gateway/:tenantId` — Efí, Cora, Inter (e demais do registro)
`modules/webhooks/webhook-de-gateway.ts`. O tenant vai na URL porque o corpo não identifica a empresa (Cora manda corpo vazio; Efí manda token opaco). O tratador **nunca acredita no corpo**: sempre consulta a cobrança no gateway com a credencial da empresa antes de mexer na fatura. Gateway ou tenant inválido → 404.

---

## 4. NFS-e (Asaas ou CaptureServices)

- Provedor escolhido em `fiscal_settings.provider` (`services/fiscal/nfse-service.ts`).
- **CaptureServices** (`services/fiscal/captureservices-client.ts`, `-gateway.ts`, `-nfse.ts`): SOAP 1.1 em `https://portalenfse.com.br/captureservices.asmx` (sobrescrevível), autenticação por usuário/senha que vira sessão (cache em memória por empresa). Credencial em `tenant_integrations` tipo `captureservices`.
- Rotas `/api/fiscal/*` (status, config, `provedor/testar`, `servicos-municipais`, notas, `autorizar`, `cancelar`, `consumo`).
- Eventos `INVOICE_*` do Asaas chegam pelo webhook da seção 3 (com token).

---

## 5. WhatsApp — envio

### Provedores
`services/whatsapp/provedor.ts` escolhe o provedor pela integração: `config_extra.provedor` = `wppconnect` ou `zapmax`; **sem valor, o padrão no código é `wppconnect`** (`PROVEDOR_PADRAO`).

| Provedor | Arquivo | Host | Autenticação |
|---|---|---|---|
| WPPConnect (compatível) | `whatsapp-service.ts` | `url` da integração (sem default) — `/api/{session}/send-message`, `send-image`, `start-session` (QR), `check-connection-session` | Bearer opcional (`api_key`) |
| ZapMax Brasil | `zapmax-service.ts` | `https://apipainel.zapmax-brasil.com.br` (sobrescrevível) — `POST /api/messages/send` (JSON texto, multipart mídia) | Bearer (`api_key` ou `token`) |

### Fila e consumidor
Régua de cobrança, NPS, agenda (D-1), contratos, automações e bot **enfileiram** em `whatsapp_queue`. Desde 21/08/2026 existe consumidor automático: job `fila-whatsapp` (`backend-node/src/workers/fila-whatsapp.ts`, a cada `WORKER_FILA_WHATSAPP_SEGUNDOS`, default 30 s), com reserva de lote (`status='enviando'`), até 4 tentativas com adiamento de 1/5/20/60 min e registro em `whatsapp_history`. `POST /api/automations/process-whatsapp-queue` continua existindo como disparo manual.

> Produção (levantamento de 16/09/2026, **não verificável no código**): o job `fila-whatsapp` está **desligado** (`WORKER_FILA_WHATSAPP=false` no `.env` da VPS), então o que é enfileirado só sai pelo disparo manual.

Envio direto: `POST /api/whatsapp/send`, `send-media`, `massa`; `GET /api/whatsapp/status`, `qrcode`, `history`.

---

## 6. Bot WhatsApp — webhook de entrada

Arquivo: `backend-node/src/modules/bot/bot.routes.ts`.

| Rota | Comportamento |
|---|---|
| `POST /api/bot/webhook` | **Desativada no código em 16/09/2026 (deploy pendente naquela data): responde 410** com a instrução do endereço novo. Antes aceitava qualquer POST sem autenticação e varria todas as empresas com bot ligado. |
| `POST /api/bot/webhook/:tenantId` | Exige o token do webhook da empresa: `tenant_integrations` tipo `whatsapp`, campo `api_secret` (cifrado), enviado no header `x-webhook-token` (preferido) ou na query `?token=` (aparece em log de acesso). Comparação em tempo constante. Empresa inexistente, sem token cadastrado ou token errado → mesma resposta 401. Só atende a empresa da URL, com `tenant_settings.bot_whatsapp_ativo` ligado; exige número com ≥10 dígitos. |
| `GET /api/bot/config` (admin) | Devolve a configuração do bot **mais** `webhook_url` (`APP_URL` + `/api/bot/webhook/<tenantId>`) e `webhook_token_cadastrado` (booleano). O token nunca é devolvido; é cadastrado na tela de Integrações. |
| `PUT /api/bot/config` (admin) | Atualiza `bot_whatsapp_ativo`, `texto_bot_whatsapp`, `hora_inicio_disparo`, `hora_fim_disparo`. |

Payload aceito: formato Evolution/Baileys (`data.key.remoteJid`, `data.message.conversation` / `extendedTextMessage.text`) ou simples (`number`, `message`). A resposta é enfileirada em `whatsapp_queue` e a mensagem recebida gravada em `whatsapp_history`; a opção "suporte" abre `support_tickets`. Rate limit `LIMITES.webhookBot` (300/IP/min).

---

## 7. SMS TrackMax

`backend-node/src/services/sms/sms-service.ts`: `loadSmsConfig`, `isSmsConfigured`, `SmsService` (`send`, `sendBulk`, `balance`, `history`, `deliveryStatus`) e `enviarSms`, que grava em `sms_queue` antes e depois da chamada. Documentação do gateway: `https://sms.trackmax.com.br/api-docs`.

- Autenticação: `tenant_integrations` tipo `sms`, `api_key` **ou** `token` (Bearer `tmx_...`, cifrado); `url` em branco cai em `https://sms.trackmax.com.br`; `config_extra.remetente` opcional; `verify_tls: true`.
- Gateway: `POST /api/v1/sms`, `GET /api/v1/balance`, `GET /api/v1/history`, `GET /api/v1/status?id=` (limites do gateway — 160 caracteres, 1000 destinatários/lote, 60 req/min — **não verificáveis no código**, vêm da documentação do provedor).
- Normalização: número só dígitos com DDI 55; texto sem acento e truncado em 160 (acento forçaria UCS-2).
- Rotas `/api/sms/*` (`status`, `send`, `send-bulk`, `history`, `gateway-history`, `:id/delivery`); canal `sms` da régua (`modules/dunning/dunning.worker.ts`). Síncrono: `sms_queue` é registro, não fila.

---

## 8. SMTP / e-mail

- **E-mail do cliente final** (`services/email/email-service.ts`, nodemailer): configuração por empresa em `tenant_integrations` tipo `smtp` (`url=host:port`, `usuario`, `senha` cifrada, remetente, `config_extra`); porta 465 = SSL, demais STARTTLS. **Sem integração da empresa, usa o SMTP da plataforma** (`configDaPlataforma`, variáveis `SMTP_HOST/PORT/USER/PASS/FROM`). Transporters em cache por host:porta:secure:usuário:impressão da senha. Usado por `envio-da-cobranca`, régua (`dunning`), teste de integração e a checagem `email_nao_autentica` do vigia (`workers/conferir-email.ts`).
- **Alertas de operação** (`observabilidade/email.ts`): o vigia manda e-mail para `ALERTA_EMAILS` usando `SMTP_*`; faltando qualquer peça, o canal fica inerte.

---

## 9. wdapi2 (consulta de placa)

`backend-node/src/modules/plates/plates.routes.ts`: `GET /api/plates/lookup` (admin, supervisor) chama `https://wdapi2.com.br/consulta/{placa}/{token}` com cache em `plate_cache`; `GET /api/plates/saldo` (**super_admin**) chama `https://wdapi2.com.br/saldo/{token}`. Token global `PLATE_API_TOKEN` (`config/env.ts`, aceita `ENC:`), repassado ao container em `docker-compose.yml`. Sem token, a rota devolve erro explícito.

---

## 10. IBGE SIDRA (IPCA)

`backend-node/src/modules/reajuste/ipca-do-ibge.ts` importa a série mensal do IPCA de `https://servicodados.ibge.gov.br/api/v3/agregados` para `indices_economicos` (reajuste contratual, rotas `/api/reajustes` e `/api/indices`). Pública, sem credencial. Job `ipca` diário às 08:00 (`WORKER_IPCA`, default ligado).

---

## 11. Observabilidade: Telegram e Sentry

- **Telegram** (`observabilidade/telegram.ts`): `sendMessage` em `https://api.telegram.org/bot<TOKEN>/...` para cada id de `TELEGRAM_CHAT_ID` (lista separada por vírgula). Usado pelo job `vigia`. Sem as duas variáveis, não há chamada de rede.
- **Sentry** (`observabilidade/sentry.ts`, importado primeiro em `server.ts`): `Sentry.init` só com `SENTRY_DSN`; `tracesSampleRate: 0`. Produção sem DSN em 16/09/2026 (**não verificável no código**).

---

## 12. Migração a partir de outra plataforma

`backend-node/src/modules/migration/migration.routes.ts`: `GET /api/migration/platforms`, `POST /api/migration/test-connection`, `POST /api/migration/read-tables`, `GET /api/migration/rastor-tables`, `GET /api/migration/mapping`, `POST /api/migration/execute`. Credenciais da origem digitadas no formulário, usadas só na requisição. (Não existem `/migration/test` nem `/migration/read`.)

---

## 13. BrasilAPI (CNPJ) e ViaCEP (CEP) — chamados direto do navegador

- BrasilAPI CNPJ (`https://brasilapi.com.br/api/cnpj/v1/{cnpj}`): `frontend/src/pages/Clients.jsx` e `frontend/src/components/CadastroEmpresa.jsx`.
- ViaCEP (`https://viacep.com.br/ws/{cep}/json/`): `frontend/src/utils/cep.js` (usado pelos formulários).

Sem autenticação. A resposta preenche o formulário antes do envio ao RASTOR. (A página `Settings.jsx` não faz mais essas chamadas; o cadastro da empresa foi para `CadastroEmpresa.jsx`.)
