# Deploy da auditoria de agosto/2026

> ## ⚠️ Roteiro JÁ EXECUTADO — não é receita para hoje
>
> Este arquivo levou à produção os commits de 13/08/2026 e cumpriu o papel
> dele. **Os comandos abaixo não rodam mais**, e um deles não roda por um
> motivo que vale saber:
>
> | O que mudou | Onde está a verdade de hoje |
> |---|---|
> | `docker/mariadb/seeds/` **foi apagado** em 31/08/2026, com o `run-seeds.sh` | `backend-node/prisma/seed-*.mjs` |
> | O banco de produção é **PostgreSQL** desde 19/08; os comandos aqui falam com `rastor-db` (MariaDB) | `CLAUDE.md`, seção "Banco e infra" |
> | DDL não se aplica mais a mão: há schema, deltas e migrador | `deploy/vps/RUNBOOK.md` e `docs/ORIENTACAO.md` §2.4 |
> | O serviço `postgres` do compose **não está mais atrás de profile** (seção 8): sobe com `docker compose up -d`, e a `api` depende dos dois bancos saudáveis. São 4 containers (`rastor-api`, `rastor-web`, `rastor-pg`, `rastor-db`) | `docker-compose.yml` |
> | A produção roda na VPS `169.58.49.81` (`tec.trackmax.com.br`), com `DB_PORT_HOST=3307` / `PG_PORT_HOST=5433` porque o host tem MariaDB nativo | `docs/09-INFRAESTRUTURA-DEPLOY.md` |
> | Os schemas Prisma têm hoje 81 modelos, não 61 (seção 8) | `backend-node/prisma/schema.postgres.prisma` |
>
> O que os dois `.sql` da seção 2.2 criavam — `sms_queue`, as colunas do gate
> Asaas e o índice `uniq_provider_payment` — está declarado nos dois
> `prisma/schema*.prisma` e nasce do `prisma db push`. Nada se perdeu.

Roteiro para levar a produção os commits da branch
`melhorias/auditoria-2026-08-13`.

Escrito na ordem de execução. As três primeiras seções são o que **não está no
código** — são as que fazem o deploy dar errado se forem esquecidas.

> **A migração para PostgreSQL NÃO entra neste deploy.** Ela está pronta e
> testada, mas `DB_PROVIDER` continua em `mysql`. Trocar de banco é uma decisão
> separada, com janela própria. Ver a última seção.

---

## 0. Antes de tudo: medir o alcance de um dos bugs

Uma das correções conserta o login de usuários herdados do backend PHP. Vale
saber quantos estão afetados **antes** de subir, porque isso muda a urgência e
o que comunicar ao suporte:

```sql
SELECT LEFT(senha, 4) AS prefixo, COUNT(*) AS usuarios
FROM users GROUP BY prefixo;
```

- Linhas com `$2y$` → esses usuários **não conseguem entrar hoje**. Provavelmente
  já abriram chamado dizendo "minha senha não funciona".
- Só `$2b$` → o bug existe, mas ninguém foi atingido ainda.

---

## 1. Variáveis de ambiente

**Isto deixou de ser trabalho manual.** As três variáveis abaixo estavam neste
roteiro porque viviam só no `docker-compose.yml` da VPS, fora do git. Agora
estão no [`docker-compose.yml`](../docker-compose.yml) versionado, com padrão
seguro — sobem junto com o código e não há o que digitar no servidor.

O que ficou embutido, e por quê:

| Variável | Valor | Motivo |
|---|---|---|
| `connection_limit=32&pool_timeout=20` | na `DATABASE_URL` | o padrão do Prisma são ~9 conexões contra as 151 que o MariaDB aceita; as requisições enfileiram com a CPU ociosa |
| `TZ` | `America/Sao_Paulo` | o "hoje" da agenda, do vencimento e da régua sai do fuso do processo |
| `DB_PROVIDER` | `mysql` | é o corte para o PostgreSQL; **não mexer neste deploy** |

Todas aceitam sobreposição pelo `.env` da VPS (`DB_POOL_LIMIT`, `TZ`,
`DB_PROVIDER`) caso precise ajustar sem editar o compose.

Confira o resultado antes de subir — o compose imprime os valores já
interpolados:

```bash
docker compose config | grep -E "DATABASE_URL|TZ:|DB_PROVIDER"
```

