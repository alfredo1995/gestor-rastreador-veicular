-- dialeto: mysql

-- Gemeo de 2026-09-28-pais-em-caixa-alta-postgres.sql — ver o porque la.
-- O MariaDB de producao esta parado desde 19/08/2026, mas segue de pe como
-- plano de volta: delta que so entra num dos dois bancos faz o plano de volta
-- voltar para um esquema diferente do que estava no ar.

ALTER TABLE tenants ALTER COLUMN pais SET DEFAULT 'BRASIL';
