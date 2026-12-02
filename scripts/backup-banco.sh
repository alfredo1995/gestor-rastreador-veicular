#!/usr/bin/env bash
#
# Dump do banco de producao, comprimido e datado.
#
# Existe por dois motivos. O imediato: nao mexer em dado de producao sem ter
# como voltar. O permanente: ate agosto/2026 nao havia NENHUMA rotina de backup
# do banco — o unico backup registrado na VPS era um tar do /etc/nginx do dia
# do deploy.
#
# ─── Ele segue o banco ATIVO ──────────────────────────────────────────
# Em 19/08/2026 a producao passou de MariaDB para PostgreSQL (DB_PROVIDER no
# .env). Este script so sabia fazer `mysqldump`: a partir do corte ele
# continuaria salvando, todo dia as 3h, um MariaDB que nao recebe mais escrita
# — e o banco de verdade ficaria sem backup nenhum, sem nada indicando isso.
#
# Agora ele le `DB_PROVIDER` e salva o banco ativo. Enquanto o MariaDB seguir
# de pe como plano de volta, ele TAMBEM e salvo: durante a transicao os dois
# importam, e o dia em que o container for desligado o script simplesmente
# deixa de tentar.
#
#   ./scripts/backup-banco.sh                 # dump em /opt/rastor/backups
#   ./scripts/backup-banco.sh /outro/destino
#
# Todo dia as 3h (na VPS, como root):
#   0 3 * * * /opt/rastor/scripts/backup-banco.sh >> /var/log/rastor-backup.log 2>&1
set -euo pipefail

DESTINO="${1:-/opt/rastor/backups}"
COMPOSE_DIR="${COMPOSE_DIR:-/opt/rastor}"
MANTER_DIAS="${MANTER_DIAS:-14}"

cd "$COMPOSE_DIR"

# As credenciais vem do proprio .env da stack — nao ficam neste arquivo, que e
# versionado.
if [ ! -f .env ]; then
  echo "ERRO: $COMPOSE_DIR/.env nao encontrado." >&2
  exit 1
fi
set -a; . ./.env; set +a

mkdir -p "$DESTINO"
CARIMBO="$(date +%Y%m%d-%H%M%S)"
ATIVO="${DB_PROVIDER:-postgres}"

# ─── Conferencias de um dump ──────────────────────────────────────────
# Um dump pode falhar DEPOIS de ja ter escrito bytes; sem estas checagens um
# arquivo truncado passaria por backup valido ate o dia em que fosse preciso.
#
# `-s` (tamanho > 0) NAO basta: quando o dump falha na conexao e nao escreve
# nada, o gzip ainda produz um arquivo de 20 bytes so com o cabecalho dele.
# Foi exatamente o que ficou no disco na primeira tentativa aqui — um "backup"
# de 20 bytes ao lado dos de verdade, indistinguivel numa listagem apressada.
# Por isso a checagem e pelo CONTEUDO: tem que haver tabela dentro.
conferir_dump() {
  local arquivo="$1" rotulo="$2"

  if [ ! -s "$arquivo" ] || [ "$(stat -c%s "$arquivo" 2>/dev/null || echo 0)" -lt 1024 ]; then
    echo "ERRO [$rotulo]: dump vazio ou pequeno demais para ser um banco. Removido." >&2
    rm -f "$arquivo"; return 1
  fi
  if ! gzip -t "$arquivo" 2>/dev/null; then
    echo "ERRO [$rotulo]: dump corrompido (gzip -t falhou). Removido." >&2
    rm -f "$arquivo"; return 1
  fi

  local tabelas
  tabelas="$(zcat "$arquivo" | grep -c '^CREATE TABLE' || true)"
  if [ "$tabelas" -lt 1 ]; then
    echo "ERRO [$rotulo]: dump sem nenhuma tabela. Removido." >&2
    rm -f "$arquivo"; return 1
  fi

  echo "[$(date +'%F %T')] ok [$rotulo] — $(du -h "$arquivo" | cut -f1), $tabelas tabelas"
  return 0
}

