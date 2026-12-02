-- dialeto: mysql

-- SESSAO QUE SE PODE DERRUBAR — versao MariaDB
--
-- Ver o arquivo `-postgres` de mesmo nome para o motivo. Aqui muda so a
-- sintaxe: o MariaDB aceita `ADD COLUMN IF NOT EXISTS` desde a 10.0.

ALTER TABLE users ADD COLUMN IF NOT EXISTS sessoes_validas_apos DATETIME(3) NULL;
