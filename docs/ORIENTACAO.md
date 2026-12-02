# Orientação para trabalhar no RASTOR

> As regras de quem mexe neste projeto. Cada uma existe por causa de um defeito
> que já aconteceu aqui — o motivo vem junto, com `arquivo:linha`, para que
> ninguém precise aceitar regra por autoridade.
>
> Escrito em 19/08/2026, a partir da revisão em [`revisao-2026-08/`](revisao-2026-08/).
> **Quando código e documento divergirem, o código vence** — e o documento é
> corrigido no mesmo commit que revelou a divergência.
>
> Revalidado contra o código em 16/09/2026 (ver `docs/VALIDACAO-DOCUMENTACAO-2026-09-16.md`):
> §0, §2.2, §4, §5.2, §8, §8.1, §9 e §10 foram ajustados ao estado atual.

---

## 0. O mínimo para não se perder

O RASTOR é um **ERP SaaS multi-tenant** para empresas de rastreamento veicular.
Ele **não recebe posição de GPS**: ele conversa por API com a plataforma de
rastreamento (Traccar/TrackMax) e cuida de cliente, contrato, fatura, ordem de
serviço, cobrança e relatório.

Quem está em produção:

| Pasta | O que é | Estado |
|---|---|---|
| `backend-node/` | API Node 22 + TypeScript strict + Express 5 + Prisma 5 | **Em produção.** É aqui que se mexe |
| `frontend/` | Painel React 19 + Vite. O build sai em `public/` | **Em produção** |
| `public/` | Saída do build do frontend, **versionada** (ver §7.3) | Servida pelo nginx |
| `mobile/` | App React Native + Expo | Existe, sem testes, **não publicado** |
| `api/` | Backend PHP da era cPanel | **Morto.** Nenhum container o serve. Não mexa |
| `docs/` | Documentação técnica | Revalidada em 16/09/2026; mapa exaustivo em `docs/arquitetura/` |
| `memory/` | Diários de sessão de IA | **Não é documentação.** Ver §10 |

Rodar local está em [`ONBOARDING-DEV.md`](ONBOARDING-DEV.md) §2
(repositório `alfredo1995/rastor-rastreamento-veicular`, branch `main`).

---

## 1. Antes de escrever qualquer linha

Nesta ordem. A maior parte do retrabalho aqui veio de pular esta seção.

1. **Procure o que já existe.** `grep` pelo nome do conceito, não só pelo nome
   do arquivo. Já houve duas implementações da montagem do cliente de WhatsApp
   e duas do bloqueio de rastreador, cada par divergindo no primeiro campo novo.
2. **Veja o padrão do módulo vizinho.** Este projeto tem dois padrões
   convivendo (§3.1). Siga o do módulo que você está tocando, não o seu favorito.
3. **Leia os testes daquele módulo.** Eles dizem o que já está garantido. Em
   `seguranca.*.test.ts` está o que **não pode** quebrar.
4. **Confira o banco.** `prisma/schema.prisma` é a estrutura; `prisma/sql/` são
   os deltas. Os dois podem discordar (§5.2).
5. **Só então implemente.**

Não crie uma segunda arquitetura porque não achou a primeira em cinco minutos.

---

## 2. Regras invioláveis

Estas não têm exceção. Quebrar qualquer uma delas já causou incidente.

### 2.1 Toda consulta que toca dado de empresa filtra por `tenant_id`

Não existe escopo automático. Não há `prisma.$extends` nem `$use` — o
`tenant_id` é escrito **à mão em cada query**, e aparece 802 vezes em `src/`
justamente por isso.

```ts
// ERRADO — a porta de dois IDOR corrigidos em 19/08/2026
prisma.device_models.findUnique({ where: { id } })

// CERTO
prisma.device_models.findFirst({ where: { id, tenant_id: tid } })
```

**`findUnique` por id é sempre suspeito.** Por definição ele ignora o tenant.

Vale também para **id que chega no corpo**, não só na URL. Em
`vehicle-assembly.service.ts` os ids de veículo, rastreador e chip vinham no
`body` e nunca eram conferidos: a montagem gravava na base da concorrência e
devolvia placa, IMEI, ICCID e nome de cliente da vítima. As checagens de "já
está ocupado" filtravam por tenant e por isso **não achavam nada** — o que
fazia o fluxo seguir adiante em vez de barrar.