# O `</dev/null` nos dumps: `docker compose exec -T` LE o stdin. Sem ele, este
# script chamado por `ssh 'bash -s' < script.sh` engoliria o resto do proprio
# script — as linhas seguintes sumiriam sem erro nenhum. No cron nao morde
# (stdin ja e /dev/null), mas quem rodar daqui de fora leva o susto.

# ─── PostgreSQL ───────────────────────────────────────────────────────
backup_postgres() {
  : "${PG_PASSWORD:?PG_PASSWORD ausente no .env}"
  local banco="${PG_DATABASE:-rastor}" usuario="${PG_USERNAME:-rastor}"
  local arquivo="$DESTINO/rastor-pg-$CARIMBO.sql.gz"

  echo "[$(date +'%F %T')] dump PostgreSQL de $banco -> $arquivo"
  # --clean --if-exists: o arquivo restaura sobre um banco ja existente sem
  # exigir que alguem lembre de zerar antes.
  docker compose exec -T -e PGPASSWORD="$PG_PASSWORD" postgres \
    pg_dump --clean --if-exists --no-owner --no-privileges -U "$usuario" "$banco" </dev/null \
    | gzip -9 > "$arquivo"

  conferir_dump "$arquivo" "postgres" || return 1
  echo "  restaurar:  zcat $arquivo | docker compose exec -T -e PGPASSWORD=\"\$PG_PASSWORD\" postgres psql -U $usuario -d $banco"
  ULTIMO_ARQUIVO="$arquivo"
}

# ─── MariaDB ──────────────────────────────────────────────────────────
backup_mariadb() {
  : "${DB_DATABASE:?DB_DATABASE ausente no .env}"
  # root, e nao o usuario da aplicacao: o dump leva routines e events, que o
  # usuario comum nao consegue ler. O script pedia DB_PASSWORD e mandava com
  # `-u root` — o banco recusava e o backup nunca acontecia.
  : "${DB_ROOT_PASSWORD:?DB_ROOT_PASSWORD ausente no .env}"
  local arquivo="$DESTINO/rastor-$CARIMBO.sql.gz"

  echo "[$(date +'%F %T')] dump MariaDB de $DB_DATABASE -> $arquivo"
  # --single-transaction: dump consistente sem travar as tabelas, entao o
  # sistema segue no ar durante o backup.
  # --routines --events: procedures e agendamentos tambem, senao o restore vem
  # incompleto e so se descobre na hora errada.
  docker compose exec -T mariadb \
    mysqldump --single-transaction --routines --events --quick \
      -u root -p"$DB_ROOT_PASSWORD" "$DB_DATABASE" </dev/null \
    | gzip -9 > "$arquivo"

  conferir_dump "$arquivo" "mariadb" || return 1
  ULTIMO_ARQUIVO="$arquivo"
}

# O container esta rodando?
esta_de_pe() {
  docker compose ps --status running --format '{{.Service}}' 2>/dev/null | grep -qx "$1"
}

FALHAS=0
ULTIMO_ARQUIVO=""

if [ "$ATIVO" = "postgres" ]; then
  backup_postgres || FALHAS=$((FALHAS + 1))
  # O MariaDB continua sendo o plano de volta enquanto o container existir.
  # Quando for desligado de vez, este bloco simplesmente para de rodar.
  if esta_de_pe mariadb; then
    backup_mariadb || FALHAS=$((FALHAS + 1))
  else
    echo "  (MariaDB desligado — nada a salvar dele)"
  fi
else
  backup_mariadb || FALHAS=$((FALHAS + 1))
  if esta_de_pe postgres; then
    backup_postgres || FALHAS=$((FALHAS + 1))
  fi
fi

