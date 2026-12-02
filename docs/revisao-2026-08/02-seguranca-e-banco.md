# Revisão: Segurança e Banco de Dados

> Feita em 19/08/2026 sobre o commit `28c3e37d9feb6eb3886f21b4a5b7f47c66d8921c`. Nenhum segredo real aparece neste documento.
> Escopo: `backend-node/` (backend em produção), `frontend/`, `mobile/`, `prisma/`, `docker/`, `deploy/`. Análise estática — nada foi executado contra produção.
>
> **Nota de andamento:** durante a revisão o repositório avançou para `01a321de1a24bce2874ca5803141464041706ba4` ("security(painel): remove fonte PHP servida em texto puro no docroot"), que **já corrigiu o problema #10** — `public/debug.php`, `public/index.php` e `public/test.php` foram apagados e `docker/nginx/conf.d/rastor.conf:58-61` passou a negar `.php|.phtml|.phar|.asp|.jsp|.cgi|.pl|.py|.rb`. O #10 fica registrado como histórico. Nenhum outro achado deste documento foi afetado pelos dois commits novos. As linhas de `rastor.conf` citadas abaixo são as do arquivo atual.

> **Estado em 16/09/2026** — o relatório abaixo é o retrato de 19/08 e não foi reescrito.
> Reconferido no código:
>
> - **Resolvidos:** #1 (`deploy.sh` não regrava senha; `seed-base.mjs` recusa rodar em
>   produção sem `SEED_*_SENHA` forte); #2 (`device-models.service.ts` `update`/`remove`
>   exigem registro próprio); #3 (`vehicle-assembly.service.ts` busca veículo, rastreador e
>   chip com `tenant_id`); #4 (`core/ip-do-cliente.ts` + `trust proxy 2`); #5 e #9
>   (`services/destino-permitido.ts`, `HTTP_PERMITIR_REDE_INTERNA=false`); #6 (logo só
>   PNG/JPEG com conferência de bytes + CSP em `docker/nginx/conf.d/snippets/seguranca.conf`);
>   #7 (senha aleatória no importador e `must_change_password` lido em `auth.service.ts`);
>   #8 (Mercado Pago e PayTrackMax conferem token; `WEBHOOK_PAGAMENTO_SEM_TOKEN` padrão
>   `false`; desde 16/09 os eventos Asaas `INVOICE_*` também exigem o token); #11 (vínculo
>   de `user_id` filtrado por empresa); #13 (redação de cabeçalhos e campos em
>   `utils/logger.ts`); #14 (`SAFE_SELECT`); #17 (deltas com `migrar.mjs` e sem
>   `--accept-data-loss`); #19 (`idx_invoices_provider`); #20 (compose exige as senhas);
>   #22 (health devolve só "banco inacessivel"); #25 (`.env.*`, `*.pem`, `*.key`, `*.p12`,
>   `*.pfx` no `.gitignore`); #26 (`area_plataforma` no schema PostgreSQL); #27 (CSP);
>   #29 (`trilha_de_auditoria`).
> - **Provável resolvido, não reexercitado:** #12 (`core/vinculos.ts` e
>   `seguranca.vinculo-cruzado.test.ts` existem).
> - **Parciais:** #15 (`POST /notifications` exige admin; `GET /dashboard` e
>   `GET /notifications` seguem sem `requireProfile`); #18 (4 `@relation` no schema; as
>   FKs vêm de `prisma/sql/repetiveis/03-*` e `04-*`).
> - **Ainda abertos:** #21 (portal = token da empresa + CPF); #23 (rate limit fail-open);
>   #24 (`maybeEncrypt` devolve texto puro se a cifragem falhar; CBC sem autenticação);
>   #28 (sem revogação de `jti`; refresh desliza a janela de 48h); #30 (`geofence_vehicles`
>   sem `tenant_id`, coluna `tenants.portal_api_token` ainda existe).
> - **Não verificado:** #16 (`Contracts.jsx` ainda monta a janela de impressão com
>   `document.write` e interpolação; o escape não foi confirmado).
> - **Novo, fora deste relatório:** até 16/09 `POST /api/bot/webhook` não tinha autenticação;
>   hoje responde 410 e o webhook por empresa exige token (`bot.routes.ts`).

---

## Resumo executivo

O sistema tem uma base de segurança melhor do que a média: JWT com perfil recarregado do banco, rate limit no login, escopo de tenant aplicado com disciplina em quase todo módulo, quatro suítes de teste de segurança reais com dois tenants, uploads com nome gerado pelo servidor e download de anexo com checagem de empresa. Nada disso precisa ser mexido.

Mas **não é seguro colocar cliente real hoje**, por três motivos que se resolvem em horas:

1. `deploy/vps/deploy.sh:66-69` **reescreve a senha do `super_admin` e do `admin` para valores que estão no repositório**, a cada deploy. Quem lê o repositório entra como super_admin e vê todas as empresas. É o achado que sozinho reprova o lançamento.
2. O rate limit de login lê o **primeiro** valor de `X-Forwarded-For`, que o atacante controla — o freio de força bruta por IP é contornável trocando um header.
3. Dois módulos (`device-models`, `vehicle-assembly`) **quebram o isolamento entre empresas**: dá para alterar e apagar registro de outro tenant, e trazer placa, IMEI, ICCID e nome de cliente da concorrência para dentro da própria tela.

Além disso há SSRF na tela de migração, XSS armazenado via upload de SVG, e credenciais de integração devolvidas em texto puro pela API quando são anteriores à cifragem.

No banco, o problema estrutural é o deploy: `prisma db push --accept-data-loss` é o mecanismo real, os arquivos de `prisma/sql/` **não são aplicados por nada**, e o `schema.prisma` declara apenas 2 chaves estrangeiras em 65 tabelas. Integridade e unicidade (placa, IMEI, ICCID, CPF) dependem só da aplicação, com padrão `findFirst`→`create` que não resiste a concorrência.

---

## 1. Isolamento multi-tenant

### Como o projeto faz (e faz bem)

O tenant efetivo **nunca vem do token**: `middleware/auth.ts:24-38` recarrega o usuário do banco e usa `user.tenant_id` (`auth.ts:48`). Um JWT com `tenant_id` forjado é ignorado — coberto por teste (`seguranca.multitenant.test.ts:133-153`).

Não existe helper global de escopo. O padrão é um `tid(req)` local por módulo (~40 cópias, ex. `chips/chips.routes.ts:45`, `payouts/payouts.routes.ts:57`) mais o idioma **checar-antes-de-escrever**: `findFirst({ where: { id, tenant_id } })` → `notFound` → `update({ where: { id } })`. Onde há camada de serviço, o equivalente é `findOrFail(id, tenantId)` (`clients.service.ts:288`, `vehicles.service.ts:195`, `devices.service.ts:244`, `invoices.service.ts:119`, `users.service.ts:47`).

Esse padrão está aplicado corretamente em: clients, vehicles, devices, chips, invoices, expenses, service-orders, plans, users, sellers (o registro em si), installers (idem), installation-points, geofences, contracts, support-tickets (o ticket em si), notifications (a notificação em si), leads, dunning, agenda, payouts, referrals, fornecedores, operadoras, apns, pacotes-mb, tecnologias, integrations, fiscal, tracking, sms, billing.

### Onde quebra

**Q1 — `device-models`: CRUD por id sem tenant nenhum.** `device-models.service.ts:394-397`:

```ts
export async function findOrFail(id: number) {
  const m = await prisma.device_models.findUnique({ where: { id: BigInt(id) } })
```

`update` (`:450`, `:458`) e `remove` (`:461-467`) chamam esse `findOrFail(id)` sem tenant e depois operam por id puro. O controller confirma: `device-models.controller.ts:78`, `:94`, `:101` passam só `Number(req.params.id)`. Que a coluna É de isolamento está provado no mesmo arquivo: `device-models.service.ts:30-34` define `escopo = OR[{tenant_id}, {tenant_id: null}]` para a listagem. É o único módulo tenant-scoped em que o controller não repassa o tenant.

**Q2 — `vehicle-assembly`: FKs do corpo nunca validados.** `vehicle-assembly.service.ts:95-98` aceita `vehicle_id`, `device_id`, `chip_id` do corpo. As únicas checagens anteriores (`:101-113`) perguntam se há montagem ativa **no próprio tenant** — o id alheio passa. Depois grava por id puro:

```ts
await tx.devices.update({ where: { id: deviceId }, data: { status: 'instalado', … } })   // :128-131
await tx.chips.update({ where: { id: chipId }, data: { status: 'em_uso', … } })          // :133-136
```

E o `SELECT` de retorno (`:141-152`) junta `vehicles`, `devices`, `chips` e `clients` **sem filtro de tenant nas tabelas juntadas**, devolvendo placa, marca, IMEI, ICCID, número do chip, operadora e nome do cliente da vítima. A listagem repete o mesmo JOIN (`:24-27`, `:40-43`).

Que é esquecimento e não decisão: o módulo irmão faz exatamente a validação que falta — `chips/chips.vinculo.ts:84-93` busca chips e devices com `tenant_id` e lança `notFound('… nao encontrado nesta empresa.')` em `:108-109`.

**Q3 — FK alheio no corpo + JOIN sem tenant (classe inteira).** Quatro módulos aceitam um id de outra tabela vindo do cliente, gravam sem validar, e depois resolvem esse id sem tenant:

| Módulo | Grava sem validar | Resolve sem tenant | Vaza |
|---|---|---|---|
| `sellers` | `sellers.service.ts:127`, `:133-137` (`user_id` em `FILLABLE`, `:6`) | `sellers.service.ts:70-73` `users.findUnique({ where: { id: seller.user_id } })` | `nome` e `email` de qualquer usuário, inclusive super_admin |
| `installers` | `installers.service.ts` (`user_id` em `FILLABLE`, `:6`) | `installers.service.ts:55-58` | idem |
| `support-tickets` | `:84` (`client_id`), `:137` (`user_id`) | JOIN em `:57-58` e `:64-66` | `client_nome` e `user_nome` alheios |
| `notifications` | `:77` (`client_id`) | JOIN em `:56-58` | `client_nome` alheio |
| `apns` / `pacotes-mb` | `apns:53,89` · `pacotes-mb:53,89` (`operadora_id`) | JOIN em `apns:35-37` · `pacotes-mb:34-36` | `operadora_nome` alheio |
| `devices.assign` | `devices.service.ts:289` (`chip_id`) — o `vehicle_id` logo acima **é** validado (`:272-275`) | — | cria vínculo com chip de outro tenant |

**Q4 — `geofence_vehicles` não tem `tenant_id`** (`prisma/schema.prisma:1156`). O isolamento dessa tabela existe só no código (`geofences.routes.ts:160-171`). É a única tabela de dado de empresa sem a coluna de isolamento.

### Bypass de super_admin — intencional e fechado

`middleware/tenant.ts:10` deixa super_admin passar com `tenantId = null`, mas todo `tid(req)` devolve 403 nesse caso (`chips.routes.ts:46`, `users.controller.ts:36`, `clients.controller.ts:77`). Não há rota de tenant onde super_admin caia num caminho sem filtro.

Os únicos handlers que aceitam `tenant_id` do corpo são `bulk-import.routes.ts:52` e `fiscal-admin.routes.ts:35`, ambos atrás de `requireProfile('super_admin')`. **Nenhuma ocorrência** de `req.body.tenant_id`/`req.query.tenant_id` em rota de tenant.

`nps.routes.ts:102,161` e `referrals.routes.ts:123,187,221,249,266` usam `BigInt(req.auth?.tenantId ?? 0)` — falha fechada (tenant 0 não existe), mas é o único ponto onde o padrão `tid()` não foi seguido.

---

## 2. IDOR e controle de acesso

Mapeamento completo dos 52 arquivos de rota, 314 rotas, contra `app.ts:104-163`.

### O bug histórico está corrigido

`CLAUDE.md` (v6.2.0) documenta o `Router.use(mw)` sem path que capturava `/api/*` inteiro. **Nenhum `*.routes.ts` usa `.use(` sem string de path como primeiro argumento** hoje. Confrontando as 314 rotas contra os prefixos guardados de cada router, nenhuma rota cai fora do seu `router.use('/prefixo', …)`. Coberto por teste (`seguranca.rotas-publicas.test.ts:133-165`).

Nuance boa: `tenants.routes.ts:9` monta `use('/admin', requireAuth, requireProfile('super_admin'))` e é o primeiro router do `app.ts:114` — o gate `super_admin` vale para todo `/api/admin/*` antes de chegar em platform-plans, bulk-import e fiscal-admin. Reforça, não enfraquece.

### Rotas sensíveis sem `requireProfile`

`notifications` é **o único router autenticado do sistema sem nenhum `requireProfile`** (`notifications.routes.ts:11`). Qualquer perfil do tenant — instalador, vendedor, suporte — pode:
- `GET /notifications` (`:44`) — lê destinatário e nome de cliente;
- `POST /notifications` (`:70`) — cria registro;
- `POST /notifications/:id/read` (`:92`).

`dashboard.routes.ts:9` tem `requireAuth` + `requireTenant` mas **não tem `requireProfile`**: um instalador ou suporte lê MRR, receita do mês e inadimplentes do tenant (`dashboard.service.ts:69`, `:76`, `:107`).

Todos os outros routers sem perfil no prefixo (`clients`, `sellers`, `service-orders`, `tracking`, `reports`, `plates`) aplicam `requireProfile` rota a rota, sem falha.

### Rotas públicas (16)

| arquivo:linha | rota | freio |
|---|---|---|
| `health.routes.ts:7` | `GET /api/health` | nenhum — devolve `db.error` cru (ver §7) |
| `health.routes.ts:28` | `GET /api/` | nenhum — expõe `process.version` |
| `auth.routes.ts:8` | `POST /api/auth/login` | 5/IP/5min + 10/e-mail/15min (`auth.controller.ts:33-38`) |
| `auth.routes.ts:12` | `POST /api/auth/refresh` | **nenhum** |
| `contracts.routes.ts:20,69` | `GET/POST /api/contracts/sign/:token` | 30/IP/5min (`:18`) |
| `nps.routes.ts:24,74` | `GET/POST /api/portal/nps/:token` | 30/IP/5min (`:21`) |
| `referrals.routes.ts:28,64` | `GET/POST /api/portal/indique/:code` | 20/IP/5min (`:26`) |
| `bot.routes.ts:139` | `POST /api/bot/webhook` | 300/IP/60s (`:15`) |
| `webhooks.routes.ts:60` | `POST /api/webhooks/payments` | **nenhum** — e move dinheiro |
| `client-portal.routes.ts:70,112,147,210,273,303` | `/api/portal/*` | 60/IP/5min + 200/token/5min (`:27`, `:38`) |

`public-rate-limit.ts:8-15` lista quatro rotas públicas e **omite `/webhooks/payments`** — a única que altera estado financeiro.

---

## 3. Autenticação e sessão

### O que está certo

- **JWT HS256 com `algorithms: ['HS256']` explícito** no verify (`core/jwt.ts:46`) — `alg: none` e confusão de algoritmo estão fechados. `jose` como biblioteca.
- **O perfil vem do banco, não do token.** `middleware/auth.ts:24-38` recarrega o usuário e exige `status: 'ativo'`. Um token de usuário desativado morre no request seguinte.
- **bcrypt cost 12** (`users.service.ts:79`, `:127`), com normalização `$2y$`→`$2b$` para compatibilidade com o PHP (`auth.service.ts:39-41`).
- **Rate limit no login cobre IP e e-mail** (`auth.controller.ts:24-38`), e login válido zera os contadores (`:44-47`).
- Mensagem genérica de credencial inválida (`auth.service.ts:50`, `:53`) — sem enumeração de e-mail.
- `env.ts` **falha duro no boot** sem `APP_KEY`/`JWT_SECRET`/`DATABASE_URL` (`:10-13`, `:33`, `:139-143`). Nenhum fallback inseguro.

### Onde quebra

**A1 — O IP do rate limit é escolhido pelo atacante.** Os três pontos que medem IP fazem a mesma coisa:

```
auth.controller.ts:30        req.headers['x-forwarded-for']?.toString().split(',')[0] ?? req.ip
public-rate-limit.ts:44      idem
client-portal.routes.ts:26   idem
```

O nginx do container monta `X-Forwarded-For: $proxy_add_x_forwarded_for` (`docker/nginx/conf.d/rastor.conf:69`), ou seja **anexa** o IP real ao que o cliente mandou. `split(',')[0]` pega justamente o valor do cliente. Um `X-Forwarded-For: 1.2.3.4` aleatório por tentativa zera o limite por IP. `app.set('trust proxy', 1)` (`app.ts:70`) existe mas `req.ip` **não é usado**.

O limite por e-mail (10/15min) continua valendo, então não há força bruta ilimitada contra uma conta específica — mas há varredura distribuída de e-mails e 10 tentativas por conta por janela, sem custo. O mesmo header envenena o log de `acesso_negado` (`middleware/error.ts:16`), que é a única trilha de detecção.

**A2 — Rate limit é fail-open.** `core/security.ts:66-69`: se o banco falhar, `rateLimit` devolve `true`. Decisão consciente e documentada, mas significa que uma indisponibilidade do banco derruba o freio de login junto.

**A3 — Não existe revogação nem logout de verdade.** `auth.controller.ts:84-87` só devolve 200. O `jti` é gerado (`jwt.ts:40`) e nunca guardado. Um token vazado vale até expirar (`JWT_TTL_MINUTES`, default 60) e pode ser renovado por até `JWT_REFRESH_TTL_MINUTES` (default 2880 = 48h) sem passar por `requireAuth`, porque `POST /auth/refresh` não usa o middleware (`auth.routes.ts:12`) — `jwt.ts:57-78` só confere assinatura e janela, sem consultar o banco. Mitigação real: o token renovado só serve através de `requireAuth`, que relê o usuário. Efeito prático: desativar um usuário funciona; **invalidar um token roubado antes de expirar, não**.

**A4 — Não existe recuperação de senha nem troca de senha pelo próprio usuário.** Confirmado: zero ocorrências de `change-password`/`reset-password`/`forgot` em `backend-node/src` e `frontend/src`. O único caminho é `PUT /users/:id` com `senha` (`users.service.ts:127`), restrito a `requireProfile('admin')` (`users.routes.ts:9`).

