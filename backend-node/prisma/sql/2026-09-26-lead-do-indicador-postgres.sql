-- dialeto: postgres

-- O LEAD SABE QUAL PARCEIRO O TROUXE — e quanto se deve a ele.
--
-- `indicador_id` liga o lead ao cadastro de Indicadores (parceiros). A
-- recompensa e CONGELADA na conversao (`indicador_recompensa`): o Fechamento
-- de Indicadores soma essa coluna, e nao o valor combinado de hoje, para que
-- mudar o combinado nao reescreva mes ja fechado.

ALTER TABLE client_leads ADD COLUMN IF NOT EXISTS indicador_id BIGINT;
ALTER TABLE client_leads ADD COLUMN IF NOT EXISTS indicador_recompensa DECIMAL(10, 2);
CREATE INDEX IF NOT EXISTS client_leads_tenant_id_indicador_id_idx ON client_leads (tenant_id, indicador_id);
