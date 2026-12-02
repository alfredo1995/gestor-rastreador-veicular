---
name: Analise minunciosa de seguranca, banco e integracao Traccar/TrackMax
description: Auditoria completa de v5.5.2 cobrindo seguranca de auth/cripto/WAF, integridade do banco multi-tenant e integracao TrackMax/Traccar. Inclui plano de remediacao priorizado de 10 itens.
type: project
---

# Analise de Seguranca / Banco / Integracao TrackMax-Traccar

Data: 2026-05-07
Versao auditada: v5.5.2 (uncommitted no momento da analise)
Branch: master
Arquivos lidos: 16 (core, middleware, controllers de integracao, htaccess, configs, schema SQL)

## Veredito geral

Base acima da media para o stack (PHP puro sobre LiteSpeed compartilhado): JWT correto, prepared statements em quase tudo, WAF razoavel, AES no `.env`, rate limit no login, Factory de Traccar consistente com o checklist. O que existe foi feito com criterio.

Problema: conjunto de descuidos materiais que continua em producao. Nenhum deles e teorico.

## 1. Seguranca

### Critico

- **`api/config/database.php:12`** — fallback de senha em texto puro `'@maxrastor_v1'`. Se `.env` falhar, app cai para senha embutida no fonte versionado.
- **`api/db-update.php`** — exposto sem autenticacao em `/api/db-update.php`. Qualquer um com URL roda `?action=run` e dispara migrations.
- **`api/db-update.php:9`** — `display_errors = 1` vaza stack trace em qualquer erro.
- **Credenciais de integracao em texto plano no banco**: `tenants.api_senha`, `tenants.integ_billing_token`, `tenants.integ_smtp_senha`, `tenant_integrations.api_key`, `tenant_integrations.senha`, `tenant_integrations.token`. O esforco de cifrar `.env` perde valor.
- **`api/config/app.php:21`** — `CORS Allow-Origin: *` em API autenticada. JWT em header mitiga CSRF, mas portal publico fica enumeravel de qualquer origem.

### Alto

- **`api/controllers/ClientPortalController.php:22-68`** — `authenticate()` sem rate limit. Quem souber `portal_api_token` itera CPF/CNPJ ate descobrir todos os clientes do tenant.
- **JWT sem revogacao**. `AuthController::logout` so limpa estado em memoria. `jwt_refresh_ttl = 14 dias` (`api/config/app.php:15`) e janela longa demais para ERP financeiro.
- **`api/middleware/AuthMiddleware.php:51`** — `SELECT users` a cada request autenticado, sem cache.

### Medio

- WAF query string com falsos positivos previsiveis (`.htaccess` 67-73 e `Core\Security::$sqlPatterns:115`).
- `Model::paginate` aceita `joins`/`select`/`order_by` como string crua (`api/core/Model.php:77,79,127`).
- `rate_limits` sem rotina de purga — so limpa quando alguem chama rateLimit.
- `Core\Env::load:60-65` — falha de descriptografia degrada para valor cifrado, app sobe quebrado e da 500 generico.

### Baixo

- `Crypto` usa AES-256-CBC sem MAC — migrar para GCM.
- Webhooks publicos (`/webhooks/payments`, `/bot/webhook`) nao validam HMAC.
- `set_exception_handler` em `api/index.php:13` ja retorna 500 generico em prod (correto).
- **APP_DEBUG=true em producao no .env atual** — flag adicional alta para corrigir.

## 2. Banco de dados

- **Multi-tenant escopo opcional**, nao obrigatorio (`Model.php:38`). Quem chama precisa lembrar de passar `Auth::tenantId()`.
- **v5_4_0 sem FK para tenants** (`db-update.php:406-486`): apns, pacotes_mb, fornecedores, operadoras, tecnologias.
- **`portal_api_token`** unico mas em texto puro. Se banco vazar, todos tokens vao com.
- **`SyncController::execute` (122-269)** sem transacao. 1500+ round-trips para 500 placas. Falha no meio deixa estado misto.
- **`MigrationController::execute:404`** cria usuarios com senha fixa `Mudar@123` sem flag must_change_password.
- **`MigrationController::execute:375`** nao valida tipo nem tamanho dos dados antes do insert.

Pontos OK:
- `PDO::ATTR_EMULATE_PREPARES => false` em ambos `Database.php:33` e `db-update.php:515`.
- Charset utf8mb4 + collation utf8mb4_unicode_ci consistente.
- `position_history` indexado por `(tenant_id, vehicle_id, data_hora)`.

## 3. Integracao TrackMax/Traccar

A reescrita do v5.5.2 acertou o desenho (HttpClient unico, Factory cacheada, safeUpdateDeviceAttrs, datas UTC ISO8601). Pontos onde a execucao ainda nao terminou:

- **TLS verify default = false** (`HttpClient.php:132-146`). `HTTP_TLS_VERIFY_DEFAULT` nao esta no `.env`. Hoje confia em qualquer cert do Traccar, MITM possivel.
- **`VehicleController::deleteFromPlatform:242-290`** ignora a Factory. Constroi URL, faz session POST e cookie manualmente. Migracao incompleta.
- **`SyncController:286-368`** tambem nao usa Factory. Ultimo orgao fora do padrao.
- **`TraccarService::sendCommand`** registra `status='enviado'` independente de sucesso (`TrackingController.php:152-159`).
- **`safeUpdateDeviceAttrs` tem TOCTOU**. Aceitar a limitacao (Traccar nao tem optimistic lock), anotar como conhecido.
- **Versao acoplada a `api_plataforma`** em `TraccarClientFactory.php:75` via `str_contains(plataforma, 'v5')`. Se aparecer trackmax-v5, falha silencioso.
- Datas chegam OK via `HttpClient::utcIso8601` em `getPositionsInRange` e `last_positions`.
- `TenantIntegrationsController::test:255-270` documenta exceção justificada de nao usar Factory (testa linha sob teste, nao a ativa).
- Sem lock contra duplo-clique em sync — duas execucoes paralelas do mesmo tenant possiveis.

## Plano de remediacao priorizado (10 itens)

Ordem por impacto-vs-esforco:

1. Remover hardcode de senha em `config/database.php:12`. 1 linha, exigir env via exception.
2. Restringir `db-update.php` por header secreto + IP. 5 linhas no topo.
3. CORS allowlist explicita em `config/app.php` + dispatch dinamico em `index.php`.
4. Cifrar credenciais de integracao via `Core\Crypto`. Wrapper `maybeEncrypt`/`maybeDecrypt` no Crypto, aplicado em pontos de I/O.
5. Ativar `HTTP_TLS_VERIFY_DEFAULT=true` no `.env` de producao.
6. Rate limit em `ClientPortalController::authenticate`. 5 linhas.
7. Encurtar `jwt_refresh_ttl` para 48h. 1 linha.
8. Migrar `VehicleController::deleteFromPlatform` e `SyncController` para `TraccarClientFactory`.
9. Envolver `SyncController::execute` em transacao.
10. Hashear `portal_api_token` no banco (coluna nova `portal_api_token_hash`, busca por hash com fallback de transicao).

Itens 1, 2, 3, 6 sao curtos e fecham riscos materiais. Os 10 itens foram implementados na sessao 2026-05-07.
