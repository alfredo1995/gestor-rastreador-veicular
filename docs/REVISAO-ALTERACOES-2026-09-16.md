# Revisão das alterações de 16/09/2026

Escopo: webhook do bot (`bot.routes.ts`), eventos `INVOICE_*` do Asaas
(`webhooks.routes.ts`), testes associados, `scripts/backup-banco.sh`
(cópia externa cifrada), `.env.example`/RUNBOOK e as operações feitas em
produção no mesmo dia.

**Veredito:** pode ir para produção **depois** de corrigir o vazamento do token
no log (achado A1, em arquivo de outro dono) e sabendo que nenhuma empresa
consegue cadastrar o token pela tela (A2). Hoje a produção (commit `349b3ad`)
ainda roda o webhook do bot **aberto**: `POST https://painel.rastor.com.br/api/bot/webhook`
respondeu 200 sem autenticação nesta revisão. Nenhuma empresa tem o bot ligado
(`tenant_settings.bot_whatsapp_ativo=1`: 0 linhas), então o dano imediato é nulo,
mas a correção deve subir.

---

## Achados

| # | Sev. | Onde | Achado | Situação |
|---|------|------|--------|----------|
| A1 | **alta** | `backend-node/src/utils/logger.ts:19-33` (não é meu) | O token do webhook do bot vai **em claro** para o log. `redact` cobre `asaas-access-token` mas não `x-webhook-token` (o header "preferido"). O `?token=` aparece em `req.url` e `req.query.token` — `'*.token'` só casa um nível (`req.token`), não `req.query.token`. Evidência: linha real de produção mostra `"url":"/api/bot/webhook","query":{},"headers":{...}` serializados por requisição. O nginx do container (`log_format main` com `"$request"`) também grava a query. Bônus: `x-webhook-token` já era aceito pelo PayTrackMax e também vazava. | **Recomendação** ao dono do logger: acrescentar `'req.headers["x-webhook-token"]'` e `'req.query.token'` em `redact.paths`, e um serializer de `req` que troque `token=...` por `token=[REDACTED]` em `req.url`. No nginx, `access_log off` ou log sem `$args` em `location /api/bot/webhook/`. **Não dá para mitigar dentro do `bot.routes.ts`**: o `pino-http` serializa `req` quando cria o logger filho, antes da rota rodar. |
| A2 | **alta** (funcionalidade incompleta) | `frontend/src/pages/Integrations.jsx:139-155` (não é meu) | O formulário de WhatsApp grava só `api_key` (token do provedor). **Não existe campo para `api_secret`**, e `GET /bot/config` (`webhook_url`, `webhook_token_cadastrado`) não é consumido por nenhuma tela nem pelo app. Quem ligar o bot hoje fica com 401 permanente, a menos que cadastre o token por `POST /api/integrations` com `tipo: 'whatsapp'` e `api_secret`. Os comentários do `bot.routes.ts` diziam "a documentação da tela diz isso" e "cadastrado na tela de Integrações": era falso. | Comentários corrigidos (`bot.routes.ts:31-38`, `:354-355`). **Recomendação**: campo "Token do webhook" + exibição de `webhook_url` no cartão do WhatsApp. Impacto hoje: nenhum (0 empresas com bot ligado). |
| A3 | **alta** (operação) | produção: `/opt/rastor/.env`, `/root/.rastor-backup-chave`, VPS de backup | A cópia externa cifrada **não está funcionando** em produção, embora o RUNBOOK a descreva como ativa: o `.env` não tem nenhuma variável `BACKUP_*`; `/root/.rastor-backup-chave` não existe; `ssh rastor-backup` responde `Permission denied (publickey)` (a chave `rastor_backup_ed25519` ainda não foi autorizada no `rastorbkp@169.58.236.147`). O backup local segue normal (último: 15/09 22:15, pg 608K/81 tabelas + MariaDB). | **Recomendação**: autorizar a chave no destino, criar a frase-senha (chmod 600) **e guardá-la num cofre fora da VPS**, pôr `BACKUP_REMOTO_CIFRADO`/`BACKUP_CHAVE_ARQUIVO` no `.env`, rodar o script uma vez à mão e conferir o `.gpg` do outro lado. |
| B1 | média | `scripts/backup-banco.sh:224-233` | Quando o `gpg` cifrava mas a conferência (decifrar + `gzip -t`) falhava, o `.gpg` ficava no destino: não entrava em `CIFRADOS`, então o `rm -f "${CIFRADOS[@]}"` não o apagava, e a limpeza por idade só olha `*.sql.gz`. Ficaria para sempre, parecendo backup. **Reproduzido** no harness (versão anterior deixou `rastor-*.sql.gz.gpg` e `rastor-pg-*.sql.gz.gpg` no destino). | **Corrigido**: `rm -f "$dump.gpg"` no ramo de falha (`:231`) e `trap ... EXIT` removendo os `.gpg` do carimbo em qualquer saída, inclusive interrupção (`:210`). |
| B2 | média | `scripts/backup-banco.sh:194` | Arquivo de chave vazio passava pelo `-r` e virava "não foi possível cifrar" para cada dump, com mensagem enganosa. | **Corrigido**: exige `-s`; mensagem diz "ausente, vazio ou ilegível". |
| B3 | média | `scripts/backup-banco.sh:217-222` | Sem `--no-symkey-cache`, o `gpg-agent` de root guarda a frase-senha em memória depois do cron, e a conferência de "reabrir" podia usar o cache em vez do arquivo. | **Corrigido**: `--no-symkey-cache` nas duas chamadas (testado em GnuPG 2.4.4 da VPS). |
| B4 | baixa | `scripts/backup-banco.sh:201-205` | Permissão da frase-senha não era conferida. | **Corrigido**: aviso no log se não for 600/400 (não falha o backup). |
| B5 | baixa | `scripts/backup-banco.sh:236-238` | Nenhum dump do carimbo encontrado → contava falha sem dizer por quê. | **Corrigido**: mensagem explícita. |
| C1 | média | `bot.routes.ts:66` | `^\d+$` aceitava qualquer quantidade de dígitos; id acima de BIGINT estourava no banco → 500 em vez do 401 de "empresa inexistente" (e o 500 distinguia o caso). | **Corrigido**: `^\d{1,18}$`. Teste: "id de empresa gigante responde 401, nao 500". |
| C2 | baixa | `bot.routes.ts:242` (antes `:224-239`) | `number`/`message` com tipo não-string (ex.: `"number": 5511…` numérico) derrubavam `.replace`/`.trim` com 500. Pré-existente, agora só alcançável com token válido. | **Corrigido**: extração em `mensagemRecebida` aceita só string. Testes: número numérico → 200; formato Evolution/Baileys → enfileira. |
| C3 | baixa | `bot.routes.ts` (antes `:56-62`), `webhooks.routes.ts:274` | Terceira e quarta cópia de comparação em tempo constante: `core/crypto.ts` já exporta `constantTimeEquals`, idêntica. | **Corrigido**: os dois módulos usam `constantTimeEquals`. |
| C4 | baixa | `bot.routes.ts:356` | `webhook_url` montava `APP_URL` à mão; já existe `urlPublica()` em `core/url-publica.ts`. | **Corrigido**: usa `urlPublica`. |
| C5 | baixa | `bot.routes.ts` handler | O handler novo passou de 3 para 3 avisos de lint maiores (complexidade 28, 84 linhas, 36 statements). | **Corrigido**: autenticação em `empresaAutenticada`, extração em `mensagemRecebida`/`numeroDoRemetente`/`textoDaMensagem`. Avisos do arquivo: 9 no baseline → 6. |
| D1 | baixa | `webhooks.routes.ts:70` | `recusar(res, 'asaas-nfse', …)` registra "notificação de **pagamento** recusada" para evento de nota fiscal. | Só registro; o campo `provedor: 'asaas-nfse'` distingue. Não alterado. |
| D2 | baixa | `webhooks.routes.ts:381-403` + `services/fiscal/nfse-service.ts:646` | A nota é buscada duas vezes (uma para o tenant, outra em `aplicarEventoWebhook`). As duas usam `uniq_provider_nota (provider, provider_id)` — índice único presente no Prisma **e em produção** (`pg_indexes` conferido). Custo desprezível. | Aceito. |
| D3 | baixa | `bot.routes.ts:53-58` | Comparação em tempo constante vaza o **tamanho** do token (retorno antecipado). Padrão do projeto inteiro; o limite de 300/IP/min torna força bruta inviável para token com entropia. Não há regra de tamanho mínimo para o token cadastrado. | **Recomendação**: exigir ≥ 24 caracteres ao gravar `api_secret` do WhatsApp (módulo `integrations`, não é meu). |
| D4 | info | `deploy/vps/run-seeds.sh:17` | Único arquivo que ainda cita `docker/mariadb/seeds` (pasta movida para `backups/orfaos-2026-09-16/`). É o fluxo MariaDB legado, fora de cron e compose; os seeds não estavam no git. | Sem ação necessária; se o script for rodado dará "pasta não encontrada". |

