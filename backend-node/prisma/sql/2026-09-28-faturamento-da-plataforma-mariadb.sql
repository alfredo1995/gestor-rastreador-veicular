-- dialeto: mysql

-- Mesmas duas colunas do delta `-postgres` deste dia, no dialeto do banco de
-- volta (MariaDB). O PORQUE esta la: o dia em que a PLATAFORMA fatura a
-- empresa, e se a fatura sai com nota fiscal — combinado que vivia so na ficha
-- de papel do contratante, e que `tenant_parametros.dia_vencimento_padrao`
-- NAO responde (aquele e o dia em que a empresa cobra os clientes dela).

ALTER TABLE `tenants` ADD COLUMN IF NOT EXISTS `faturamento_dia` SMALLINT NULL AFTER `regime_tributario`;
ALTER TABLE `tenants` ADD COLUMN IF NOT EXISTS `faturamento_emite_nota` SMALLINT NULL AFTER `faturamento_dia`;
