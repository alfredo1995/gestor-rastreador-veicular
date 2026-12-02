-- dialeto: mysql

-- INDICADORES — quem traz cliente sem ser cliente.
-- Mesmo delta do PostgreSQL (2026-09-26-indicadores-postgres.sql), para o
-- MariaDB de volta nao ficar sem a tabela se o corte for desfeito.

CREATE TABLE IF NOT EXISTS indicadores (
  id                BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id         BIGINT UNSIGNED NOT NULL,
  nome              VARCHAR(255) NOT NULL,
  cpf_cnpj          VARCHAR(20),
  telefone          VARCHAR(20),
  email             VARCHAR(255),
  cidade            VARCHAR(100),
  chave_pix         VARCHAR(120),
  recompensa_padrao DECIMAL(10, 2),
  observacao        TEXT,
  status            VARCHAR(20) NOT NULL DEFAULT 'ativo',
  created_at        DATETIME(3),
  updated_at        DATETIME(3),
  KEY indicadores_tenant_id_status_idx (tenant_id, status)
);
