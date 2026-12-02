#!/usr/bin/env bash
# O AGENDAMENTO QUE A DERIVA LEVOU — conserto medido, nao adivinhado.
#
# ─── Por que isto NAO e um delta de `prisma/sql/` ─────────────────────────
#
# Delta no manifesto e aplicado pelo deploy. Isto mexe no agendamento de
# cliente de VERDADE (a DRIVE RASTREAMENTO, empresa 65): 94 leads mudam de
# horario. A decisao e do dono, entao o arquivo mora aqui e so roda quando
# alguem o chama, de proposito. Ele e idempotente por carimbo, nao por tipo de
# coluna: rodar duas vezes deslocaria tudo de novo.
#
# ─── O defeito ────────────────────────────────────────────────────────────
#
# Ate 08/10/2026 a Proxima Acao do lead — o que a equipe de vendas chama de
# agendamento — andava +3h a cada Salvar. O relato veio tres vezes em dois
# dias ("o agendamento fica trocando o horario"). A causa foi fechada naquele
# dia: a coluna virou `timestamptz` (delta
# `2026-10-08-agendamento-do-lead-como-instante-postgres.sql`), e o `Z` da
# resposta passou a ser verdade. Medido pela rota em producao depois disso,
# tres Salvar seguidos: zero deriva.
#
# O que ficou foi o DADO que derivou antes. Em 08/10 a decisao foi nao mexer,
# porque nao se sabia quantas vezes cada lead havia sido salvo — e um ajuste
# em bloco estragaria justamente os salvos uma unica vez, que estao certos.
#
# ─── O que mudou: a trilha de auditoria CONTA os Salvar ───────────────────
#
# `trilha_de_auditoria` nao guarda valor (so o NOME dos campos), mas guarda uma
# linha por PUT com `proxima_acao` no corpo. Isso e exatamente o fator que
# faltava. Tres medicoes independentes, em 08/10/2026, empresa 65:
#
#   1. CORRELACAO. Lead salvo 1 vez: 0 de 41 fora de 07:00-19:00. Salvo 4+
#      vezes: 20 de 20 fora. A deriva acompanha a contagem de Salvar.
#
#   2. GRUPO DE CONTROLE. Os leads de UM Salvar nunca derivaram, e servem de
#      gabarito. Hora media deles: 14,52 (faixa 12-19). Aplicando o conserto
#      nos de 2+ Salvar: 15,02 (faixa 4-20) — meia hora do gabarito.
#      Aplicando um fator a mais (`n` em vez de `n-1`): 12,02, tres horas
#      ABAIXO do gabarito. Sem conserto: 16,36, faixa 0-23.
#      O fator certo e `n-1`, e isto nao e opiniao: e o unico que faz os dois
#      grupos descreverem o mesmo dia de trabalho.
#
#   3. MINUTO INTACTO. A deriva e de hora cheia (38 agendamentos em :00, 8 em
#      :30), entao o conserto nao precisa tocar no minuto — e se o minuto
#      estivesse baguncado, a hipotese estaria errada.
#
#   Efeito previsto: fora de 07:00-19:00 cai de 64 para 2 em 136 leads.
#
# ─── A CAMADA que produziu a deriva, para o registro ──────────────────────
#
# `timestamp without time zone` + Prisma e assimetrico: ele converte o instante
# pelo fuso da SESSAO do PostgreSQL na ESCRITA e NAO converte na LEITURA —
# devolve hora de parede carimbada com um `Z` que e mentira.
#
# Com a sessao em UTC essa assimetria produz exatamente +3h por Salvar:
#
#   digitado 14:30 -> a API resolve em Sao Paulo -> instante 17:30Z
#   sessao em UTC  -> grava 17:30 (hora de parede, sem converter)
#   Prisma le      -> "17:30:00.000Z"
#   a tela recorta -> o campo abre em 17:30, e o proximo Salvar grava 20:30
#
# E a armadilha e que o teste de ida-e-volta do INSTANTE fica VERDE nessa
# configuracao (manda 17:30Z, recebe 17:30Z): o que esta errado e o SIGNIFICADO
# do valor, nao o valor. Com a sessao em Sao Paulo a mesma pilha fecha estavel
# — e e por isso que ler o codigo nunca explicou a deriva.
#
# A sessao do banco HOJE responde `America/Sao_Paulo`, entao o periodo em UTC
# nao e mais reproduzivel a partir daqui: o registro acima e a reconstrucao
# consistente com as tres medicoes, nao uma medicao do passado. Ver
# [[prisma-carimba-z-falso-em-coluna-naive]].
#
# Isso esta FECHADO e nao volta: a coluna e `timestamptz`, o schema carrega
# `@db.Timestamptz(3)` (sem a anotacao o `prisma db push` do deploy reverteria
# a coluna em silencio) e a guarda `modules/leads/agendamento-e-instante.test.ts`
# mede o TIPO da coluna, alem da ida e volta.
#
#   ./scripts/roteiros/consertar-agendamento-derivado.sh            # so mostra
#   ./scripts/roteiros/consertar-agendamento-derivado.sh --aplicar  # grava
set -euo pipefail

