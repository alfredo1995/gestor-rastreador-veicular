# RUNBOOK — instalar, atualizar, migrar, salvar, restaurar e voltar atrás

Procedimentos operacionais do RASTOR. Tudo aqui é reproduzível a partir do
código-fonte oficial: não há passo manual que não esteja escrito.

> **Reescrito em 21/08/2026.** A versão anterior descrevia uma instalação
> inteiramente MariaDB, com seeds em `docker/mariadb/seeds/`. A produção passou
> a rodar em **PostgreSQL em 19/08/2026** e o documento não acompanhou — quem o
> seguisse subiria um sistema diferente do real e só descobriria ao comparar.
> Nenhum passo aplicava os deltas de `prisma/sql/`, e por isso a instalação
> nova nunca reproduzia a produção.

---

## O que compõe uma instalação

| Peça | Onde vive | Como chega ao servidor |
|---|---|---|
| Código | repositório | `git archive` ou `git clone` |
| Imagem da API | `backend-node/Dockerfile` | `docker compose build` |
| Painel (build) | `public/`, **versionado** | vai junto com o código |
| Estrutura do banco | `prisma/schema*.prisma` | `prisma db push` |
| O que o schema não expressa | `prisma/sql/` | `prisma/migrar.mjs` |
| Dados mínimos | `prisma/seed-base.mjs` | `deploy.sh` |
| Configuração | `.env` na raiz | `gen-secrets.sh` + edição |
| SSL / domínio | nginx **do host** | `nginx-painel.modelo.conf` |

| Agendamentos do host | `scripts/cron.d-rastor`, `scripts/logrotate.d-rastor` | **à mão**: `install -m 644 … /etc/cron.d/rastor` e `/etc/logrotate.d/rastor` |

**Não há nada fora desta lista.** Arquivo solto no `/opt`, comando digitado uma
vez: se aparecer, é defeito. Os jobs de negócio vivem dentro da API justamente
para não depender do crontab (ver `docs/ORIENTACAO.md` §8); no cron do host
ficam só as três tarefas que precisam rodar mesmo com a API fora do ar —
backup, prova de restauração e o vigia externo (`scripts/vigia.sh`).

> O `git archive | tar -x` **não instala** os dois arquivos do host: ele só os
> coloca em `/opt/rastor/scripts`. Depois de alterá-los, reinstale à mão.

---

## 1. Instalar num servidor novo

Pré-requisitos: Ubuntu 22.04 ou 24.04, acesso root, DNS do domínio já
apontando para o IP (o certificado depende disso).

```bash
# 1. Provisionar (Docker, nginx do host, certbot, firewall, /opt/rastor)
bash deploy/vps/bootstrap.sh

# 2. Levar o código
git clone <repo> /opt/rastor        # ou: git archive HEAD | ssh host "tar -x -C /opt/rastor"
cd /opt/rastor

# 3. Segredos frescos — o domínio desta instalação é ARGUMENTO, não opcional
./deploy/vps/gen-secrets.sh https://painel.suaempresa.com.br
```

O `.env` sai pronto para subir: `APP_URL`, `CORS_ALLOWED_ORIGINS`,
`DB_PROVIDER=postgres`, `TZ`, a senha do banco, `APP_KEY`,
`JWT_SECRET`, `VIGIA_TOKEN` e `DB_UPDATE_TOKEN` — todos frescos.

> **O domínio não tem padrão, e isso é a correção de 31/08/2026.** O gerador
> antigo escrevia `CORS_ALLOWED_ORIGINS=https://painel.rastor.com.br` — o
> domínio da primeira empresa — e omitia `APP_URL` e `DB_PROVIDER`. A omissão
> de `APP_URL` o deploy denuncia; a de `DB_PROVIDER` fazia a instalação nova
> subir em **MariaDB**, e o CORS errado não produz sintoma nenhum, porque o
> painel é servido na mesma origem.

Falta preencher **a mão**, e as duas falham em silêncio — o molde comentado de
todas as 63 variáveis está em `.env.docker.example`:

```ini
SMTP_HOST=… SMTP_PORT=… SMTP_USER=… SMTP_PASS=… SMTP_FROM=…   # sem isto, nenhum e-mail sai
TELEGRAM_BOT_TOKEN=…  TELEGRAM_CHAT_ID=…                      # sem isto, o vigia não avisa ninguém
```

> **`APP_KEY` perdido = credenciais de integração irrecuperáveis.** Elas ficam
> cifradas no banco com essa chave. Guarde uma cópia no cofre antes de seguir.