Consequências operacionais: (a) `financeiro`, `vendedor`, `instalador`, `suporte` **não conseguem trocar a própria senha** — nunca; (b) toda redefinição passa pelo admin, que **fica sabendo a senha nova** (não há fluxo de senha temporária); (c) o `super_admin` não tem quem redefina a senha dele — só SQL direto no banco; (d) suporte por telefone vira o canal de reset, que é exatamente o vetor de engenharia social.

**A5 — Usuários importados nascem com senha pública.** `migration.routes.ts:327-328` cria todo usuário importado com um `bcrypt.hash(<literal fixo no código>, 12)` — a mesma senha para todos, escrita em texto no arquivo. O campo `must_change_password = 1` é gravado (`:370`) mas **nenhum código lê essa coluna** — grep em `src/` retorna apenas essa escrita. Login funciona normalmente com a senha do repositório.

---

## 4. Injeção (SQL, XSS, SSRF)

### SQL — essencialmente fechado

114 usos de `$queryRaw`/`$executeRaw`. Todos são **template tags**, que o Prisma converte em parâmetros vinculados. Não há um único `Prisma.raw` no código (`config/database.ts:28` inclusive documenta que `raw` deve vir do cliente ativo). Não há `ORDER BY` dinâmico vindo do usuário. Os `LIMIT ${…} OFFSET ${…}` (12 ocorrências) recebem inteiros validados por Zod e viram parâmetros.

Os três `$executeRawUnsafe` foram lidos linha a linha:

- `bulk-import.routes.ts:92-108` — **a whitelist protege de verdade**. A tabela vem de `ENTITIES` (`:33`), as colunas de `ALLOWED_FIELDS` (`:58-67`) filtradas por `allowed.includes(k)` (`:72`), e os valores são `?` vinculados (`:94`, `:98`, `:105`, `:107`). Uma coluna fora da lista simplesmente não entra no objeto.
- `migration.routes.ts:377-382` — mesma construção, tabela e colunas de `DEFAULT_MAPPING` (`:92-118`), valores vinculados.
- `sync.posicao.ts:110-124` — `INSERT … ON DUPLICATE KEY UPDATE` em bloco, placeholders gerados por contagem (`:104`) e parâmetros separados.

### XSS

**Zero `dangerouslySetInnerHTML`, zero `eval`, zero `new Function`, zero `innerHTML =`** em `frontend/src` e `mobile/src`. Duas exposições reais mesmo assim:

**X1 — Upload de SVG servido na mesma origem.** `settings.routes.ts:28` aceita `'image/svg+xml'`, e o filtro confia só no `file.mimetype` declarado pelo cliente (`:36`) — sem magic bytes, sem sanitização. O arquivo é gravado (`:145`) num volume que o nginx serve **na mesma origem da SPA**: `docker/nginx/conf.d/rastor.conf:100-106` (`location /uploads/` → `alias`), sem `Content-Disposition`, e **sem CSP** (o bloco de headers em `rastor.conf:25-29` não tem `Content-Security-Policy`; `helmet` também está com `contentSecurityPolicy: false` em `app.ts:73`).

Ataque: admin de qualquer tenant sobe um `.svg` com `<script>`; qualquer pessoa que **navegue** para `https://painel.rastor.com.br/uploads/logos/<arquivo>.svg` executa o script na origem do painel e lê `localStorage.rastor_token` (`frontend/src/contexts/AuthContext.jsx:28`). Renderizado via `<img>` (`Sidebar.jsx:320`, `Topbar.jsx:31`) o SVG **não** executa — o vetor exige navegação direta à URL.

**X2 — `document.write` sem escape com template de contrato.** `frontend/src/pages/Contracts.jsx:309` e `:351` abrem `window.open('', '_blank')` (que herda a origem) e escrevem `${nome}` e o corpo do template linha a linha (`:320`, `:366`). `renderPreview()` (`:248-252`) só troca placeholders, sem escapar HTML. Quem grava o template e quem imprime podem ser usuários diferentes do mesmo tenant.

**Onde o JWT mora:** `localStorage` no web (`AuthContext.jsx:11,28,41`; `services/api.js:10,22`) e `AsyncStorage` sem criptografia no mobile (`mobile/src/services/storage.ts:7,14`) — não usa `expo-secure-store`. Qualquer XSS na origem lê o token direto.

### SSRF

**`services/http-client.ts` não valida o destino de forma alguma** (arquivo inteiro, 167 linhas): sem checagem de esquema, sem bloqueio de loopback / RFC1918 / link-local / `169.254.169.254`, sem resolução prévia de DNS. O ponto bom: `undici` não segue redirect (`maxRedirections` fica no default 0, `:92-99`), e há timeouts (`:42`, `:96-97`). O ponto ruim: **corpo e mensagem de erro voltam para quem chamou** (`:101-113`, `:128-135`), então o SSRF não é cego.

**S1 — URL vinda do request (`/api/migration/*`), perfil `admin` de qualquer tenant** (`migration.routes.ts:12`). O `testConnSchema` (`:202-210`) aceita `url` e `port` como string livre; `buildBaseUrl` (`:126-137`) normaliza sem restringir host.

O caminho mais direto: a plataforma `traccar_v6` tem `auth_type: 'session_or_token'` (`:70`), e `authenticate` (`:149-151`) **devolve sucesso sem fazer chamada nenhuma** quando um `token` qualquer é enviado. Então:

```
POST /api/migration/read-tables
{ "platform": "traccar_v6", "token": "x", "url": "http://127.0.0.1", "port": "9200" }
```

faz o servidor requisitar `http://127.0.0.1:9200/api/devices` (e mais 4 caminhos fixos) e devolve **o corpo completo** em `tables[].data` (`:252-259`) quando a resposta é um array JSON. Com corpo não-array, `POST /api/migration/test-connection` (`:222-227`) ainda devolve `'Erro de conexao: ' + …` ou o `http_code` — oráculo suficiente para varrer host e porta da rede interna (`mariadb`, `web` e o próprio `api` estão na bridge `rastor`, `docker-compose.yml:138-139`).

**S2 — URL vinda do banco, gravável por admin de tenant.** `integrations.routes.ts:19` põe `url` em `ALLOWED` e o schema (`:47`) é `z.string()` sem validação. Consumida por WhatsApp (`whatsapp-service.ts:27,32,37,42`), Traccar (`traccar-service.ts:57`), SMS (`sms-service.ts:167,190,212,223,240`), Asaas (`asaas-service.ts:108,126`) e CaptureServices (`captureservices-client.ts:160,163`). `POST /integrations/:id/test` devolve mensagem derivada da resposta (`:225-228`, `:239-242`, `:266-268`). Agravante: `whatsapp-service.ts:17-23` anexa `Authorization: Bearer <api_key do tenant>` — o admin faz o servidor **entregar a própria credencial** ao host que ele escolheu.

**TLS:** verificado por padrão (`env.ts:42-45`, `docker-compose.yml:103`, `http-client.ts:56`). Desligável em 3 lugares: env global, `options.verify_tls` por chamada, e `tenants.api_verify_tls` por tenant (`tenants.service.ts:229-234`, aplicado em `traccar-client-factory.ts:63-64`) — este último só por `super_admin`.

Sem SSRF em `plates`: host `wdapi2.com.br` fixo e `verify_tls: true` explícito (`plates.routes.ts:92,127`).

---

## 5. Upload e path traversal

**Só dois pontos de upload no sistema**, ambos `multer` com `memoryStorage`:

| Rota | Arquivo | Limite | Filtro |
|---|---|---|---|
| `POST /payouts/:id/upload-comprovante` e `/upload-nf` | `payouts.routes.ts:48-55`, `:371`, `:378` | 5 MB | mimetype em `ALLOWED_MIME` (`:40-46`) |
| `POST /settings/logo` | `settings.routes.ts:32-39`, `:119` | 2 MB | mimetype em `ALLOWED_MIME` (`:24-30`) |

**Path traversal está fechado.** O nome do arquivo é 100% gerado pelo servidor — `payouts.routes.ts:360` usa `${tenantId}-${id}-${kind}-${randomBytes(6)}${ext}` e `settings.routes.ts:133` usa `${tenantId}-${sha256}${ext}`; `file.originalname` nunca é lido. A extensão vem do mapa de mimetype, não do nome.

**Download de anexo está correto.** `payouts.routes.ts:411-444`: o caminho vem da coluna do banco, o request só dá o `:id`, há `findFirst({ where: { id, tenant_id } })` (`:420-424`), `path.basename()` + rejeição de `..` (`:405-409`) e `startsWith(PAYOUTS_DIR)` (`:430`). No nginx, `location /uploads/payouts/ { deny all; return 404; }` (`rastor.conf:92-94`) vem **antes** de `location /uploads/` (`:100`), como a ordem exige.

Não há `express.static` no backend, e nenhum `fs.readFile`/`res.sendFile` com entrada do usuário fora desse ponto.

**O que falta:** o filtro de mimetype é o header declarado pelo cliente, não o conteúdo — daí X1 (§4). E `/uploads/` inteiro é servido publicamente pelo nginx; hoje só `logos/` está lá (público por design, aparece na tela de login), mas qualquer pasta nova de upload nasce world-readable a menos que alguém lembre de negá-la no nginx.

---

## 6. Segredos e configuração

### O que está certo