# Um backup que so existe na mesma maquina do banco protege contra erro humano,
# nao contra perda da maquina. Copie para fora tambem.
#
# ─── Por que a falha aqui e CONTADA, e nao fatal ──────────────────────
# Antes era `scp ... && echo ok`, com `set -e` ligado. Um scp que falhasse
# derrubava o script NESTE ponto — antes da limpeza dos antigos e antes do
# relatorio final de falhas. Ou seja: o destino fora do ar apagava do log
# justamente a linha que diria quantos backups falharam, e os dumps velhos
# paravam de ser removidos em silencio, ate o disco reclamar.
#
# O dump local ja esta salvo quando chegamos aqui. Perder a copia de fora e
# grave e precisa gritar, mas nao e motivo para abandonar o resto da rotina.
#
# ─── Por que nao se apaga nada do outro lado ──────────────────────────
# A limpeza abaixo vale so para `$DESTINO`, que e local. Apagar no destino
# exigiria interpretar `$BACKUP_REMOTO` como host:caminho e rodar um `find
# -delete` remoto a partir de uma string do `.env` — se ela estiver errada, o
# `find` apaga no lugar errado, e essa e a classe de erro que nao tem volta.
# O custo de nao apagar e conhecido e pequeno: ~256 KB por dia, uns 90 MB por
# ano. Fica declarado aqui em vez de virar surpresa.
#
# ─── Por que a copia de fora e CIFRADA (16/09/2026) ───────────────────
# O dump tem cliente, CPF, telefone, fatura — e credenciais de integracao
# (cifradas com APP_KEY, mas o resto nao). Mandar isso em claro para outra
# maquina e multiplicar onde o dado de cliente vive. Antes desta data a copia
# de fora nunca tinha sido ligada, entao nao ha arquivo em claro espalhado.
#
# A variavel mudou de nome de proposito: `BACKUP_REMOTO` era lida pela versao
# que mandava em claro. Com um nome novo, um deploy que traga o script ANTIGO
# de volta simplesmente nao envia nada — em vez de voltar a enviar em claro.
#
#   BACKUP_REMOTO_CIFRADO=rastor-backup:/srv/backups/rastor   (alias do ~/.ssh/config)
#   BACKUP_CHAVE_ARQUIVO=/root/.rastor-backup-chave           (frase-senha, chmod 600)
#
# A frase-senha tem de existir TAMBEM fora da VPS (cofre de senhas). Se a VPS
# for perdida — o cenario para o qual a copia existe — sem ela os arquivos de
# fora sao ilegiveis. Restaurar:
#   gpg -d rastor-pg-AAAAMMDD-HHMMSS.sql.gz.gpg | zcat | psql ...
if [ -n "${BACKUP_REMOTO:-}" ]; then
  echo "ERRO: BACKUP_REMOTO nao e mais usado (mandava o dump em claro)." >&2
  echo "       Use BACKUP_REMOTO_CIFRADO + BACKUP_CHAVE_ARQUIVO. Nada foi enviado por ele." >&2
  FALHAS=$((FALHAS + 1))
fi