Quando negar, use a mesma mensagem de "não encontrado" que um id inexistente
produz. Quem sonda ids não deve distinguir "existe, mas é de outro" de "não
existe".

### 2.2 Segredo não entra no repositório

Nem em `.sql` de seed, nem em `.sh` de deploy, nem em `.md`, nem em comentário.

Já aconteceu: a versão de `deploy/vps/deploy.sh` anterior a 21/08/2026 **reescrevia a senha do super_admin a
cada deploy** para um valor que está no próprio repositório — anulando a
proteção que `prisma/seed-base.mjs` fazia certo. (O `deploy.sh` atual não sobrescreve senha de quem já existe, e em produção o seed recusa rodar sem senha forte vinda de fora.) E `public/debug.php`
era servido em texto puro no domínio de produção com o token dele dentro.

Configuração nova vai para `backend-node/src/config/env.ts` (validada por Zod,
falha no boot se faltar) **e** para `.env.docker.example`, que é o molde de
produção — os dois são conferidos entre si, e contra o `docker-compose.yml`,
por `src/config/contrato-de-ambiente.test.ts`.

`deploy/vps/.env.production.example` **não existe mais** (31/08/2026): era um
segundo molde, com 13 das 63 variáveis, sem `APP_URL` nem `PG_*`, e com o
domínio da primeira empresa gravado no `CORS_ALLOWED_ORIGINS`. Dois moldes para
a mesma coisa divergem, e o que divergiu foi justamente o que ficava na pasta
que quem instala abre. Quem gera `.env` de produção hoje é
`deploy/vps/gen-secrets.sh`, e o que ele escreve é cobrado por
`src/config/portabilidade.test.ts`.

### 2.3 Variável nova entra em TRÊS lugares

O bloco `environment:` do serviço `api` **enumera as variáveis uma a uma**. O
que não estiver ali não chega ao container, por mais que exista no `.env` — e
o código cai no default **em silêncio**, que é a pior forma de uma chave
falhar. Aconteceu com as `WORKER_*`: ligar a régua pelo `.env` não teria efeito
nenhum, e quem procurasse o defeito procuraria na régua.

Os três, sempre:

| Onde | Para quê |
|---|---|
| `backend-node/src/config/env.ts` | validar e dar o valor ao código |
| `docker-compose.yml`, bloco `environment:` | fazer chegar ao container |
| `.env.docker.example` | quem instala descobrir que ela existe |

`src/config/contrato-de-ambiente.test.ts` compara as três listas e reprova o
commit se divergirem. Ele existe porque a conferência era manual e, por isso,
não acontecia: em 21/08/2026 havia **dezesseis** variáveis usadas pelo compose
e ausentes do molde, entre elas `DB_PROVIDER`, `PG_USERNAME`, `PG_PASSWORD` e
`PG_DATABASE` — as quatro necessárias para instalar sobre PostgreSQL, que é o
banco de produção.

**Ninguém lê `process.env` fora do `env.ts`.** Lá a variável é validada e a API
falha no boot se estiver errada; fora de lá, ela chega `undefined` e o sistema
sobe quebrado. Há teste que reprova (`portabilidade.test.ts`).

### 2.3.1 Nada que identifique UMA instalação fica no código

Domínio, IP, caminho de servidor, nome de empresa: tudo isso muda de uma
instalação para outra. Vai para variável de ambiente.

Link enviado ao cliente final monta-se com `core/url-publica.ts`, que lê
`APP_URL`. Até 21/08/2026 o domínio estava escrito dentro de três funções — a
mensagem da régua, o convite do NPS e o link de indicação. Numa segunda
instalação o cliente receberia o link do painel da **primeira empresa**, com o
texto válido e a página abrindo normalmente. Nenhum teste pegaria; só um
cliente ligando.

### 2.4 Mudança de estrutura de banco entra nos DOIS schemas e num delta

Todo ajuste de estrutura tem **duas** partes, e faltar uma quebra de um lado só:

1. **os dois schemas Prisma** (`schema.prisma` e `schema.postgres.prisma`) —
   é o que uma instalação nova recebe pelo `prisma db push`;
2. **um arquivo em `prisma/sql/`** — é o que os bancos que já existem recebem.

O arquivo: nome `AAAA-MM-DD-assunto.sql`, aditivo, **reaplicável**
(`IF NOT EXISTS`), com cabeçalho explicando o **motivo**, e a primeira linha
declarando o dialeto:

```sql
-- dialeto: postgres        (ou mysql, ou ambos)
```