- **Nenhum `.env` real versionado**, nem no histórico: `git ls-files` e `git log --all --name-only` retornam só `.env.docker.example`, `backend-node/.env.example` e `deploy/vps/.env.production.example`.
- **Nenhuma chave privada versionada** (`-----BEGIN` sem ocorrência em código versionado).
- **`config/env.ts` sem default inseguro**: `APP_KEY` (`:10-13`), `JWT_SECRET` (`:33`, sem `.default()`) e `DATABASE_URL` (`:26`) fazem o processo sair no boot se faltarem. `docker-compose.yml:83,99` passa `${APP_KEY}` e `${JWT_SECRET}` **sem** `:-default`, coerentemente.
- **`prisma/seed-base.mjs` se recusa a rodar em produção** com as senhas do repositório: `:56-63` exige `SEED_SUPER_SENHA`/`SEED_ADMIN_SENHA` do ambiente, com no mínimo 12 caracteres, e rejeita explicitamente as que estão versionadas.
- **Cifragem AES-256-CBC** de credenciais de integração (`core/crypto.ts`), com IV aleatório por valor (`:32`) e `constantTimeEquals` (`:75-80`).

### Onde quebra

**C1 — `deploy/vps/deploy.sh:66-69` reescreve as senhas do super_admin e do admin para valores hardcoded no repositório**, em toda execução:

```
:66   AH=$(docker exec rastor-api node -e "…bcrypt…hashSync('<senha no repositorio>',12)")
:67   SH2=$(… idem …)
:69   UPDATE users SET senha='$AH' WHERE email='admin@rastor.com.br';
      UPDATE users SET senha='$SH2' WHERE email='super@rastor.com.br';
```

As mesmas senhas estão em `deploy/vps/deploy.sh:92-93`, em `CLAUDE.md` (seção "Credenciais") e em `docker/mariadb/init/01_schema.sql`. `setup_admin.sql:5-6` (raiz do repositório) carrega o hash bcrypt fixo do admin. O cuidado do `seed-base.mjs` é anulado por este script.

O repositório é `github.com/alfredo1995/rastor-rastreamento-veicular` — **NÃO VERIFICADO** se é público. Se for, é comprometimento total da plataforma por qualquer leitor; se for privado, qualquer pessoa com acesso ao repositório (incluindo ex-colaboradores) entra como super_admin.

**C2 — Senha de banco com default versionado.** `docker-compose.yml:13` (`MARIADB_ROOT_PASSWORD:-…`), `:16` (`MARIADB_PASSWORD:-…`) e `:91` (o mesmo default dentro do `DATABASE_URL`). Um `docker compose up` sem `.env` sobe o banco com credencial que está no repositório. Contradiz diretamente o comentário de `api/config/database.php:5-7`, que diz ter eliminado esse fallback.

**C3 — `public/debug.php` versionado e servido como fonte — CORRIGIDO EM `01a321d`, durante esta revisão.** No commit auditado, `public/` era a raiz do nginx (`docker-compose.yml:154` + `rastor.conf:31`), o deny-list de extensões não incluía `.php` e `location /` fazia `try_files $uri` — `GET /debug.php` devolvia o arquivo. O container `web` é `nginx:alpine`, sem PHP, então era **divulgação de fonte**, não execução. O que o fonte revelava: `public/debug.php:5` tinha `$DEBUG_TOKEN` em texto puro (e `:8` o imprimia na própria resposta 403); `:67-99` lia e imprimia o `.env` da raiz (`DB_HOST`, `DB_DATABASE`, `DB_USERNAME`); `:105-113` conectava ao banco com `DB_PASSWORD`; `:36-50` enumerava caminhos e chamava `shell_exec`. Idem `public/index.php` e `public/test.php`.

O commit `01a321d` apagou os três arquivos e acrescentou `location ~ \.(php|phtml|php[0-9]|phar|asp|aspx|jsp|cgi|pl|py|rb)$ { deny all; return 404; }` em `rastor.conf:58-61`, com a justificativa correta: o `git archive` do deploy não apaga o que já está no docroot, então a regra precisa existir mesmo sem os arquivos. **Continua valendo:** o `$DEBUG_TOKEN` esteve no histórico do git e deve ser considerado queimado.

**C4 — Headers de autenticação vão para o log em texto puro.** `utils/logger.ts:7` redige apenas:

```
['req.headers.authorization', '*.senha', '*.password', '*.api_senha', '*.api_key', '*.token']
```

`app.ts:91-101` usa `pinoHttp` **sem serializers customizados**, e o serializer padrão do pino copia `req.headers` inteiro (`node_modules/pino-std-serializers/lib/req.js:88`). Resultado: `X-Tenant-Token` (o segredo do portal do cliente), `X-Client-Doc` (CPF), `X-DB-Token`, `asaas-access-token`, `Cookie` e `Set-Cookie` são gravados sem redação — todos declarados em `app.ts:84` / lidos em `webhooks.routes.ts:68`. Falta ainda `*.api_secret`, `*.secret`, `*.access_token`, `*.cpf_cnpj`; e o wildcard `*.x` do pino cobre só **um** nível de aninhamento.

Detalhe irônico: `middleware/error.ts:36` corta a query string com o comentário *"sem query: pode conter documento"* — e o `pinoHttp` loga a URL completa com query mesmo assim.

**C5 — `.gitignore` incompleto.** A raiz cobre `.env`, `.env.backup`, `.env.production`, `/storage/*.key`. **Não cobre** `*.pem`, `*.key` fora de `/storage/`, `*.p12`/`*.pfx` (relevante: o módulo fiscal usa certificado digital), `.env.local`, `id_rsa`. `frontend/.gitignore` **não menciona `.env` nenhum** (pega `.env.local` por acidente, via `*.local`).

**C6 — Cifragem sem autenticação e com falha silenciosa.** `crypto.ts:30-36` usa AES-256-CBC sem HMAC/tag — maleável. Não é explorável aqui (o ciphertext vive no banco), mas AES-256-GCM seria o certo. Pior: `maybeEncrypt` (`:66-73`) **devolve o texto puro** se a cifragem lançar, gravando a credencial em claro sem avisar ninguém. `env.ts:11` valida o prefixo de `APP_KEY` mas não o comprimento — `APP_KEY=base64:` passa na primeira checagem.

### O backend PHP legado

`api/` (92 arquivos) **não é servido no deploy Docker**: não está montado no `docker-compose.yml`, não é copiado pelo `backend-node/Dockerfile:14-16` (o build context é `./backend-node`), não há `php-fpm` nem `fastcgi_pass`, e `location /api/` faz proxy para o container Node (`rastor.conf:64-76`). É código morto — mas código morto que volta a executar em qualquer deploy Apache/cPanel, e que ainda carrega `api/migrations.php`.

---

## 7. Exposição de dados e tratamento de erro

**Stack trace não vaza.** `middleware/error.ts:71-76`: em `production` o 500 devolve só `'Erro interno do servidor.'`; a mensagem só aparece com `NODE_ENV === 'development'`. Coberto por teste (`seguranca.rotas-publicas.test.ts:167-181`).

**A taxonomia de erro é boa.** `core/response.ts:78-86` distingue 400 / 401 / 403 / 404 / 409 / 422 / 429, e `ZodError` vira 422 com `fieldErrors` (`error.ts:63-70`). 401/403/429 geram registro `acesso_negado` estruturado com usuário, tenant, perfil, rota e IP (`error.ts:31-49`) — sem corpo, sem token. É uma trilha de detecção de verdade.

**Sem `catch {}` vazio de fato.** Os três silenciosos são deliberados e comentados: `security.ts:76-78`, `settings.routes.ts:143`, `:167`, `email-service.ts:59`. `migration.routes.ts:383` engole erro de insert por linha, mas contabiliza em `errCount`.

### Vazamentos encontrados

**E1 — `GET /api/health` devolve a mensagem de erro crua do banco para a internet.** `health.routes.ts:14`, `:23`: `dbError = err.message`. Uma falha de conexão do Prisma expõe host, porta, nome do banco e usuário. A rota é pública e sem freio.

**E2 — `GET/PUT /integrations/:id` devolve as credenciais.** `integrations.routes.ts:129-134` e `:163` usam `findFirst`/`findUnique` **sem `select`**, ao contrário do `SAFE_SELECT` (`:36-40`) que a listagem e o `POST` usam corretamente. A resposta inclui `api_key`, `api_secret`, `senha`, `token`. Cifrados (`ENC:…`) para o que foi gravado depois da v5.5.3 — mas `maybeDecrypt`/`maybeEncrypt` são backward-compatible por desenho, então **linhas legadas em texto puro voltam em texto puro** na resposta HTTP.

**E3 — `bulk-import` devolve a mensagem de erro do banco por linha** (`bulk-import.routes.ts:156`, `errorDetails[].message`). Só para `super_admin`, mas expõe nomes de coluna e de constraint.

**E4 — Não existe `audit_logs`.** A tabela é citada no `CLAUDE.md` mas **não existe** no `schema.prisma` nem em `src/` (grep por `audit_log`: zero). Não há trilha de auditoria persistida de quem alterou o quê — só o log de aplicação, que não sobrevive a `docker compose down -v`.

**E5 — Sem CSP em lugar nenhum.** `helmet({ contentSecurityPolicy: false })` (`app.ts:73`) e nenhum `Content-Security-Policy` no nginx (`rastor.conf:25-29`). É a camada que teria contido X1 e X2.