---

## 2. Banco de dados

### 2.1 Índices em `last_positions`

As duas consultas mais quentes do rastreamento faziam varredura completa
(`EXPLAIN` confirmava `type: ALL`). Aplicar:

```
backend-node/prisma/sql/2026-08-13-indices-last-positions.sql
```

É aditivo: cria dois índices, não altera coluna nem dado. Pode rodar com o
sistema no ar.

### 2.2 Colunas e tabelas dos dois gates novos

Os gates de SMS e de cobrança Asaas entraram depois da primeira versão deste
roteiro e trazem DDL própria. Aplicar os dois, nesta ordem:

```
docker/mariadb/seeds/sms_create.sql     # cria sms_queue
docker/mariadb/seeds/asaas_gate.sql     # clients.provider_customer_id,
                                        # payments.provider / provider_id
                                        # + UNIQUE (provider, provider_id)
```

```bash
docker exec -i rastor-db mariadb -u root -p"$DB_ROOT_PASSWORD" \
  < docker/mariadb/seeds/sms_create.sql
docker exec -i rastor-db mariadb -u root -p"$DB_ROOT_PASSWORD" \
  < docker/mariadb/seeds/asaas_gate.sql
```

Os dois são idempotentes e aditivos — só criam o que falta.

> **Não rode `deploy/vps/run-seeds.sh` em produção.** É o único lugar que
> chama esses dois arquivos, mas ele existe para montar o showroom: começa por
> `showroom_cleanup.sql` e despeja centenas de clientes fictícios. Em produção,
> os dois `.sql` avulsos, como acima.

O índice único de `payments` é o que impede pagamento duplicado — o Asaas
reenvia o mesmo webhook até receber `200`. Se a base já tiver linhas com
`provider` e `provider_id` repetidos, o `ALTER` falha; as colunas são novas,
então o esperado é que não haja nenhuma. Para confirmar antes:

```sql
SELECT provider, provider_id, COUNT(*) FROM payments
WHERE provider_id IS NOT NULL
GROUP BY provider, provider_id HAVING COUNT(*) > 1;
```

### 2.3 `rate_limits`

A tabela passou a ser modelada no schema em vez de criada em tempo de execução.
Em produção ela **já existe** (era criada automaticamente), então não há
migração a fazer — só confira que existe:

```sql
SHOW TABLES LIKE 'rate_limits';
```

Se não existir, crie a partir do schema Prisma antes de subir: o login agora
depende dela para o rate limit. A política é *fail-open* (falha de banco não
tranca o usuário), então a ausência não derruba o sistema — apenas desliga a
proteção silenciosamente.

---

## 3. nginx

O bloco que serve `/uploads/` deixou de expor a pasta de anexos financeiros.
A mudança **está no git** (`docker/nginx/conf.d/rastor.conf`), mas exige
recarregar o container:

```bash
docker compose restart web
# conferir que a configuração é válida antes:
docker compose exec web nginx -t
```

Sem isso, comprovantes de pagamento e notas fiscais continuam acessíveis por
URL direta, sem autenticação — e a rota autenticada nova conviveria com o
caminho antigo ainda aberto.

### 3.1 Quem consumia o caminho antigo

Fechar `/uploads/payouts/` quebra quem linkava direto. Dois consumidores:

**Painel web — já corrigido.** `Fechamentos.jsx` usava `<a href={comprovante_url}>`.
Como a rota nova exige o token e o navegador não envia cabeçalho num link
comum, o botão passou a buscar o arquivo pelo cliente HTTP (que injeta o token)
e disparar o download a partir do blob. **O build do frontend precisa subir
junto com o backend** — não adianta subir só a API.

**App mobile — corrigido, mas não executado.** `FechamentosScreen.tsx` fazia
`Linking.openURL('https://painel.rastor.com.br' + comprovante_url)`. Não há
como mandar `Authorization` num link comum, então o arquivo passou a ser
baixado com o token e entregue ao visualizador nativo
(`mobile/src/services/anexos.ts`).

Duas dependências novas, ambas do próprio Expo: `expo-file-system` e
`expo-sharing`. Como são módulos nativos, **não entram por atualização OTA** —
exigem um build novo do app.

