-- dialeto: mysql
--
-- Escrito quando o MariaDB era producao (ate 19/08/2026). Todo o conteudo
-- deste arquivo esta declarado nos DOIS schemas Prisma, entao uma instalacao
-- nova sobre PostgreSQL recebe a mesma estrutura pelo `prisma db push` — este
-- delta existe so para o banco MariaDB que ja estava de pe. Conferido em
-- 21/08/2026, coluna a coluna, contra schema.postgres.prisma.

-- Geocerca vinda da plataforma: identidade e area original
--
-- MOTIVO
-- A tela de Geocercas estava vazia enquanto a plataforma tinha 21 cercas
-- cadastradas — 18 circulos, 1 poligono e 2 linhas. A sincronizacao nunca as
-- trouxe, e nao havia por onde: sem `id_externo` nao ha como saber se a cerca
-- que chega ja existe aqui, e cada sincronizacao criaria 21 copias novas.
--
-- `area_plataforma` guarda o WKT exato da origem
-- ("CIRCLE (-22.121518 -51.382118, 100)"). O RASTOR grava as coordenadas em
-- JSON, que e o que a tela consome, mas converter sem guardar o original ja
-- custou uma correcao no sync de veiculos: sem o texto de origem nao ha como
-- conferir a traducao depois.
--
-- `descricao` e o campo `description` da plataforma, onde vive o "Estacionamento
-- Seguro" que classifica boa parte das cercas.
--
-- Aditivo e reaplicavel.

ALTER TABLE geofences
  ADD COLUMN IF NOT EXISTS id_externo INT NULL AFTER tenant_id,
  ADD COLUMN IF NOT EXISTS area_plataforma TEXT NULL AFTER coordenadas,
  ADD COLUMN IF NOT EXISTS descricao VARCHAR(255) NULL AFTER nome,
  ADD UNIQUE INDEX IF NOT EXISTS uk_geofences_externo (tenant_id, id_externo);
