-- dialeto: mysql

-- O ATENDIMENTO NO CLIENTE, TAMBEM NO MAPA (gemeo MariaDB)
--
-- O MariaDB saiu de producao em 28/09/2026; este arquivo existe porque o
-- `schema.prisma` legado ainda e a base de tipos de dezenas de arquivos, e a
-- guarda de portabilidade exige o par. Ver o gemeo em
-- `2026-10-07-atendimento-no-mapa-postgres.sql`, que carrega o porque de cada
-- coluna.
--
-- A diferenca de dialeto e so o tipo da data (DATETIME) e o indice: o MariaDB
-- nao tem indice parcial (`WHERE`), entao aqui ele cobre a tabela inteira.

ALTER TABLE service_orders ADD COLUMN IF NOT EXISTS latitude DECIMAL(10, 7) NULL;
ALTER TABLE service_orders ADD COLUMN IF NOT EXISTS longitude DECIMAL(10, 7) NULL;
ALTER TABLE service_orders ADD COLUMN IF NOT EXISTS geocodificado_em DATETIME NULL;

CREATE INDEX IF NOT EXISTS idx_service_orders_endereco_geo
  ON service_orders (tenant_id, endereco);
