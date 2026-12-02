-- dialeto: mysql

-- Mesmo delta do PostgreSQL (2026-09-26-permissoes-por-usuario-postgres.sql).

ALTER TABLE users ADD COLUMN IF NOT EXISTS permissoes TEXT NULL;
