#!/usr/bin/env bash
#
# Gera o `.env` de uma instalacao NOVA, com segredos frescos.
#
# ─── Por que este arquivo foi reescrito em 31/08/2026 ─────────────────
#
# A versao anterior era do commit inicial do repositorio e nunca foi revisada.
# Ela descrevia um sistema que deixou de existir em 19/08/2026, e produzia um
# `.env` com tres defeitos, em ordem crescente de silencio:
#
#  1. NAO escrevia `APP_URL`. O `deploy.sh` recusa sem ela, entao isto falhava
#     em alto e bom som — o unico dos tres que se denunciava.
#
#  2. NAO escrevia `DB_PROVIDER`. O padrao e `mysql`, entao a instalacao nova
#     subia em MariaDB — que NAO e o banco de producao desde 19/08 — e o unico
#     sinal era a linha "banco ativo: mysql" no meio da saida do deploy. Quem
#     nao soubesse que ha dois bancos nao tinha como estranhar.
#
#  3. Escrevia `CORS_ALLOWED_ORIGINS=https://painel.rastor.com.br`, o dominio
#     da PRIMEIRA empresa. Este e o pior: o painel e servido na mesma origem
#     (`/api`), entao o CORS nunca e exercitado no uso normal e o valor errado
#     nao produz sintoma nenhum. Ele so aparece no dia em que alguem integrar
#     de outro dominio — meses depois, sem ninguem ligar uma coisa a outra.
#
# O defeito 3 e o mesmo que `APP_URL` existe para impedir, cometido no arquivo
# que GERA a configuracao. Por isso a regra deste script agora e: **valor que
# pertence a esta instalacao ou vem de quem instala, ou o script para**. Nada
# aqui inventa um padrao plausivel.
#
# ─── Uso ──────────────────────────────────────────────────────────────
#
#   ./deploy/vps/gen-secrets.sh https://painel.suaempresa.com.br
#   ./deploy/vps/gen-secrets.sh https://painel.suaempresa.com.br /outro/.env
#
# Sem argumento, pergunta — desde que haja terminal. Num pipe ou no CI ele
# recusa em vez de assumir: assumir dominio e exatamente o defeito 3.
#
# O molde COMENTADO de todas as 63 variaveis esta em `.env.docker.example`, na
# raiz do repositorio, e ele e conferido por teste
# (src/config/contrato-de-ambiente.test.ts) contra o `env.ts` e o compose.
# Este script escreve so o subconjunto sem o qual a instalacao nao sobe.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

APP_URL="${1:-}"
OUT="${2:-$REPO_ROOT/.env}"

if [[ -f "$OUT" ]]; then
  echo "ERRO: $OUT ja existe. Remova ou renomeie antes de gerar de novo." >&2
  echo "      Sobrescrever trocaria o APP_KEY, e toda credencial de integracao" >&2
  echo "      cifrada no banco ficaria irrecuperavel." >&2
  exit 1
fi

command -v openssl >/dev/null || { echo "ERRO: openssl nao encontrado." >&2; exit 1; }

# ── O dominio desta instalacao ─────────────────────────────────────────
#
# Ele entra em `APP_URL`, que vai nos links que o CLIENTE FINAL recebe —
# cobranca, pesquisa de satisfacao e indicacao —, e em `CORS_ALLOWED_ORIGINS`.
# Os dois saem da MESMA resposta de proposito: ate 31/08 eram campos
# independentes, e foi o segundo que ficou apontando para a empresa errada.
if [[ -z "$APP_URL" ]]; then
  if [[ -t 0 ]]; then
    echo "Dominio publico desta instalacao, com https:// e sem barra no fim."
    echo "Ex.: https://painel.suaempresa.com.br"
    read -r -p "APP_URL: " APP_URL
  else
    echo "ERRO: APP_URL nao informada e nao ha terminal para perguntar." >&2
    echo "      Passe como argumento: $0 https://painel.suaempresa.com.br" >&2
    exit 2
  fi
fi

APP_URL="${APP_URL%/}"   # barra no fim vira link com `//` no meio

if [[ -z "$APP_URL" ]]; then
  echo "ERRO: APP_URL vazia. Ela nao tem valor padrao, de proposito — ate" >&2
  echo "      21/08/2026 o dominio estava escrito dentro do codigo e uma" >&2
  echo "      segunda instalacao mandava o cliente para o painel da primeira." >&2
  exit 2
fi