> **`APP_URL` não tem valor padrão, de propósito.** Até 21/08/2026 o domínio
> estava escrito dentro do código, em três lugares que montam link para o
> cliente final. Uma segunda instalação mandaria o cliente para o painel da
> primeira, com o link abrindo normalmente.

```bash
# 4. Subir tudo: containers, schema, deltas e seed
./deploy/vps/deploy.sh
# O seed vai recusar (NODE_ENV=production). E esperado — veja logo abaixo.

# 5. SSL e domínio (nginx do HOST, não o do container)
D=painel.suaempresa.com.br
sed "s/SEU_DOMINIO/$D/g" deploy/vps/nginx-painel.modelo.conf > /etc/nginx/sites-available/$D
ln -sf /etc/nginx/sites-available/$D /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx
certbot --nginx -d $D

# 6. Conferir
curl -s https://$D/api/health
```

### O primeiro login de um servidor novo

`seed-base.mjs` **se recusa a rodar com `NODE_ENV=production`** — as senhas
padrão dele estão escritas no repositório, e plantá-las num servidor público é
entregar o sistema a quem leu o README. Por isso o `deploy.sh` avisa em vez de
falhar quando ele recusa: numa **atualização** não há nada para semear.

Num servidor **novo** o primeiro login vem daqui, com senha forte de fora:

```bash
docker exec -e SEED_SUPER_SENHA='<senha forte>' -e SEED_ADMIN_SENHA='<senha forte>' \
  rastor-api node prisma/seed-base.mjs --producao
```

Mínimo de 12 caracteres, e `Super@2025` / `Admin@2025` são recusadas
explicitamente.

### Conferir que a instalação reproduz a produção

```bash
# no servidor novo e no atual, compare estrutura:
docker compose exec -T postgres psql -U rastor -d rastor -At -c \
  "SELECT table_name||'.'||column_name FROM information_schema.columns
    WHERE table_schema='public' ORDER BY 1;" | sha256sum
```

As duas somas devem bater. Foi assim que a auditoria de 21/08 provou a
reprodutibilidade: 905 colunas idênticas, diferença só na tabela de controle
`schema_migrations`.

---

## 2. Atualizar uma instalação existente

```bash
cd /opt/rastor
git archive HEAD | ssh <host> "tar -x -C /opt/rastor"   # do seu computador
./deploy/vps/deploy.sh                                   # no servidor
```

`deploy.sh` faz, nesta ordem: **0/5** faxina (apaga do servidor os `.sql` de
`prisma/sql/` que não estão em `prisma/sql/.manifesto` e os bundles de
`public/assets` que o `index.html` não referencia) → **1/5** `docker compose up -d
--build` (ou `--sem-build`) → **2/5** espera o banco ativo e a `rastor-api`
ficarem *healthy* → **3/5** `migrar.mjs --antes-do-push` + `prisma db push`
(sem `--accept-data-loss`) → **4/5** **`prisma/migrar.mjs`** → **5/5**
`seed-base.mjs` (`--com-demo` popula a demonstração).

A ordem não é arbitrária. `db push` reconcilia o banco com o schema e **desfaz
o que não conhece** — índice sobre expressão, coluna gerada. O migrador roda
depois porque `prisma/sql/repetiveis/` existe para reconstruir exatamente isso.

Os arquivos de `antes-do-push/` rodam num banco que pode estar **vazio**: numa
instalação nova, nenhuma tabela existe ainda no passo 3/5. Por isso cada um
age só se a tabela dele existir (`to_regclass`). Até 17/09/2026 o arquivo `03`
não fazia essa guarda, e a **primeira instalação em qualquer servidor novo
parava aqui** com `relation "plan_vehicle" does not exist` — o `set -e` do
`deploy.sh` encerrava o deploy. Ao acrescentar arquivo nesta pasta, mantenha a
guarda e registre o nome em `prisma/sql/.manifesto` (sem isso a faxina 0/5
apaga o arquivo do servidor).

> **`tar -x` não apaga nada.** Arquivo removido num commit continua no
> servidor. O passo 0 do `deploy.sh` só cobre deltas SQL e bundles de
> `public/assets`; qualquer outro arquivo que saiu do repositório, apague-o à
> mão lá. O `archive` também perde o `chmod +x` dos scripts — por isso o cron
> os chama com `bash` na frente.

### Antes de atualizar

```bash
./scripts/backup-banco.sh            # dump datado em /opt/rastor/backups
curl -s https://SEU_DOMINIO/api/health   # anote "codigo.commit": é para onde o rollback volta
docker tag rastor-api:latest rastor-api:antes-<motivo>   # imagem de volta, sem rebuild
```