if [ -n "${BACKUP_REMOTO_CIFRADO:-}" ] && [ -n "$ULTIMO_ARQUIVO" ]; then
  # `-s` e nao so `-r`: arquivo de chave VAZIO nao e chave. (Revisao 16/09.)
  if [ -z "${BACKUP_CHAVE_ARQUIVO:-}" ] || [ ! -r "$BACKUP_CHAVE_ARQUIVO" ] || [ ! -s "$BACKUP_CHAVE_ARQUIVO" ]; then
    echo "ERRO: BACKUP_REMOTO_CIFRADO definido, mas BACKUP_CHAVE_ARQUIVO ausente, vazio ou ilegivel." >&2
    echo "       Nada foi enviado: sem chave, a unica opcao seria mandar em claro." >&2
    FALHAS=$((FALHAS + 1))
  else
    # A frase-senha e o segredo de TODAS as copias de fora. Nao impede o
    # backup, mas precisa aparecer no log se estiver legivel por outros.
    PERM_CHAVE="$(stat -c %a "$BACKUP_CHAVE_ARQUIVO" 2>/dev/null || echo '?')"
    case "$PERM_CHAVE" in
      600|400) ;;
      *) echo "AVISO: $BACKUP_CHAVE_ARQUIVO com permissao $PERM_CHAVE — use chmod 600." >&2 ;;
    esac

    # .gpg de uma tentativa interrompida (kill, disco cheio no meio) nao pode
    # ficar para tras: nao casa com a limpeza por idade la embaixo, que so olha
    # `.sql.gz`, e ficaria no disco para sempre.
    trap 'rm -f "$DESTINO"/*-"$CARIMBO".sql.gz.gpg' EXIT

    CIFRADOS=()
    CIFRAGEM_OK=1
    for dump in "$DESTINO"/*-"$CARIMBO".sql.gz; do
      [ -f "$dump" ] || continue
      # --pinentry-mode loopback: no cron nao ha terminal para pedir a frase.
      # --no-symkey-cache: sem isso o gpg-agent guarda a frase-senha em memoria
      # depois do script terminar — e a conferencia abaixo poderia abrir o
      # arquivo pelo cache, e nao pela frase do arquivo.
      if gpg --batch --yes --quiet --pinentry-mode loopback --no-symkey-cache --symmetric --cipher-algo AES256 \
           --passphrase-file "$BACKUP_CHAVE_ARQUIVO" -o "$dump.gpg" "$dump" </dev/null \
         && gpg --batch --quiet --pinentry-mode loopback --no-symkey-cache --passphrase-file "$BACKUP_CHAVE_ARQUIVO" \
              -d "$dump.gpg" </dev/null 2>/dev/null | gzip -t 2>/dev/null; then
        # A volta (decifrar + gzip -t) e conferida ANTES de enviar: um .gpg que
        # nao abre com a frase guardada e pior que nenhum, porque parece backup.
        CIFRADOS+=("$dump.gpg")
      else
        echo "ERRO: nao foi possivel cifrar (ou reabrir) $dump." >&2
        # O .gpg que nao passou na conferencia nao entra em CIFRADOS — e sem
        # esta linha ficaria no disco, parecendo backup.
        rm -f "$dump.gpg"
        CIFRAGEM_OK=0
      fi
    done

    if [ "${#CIFRADOS[@]}" -eq 0 ] && [ "$CIFRAGEM_OK" -eq 1 ]; then
      echo "ERRO: nenhum dump deste carimbo ($CARIMBO) encontrado para cifrar." >&2
    fi

    if [ "$CIFRAGEM_OK" -eq 1 ] && [ "${#CIFRADOS[@]}" -gt 0 ]; then
      echo "enviando ${#CIFRADOS[@]} arquivo(s) cifrado(s) para $BACKUP_REMOTO_CIFRADO"
      # `-o BatchMode=yes` explicito: se a chave nao servir, o scp falha na hora
      # em vez de esperar por uma senha que ninguem vai digitar num cron.
      if scp -q -o BatchMode=yes "${CIFRADOS[@]}" "$BACKUP_REMOTO_CIFRADO/"; then
        echo "copia remota ok"
      else
        echo "ERRO: a copia remota para $BACKUP_REMOTO_CIFRADO falhou." >&2
        echo "       O backup LOCAL existe; o de FORA da maquina, nao." >&2
        FALHAS=$((FALHAS + 1))
      fi
    else
      FALHAS=$((FALHAS + 1))
    fi
    # O .gpg local e so veiculo: o dump em claro ja fica em $DESTINO.
    rm -f "${CIFRADOS[@]}"
  fi
fi

APAGADOS="$(find "$DESTINO" \( -name 'rastor-*.sql.gz' -o -name 'rastor-pg-*.sql.gz' \) -mtime "+$MANTER_DIAS" -print -delete | wc -l)"
[ "$APAGADOS" -gt 0 ] && echo "removidos $APAGADOS backups com mais de $MANTER_DIAS dias"

if [ "$FALHAS" -gt 0 ]; then
  echo "ERRO: $FALHAS backup(s) falharam." >&2
  exit 1
fi