if [[ ! "$APP_URL" =~ ^https?://[A-Za-z0-9][A-Za-z0-9.-]*(:[0-9]+)?$ ]]; then
  echo "ERRO: APP_URL invalida: $APP_URL" >&2
  echo "      Esperado protocolo + host, sem caminho e sem barra no fim." >&2
  echo "      Ex.: https://painel.suaempresa.com.br" >&2
  exit 2
fi

if [[ "$APP_URL" == http://* ]]; then
  echo "AVISO: APP_URL sem TLS. O link vai para o cliente final e o painel"  >&2
  echo "       trafega token de sessao. Use https:// fora de laboratorio."   >&2
fi

# ── Credenciais de terceiros ───────────────────────────────────────────
#
# Nao se geram: sao contas. Ficam vazias e o `.env` diz o que cada ausencia
# custa — a de e-mail e a pior, porque o sintoma dela e silencio.
PLATE_API_TOKEN="${PLATE_API_TOKEN:-}"
if [[ -z "$PLATE_API_TOKEN" && -t 0 ]]; then
  read -r -p "PLATE_API_TOKEN (wdapi2, enter para deixar vazio): " PLATE_API_TOKEN || true
fi

# ── Segredos desta instalacao ──────────────────────────────────────────
APP_KEY="base64:$(openssl rand -base64 32)"
JWT_SECRET="$(openssl rand -hex 48)"
PG_PASSWORD="$(openssl rand -hex 16)"
DB_UPDATE_TOKEN="$(openssl rand -hex 32)"
# Sem ele `GET /api/health/vigia` responde 404 — e nao 403 —, e o diagnostico
# nao vaza. Gerado aqui porque a ausencia dele nao e neutra: e a unica porta
# que um monitor externo tem para ler o estado do sistema.
VIGIA_TOKEN="$(openssl rand -hex 32)"

umask 077
cat > "$OUT" <<EOF
# =====================================================================
# RASTOR — .env desta instalacao. Gerado por deploy/vps/gen-secrets.sh
# =====================================================================
# NAO commitar. Guarde uma copia no cofre — em especial o APP_KEY.
#
# Este arquivo tem o MINIMO para a instalacao subir. O molde comentado de
# todas as variaveis esta em .env.docker.example, na raiz do repositorio.

# ── Identidade desta instalacao ───────────────────────────────────────
# Vai nos links que o CLIENTE FINAL recebe (cobranca, NPS, indicacao).
APP_URL=${APP_URL}
CORS_ALLOWED_ORIGINS=${APP_URL}
# O sistema decide "hoje" pelo fuso do processo. Em UTC, das 21h a meia-noite
# ele ja considera o dia seguinte — o que desloca agenda, vencimento e regua.
TZ=America/Sao_Paulo
LOG_LEVEL=info

# ── Banco ─────────────────────────────────────────────────────────────
# PostgreSQL e o UNICO banco desde 28/09/2026 (o MariaDB foi removido). O
# default do codigo ja e postgres e mysql e recusado no boot; esta linha
# fica explicita mesmo assim.
DB_PROVIDER=postgres

PG_USERNAME=rastor
PG_DATABASE=rastor
PG_PASSWORD=${PG_PASSWORD}


# Descomente se a VPS ja tiver um banco nativo ocupando a porta padrao — o
# bind do container falha e ele nao sobe.
# DB_PORT_HOST=3307
# PG_PORT_HOST=5433

# ── Chaves ────────────────────────────────────────────────────────────
# APP_KEY decifra os valores ENC: do banco. PERDIDO = credencial de
# integracao irrecuperavel, e o dump do banco sozinho nao a contem.
APP_KEY=${APP_KEY}
JWT_SECRET=${JWT_SECRET}
JWT_TTL_MINUTES=60
JWT_REFRESH_TTL_MINUTES=2880

HTTP_TLS_VERIFY_DEFAULT=true
DB_UPDATE_TOKEN=${DB_UPDATE_TOKEN}
VIGIA_TOKEN=${VIGIA_TOKEN}

# ── Credenciais de terceiros ──────────────────────────────────────────
# Consulta de placa. Vazio: a consulta responde indisponivel.
PLATE_API_TOKEN=${PLATE_API_TOKEN}

# FALTA PREENCHER — cada uma destas falha em SILENCIO, e nao com erro:
#
#   SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS / SMTP_FROM
#     servidor de e-mail da plataforma, um para todas as empresas.
#     Vazio: nenhum e-mail sai, e nada avisa.
#
#   TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID
#     canal de operacao do vigia. Vazio: o diagnostico fica no log e
#     ninguem e avisado de nada.
#
# Ver .env.docker.example para o texto completo de cada uma.
EOF

chmod 600 "$OUT"

cat <<TXT

======================================================================
.env gerado em $OUT (chmod 600)

  APP_URL      $APP_URL
  DB_PROVIDER  postgres
  segredos     APP_KEY, JWT_SECRET, VIGIA_TOKEN, DB_UPDATE_TOKEN e as
               a senha do banco (PG_PASSWORD) - todos frescos

GUARDE O APP_KEY NO COFRE ANTES DE SEGUIR. Ele decifra as credenciais de
integracao gravadas no banco; perdido, elas nao voltam nem com backup.

Falta preencher a mao, se esta instalacao for usar: SMTP_* (e-mail) e
TELEGRAM_* (alerta do vigia). As duas falham caladas.

Proximo passo:  ./deploy/vps/deploy.sh
======================================================================
TXT