`/opt/rastor` **não é um clone git** (o código chega por `git archive`), então
`git -C /opt/rastor …` não funciona lá. O commit publicado vem do arquivo
`backend-node/COMMIT`, preenchido pelo `export-subst` do `git archive` e exposto
em `/api/health`.

### Mudança que pede ação fora do servidor (16/09/2026)

> **Vale a partir do deploy que levar esta mudança.** Em 16/09/2026 ela estava
> só no código local; a produção seguia em `349b3ad`, com o endereço antigo
> ainda aberto. Confira `codigo.commit` em `/api/health`.

O webhook do bot de WhatsApp mudou de endereço: `POST /api/bot/webhook` passou a
responder **410**. Cada empresa precisa apontar o provedor para
`POST /api/bot/webhook/<id da empresa>` e cadastrar o token no campo
`api_secret` da integração `whatsapp` — enviado pelo provedor no header
`x-webhook-token` ou em `?token=`. `GET /api/bot/config` mostra a URL certa
(`webhook_url`) e se há token (`webhook_token_cadastrado`). No mesmo dia, os
eventos `INVOICE_*` do Asaas em `/api/webhooks/payments` passaram a exigir o
`asaas-access-token`, como os `PAYMENT_*`.

---

## 3. Mudança de banco: como acrescentar uma

Todo ajuste de estrutura entra em **dois** lugares — é regra, não convenção
(`docs/ORIENTACAO.md` §2.4):

1. **os dois schemas Prisma** (`schema.prisma` e `schema.postgres.prisma`), para
   que o `db push` de uma instalação nova já traga a mudança;
2. **um arquivo em `prisma/sql/`**, para os bancos que já existem.

O arquivo precisa da primeira linha declarando a que banco serve:

```sql
-- dialeto: postgres
```

Sem ela o migrador recusa o arquivo, e há teste que reprova o commit
(`src/config/portabilidade.test.ts`). O motivo: em 21/08 descobriu-se que 13
dos 19 deltas eram MySQL puro e quebravam no PostgreSQL, e nada dizia qual era
qual.

**`prisma/sql/repetiveis/`** é para o que o `db push` desfaz — só entra aí o
que não é expressável no schema Prisma, e precisa ser idempotente.

```bash
docker exec rastor-api node prisma/migrar.mjs --lista   # o que está pendente
docker exec rastor-api node prisma/migrar.mjs           # aplica
```

O registro fica em `schema_migrations`. Delta já aplicado **não se reescreve**:
o migrador avisa quando o arquivo mudou depois de aplicado, porque isso
significa dois bancos com o mesmo registro e estruturas diferentes.

---

## 4. Backup

Ja automatizado - `scripts/backup-banco.sh` salva o PostgreSQL, o unico banco
desde 28/09/2026 (o MariaDB foi removido).

```bash
./scripts/backup-banco.sh                # /opt/rastor/backups, comprimido e datado
./scripts/backup-banco.sh /outro/destino
```

No cron do host, pelo arquivo versionado `scripts/cron.d-rastor` instalado em
`/etc/cron.d/rastor` (salvar o banco não pode depender da API estar viva):

```cron
15 3 * * * root cd /opt/rastor && bash scripts/backup-banco.sh >> /var/log/rastor-backup.log 2>&1
```

> **O horário é do relógio do HOST (Berlim, CEST/CET), não de Brasília:** 03:15
> no host são 22:15 ou 23:15 do dia anterior em São Paulo. O cron do
> Ubuntu não entende `CRON_TZ` — a variável existiu no arquivo e nunca teve
> efeito; `backend-node/src/config/agendamento-do-host.test.ts` agora reprova
> quem a recolocar. O log mostra hora de São Paulo porque o script carrega o
> `TZ` do `.env`.

Retenção padrão: 14 dias (`MANTER_DIAS`).

**Cópia fora da VPS (ATIVA desde 16/09/2026 17:53):** destino é a VPS de
backup `169.58.236.147`, usuário `rastorbkp` — só SFTP (`ForceCommand
internal-sftp`), preso em `ChrootDirectory /srv/backups-rastor`, chave aceita só
a partir de `169.58.49.81`; os arquivos ficam em `/srv/backups-rastor/rastor/`
(sem limpeza automática lá, ~750 KB por dia). Primeira cópia conferida: baixada
de volta, decifrada e idêntica byte a byte ao dump local. com `BACKUP_REMOTO_CIFRADO` e
`BACKUP_CHAVE_ARQUIVO` no `.env`, cada dump é cifrado com GPG (AES-256), reaberto
para conferir e só então enviado por `scp`. A variável antiga `BACKUP_REMOTO`
(que mandava em claro) é **recusada**: se ainda estiver no `.env`, nada é
enviado por ela e o script sai com erro. Sem chave legível, também nada é
enviado. Os `.gpg` locais são apagados depois do envio; do lado remoto nada é
apagado (não há retenção lá). Em produção o destino é o alias
`rastor-backup` do `/root/.ssh/config` (usuário `rastorbkp` na VPS de backup,
chave `/root/.ssh/rastor_backup_ed25519`). A frase-senha fica em
`/root/.rastor-backup-chave` **e precisa existir num cofre fora do servidor** —
sem ela, a cópia externa não abre. (Destino, alias e caminhos da chave de
produção: não verificável no código.)

