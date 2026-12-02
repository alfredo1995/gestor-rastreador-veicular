#!/usr/bin/env bash
#
# Vigia da stack: confere se o RASTOR esta de pe e avisa quando nao esta.
#
# ─── Por que existe ───────────────────────────────────────────────────
# Ate 19/08/2026 nao havia NADA olhando o sistema. Se a API caisse as 2h da
# manha, ninguem saberia ate o primeiro cliente reclamar — e o `restart:
# unless-stopped` do compose so cobre processo que morre, nao processo que
# ficou vivo e parou de responder, nem banco inacessivel, nem disco cheio.
#
# ─── O que ele confere ────────────────────────────────────────────────
#   1. a API responde e diz que o banco esta acessivel (/api/health)
#   2. o painel responde
#   3. os containers esperados estao rodando
#   4. as posicoes continuam chegando para quem DEVERIA receber posicao
#   5. o disco nao esta perto de encher
#   6. houve backup nas ultimas 48h
#
# ─── Para onde vai o aviso ────────────────────────────────────────────
# Sempre para o journal do sistema (`journalctl -t rastor-vigia`), que existe
# neste servidor e nao depende de configurar nada.
#
# Alem disso, se `ALERTA_WEBHOOK` estiver no .env, manda um POST com o texto —
# serve para Slack, Discord, Telegram (via bot), ntfy, Zapier ou qualquer coisa
# que aceite JSON. Foi feito assim porque o servidor nao tem `mail` e o sistema
# ainda nao tem SMTP configurado: exigir e-mail seria deixar o alerta pronto e
# desligado, que e o mesmo que nao ter.
#
# ─── Quando o aviso se repete ─────────────────────────────────────────
# O journal e o log recebem TODA rodada. O webhook, nao: ele sai quando o
# conjunto de problemas MUDA, com lembrete a cada `ALERTA_REPETIR_H` horas
# (padrao 6) enquanto durar, e um aviso quando tudo volta ao normal. O motivo
# esta na secao "Resultado", no fim deste arquivo.
#
# Rodar a cada 5 minutos (na VPS, como root):
#   */5 * * * * bash /opt/rastor/scripts/vigia.sh >> /var/log/rastor-vigia.log 2>&1
#
# O `bash` na frente NAO e enfeite. Todo deploy e um `git archive | tar -x`,
# que reescreve este arquivo com o modo do repositorio — e o bit de execucao
# ja se perdeu duas vezes: uma no primeiro deploy depois de entrar no cron,
# outra num merge que trouxe o arquivo de volta como 100644. Nos dois casos o
# cron passou a falhar com "Permission denied" a cada 5 minutos, em silencio,
# e o sistema ficou sem vigia POR CAUSA de um deploy — a pior hora possivel.
#
# Chamando pelo interpretador, o modo do arquivo deixa de importar. O +x
# continua marcado no git (e o certo para um script), mas nada mais depende
# dele para o vigia funcionar.
set -uo pipefail

COMPOSE_DIR="${COMPOSE_DIR:-/opt/rastor}"

cd "$COMPOSE_DIR" || exit 1
# O .env vem ANTES dos padroes. Ate 17/09/2026 o `URL` era resolvido acima
# desta linha: um `VIGIA_URL` posto no .env era ignorado, e o vigia de uma
# instalacao NOVA vigiava o painel da primeira empresa — dizendo "tudo ok"
# sobre um sistema que nao e o dela. O `:-` de cada padrao continua valendo
# para quem nao declarou nada.
[ -f .env ] && { set -a; . ./.env; set +a; }

URL="${VIGIA_URL:-https://painel.rastor.com.br}"
# Quanto tempo sem posicao nova ate reclamar. O job roda a cada 120s; um teto
# de 30 min tolera indisponibilidade curta da plataforma sem virar barulho.
POSICOES_MAX_MIN="${POSICOES_MAX_MIN:-30}"
DISCO_MAX_PCT="${DISCO_MAX_PCT:-85}"

PROBLEMAS=()
anotar() { PROBLEMAS+=("$1"); }

