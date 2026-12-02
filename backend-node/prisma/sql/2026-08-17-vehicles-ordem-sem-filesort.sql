-- dialeto: mysql
--
-- Escrito quando o MariaDB era producao (ate 19/08/2026). Todo o conteudo
-- deste arquivo esta declarado nos DOIS schemas Prisma, entao uma instalacao
-- nova sobre PostgreSQL recebe a mesma estrutura pelo `prisma db push` — este
-- delta existe so para o banco MariaDB que ja estava de pe. Conferido em
-- 21/08/2026, coluna a coluna, contra schema.postgres.prisma.

-- Ordenacao da lista de veiculos sem filesort
--
-- MOTIVO
-- A listagem ordena por `(placa IS NULL), placa` — veiculo sem placa por
-- ultimo, porque no MySQL o NULL vem na FRENTE no ASC e as maquinas agricolas
-- ocupavam as primeiras paginas inteiras.
--
-- O problema e que isso e uma EXPRESSAO, e indice nenhum atende expressao: o
-- banco le a faixa inteira do tenant e ordena tudo na memoria a cada consulta.
-- Com 401 veiculos nao custa nada. Medido numa copia de 100 MIL linhas, custa:
--
--   so indice de tenant .................. 185 ms
--   indice (tenant_id, placa) ............ 189 ms  <- nao ajuda, continua filesort
--   coluna gerada + indice ...............   8 ms  <- 23x, filesort eliminado
--
-- O indice simples nao adianta justamente porque a ordem que o indice guarda
-- (NULL primeiro) e o inverso da ordem pedida (NULL por ultimo).
--
-- SOLUCAO
-- `sem_placa` materializa a expressao numa coluna de verdade (0 ou 1), que o
-- indice consegue guardar na ordem certa. O ORDER BY passa a ser por coluna, e
-- o plano sai de "Using where; Using filesort" para so "Using where".
--
-- De quebra, resolve uma incompatibilidade: PostgreSQL poe NULL por ultimo no
-- ASC e MySQL poe na frente, entao a expressao dava ordem DIFERENTE nos dois
-- bancos. Com 0/1 os dois concordam.
--
-- E coluna calculada pelo BANCO, nao pela aplicacao: nao ha como esquecer de
-- atualizar num caminho de escrita, e a sincronizacao, o cadastro manual e a
-- importacao em lote ficam todos cobertos sem tocar em nenhum deles.
--
-- No PostgreSQL a sintaxe equivalente e:
--   ADD COLUMN sem_placa SMALLINT GENERATED ALWAYS AS ((placa IS NULL)::int) STORED;
--
-- Aditivo e reaplicavel: PERSISTENT ocupa espaco em disco mas e o que permite
-- indexar. Roda com o sistema no ar.

ALTER TABLE vehicles
  ADD COLUMN IF NOT EXISTS sem_placa TINYINT AS (placa IS NULL) PERSISTENT;

CREATE INDEX IF NOT EXISTS vehicles_tenant_ordem_index
  ON vehicles (tenant_id, sem_placa, placa);
