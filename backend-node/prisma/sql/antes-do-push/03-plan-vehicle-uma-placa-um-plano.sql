-- dialeto: postgres

-- UMA PLACA, UM PLANO — criado ANTES do push
--
-- ─── O que o indice impede ───────────────────────────────────────────
--
-- `plan_vehicle` existe desde a v6.2 e nunca teve restricao de unicidade,
-- porque nada escrevia nela: eram ZERO linhas em producao, lidas so por uma
-- consulta do painel. Em 26/08/2026 ela passou a ser a ORIGEM DO PRECO da
-- fatura, e duas linhas para a mesma placa viram cobranca em dobro — um
-- defeito que aparece na fatura do cliente, que e o pior lugar possivel para
-- descobrir qualquer coisa.
--
-- Por (tenant_id, vehicle_id) e nao so por vehicle_id: id de veiculo e
-- sequencial global, e a restricao precisa valer DENTRO da empresa.
--
-- ─── Por que aqui, e nao entre os deltas ─────────────────────────────
--
-- `prisma db push` recusa ADICIONAR um indice unico a uma tabela que ja tem
-- linhas, mesmo quando nao ha duplicata nenhuma:
--
--   There might be data loss when applying the changes:
--   • A unique constraint covering the columns [tenant_id,vehicle_id] on the
--     table plan_vehicle will be added.
--   Error: Use the --accept-data-loss flag
--
-- Ele nao verifica; avisa e para. E o deploy NAO usa `--accept-data-loss` de
-- proposito — com a flag, o push apagaria em silencio tudo que nao esta no
-- schema, e foi assim que quase se perdeu `schema_migrations`.
--
-- Com o indice ja criado aqui, o push encontra o que esperava e nao propoe
-- mudanca nenhuma. Os deltas versionados rodam DEPOIS do push e nao serviriam.
-- Mesmo caminho de `platform_plans.referencia` (arquivo 02 desta pasta).
--
-- Idempotente.
--
-- ─── Banco NOVO: a tabela ainda nao existe (17/09/2026) ──────────────
--
-- Esta pasta roda ANTES do push, e numa instalacao nova o push ainda nao criou
-- `plan_vehicle`. Ate 17/09 este arquivo era um `CREATE UNIQUE INDEX` solto,
-- com o comentario "num banco NOVO o indice se cria igual" — e nao se criava:
--
--   ERROR: relation "plan_vehicle" does not exist   (42P01)
--
-- O `IF NOT EXISTS` vale para o INDICE, nao para a tabela. Com `set -e` no
-- `deploy.sh`, a primeira instalacao do sistema em qualquer servidor novo
-- parava no passo 3, antes de existir uma tabela sequer. Reproduzido numa
-- copia limpa do commit 35fdb3d contra PostgreSQL vazio. Producao nunca viu o
-- erro porque a tabela ja existia quando o arquivo entrou (27/08).
--
-- Mesma guarda do arquivo 02: so age se a tabela existir. Em banco novo o push
-- cria a tabela vazia, e os deltas/repetiveis cuidam do resto.
--
-- O MariaDB (plano de volta) fica no arquivo `-mariadb` ao lado: la nao ha
-- bloco `DO`, e o comportamento de antes foi mantido.

DO $$
BEGIN
  IF to_regclass('public.plan_vehicle') IS NOT NULL THEN
    CREATE UNIQUE INDEX IF NOT EXISTS uq_plan_vehicle_placa ON plan_vehicle (tenant_id, vehicle_id);
  END IF;
END
$$;
