-- dialeto: mysql
--
-- Escrito quando o MariaDB era producao (ate 19/08/2026). Todo o conteudo
-- deste arquivo esta declarado nos DOIS schemas Prisma, entao uma instalacao
-- nova sobre PostgreSQL recebe a mesma estrutura pelo `prisma db push` — este
-- delta existe so para o banco MariaDB que ja estava de pe. Conferido em
-- 21/08/2026, coluna a coluna, contra schema.postgres.prisma.

-- Indice para a busca que o webhook publico faz
--
-- MOTIVO
-- `POST /api/webhooks/payments` e uma rota PUBLICA, chamada pelo provedor de
-- pagamento. Toda notificacao comeca procurando a fatura por
-- `(provider, provider_id)` — e nao havia indice nenhum para esse par:
-- `invoices` so tinha `@@index([tenant_id])`. Cada chamada varria a tabela.
--
-- Isso ja e ruim com trafego legitimo (o provedor reenvia ate receber 200),
-- mas o problema real e que o `provider_id` e enumeravel a partir da internet:
-- quem quisesse gastar o banco so precisava de um laco. O rate limit da rota,
-- acrescentado junto, e a outra metade da defesa.
--
-- Nao e UNIQUE de proposito. `provider` e `provider_id` sao nulos enquanto a
-- fatura nao foi enviada ao provedor, e um UNIQUE aqui teria que conviver com
-- muitos nulos; a idempotencia do pagamento ja e garantida pelo unique de
-- `payments(provider, provider_id)`, que e onde ela importa.
--
-- Aditivo e reaplicavel. O `IF NOT EXISTS` e do MariaDB (10.11 nesta
-- instalacao) e evita o bloco PREPARE/EXECUTE, que o driver do Prisma nao
-- executa.

ALTER TABLE invoices
  ADD INDEX IF NOT EXISTS idx_invoices_provider (provider, provider_id);