O que dá para afirmar: `tsc --noEmit` limpo, e a rota que o app chama tem
teste provando que devolve o arquivo para o dono. O que **não** dá: não
executei o app. Vale abrir um fechamento com anexo antes de publicar na loja.

Enquanto o build novo não sai, os aparelhos com a versão antiga ficam com o
botão de anexo quebrado. É o custo de fechar a pasta — a alternativa era
manter comprovante financeiro aberto na internet.

---

### 3.2 O painel estava apontando para `/rastor/` — corrigido

Achado ao preparar este deploy, e ele sozinho derrubaria o painel inteiro.

O commit `cb29d91` ("configure development environment") passou o painel a
viver sob um prefixo: `base: '/rastor/'` no Vite e `basename="/rastor"` no
`BrowserRouter`. O build gerado a partir dali pede
`/rastor/assets/index-*.js`.

O nginx de produção serve o painel na **raiz** do domínio — `root .../public`,
com os assets casando em `location ~* ^/assets/`. Um pedido a
`/rastor/assets/...` não casa com nada, cai no fallback do SPA e o navegador
recebe `index.html` no lugar do JavaScript: tela branca, e nas ferramentas de
desenvolvedor o clássico *"Expected a JavaScript module but the server
responded with text/html"*.

Revertido: `base: '/'`, `BrowserRouter` sem `basename`, e o painel reconstruído
(`index-CBdjzjB6.js`, já contendo as páginas de SMS e Asaas). Os três bundles
antigos foram removidos de `public/assets/` — o Vite roda com
`emptyOutDir: false` e eles ficavam acumulando.

Se o painel for mesmo servido sob um prefixo em algum ambiente, os **três**
lugares precisam concordar: `base` do Vite, `basename` do router e a
`location` do nginx. Hoje os três dizem raiz.

---

## 4. Subir o código

```bash
cd /opt/rastor
git fetch && git checkout melhorias/auditoria-2026-08-13   # ou o merge em master
docker compose build api
docker compose up -d api web
docker compose logs -f api
```

O painel não precisa de build no servidor: o bundle está versionado em
`public/assets/` e o nginx o serve por volume. O `git checkout` já o traz.

O `build` agora gera os dois clientes Prisma (MariaDB e PostgreSQL), então
demora um pouco mais. Isso não muda o banco em uso — quem decide é
`DB_PROVIDER`, que continua em `mysql`.

---

## 5. Verificação pós-deploy

Na ordem, porque cada uma depende da anterior:

| # | O que verificar | Como | Esperado |
|---|---|---|---|
| 1 | API no ar | `GET /api/health` | `200`, `db.ok = true` |
| 2 | Login da base PHP | entrar com um usuário `$2y$` | entra |
| 3 | Rate limit ligado | 6 tentativas com senha errada | a 6ª devolve `429` |
| 4 | Pool aplicado | `SHOW STATUS LIKE 'Threads_connected'` sob uso | acima de 10 |
| 5 | Agenda no dia certo | abrir a agenda de hoje | mostra as OS de **hoje** |
| 6 | Anexo protegido | `/uploads/payouts/<arquivo>` no navegador | `404` |
| 7 | Anexo pela API | `GET /api/payouts/:id/comprovante` autenticado | baixa o arquivo |
| 8 | Log de acesso negado | `docker compose logs api \| grep acesso_negado` | aparece nas tentativas |
| 9 | Painel carrega | abrir `https://painel.rastor.com.br` com o cache limpo | entra; o JS vem de `/assets/`, **não** de `/rastor/assets/` |
| 10 | Páginas novas | menu do tenant | aparecem **SMS** e **Asaas** |
| 11 | Fuso do container | `docker compose exec api date` | horário de Brasília |

---

## 6. Rollback

Cada commit é um ponto de recuperação com build e testes verdes. Para voltar:

```bash
git checkout master
docker compose build api && docker compose up -d api web
```

As mudanças de banco **não precisam ser revertidas**: os índices são aditivos e
o `rate_limits` já existia. Reverter o código é suficiente.

---

## 7. O que este deploy corrige

