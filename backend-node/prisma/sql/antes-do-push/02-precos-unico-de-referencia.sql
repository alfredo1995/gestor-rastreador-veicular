-- dialeto: postgres

-- Cria `referencia` e o unico dela ANTES do push
--
-- POR QUE ANTES DO PUSH
-- `prisma db push` recusa ADICIONAR um indice unico a uma tabela que ja tem
-- linhas, mesmo quando nao ha duplicata nenhuma:
--
--   There might be data loss when applying the changes:
--   • A unique constraint covering the columns [referencia] on the table
--     platform_plans will be added. If there are existing duplicate values,
--     this will fail.
--   Error: Use the --accept-data-loss flag
--
-- Ele nao verifica; ele avisa e para. E o deploy NAO usa `--accept-data-loss`
-- de proposito — com a flag, o push apagaria em silencio tudo que nao esta no
-- schema, e foi assim que quase se perdeu `schema_migrations`.
--
-- Com o indice ja criado aqui, o push encontra o que esperava e nao propoe
-- mudanca nenhuma. Num banco NOVO nem chega a rodar diferente: a tabela nasce
-- vazia e o push cria a constraint sem reclamar.
--
-- E PRECISA SER CONSTRAINT, nao indice. Criar so
-- `CREATE UNIQUE INDEX platform_plans_referencia_key` nao basta: o Prisma
-- procura em `pg_constraint`, nao acha, e continua propondo adicionar a dele.
-- Conferido na pratica — o indice estava criado e o push reclamava do mesmo
-- jeito.
--
-- O NOME IMPORTA: tem de ser o que o Prisma geraria (`<tabela>_<coluna>_key`).
--
-- Sem `WHERE referencia IS NOT NULL` pelo mesmo motivo: indice parcial nao
-- casa com o que o `@unique` do schema descreve. No PostgreSQL o unico comum
-- ja admite varios NULL, entao o efeito e o mesmo — plano sem referencia
-- (criado a mao para um cliente) continua podendo existir aos montes.
--
-- Idempotente.

-- Cada bloco so age se a TABELA existir. Numa instalacao nova esta fase roda
-- antes do push, e `catalogo_pacotes` ainda nao foi criada — sem a guarda, o
-- ALTER derrubaria o deploy no primeiro passo. La o push cria a tabela ja com
-- a constraint, porque a tabela nasce vazia e nao ha o que avisar.

DO $$
BEGIN
  IF to_regclass('public.platform_plans') IS NOT NULL THEN
    ALTER TABLE platform_plans ADD COLUMN IF NOT EXISTS referencia VARCHAR(60);
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'platform_plans_referencia_key') THEN
      -- O DROP so acontece aqui dentro. Quando a constraint JA existe, o
      -- indice de mesmo nome pertence a ela, e derruba-lo e erro:
      -- "cannot drop index ... it is required by constraint". So se chega
      -- neste ramo quando ha, no maximo, um indice solto de versao anterior
      -- deste arquivo — e ai ele precisa sair para liberar o nome.
      DROP INDEX IF EXISTS platform_plans_referencia_key;
      ALTER TABLE platform_plans ADD CONSTRAINT platform_plans_referencia_key UNIQUE (referencia);
    END IF;
  END IF;

  IF to_regclass('public.catalogo_pacotes') IS NOT NULL THEN
    ALTER TABLE catalogo_pacotes ADD COLUMN IF NOT EXISTS referencia VARCHAR(60);
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'catalogo_pacotes_referencia_key') THEN
      -- O DROP so acontece aqui dentro. Quando a constraint JA existe, o
      -- indice de mesmo nome pertence a ela, e derruba-lo e erro:
      -- "cannot drop index ... it is required by constraint". So se chega
      -- neste ramo quando ha, no maximo, um indice solto de versao anterior
      -- deste arquivo — e ai ele precisa sair para liberar o nome.
      DROP INDEX IF EXISTS catalogo_pacotes_referencia_key;
      ALTER TABLE catalogo_pacotes ADD CONSTRAINT catalogo_pacotes_referencia_key UNIQUE (referencia);
    END IF;
  END IF;
END
$$;
