-- dialeto: mysql

-- Mesmas quatro colunas do delta `-postgres` deste dia, no dialeto do banco de
-- fallback. Ver la o defeito que elas pegam (IMEI trocado na montagem passa
-- pelo teste de transmissao com luz verde, porque o aparelho errado tambem
-- esta ligado) e por que a coordenada fica gravada junto com a distancia.

ALTER TABLE `service_orders` ADD COLUMN IF NOT EXISTS `transmissao_local_status` VARCHAR(30) NULL AFTER `transmissao_em`;
ALTER TABLE `service_orders` ADD COLUMN IF NOT EXISTS `transmissao_distancia_m` INT NULL AFTER `transmissao_local_status`;
ALTER TABLE `service_orders` ADD COLUMN IF NOT EXISTS `transmissao_latitude` DECIMAL(10,7) NULL AFTER `transmissao_distancia_m`;
ALTER TABLE `service_orders` ADD COLUMN IF NOT EXISTS `transmissao_longitude` DECIMAL(10,7) NULL AFTER `transmissao_latitude`;