Sem essa linha o migrador recusa o arquivo e o teste
`src/config/portabilidade.test.ts` reprova o commit. O motivo é concreto: em
21/08/2026 descobriu-se que **13 dos 19 deltas eram MySQL puro** (`AFTER`,
`UNSIGNED`, `ADD INDEX`) e quebravam no PostgreSQL — o banco de produção — e
nada no arquivo dizia qual era qual.

**Aplicar é `npm run db:migrar`** (`prisma/migrar.mjs`), que faz parte do
`deploy.sh`. Ele registra o que já entrou em `schema_migrations` e marca como
`nao_aplicavel` o delta de outro dialeto, para não retentar sempre.

Delta já aplicado **não se reescreve**. O migrador avisa quando o arquivo mudou
depois de aplicado, porque isso significa dois bancos com o mesmo registro e
estruturas diferentes. Para mudar de novo, crie outro arquivo.

#### `prisma/sql/repetiveis/` — o que o `db push` desfaz

`prisma db push` reconcilia o banco com o schema e **apaga o que não conhece**.
Coisas que o schema Prisma não sabe expressar somem a cada deploy:

- índice sobre expressão (`CREATE UNIQUE INDEX ... ON users (LOWER(email))`);
- coluna gerada (`GENERATED ALWAYS AS ... STORED`);
- índice parcial.

Elas vivem em `prisma/sql/repetiveis/`, rodam **depois** do push e **a cada**
execução do migrador. Precisam ser idempotentes.

Não é teórico: `vehicles.sem_placa` era coluna gerada no MariaDB e virou coluna
comum no corte para o PostgreSQL. Os valores congelaram, e todo veículo
cadastrado desde então entrava com ela nula — o veículo 403, com placa,
aparecia depois dos 91 sem placa na listagem. Um ano assim e ninguém
relacionaria a causa ao efeito.

### 2.5 Não altere contrato sem procurar quem consome

Antes de mudar nome de campo, tipo, endpoint, status HTTP, formato de data ou
shape de payload, procure em: `frontend/`, `mobile/`, integrações, webhooks e
os testes de contrato (`nucleo.contratos.test.ts`,
`relatorios.portabilidade.test.ts`). O app mobile aponta para a **mesma API de
produção** e não é publicado junto com o painel — quebrar contrato derruba o
app de quem já instalou.

### 2.6 O que roda **fora** da aplicação também segue `DB_PROVIDER`

Existem dois bancos de pé: PostgreSQL (produção, `rastor-pg`) e MariaDB
(`rastor-db`, plano de volta, sem escrita nova). Quem decide é `DB_PROVIDER`
no `.env` — mas só a aplicação lê essa variável sozinha.

Script de backup, watchdog, rotina de manutenção, consulta manual: **todos
precisam ler `DB_PROVIDER` também**, senão trabalham no banco errado com cara
de sucesso.

Não é hipótese. No dia do corte, o backup das 3h continuou rodando
`mysqldump`: todo dia ele salvaria, sem erro nenhum, um banco que não recebe
mais escrita — e o de produção ficaria sem backup, sem nada indicando isso. A
falha só apareceria no dia do restore.

A pergunta a fazer antes de escrever qualquer rotina que toque o banco: *se
alguém trocar `DB_PROVIDER` amanhã, isto passa a mentir?* Se passa, leia a
variável.

---

## 3. Como o código é escrito aqui

### 3.1 Os dois padrões que convivem

| Padrão | Quantos módulos | Quando usar |
|---|---|---|
| `routes` + `controller` + `service` | 16 | Módulo com regra de negócio |
| Tudo dentro de `.routes.ts` | 35 | Herança. Não crie mais |

35 dos 52 arquivos de rota falam com o Prisma direto. É por isso que a
complexidade se concentra ali — `integrations.routes.ts:179` tem complexidade
**45**, e `reports.routes.ts:234` calcula MRR, LTV, CAC e cohort em 153 linhas
dentro de um handler HTTP.

**Regra prática:** ao mexer num módulo sem service, extraia o pedaço que você
está tocando. Não refatore o módulo inteiro de uma vez, e não deixe regra nova
dentro da rota. Regra de negócio precisa ser chamável por um worker e testável
sem subir o Express — foi exatamente por isso que `dunning.worker.ts` teve de
nascer separado.

### 3.2 Nome diz o que é