### Conferido e sem problema

- **Consumidores do endereço antigo** (`/api/bot/webhook`): nenhum em `frontend/src`, `mobile/src` ou `site/`. O PHP legado (`trackmax.com.br/sistemas/rastor/rastor_v1/api/bot/webhook`) responde 404 — não está no ar. Só docs antigos (`docs/03`, `docs/05`, `docs/01`) e o `CLAUDE.md` citam a rota antiga (donos de docs).
- **Formato de `GET /bot/config`**: só acrescenta campos; ninguém consome. Token nunca volta na resposta (teste novo).
- **Asaas `INVOICE_*`**: a credencial de NFS-e é a mesma integração `asaas` (`services/billing/asaas-gateway.ts:50`), então o token do pagamento vale para a nota. Tenant sai do banco, não do corpo. `WEBHOOK_PAGAMENTO_SEM_TOKEN` continua valendo para os dois ramos. Produção: 0 integrações `asaas` ativas e 0 notas `asaas` → nenhuma empresa passa a levar 401.
- **Rate limit**: `botPublicRouter.use('/bot/webhook', …)` cobre também `/bot/webhook/:tenantId`.
- **Migrações**: nenhuma mudança de schema foi necessária; índice único de `fiscal_notes` já existe em produção.
- **`APP_URL`**: obrigatório no `env.ts` (validado como URL); em produção `https://painel.rastor.com.br`.
- **Trilha de auditoria** grava o caminho **sem** query string (`trilha-de-auditoria.ts:127`); Sentry com `sendDefaultPii: false` e sem headers.
- **`backup-banco.sh` sob `set -euo pipefail`**: `rm -f "${CIFRADOS[@]}"` com array vazio é seguro em bash ≥ 4.4 (VPS: 5.2.21); glob sem casamento protegido por `[ -f ]`; `gpg -d | gzip -t` falha a condição com `pipefail`; no cron `HOME=/root`, então o gpg usa `/root/.gnupg` (já existe, 700). Os `.gpg` saem 644 — são cifrados e apagados localmente após o envio.

