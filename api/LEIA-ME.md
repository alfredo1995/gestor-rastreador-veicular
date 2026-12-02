# Este código NÃO está em produção

Backend PHP original do RASTOR. **Nada aqui roda.** O sistema em produção é o
`backend-node/`, servido em https://painel.rastor.com.br.

Verificado em 21/08/2026:

| Evidência | Resultado |
|---|---|
| `trackmax.com.br/sistemas/rastor/rastor_v1/index.php` | **HTTP 404** |
| Commits nesta pasta em toda a história do repositório | **1** de código (`57a2047`, a cópia inicial) — o outro, `bc6a777`, é o que criou este arquivo |
| Referências executáveis a `api/` no Node ou no frontend | **nenhuma** |

Reconferido no código em 16/09/2026: continua valendo. `docker-compose.yml` não
tem serviço PHP, e o nginx do container nega `*.php` com 404
(`docker/nginx/conf.d/rastor.conf`, `location ~ \.(php|phtml|...)`).

> **Dois arquivos daqui são perigosos se algum dia forem servidos por um PHP:**
> `api/debug.php` tem um token de acesso escrito no fonte e emite JWT de admin;
> `api/encrypt-tool.php` expõe a decifragem dos valores `ENC:` do `.env`. Hoje
> são inertes só porque nada executa PHP. Não copie esta pasta para um host com PHP.

Se você chegou aqui por uma busca e achou que encontrou o código do sistema:
não é este. Procure o mesmo assunto em `backend-node/src/`.

## Então por que continua no repositório?

Porque ele é a **especificação executável** de formatos que os dados de
produção ainda usam. Três lugares do Node citam este código como fonte da
verdade de **formato**:

```
backend-node/src/core/crypto.ts:4   Compativel bit-a-bit com api/core/Crypto.php (AES-256-CBC)
backend-node/src/core/jwt.ts:6      JWT HS256 com payload identico a api/core/JWT.php
backend-node/src/modules/dashboard/dashboard.service.ts:5   paridade com DashboardController.php
```

Outros comentários citam o PHP só como origem histórica, sem exigir paridade
(conferido em 16/09/2026): `services/http-client.ts:8`,
`services/whatsapp/whatsapp-service.ts:13`, `services/billing/asaas-service.ts:8`
e os três middlewares `auth.ts`, `tenant.ts`, `profile.ts`.

Isso não é nostalgia. Em 21/08/2026 ainda havia **dado cifrado em produção com
o esquema definido aqui** — credencial de plataforma gravada com o prefixo
`ENC:` em `tenants`. Quem mexer em `crypto.ts` sem esta referência não tem como
conferir se continua conseguindo decifrar o que já está gravado, e a falha
apareceria como "credencial inválida" muito depois, sem ligação óbvia com a
mudança.

## Quando dá para apagar

Quando as três condições valerem ao mesmo tempo:

1. Nenhum valor com prefixo `ENC:` restar no banco nem no `.env` da VPS:

   ```sql
   SELECT COUNT(*) FROM tenants
   WHERE COALESCE(api_senha,'')  LIKE 'ENC:%'
      OR COALESCE(api_token,'')  LIKE 'ENC:%';
   ```

2. Nenhum comentário no Node citar `api/` como referência de compatibilidade
   (hoje: `crypto.ts`, `jwt.ts`, `dashboard.service.ts`).

3. O histórico ficar alcançável — ele fica: `git show 57a2047:api/core/Crypto.php`
   funciona para sempre, mesmo depois de a pasta sair.

Até lá, apagar troca uma incômoda pasta antiga por um risco silencioso de
perder acesso a dado cifrado. Não compensa.