```ts
const veiculosAtivos = veiculos.filter(v => v.ativo)   // sim
const d = ..., x = ..., tmp = ..., res2 = ...          // não
```

Função com nome que não explica o comportamento (`handleData`, `processar`,
`execute`) é sinal de que ela faz mais de uma coisa.

### 3.3 Comentário explica *por quê*, nunca *o quê*

Este projeto acerta nisso e vale preservar. O bom exemplo é
`workers/agendador.ts:4-31`: explica por que o agendador está dentro da API e
não no crontab, e o que se abre mão com isso.

```ts
// ruim
counter++   // soma 1

// bom
// O aparelho reenvia posições antigas ao recuperar conexão. Por isso a
// ordenação usa o timestamp do GPS, não o horário de recebimento.
```

Comentário longo é bem-vindo quando registra uma **decisão**. Comentário que
narra o código é ruído.

### 3.4 Erro nunca some

Nada de `catch {}` vazio — há 4 no frontend e a consulta de CNPJ/CEP falha sem
sinal nenhum para o usuário. Se você engole uma exceção de propósito, o
`catch` leva um comentário dizendo por quê.

Use `errors.*` de `core/response.ts` para distinguir validação, autenticação,
autorização, não encontrado, conflito e erro externo. Erro interno não vai para
o cliente com stack trace.

### 3.5 Frontend: formatação vem de `utils/`

`utils/formatting.js` e `utils/ui.jsx` existem, e só 8 de 67 arquivos os usam.
Há 11 cópias de `fmtBRL` e as casas decimais **já divergem** entre
`Reports.jsx` e `Strategic.jsx` — duas telas mostram o mesmo número diferente.
Ao tocar numa página, migre-a.

---

## 4. Testes

Rodar: `cd backend-node && npx vitest run` — **~187 arquivos `*.test.ts` (na casa de 1.900 casos, contagem aproximada em 16/09/2026), exigem um banco local
populado** (receita em `ONBOARDING-DEV.md`). O CI (`.github/workflows/ci.yml`) roda **só em PostgreSQL** desde 19/08/2026 — a matriz com MariaDB foi removida (o motivo está no próprio `ci.yml`).

Rodar contra o banco de produção (PostgreSQL) é o que vale: foi assim que
apareceram os três defeitos que só existiam num dos lados — `ON CONFLICT` não
aceita atingir a mesma linha duas vezes, `timestamp` não aceita texto sem cast,
e o driver escreve `Date` em hora local. Antes do corte, os três passavam.

Teste obrigatório quando você mexer em:

1. autenticação e autorização
2. **isolamento entre empresas** — o teste vive em `seguranca.multitenant.test.ts`
3. regra financeira (fatura, comissão, régua)
4. comando que age no veículo do cliente
5. integração externa

Escreva o teste sobre **comportamento**, não para subir percentual. E ao
corrigir um defeito de isolamento, o teste confere **no banco** que o dado do
vizinho não mudou — resposta HTTP negada não prova que nada foi gravado.

Duas armadilhas conhecidas: os testes de IDOR varrem ids **na URL** (não pegam
id vindo no corpo), e o fixture `dois-tenants.ts` não cria todos os recursos —
`device_models` não estava lá, e foi por isso que aquele IDOR passou.

Frontend e mobile **não têm teste nenhum**. O CI só faz `build` do frontend e `tsc --noEmit` do mobile, além de `npm audit`.

---

## 5. Banco de dados

### 5.1 O que é fonte da verdade

**Dois arquivos, e mudança de estrutura vai nos dois:**

- `prisma/schema.postgres.prisma` — o banco de produção desde 19/08/2026
- `prisma/schema.prisma` — MariaDB, o plano de volta

A imagem gera os dois clientes (ver `Dockerfile`), justamente para que trocar
`DB_PROVIDER` não derrube a api no boot por falta de cliente gerado.

Manter só um atualizado tem custo concreto: na migração para PostgreSQL, uma
única coluna (`geofences.area_plataforma`) existia num schema e não no outro,
e foi o que travou a migração no meio. Uma coluna, em 66 modelos.

### 5.2 O que discorda dele hoje