---

## Testes

Rodados em containers isolados na VPS (`postgres:16` em `tmpfs`, rede própria),
`db:schema` + `db:migrar` + `db:semear` + `db:semear:demo`, depois `tsc`, `lint`,
`vitest run`. Baseline = `git archive alfredo/main`. A árvore "atual" é a cópia
da working tree **com as edições em andamento dos outros agentes**.

| | Baseline (`349b3ad`) | Atual |
|---|---|---|
| `tsc --noEmit` | 0 erros | **1 erro** — `src/modules/sellers/sellers.controller.ts(45,63)`: `somenteDoUsuario` não existe em `ListParams` (edição em andamento de outro agente) |
| `lint` (`--max-warnings=203`) | 203 avisos, ok | **204, falha** — +1 `service-orders.controller.ts` (`recusarCamposDaGestao` sem uso), +2 `services/destino-permitido.ts` (complexidade); arquivos desta revisão: −3 |
| Arquivos de teste | 9 falharam / 177 passaram (186) | 11 falharam / 176 passaram (187) |
| Testes | 8 falharam / 2079 passaram (2087) | 10 falharam / 2101 passaram (2111) |

**Falhas nos dois (ambientais — a cópia não leva `.htaccess`, `docs/`, `mobile/`, CRLF do host etc.):**
`config/dicionario-de-dados`, `config/fim-de-linha-do-host`,
`config/portabilidade` › manifesto de deltas (`2026-09-16-empresa-62-e-sandbox.sql` fora do `.manifesto`),
`config/waf-historico` (2), `modules/fluxo-de-ponta-a-ponta` (etapa 6, etapa 7-8 e a suíte),
`modules/rotas-com-tela` › A, `service-orders/assinatura-do-app`,
`service-orders/service-orders.campo`, `tenants/tenants.module` (2, falta pacote `nfe` no catálogo semeado).