**Não vaza hash de senha:** `users.service.ts` usa `select` explícito em `list` (`:36-40`), `findOrFail` (`:50-54`), `create` e `update` (`:130-134`). `tenants.service.ts:155-157` remove `portal_api_token` e `portal_api_token_hash` da resposta.

---

## 8. Banco de dados

### 8.1 Migrations — o problema estrutural

- **Não existe `prisma/migrations/`.** Nenhum histórico Prisma, nenhuma tabela `_prisma_migrations`.
- **Os 11 arquivos de `prisma/sql/` não são aplicados por nada.** Busca por `prisma/sql` em `backend-node`, `docker`, `deploy`, `scripts`, `docker-compose.yml`, `Dockerfile` e `package.json`: as únicas ocorrências são comentários em `vehicles.service.ts:109`. Não há runner, nem step de CI, nem entrypoint.
- **O mecanismo real de deploy é `npx prisma db push --accept-data-loss --skip-generate`** (`deploy/vps/deploy.sh:48`). `package.json:16-21` tem só `prisma:pull` e `prisma:generate` — nenhum `migrate`. O `Dockerfile:24-26` só faz `generate`.

Consequência direta: **7 índices existem só nos arquivos SQL e não estão declarados no `schema.prisma`**, então o `db push` os remove (ou nunca os cria):

| Índice | Criado em | Efeito de perder |
|---|---|---|
| `uk_chips_device (device_id)` | `2026-08-18-chips-vinculo-rastreador.sql` | dois chips podem ir para o mesmo rastreador |
| `uk_geofences_externo (tenant_id, id_externo)` | `2026-08-18-geofences-da-plataforma.sql` | a sincronização duplica as geocercas |
| `idx_last_positions_tenant_updated` | `2026-08-13-indices-last-positions.sql` | `ORDER BY updated_at` do mapa vira filesort |
| `idx_last_positions_vehicle_tenant` | idem | — |

E `vehicles.sem_placa` é `TINYINT AS (placa IS NULL) PERSISTENT` no SQL, mas `Int? @db.TinyInt` no schema (`schema.prisma:362`, com o comentário em `:359-361` admitindo que está ali *"só para o `prisma db push` não removê-la"*). Num banco criado do zero pelo push ela nasce sempre `NULL`, e o `ORDER BY v.sem_placa ASC, v.placa ASC` de `vehicles.service.ts:118` deixa de ordenar.

### 8.2 Foreign keys — praticamente inexistentes

`docker/mariadb/init/01_schema.sql` tem **96 `FOREIGN KEY`**. O `schema.prisma` tem **2 `@relation`** em 65 models (`:69` tenants→platform_plans, `:101` users→tenants). Os arquivos de `prisma/sql/` têm **zero**.

Como o `db push` reconcilia o banco com o `schema.prisma`, o estado final não tem as 96 FKs — e num banco criado só pelo push elas nunca existiram. O próprio `deploy.sh:52` chama o `01_schema.sql` de *"no-op"*, porque roda **depois** e é `CREATE TABLE IF NOT EXISTS`.

O que isso significa na prática:
- apagar um cliente não toca `vehicles`, `invoices`, `contracts`, `client_notes`, `subscriptions`, `nps_responses` — por isso `clients.service.ts:326` faz soft delete;
- `device_assignments.device_id/vehicle_id/chip_id`, `plan_vehicle`, `fiscal_contracts.package_id` são todos ponteiros sem garantia;
- e é o que torna Q2 (§1) possível: o banco aceita alegremente um `device_id` de outro tenant.

### 8.3 UNIQUE que faltam

Não há unicidade de banco para nenhuma das chaves de negócio:

| Deveria ser único | Situação | "Proteção" atual |
|---|---|---|
| `vehicles (tenant_id, placa)` | só `@@index([tenant_id, sem_placa, placa])` (`:368`) | `findFirst` antes do insert (`bulk-import.routes.ts:146`) |
| `devices (tenant_id, imei)` | só `@@index` (`:418`) | idem (`:199-200`) |
| `chips (tenant_id, iccid)` | nada | idem (`:256`) |
| `clients (tenant_id, cpf_cnpj)` | nada | `clients.service.ts:331` |
| `clients (tenant_id, id_externo)` | nada | `sync.routes.ts:249` — duas sincronizações concorrentes duplicam clientes |
| `tenants.portal_api_token_hash` | só `@@index` (`:71`) | `findFirst` por hash (`client-portal.routes.ts:44`) |

Todo o padrão é `findFirst`→`create`, que perde em concorrência. O comentário de `2026-08-19-last-positions-uma-por-veiculo.sql` descreve exatamente essa corrida — resolvida para `last_positions` e para mais nada.

`users.email @unique` (`:90`) é **global**, não por tenant. Se for intencional (login único na plataforma), ok; se não, o `dupe` check por tenant de `users.service.ts:117-121` vai divergir da constraint e devolver 500 em vez de mensagem.

### 8.4 Índices

**Nenhuma tabela com `tenant_id` está sem índice nele** — os 59 models têm `tenant_id` como primeira coluna de algum índice. Bom.

**`geofence_vehicles` (`:1156`) não tem a coluna `tenant_id`** — é a exceção, e o motivo de Q4 (§1).

**O maior custo do sistema é `statusCounts`** (`core/status-counts.ts:56-59`): um `groupBy({ by: ['status'], where: { tenant_id } })` chamado **a cada request de listagem**, em 16 telas (`apns:40`, `chips.service:140`, `devices.service:200`, `expenses.service:52`, `installation-points.service:40`, `installers.service:40`, `invoices.service:71`, `operadoras:51`, `pacotes-mb:40`, `plans.service:51`, `sellers.service:53`, `service-orders.service:74`, `support-tickets:71`, `users.service:43`, `vehicles.service:122`). Como nenhuma dessas tabelas tem `(tenant_id, status)`, é range scan + lookup de cada linha do tenant.

Outras varreduras confirmadas:

| Onde | Coluna | Índice atual |
|---|---|---|
| `clients.service.ts:331` (`checkDuplicate`, roda a cada digitação) | `cpf_cnpj`, `email` exatos | só `clients(tenant_id)` |
| `invoices.service.ts:49-52,66-68,194-201` | `status`, `client_id`, `vencimento` + `ORDER BY vencimento` | só `invoices(tenant_id)` — scan + filesort |
| `webhooks.routes.ts:130-133,183-186,199-202` | `(provider, provider_id)` | **nenhum** — scan de `invoices` a cada webhook público sem freio |
| `client-portal.routes.ts:53-56` | `REPLACE(REPLACE(REPLACE(cpf_cnpj…)))` | função na coluna: índice impossível — scan por request público |
| `bot.routes.ts:173-180` | `clients.telefone` dentro de 4× `REPLACE` + `LIKE` | idem, dentro de laço por tenant |
| `notifications.routes.ts:37-38,56-64` | `status`, `tipo` + `ORDER BY created_at` | só `notifications(tenant_id)` |
| `tracking.routes.ts:136-142` | `ORDER BY created_at` | `(tenant_id, vehicle_id)` — filesort, tabela cresce sem limite |
| `sync.routes.ts:249` | `clients(tenant_id, id_externo)` | nenhum — scan por grupo sincronizado |

Compostos que faltam, em ordem de retorno: `(tenant_id, status)` nas 16 tabelas do `statusCounts`; `invoices(tenant_id, status, vencimento)` e `invoices(provider, provider_id)`; `clients(tenant_id, cpf_cnpj)` e `(tenant_id, email)`; `chips(tenant_id, iccid)`; `notifications(tenant_id, status)` e `(tenant_id, created_at)`; `tracking_events(tenant_id, created_at)`.

### 8.5 N+1

O caso de posições **está corrigido**: `sync.posicao.ts:99-124` grava em bloco com `ON DUPLICATE KEY UPDATE`. Os que sobraram, em ordem de gravidade:

1. **`sync.routes.ts:244-267` / `:327` / `:361-394`** — 2+ consultas por grupo, por dispositivo e por geocerca. Os três precisaram de `timeout: 120_000` (`:271`, `:334`, `:394`), que é a confissão de que já estouram o padrão de 5s do Prisma. Com ~109 clientes, ~400 devices e 21 cercas na base atual.
2. **`bot.routes.ts:169-205`** — laço sobre tenants com bot ativo, e para cada um uma varredura de `clients` com função na coluna. Disparado por webhook externo.
3. **`tenants.service.ts:68-86`** (3 `count` por tenant da página) e **`sellers.service.ts:156-182`** (2 por vendedor) — N+1 em rota de listagem, resolvível com `groupBy`.
4. **`bulk-import.routes.ts:146,173,199,256`** — 2 idas por linha de planilha. Um `UNIQUE (tenant_id, <chave>)` + `createMany`/upsert resolveria consulta **e** corrida de uma vez.
5. Demais: `automations.routes.ts:51,109,153`; `agenda.routes.ts:283,314,376`; `geofences.routes.ts:168-181`; `payouts.routes.ts:202-233`; `fiscal-admin.routes.ts:113,209`; `migration.routes.ts:355-382`; `workers/faturas-recorrentes.ts:59-79`; `device-models.service.ts:335`.