- Os schemas Prisma declaram poucas relações (4 `@relation` em `schema.postgres.prisma`). As chaves estrangeiras reais vivem em `prisma/sql/repetiveis/03-chaves-estrangeiras.sql` e `04-chaves-estrangeiras-do-fluxo.sql`, **reaplicadas a cada `db:migrar`** porque o `db push` as desfaz.
- Unicidade de identidade (placa, IMEI, CPF/CNPJ normalizados) é índice sobre expressão em `prisma/sql/repetiveis/06-unicidade-de-identidade.sql` — também reaplicado a cada migração. ICCID tem `@@unique([tenant_id, iccid])` no schema.
- Entre o `db push` e o migrador, por alguns segundos, esses índices e FKs não existem: por isso o `deploy.sh` roda os dois em sequência, sempre.

O que o schema Prisma consegue expressar: **declare no schema**. O que não consegue: `prisma/sql/repetiveis/`.

### 5.3 Índice

Consulta nova que filtra por `(tenant_id, algo)` precisa de índice composto.
`statusCounts` roda em 16 listagens e nenhuma tem `(tenant_id, status)`.

---

## 6. Commits

**Conventional Commits, em português.** Os últimos commits do repositório são o
padrão a seguir:

```
tipo(escopo): o que mudou, em uma linha

Por que mudou. Qual defeito isso corrige, ou qual necessidade atende.
O que se abriu mão. O que ficou de fora.
```

Tipos: `feat` `fix` `refactor` `docs` `test` `perf` `security` `chore` `build` `ci`

- Um commit = uma mudança lógica. Não misture frontend, backend, banco e
  documentação de assuntos diferentes no mesmo commit.
- Nada de `update`, `ajustes`, `teste`, `funcionando`.
- **Antes de commitar:** `npx tsc --noEmit`, `npx eslint src`, `npx vitest run`.
  E confira o `git status` — já houve commit cuja mensagem descrevia uma
  alteração no nginx que não estava no índice.

O histórico começa em 18/08/2026 com uma importação de 550 arquivos. `git blame`
não serve para nada anterior a isso — não perca tempo.

---

## 7. Publicar

### 7.1 O fluxo real

```bash
git archive HEAD | ssh rastor-tec "tar -x -C /opt/rastor"
ssh rastor-tec "cd /opt/rastor && docker compose up -d --build api"
```

Acesso e detalhes do servidor em `memory/vps_acesso.md`.

### 7.2 O que conferir **antes** de enviar

Mais de uma pessoa publica neste servidor, e `tar -x` **não apaga nada**.

1. Compare os `.ts` da VPS com os do **archive** (não com o working tree: no
   Windows ele tem CRLF e dá dezenas de falsos positivos).
2. Havendo divergência que não é sua, **pergunte antes de sobrescrever**.
3. Arquivo removido no commit precisa ser apagado **explicitamente** no
   servidor. O deploy não faz isso — foi assim que `debug.php` continuou
   público depois de deletado do repositório.
4. Mudança de banco: backup da tabela antes.

### 7.3 O bundle do frontend é versionado de propósito

`vite.config.js` aponta `outDir: '../public'`, e `public/` está no git porque o
deploy é `git archive`. Então:

- mudou tela → **rode o build e commite o bundle**, senão o painel publicado
  fica diferente do fonte (já aconteceu em 3 commits);
- o bundle antigo **sai** no mesmo commit, e é removido à mão no servidor.

### 7.4 Depois de publicar, verifique

Health, as rotas novas (401 = existe, 404 = não subiu), o bundle servido, e os
**vizinhos do host** — `tec.trackmax.com.br` e `portal-tags.trackmax.com.br`
compartilham o mesmo nginx.

---

## 8. Coisas que agem sozinhas

O agendador roda **dentro do processo da API** (`workers/agendador.ts`), com
tick de 10s e sem lock distribuído (uma réplica só). Estado visível em **Gestão → Automações** e em `GET /api/admin/observabilidade/workers`.

| Job | Padrão no código | Produção (levantamento 16/09/2026) | Por quê |
|---|---|---|---|
| `fila-whatsapp` | **ligado** | desligado | Só entrega o que já foi decidido; não faz nada sem integração ativa |
| `sync-posicoes` | **ligado** | desligado | Só faz `GET` na plataforma; não altera a base do cliente |
| `sync-eventos` | **ligado** | desligado | Só faz `GET` e grava em `tracking_events` |
| `fila-plataforma` | **ligado** | ligado | Repete escrita que falhou por queda; inerte com `TRACKING_SOMENTE_LEITURA` |
| `vigia` | **ligado** | ligado | Só conta e alerta (Telegram + e-mail) |
| `conferir-cobrancas` | **ligado** | ligado | Só consulta o gateway e corrige status |
| `ipca` | **ligado** | ligado | Importa o IPCA do IBGE |
| `retencao-de-dados` | **ligado** | ligado | Apaga dado pessoal além da retenção da empresa |
| `sync-cadastros` | desligado | desligado | Escreve cliente, veículo e geocerca vindos da plataforma |
| `regua-cobranca` | desligado | desligado | **Cobra, bloqueia rastreador e cancela cliente** |
| `faturas-recorrentes` | desligado | desligado | **Cria fatura em nome da empresa** |
| `emitir-cobrancas` | desligado (`FATURAS_EMITEM_COBRANCA`) | desligado | **Emite cobrança no gateway** |