```bash
# restaurar a partir da cópia externa
gpg -d rastor-pg-AAAAMMDD-HHMMSS.sql.gz.gpg | zcat | docker compose exec -T -e PGPASSWORD="$PG_PASSWORD" postgres psql -U rastor -d rastor
```

**O que o backup do banco NÃO cobre:**

| Item | Onde está | Como salvar |
|---|---|---|
| `.env` (inclui `APP_KEY`) | `/opt/rastor/.env` | cofre, à mão. **Sem ele o dump é inútil** para credenciais cifradas |
| Uploads (logos, anexos) | volume `rastor_rastor_uploads` (o compose prefixa o nome do projeto; existe também um `rastor_uploads` órfão e vazio — não é ele) | `docker run --rm -v rastor_rastor_uploads:/d -v $PWD:/b alpine tar czf /b/uploads.tgz -C /d .` |
| Certificado SSL | `/etc/letsencrypt` | o certbot reemite; não é crítico |

### Provar que o backup restaura

```bash
./scripts/testar-restauracao.sh    # restaura numa base descartável e confere
```

Semanal, no mesmo `/etc/cron.d/rastor` (`40 3 * * 0`, domingo 03:40 do relógio
do host). Backup que nunca foi restaurado é esperança, não garantia:
dump truncado, senha errada, extensão faltando — nada disso aparece na hora de
gravar, só no dia em que se precisa.

---

## 5. Restaurar

```bash
cd /opt/rastor
docker compose stop api                       # ninguém escrevendo durante a restauração

set -a; . ./.env; set +a

# PostgreSQL
zcat backups/rastor-pg-AAAAMMDD-HHMMSS.sql.gz \
  | docker compose exec -T -e PGPASSWORD="$PG_PASSWORD" postgres psql -U rastor -d rastor


docker exec rastor-api node prisma/migrar.mjs   # repõe o que o dump não trouxe
docker compose start api
curl -s https://SEU_DOMINIO/api/health
```

O `.env` restaurado precisa ter o **mesmo `APP_KEY`** de quando o dump foi
feito. Com outra chave, o sistema sobe, o login funciona, e toda credencial de
integração no banco vira lixo ilegível — a sincronização para de funcionar sem
mensagem que explique.

---

## 6. Voltar atrás (rollback)

O código é a parte fácil; o banco é a que exige cuidado.

### Só código (o caso comum)

```bash
# do seu computador: reenviar o archive do commit bom (/opt/rastor não tem .git)
git archive <commit-anterior> | ssh <host> "tar -x -C /opt/rastor"
ssh <host> "cd /opt/rastor && ./deploy/vps/deploy.sh"
```

Mais rápido, quando a imagem anterior foi etiquetada (seção 2): apontar
`rastor-api:latest` de volta para `rastor-api:antes-<motivo>` e recriar a `api`
sem build. O painel (`public/`) só volta reenviando o archive.

Seguro quando a atualização **não mexeu no banco**. Os deltas são aditivos:
uma coluna a mais não atrapalha o código antigo.

### Código e banco

Deltas não têm desfazer automático, de propósito — `DROP COLUMN` gerado sozinho
é como se perde dado. Para voltar de verdade:

```bash
docker compose stop api
zcat backups/<dump-de-antes-da-atualizacao>.sql.gz | docker compose exec -T -e PGPASSWORD="$PG_PASSWORD" postgres psql -U rastor -d rastor
# do seu computador: git archive <commit-anterior> | ssh <host> "tar -x -C /opt/rastor"
./deploy/vps/deploy.sh
```

Depois **apague do `schema_migrations`** os deltas que o dump não contém, senão
o migrador os considera aplicados e nunca mais os roda:

```sql
DELETE FROM schema_migrations WHERE nome >= '2026-08-21-';
```

### Banco (PostgreSQL, unico)

O MariaDB legado foi REMOVIDO em 28/09/2026 (conteiner `rastor-db`, volume
`mariadb_data` e `docker/mariadb/` apagados). `DB_PROVIDER=mysql` e RECUSADO no
boot: nao ha mais para onde "voltar", e era essa a armadilha do "deploy perdeu
os acessos". PostgreSQL e o unico banco; o vigia (`banco_ativo_sem_usuarios`)
alarma se a API acabar num banco de producao sem usuarios.
---