# 1. API
SAUDE="$(curl -s -m 15 "$URL/api/health" 2>/dev/null || true)"
# A resposta e cortada: quando o endereco cai no fallback do SPA vem uma
# pagina HTML inteira, e despejar isso no alerta esconde o que importa.
RESUMO="$(printf '%s' "$SAUDE" | tr -d '
' | cut -c1-120)"
case "$SAUDE" in
  *'"ok":true'*)   : ;;
  '')              anotar "API nao respondeu em $URL/api/health" ;;
  *'"ok":false'*)  anotar "API no ar mas o BANCO esta inacessivel" ;;
  *)               anotar "resposta inesperada de $URL/api/health: $RESUMO" ;;
esac

# 2. Painel
# `|| true`, e nao `|| echo 000`: quando o curl falha ele JA imprimiu o 000 do
# `-w`, e o echo grudava um segundo — o alerta saia dizendo "HTTP 000000", que
# nao e codigo nenhum e faz duvidar do resto da mensagem.
CODIGO="$(curl -s -m 15 -o /dev/null -w '%{http_code}' "$URL/" 2>/dev/null || true)"
[ -n "$CODIGO" ] || CODIGO=000
[ "$CODIGO" = "200" ] || anotar "painel devolveu HTTP $CODIGO"

# 3. Containers
RODANDO="$(docker compose ps --status running --format '{{.Service}}' 2>/dev/null || true)"
for s in api web; do
  echo "$RODANDO" | grep -qx "$s" || anotar "container '$s' NAO esta rodando"
done
# O banco esperado depende de qual esta ativo.
BANCO_ATIVO="postgres"; [ "${DB_PROVIDER:-postgres}" = "mysql" ] && BANCO_ATIVO="mariadb"
echo "$RODANDO" | grep -qx "$BANCO_ATIVO" || anotar "container do banco ativo ('$BANCO_ATIVO') NAO esta rodando"

# 4. Posicoes — o coracao do produto. Mapa parado tem cara de mapa atual, entao
#    ninguem percebe olhando; e aqui que isso vira aviso.
#
#    ─── Por que a pergunta NAO e "qual a idade da posicao mais nova" ────
#    Era, ate 04/09/2026, e sobre a tabela INTEIRA:
#
#      SELECT COALESCE(EXTRACT(... MAX(updated_at)) / 60, 99999) FROM last_positions
#
#    Aquele COALESCE dava a tabela VAZIA a mesma cara de uma posicao velha de
#    69 dias. Sao fatos diferentes: "parou de chegar" e defeito, "nao ha nada
#    para chegar" nao e. Com a base zerada em 04/09 e ZERO empresas em modo
#    api, o alerta passou a sair de cinco em cinco minutos dizendo "posicoes
#    paradas ha 99999 min" — sobre um sistema em que nenhuma posicao poderia
#    existir. Foram ~2.000 mensagens iguais. Alarme que nao corresponde a
#    risco e o que ensina a ignorar os outros cinco desta lista.
#
#    A pergunta certa e a que o vigia de DENTRO (`workers/vigia.ts`,
#    verificacao `posicoes_paradas`) ja fazia, e que este aqui nunca fez:
#    quais empresas DEVERIAM estar recebendo posicao? So conta empresa em modo
#    `api`, ativa, com veiculo ativo — em modo manual nao ha plataforma
#    alimentando nada, e empresa suspensa deixa de ser sincronizada de
#    proposito. Nos dois casos o dado envelhece por desenho.
#
#    Os dois vigias continuam existindo, e nao e duplicidade: o de dentro cai
#    junto com a API, e e exatamente quando a API cai que alguem precisa saber.
#
#    ─── `mudas` e um caso DIFERENTE de `paradas`, e por isso sao dois ────
#    Empresa que deveria reportar e nao tem NENHUMA linha em `last_positions`
#    e o caso grave: ou a sincronizacao nunca escreveu, ou a tabela foi
#    esvaziada. Somar as duas contagens esconderia isso dentro de um numero
#    com cara de rotina. O vigia de dentro NAO ve este caso — ele exige
#    `EXISTS` em `last_positions` para contar a empresa.
#
#    O `</dev/null` importa: `docker compose exec -T` LE o stdin. Sem ele, este
#    script chamado por `ssh 'bash -s' < vigia-e-mais-coisas.sh` engole o resto
#    do script e as linhas seguintes somem sem erro. No cron nao morde (stdin
#    ja e /dev/null), mas quem depurar daqui de fora leva o susto.
if [ "${DB_PROVIDER:-postgres}" = "postgres" ]; then
  CONTAGEM="$(docker compose exec -T -e PGPASSWORD="${PG_PASSWORD:-}" postgres     psql -U "${PG_USERNAME:-rastor}" -d "${PG_DATABASE:-rastor}" -tAc     "SELECT COUNT(*) FILTER (WHERE tem_posicao AND NOT tem_recente) || '|' ||
            COUNT(*) FILTER (WHERE NOT tem_posicao)
       FROM (
         SELECT EXISTS (SELECT 1 FROM last_positions p WHERE p.tenant_id = t.id) AS tem_posicao,
                EXISTS (SELECT 1 FROM last_positions p
                         WHERE p.tenant_id = t.id
                           AND p.updated_at > (NOW() AT TIME ZONE 'UTC')
                                              - ('${POSICOES_MAX_MIN}' || ' minutes')::interval) AS tem_recente
           FROM tenants t
          WHERE t.modo_operacao = 'api'
            AND t.status = 'ativo'
            AND EXISTS (SELECT 1 FROM vehicles v WHERE v.tenant_id = t.id AND v.status = 'ativo')
       ) x" </dev/null 2>/dev/null || echo "")"