TENANT="${TENANT:-65}"
CORTE="${CORTE:-2026-10-08 16:01:35}"   # o instante do delta timestamptz, em UTC
APLICAR="${1:-}"
PSQL=(docker exec rastor-pg psql -U rastor -d rastor)

# O carimbo que torna o script idempotente. Sem ele, a segunda execucao
# deslocaria os mesmos 94 leads de novo — e seria indistinguivel do defeito.
CARIMBO="agendamento-derivado-tenant-${TENANT}"

ja=$("${PSQL[@]}" -At -c "SELECT COUNT(*) FROM schema_migrations WHERE nome = '${CARIMBO}'")
if [ "$ja" != "0" ]; then
  echo "ja aplicado neste banco (carimbo ${CARIMBO}) — nada a fazer"
  exit 0
fi

SELECAO="
WITH puts AS (
  SELECT registro_id::bigint AS lead_id, COUNT(*) AS n
    FROM trilha_de_auditoria
   WHERE tenant_id = ${TENANT} AND entidade = 'leads' AND metodo = 'PUT'
     AND campos ILIKE '%proxima_acao%'
     AND criado_em < timestamp '${CORTE}'
     AND registro_id ~ '^[0-9]+\$'
   GROUP BY 1
)
SELECT l.id, COALESCE(p.n, 1) - 1 AS derivas
  FROM client_leads l LEFT JOIN puts p ON p.lead_id = l.id
 WHERE l.tenant_id = ${TENANT} AND l.proxima_acao IS NOT NULL
   AND COALESCE(p.n, 1) - 1 > 0"

echo "== antes =="
"${PSQL[@]}" -At -F'|' -c "
SELECT 'leads com agendamento', COUNT(*) FROM client_leads WHERE tenant_id=${TENANT} AND proxima_acao IS NOT NULL
UNION ALL SELECT 'fora de 07:00-19:00', COUNT(*) FROM client_leads
   WHERE tenant_id=${TENANT} AND proxima_acao IS NOT NULL
     AND EXTRACT(hour FROM proxima_acao AT TIME ZONE 'America/Sao_Paulo') NOT BETWEEN 7 AND 19
UNION ALL SELECT 'o conserto move', COUNT(*) FROM (${SELECAO}) s"

if [ "$APLICAR" != "--aplicar" ]; then
  echo
  echo "nada foi gravado. para gravar: $0 --aplicar"
  exit 0
fi

# Backup antes, sempre: o conserto e reversivel linha a linha, mas so se houver
# de onde ler o valor anterior — e a trilha nao guarda valor.
echo "== backup =="
ssh_backup="/opt/rastor/backups/antes-conserto-agendamento-$(date +%Y%m%d-%H%M%S).sql.gz"
docker exec rastor-pg pg_dump -U rastor -d rastor -t client_leads | gzip > "$ssh_backup"
echo "tabela client_leads salva em $ssh_backup"

echo "== aplicando =="
"${PSQL[@]}" -v ON_ERROR_STOP=1 -c "
BEGIN;
WITH alvo AS (${SELECAO})
UPDATE client_leads l
   SET proxima_acao = l.proxima_acao - (a.derivas * interval '3 hours')
  FROM alvo a
 WHERE l.id = a.id;
INSERT INTO schema_migrations (nome, aplicado_em) VALUES ('${CARIMBO}', now());
COMMIT;"

echo "== depois =="
"${PSQL[@]}" -At -F'|' -c "
SELECT 'fora de 07:00-19:00', COUNT(*) FROM client_leads
 WHERE tenant_id=${TENANT} AND proxima_acao IS NOT NULL
   AND EXTRACT(hour FROM proxima_acao AT TIME ZONE 'America/Sao_Paulo') NOT BETWEEN 7 AND 19"