Os laços de `asaas.routes.ts:258-264`, `dunning.worker.ts:329,388` e `dunning.bloqueio.ts:46-57` têm `no-await-in-loop` desabilitado **de propósito** (limite de requisição de provedor externo) — não são bug.

### 8.6 MariaDB → PostgreSQL

`schema.postgres.prisma` é gerado por `tools/schema-to-postgres.mjs` e está estruturalmente alinhado: **65 models nos dois**, mesmos nomes, mesmos enums, mesmos `@@index`/`@@unique` (diffs vazios). Diferenças são só a tradução de tipo (`@db.UnsignedBigInt` → BigInt puro, perdendo a restrição de não-negativo; `TinyInt` → `SmallInt`; `LongText` → `Text`). Nenhum `Unsupported(...)`.

**Uma divergência real:** `geofences.area_plataforma` existe em `schema.prisma:1141` e **falta** em `schema.postgres.prisma`. `sync.routes.ts:369` grava nessa coluna — com `DB_PROVIDER=postgres` a sincronização de geocercas quebra em runtime, exatamente o cenário que o comentário do `Dockerfile:20-22` diz querer evitar.

**Bloqueadores de SQL restantes:** `ON DUPLICATE KEY UPDATE` (`sync.posicao.ts:114`) e `NOW()` (`bulk-import.routes.ts:106`, `settings.routes.ts:80`). O resto de `DATE_FORMAT`/`CURDATE`/`DATEDIFF` já foi migrado para código (`dashboard.service.ts:183`, `invoices.service.ts:187`, `reports.routes.ts:254,371`).

### 8.7 Obsoleto

**Nenhum dos 65 models está órfão** — todos têm ao menos uma referência em `src/`. Candidatos a revisão, não a exclusão cega: `tracking_accounts` (auto-declarado `(legacy)` em `traccar-client-factory.ts:11`) e `tracking_commands` (`create` em `tracking.routes.ts:173`, sem nenhum leitor).

**Colunas duplicadas confirmadas:**
- `tenants.portal_api_token` (texto puro, `:63`) coexiste com `portal_api_token_hash` (`:64`). A autenticação usa só o hash (`client-portal.routes.ts:44`) e o teste `tenants.module.test.ts:142` exige que o texto puro fique vazio — **é coluna morta que continua gravável**.
- **21 colunas `api_*` e `integ_*` em `tenants`** (`:41-62`) duplicam `tenant_integrations` (`:822-838`). O código novo usa `tenant_integrations`; as colunas antigas **não passam pela cifragem** de `integrations.routes.ts:30`.
- `plate_cache.placa @unique` global (`:1120`): uma consulta de placa paga por um tenant é servida a todos os outros. Intencional, mas vale registrar.

---

## 9. O que JÁ está protegido (não mexer)

| Área | Como está protegido | Prova |
|---|---|---|
| IDOR por id no path | `findOrFail(id, tenantId)` / `findFirst` com tenant antes de escrever, em ~30 módulos | `seguranca.multitenant.test.ts:39-50` (GET em 12 recursos), `:53-59` (PUT em 8), `:62-90` (DELETE + não-enumeração), `:93-102` (listagens) |
| Sub-recursos aninhados | `clients/:id/vehicles`, `/payments`, `/history`, `invoices/:id/calculate` | `seguranca.multitenant.test.ts:104-131` |
| Tenant forjado no JWT | `middleware/auth.ts:24-38,48` relê o usuário do banco | `seguranca.multitenant.test.ts:133-167` |
| Rotas `/admin/*` | `requireProfile('super_admin')` em `tenants.routes.ts:9`, aplicado a todo o prefixo | `seguranca.multitenant.test.ts:170-185` |
| Filas e automações | escopo por tenant em fila de WhatsApp, notificação de atraso, bloqueio e geração de faturas | `seguranca.filas.test.ts:48-104` |
| Download de anexo | tenant + `basename` + rejeição de `..` + `startsWith(dir)` + `deny` no nginx | `seguranca.anexos.test.ts:126-176` (13 casos, incl. `../../../../etc/passwd` e caminho absoluto) |
| Upload de anexo | auth obrigatória, tenant verificado, nada gravado no registro alheio | `seguranca.anexos.test.ts:179-194` |
| Rotas públicas | rate limit por IP em contrato/NPS/indicação/bot, 404 indistinguível, sem stack trace | `seguranca.rotas-publicas.test.ts:33-181` |
| Regressão do `Router.use` sem path | reproduzida e travada | `seguranca.rotas-publicas.test.ts:133-165` |
| SQL injection | 114 `$queryRaw` são template tags parametrizadas; zero `Prisma.raw`; os 3 `RawUnsafe` usam whitelist de tabela/coluna e valores vinculados | `bulk-import.routes.ts:33,58-67,72,94-107`; `migration.routes.ts:92-118,377-382`; `sync.posicao.ts:104-124` |
| XSS por template React | zero `dangerouslySetInnerHTML`, `eval`, `new Function`, `innerHTML=` em `frontend/src` e `mobile/src` | grep |
| Idempotência de webhook | `@@unique([provider, provider_id])` em `payments` (`schema.prisma:297`) — reentrega do Asaas não vira segundo pagamento | schema + comentário `:292-296` |
| Webhook Asaas com token | comparação em tempo constante quando o tenant cadastrou o token | `webhooks.routes.ts:113-118,139-142` |
| Portal do cliente | token comparado por hash SHA-256 (`portal_api_token_hash`), nunca em texto puro; toda query com `tenant_id` **e** `client_id` | `client-portal.routes.ts:42-47,117,154-156,214-216,281` |
| Stack trace em produção | só com `NODE_ENV=development` | `middleware/error.ts:71-76` + `seguranca.rotas-publicas.test.ts:167-181` |
| Detecção de acesso negado | 401/403/429 geram log estruturado com usuário, tenant, perfil, rota e IP, sem corpo nem token | `middleware/error.ts:31-49` |
| Boot sem configuração | processo sai se faltar `APP_KEY`, `JWT_SECRET` ou `DATABASE_URL` | `config/env.ts:10-13,33,139-143` |
| Seed em produção | recusa senhas do repositório, exige ≥12 caracteres do ambiente | `prisma/seed-base.mjs:56-63` |
| Container | usuário não-root, tini como PID 1, multi-stage | `backend-node/Dockerfile:49,55,63` |
| Redirect em chamada externa | `undici` não segue redirect (fecha o bypass de allowlist por redirect) | `services/http-client.ts:92-99` |
| Trava de escrita na plataforma | `TRACKING_SOMENTE_LEITURA` recusa qualquer método ≠ GET | `config/env.ts:66-69` |
| PHP legado | `api/` não é montado, não é copiado para a imagem, não há PHP no container | `docker-compose.yml:142,154`; `backend-node/Dockerfile:14-16`; `rastor.conf:64-76` |

---

## Problemas encontrados