## 7. Verificações que provam que está no ar

```bash
curl -s https://SEU_DOMINIO/api/health                     # {"success":true,...,"db":{"ok":true}}
docker compose ps                                          # 4 containers, api healthy
docker exec rastor-api node prisma/migrar.mjs --lista      # 0 pendentes
docker compose logs api --tail 40                          # sem erro repetido
```

E o que nenhum comando local prova: **o vigia externo**
(`alfredo1995/rastor-vigia-externo`, GitHub Actions, a cada 30 min). Ele existe
porque os dois vigias deste repositório rodam DENTRO da VPS — se ela cair, caem
junto, e o silêncio parece saúde.

---

## 8. Endurecer o SSH — **APLICADO em 08/09/2026**

> **Estado atual, medido com `sshd -T`** (a configuração *efetiva*, e não o arquivo):
>
> ```
> permitrootlogin        without-password
> passwordauthentication no
> authenticationmethods  publickey
> ```
>
> Antes eram `yes` / `yes` / `any`, com **13.452 tentativas de força bruta** contadas
> pelo fail2ban. A senha do root deixou de abrir o SSH.

**A senha do root**, que circulou em texto puro (24/08/2026), foi **trocada em
08/09/2026** segundo `memory/vps_acesso.md` — hoje só serve ao console VNC do
provedor. Não verificável no código.

O arquivo aplicado é **`deploy/vps/sshd-endurecimento.conf`**, instalado como
`/etc/ssh/sshd_config.d/00-rastor-endurecimento.conf`. O cabeçalho desse arquivo
ainda diz "ESTE ARQUIVO NAO ESTA APLICADO" — é o texto de antes da aplicação; o
estado efetivo é o desta seção.

### Como foi aplicado com segurança, e por que assim

Cada comando do deploy abre e fecha a própria sessão SSH — **não há uma sessão
aberta para desfazer à mão** se a chave parar de entrar. A saída foi uma rede de
segurança temporária: um processo que desfaria o endurecimento sozinho depois de
10 minutos, cancelado só depois de o teste passar.

```bash
# 1. Arma a rede ANTES de mexer em qualquer coisa
ssh rastor-tec 'cat > /root/desfazer-ssh.sh <<"EOF"
#!/bin/bash
sleep 600
if [[ -f /etc/ssh/sshd_config.d/00-rastor-endurecimento.conf ]]; then
  rm -f /etc/ssh/sshd_config.d/00-rastor-endurecimento.conf
  systemctl reload ssh
fi
EOF
chmod +x /root/desfazer-ssh.sh
setsid nohup /root/desfazer-ssh.sh >/dev/null 2>&1 < /dev/null &'

# 2. Instala e recarrega
ssh rastor-tec 'install -m 644 -o root -g root     /opt/rastor/deploy/vps/sshd-endurecimento.conf     /etc/ssh/sshd_config.d/00-rastor-endurecimento.conf
  sshd -t && systemctl reload ssh'

# 3. PROVA que a chave entra, numa sessão nova
ssh -o ControlMaster=no -o ControlPath=none rastor-tec 'echo entrei'

# 4. PROVA que a senha não entra (esperado: "Permission denied (publickey)")
ssh -o PubkeyAuthentication=no -o PreferredAuthentications=password     -o NumberOfPasswordPrompts=0 root@SEU_IP 'echo nao deveria'

# 5. Só então cancela a rede — e repare no `[d]` do padrão
ssh rastor-tec 'pkill -f "[d]esfazer-ssh.sh"; rm -f /root/desfazer-ssh.sh'
```

**O `[d]` do passo 5 não é firula.** Sem ele o padrão do `pkill` casa com a
*própria* linha de comando da sessão que o executa, e ela se mata — devolvendo
`exit 255`. Aconteceu aqui em 08/09: o cancelamento funcionou, a sessão caiu
junto, e foi preciso reconectar para conferir o estado.

### Antes de tudo: por que editar `sshd_config` **não** resolve

`/etc/ssh/sshd_config` faz `Include /etc/ssh/sshd_config.d/*.conf` na linha 12,
e **no sshd a PRIMEIRA ocorrência de uma opção vence** (ao contrário de quase
toda configuração de Unix, onde ganha a última). Os drop-ins de hoje se
contradizem:

| arquivo | diz | efeito |
|---|---|---|
| `50-cloud-init.conf` | `PasswordAuthentication yes` | **vence** (ordena antes) |
| `60-cloudimg-settings.conf` | `PasswordAuthentication no` | ignorado |