**A regra de ligar:** job que só lê ou só entrega pode nascer ligado. Job que
**age para fora** nasce desligado, porque a primeira execução alcança todo o
passivo de uma vez e não existe desfazer.

### 8.1 Fora do processo: o crontab da VPS

Nem tudo cabe dentro da API — o que precisa funcionar **quando a API está
fora** não pode morar dentro dela. Três itens, em `scripts/cron.d-rastor` (instalado à mão em `/etc/cron.d/rastor`, não no crontab do root, que é compartilhado):

| Quando (relógio do **host**, Berlim) | O quê | Por quê aqui e não no agendador |
|---|---|---|
| 03:15 diário | `scripts/backup-banco.sh` | Backup que depende da API viva é backup que falta justamente no dia em que ela cai |
| 03:40 domingo | `scripts/testar-restauracao.sh` | Prova que o backup restaura |
| a cada 5 min | `scripts/vigia.sh` | Quem avisa que a API caiu não pode ser a API |

**Os horários são do fuso do host (CEST/CET), não de Brasília.** `CRON_TZ` não funciona no cron do Ubuntu e há teste que o reprova (`src/config/agendamento-do-host.test.ts`). A cópia externa do backup é cifrada com GPG (`BACKUP_REMOTO_CIFRADO` + `BACKUP_CHAVE_ARQUIVO`); a variável antiga `BACKUP_REMOTO` é recusada.

O vigia confere API e banco, painel, containers, **idade da última posição**,
disco e backup recente. Avisa no journal (`journalctl -t rastor-vigia`) e, se
`ALERTA_WEBHOOK` estiver no `.env`, por POST.

A posição está ali porque é a falha que ninguém enxerga: mapa parado tem
exatamente a cara de mapa atual.

**O cron chama os scripts por `bash script.sh`, e não pelo caminho executável.** Todo `git archive | tar -x` reescreve o arquivo com o modo do
repositório, e o bit `+x` já se perdeu duas vezes assim (deixando o sistema sem vigia). Chamando pelo interpretador, o modo do arquivo deixa de importar.

Há uma trava global, `TRACKING_SOMENTE_LEITURA`. Ligada, nenhum `PUT`/`POST`/
`DELETE` sai para a plataforma de rastreamento. Ela existe porque lá o `PUT` é
substituição total do objeto, sem desfazer. **Mantenha ligada** enquanto o
sistema apontar para a base de um cliente real.

---

## 9. Armadilhas conhecidas deste projeto

As que já custaram tempo de alguém:

| Armadilha | O que acontece |
|---|---|
| **Texto no PostgreSQL diferencia maiúsculas** | O MariaDB não (collation `_ci`). É a armadilha mais cara deste projeto — ver 9.1 |
| Coluna `DATE` do MariaDB | Vem ancorada em meia-noite UTC. Comparar com data local escorrega **um dia** em todo o Brasil. Use sempre `core/dates.ts` |
| `Router.use(mw)` sem path | Captura **todas** as requisições `/api/*`, não só as do router. Já derrubou 37 rotas de uma vez. Sempre `Router.use('/prefixo', mw)` |
| Tela que mostra dado velho | Mapa parado tem a mesma cara de mapa atual. Toda tela de dado que envelhece precisa dizer **quando** foi atualizado |
| `TZ` sem `tzdata` na alpine | Container roda em UTC calado, e "o dia de hoje" fica errado |
| Service worker | Hoje `public/sw.js` é um *kill switch* que se desregistra e limpa caches, e `main.jsx` desregistra SW a cada carga. Navegador que ainda guarde pacote antigo: `Ctrl+Shift+R` |
| Default `DB_PROVIDER=mysql` | Em `env.ts` e no compose. `.env` incompleto sobe calado no MariaDB legado |
| Documentação invertida | Afirmações antigas da `docs/` diziam que **não existe** algo que existe (rate limit de login, worker de WhatsApp, cron da régua). Corrigidas em 16/09/2026; confirme no código antes de planejar |
| `docs/dashboard-design-brief.md` | É de **outro sistema** (CentralMax). Ignore |