| Correção | Sintoma que some |
|---|---|
| bcrypt `$2y$` | usuário herdado do PHP não conseguia entrar |
| Dia civil (6 pontos) | agenda mostrava o dia seguinte; régua de cobrança agia 1 dia antes, incluindo o bloqueio de veículo; portal cobrava multa de fatura que vencia no próprio dia |
| Rate limit no login | força bruta sem freio |
| Anexos financeiros | comprovante e NF acessíveis sem autenticação |
| Ranking de vendedores | vendedor sem usuário vinculado somava as vendas da empresa toda |
| Pool + dashboard | p95 a 150 usuários: 4.974 ms → 1.922 ms; capacidade 25 → 75 usuários |
| `/tracking/positions` | resposta sem teto (crescia com a frota) |
| payouts | duplicata dava "erro interno"; DELETE dizia "removido" sem remover |

---

## 8. A migração para PostgreSQL (deploy separado)

A suíte passa nos dois bancos a cada push, e o CI prova isso — mas **rodar em
produção exigia três coisas que não existiam**, e que este deploy leva junto.
Nenhuma delas muda o comportamento enquanto `DB_PROVIDER` for `mysql`; elas só
tiram o corte do terreno do improviso.

**A imagem passou a gerar os dois clientes Prisma.** O `Dockerfile` rodava só
`npx prisma generate`, que usa o schema padrão (MariaDB). O código carrega o
cliente do PostgreSQL por import dinâmico de
`node_modules/.prisma/client-postgres` — caminho que não existia na imagem.
Trocar a variável em produção **derrubaria a API no boot**, e o erro apareceria
exatamente na hora do corte, com o sistema fora do ar e ninguém entendendo por
quê. Agora são dois `generate`, como o CI já fazia.

**O compose ganhou o serviço `postgres`, atrás de um profile.** Não sobe com o
resto — é preciso pedir:

```bash
docker compose --profile postgres up -d postgres
```

Enquanto `DB_PROVIDER=mysql`, o container é inerte e a API nem abre conexão com
ele. É de propósito: o corte tem que ser uma decisão, não efeito colateral de
um `docker compose up`. A senha vem de `PG_PASSWORD` no `.env` e **não tem
default** — sem ela a imagem se recusa a subir, que é o comportamento certo.

**O migrador não copiava duas tabelas.** Comparando os 61 models do schema com
a ordem de cópia, faltavam `sms_queue` e `rate_limits` — e o filtro pulava em
silêncio, com a conferência final ainda dizendo que as contagens batiam, porque
ela só compara o que está na lista. `sms_queue` entrou na ordem; `rate_limits`
entrou numa lista de descartáveis, com o motivo escrito (contador de tentativas
de login, validade de minutos). E foi adicionada uma checagem que compara a
lista com o schema: tabela esquecida e vazia vira aviso, **tabela esquecida com
linhas dentro aborta a migração** em vez de perder dado em silêncio.

### A receita

1. `docker compose --profile postgres up -d postgres`
2. `npx prisma db push --schema prisma/schema.postgres.prisma`
3. `node tools/migrar-dados-para-postgres.mjs` — copia respeitando as chaves
   estrangeiras e ressincroniza as sequências de id.
4. `node tools/migrar-dados-para-postgres.mjs --conferir` — compara contagens
   tabela a tabela.
5. Trocar `DB_PROVIDER` para `postgres` no `.env` e `docker compose up -d api`.

Não há DDL manual do lado do PostgreSQL: os dois gates novos já estão em
`schema.postgres.prisma`, então o `db push` do passo 2 cria `sms_queue` e as
colunas do Asaas. Os `.sql` da seção 2.2 são só do MariaDB.

**Voltar atrás é trocar a variável de volta e reiniciar** — o MariaDB continua
intacto e populado. É a razão de os dois conviverem.

Antes do corte, três coisas:

- **Credenciais do PostgreSQL.** No ambiente local são as mesmas do MariaDB e
  têm 4 dígitos. Gerar credencial forte antes de qualquer exposição.
- **Os módulos ainda sem teste.** O SQL deles já é portável, mas o
  comportamento não foi exercitado. Foi exatamente assim que 10 relatórios
  quebrados passaram despercebidos — o `HAVING` de `payouts` só apareceu quando
  o teste foi escrito.
- **A janela.** Trocar de banco entre o piloto e o lançamento concentra dois
  riscos na mesma semana. A recomendação segue sendo subir a auditoria e cortar
  o banco em seguida, na mesma semana mas não no mesmo comando: se o login
  falhar depois de subir tudo junto, não dá para saber se foi o bcrypt, o pool
  ou o banco novo.
