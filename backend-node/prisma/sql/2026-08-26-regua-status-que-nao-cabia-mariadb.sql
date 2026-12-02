-- dialeto: mysql

-- QUATRO STATUS DA REGUA NAO CABIAM NA COLUNA (gemeo MariaDB)
--
-- O motivo esta inteiro em `2026-08-26-regua-status-que-nao-cabia.sql`. Aqui
-- so muda o comando: MariaDB nao tem `ALTER COLUMN ... TYPE`, e sim `MODIFY`.
--
-- O MariaDB nao recebe escrita desde o corte para PostgreSQL em 19/08/2026 —
-- ele existe como plano de volta. E justamente por isso este arquivo precisa
-- existir: um plano de volta que sobe com o schema errado nao e plano de volta.

ALTER TABLE dunning_executions MODIFY status VARCHAR(40) NOT NULL DEFAULT 'sucesso';
