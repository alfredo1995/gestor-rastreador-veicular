#!/usr/bin/env bash
#
# Processo OFICIAL de implantacao do RASTOR — instalacao nova e atualizacao.
#
# ─── Por que este arquivo foi reescrito em 21/08/2026 ─────────────────
#
# A versao anterior instalava um sistema que nao existe mais. Ela era
# inteiramente MariaDB — `mysqldump`, `docker exec rastor-db mariadb`, seeds em
# `docker/mariadb/seeds/` — e a producao passou a rodar em PostgreSQL em
# 19/08/2026. Quem seguisse o runbook subiria uma instalacao diferente da real
# e so descobriria ao comparar.
#
# Pior: nenhuma etapa aplicava `prisma/sql/`. `prisma db push` leva o SCHEMA ao
# banco, mas ha coisas que o schema Prisma nao sabe expressar — indice sobre
# expressao, coluna gerada, correcao de dado. Elas ficavam de fora, sem aviso.
# Uma delas era `vehicles.sem_placa`: nasceu como coluna comum no PostgreSQL, e
# desde o corte todo veiculo cadastrado entrava com ela nula, bagunçando a
# ordem da listagem uma linha por vez.
#
# ─── As tres etapas, nesta ordem ──────────────────────────────────────
#
#   1. schema    `prisma db push`  — cria/ajusta tabelas e colunas
#   2. deltas    `prisma/migrar.mjs` — aplica o que o push nao sabe fazer,
#                                      e REFAZ o que o push desfaz
#   3. seed      `prisma/seed-base.mjs` — usuarios e planos minimos; preserva
#                                        senha de quem ja existe
#
# A ordem importa: o push reconcilia o banco com o schema e DESFAZ o que nao
# conhece, entao o migrador tem de vir depois dele, sempre.
#
# ─── Uso ──────────────────────────────────────────────────────────────
#
#   ./deploy/vps/deploy.sh              instala ou atualiza
#   ./deploy/vps/deploy.sh --com-demo   idem, e popula dados de demonstracao
#   ./deploy/vps/deploy.sh --sem-build  so aplica banco (nao reconstroi imagem)
#
# Idempotente: rodar de novo nao duplica nada.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
cd "$REPO_ROOT"

COM_DEMO=0
SEM_BUILD=0
for arg in "$@"; do
  case "$arg" in
    --com-demo)  COM_DEMO=1 ;;
    --sem-build) SEM_BUILD=1 ;;
    *) echo "opcao desconhecida: $arg" >&2; exit 2 ;;
  esac
done

[[ -f .env ]] || {
  echo "ERRO: .env ausente em $REPO_ROOT" >&2
  echo "      Gere um com: ./deploy/vps/gen-secrets.sh https://painel.suaempresa.com.br" >&2
  echo "      O molde de todas as variaveis esta em .env.docker.example" >&2
  exit 1
}
set -a; . ./.env; set +a

# `APP_KEY` perdido = credencial de integracao cifrada no banco irrecuperavel.
: "${APP_KEY:?APP_KEY ausente no .env}"
: "${JWT_SECRET:?JWT_SECRET ausente no .env}"
: "${APP_URL:?APP_URL ausente no .env — e o dominio que vai nos links enviados ao cliente}"

# PostgreSQL e o UNICO banco desde 28/09/2026 (MariaDB removido). O default
# virou `postgres`; `mysql` e recusado de vez — nao ha para onde apontar, e
# aceitar reabriria o alcapao do "deploy perdeu os acessos".
PROVIDER="${DB_PROVIDER:-postgres}"
if [[ "$PROVIDER" != "postgres" ]]; then
  echo "ERRO: DB_PROVIDER=$PROVIDER nao e suportado — o MariaDB foi removido em 28/09/2026. Use postgres." >&2
  exit 1
fi
CONTAINER_DB="rastor-pg"
SCHEMA="prisma/schema.postgres.prisma"
: "${PG_PASSWORD:?PG_PASSWORD ausente no .env}"

echo "======================================================================"
echo " RASTOR — implantacao"
echo " banco ativo : $PROVIDER ($CONTAINER_DB)"
echo " schema      : $SCHEMA"
echo " dominio     : $APP_URL"
echo "======================================================================"

