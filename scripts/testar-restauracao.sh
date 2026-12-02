#!/usr/bin/env bash
#
# Prova que o backup mais recente RESTAURA. Roda semanalmente.
#
# ─── Por que existe ───────────────────────────────────────────────────
# O backup diario roda desde 19/08 e nunca ninguem restaurou nenhum. Backup
# que nao foi restaurado nao e garantia, e esperanca: dump truncado, senha
# errada no `.env`, extensao faltando, versao de servidor incompativel — nada
# disso aparece na hora de GRAVAR. Aparece no dia em que se precisa, que e o
# pior dia possivel para descobrir.
#
# ─── O que ele faz, e o que NAO faz ───────────────────────────────────
# Restaura numa base DESCARTAVEL (`rastor_teste_restauracao`), confere que as
# tabelas principais vieram com linha dentro, e apaga a base ao terminar.
#
# **Nunca toca o banco de producao.** O nome da base de teste esta fixo no
# codigo e o `psql` sempre recebe `-d` explicito; nao ha caminho em que o
# `zcat` caia na base real. Isso e deliberado: um script de teste de restauracao
# que erra o destino e a forma mais rapida de perder tudo que ele veio proteger.
#
# Nao mede tempo de restauracao de base grande nem testa a maquina de destino.
# Responde uma pergunta so, e importante: **o dump de ontem vira um banco?**
set -uo pipefail

cd /opt/rastor || exit 1
[ -f .env ] && { set -a; . ./.env; set +a; }

BASE_TESTE="rastor_teste_restauracao"
USUARIO="${PG_USERNAME:-rastor}"
DESTINO="${1:-/opt/rastor/backups}"

psql_em() {
  docker compose exec -T -e PGPASSWORD="${PG_PASSWORD:-}" postgres \
    psql -U "$USUARIO" -d "$1" -t -A -c "$2" 2>&1
}

falhar() {
  echo "[$(date +'%F %T')] FALHA NA RESTAURACAO: $1"
  logger -t rastor-vigia -p user.err "teste de restauracao FALHOU: $1"
  avisar "RASTOR - o backup NAO restaurou

$1

Um backup que nao restaura nao e backup. Conferir o script de backup, o
espaco em disco e a versao do PostgreSQL."
  # Deixa a base de teste de pe para quem for investigar.
  exit 1
}

avisar() {
  [ -z "${ALERTA_WEBHOOK:-}" ] && return 0
  local esc
  esc="$(printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g' | awk '{printf "%s\\n", $0}')"
  curl -s -m 15 -o /dev/null -X POST "$ALERTA_WEBHOOK" \
    -H 'Content-Type: application/json' -d "{\"text\":\"$esc\"}" || true
}

ARQUIVO="$(ls -1t "$DESTINO"/rastor-pg-*.sql.gz 2>/dev/null | head -1)"
[ -z "$ARQUIVO" ] && falhar "nenhum dump do PostgreSQL encontrado em $DESTINO"

echo "[$(date +'%F %T')] testando $ARQUIVO"

# Base descartavel, sempre do zero: sobra de uma rodada anterior daria falso
# verde, porque as tabelas ja estariam la.
psql_em postgres "DROP DATABASE IF EXISTS ${BASE_TESTE};" >/dev/null
psql_em postgres "CREATE DATABASE ${BASE_TESTE};" >/dev/null

SAIDA="$(zcat "$ARQUIVO" | docker compose exec -T -e PGPASSWORD="${PG_PASSWORD:-}" postgres \
  psql -U "$USUARIO" -d "$BASE_TESTE" -v ON_ERROR_STOP=1 2>&1)" || {
  psql_em postgres "DROP DATABASE IF EXISTS ${BASE_TESTE};" >/dev/null
  falhar "psql recusou o dump: $(printf '%s' "$SAIDA" | tail -3 | tr '\n' ' ')"
}

# Contar tabela nao basta: um dump truncado no meio ainda cria as primeiras.
# O que prova restauracao e DADO dentro das tabelas que o sistema nao vive sem.
PROBLEMAS=""
for par in "tenants:1" "users:1" "vehicles:1" "devices:1" "clients:1"; do
  tabela="${par%%:*}"; minimo="${par##*:}"
  n="$(psql_em "$BASE_TESTE" "SELECT COUNT(*) FROM ${tabela};" | tr -d '\r')"
  case "$n" in
    ''|*[!0-9]*) PROBLEMAS="${PROBLEMAS} ${tabela}=erro" ;;
    *) [ "$n" -lt "$minimo" ] && PROBLEMAS="${PROBLEMAS} ${tabela}=${n}" ;;
  esac
done

TABELAS="$(psql_em "$BASE_TESTE" "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='public';" | tr -d '\r')"
VEICULOS="$(psql_em "$BASE_TESTE" "SELECT COUNT(*) FROM vehicles;" | tr -d '\r')"

psql_em postgres "DROP DATABASE IF EXISTS ${BASE_TESTE};" >/dev/null

[ -n "$PROBLEMAS" ] && falhar "restaurou, mas tabelas vieram vazias:${PROBLEMAS}"

echo "[$(date +'%F %T')] ok — ${TABELAS} tabelas, ${VEICULOS} veiculos, base de teste removida"
logger -t rastor-vigia "teste de restauracao ok: ${TABELAS} tabelas, ${VEICULOS} veiculos"

# Sucesso NAO avisa no Telegram, de proposito: confirmacao semanal de que algo
# deu certo vira ruido, e em um mes ninguem le. Fica no journal para quem
# procurar. Ver a nota de "quando avisar" no topo de workers/vigia.ts.
