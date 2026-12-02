-- dialeto: mysql

-- Mesma coluna do delta `-postgres` deste dia, no dialeto do banco de
-- fallback. Ver la o porque de ser UMA coluna e nao uma por tamanho.

ALTER TABLE `tenants` ADD COLUMN IF NOT EXISTS `icone_url` VARCHAR(500) NULL AFTER `logo_url`;
