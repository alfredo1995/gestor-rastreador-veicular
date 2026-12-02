-- dialeto: mysql
--
-- Escrito quando o MariaDB era producao (ate 19/08/2026). Todo o conteudo
-- deste arquivo esta declarado nos DOIS schemas Prisma, entao uma instalacao
-- nova sobre PostgreSQL recebe a mesma estrutura pelo `prisma db push` — este
-- delta existe so para o banco MariaDB que ja estava de pe. Conferido em
-- 21/08/2026, coluna a coluna, contra schema.postgres.prisma.

-- Campos da plataforma que o cadastro do rastreador nao tinha onde guardar
--
-- MOTIVO
-- O fork da TrackMax promoveu 16 campos de frota a colunas nativas do device
-- (docs/13, secao 4.1). A sincronizacao lia todos eles em GET /api/devices e
-- aproveitava sete: o resto — tecnico, local e data da instalacao, central,
-- pronta-resposta, consumo — chegava em toda resposta e era descartado por nao
-- existir coluna correspondente aqui. Na pratica, o operador redigitava a mao
-- no RASTOR o que a plataforma ja sabia.
--
-- Cada coluna recebe UM campo da origem, sem concatenar em texto livre, para
-- que a informacao continue pesquisavel e editavel no painel:
--
--   tech              -> tecnico
--   localInstall      -> local_instalacao
--   dateInstall       -> data_instalacao   (texto livre na origem; ver o parser)
--   infoinstalacao    -> info_instalacao
--   central           -> central
--   contatocentral    -> contato_central
--   acionarpr         -> acionar_pr
--   infocomplementar  -> info_complementar
--   fuelconsumption   -> consumo_km_l      (string na origem)
--
-- `identificador` ja existia e passa a receber o `uniqueId`, que e como o
-- equipamento se chama na plataforma.
--
-- Tudo aditivo: nenhuma coluna existente e alterada ou removida, e todas as
-- novas aceitam nulo. Pode rodar com o sistema no ar. IF NOT EXISTS deixa
-- reaplicar sem erro.

ALTER TABLE devices
  ADD COLUMN IF NOT EXISTS tecnico           VARCHAR(100)  NULL AFTER tecnologia,
  ADD COLUMN IF NOT EXISTS local_instalacao  VARCHAR(255)  NULL AFTER tecnico,
  ADD COLUMN IF NOT EXISTS data_instalacao   DATE          NULL AFTER local_instalacao,
  ADD COLUMN IF NOT EXISTS info_instalacao   TEXT          NULL AFTER data_instalacao,
  ADD COLUMN IF NOT EXISTS central           VARCHAR(100)  NULL AFTER info_instalacao,
  ADD COLUMN IF NOT EXISTS contato_central   VARCHAR(100)  NULL AFTER central,
  ADD COLUMN IF NOT EXISTS acionar_pr        VARCHAR(255)  NULL AFTER contato_central,
  ADD COLUMN IF NOT EXISTS info_complementar TEXT          NULL AFTER acionar_pr,
  ADD COLUMN IF NOT EXISTS consumo_km_l      DECIMAL(6,2)  NULL AFTER info_complementar;

-- A busca por (tenant_id, imei), que a sincronizacao faz uma vez por
-- dispositivo, ja e coberta por `devices_tenant_id_imei_index`, criado com a
-- tabela (docker/mariadb/init/01_schema.sql). Nada a fazer aqui — o indice so
-- passou a constar no schema.prisma, que nao o declarava.