# ── 0. Faxina do que o `tar -x` deixou para tras ───────────────────────
#
# O deploy e `git archive | tar -x`, e `tar -x` NAO APAGA: arquivo removido ou
# renomeado num commit continua no servidor para sempre. Em pasta de codigo
# isso e lixo; em `prisma/sql/` e perigoso, porque o migrador roda TUDO que
# encontra ali.
#
# Aconteceu em 21/08/2026: `repetiveis/02-vehicles-sem-placa-coluna-gerada.sql`
# foi renomeado, a versao velha ficou no servidor, e ela recriava a coluna
# GERADA que a nova acabara de converter em comum. So nao quebrou porque a
# ordem alfabetica pos a velha antes da nova — sorte, nao desenho.
#
# `MANIFESTO_SQL` e versionado e conferido por teste
# (src/config/portabilidade.test.ts), entao nao tem como divergir da pasta.
MANIFESTO_SQL="backend-node/prisma/sql/.manifesto"
if [[ -f "$MANIFESTO_SQL" ]]; then
  # `tr -d` porque um CR no fim de cada linha faz `grep -qxF` nao casar com
  # NADA — e ai a faxina apaga os deltas validos, que e o oposto do trabalho
  # dela. Aconteceu na estreia deste passo, em 21/08/2026: o `.gitattributes`
  # nao cobria o `.manifesto` (sem extensao) e ele viajou com CRLF.
  ESPERADOS="$(mktemp)"
  tr -d '\r' < "$MANIFESTO_SQL" | grep -vE '^[[:space:]]*(#|$)' > "$ESPERADOS"

  # Piso de sanidade. Passo que APAGA baseado numa lista precisa se recusar a
  # agir quando a lista parece errada: lista vazia ou truncada apagaria a
  # pasta inteira, e o operador so descobriria no proximo servidor novo.
  QUANTOS="$(wc -l < "$ESPERADOS")"
  if [[ "$QUANTOS" -lt 5 ]]; then
    echo "==> 0/5 AVISO: manifesto com so $QUANTOS entradas; faxina PULADA por seguranca." >&2
  else
    echo "==> 0/5 removendo deltas que sairam do repositorio ($QUANTOS esperados)..."
    find backend-node/prisma/sql -name '*.sql' -print | while read -r arq; do
      rel="${arq#backend-node/prisma/sql/}"
      if ! grep -qxF "$rel" "$ESPERADOS"; then
        echo "    apagando $rel (nao esta mais no repositorio)"
        rm -f "$arq"
      fi
    done
  fi
  rm -f "$ESPERADOS"
else
  echo "==> 0/5 AVISO: $MANIFESTO_SQL ausente; faxina de deltas antigos pulada." >&2
fi

# ── 0b. Bundles mortos em public/assets ────────────────────────────────
#
# Mesmo `tar -x` que nao apaga, outro efeito: cada build gera um nome novo
# (`index-<hash>.js`), e o anterior fica no servidor para sempre. Em 21/08/2026
# a v6.4.0 tirou 8 bundles e 6,6 MB do REPOSITORIO — e tres deploys depois o
# SERVIDOR ja tinha quatro sobras de novo, porque a limpeza foi feita de um
# lado so.
#
# Aqui o manifesto e o proprio `index.html`: ele referencia exatamente os
# arquivos que a pagina precisa para abrir. Se algum sumisse, o painel ficaria
# branco no primeiro acesso — entao a lista se prova sozinha.
if [[ -f public/index.html && -d public/assets ]]; then
  REFERENCIADOS="$(grep -oE 'assets/[A-Za-z0-9._-]+' public/index.html | sed 's|^assets/||' | sort -u)"
  # Mesmo piso de sanidade do passo acima: sem referencia nenhuma, o `index.html`
  # veio truncado — e apagar a pasta inteira derrubaria o painel.
  if [[ -z "$REFERENCIADOS" ]]; then
    echo "==> 0/5 AVISO: index.html nao referencia asset nenhum; faxina de bundles PULADA." >&2
  else
    find public/assets -type f -printf '%f\n' | while read -r nome; do
      if ! printf '%s\n' "$REFERENCIADOS" | grep -qxF "$nome"; then
        echo "    apagando public/assets/$nome (build antigo)"
        rm -f "public/assets/$nome"
      fi
    done
  fi
fi

# ── 1. Containers ──────────────────────────────────────────────────────
if [[ "$SEM_BUILD" -eq 0 ]]; then
  echo "==> 1/5 subindo containers (build)..."
  docker compose up -d --build
else
  echo "==> 1/5 subindo containers (sem build)..."
  docker compose up -d
fi

# ── 2. Esperar o banco ATIVO ───────────────────────────────────────────
echo "==> 2/5 aguardando $CONTAINER_DB ficar healthy..."
for i in $(seq 1 40); do
  status="$(docker inspect -f '{{.State.Health.Status}}' "$CONTAINER_DB" 2>/dev/null || echo starting)"
  [[ "$status" == "healthy" ]] && break
  sleep 3
  if [[ $i -eq 40 ]]; then
    echo "ERRO: $CONTAINER_DB nao ficou healthy." >&2
    docker compose logs postgres | tail -40
    exit 1
  fi
done
echo "    healthy."

# A api tambem precisa estar de pe: e dentro dela que o schema e os deltas
# rodam. Usar o container da propria aplicacao garante que o Prisma e a versao
# EXATA que o sistema usa — um container avulso poderia trazer outra.
echo "    aguardando rastor-api..."
for i in $(seq 1 40); do
  status="$(docker inspect -f '{{.State.Health.Status}}' rastor-api 2>/dev/null || echo starting)"
  [[ "$status" == "healthy" ]] && break
  sleep 3
  if [[ $i -eq 40 ]]; then
    echo "ERRO: rastor-api nao ficou healthy." >&2
    docker compose logs api | tail -60
    exit 1
  fi