| # | Severidade | Onde (arquivo:linha) | Ataque concreto | Impacto | Correção sugerida |
|---|---|---|---|---|---|
| 1 | **CRÍTICO** | `deploy/vps/deploy.sh:66-69`, `:92-93`; `docker/mariadb/init/01_schema.sql`; `setup_admin.sql:5-6`; `CLAUDE.md` | Ler o repositório, pegar a senha do `super@rastor.com.br` e logar em `painel.rastor.com.br`. O script reaplica essa senha a cada deploy. | Comprometimento total: super_admin vê e altera **todas** as empresas, gera token de portal, muda integrações. | Tirar o bloco de reset do `deploy.sh` (o `seed-base.mjs --producao` já faz isso certo). Trocar as senhas de `super@` e `admin@` em produção **hoje**. Remover `setup_admin.sql` e os `INSERT` de usuário do `01_schema.sql`. Tirar as credenciais do `CLAUDE.md`. |
| 2 | **CRÍTICO** | `device-models.service.ts:394-397`, `:450`, `:458`, `:461-467`; `device-models.controller.ts:78,94,101` | `admin`/`supervisor` de qualquer tenant faz `PUT /api/device-models/<id de outro tenant>` ou `DELETE`. | Lê, altera e apaga modelo de rastreador de outra empresa **e do catálogo global** (`tenant_id NULL`) compartilhado por todos. | `findOrFail(id, tenantId)` usando o mesmo `escopo()` de `device-models.service.ts:30-34`, e repassar `tid(req)` nos 3 handlers. |
| 3 | **CRÍTICO** | `vehicle-assembly.service.ts:95-98`, `:128-131`, `:133-136`, `:141-152`, `:24-43` | `POST /api/vehicle-assembly {"vehicle_id":X,"device_id":Y,"chip_id":Z}` com ids de outro tenant. | Marca `devices.status='instalado'` e `chips.status='em_uso'` na base da concorrência, **e** a resposta devolve placa, marca, IMEI, ICCID, número do chip, operadora e nome do cliente da vítima. Fica permanente na listagem. | Validar os 3 ids com `tenant_id` antes da transação (copiar `chips/chips.vinculo.ts:84-93`) e acrescentar `AND v.tenant_id = ? AND d.tenant_id = ?` nos JOINs de `:24-43` e `:141-152`. |
| 4 | **ALTO** | `auth.controller.ts:30`; `public-rate-limit.ts:44`; `client-portal.routes.ts:26`; nginx `rastor.conf:69` | Enviar `X-Forwarded-For: <IP aleatório>` a cada tentativa. O nginx **anexa** o IP real, e `split(',')[0]` devolve o do atacante. | Rate limit por IP do login, das 4 rotas públicas e do portal do cliente vira decorativo. Log de `acesso_negado` fica envenenado. | Usar `req.ip` (o Express já resolve com `trust proxy: 1`). Se precisar do header, ler o **penúltimo** elemento, não o primeiro. |
| 5 | **ALTO** | `migration.routes.ts:12`, `:70`, `:126-137`, `:149-151`, `:202-210`, `:222-227`, `:252-259`; `services/http-client.ts` (sem validação de destino) | `admin` de qualquer tenant: `POST /api/migration/read-tables {"platform":"traccar_v6","token":"x","url":"http://127.0.0.1","port":"<porta>"}`. `authenticate` devolve sucesso sem chamada nenhuma quando há `token`. | Varredura de host e porta da rede interna (`mariadb`, `web`, `api` na mesma bridge) com oráculo de erro, e leitura do corpo quando a resposta é array JSON. | Validar a URL antes de sair: só `https?`, resolver o DNS e recusar loopback/RFC1918/link-local/`169.254.169.254`, revalidando após a resolução. Fazer isso dentro de `http-client.ts`, com allowlist opcional. |
| 6 | **ALTO** | `settings.routes.ts:28`, `:36`, `:145`; `rastor.conf:100-106`, `:25-29`; `app.ts:73`; `AuthContext.jsx:28` | Admin sobe um `.svg` com `<script>`; a URL `/uploads/logos/<arquivo>.svg` é servida na mesma origem, sem CSP. Quem navegar até ela executa JS e lê `localStorage.rastor_token`. | Sequestro de sessão de qualquer usuário do painel (inclusive super_admin) que abra a URL. | Tirar `image/svg+xml` da allowlist (ou sanitizar com DOMPurify no servidor). Validar magic bytes em vez do mimetype declarado. Servir `/uploads/` com `Content-Disposition: attachment` + `Content-Security-Policy: sandbox`. |
| 7 | **ALTO** | `migration.routes.ts:327-328`, `:370`; `must_change_password` sem nenhum leitor em `src/` | Todo usuário criado pelo importador de plataforma nasce com a mesma senha, escrita como literal em `:328` e portanto pública no repositório. `must_change_password=1` é gravado e nunca lido. | Acesso a contas `vendedor` de qualquer tenant que tenha usado o importador, com dados de cliente e de venda. | Gerar senha aleatória por usuário e nunca devolvê-la; ou bloquear o login quando `must_change_password=1` até haver troca. |
| 8 | **ALTO** | `webhooks.routes.ts:143-148`, `:182-192`, `:194-209`, `:85-94`; sem rate limit em `app.ts:111` | `POST /api/webhooks/payments {"action":"payment.updated","data":{"id":"<provider_id>"}}` — o handler do MercadoPago **não confere token nenhum**. O do PayTrackMax também não. E o do Asaas aceita sem token quando o tenant não cadastrou um (`:143-148`). | Marcar fatura como paga sem pagar: tira o cliente da régua de cobrança e pode desbloquear rastreador. Sem freio, o `provider_id` é enumerável — e sem índice em `(provider, provider_id)` cada tentativa varre `invoices`. | Validar assinatura/token nos três provedores. Recusar (não só logar) o evento Asaas quando o tenant não tem token cadastrado. Aplicar `limitarRotaPublica` na rota. Criar `invoices(provider, provider_id)` único. |
| 9 | **ALTO** | `integrations.routes.ts:18-19`, `:47`, `:202-268`; `whatsapp-service.ts:17-23` | Admin grava `url: "http://127.0.0.1:3000"` numa integração e chama `POST /integrations/:id/test`. O `Authorization: Bearer <api_key do tenant>` sai junto. | SSRF persistente (roda também nos workers) e vazamento da credencial do tenant para host escolhido pelo atacante. | Mesma validação do #5, aplicada na gravação **e** no uso. |
| 10 | ~~ALTO~~ **CORRIGIDO** em `01a321d` | `public/debug.php:5`, `:36-50`, `:67-113`; `rastor.conf` (deny-list sem `.php`); `docker-compose.yml:154` | `GET https://painel.rastor.com.br/debug.php` — o deny-list do nginx não cobria `.php` e o `try_files` entregava o arquivo. Não há PHP no container, então voltava o fonte. | Divulgação de fonte e do `$DEBUG_TOKEN`. Em qualquer deploy Apache/cPanel viraria dump de `.env` + conexão ao banco + `shell_exec`. | Feito: os 3 `.php` foram apagados e `rastor.conf:58-61` nega as extensões de script. **Falta**: considerar o `$DEBUG_TOKEN` queimado (esteve no histórico do git) e conferir se algum deploy Apache/cPanel ainda serve `api/`. |
| 11 | **MÉDIO** | `sellers.service.ts:6,70-73,127,133-137`; `installers.service.ts:6,55-58` | `PUT /api/sellers/<meu id> {"user_id": N}` → `GET /api/sellers/<meu id>` devolve `nome` e `email` do usuário N. Enumerável em N. | Vaza nome e e-mail de todo usuário da plataforma, incluindo super_admin — insumo direto para o ataque #4/#7. | Validar `user_id` contra `tenant_id` antes de gravar; e resolver com `findFirst({ where: { id, tenant_id } })`. |
| 12 | **MÉDIO** | `support-tickets.routes.ts:84,137,57-58,64-66`; `notifications.routes.ts:77,56-58`; `apns.routes.ts:53,89,35-37`; `pacotes-mb.routes.ts:53,89,34-36`; `devices.service.ts:289` | Gravar um FK de outro tenant no corpo (`client_id`, `user_id`, `operadora_id`, `chip_id`) e ler o nome resolvido pelo JOIN na listagem. | Vaza nome de cliente, de usuário e de operadora de outras empresas. Enumerável. | Validar todo FK vindo do corpo contra o tenant (é o que `devices.service.ts:272-275` já faz para `vehicle_id`) e acrescentar `AND <tabela>.tenant_id = ?` aos JOINs. |
| 13 | **MÉDIO** | `utils/logger.ts:7`; `app.ts:84,91-101`; `pino-std-serializers/lib/req.js:88` | Nenhum ataque — basta ler o log. `X-Tenant-Token` (segredo do portal), `X-Client-Doc` (CPF), `X-DB-Token`, `asaas-access-token`, `Cookie` e `Set-Cookie` são gravados em texto puro em toda requisição. | Quem tem acesso ao log tem os segredos e os CPFs. Vira problema de LGPD. | Acrescentar esses caminhos ao `redact`, mais `*.api_secret`, `*.secret`, `*.access_token`, `*.cpf_cnpj`. Ou usar um `serializers.req` que só deixe passar método, rota (sem query) e status. |
| 14 | **MÉDIO** | `integrations.routes.ts:129-134`, `:163` (sem `select`, ao contrário do `SAFE_SELECT` de `:36-40`) | `GET /integrations/:id` como admin do próprio tenant. | Devolve `api_key`, `api_secret`, `senha`, `token`. Cifrados para o que foi gravado após a v5.5.3; **em texto puro** para as linhas legadas, que `maybeDecrypt` deixa passar por desenho. | Usar `SAFE_SELECT` nos dois pontos. Migrar as linhas legadas para `ENC:` de uma vez. |
| 15 | **MÉDIO** | `notifications.routes.ts:11,44,70,92`; `dashboard.routes.ts:9` | Qualquer perfil do tenant (instalador, suporte) chama `GET /api/dashboard` e `GET /api/notifications`. | Instalador lê MRR, receita do mês e inadimplentes (`dashboard.service.ts:69,76,107`), e o destinatário/nome de cliente das notificações. | Acrescentar `requireProfile` nas 4 rotas de `notifications`. Em `dashboard`, ou restringir o perfil, ou recortar os KPIs financeiros por perfil. |
| 16 | **MÉDIO** | `frontend/src/pages/Contracts.jsx:248-252`, `:309`, `:320`, `:351`, `:366` | Gravar `<img src=x onerror=…>` no corpo de um template de contrato. Quem exportar o PDF abre uma janela que herda a origem e executa o script. | XSS de admin para admin do mesmo tenant, com acesso ao token em `localStorage`. | Escapar HTML antes de interpolar, ou montar o DOM com `createElement`/`textContent` em vez de `document.write`. |
| 17 | **MÉDIO** | `deploy/vps/deploy.sh:48`; ausência de runner para `prisma/sql/`; `2026-08-18-chips-vinculo-rastreador.sql`, `2026-08-18-geofences-da-plataforma.sql`, `2026-08-13-indices-last-positions.sql`; `schema.prisma:362` | Não é ataque — é o deploy. `prisma db push --accept-data-loss` reconcilia o banco com o `schema.prisma`, que não declara `uk_chips_device`, `uk_geofences_externo` nem os 2 índices de `last_positions`. | Perda silenciosa de UNIQUE e de índice a cada deploy: dois chips no mesmo rastreador, geocercas duplicadas na sincronização, `vehicles.sem_placa` sempre NULL. | Declarar os 7 índices no `schema.prisma`. Trocar `db push` por `prisma migrate deploy` com histórico versionado, ou por um runner explícito de `prisma/sql/`. |
| 18 | **MÉDIO** | `docker/mariadb/init/01_schema.sql` (96 FKs) vs `schema.prisma` (2 `@relation`); `prisma/sql/` (0 FK) | Não é ataque. As FKs do DDL não sobrevivem ao `db push`. | Integridade referencial de 63 tabelas depende só da aplicação. É o que torna o #3 gravável. | Modelar as relações no `schema.prisma` (com `onDelete` explícito), ou aplicar as FKs por migration versionada depois do push. |
| 19 | **MÉDIO** | `core/status-counts.ts:56-59` + 16 chamadas; `invoices` e `clients` só com `@@index([tenant_id])`; `webhooks.routes.ts:130` | Não é ataque, mas `POST /api/webhooks/payments` é público e sem freio, e cada chamada varre `invoices` por `(provider, provider_id)` sem índice. | Degradação previsível conforme a base cresce, e um vetor barato de esgotamento a partir da internet. | Criar os compostos listados em §8.4, começando por `(tenant_id, status)` nas 16 tabelas e `invoices(provider, provider_id)`. |
| 20 | **MÉDIO** | `docker-compose.yml:13`, `:16`, `:91` | `docker compose up` sem `.env` sobe MariaDB com senha de root e de aplicação que estão no repositório. | Comprometimento do banco em qualquer ambiente que suba sem `.env` completo. | Tirar os `:-default`. Sem a variável, o compose deve falhar — é o que `PG_PASSWORD` (`:52`) já faz certo. |
| 21 | **MÉDIO** | `client-portal.routes.ts:25-62`, `:53-56` | O `X-Tenant-Token` é um segredo **da empresa inteira**, embarcado no app do cliente; o segundo fator é o CPF, que não é segredo no Brasil. | Quem obtém o token do app lê fatura, pagamento e assinatura de qualquer cliente daquela empresa fornecendo o CPF. Adicionalmente, o `WHERE REPLACE(REPLACE(REPLACE(cpf_cnpj…)))` impede uso de índice: cada request público varre os clientes do tenant. | Credencial por cliente (token de sessão emitido após uma verificação real), não CPF. E guardar `cpf_cnpj` normalizado numa coluna indexada. |
| 22 | **BAIXO** | `health.routes.ts:14`, `:23` | `GET /api/health` com o banco fora do ar. | Devolve a mensagem crua do Prisma (host, porta, banco, usuário) para a internet. | Devolver só `{ ok: false }`; a mensagem vai para o log. |
| 23 | **BAIXO** | `core/security.ts:66-69` | Derrubar o banco derruba junto o rate limit (fail-open). | Sem freio de login durante indisponibilidade. | Manter fail-open no login (a escolha é defensável), mas registrar métrica/alerta quando cair nesse ramo. |
| 24 | **BAIXO** | `crypto.ts:30-36`, `:66-73`; `env.ts:11,25` | `maybeEncrypt` devolve o texto puro se a cifragem lançar, sem avisar. AES-256-CBC não é autenticado. `APP_KEY=base64:` (vazia) passa na checagem de formato. | Credencial gravada em claro por acidente; ciphertext maleável. | Lançar em vez de degradar. Migrar para AES-256-GCM (com prefixo novo, mantendo o `ENC:` legado só para leitura). Validar 32 bytes no `env.ts`. |
| 25 | **BAIXO** | `.gitignore` (raiz, sem `*.pem`/`*.key`/`*.pfx`); `frontend/.gitignore` (sem `.env`) | Um certificado digital do módulo fiscal ou um `.env` do frontend entram no commit sem que nada reclame. | Vazamento futuro de segredo. | Acrescentar `*.pem`, `*.key`, `*.p12`, `*.pfx`, `.env*` (com `!.env.example`) nos três `.gitignore`. |
| 26 | **BAIXO** | `schema.postgres.prisma` (model `geofences`, sem `area_plataforma`) vs `schema.prisma:1141`; `sync.posicao.ts:114`; `bulk-import.routes.ts:106`; `settings.routes.ts:80` | Não é ataque. Trocar `DB_PROVIDER=postgres` quebra a sincronização de geocercas e as escritas com `ON DUPLICATE KEY UPDATE`/`NOW()`. | O plano de rollback por variável de ambiente não funciona como anunciado. | Regenerar o schema Postgres com `tools/schema-to-postgres.mjs`. Trocar `ON DUPLICATE KEY UPDATE` por `upsert`/`ON CONFLICT` e `NOW()` por `CURRENT_TIMESTAMP`. |
| 27 | **MELHORIA** | `app.ts:73`; `rastor.conf:25-29` | — | Sem CSP, qualquer XSS que apareça tem alcance máximo. É a camada que teria contido #6 e #16. | CSP restritiva no nginx para a SPA (`default-src 'self'`), e `sandbox` para `/uploads/`. |
| 28 | **MELHORIA** | `auth.controller.ts:84-87`; `jwt.ts:40,57-78`; `auth.routes.ts:12` | — | Não há como invalidar um token roubado antes de expirar (até 48h contando o refresh). O `jti` é gerado e descartado. | Denylist de `jti` (ou coluna `token_version` em `users` incluída no payload) consultada no `requireAuth`. Rate limit no `/auth/refresh`. |
| 29 | **MELHORIA** | ausência de `audit_logs` no `schema.prisma` e em `src/` | — | Não há trilha de quem alterou o quê. Depois de um incidente não dá para reconstruir. | Tabela de auditoria para as operações sensíveis (login, mudança de perfil, alteração de integração, exclusão de cliente/veículo, geração de token de portal). |
| 30 | **MELHORIA** | `schema.prisma:1156` (`geofence_vehicles` sem `tenant_id`); `schema.prisma:63` (`portal_api_token` texto puro); `schema.prisma:41-62` (21 colunas `api_*`/`integ_*`) | — | Uma tabela cujo isolamento existe só no código; uma coluna morta ainda gravável; 21 colunas de credencial sem cifragem duplicando `tenant_integrations`. | Acrescentar `tenant_id` a `geofence_vehicles`. Dropar `tenants.portal_api_token`. Planejar a migração das colunas `api_*`/`integ_*` para `tenant_integrations` e dropá-las. |

