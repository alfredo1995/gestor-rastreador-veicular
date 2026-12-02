-- dialeto: mysql
--
-- Escrito quando o MariaDB era producao (ate 19/08/2026). Todo o conteudo
-- deste arquivo esta declarado nos DOIS schemas Prisma, entao uma instalacao
-- nova sobre PostgreSQL recebe a mesma estrutura pelo `prisma db push` — este
-- delta existe so para o banco MariaDB que ja estava de pe. Conferido em
-- 21/08/2026, coluna a coluna, contra schema.postgres.prisma.

-- Espelho fiel do device da plataforma
--
-- MOTIVO
-- A sincronizacao nao copiava o dispositivo: ela o INTERPRETAVA. De
-- `model = "BRANCA  2023 ITUMBIARA"` saiam cor, ano e municipio em colunas
-- proprias, e a frase original nao ficava em lugar nenhum. De
-- `contact = "MMC/ L200 TRITON SPO GL"` saiam marca e modelo, e o "MMC/" sumia.
-- `category = "car"` virava "CARRO". `name = "SHI4E74"` virava a placa e mais
-- nada.
--
-- A interpretacao e util — e dela que vem placa, marca e ano pesquisaveis —
-- mas ela sozinha faz o relatorio do RASTOR divergir da tela da plataforma
-- campo a campo, e quem confere os dois lado a lado nao consegue casar as duas
-- listas.
--
-- As colunas abaixo guardam o valor EXATO como a plataforma devolveu, sem
-- traduzir, sem separar e sem normalizar. Os campos derivados continuam onde
-- estao: o espelho e para conferir e relatar, os derivados sao para filtrar e
-- buscar. Nenhuma coluna existente muda de significado.
--
--   VEICULO (o que descreve o bem)
--     name       -> vehicles.nome_plataforma
--     model      -> vehicles.descricao_plataforma
--     contact    -> vehicles.contato_plataforma
--     category   -> vehicles.categoria            ("car", nao "CARRO")
--
--   RASTREADOR (estado e identidade do equipamento; tudo somente-leitura na
--   origem, secao 4.1 do docs/13)
--     status       -> devices.status_plataforma
--     lastUpdate   -> devices.ultima_comunicacao
--     photo        -> devices.foto
--     positionId   -> devices.position_id
--     geofenceIds  -> devices.geofence_ids        (ids separados por virgula)
--     attributes   -> devices.atributos_plataforma (JSON cru; so quando nao vazio)
--
-- `status_plataforma` fica separada de `devices.status` de proposito: uma diz
-- se o rastreador comunicou agora ("online"/"offline"/"unknown"), a outra diz
-- em que ponto do processo interno o equipamento esta ("estoque",
-- "instalado"). Juntar as duas perderia as duas.
--
-- Tudo aditivo e nulo por padrao: pode rodar com o sistema no ar, e
-- IF NOT EXISTS deixa reaplicar sem erro.

ALTER TABLE vehicles
  ADD COLUMN IF NOT EXISTS nome_plataforma      VARCHAR(255) NULL AFTER id_traccar,
  ADD COLUMN IF NOT EXISTS descricao_plataforma VARCHAR(255) NULL AFTER nome_plataforma,
  ADD COLUMN IF NOT EXISTS contato_plataforma   VARCHAR(255) NULL AFTER descricao_plataforma,
  ADD COLUMN IF NOT EXISTS categoria            VARCHAR(30)  NULL AFTER contato_plataforma;

ALTER TABLE devices
  ADD COLUMN IF NOT EXISTS status_plataforma     VARCHAR(20)  NULL AFTER status,
  ADD COLUMN IF NOT EXISTS ultima_comunicacao    DATETIME     NULL AFTER status_plataforma,
  ADD COLUMN IF NOT EXISTS foto                  VARCHAR(255) NULL AFTER ultima_comunicacao,
  ADD COLUMN IF NOT EXISTS position_id           BIGINT       NULL AFTER foto,
  ADD COLUMN IF NOT EXISTS geofence_ids          VARCHAR(255) NULL AFTER position_id,
  ADD COLUMN IF NOT EXISTS atributos_plataforma  TEXT         NULL AFTER geofence_ids;

-- A conferencia "plataforma x RASTOR" e sempre por nome do dispositivo, e a
-- tela de veiculos passa a permitir buscar por ele.
CREATE INDEX IF NOT EXISTS vehicles_tenant_nome_plataforma_index
  ON vehicles (tenant_id, nome_plataforma);
