---
name: VPS de producao - acesso e operacao
description: Endpoints, paths e comandos da VPS onde o RASTOR Node roda hoje (169.58.49.81). SEM senhas - estas vivem em /opt/rastor/.env na VPS.
type: reference
---

# VPS de producao — acesso

> **Producao mudou de servidor em 14/08/2026.** `painel.rastor.com.br` aponta
> para **169.58.49.81**. As duas VPS anteriores estao descritas no fim deste
> arquivo — elas nao servem mais o painel, e conectar nelas achando que e
> producao e o erro que este aviso existe para evitar.

## Conexao

- **Host:** `169.58.49.81` (`tec.trackmax.com.br`)
- **Porta SSH:** 22 · **User:** `root` · **Hostname:** `vmi3454311`
- **OS:** Ubuntu 24.04.4 LTS · 8 vCPU, 23 GB RAM, 290 GB SSD

```bash
ssh rastor-tec          # alias em ~/.ssh/config, chave ~/.ssh/rastor_tec_novo
```

A chave de acesso foi ROTACIONADA em 24/08/2026: a antiga (`rastor_tec`,
SHA256:AY5O3YY3svPUyDioIOwb+r60v0NAQooi1oZLbMWQU80) **vazou em texto puro** —
foi colada inteira numa conversa — e era ed25519 SEM SENHA, ou seja, root
imediato para quem a tivesse. Removida de `/root/.ssh/authorized_keys` e
apagada da maquina do dono. A que vale agora e `rastor_tec_novo`
(SHA256:nZPO833iZ/GbyrZa6dRaPNQ+gRKrFAM4yf58gS8UXso).

**A licao operacional:** para autorizar acesso em qualquer lugar so se
transmite a chave **publica** (`.pub`). A privada nunca sai da maquina — o
SSH a usa localmente para assinar. Pedir ou enviar a privada nao e atalho, e
troca de fechadura.

Conferido na rotacao: as outras duas chaves autorizadas na VPS
(`claude-deploy@trackmax` e `s5willianmax@gmail.com`) sao de TERCEIROS e nao
foram tocadas. Copia do arquivo em `/root/.ssh/authorized_keys.bak-24ago`.

A chave original (ed25519) tinha sido autorizada em 14/08/2026.

**Login por senha foi DESLIGADO em 08/09/2026.** `sshd -T` devolve
`passwordauthentication no`, `permitrootlogin without-password` e
`authenticationmethods publickey`; a tentativa por senha responde
`Permission denied (publickey)`. O arquivo e
`deploy/vps/sshd-endurecimento.conf`, instalado como
`/etc/ssh/sshd_config.d/00-rastor-endurecimento.conf` — o prefixo `00-` importa,
porque no sshd a PRIMEIRA ocorrencia vence e os drop-ins da imagem se
contradizem. Procedimento na secao 8 do RUNBOOK.

**A senha do root foi TROCADA em 08/09/2026**, fechando a pendencia aberta em
24/08. Ela agora so serve ao console VNC do provedor — o SSH nao a aceita.

Como foi feita, e por que assim: gerada NO SERVIDOR (`openssl rand`, 32
caracteres), aplicada por `chpasswd` lendo do stdin — sem passar por argumento
de linha de comando, que apareceria em `ps`, e **sem ir para stdout**. O motivo
e literal: a senha anterior estava comprometida por ter circulado em texto puro,
e imprimi-la numa conversa repetiria o incidente que a troca existe para
encerrar.

O valor ficou em `/root/senha-root-nova.txt` (modo 600). **Quem o le e o dono,
do proprio terminal, e apaga o arquivo depois.** O hash anterior esta em
`/root/.shadow-root.bak-08set`, tambem 600, para a troca ser reversivel.

## Este servidor NAO e exclusivo do RASTOR

Convivem aqui, no nginx nativo do host (fora do Docker):

| Vhost | O que e |
|---|---|
| `tec.trackmax.com.br` | site PHP 8.4 + phpMyAdmin + FTP |
| `portal-tags.trackmax.com.br` | portal TAGMAX |
| `tagmax-ingest-5055` | ingestao OsmAnd na 5055 |

Duas consequencias praticas, as duas ja sentidas no deploy:

1. **O nginx do host e de todo mundo.** O RASTOR entrou como mais um vhost
   (`painel.rastor.com.br`) fazendo proxy para `127.0.0.1:8080`. Nunca mexer
   nos outros arquivos de `sites-enabled/`.
2. **Ha um MariaDB nativo na 3306**, servindo o site PHP. O banco do RASTOR e
   outro, dentro do Docker, publicado em `127.0.0.1:3307` via `DB_PORT_HOST`
   no `.env`. Sao bancos diferentes: `tracktvo` (nativo) x
   `tracktvo_rastor_v1` (container).

