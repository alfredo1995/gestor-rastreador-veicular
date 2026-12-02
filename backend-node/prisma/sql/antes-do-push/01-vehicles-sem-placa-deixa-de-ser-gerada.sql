-- dialeto: postgres

-- Converte `vehicles.sem_placa` de coluna GERADA para coluna comum
--
-- POR QUE ANTES DO PUSH
-- O schema Prisma declara `sem_placa Int?`. Enquanto a coluna for gerada, o
-- `prisma db push` tenta reconciliar as duas e o PostgreSQL recusa:
--
--   ERROR: column "sem_placa" of relation "vehicles" is a generated column
--   HINT: Use ALTER TABLE ... ALTER COLUMN ... DROP EXPRESSION instead.
--
-- O push nem comeca. Como o migrador normal roda DEPOIS dele, nunca teria a
-- chance de desfazer — o deploy travaria no passo 3, sempre, sem saida.
--
-- QUANDO ISTO ACONTECE
--   1. na producao de 21/08/2026, onde uma versao anterior deste conserto
--      chegou a criar a coluna como gerada;
--   2. em qualquer banco restaurado de dump feito naquele intervalo — caminho
--      previsto no RUNBOOK, secao 5.
--
-- `DROP EXPRESSION` mantem os valores: a coluna deixa de ser calculada e passa
-- a ser comum com o conteudo que tinha. Quem volta a mante-la e o gatilho de
-- `repetiveis/02-vehicles-sem-placa.sql`, que roda depois do push.
--
-- Idempotente: nao faz nada se a coluna ja for comum.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'vehicles'
       AND column_name = 'sem_placa'
       AND is_generated = 'ALWAYS'
  ) THEN
    ALTER TABLE vehicles ALTER COLUMN sem_placa DROP EXPRESSION;
  END IF;
END
$$;
