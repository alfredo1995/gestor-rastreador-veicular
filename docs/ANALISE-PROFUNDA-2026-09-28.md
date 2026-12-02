# Análise profunda — a raiz do "sempre voltamos a corrigir o mesmo erro"

> Auditoria READ-ONLY de 28/09/2026. Nada de código foi alterado; o único
> arquivo escrito é este. As evidências citam `arquivo:linha` do código na pasta
> de trabalho (branch `alfredo-main`, HEAD `decdec9`). "Código × produção":
> tudo abaixo descreve o CÓDIGO — confira o que está no ar em
> `https://painel.rastor.com.br/api/health` (`codigo.commit`) antes de concluir
> qualquer coisa sobre produção.

---

## A tese, em uma frase

O sistema quase nunca erra por falta de proteção **onde a proteção existe** — o
vigia, os testes de isolamento e as guardas de fuso são de altíssimo nível. Ele
volta a errar porque **a mesma decisão está codificada em vários lugares que
precisam mudar juntos e não mudam**, e porque **algumas guardas verificam a
presença de um nome numa lista, não se o caminho que consome aquele nome ainda
está vivo**. O resultado é a "correção parcial": um commit conserta 4 dos 9
lugares, deixa 5 desatualizados, o teste continua verde, e o defeito volta pela
porta que ninguém mexeu.

O caso vivo e perfeito disso está **neste HEAD**: o commit `decdec9` ("REMOVE o
MariaDB de vez") tirou o MariaDB do compose, do `env.ts` e do `deploy.sh` — e
deixou o `scripts/backup-banco.sh` ainda com **default `mysql`** e o
`scripts/vigia.sh` ainda executando `docker compose exec -T mariadb` contra um
container que **não existe mais**. Ver CRÍTICO-1.

---

## TOP 5 mudanças que mais reduzem regressão

1. **Uma fonte da verdade para "qual é o banco", e concluir o corte do MariaDB
   de forma atômica.** Hoje "qual DB" está escrito em 9 lugares (`env.ts`,
   `docker-compose.yml`, `gen-secrets.sh`, `.env.docker.example`, `Dockerfile`,
   `scripts/backup-banco.sh`, `scripts/vigia.sh`, `prisma/migrar.mjs`,
   `prisma/cliente.mjs`), mais o type-base de 43 arquivos ancorado no
   `@prisma/client` do MySQL. `decdec9` mexeu em 3 e deixou 5 mentindo. É a raiz
   número um do padrão. (CRÍTICO-1, ALTO-1)

2. **Guardas de sandbox / banco-descartável nos 3 scripts que hoje escrevem em
   produção sem nenhuma proteção** (`padronizar-caixa-do-cadastro.mjs`,
   `criar-empresa-teste-geral.mjs`, `criar-empresas-de-teste.mjs`). São o
   caminho pelo qual "sela@/admin@" e tenants de teste entram no painel real.
   (CRÍTICO-2)

3. **Fechar a lacuna do vigia que o próprio código diz existir: montagem ativa
   sem `ativado_em`.** O comentário de `2026-08-26-ativacao-comercial.sql:51`
   afirma "o vigia acusa enquanto houver montagem ativa sem data" — e essa
   checagem **não existe**. É receita perdida em silêncio: placa no ar que nunca
   fatura. (ALTO-2)

4. **Backstop de banco para a fatura recorrente + teste do fuso→duplicata.** A
   idempotência de fatura é só uma consulta `NOT EXISTS` sobre janela de datas —
   exatamente o que o bug de fuso furou em produção. Falta `@@unique` por
   competência e falta o teste de regressão do incidente específico. (ALTO-3)

5. **Endurecer 2FA/super_admin e ensinar as guardas a não passar "verde por
   cegueira".** 2FA não pode ser exigido de `super_admin` (é opt-in por usuário)
   e o `contrato-de-ambiente.test.ts` não percebe quando um script do host
   aponta para um serviço removido. (ALTO-4, MÉDIO-1)

---

## O padrão de fundo, nomeado

Três mecanismos produzem "o mesmo erro de novo". Cada achado abaixo é uma
instância de um deles:

- **(A) Fonte da verdade duplicada.** A mesma decisão vive em N arquivos sem
  nada que force os N a mudarem juntos. Sintoma: correção parcial.
- **(B) Guarda que mede a coisa errada.** O teste confere "o nome está na
  lista", não "o consumidor daquele nome está vivo/correto". Sintoma: verde que
  não protege.
- **(C) Documentação/memória que envelhece e é lida como verdade.** Contagens e
  "já está no ar" que valiam num dia e não no seguinte. Sintoma: conclusão
  errada a partir de número velho.

---

# CRÍTICO

## CRÍTICO-1 — O corte do MariaDB é parcial: dois scripts do host ainda vivem no mundo antigo

**Mecanismo:** (A) fonte da verdade duplicada.

**Problema.** `decdec9` removeu o serviço `mariadb` do `docker-compose.yml`
(comprovado: o compose tem só `postgres`, `api`, `web`) e fez o `env.ts` recusar
`DB_PROVIDER=mysql` no boot. Mas o corte não alcançou os scripts que rodam no
cron do HOST, fora do container:

**Evidência.**
- `scripts/backup-banco.sh:44` — `ATIVO="${DB_PROVIDER:-mysql}"`. O **backup**
  ainda assume MySQL por default. Se um `.env` do host não tiver a linha
  `DB_PROVIDER` (o cenário exato do incidente original), o backup entra no ramo
  `mysqldump` (`:110`,`:117`, lendo `DB_DATABASE`/`DB_ROOT_PASSWORD`) contra um
  container que não existe → **backup falha em silêncio**. É o incidente "deploy
  perdeu os acessos" reencarnado no caminho de backup: o mais caro possível.
- `scripts/vigia.sh:151` — `docker compose exec -T mariadb mysql -u root ...`
  para contar posições, e `:163` usa `DB_DATABASE`. O serviço `mariadb` foi
  removido: esse `exec` agora **falha toda vez** (a cada 5 min pelo cron),
  degradando o vigia do host sem que nada aponte a causa.
- `deploy/vps/gen-secrets.sh:148-153` — ainda gera `DB_DATABASE`,
  `DB_USERNAME`, `DB_PASSWORD`, `DB_ROOT_PASSWORD` com o comentário
  **hoje falso** "O MariaDB sobe junto (o `depends_on` do compose é estático e
  espera os dois)".
