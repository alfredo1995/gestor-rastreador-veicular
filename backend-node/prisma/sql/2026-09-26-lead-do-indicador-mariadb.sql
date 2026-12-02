-- dialeto: mysql

-- Mesmo delta do PostgreSQL (2026-09-26-lead-do-indicador-postgres.sql).

ALTER TABLE client_leads ADD COLUMN IF NOT EXISTS indicador_id BIGINT UNSIGNED NULL;
ALTER TABLE client_leads ADD COLUMN IF NOT EXISTS indicador_recompensa DECIMAL(10, 2) NULL;
CREATE INDEX IF NOT EXISTS client_leads_tenant_id_indicador_id_idx ON client_leads (tenant_id, indicador_id);