### 9.1 Comparação de texto: a armadilha que o corte de banco criou

No MariaDB as colunas de texto usam collation terminada em `_ci` —
*case-insensitive*. No PostgreSQL a comparação é literal. **Toda comparação de
texto do sistema mudou de comportamento no dia do corte, sem erro, sem aviso e
sem mudar de aparência.**

O que isso quebrou, tudo em silêncio:

| Onde | Sintoma |
|---|---|
| Busca de todas as listagens | "adilson" não achava ADILSON — a tela dizia "nenhum registro" para um nome que existe |
| **Login** | E-mail digitado com maiúscula diferente respondia "Credenciais inválidas". O usuário ia procurar a senha |
| Checagem de duplicidade | `Joao@x.com` e `joao@x.com` viraram cadastros diferentes |
| Índice `UNIQUE` do banco | Parou de barrar a mesma duplicata — mesmo nome de índice, mesma aparência no schema |
| Integração com a plataforma | `startsWith: 'traccar'` não casaria com "Traccar" digitado na tela |

**A regra:** comparação de texto que envolve algo digitado por gente passa por
`core/busca.ts` — `contem()`, `igual()` ou `comecaCom()`. Em SQL escrito à mão,
`UPPER(coluna) LIKE UPPER(${termo})`.

Não vale para CPF/CNPJ, IMEI e ICCID: são dígitos.

**O que torna isso perigoso não é a diferença em si, é que ela é invisível.**
Nada dá erro. A tela responde normalmente — só responde errado. E os testes
rodando apenas no MariaDB passariam todos.

Por isso a suíte rodou nos dois bancos durante o corte (hoje o CI roda só PostgreSQL), e por isso todo teste desta família foi
conferido **ao contrário**: desligando a correção e confirmando que ele falha no
PostgreSQL. Teste que passa dos dois jeitos não prova nada.

**Ao escrever qualquer comparação de texto, a pergunta é:** *o valor dos dois
lados foi digitado por uma pessoa?* Se sim, use o helper.

---

## 10. Fontes da verdade

| Pergunta | Onde a resposta é válida |
|---|---|
| O que o sistema **faz** | O código |
| Estrutura do banco | `prisma/schema.postgres.prisma` + `prisma/sql/` (com as ressalvas de §5.2) |
| Mapa verificado do sistema inteiro | `docs/arquitetura/arquitetura-rastor.json` (16/09/2026) |
| Configuração necessária | `backend-node/src/config/env.ts` + os `.env.example` |
| O que não pode quebrar | Os testes, principalmente `seguranca.*.test.ts` |
| Como publicar | Este documento, §7 |
| Como rodar local | `ONBOARDING-DEV.md` |
| Achados e dívida atual | `docs/revisao-2026-08/` |

**`memory/` e `CLAUDE.md` não são fonte da verdade.** São diários de sessão de
IA e instrução para agente. O histórico de versões do `CLAUDE.md` é registro, não descrição do estado atual; confira no código. A `docs/` cita
`memory/arquivo/SESSAO-ate-2026-09-16.md` como autoridade em ~20 pontos — **isso é defeito, não
padrão.** Ao encontrar informação só lá, traga para `docs/` e cite o código.

Nenhuma documentação deste projeto pode responder "pergunte à IA", "veja a
conversa anterior" ou "foi feito pelo agente". Se a informação não está no
código, no git, nos testes ou em `docs/`, ela **não existe**.

---

## 11. O que não fazer

- Reescrever o projeto inteiro de uma vez. Refatore o que você está tocando.
- Apagar código porque parece estranho ou não usado, sem procurar os
  consumidores. Três suspeitas de duplicação na revisão **não eram** duplicação.
- Documentar comportamento sem confirmar no código.
- Mexer em `api/` (PHP). Está morto; confirme antes de qualquer decisão sobre ele.
- Criar helper, service ou documento novo sem procurar o equivalente que já existe.
- Trocar biblioteca crítica em massa. Uma por vez, com motivo.
- Ligar job que age para fora sem conferir a base antes.