**Só no atual — nenhuma nos arquivos desta revisão:**
- `config/nome-de-cliente-por-empresa.test.ts` › "a dívida declarada mudou" — `agenda/agenda.routes.ts` fechou 3 junções e a lista `AINDA_ABERTO` não foi atualizada (edição de outro agente).
- `modules/geofences/geofences.espelho.test.ts` › "o detalhe separa…" — `GET /api/geofences/:id` respondeu 500 (arquivos `geofences.*` modificados por outro agente).

**Arquivos desta revisão, após as correções (reexecução dirigida no mesmo banco):**
`bot/bot.webhook.test.ts` 19/19, `webhooks/webhooks.autenticacao.test.ts` 23/23,
`webhooks/webhook-de-gateway.test.ts` 7/7, `seguranca.rotas-publicas.test.ts` 15/15 —
**64/64**. Lint dos dois módulos: 0 erros.

Testes acrescentados nesta revisão:
- `bot.webhook.test.ts`: id gigante → 401; id não numérico → 401; `?token=` repetido → 401 sem enfileirar; integração inativa → 401; payload sem número/mensagem → 200 sem enfileirar; `number` numérico → 200; formato Evolution/Baileys → enfileira; token gravado cifrado (`ENC:`) confere; `GET /bot/config` devolve `webhook_url`/`webhook_token_cadastrado` e nunca o token.
- `webhooks.autenticacao.test.ts`: `INVOICE_*` sem objeto `invoice` → 200; token certo via `x-webhook-token` aplica o evento na nota.

**`backup-banco.sh`** — harness isolado na VPS (docker falso, `HOME` próprio para o gpg,
destino remoto = pasta local), versão anterior × corrigida:

| Cenário | Anterior | Corrigida |
|---|---|---|
| sucesso | exit 0, 2 `.gpg` enviados e decifráveis | igual |
| chave vazia | exit 1, "não foi possível cifrar" ×2 | exit 1, "ausente, vazio ou ilegível" |
| chave 644 | exit 0, silencioso | exit 0 + AVISO |
| `scp` falha | exit 1, nada sobra | igual |
| decifrar falha | exit 1, **2 `.gpg` sobram no destino** | exit 1, nada sobra |
| `BACKUP_REMOTO` antigo | exit 1 | igual |

---

## Produção (somente leitura)

- Containers `rastor-api` (healthy), `rastor-pg` (healthy), `rastor-db` (healthy), `rastor-web` no ar.
- `/api/health` 200 local e público; `codigo.commit = 349b3ad`, `db.ok = true`, 50 deltas, último `2026-09-16-empresa-62-e-sandbox.sql`.
- Cron (`/etc/cron.d/rastor`) chama `bash scripts/backup-banco.sh`, `bash scripts/testar-restauracao.sh` e `bash scripts/vigia.sh` — rodam por `bash`, não dependem do bit `+x`. `backup-banco.sh` e `vigia.sh` estão `rwxrwxr-x`. Vigia registrando `ok` a cada 5 min; último backup ok.
- Órfãos: 23 arquivos em `/opt/rastor/backups/orfaos-2026-09-16/`. Nada em `docker-compose.yml`, Dockerfiles, `docker/`, `scripts/`, `frontend/src` ou crons os referencia; o `rastor-db` monta só `docker/mariadb/init` (que continua lá). Única menção: `deploy/vps/run-seeds.sh` (D4).
- `/root/.ssh/config` com `Host rastor-backup` e chave `rastor_backup_ed25519` (600) — mas a chave ainda não entra no destino (A3).
- Banco: 1 integração `whatsapp` (sem `api_secret`), 0 empresas com bot ligado, 0 integrações `asaas`, 0 notas `asaas`, 0 mensagens recebidas pelo bot em 30 dias. Índice `uniq_provider_nota` presente.
- Containers, rede e diretórios temporários desta revisão (`rv-review-*`, `/tmp/rv-review*`) removidos ao final.
