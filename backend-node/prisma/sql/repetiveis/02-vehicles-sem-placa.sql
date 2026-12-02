-- dialeto: postgres

-- `sem_placa` volta a ser mantida pelo banco — por GATILHO, nao por coluna gerada
--
-- ── O que a coluna faz ────────────────────────────────────────────────
-- A listagem de veiculos ordena "sem placa por ultimo". Escrita como
-- `ORDER BY (placa IS NULL)`, nenhum indice atende — o banco lia a faixa
-- inteira do tenant e ordenava na memoria a cada listagem. Com a coluna 0/1 e
-- o indice `vehicles_tenant_ordem_index`, a primeira pagina caiu de 185ms para
-- 8ms numa copia de 100 mil linhas. Ela tambem uniformiza os dois bancos:
-- PostgreSQL poe NULL por ultimo no ASC e MySQL na frente.
--
-- ── O estrago que este arquivo corrige ────────────────────────────────
-- No MariaDB ela era GERADA. No corte para o PostgreSQL, em 19/08/2026, quem
-- criou a estrutura foi o `prisma db push` — e o schema Prisma nao sabe
-- expressar coluna gerada, entao ela nasceu comum. Os valores vieram copiados
-- e congelaram.
--
-- Medido em 21/08/2026: o veiculo 403 (placa AXT7902, cadastrado em 20/08)
-- estava com `sem_placa` NULO. Como o PostgreSQL ordena nulo por ultimo, um
-- veiculo COM placa aparecia DEPOIS dos 91 sem placa — o contrario do que a
-- coluna existe para fazer. Valia para todo veiculo cadastrado desde o corte:
-- a lista se degradava uma linha por vez, sem erro e sem log.
--
-- ── Por que GATILHO, e nao coluna gerada ──────────────────────────────
-- A primeira versao deste arquivo recriava a coluna como
-- `GENERATED ALWAYS AS ... STORED`. Funcionou uma vez e quebrou o deploy
-- SEGUINTE:
--
--   Error: column "sem_placa" of relation "vehicles" is a generated column
--   HINT: Use ALTER TABLE ... ALTER COLUMN ... DROP EXPRESSION instead.
--
-- O motivo: o schema Prisma declara `sem_placa Int?`, e o `db push` tenta
-- reconciliar a coluna gerada com essa declaracao. Nao ha como declarar coluna
-- gerada no Prisma, entao os dois nunca vao concordar — coluna gerada e
-- `db push` sao incompativeis por construcao.
--
-- Gatilho resolve os dois lados: a coluna fica COMUM (identica ao que o schema
-- declara, entao o push nao mexe nela) e quem a preenche e o banco, a cada
-- INSERT e a cada UPDATE que toque a placa. O Prisma nao conhece gatilhos e
-- por isso nao os desfaz — mas este arquivo mora em `repetiveis/` mesmo assim,
-- porque um banco restaurado de dump sem gatilho voltaria ao problema.
--
-- Idempotente: rodar de novo nao muda nada.

-- ── 1. Se ainda for coluna gerada, vira comum (mantendo os valores) ───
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

-- ── 2. Quem mantem a coluna ──────────────────────────────────────────
--
-- Vazio conta como sem placa: a plataforma devolve '' e nao NULL para veiculo
-- sem emplacamento, e tratar so o NULL deixaria metade de fora.
CREATE OR REPLACE FUNCTION vehicles_definir_sem_placa() RETURNS trigger AS $$
BEGIN
  NEW.sem_placa := CASE WHEN NEW.placa IS NULL OR NEW.placa = '' THEN 1 ELSE 0 END;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS vehicles_sem_placa_trg ON vehicles;
CREATE TRIGGER vehicles_sem_placa_trg
  BEFORE INSERT OR UPDATE OF placa ON vehicles
  FOR EACH ROW EXECUTE FUNCTION vehicles_definir_sem_placa();

-- ── 3. Acerta o que ja esta gravado ──────────────────────────────────
--
-- `IS DISTINCT FROM` e nao `<>`: com `<>`, linha com `sem_placa` NULO — que e
-- exatamente o caso do defeito — nao entraria no WHERE.
UPDATE vehicles
   SET sem_placa = CASE WHEN placa IS NULL OR placa = '' THEN 1 ELSE 0 END
 WHERE sem_placa IS DISTINCT FROM (CASE WHEN placa IS NULL OR placa = '' THEN 1 ELSE 0 END);

-- ── 4. O indice que a coluna serve ───────────────────────────────────
CREATE INDEX IF NOT EXISTS vehicles_tenant_ordem_index
  ON vehicles (tenant_id, sem_placa, placa);