A imagem do Ubuntu já vinha endurecida; o cloud-init reabriu. Quem escrever
`PasswordAuthentication no` no arquivo principal reinicia o serviço, vai embora
achando que resolveu, e **nada muda** — `sshd -T` continua dizendo `yes`. Por
isso o arquivo se chama `00-` : ordena antes de todos, e sobrevive ao
cloud-init reescrever o `50-`.

### Os passos, nesta ordem

```bash
# 1. Levar o arquivo (NÃO instalar ainda)
scp deploy/vps/sshd-endurecimento.conf rastor-tec:/tmp/00-rastor-endurecimento.conf

# 2. Ensaiar numa árvore isolada — /etc/ssh continua intacto.
#    Isto já foi feito em 08/09/2026 e o resultado está no fim desta seção.
ssh rastor-tec '
  rm -rf /tmp/ensaio-ssh && mkdir -p /tmp/ensaio-ssh/sshd_config.d
  cp /etc/ssh/sshd_config.d/*.conf /tmp/ensaio-ssh/sshd_config.d/
  cp /tmp/00-rastor-endurecimento.conf /tmp/ensaio-ssh/sshd_config.d/
  sed "s|^Include /etc/ssh/sshd_config.d/\*.conf|Include /tmp/ensaio-ssh/sshd_config.d/*.conf|" \
      /etc/ssh/sshd_config > /tmp/ensaio-ssh/sshd_config
  sshd -t -f /tmp/ensaio-ssh/sshd_config && echo "sintaxe OK"
  sshd -T -f /tmp/ensaio-ssh/sshd_config | grep -E "^permitrootlogin|^passwordauth|^authenticationmethods"
'

# 3. TROCAR A SENHA DO ROOT — antes de instalar, não depois.
#    Ela deixa de abrir o SSH, mas continua valendo no console VNC do provedor,
#    que é a única porta que sobra se algo der errado no passo 5.
ssh rastor-tec 'passwd root'

# 4. Instalar
scp deploy/vps/sshd-endurecimento.conf rastor-tec:/tmp/00-rastor-endurecimento.conf
ssh rastor-tec 'install -m 644 -o root -g root \
    /tmp/00-rastor-endurecimento.conf /etc/ssh/sshd_config.d/00-rastor-endurecimento.conf
  sshd -t && echo "config valida"'

# 5. Recarregar — e NÃO FECHAR ESTA SESSÃO.
ssh rastor-tec 'systemctl reload ssh && sshd -T | grep -E "^permitrootlogin|^passwordauth"'

# 6. Numa sessão NOVA, com a atual ainda aberta, provar que a chave entra:
ssh rastor-tec 'echo "entrei por chave"'

# 7. Provar que a senha NÃO entra mais (deve responder "Permission denied (publickey)"):
ssh -o PreferredAuthentications=password -o PubkeyAuthentication=no root@169.58.49.81
```

**Se o passo 6 falhar**, não feche a sessão do passo 5. Desfaça com
`rm /etc/ssh/sshd_config.d/00-rastor-endurecimento.conf && systemctl reload ssh`.

### O que o ensaio de 08/09/2026 devolveu

```
sintaxe OK
permitrootlogin           without-password   (era: yes)
passwordauthentication    no                 (era: yes)
kbdinteractiveauthentication no
authenticationmethods     publickey          (era: any)
```

`prohibit-password` e não `no`: **todo o acesso operacional desta VPS é root por
chave** — `rastor-tec`, `claude-deploy@trackmax` são as duas autorizadas, e não há usuário não-root com sudo para assumir o lugar.
`PermitRootLogin no` quebraria deploy e backup no mesmo minuto. Conferido antes
de escrever: **nenhum dos três depende de senha.**

> **A VPS é compartilhada** (`tec.trackmax.com.br`, `portal-tags.trackmax.com.br`).
> O passo 4 fecha o login por senha para **todo mundo**, e não só para o RASTOR.
> Os dois terceiros com chave autorizada continuam entrando; quem entrasse por
> senha, não. Avise antes.

---

## 8.1 Domínio próprio de uma empresa (white-label)

Desde 24/09/2026 cada empresa pode ter os links que vão ao **cliente final**
saindo no domínio dela — fatura, pesquisa de satisfação, indicação, contrato
para assinar e o endereço de conferência impresso no PDF. O campo é
`tenants.dns_rastor`, editável só pelo super_admin no Cadastro da Empresa
("Domínio próprio"), e é lido por `backend-node/src/core/dominio-do-tenant.ts`.