else
  CONTAGEM="$(docker compose exec -T mariadb mysql -u root -p"${DB_ROOT_PASSWORD:-}" -N -B     -e "SELECT CONCAT(COALESCE(SUM(tem_posicao = 1 AND tem_recente = 0), 0), '|',
                      COALESCE(SUM(tem_posicao = 0), 0))
          FROM (
            SELECT EXISTS (SELECT 1 FROM last_positions p WHERE p.tenant_id = t.id) AS tem_posicao,
                   EXISTS (SELECT 1 FROM last_positions p
                            WHERE p.tenant_id = t.id
                              AND p.updated_at > UTC_TIMESTAMP()
                                                 - INTERVAL ${POSICOES_MAX_MIN} MINUTE) AS tem_recente
              FROM tenants t
             WHERE t.modo_operacao = 'api'
               AND t.status = 'ativo'
               AND EXISTS (SELECT 1 FROM vehicles v WHERE v.tenant_id = t.id AND v.status = 'ativo')
          ) x" "${DB_DATABASE:-rastor}" </dev/null 2>/dev/null || echo "")"
fi
PARADAS="${CONTAGEM%%|*}"
MUDAS="${CONTAGEM##*|}"
# Resposta sem o separador e resposta que NAO VEIO — conexao recusada, senha
# trocada, container fora. Ela nao pode ser lida como "zero problemas": e assim
# que uma consulta quebrada vira silencio, e silencio ja e o estado normal.
if [ -z "$CONTAGEM" ] || [ "$CONTAGEM" = "$PARADAS" ]; then
  anotar "nao foi possivel consultar o estado das posicoes"
else
  [ "$PARADAS" -gt 0 ] 2>/dev/null &&     anotar "posicoes paradas em ${PARADAS} empresa(s) ha mais de ${POSICOES_MAX_MIN} min: o mapa esta mostrando o passado"
  [ "$MUDAS" -gt 0 ] 2>/dev/null &&     anotar "${MUDAS} empresa(s) em modo api com veiculo ativo e NENHUMA posicao gravada: a sincronizacao nunca escreveu, ou a tabela foi esvaziada"
fi