- `.env.docker.example:30-34` — seção "MariaDB (plano de volta; ainda populado,
  sem escrita)" com as quatro variáveis mortas.
- `backend-node/Dockerfile:23` — ainda roda `prisma generate` para
  `schema.prisma` (MySQL), com justificativa ("poder trocar `DB_PROVIDER` em
  produção") que o `env.ts:389` agora **contradiz**.
- `prisma/migrar.mjs` default `PROVIDER='mysql'` e `prisma/cliente.mjs` default
  `mysql` — as ferramentas Prisma fora do app não têm a proteção do `env.ts`.

**Por que gera re-erro.** É o mecanismo (A) puro: nove lugares codificam "qual
banco", e a pessoa que os edita não tem como saber que são nove. O próprio
`decdec9` reconhece na mensagem que a excisão está incompleta ("o modelo de
tipos do cliente MySQL ainda existe... a excisão dele é refactor separado") —
mas o que ficou de fora inclui **caminhos de produção vivos** (backup e vigia do
host), não só o refactor de tipos.

**Correção proposta (descrita, não executada).**
- Curto prazo (horas): `scripts/backup-banco.sh:44` e `prisma/migrar.mjs`,
  `prisma/cliente.mjs` devem passar a **default `postgres`** e recusar `mysql`,
  como o `env.ts` já faz; `scripts/vigia.sh` deve contar posição via
  `docker compose exec -T postgres psql` (ou via `GET /api/health/vigia`, que já
  tem o dado). Remover a seção MariaDB do `.env.docker.example` e do
  `gen-secrets.sh` e o `prisma generate` do MySQL no `Dockerfile`.
- Médio prazo (o refactor de tipos, ver ALTO-1): repontar os 43
  `from '@prisma/client'` para o cliente Postgres e apagar `schema.prisma`,
  `db:schema:mysql`, o ramo `mysql` do `database.ts`/`dialeto.ts` e os ~30
  deltas `dialeto: mysql`.
- Estrutural: um teste de guarda "não sobrou referência a `mariadb`/`mysql`/
  container `rastor-db` em `scripts/`, `Dockerfile`, `gen-secrets.sh`,
  `.env.docker.example`" enquanto `DB_PROVIDER` só aceitar `postgres`. É o que
  transforma (A) numa fonte única de fato.

**Esforço.** Curto prazo: 2–4 h. Refactor de tipos completo: 1–2 dias com a
suíte como rede (`dois-schemas.test.ts` já garante que os schemas estão
idênticos hoje).

---

## CRÍTICO-2 — Três scripts escrevem em produção sem guarda de sandbox nem de banco-descartável

**Mecanismo:** (B) a guarda existe, mas esses três não a chamam.

**Problema.** Existe uma guarda madura (`exigir-sandbox.mjs`: só escreve se
`tenants.ambiente='sandbox'`, fail-closed) e um selo de banco descartável
(`trava-do-banco-de-teste.mjs`). A maioria dos scripts a respeita. Três não —
e são justamente os que mexem em contas e em todos os tenants.

**Evidência.**
- `backend-node/scripts/padronizar-caixa-do-cadastro.mjs` — **nenhuma guarda**.
  `main()` faz `prisma.tenants.findMany()` sem filtro (`:47`) e, com `--aplicar`,
  dá `update` em TODOS os tenants e em todos os `clients`/`client_leads`
  (`:64,80,99,129`). O próprio cabeçalho (`:19-21`) diz que é para rodar dentro
  do container de produção. Única proteção: nota manual "faça backup" e dry-run
  por default.
- `backend-node/scripts/criar-empresa-teste-geral.mjs` — sem guarda; cria tenant
  real + 6 usuários via `POST /admin/tenants` (`:208`) autenticado como o
  super_admin de verdade (`:192-200`), com senha **literal no fonte**
  `Girassol#Azul2026` (`:60`). Se `BASE_URL` aponta para a API de produção, as
  contas nascem lá, com `ambiente='producao'` (nada as marca sandbox).
- `backend-node/scripts/criar-empresas-de-teste.mjs` — igual, senha literal
  `Teste@2026` (`:51,59,67`), ecoada no stdout (`:351`).

**Por que gera re-erro.** É a origem catalogada de "mexeram em admin@/sela@" e
de tenants de teste no painel real. Como a guarda existe mas não é obrigatória,
cada script novo nasce podendo esquecê-la — e o custo só aparece quando alguém
roda com `BASE_URL`/`.env` de produção por engano.

**Correção proposta.** (1) `padronizar-caixa-do-cadastro.mjs`: exigir
`recusarSeBancoNaoEDescartavel()` (o mesmo que `ensaio-do-teste-de-transmissao.mjs`
já usa) OU um `--producao` explícito com confirmação, e nunca rodar em massa sem
um dos dois. (2) Os dois `criar-empresa*`: exigir uma variável
`RASTOR_PERMITIR_PRODUCAO=1` para aceitar `BASE_URL` que não seja localhost, e
**parar de embutir senha** — gerar aleatória e imprimir uma vez. (3) Um teste de
guarda que varra `scripts/*.mjs` e exija que todo script que importa `prisma` ou
faz `POST /admin/tenants` referencie `exigirSandbox`/`recusarSeBanco...` ou um
opt-in de produção — mesma técnica de `rotas-com-tela.test.ts`.

**Esforço.** 3–5 h.

---

## CRÍTICO-3 — SQL direto em produção fica fora da trilha de auditoria — e já gerou faturamento indevido

**Mecanismo:** (A)+(B). A trilha (`trilha_de_auditoria`, `atos_do_sistema`) só
cobre o que passa pelo app; `psql` na mão não passa por nada.

**Problema.** O incidente da empresa 65 (DRIVE) está documentado no código:
`sync/sync.routes.ts:471-484` explica que uma placa foi "ativada por SQL na mão"
e ficou "prestes a faturar sem ninguém decidir". A correção certa foi feita
(sincronizar grava `ativado_em = NULL`), mas o **vetor** — alguém com acesso ao
banco escreve `ativado_em`/muda status e o caminho de dinheiro dispara sem
ninguém no registro — continua aberto. `DB_UPDATE_TOKEN` existe no `env.ts:104`,
no compose e no `gen-secrets`, mas **não é consumido por nenhum código** (herança
morta do `migrations.php` do PHP): não há hoje um caminho auditado de "aplicar
SQL", só o `psql` cru.

**Por que gera re-erro.** `ativado_em` setado por engano gera fatura (o caminho
está bem guardado *pelo app*, ver o que está SÓLIDO abaixo), mas o banco não tem
como saber que a escrita veio de fora. O vigia pega o *efeito* tardio
(`atos_em_volume_anomalo`) só quando a cobrança **alcança o cliente**, não na
criação (ver ALTO-2).

**Correção proposta.** (1) Apagar `DB_UPDATE_TOKEN` das três listas (é config
morta que sugere um caminho que não existe — mecanismo C em miniatura), OU
reimplementá-lo como o único caminho auditado de DDL/DML pontual. (2) Regra
operacional no RUNBOOK: nenhuma escrita comercial (`ativado_em`, `status` de
invoice, `payments`) por `psql`; usar as rotas/telas, que gravam ato. (3)
Adicionar ao vigia a checagem de consistência invoices↔payments (ver ALTO-2,
gap 6) para que uma escrita crua deixe rastro detectável.

**Esforço.** Remoção do token morto: 1 h. Caminho auditado de SQL: 1 dia.
Regra de RUNBOOK: 30 min.

---

# ALTO

## ALTO-1 — O type-base de 43 arquivos ainda é o cliente Prisma do MySQL

**Mecanismo:** (A). Acoplamento de compilação.

**Problema/Evidência.** 43 arquivos importam `from '@prisma/client'`, que é o
cliente gerado do `schema.prisma` (MariaDB) no output default. `database.ts:1`
importa `PrismaClient` e `Prisma as PrismaMySQL` e o comentário `:23-25` diz que
"o tipo `PrismaClient` do MySQL descreve ambos". O cliente Postgres só é
carregado por import dinâmico (`database.ts:66`,
`node_modules/.prisma/client-postgres`), nunca como tipo. `dois-schemas.test.ts`
prova que os dois schemas estão **idênticos hoje** (82 models, 1102 campos, 0
drift lógico; as únicas diferenças são mapeamentos de dialeto `@db.*`), então a
migração de tipos é segura — mas enquanto o MySQL for o tipo-base, o
`schema.prisma` **não pode ser apagado**, e todo o aparato dual
(`Dockerfile:23`, `migrar.mjs`, ~30 deltas `-mariadb.sql`) continua de pé
mantendo viva a ilusão do "plano de volta" que o runtime já não permite.

**Por que gera re-erro.** Mantém dois schemas à mão para sempre: toda coluna
nova precisa entrar nos DOIS (documentado no `CLAUDE.md`), e o dia em que
alguém esquecer um lado, `dois-schemas.test.ts` pega — mas só depois de o PR
existir. É custo recorrente e superfície de erro que já não tem função.

**Correção proposta.** Fazer `schema.postgres.prisma` gerar no output default
(virar o `@prisma/client`), repontar/remover o import dinâmico do
`database.ts`, apagar `schema.prisma`, `db:schema:mysql`, o ramo `mysql` de
`database.ts`/`dialeto.ts`, os ~30 deltas `dialeto: mysql` (conferindo pelo
pareamento `-mariadb`/base e `dialeto: ambos` que cada um tem equivalente
Postgres aplicado) e o `prisma generate` do MySQL no Dockerfile. `dois-schemas.test.ts`
deixa de fazer sentido e sai junto. Liderar pelo type-base evita quebrar os 43
arquivos.

**Esforço.** 1–2 dias, com a suíte como rede.

## ALTO-2 — Lacunas no caminho de dinheiro que ninguém vigia (incluindo uma que o código afirma existir)

**Mecanismo:** (B). O vigia é excelente, mas tem buracos específicos.

**Evidência e impacto (todos verificados no código):**
1. **Montagem ativa sem `ativado_em` não é vigiada — mas o código diz que é.**
   `prisma/sql/2026-08-26-ativacao-comercial.sql:51` afirma "o vigia acusa
   enquanto houver montagem ativa sem data". Não há tal checagem nas 18 de
   `vigia.ts` (nenhuma menciona `ativado_em IS NULL`). Efeito: as 57 montagens
   que o back-fill deixou nulas — e qualquer `sem_montagem`/`ativacao_sem_montagem`
   de `ativacao-comercial.ts:298-302` — são **placas no ar que nunca faturam**,
   receita perdida em silêncio. É o pior tipo: o código *acredita* que está
   coberto. **Este é o achado mais concreto de re-erro do caminho de dinheiro.**
2. **Sem `@@unique` de invoices por competência.** A anti-duplicação é só a
   consulta `NOT EXISTS` de `faturas-recorrentes.ts:213-234`; a duplicata real
   de produção foi corrigida por **alinhamento de fuso** (`:410-431`), não por
   restrição. `invoices` só tem `@@index`. Qualquer nova divergência entre a
   janela de escrita e `periodo_inicio` reabre a cobrança em dobro sem backstop.
3. **`atos_em_volume_anomalo` não pega criação em massa de faturas.** Ele conta
   só atos que alcançam o cliente (`vigia.ts:352`); `fatura_criada` é excluído
   como "reversível" (`:332-338`). Um lote de faturas erradas só dispara o
   alarme quando é **emitido/enviado**, não quando é criado.
4. **Avisos de receita perdida ficam só no log.** `faturas-recorrentes.ts:474-496`
   registra `faturas_sem_cobranca`/`faturas_preco_fora_do_plano`/
   `faturas_adiadas_por_periodicidade` como `logger.warn` — e o próprio vigia
   (`:55-61`) diz que log "some no primeiro `docker compose down`". Nada conta.
5. **`webhook_gateway_sem_credencial` é descartado calado.** Notificação de
   pagamento real que chega num tenant sem gateway configurado retorna
   `autorizado:true, tratado:false` e só `logger.warn` (`webhook-de-gateway.ts:75-79`);
   nenhum contador. `webhook_de_cobranca_mudo` só olha gateways já configurados.
6. **Sem checagem de consistência invoices↔payments.** Se a própria função de
   baixa (`baixa-pelo-gateway.ts`) regredir, nada externo percebe "payment
   existe mas invoice não está `pago`" ou "invoice `pago` sem pagamento
   confirmado".

**Correção proposta.** Adicionar as checagens 1, 5 e 6 ao `vigia.ts` (seguindo o
padrão rigoroso do arquivo: contam estado que MENTE, têm ação clara, passam por
teste). Para 2, criar `@@unique(tenant_id, client_id, periodo_inicio)` como
backstop (avaliando faturas legítimas de mesma competência antes). Para 4,
promover os warns críticos a um contador vigiado. Cada checagem nova respeita a
regra "quando acusa, alguém TEM de fazer algo".

**Esforço.** Checagem 1: meio dia (é a mais valiosa). Demais: 1–2 dias no total.
`@@unique`: meio dia + verificação de dados.

## ALTO-3 — Idempotência de fatura depende de aritmética de fuso, e o incidente específico não tem teste de regressão

**Mecanismo:** (B)+(C). A cobertura de fuso é forte, mas não cobre a interseção
exata que quebrou.

**Evidência.** A duplicata de produção veio de janela "já faturada" montada com
componentes LOCAIS enquanto `periodo_inicio` é `Date.UTC`
(`faturas-recorrentes.ts:410-431`). Há cobertura ampla de fuso
(`core/dates.test.ts`, `mensalidade.test.ts:55`, `agendador.test.ts:85-92`,
`vigia.integration.test.ts:159-202`) e de idempotência
(`fluxo-de-ponta-a-ponta.test.ts:389-400`, `emissao-das-recorrentes.test.ts:110-131`).
Mas **não há um teste que junte os dois**: "numa virada de meia-noite no fuso
do processo, o worker recorrente ainda reconhece a competência como já faturada
e não emite a segunda". Também não há teste do sucesso-de-reentrega de webhook
(um segundo `PAYMENT_CONFIRMED` idêntico gerando zero `payments` novos) — os
testes de webhook provam só que evento forjado/não-pago não move dinheiro
(`webhook-de-gateway.test.ts:105-153`).

**Correção proposta.** Um teste que fixa o relógio numa virada de dia em
`America/Sao_Paulo`, gera a competência, roda o worker duas vezes e afirma
contagem igual. Um teste de baixa que entrega o mesmo pagamento duas vezes e
afirma `payments.count` estável (a proteção existe — `@@unique([provider,
provider_id])` em `baixa-pelo-gateway.ts:173-199` — mas não é asseverada no
caminho de sucesso).

**Esforço.** Meio dia cada.

## ALTO-4 — super_admin: conta única, sem 2FA obrigatório, sem reset self-service

**Mecanismo:** (A)+(B). A pergunta "qual a senha?" nunca morre porque a senha é
o único fator, mexida por várias mãos.

**Evidência.** `super@rastor.com.br` é semeado em `seed-base.mjs:104`
(`tenant_id: null`). 2FA é estritamente opt-in por usuário:
`totp.service.ts:297-303` liga só pelo próprio `totp_ativado_em`, e não há hook,
flag ou middleware que **exija** 2FA de um perfil (`auth.service.ts:116` ramifica
no flag do usuário). Não há rota de "esqueci a senha"
(`auth.service.ts:89-100` confirma). Nada garante um único super_admin (o código
faz `findFirst`, `criar-empresas-de-teste.mjs:158-162`). E os scripts contornam
o 2FA de propósito, cunhando JWT com `encode()` direto em vez de logar
(`exercicio-cora.mjs:172-177`) — qualquer script com acesso ao banco pula o
segundo fator.

**Por que gera re-erro.** Senha única + trocada por pedidos/scripts/painel =
"qual a senha?" recorrente, e o `encode()` direto significa que a proteção de
2FA não vale para automação. É risco de acesso, não só de UX.

**Correção proposta.** (1) Uma política que possa **exigir** 2FA para
`super_admin` (flag por tenant/plataforma consultada no login). (2) Reduzir o
uso de `encode()` direto nos scripts ao mínimo e trancá-lo atrás dos guards de
sandbox de CRÍTICO-2. (3) Considerar um segundo super_admin de quebra-vidro com
2FA, para tirar a conta única do caminho crítico.

**Esforço.** Política de 2FA: 1 dia. Demais: incluído em CRÍTICO-2.

---

# MÉDIO

## MÉDIO-1 — Guardas que passam "verde por cegueira": o contrato de ambiente não vê consumidor morto

**Mecanismo:** (B). O `contrato-de-ambiente.test.ts` é ótimo contra o mecanismo
(A) — confere que env.ts↔compose↔example concordam — mas o teste
"o molde não documenta variável que ninguém lê" (`:153-168`) aceita
`DB_DATABASE`/`DB_ROOT_PASSWORD` porque **`scripts/backup-banco.sh` e
`scripts/vigia.sh` ainda as leem** (`chavesDosScriptsDoHost`, `:114-122`). A
guarda não tem como saber que essas leituras **apontam para um container
removido**. Ou seja: o CRÍTICO-1 passou pelo guarda de config exatamente porque
o guarda mede presença-na-lista, não vida-do-consumidor. Este arquivo já tem
consciência aguda desse risco (o comentário `:39-64` narra a guarda que "passou
meses sem inspecionar nada" por causa de CRLF, e há um teste-anti-tautologia
`:170-185`) — a lição só não foi aplicada ao caso "consumidor morto".

**Correção proposta.** Fechado por CRÍTICO-1 (ao tirar as refs de MariaDB dos
scripts do host, as variáveis mortas caem e o guarda volta a fazer sentido).
Além disso, um guarda que afirme "nenhuma referência a serviço de compose
inexistente em `scripts/`" tornaria esse ponto cego visível.

**Esforço.** Incluído em CRÍTICO-1.

## MÉDIO-2 — CI: sem piso de cobertura, frontend sem teste, backend não é buildado

**Mecanismo:** (B). O CI é robusto na estrutura (5 jobs desacoplados desde
25/09; lint não zera mais os testes — `ci.yml:36-48,147-149`), mas:
- **Sem piso de cobertura em lugar nenhum.** `vitest.config.ts` não tem bloco
  `coverage`; `test:coverage` existe (`package.json:17`) mas o CI roda
  `npm test` (`ci.yml:145`), nunca a versão com cobertura. Um PR pode derrubar
  cobertura real sem falhar.
- **Frontend não tem teste automatizado** — só `build` (`ci.yml:210`, comentário
  `:208-209`). Backend não é buildado no CI (só `tsc` + testes).
- Dentro de `backend-testes`, `tsc` e testes ainda são passos sequenciais no
  mesmo job (`ci.yml:141-145`): erro de tipo ainda bloqueia os testes (só o lint
  foi extraído).
- CI testa só Postgres (decisão consciente, `ci.yml:53-64`) — o caminho MySQL
  não tem teste vivo, o que reforça ALTO-1: manter dois schemas que só um é
  exercitado.

**Por que importa para regressão.** Sem piso de cobertura, as guardas de altura
(isolamento, fuso) protegem o que já existe, mas nada impede uma área nova
entrar sem teste — e o caminho de dinheiro é onde isso dói.

**Correção proposta.** Piso de cobertura modesto e crescente nos módulos de
dinheiro (`invoices`, `cobrancas`, `dunning`, `webhooks`, `workers/faturas-*`,
`emissao-*`) via `coverage.thresholds` no `vitest.config.ts`, chamado por um job
de CI. Não precisa ser global — começar pelo dinheiro.

**Esforço.** 2–4 h para configurar; a subida do piso é gradual.

## MÉDIO-3 — Agendador sem lock: a regra "não escalar a 2+ réplicas" só vive na doc

**Mecanismo:** (C). É uma invariante operacional que depende de alguém lembrar.

**Evidência.** `CLAUDE.md` diz "sem lock distribuído — não escalar a API para
2+ réplicas". O `vigia.ts:1214-1223` resolveu a corrida *dentro* de um processo
(voo único), mas dois processos da API rodariam os jobs em paralelo — faturas,
régua e emissão em duplicidade, o pior efeito possível. Não há trava técnica: a
proteção é uma frase num arquivo que envelhece.

**Correção proposta.** Um lock cooperativo em tabela (advisory lock do Postgres
ou uma linha `job_locks` com TTL) no início de cada job que AGE — barato, sem
Redis, e transforma a regra de doc numa invariante de código. É o mesmo espírito
das demais guardas do projeto.

**Esforço.** Meio dia a 1 dia.

---

# Fontes da verdade duplicadas (o inventário)

Onde a MESMA informação vive em vários lugares que precisam mudar juntos. Esta é
a lista para unificar — cada linha é um risco de correção parcial:

| Informação | Onde está codificada | Guarda que os liga | Estado |
|---|---|---|---|
| "Qual é o banco" (postgres/mysql) | `env.ts:77,389`; `docker-compose.yml:100`; `gen-secrets.sh:142,148-153`; `.env.docker.example:30-34`; `Dockerfile:23`; `backup-banco.sh:44`; `vigia.sh:151`; `migrar.mjs`(default mysql); `cliente.mjs`(default mysql) | nenhuma que cubra scripts do host / Dockerfile | **DESSINCRONIZADO** (CRÍTICO-1) |
| Schema do banco | `schema.prisma` + `schema.postgres.prisma` (à mão) | `dois-schemas.test.ts` | sincronizado hoje, mas duplicação permanente (ALTO-1) |
| Variáveis de ambiente | `env.ts` + `docker-compose.yml` + `.env.docker.example` + scripts do host | `contrato-de-ambiente.test.ts` | guardado, com ponto cego (MÉDIO-1) |
| Deltas SQL | `prisma/sql/*` + `.manifesto` | `portabilidade.test.ts` + faxina do `deploy.sh:100-128` | guardado |
| Rotas da API | código `*.routes.ts` + `arquitetura-rastor.json` + telas | `mapa-de-arquitetura.test.ts` + `rotas-com-tela.test.ts` | guardado (bom modelo a copiar) |
| Critério "integração usável" | `diagnosticarIntegracao` (uma cópia, importada pelo vigia `vigia.ts:39`) | — | **unificado (exemplar)** |
| Critério "documento que o gateway recusa" | `core/documento.ts` (uma cópia, usada por emissão e vigia) | — | **unificado (exemplar)** |
| "Tem como pagar" | `dunning.worker.ts temComoPagar` ↔ SQL do vigia `contarCobrancaSemComoPagar` (`vigia.ts:485-513`) | comentário pede concordância, sem teste | risco: duas cópias da mesma regra |
| Contagens de negócio (tenants, veículos, faturas) | `CLAUDE.md`, `memory/*` | nenhuma (dado de produção) | **envelhece por natureza** — ver seção final |

**Como unificar (princípio).** O projeto já tem o remédio certo em dois lugares
exemplares: `diagnosticarIntegracao` e `core/documento.ts` são regra única
importada por todos os consumidores, inclusive o vigia — em vez de reescrita. A
diretriz geral: **quando uma regra precisa valer em N lugares, ela é uma função
importada, não N cópias; quando um fato precisa concordar em N arquivos de
config, há um teste que lê os N e falha se divergirem.** CRÍTICO-1 e ALTO-1 são
casos onde essa diretriz ainda não foi aplicada.

---

# O que NÃO é verificável no código (não induzir conclusão errada)

Tudo abaixo é produção/infra e **não** se confirma lendo este repositório. Não
concluir a partir disto sem checar a fonte viva.

- **O que está no ar agora.** O código aqui é a branch `alfredo-main` no HEAD
  `decdec9`. Se produção está nesse commit, se o MariaDB já saiu do
  `/opt/rastor` real, se os scripts do host em `/opt/rastor/scripts` já foram
  atualizados — **não verificável**. Conferir `codigo.commit` em
  `/api/health` e o estado real da VPS. É plausível que a VPS ainda tenha o
  `mariadb` de pé (o CRÍTICO-1 diz respeito ao *código*; o container real pode
  ou não ter sido removido).
- **Se o `vigia.sh`/`backup-banco.sh` de produção já quebraram.** Depende de
  qual `.env` e qual versão dos scripts estão em `/opt/rastor`. Não verificável.
- **Contagens de tenants/veículos/faturas.** O `CLAUDE.md` alerta que envelhecem;
  hoje a empresa 2 está vazia segundo a doc, mas confirmar exige
  `SELECT COUNT(*) ... GROUP BY tenant_id` no banco vivo.
- **Se os alarmes do vigia chegam.** Telegram/e-mail dependem de `.env` de
  produção preenchido (`TELEGRAM_*`, `SMTP_*`). Se vazios, o diagnóstico fica só
  no log. Não verificável aqui.
- **Se `sync-cadastros` segue desligado** e o resto dos workers ligado — o
  `CLAUDE.md` diz que a fonte é o log do agendador, não o `.env`. Não
  verificável no código.
- **Backup externo cifrado (`BACKUP_REMOTO_CIFRADO`).** Se está funcionando e se
  a chave está guardada fora da VPS — não verificável.
- **Repositório-irmão `rastor-vigia-externo`** (vigilância a cada 30 min no
  GitHub Actions) — outro repositório, não verificável a partir deste código.
- **Coisas que NÃO investiguei a fundo nesta passada** (para não afirmar sem
  base): o frontend React inteiro, o app mobile, os adapters de cada gateway
  individualmente além do que os subagentes leram, e o conteúdo de cada um dos
  ~230 arquivos de teste. As afirmações sobre testes vêm de leitura de
  cabeçalhos e de blocos-chave, não da execução da suíte (que é READ-ONLY aqui e
  exige banco marcado).

---

# Apêndice — o que já está SÓLIDO (para não "consertar" o que protege)

Estas peças são o motivo de o sistema não errar MAIS. Mexer nelas sem entender o
defeito que cada uma evita é o anti-padrão que o próprio `CLAUDE.md` combate:

- **O vigia (`vigia.ts`).** 18 invariantes, cada uma nascida de um defeito real,
  cada uma com "o que fazer" no detalhe, voo único contra alerta duplicado,
  aviso só nos 3 momentos certos. É referência de como monitorar sem virar ruído.
- **Ativação→fatura pelo app.** Idempotente (`ativacao-comercial.ts:305-310`),
  data futura recusada, `HERDA` não reinicia contrato, comissão só depois da
  data. O buraco é o SQL cru (CRÍTICO-3) e o não-vigiar do `ativado_em IS NULL`
  (ALTO-2), não o fluxo em si.
- **Idempotência de pagamento.** `@@unique([provider, provider_id])` +
  tratamento de P2002 como reentrega (`baixa-pelo-gateway.ts:173-199`); webhook
  nunca confia no corpo, sempre reconsulta o gateway.
- **Isolamento multi-tenant.** `isolamento-tenant.test.ts` varre TODA rota
  autenticada direto do router do Express e prova no nível do banco (fingerprint
  antes/depois) — cobre rota nova sem ninguém listar.
- **Guardas de doc↔código** (`mapa-de-arquitetura.test.ts`,
  `rotas-com-tela.test.ts`, `contrato-de-ambiente.test.ts`) com
  auto-verificação anti-tautologia. São o modelo a estender para CRÍTICO-1 e
  CRÍTICO-2.
- **Regra única importada** em `diagnosticarIntegracao` e `core/documento.ts` —
  o padrão certo de fonte da verdade, a ser replicado onde ainda há cópias.

---

*Fim. Relatório escrito em `docs/ANALISE-PROFUNDA-2026-09-28.md`. Nenhuma outra
alteração foi feita no repositório.*
