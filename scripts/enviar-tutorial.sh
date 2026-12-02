#!/usr/bin/env bash
#
# Envia um video de tutorial para o painel e CONFERE que ele esta servindo.
#
# ─── Por que existe um script para copiar um arquivo ──────────────────
#
# Porque "copiar um arquivo" aqui tem quatro passos e tres armadilhas, e cada
# uma delas ja custou tempo neste projeto:
#
#  1. A pasta publicada NAO e uma pasta do repositorio. E o volume Docker
#     `rastor_uploads`, montado no container da api em `/app/storage/uploads`
#     e servido pelo nginx (`rastor-web`) em `/uploads/`. Um `scp` para
#     /opt/rastor nao coloca nada no ar.
#  2. `docker cp` sem a barra-ponto no destino ANINHA a pasta em vez de
#     substituir o conteudo (ver `memory/scripts-entram-no-container-por-docker-cp`).
#  3. O deploy NAO leva video: `git archive` manda o repositorio, e video nao
#     esta — nem deve estar, porque `public/` e versionado e um arquivo de
#     20 MB ficaria no historico para sempre, em todo clone.
#
# E a conferencia no fim existe porque as tres falhas acima terminam do mesmo
# jeito: o arquivo "foi copiado" e a tela mostra um player que nao toca.
#
# ─── O que este script NAO resolve, e voce precisa saber ──────────────
#
# `/uploads/` responde SEM LOGIN — medido em producao em 23/09/2026: 200 sem
# token nenhum. Video de tela com nome, CPF, placa ou telefone de cliente real
# fica publico a quem descobrir o endereco. GRAVE NA EMPRESA 63, que e a de
# teste (ver `CLAUDE.md`).
#
# E o volume nao entra no backup: `scripts/backup-banco.sh` so copia o banco.
# Video perdido em reconstrucao de servidor se reenvia com este script — mas
# so se o arquivo original ainda existir na sua maquina.
#
# ─── Uso ──────────────────────────────────────────────────────────────
#
#   ./scripts/enviar-tutorial.sh caminho/do/video-v1.mp4
#   ./scripts/enviar-tutorial.sh video-v1.mp4 legenda-v1.vtt capa-v1.jpg
#
# Variaveis: SSH_ALVO (default rastor-tec), URL_PAINEL, CONTAINER_API.
set -euo pipefail

SSH_ALVO="${SSH_ALVO:-rastor-tec}"
URL_PAINEL="${URL_PAINEL:-https://painel.rastor.com.br}"
CONTAINER_API="${CONTAINER_API:-rastor-api}"
DESTINO_NO_CONTAINER="/app/storage/uploads/tutoriais"
TETO_MB=5

if [[ $# -lt 1 ]]; then
  echo "uso: $0 <arquivo> [outros arquivos...]" >&2
  echo "     (video .mp4, legenda .vtt, capa .jpg — na ordem que quiser)" >&2
  exit 2
fi

for arquivo in "$@"; do
  [[ -f "$arquivo" ]] || { echo "ERRO: nao achei '$arquivo'." >&2; exit 1; }
done

echo "==> destino: $SSH_ALVO : $CONTAINER_API : $DESTINO_NO_CONTAINER"
ssh "$SSH_ALVO" "docker exec $CONTAINER_API mkdir -p $DESTINO_NO_CONTAINER"

for arquivo in "$@"; do
  nome="$(basename "$arquivo")"
  tamanho_mb=$(( $(wc -c < "$arquivo") / 1024 / 1024 ))

  # Aviso, nao recusa: a decisao de mandar um video pesado e de quem grava —
  # mas quem paga a conta e o tecnico no 4G da oficina, e ele nao esta aqui
  # para reclamar.
  if [[ "$nome" == *.mp4 && "$tamanho_mb" -gt "$TETO_MB" ]]; then
    echo "    AVISO: $nome tem ${tamanho_mb} MB, acima dos ${TETO_MB} MB recomendados."
  fi

  echo "==> enviando $nome (${tamanho_mb} MB)"
  scp -q "$arquivo" "$SSH_ALVO:/tmp/$nome"
  # A barra no fim do destino e obrigatoria: sem ela o docker cp cria um
  # ARQUIVO chamado `tutoriais` em vez de colocar dentro da pasta.
  ssh "$SSH_ALVO" "docker cp /tmp/$nome $CONTAINER_API:$DESTINO_NO_CONTAINER/ >/dev/null && rm -f /tmp/$nome"

  url="$URL_PAINEL/uploads/tutoriais/$nome"
  codigo="$(curl -s -o /dev/null -w '%{http_code}' --max-time 30 "$url")"
  tipo="$(curl -sI --max-time 30 "$url" | tr -d '\r' | awk -F': ' 'tolower($1)=="content-type"{print $2}')"

  if [[ "$codigo" != "200" ]]; then
    echo "    ERRO: $url respondeu $codigo — o arquivo NAO esta servindo." >&2
    exit 1
  fi

  # Tipo errado e o defeito silencioso: o navegador recebe 200, o player
  # aparece e nada toca. Acontece quando a extensao nao e a que o nginx
  # conhece (`.mov`, `.mkv`) — converta para mp4/webm.
  case "$tipo" in
    video/mp4|video/webm|text/vtt|image/jpeg|image/png|image/gif|image/webp)
      echo "    ok: 200 · $tipo"
      ;;
    *)
      echo "    AVISO: 200, mas o tipo veio '$tipo'. O player pode nao tocar." >&2
      ;;
  esac
done

echo
echo "==> no ar em $URL_PAINEL/uploads/tutoriais/"
echo "    Lembre de carimbar 'telaMudouEm' e o nome -vN em"
echo "    frontend/src/tutoriais/catalogo.js, e rodar (em frontend/):"
echo "      npm run conferir:tutoriais"