# 5. Disco
USO="$(df --output=pcent / | tail -1 | tr -dc '0-9')"
[ -n "$USO" ] && [ "$USO" -ge "$DISCO_MAX_PCT" ] && anotar "disco em ${USO}% (limite ${DISCO_MAX_PCT}%)"

# 6. Backup recente — backup que parou de rodar so se descobre quando precisa.
RECENTES="$(find "${COMPOSE_DIR}/backups" -name '*.sql.gz' -mmin -2880 2>/dev/null | wc -l)"
[ "$RECENTES" -eq 0 ] && anotar "nenhum backup nas ultimas 48h"

# ─── Resultado ────────────────────────────────────────────────────────
#
# ─── Por que o webhook NAO repete a cada 5 minutos ────────────────────
# Ate 04/09/2026 todo problema virava uma mensagem a cada rodada. Uma unica
# verificacao presa em vermelho rendeu ~2.000 mensagens identicas no Telegram
# em seis dias, e o efeito e o contrario do que este arquivo existe para
# produzir: quem recebe a mesma linha de cinco em cinco minutos para de ler
# TODAS as outras — inclusive a que aparecer no meio da enxurrada dizendo que
# o banco caiu.
#
# Entao o webhook so sai quando o CONJUNTO de problemas muda. Com dois
# complementos, sem os quais a economia viraria cegueira:
#
#   - LEMBRETE a cada `ALERTA_REPETIR_H` horas enquanto o problema durar.
#     Sem ele, "nao chegou mensagem" passaria a significar tanto "esta tudo
#     bem" quanto "esta quebrado ha uma semana".
#
#   - VOLTOU AO NORMAL, que ate hoje nao existia: o fim de um problema era
#     silencioso, e silencio ja era o estado normal. Quem recebeu o alerta
#     nunca ficava sabendo, pelo mesmo canal, que podia parar de se preocupar.
#
# O journal e o log recebem TODA rodada, como antes. O que passa a ser poupado
# e so o destino externo — a evidencia local continua completa.
#
# Se o arquivo de estado nao puder ser lido nem escrito (disco cheio, /var
# somente leitura), o comportamento volta a ser o antigo: manda sempre. E a
# direcao segura da falha — barulho a mais, e nao aviso a menos.
ESTADO_DIR="${ESTADO_DIR:-/var/lib/rastor-vigia}"
ESTADO="$ESTADO_DIR/ultimo-alerta"
ALERTA_REPETIR_H="${ALERTA_REPETIR_H:-6}"
mkdir -p "$ESTADO_DIR" 2>/dev/null || true

# Manda o texto ao destino externo. Virou funcao porque agora ha DOIS
# remetentes: o alerta e o "voltou ao normal".
avisar() {
  [ -n "${ALERTA_WEBHOOK:-}" ] || return 0
  # `--data-urlencode` nao serve: a maioria dos destinos espera JSON. O texto
  # passa por jq-menos-jq: escapa aspas e quebras de linha na mao para nao
  # depender de pacote extra no servidor.
  local ESCAPADO RESPOSTA CODIGO_ALERTA CORPO_ALERTA
  ESCAPADO="$(printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g' | awk '{printf "%s\\n", $0}')"
  # A resposta ia para /dev/null. Alerta que o destino RECUSA sumia sem
  # deixar rastro: o journal registrava o problema, o webhook devolvia 400 e
  # ninguem ficava sabendo que o aviso nao saiu.
  #
  # Isto e o defeito que este arquivo inteiro existe para combater — falha
  # silenciosa — dentro do proprio avisador. Em 21/08/2026 gastou-se meia hora
  # para descobrir, de fora, se uma mensagem havia sido entregue, porque a
  # unica prova possivel tinha sido descartada na hora.
  #
  # `-w %{http_code}` em vez de `-f`: interessa o codigo E o corpo, que e onde
  # o destino explica o motivo ("chat not found", "message text is empty").
  RESPOSTA="$(curl -s -m 15 -w '\n%{http_code}' -X POST "$ALERTA_WEBHOOK" \
    -H 'Content-Type: application/json' \
    -d "{\"text\":\"$ESCAPADO\",\"content\":\"$ESCAPADO\",\"message\":\"$ESCAPADO\"}" 2>&1 || true)"
  CODIGO_ALERTA="$(printf '%s' "$RESPOSTA" | tail -1)"
  CORPO_ALERTA="$(printf '%s' "$RESPOSTA" | sed '$d' | tr -d '\n' | cut -c1-200)"
  case "$CODIGO_ALERTA" in
    2*) return 0 ;;
    # Sem o codigo: curl nem chegou a falar com o destino (DNS, timeout, TLS).
    '') logger -t rastor-vigia -p user.err "ALERTA NAO ENTREGUE: sem resposta do webhook"
        echo "[$(date +'%F %T')] ALERTA NAO ENTREGUE: sem resposta do webhook" ;;
    *)  logger -t rastor-vigia -p user.err "ALERTA NAO ENTREGUE (HTTP $CODIGO_ALERTA): $CORPO_ALERTA"
        echo "[$(date +'%F %T')] ALERTA NAO ENTREGUE (HTTP $CODIGO_ALERTA): $CORPO_ALERTA" ;;
  esac
  return 1
}

