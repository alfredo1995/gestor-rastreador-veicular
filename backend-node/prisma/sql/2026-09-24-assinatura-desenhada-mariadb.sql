-- dialeto: mysql

-- A ASSINATURA DESENHADA, no MariaDB — o porque esta no par `-postgres.sql`.
--
-- ─── Por que LONGTEXT, e por que este arquivo existe ─────────────────
--
-- Este delta seria "dialeto: ambos" e uma linha so, nao fosse o tipo. No
-- PostgreSQL `TEXT` nao tem teto; no MariaDB `TEXT` guarda **65.535 bytes** e
-- nem sequer recusa o excesso — com `sql_mode` permissivo ele TRUNCA e segue
-- em frente.
--
-- O dado aqui e uma data URL de PNG: a rota publica aceita ate 400.000
-- caracteres. Um traco em `TEXT` do MariaDB entraria cortado ao meio, e o
-- efeito so apareceria muito depois, no PDF de um contrato assinado — imagem
-- quebrada num documento que ja foi para o cliente, sem erro nenhum no log.
-- Este projeto mantem o MariaDB de pe como plano de volta (basta trocar
-- `DB_PROVIDER`), entao a volta nao pode trazer um defeito que o banco atual
-- nao tem.
--
-- `MEDIUMTEXT` (16 MB) ja bastaria. LONGTEXT porque `conteudo`, na mesma
-- tabela, ja e LONGTEXT — o schema MariaDB gerado pelo Prisma usa LongText
-- para coluna de texto sem teto, e divergir dele faria o proximo
-- `prisma db push` querer "consertar" a coluna.

ALTER TABLE contracts ADD COLUMN IF NOT EXISTS assinatura_imagem LONGTEXT;