**Preencher o campo não faz o domínio funcionar.** Ele muda o que o sistema
escreve no link; quem faz o link ABRIR é o servidor. Os três passos, nesta
ordem — e o campo é o ÚLTIMO:

```bash
# 1. A empresa aponta o DNS dela para esta VPS (registro A -> 169.58.49.81).
dig +short painel.empresax.com.br      # tem de devolver o IP da VPS

# 2. Vhost e certificado, iguais aos do painel principal
D=painel.empresax.com.br
sed "s/SEU_DOMINIO/$D/g" deploy/vps/nginx-painel.modelo.conf > /etc/nginx/sites-available/$D
ln -sf ../sites-available/$D /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx && certbot --nginx -d $D
curl -sI https://$D/api/health | head -1       # 200, e sem aviso de certificado

# 3. Só agora, no painel: Cadastro da Empresa -> Domínio próprio
```

**A marca (24/09/2026).** Com o domínio de pé, o painel naquele endereço já
nasce com a marca da empresa — inclusive na aba e no atalho do celular, que
antes eram fixos "RASTOR". Quem entrega isso é `GET /api/marca`, que responde
pelo **domínio** e não pela sessão, porque a aba precisa estar certa antes do
login existir. São dois arquivos, em Cadastro da Empresa › Contato:

| campo | forma | onde aparece |
|---|---|---|
| Logo | livre (horizontal é o comum) | painel, portal do cliente, contrato |
| Ícone | **quadrado, 512x512** | aba do navegador, atalho no celular, PWA |

O logo não serve de ícone: reduzido a 32x32, um logo de 900x219 vira uma tira
ilegível. Sem ícone próprio cadastrado, ficam os do RASTOR — nunca uma lista
vazia, porque manifesto sem ícone faz o navegador recusar a instalação.

Detalhes que já seriam armadilha:

- **O domínio não autentica ninguém.** A empresa continua saindo do JWT, e não
  do `Host` — cabeçalho que qualquer um forja. O domínio é só a marca com que o
  link sai. Por isso qualquer domínio apontado para cá abre o painel inteiro:
  isso não é vazamento, é o mesmo painel, com o mesmo login.
- **Valor inválido cai no `APP_URL` em silêncio para o cliente, e com aviso no
  log.** `painel.empresax.com.br/painel`, `http://...` e espaço no meio são
  recusados de propósito: honrar o que foi digitado mandaria o cliente para um
  link que não abre, e ninguém ligaria uma coisa à outra. Procure
  `dominio proprio invalido` no log da api.
- **A troca leva até 60 s para valer** — o domínio fica lembrado em memória
  para não consultar o banco a cada mensagem da régua.
- **O webhook de cobrança NÃO usa o domínio próprio**, de propósito: ele é
  chamado por um programa, e depende de certificado que está com a empresa.
  Certificado vencido lá derrubaria a baixa de pagamento aqui, do jeito mais
  silencioso que existe. Ele continua em `APP_URL`. Vale o mesmo para o webhook
  do bot.
- **A aba pisca com o nome antigo por alguns milissegundos.** O `index.html` é
  um só e estático; a marca chega por JavaScript logo depois. A alternativa era
  um bloco de nginx e um deploy por empresa — esse preço é maior.
- **Nada vigia o certificado do domínio da empresa.** Se ele vencer, o cliente
  recebe link que abre com aviso de segurança e ninguém aqui fica sabendo.
  Certbot renova sozinho o que estiver instalado nesta VPS; domínio apontado
  para cá mas com certificado emitido em outro lugar é problema de quem emitiu.

---

## 9. Migrar para outro servidor (cutover com DNS)

Mudar a produção de máquina — o caso concreto: **sair da Contabo/França
(169.58.49.81) para um servidor no Brasil**, pela latência (medida em 09/09:
~850 ms por requisição do Brasil, contra 6–48 ms de dentro) e pela
transferência internacional de dado pessoal.

Os dados são pequenos (medido em 09/09: banco ~19 MB, uploads ~108 KB; em 16/09
o mapa de arquitetura registra PostgreSQL com 26 MB e uploads com 192 KB): mover
é trivial. O que
exige cuidado é o `APP_KEY`, o DNS e o certificado. **O servidor antigo fica
intacto até o novo ser aprovado — ele é o rollback.**

> **A armadilha central: NÃO rode `gen-secrets.sh` no servidor novo.** Ele gera
> um `APP_KEY` novo, e com chave diferente da que cifrou o banco toda credencial
> de integração (`ENC:`) vira lixo ilegível — o sistema sobe, o login funciona,
> e a sincronização/cobrança param sem mensagem que explique. Migrar é
> **copiar o `.env` do servidor atual**, não gerar um. Ver seção 5.

