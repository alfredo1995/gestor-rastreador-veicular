-- dialeto: mysql

-- UNICIDADE DE IDENTIDADE (gemeo MariaDB)
--
-- O raciocinio inteiro — por que normalizado, por que por empresa, por que
-- parcial, e por que `id_traccar` entrou — esta em
-- `2026-08-27-unicidade-de-identidade.sql`. Aqui so muda o que o dialeto
-- obriga, e desta vez ele obriga bastante.
--
-- O MariaDB nao recebe escrita desde o corte para PostgreSQL em 19/08/2026 —
-- existe como plano de volta. E por isso mesmo este arquivo precisa existir:
-- um plano de volta que sobe sem as garantias do original nao e plano de volta.
--
-- ─── AS DUAS COISAS QUE ESTE DIALETO NAO TEM ─────────────────────────
--
-- 1. **Indice sobre EXPRESSAO.** O MariaDB 10.11 nao aceita
--    `CREATE INDEX ... ON t (upper(col))`. Isso e do MySQL 8, e nao ha
--    equivalente direto.
--
-- 2. **Indice PARCIAL.** Nao existe clausula `WHERE` em indice. E aqui esta a
--    diferenca que salva o dia: no MariaDB, como no PostgreSQL, um indice
--    UNIQUE aceita quantos NULL quiser. Entao "nulo nao colide" sai de graca —
--    o que NAO sai de graca e excluir a STRING VAZIA.
--
-- A saida cobre as duas de uma vez: uma coluna GERADA que ja guarda o valor
-- normalizado e vale NULL quando nao ha valor util. O indice unico e sobre ela.
--
-- `PERSISTENT` (o `STORED` daqui) e nao `VIRTUAL`: unicidade e garantia do
-- armazenamento, e coluna virtual indexada tem restricoes que variam entre
-- versoes. Uma garantia que funciona em 10.11 e some em 11.x seria pior que
-- nenhuma, porque ninguem repararia.
--
-- ─── O DETALHE QUE MUDA O RESULTADO: REGEXP_REPLACE E BINARIO ────────
--
-- `[^0-9]` funciona igual nos dois bancos. `[^A-Za-z0-9]` nao: no MariaDB o
-- comportamento depende da collation, e com uma collation acentuada a classe
-- pode deixar passar caractere que o PostgreSQL remove. Como a placa aqui e
-- normalizada para MAIUSCULA ANTES de limpar, e a limpeza usa a faixa
-- explicita, os dois lados produzem o mesmo texto para a mesma entrada — que e
-- a unica coisa que importa: os dois bancos tem de RECUSAR o mesmo par.
--
-- ─── EXERCITADO, e nao deduzido ──────────────────────────────────────
--
-- Gemeo de outro dialeto e o tipo de arquivo que envelhece sem ninguem
-- perceber: ele so roda no dia do desastre, e ate la "parece certo". Este foi
-- rodado num banco de rascunho no proprio container `rastor-db`, em
-- 27/08/2026, e o resultado conferido linha a linha:
--
--   INSERT ('ABC1234')  -> entra, placa_normalizada = ABC1234
--   INSERT ('abc-1234') -> ERROR 1062 Duplicate entry '1-ABC1234'   <- o ponto
--   INSERT (NULL) x2    -> os dois entram
--   INSERT ('ABC1234') em outro tenant -> entra
--
-- Ou seja: a normalizacao pega no MariaDB o MESMO par que pega no PostgreSQL,
-- que e a unica equivalencia que interessa. O rascunho foi apagado depois; o
-- banco de plano de volta nao foi tocado.

-- IMEI — so digito.
ALTER TABLE devices ADD COLUMN IF NOT EXISTS imei_normalizado VARCHAR(20) AS (
  NULLIF(REGEXP_REPLACE(COALESCE(imei, ''), '[^0-9]', ''), '')
) PERSISTENT;

CREATE UNIQUE INDEX IF NOT EXISTS uk_devices_imei
  ON devices (tenant_id, imei_normalizado);

-- PLACA — letra e digito, em maiuscula.
ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS placa_normalizada VARCHAR(10) AS (
  NULLIF(REGEXP_REPLACE(UPPER(COALESCE(placa, '')), '[^A-Z0-9]', ''), '')
) PERSISTENT;

CREATE UNIQUE INDEX IF NOT EXISTS uk_vehicles_placa
  ON vehicles (tenant_id, placa_normalizada);

-- CPF/CNPJ — so digito.
ALTER TABLE clients ADD COLUMN IF NOT EXISTS cpf_cnpj_normalizado VARCHAR(20) AS (
  NULLIF(REGEXP_REPLACE(COALESCE(cpf_cnpj, ''), '[^0-9]', ''), '')
) PERSISTENT;

CREATE UNIQUE INDEX IF NOT EXISTS uk_clients_cpf_cnpj
  ON clients (tenant_id, cpf_cnpj_normalizado);

-- O id do aparelho na plataforma. Numero: nao ha o que normalizar, e o NULL
-- do proprio MariaDB ja faz o papel do indice parcial.
CREATE UNIQUE INDEX IF NOT EXISTS uk_vehicles_id_traccar
  ON vehicles (tenant_id, id_traccar);