---

## Correções que exigem decisão humana

1. **Trocar as senhas de `super@rastor.com.br` e `admin@rastor.com.br` em produção, hoje** — e decidir se o repositório é público. Se for, tratar como incidente: rotacionar também `APP_KEY`, `JWT_SECRET`, `PLATE_API_TOKEN`, `DB_UPDATE_TOKEN`, os tokens de portal de todos os tenants e as credenciais de integração cifradas com a `APP_KEY` antiga. **Não verifiquei o estado real de produção** — a conclusão vem do `deploy.sh`.

2. **`prisma db push --accept-data-loss` como mecanismo de deploy.** Trocar por `prisma migrate` significa criar um baseline sobre a base atual e mudar o `deploy.sh`. É trabalho de meio dia, mas envolve tocar no caminho de deploy de um sistema em produção. A alternativa mínima (declarar os 7 índices no `schema.prisma`) tapa o buraco sem mudar o processo.

3. **Chaves estrangeiras: reintroduzir ou assumir a ausência.** As 96 FKs do DDL não existem hoje. Recriá-las num banco com dados vai falhar onde já houver órfão, e exige decidir `onDelete` (CASCADE vs RESTRICT) tabela a tabela — decisão de negócio, não técnica. Se a escolha for não ter FK, ao menos os UNIQUE de negócio (placa, IMEI, ICCID, CPF, `id_externo`) precisam existir, porque o padrão `findFirst`→`create` já duplica hoje.

4. **`users.email @unique` global.** Se for intencional (uma pessoa = uma conta na plataforma), documentar e alinhar a checagem de duplicidade de `users.service.ts:117-121`, que hoje é por tenant e vai divergir da constraint. Se não for, migrar para `@@unique([tenant_id, email])` — o que muda o login (`auth.service.ts:44`), que hoje busca só por e-mail.

5. **Autenticação do portal do cliente.** Trocar CPF por credencial de verdade quebra o app que já está na mão dos clientes. Precisa de um plano de transição, não de um commit.

6. **Recuperação e troca de senha.** Não existe hoje. Decidir o fluxo (e-mail? WhatsApp, que já está integrado?) e se `must_change_password` passa a ser obrigatório — o que trancaria imediatamente os usuários importados via `/api/migration`.

7. **Apagar `api/` (PHP legado) e os `.php` de `public/`.** O PHP não é servido no Docker atual, mas o `.htaccess` da raiz e o `deploy/INSTRUCOES_DEPLOY.md` sugerem que alguém ainda pode publicar por cPanel. **NÃO VERIFICADO** se existe deploy Apache ativo. Confirmar antes de remover.

8. **SSRF: allowlist ou denylist.** A denylist (bloquear privado/loopback/link-local) é rápida e cobre o caso concreto. A allowlist (só hosts cadastrados por super_admin) é mais forte, mas muda o produto: hoje qualquer admin aponta a integração para o servidor Traccar dele. Escolher qual das duas antes de implementar.

9. **`plate_cache` é global** (`schema.prisma:1120`). Uma consulta de placa paga por um tenant é servida a todos. Se isso for economia intencional, documentar; se não, a chave precisa incluir `tenant_id` — o que multiplica o custo da API.
