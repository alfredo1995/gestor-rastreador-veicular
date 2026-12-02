-- dialeto: mysql

-- ENCERRAR A CONVERSA DA ORDEM (gemeo MariaDB)
--
-- O MariaDB saiu de producao em 28/09/2026; este arquivo existe porque o
-- `schema.prisma` legado ainda e a base de tipos de dezenas de arquivos, e a
-- guarda de portabilidade exige o par. Ver o gemeo em
-- `2026-10-07-conversa-encerrada-postgres.sql`, que carrega o porque de cada
-- coluna.

ALTER TABLE service_orders ADD COLUMN IF NOT EXISTS conversa_encerrada_em DATETIME NULL;
ALTER TABLE service_orders ADD COLUMN IF NOT EXISTS conversa_encerrada_por BIGINT NULL;
ALTER TABLE service_orders ADD COLUMN IF NOT EXISTS conversa_encerrada_nome VARCHAR(150) NULL;