### Pré-requisitos (só o dono provê)

- **Servidor de destino** no Brasil: Ubuntu 22.04/24.04, acesso root/SSH. (São
  Paulo dá a menor latência.)
- **Controle do DNS** de `painel.rastor.com.br` — para trocar o registro A.
- **Reduzir o TTL do DNS** para 300 s com um dia de antecedência: encurta a
  janela de propagação no dia do corte.

### Preparar o novo (sem downtime — o antigo segue servindo)

```bash
# no NOVO servidor
bash deploy/vps/bootstrap.sh                       # Docker, nginx do host, certbot, firewall
git archive HEAD | ssh NOVO "tar -x -C /opt/rastor"   # do repositorio, o commit em producao

# .env: COPIAR do antigo, preservando APP_KEY/JWT_SECRET — nunca gerar novo
scp rastor-tec:/opt/rastor/.env /tmp/env-antigo && scp /tmp/env-antigo NOVO:/opt/rastor/.env

# certificado: copiar o do antigo evita a janela sem HTTPS (o cert vale pelo
# DOMINIO, nao pela maquina; o certbot renova depois, ja no novo)
ssh rastor-tec "tar czf - -C /etc/letsencrypt ." | ssh NOVO "mkdir -p /etc/letsencrypt && tar xzf - -C /etc/letsencrypt"

# vhost do painel + subir a stack
ssh NOVO "cp /opt/rastor/deploy/vps/nginx-painel.modelo.conf /etc/nginx/sites-available/painel.rastor.com.br && \
          ln -sf ../sites-available/painel.rastor.com.br /etc/nginx/sites-enabled/ && nginx -t && systemctl reload nginx && \
          cd /opt/rastor && docker compose up -d --build"
```

Restaurar um dump recente e **validar por IP** antes de tocar no DNS (o
`--resolve` finge o domínio sem mudar o DNS de verdade):

```bash
# dump recente do antigo -> novo (ver seção 5 para o comando completo)
curl --resolve painel.rastor.com.br:443:IP_DO_NOVO https://painel.rastor.com.br/api/health
```

### O corte (downtime de minutos)

```bash
ssh rastor-tec "cd /opt/rastor && docker compose stop api"   # antigo para de escrever
# dump FINAL do antigo -> restaurar no novo (secao 5) -> migrar.mjs no novo
# só então: trocar o registro A de painel.rastor.com.br para IP_DO_NOVO
```

Com o TTL baixo, a propagação é de minutos. Validar no novo: os cinco
cabeçalhos, o `/api/health` com o commit certo, o vigia limpo (seção 7), e um
login real.

### Depois

- **Guardar o backup permanente** e o `.env` como manda
  `dados-reais-em-backup-banco-limpo` — o `.env` do novo tem de ter o mesmo
  `APP_KEY`.
- **Não apagar o servidor antigo por alguns dias.** Rollback = reapontar o
  registro A de volta para 169.58.49.81 (que ficou intacto). Só desligar
  depois de o novo rodar um ciclo completo (backup, régua se ligada, sync).
- **Rever o `server_tokens`/HSTS** e conferir que os vhosts de terceiros
  (`tec.trackmax.com.br`, `portal-tags`) **não** precisam ir junto — eles são
  de outros sites e ficam onde estão.

---

## Armadilhas que já custaram caro

| Armadilha | O que a evita hoje |
|---|---|
| Documentação descrevendo um sistema que mudou | este arquivo e o `deploy.sh` leem `DB_PROVIDER`, em vez de assumir |
| `prisma db push` desfaz índice sobre expressão e coluna gerada | `prisma/sql/repetiveis/`, aplicado **depois** do push |
| Delta em dialeto errado quebra a instalação no meio | cabeçalho `-- dialeto:` obrigatório, com teste que reprova |
| Variável nova não chega ao container | `src/config/contrato-de-ambiente.test.ts` compara as três listas |
| Domínio fixo no código manda cliente para o painel errado | `APP_URL` obrigatória + `src/config/portabilidade.test.ts` |
| Seed indo para o banco errado em silêncio | os `.mjs` carregam `dotenv` e respeitam `DB_PROVIDER` |
| `tar -x` não apaga arquivo removido | passo 0 do `deploy.sh` para deltas SQL e bundles; o resto, apagar à mão |
| Cron do host fora do repositório | jobs de negócio dentro da API; backup, restauração e vigia em `scripts/cron.d-rastor`, versionado |
| `CRON_TZ` que parece funcionar e não funciona | horários do cron escritos como hora do host; `config/agendamento-do-host.test.ts` reprova a variável |