## Endpoints publicos

| URL | Sistema |
|---|---|
| `https://painel.rastor.com.br` | painel RASTOR (rastor-web) |
| `https://painel.rastor.com.br/api/health` | health da API (rastor-api) |

SSL Let's Encrypt emitido em 14/08/2026, valido ate **12/11/2026**, renovacao
automatica verificada com `certbot renew --dry-run`.

## Paths

- `/opt/rastor/` — codigo + docker-compose + `.env`
- `/opt/rastor/.env` — segredos (chmod 600). **APP_KEY perdido = credenciais de
  integracao cifradas no banco viram lixo irrecuperavel.**
- `/etc/nginx/sites-available/painel.rastor.com.br` — vhost do host
- `/etc/letsencrypt/live/painel.rastor.com.br/` — certificado

## Operacao

```bash
cd /opt/rastor
docker compose ps
docker compose logs -f api
docker compose restart api
docker compose up -d --build api      # apos atualizar o codigo

# banco (o do RASTOR, no container)
set -a; . /opt/rastor/.env; set +a
docker exec -it rastor-db mariadb -uroot -p"$DB_ROOT_PASSWORD" "$DB_DATABASE"
```

### Atualizar o codigo

O `/opt/rastor` NAO e um clone git — o codigo chega por `git archive` da
maquina de desenvolvimento, o que evita por credencial do GitHub no servidor:

```bash
# do repo local:
git archive --format=tar HEAD | ssh rastor-tec "tar -x -C /opt/rastor"
ssh rastor-tec "cd /opt/rastor && docker compose up -d --build api"
```

Lembrete que ja custou uma confusao: **o container roda o codigo da IMAGEM.**
Atualizar `/opt/rastor` e reexecutar algo com `docker compose exec` continua
rodando o codigo antigo ate a imagem ser reconstruida.

**Isso vale para a API, nao para o painel.** O `web` monta `./public` como
volume read-only (`./public:/var/www/rastor/public:ro`), entao o build do React
entra no ar assim que o `git archive` termina — sem `--build`, sem restart.
Reconstruir o `web` para publicar frontend e trabalho a toa.

Ordem que importa quando a mudanca inclui coluna nova: **SQL primeiro, codigo
depois.** A API nova consulta a coluna nova; subir o codigo antes do ALTER
derruba a rota com "column does not exist" durante o intervalo.

E o `git archive` reescreve os arquivos com as permissoes do repo — o
`chmod +x` de `scripts/*.sh` se perde a cada deploy.

### Schema do banco

`prisma db push` roda num container node descartavel, e ele precisa de openssl
— sem isso o engine falha com um erro de JSON que nao diz nada:

```bash
cd /opt/rastor; set -a; . ./.env; set +a
NET=$(docker network ls --format '{{.Name}}' | grep -E '_rastor$' | head -1)
docker run --rm --network "$NET" -v /opt/rastor/backend-node:/app -w /app \
  -e DATABASE_URL="mysql://${DB_USERNAME}:${DB_PASSWORD}@mariadb:3306/${DB_DATABASE}" \
  node:22-alpine sh -c 'apk add --no-cache openssl >/dev/null; \
    ./node_modules/.bin/prisma db push --accept-data-loss --skip-generate'
```

## Conferir que os vizinhos continuam de pe

Rodar **depois de qualquer mexida em nginx, firewall ou Docker** neste host:

```bash
systemctl is-active nginx mariadb php8.4-fpm
curl -s -o /dev/null -w '%{http_code}\n' https://tec.trackmax.com.br         # 200
curl -s -o /dev/null -w '%{http_code}\n' https://portal-tags.trackmax.com.br # 302
```

## Pendencias conhecidas

1. **Sem rotina de backup** deste banco. `scripts/backup-banco.sh` existe no
   repo, mas nao ha cron configurado.
2. **Senha root** circulou em texto puro — trocar e, depois, desabilitar
   `PasswordAuthentication`.
3. **PLATE_API_TOKEN vazio** no `.env`: consulta de placa fica off ate setar.

---

## Servidores anteriores (nao servem mais o painel)

| Host | Papel historico |
|---|---|
| `13.2.0.252` (SSH 4000 via 179.127.20.109) | producao ate 14/08/2026; ainda tem a stack e os DADOS antigos |
| `161.97.163.168` (Contabo) | primeiro deploy, 05/2026; tambem hospeda `vl01.trackmax.com.br` (ADB — NAO TOCAR) |

O servidor de `13.2.0.252` continua com o banco de producao antigo. Se algum
dia for preciso trazer aqueles dados para ca, e de la que eles saem.
