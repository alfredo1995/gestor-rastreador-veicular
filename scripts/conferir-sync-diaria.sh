#!/usr/bin/env bash
#
# Confere se a sincronizacao diaria de cadastros rodou, e conta no Telegram.
#
# ─── Por que existe, e por que e descartavel ──────────────────────────
# Pedido em 21/08/2026, depois de um dia em que a tela AFIRMOU que a
# sincronizacao nao tinha rodado — ela tinha. A causa era o estado do
# agendador viver so na memoria do processo; agora ele persiste em `job_runs`,
# e esta conferencia existe para provar isso na primeira rodada de 04:00
# depois da correcao.
#
# Uma vez so, de proposito: **remove o proprio arquivo de cron ao terminar**.
# Confirmacao diaria de que algo deu certo vira ruido — em duas semanas
# ninguem le, e no dia que falhar passa batido. Quem cobre o caso de FALHA e a
# verificacao `sincronizacao_atrasada` do vigia, que so fala quando ha o que
# fazer. Ver a nota no topo de `backend-node/src/workers/vigia.ts`.
#
# ─── O fuso ───────────────────────────────────────────────────────────
# Este script e instalado em /etc/cron.d/, que tem `CRON_TZ=America/Sao_Paulo`.
# No crontab do root ele dispararia no fuso de Berlim — foi assim que o
# relatorio da estreia saiu cinco horas cedo em 21/08 e afirmou que a rodada
# nao tinha acontecido, sobre uma rodada que ainda nem tinha comecado.
set -uo pipefail

CRON_PROPRIO="/etc/cron.d/rastor-conferencia-sync"

cd /opt/rastor || exit 1
[ -f .env ] && { set -a; . ./.env; set +a; }

consulta() {
  docker compose exec -T postgres psql -U rastor -d rastor -t -A -c "$1" 2>/dev/null | tr -d '\r'
}

HOJE="$(date +%F)"

# As colunas de data sao `timestamp` sem fuso e guardam UTC. As duas
# conversoes dizem: leia como UTC, mostre em Brasilia. Sem isso o horario sai
# tres horas adiantado e parece que rodou fora da janela.
ULTIMA="$(consulta "SELECT COALESCE(TO_CHAR(MAX(ultima_sync) AT TIME ZONE 'UTC' AT TIME ZONE 'America/Sao_Paulo','DD/MM HH24:MI'),'NUNCA') FROM tenants WHERE modo_operacao='api';")"
RODADA="$(consulta "SELECT COALESCE(TO_CHAR(MAX(concluido_em) AT TIME ZONE 'UTC' AT TIME ZONE 'America/Sao_Paulo','DD/MM HH24:MI'),'') FROM job_runs WHERE nome='sync-cadastros' AND dia_atendido='${HOJE}';")"
RESULTADO="$(consulta "SELECT COALESCE(LEFT(resultado,300),'') FROM job_runs WHERE nome='sync-cadastros' AND dia_atendido='${HOJE}' ORDER BY concluido_em DESC LIMIT 1;")"
MONTAGENS="$(consulta "SELECT COUNT(*) FROM device_assignments WHERE status='ativo';")"

if [ -n "$RODADA" ]; then
  TEXTO="RASTOR - a sincronizacao das 04:00 RODOU

Concluida em: ${RODADA} (horario de Brasilia)
Ultima sincronizacao gravada: ${ULTIMA}
Montagens ativas: ${MONTAGENS}
Resultado: ${RESULTADO}

O registro sobreviveu ao restart — era exatamente o que estava quebrado ontem."
else
  TEXTO="RASTOR - ATENCAO: a sincronizacao das 04:00 NAO rodou hoje

Nao ha registro em job_runs com dia_atendido=${HOJE}.
Ultima sincronizacao gravada: ${ULTIMA}
Montagens ativas: ${MONTAGENS}

Conferir: WORKER_SYNC_CADASTROS no .env, o log do container (job sync-cadastros)
e se a credencial da plataforma continua valendo."
fi

echo "[$(date +'%F %T')] ${TEXTO}"

if [ -n "${ALERTA_WEBHOOK:-}" ]; then
  ESC="$(printf '%s' "$TEXTO" | sed 's/\\/\\\\/g; s/"/\\"/g' | awk '{printf "%s\\n", $0}')"
  # A resposta NAO vai para /dev/null: uma conferencia que nao sabe se ela
  # mesma foi entregue nao serve para nada. Mesma correcao feita no vigia.sh.
  RESPOSTA="$(curl -s -m 15 -w '\n%{http_code}' -X POST "$ALERTA_WEBHOOK" \
    -H 'Content-Type: application/json' -d "{\"text\":\"$ESC\"}" 2>&1 || true)"
  CODIGO="$(printf '%s' "$RESPOSTA" | tail -1)"
  CORPO="$(printf '%s' "$RESPOSTA" | sed '$d' | tr -d '\n' | cut -c1-200)"
  case "$CODIGO" in
    2*) echo "[$(date +'%F %T')] aviso entregue (HTTP $CODIGO)" ;;
    *)  logger -t rastor-vigia -p user.err "conferencia da sync NAO entregue (HTTP ${CODIGO:-sem resposta}): $CORPO"
        echo "[$(date +'%F %T')] AVISO NAO ENTREGUE (HTTP ${CODIGO:-sem resposta}): $CORPO" ;;
  esac
fi

# Era para uma manha so.
rm -f "$CRON_PROPRIO"
