-- dialeto: mysql

-- Mesmas tres colunas do delta `-postgres` deste dia, no dialeto do banco de
-- fallback. Ver la o porque de serem TRES e nao um booleano, e por que o
-- resultado nao virou linha de check-list.

ALTER TABLE `service_orders` ADD COLUMN IF NOT EXISTS `transmissao_status` VARCHAR(30) NULL AFTER `checklist_forma`;
ALTER TABLE `service_orders` ADD COLUMN IF NOT EXISTS `transmissao_detalhe` VARCHAR(255) NULL AFTER `transmissao_status`;
ALTER TABLE `service_orders` ADD COLUMN IF NOT EXISTS `transmissao_em` DATETIME(3) NULL AFTER `transmissao_detalhe`;
