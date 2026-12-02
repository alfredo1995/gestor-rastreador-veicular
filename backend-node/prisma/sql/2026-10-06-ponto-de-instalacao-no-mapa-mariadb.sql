-- dialeto: mysql

-- O PONTO DE INSTALACAO NO MAPA — par MariaDB do delta de mesmo nome.
--
-- O MariaDB saiu de producao em 28/09/2026; este arquivo existe porque o
-- repositorio mantem os dois dialetos em paralelo ate a excisao do type-base,
-- e a guarda de portabilidade cobra o par. Ver o arquivo `-postgres.sql` para
-- o porque de cada coluna.
--
-- `IF NOT EXISTS` em ADD COLUMN existe no MariaDB (nao no MySQL da Oracle), e
-- e o mesmo recurso que os outros deltas deste diretorio usam.

ALTER TABLE installation_points ADD COLUMN IF NOT EXISTS latitude DECIMAL(10, 7) NULL;
ALTER TABLE installation_points ADD COLUMN IF NOT EXISTS longitude DECIMAL(10, 7) NULL;
ALTER TABLE installation_points ADD COLUMN IF NOT EXISTS geocodificado_em DATETIME NULL;
