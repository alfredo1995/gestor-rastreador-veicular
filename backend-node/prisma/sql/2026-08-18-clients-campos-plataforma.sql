-- dialeto: mysql
--
-- Escrito quando o MariaDB era producao (ate 19/08/2026). Todo o conteudo
-- deste arquivo esta declarado nos DOIS schemas Prisma, entao uma instalacao
-- nova sobre PostgreSQL recebe a mesma estrutura pelo `prisma db push` — este
-- delta existe so para o banco MariaDB que ja estava de pe. Conferido em
-- 21/08/2026, coluna a coluna, contra schema.postgres.prisma.

-- Campos financeiros do cliente que a plataforma manda e nao tinham onde entrar
--
-- MOTIVO
-- A sincronizacao de clientes gravava `nome` e nada mais: os 109 clientes de
-- producao estavam com CPF/CNPJ, endereco, telefone e cobranca vazios enquanto
-- `GET /api/groups` devolvia tudo isso preenchido (docs/13, secao 4.2).
--
-- A maior parte dos campos ja tem coluna em `clients` — cpf_cnpj, endereco,
-- cidade, estado, cep, email, telefone, forma_pagamento, periodicidade,
-- valor_mensal. Estes quatro nao tinham:
--
--   datavencimento  -> dia_vencimento + vencimento_plataforma
--   obsfinanceiro   -> obs_financeiro
--   tipoplano       -> plano_plataforma
--
-- `datavencimento` vira DUAS colunas de proposito. O campo e texto livre na
-- origem — "25", "27 ", "20 DE SETEMBRO", "27/12/2024", "3 MESES" — e so parte
-- dele produz um dia do mes utilizavel. `dia_vencimento` guarda o numero
-- quando da para ler, e e por ele que a cobranca vai poder filtrar;
-- `vencimento_plataforma` guarda o texto exato, para que o caso ilegivel nao
-- se perca e continue visivel para quem pode corrigir na origem. Derivar sem
-- guardar o original foi o erro que a sincronizacao de veiculos ja teve de
-- desfazer uma vez.
--
-- Tudo aditivo: nenhuma coluna existente e alterada ou removida, e todas as
-- novas aceitam nulo. Pode rodar com o sistema no ar. IF NOT EXISTS deixa
-- reaplicar sem erro.

ALTER TABLE clients
  ADD COLUMN IF NOT EXISTS dia_vencimento TINYINT UNSIGNED NULL AFTER periodicidade,
  ADD COLUMN IF NOT EXISTS vencimento_plataforma VARCHAR(50) NULL AFTER dia_vencimento,
  ADD COLUMN IF NOT EXISTS plano_plataforma VARCHAR(50) NULL AFTER vencimento_plataforma,
  ADD COLUMN IF NOT EXISTS obs_financeiro TEXT NULL AFTER plano_plataforma;
