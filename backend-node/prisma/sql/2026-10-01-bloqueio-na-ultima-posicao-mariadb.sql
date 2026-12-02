-- dialeto: mysql

-- Gemeo de 2026-10-01-bloqueio-na-ultima-posicao-postgres.sql — ver o porque la.

ALTER TABLE last_positions ADD COLUMN bloqueio TINYINT NULL;