# O estado guardado sao tres campos: a assinatura do conjunto de problemas,
# QUANDO ele comecou e QUANDO o ultimo aviso saiu. Os dois ultimos precisam ser
# separados: o lembrete conta do ultimo envio, e o "ha quantas horas" que
# aparece na mensagem conta do inicio — com um campo so, o texto diria sempre
# "ha 6h" por mais tempo que o problema durasse.
ANTERIOR=""; DESDE=0; ULTIMO=0
[ -r "$ESTADO" ] && read -r ANTERIOR DESDE ULTIMO < "$ESTADO" 2>/dev/null || true
[ -n "${DESDE:-}" ] || DESDE=0
[ -n "${ULTIMO:-}" ] || ULTIMO=0
AGORA="$(date +%s)"

if [ "${#PROBLEMAS[@]}" -eq 0 ]; then
  logger -t rastor-vigia "ok"
  echo "[$(date +'%F %T')] ok"
  # So avisa quem recebeu o alerta. Na primeira rodada da vida ANTERIOR e
  # vazio, e anunciar "voltou ao normal" sem nunca ter dito que estava ruim
  # seria a primeira mensagem que o dono recebe deste script.
  if [ -n "$ANTERIOR" ] && [ "$ANTERIOR" != "ok" ]; then
    avisar "RASTOR em $(hostname): VOLTOU AO NORMAL — as verificacoes passaram todas."
  fi
  printf 'ok %s %s
' "$AGORA" "$AGORA" > "$ESTADO" 2>/dev/null || true
  exit 0
fi

TEXTO="RASTOR com problema em $(hostname):"
for p in "${PROBLEMAS[@]}"; do TEXTO="$TEXTO"$'
'"  - $p"; done

logger -t rastor-vigia -p user.err "$TEXTO"
echo "[$(date +'%F %T')] $TEXTO"

# `sort` antes do hash: a ordem das verificacoes e estavel, mas se um dia
# deixar de ser, a mesma lista em outra ordem viraria "problema novo" e o
# webhook voltaria a repetir.
ASSINATURA="$(printf '%s
' "${PROBLEMAS[@]}" | sort | md5sum | cut -d' ' -f1)"

if [ "$ANTERIOR" != "$ASSINATURA" ]; then
  DESDE="$AGORA"
  avisar "$TEXTO"
  ULTIMO="$AGORA"
elif [ "$(( AGORA - ULTIMO ))" -ge "$(( ALERTA_REPETIR_H * 3600 ))" ]; then
  avisar "$TEXTO"$'
'"  (sem mudanca ha $(( (AGORA - DESDE) / 3600 ))h — lembrete a cada ${ALERTA_REPETIR_H}h)"
  ULTIMO="$AGORA"
fi

printf '%s %s %s
' "$ASSINATURA" "$DESDE" "$ULTIMO" > "$ESTADO" 2>/dev/null || true

exit 1