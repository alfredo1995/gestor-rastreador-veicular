-- dialeto: mysql
--
-- Escrito quando o MariaDB era producao (ate 19/08/2026). Todo o conteudo
-- deste arquivo esta declarado nos DOIS schemas Prisma, entao uma instalacao
-- nova sobre PostgreSQL recebe a mesma estrutura pelo `prisma db push` — este
-- delta existe so para o banco MariaDB que ja estava de pe. Conferido em
-- 21/08/2026, coluna a coluna, contra schema.postgres.prisma.

-- Chip vinculado a um rastreador, sem depender de veiculo
--
-- MOTIVO
-- Ate aqui, dizer que um chip esta dentro de um rastreador so era possivel
-- montando o conjunto inteiro em `device_assignments`: veiculo + rastreador +
-- chip, um por vez. Mas o chip entra no aparelho ANTES de o aparelho ir para
-- um veiculo — chega o lote de chips e o lote de rastreadores, alguem casa os
-- dois na bancada, e so depois, as vezes semanas depois, aquilo vai para um
-- carro. Nesse intervalo o vinculo nao tinha onde existir.
--
-- Por que uma coluna em `chips`, e nao uma tabela nova:
-- a relacao e 1 para 1 e nao tem historia propria — um chip esta em um
-- rastreador, ou em nenhum. `device_assignments` continua sendo o registro da
-- MONTAGEM (com veiculo, data de instalacao, remocao e status), que e outra
-- coisa e tem historico.
--
-- O UNIQUE e o que impede dois chips apontarem para o mesmo rastreador. Em
-- MariaDB, UNIQUE aceita quantos NULL quiser, entao chip sem vinculo continua
-- livre — e sao 376 deles hoje.
--
-- Aditivo e reaplicavel: nenhuma coluna existente muda, a nova aceita nulo, e
-- rodar duas vezes nao faz efeito na segunda. Os dois `IF NOT EXISTS` sao do
-- MariaDB — e o banco desta instalacao (10.11) — e evitam o bloco
-- PREPARE/EXECUTE, que o driver do Prisma nao executa.

ALTER TABLE chips
  ADD COLUMN IF NOT EXISTS device_id BIGINT UNSIGNED NULL AFTER tenant_id,
  ADD UNIQUE INDEX IF NOT EXISTS uk_chips_device (device_id);