done
echo "    healthy."

# ── 2b. Reapontar o nginx do web para a API recriada ───────────────────
#
# `docker compose up --build` RECRIA o container da api, e ele volta com um IP
# NOVO na rede do compose. O nginx do `rastor-web` resolve `api:3000` UMA vez,
# no start dos workers, e guarda o IP: como o `web` nao e recriado (nada nele
# mudou), ele segue mandando para o IP MORTO da api antiga -> 502 Bad Gateway
# para o publico, com a api saudavel por dentro. Aconteceu em 29/09/2026 depois
# de um deploy: health interno 200, painel 502. `nginx -s reload` re-resolve o
# upstream sem derrubar o web. Idempotente: se o web ja aponta certo, nao muda
# nada. `|| true` porque um web ainda subindo nao deve abortar o deploy.
echo "    reapontando o nginx do web para a api..."
docker exec rastor-web nginx -s reload 2>/dev/null && echo "    web recarregado." || echo "    (web nao recarregado agora; confira 'docker compose ps')"

# ── 3. Schema ──────────────────────────────────────────────────────────
#
# Antes do push, a pasta `antes-do-push/`: sao correcoes de estado que o push
# NAO tolera encontrar. Hoje ha uma — coluna gerada, que faz o push abortar sem
# nem comecar, e que o migrador normal (posterior ao push) nunca alcancaria.
echo "==> 3/5 preparando o banco para o push..."
docker exec rastor-api node prisma/migrar.mjs --antes-do-push

echo "    aplicando o schema ($SCHEMA)..."
# SEM `--accept-data-loss`, de proposito. Com ele, o push apagaria em silencio
# tudo que nao esta no schema — foi assim que se descobriu que ele queria
# derrubar `schema_migrations` com 20 linhas dentro. Se ele reclamar de perda
# de dado, a resposta certa e declarar a tabela no schema, nao calar o aviso.
docker exec rastor-api node_modules/.bin/prisma db push --schema "$SCHEMA" --skip-generate

# ── 4. Deltas ──────────────────────────────────────────────────────────
#
# Depois do push, sempre. O push desfaz indice sobre expressao e coluna gerada,
# e a pasta `prisma/sql/repetiveis/` existe para reconstruir os dois.
echo "==> 4/5 aplicando os deltas de banco..."
docker exec rastor-api node prisma/migrar.mjs

# ── 5. Seed ────────────────────────────────────────────────────────────
#
# `seed-base.mjs` cria a empresa demonstracao, o super admin e os planos, e NAO
# sobrescreve senha de usuario que ja existe.
#
# Em PRODUCAO ele SE RECUSA a rodar sem senha forte vinda de fora — as senhas
# padrao dele estao escritas no repositorio, e planta-las num servidor publico
# e entregar o sistema a quem leu o README. A recusa e o comportamento CERTO, e
# nao um erro do deploy: numa atualizacao nao ha nada para semear.
#
# Servidor NOVO precisa do primeiro login, e ai a chamada e outra:
#   SEED_SUPER_SENHA=... SEED_ADMIN_SENHA=... node prisma/seed-base.mjs --producao
echo "==> 5/5 seed base..."
if docker exec rastor-api node prisma/seed-base.mjs; then
  :
else
  echo "    seed nao aplicado. Em producao isso e esperado."
  echo "    Servidor NOVO precisa do primeiro login:"
  echo "      docker exec -e SEED_SUPER_SENHA=<forte> -e SEED_ADMIN_SENHA=<forte> \\"
  echo "        rastor-api node prisma/seed-base.mjs --producao"
fi

if [[ "$COM_DEMO" -eq 1 ]]; then
  echo "    populando dados de demonstracao (APAGA a demo anterior do tenant)..."
  docker exec rastor-api node prisma/seed-demo.mjs
fi

# ── Verificacao ────────────────────────────────────────────────────────
echo
echo "==> verificando..."
docker exec rastor-api wget -qO- http://localhost:3000/api/health && echo
docker exec rastor-api node prisma/migrar.mjs --lista | tail -1

# Aspas no delimitador: o texto abaixo e INSTRUCAO para quem le, e `$D` tem de
# aparecer literalmente. Sem elas o bash expandiria a variavel (vazia) e o
# comando sairia pela metade.
cat <<'TXT'

======================================================================
Stack no ar. A API responde em 127.0.0.1:8080 (interno).

Falta, se for instalacao nova, o nginx do HOST e o SSL:
  D=painel.suaempresa.com.br
  sed "s/SEU_DOMINIO/$D/g" deploy/vps/nginx-painel.modelo.conf > /etc/nginx/sites-available/$D
  ln -sf /etc/nginx/sites-available/$D /etc/nginx/sites-enabled/
  nginx -t && systemctl reload nginx
  certbot --nginx -d $D

Procedimentos de backup, restauracao e rollback: deploy/vps/RUNBOOK.md
======================================================================
TXT
