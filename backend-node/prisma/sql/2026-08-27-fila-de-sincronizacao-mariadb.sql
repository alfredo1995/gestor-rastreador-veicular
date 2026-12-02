-- dialeto: mysql

-- FILA DE SINCRONIZACAO (gemeo MariaDB)
--
-- O motivo de tudo isto esta inteiro em
-- `2026-08-27-fila-de-sincronizacao.sql`. Aqui so muda o que o dialeto obriga.
--
-- O MariaDB nao recebe escrita desde o corte para PostgreSQL em 19/08/2026 —
-- ele existe como plano de volta. E por isso mesmo este arquivo precisa
-- existir: um plano de volta que sobe com o schema errado nao e plano de volta.
--
-- ─── As tres diferencas, e a que importa ─────────────────────────────
--
-- 1. `BIGSERIAL` nao existe: e `BIGINT AUTO_INCREMENT`.
--
-- 2. `TIMESTAMP` aqui nao e o `TIMESTAMP` de la. No MariaDB ele guarda de 1970
--    a 2038 e ganha atualizacao automatica na primeira coluna da tabela; o tipo
--    equivalente ao do PostgreSQL e `DATETIME`. O resto do schema ja usa
--    `DATETIME` pelo mesmo motivo.
--
-- 3. **Nao ha indice unico PARCIAL.** Esta e a que exige desenho, e nao
--    traducao. No PostgreSQL a dedupe e
--
--        UNIQUE (tenant_id, operacao, alvo) WHERE status IN (...)
--
--    e a clausula `WHERE` e o que faz a unicidade valer so para a linha VIVA.
--    Sem ela, uma operacao concluida em marco impediria a mesma operacao em
--    abril.
--
--    A saida e uma coluna gerada que so tem valor enquanto a linha esta viva e
--    fica NULA quando ela morre — porque no MariaDB, como no PostgreSQL, NULL
--    nao colide com NULL num indice unico. O efeito e o mesmo do indice
--    parcial, expresso pelo unico meio que o dialeto oferece.
--
--    `PERSISTENT` (equivalente do `STORED`) e nao `VIRTUAL`: a unicidade e uma
--    garantia do armazenamento, e coluna virtual indexada tem restricoes que
--    variam entre versoes. Uma dedupe que funciona em 10.11 e para de funcionar
--    em 11.x seria pior do que nenhuma, porque ninguem repararia.

CREATE TABLE IF NOT EXISTS fila_de_sincronizacao (
  id                BIGINT AUTO_INCREMENT PRIMARY KEY,
  tenant_id         BIGINT NOT NULL,
  operacao          VARCHAR(40) NOT NULL,
  alvo              VARCHAR(120) NOT NULL DEFAULT '-',
  carga             TEXT,
  status            VARCHAR(20) NOT NULL DEFAULT 'pendente',
  tentativas        SMALLINT NOT NULL DEFAULT 0,
  erro              TEXT,
  proxima_tentativa DATETIME,
  origem            VARCHAR(60),
  concluido_em      DATETIME,
  created_at        DATETIME NOT NULL,
  updated_at        DATETIME NOT NULL,
  -- Ver a nota 3 no cabecalho: este e o indice parcial do PostgreSQL, dito em
  -- MariaDB. Vale enquanto a linha esta viva; some quando ela termina.
  chave_viva VARCHAR(180) AS (
    CASE WHEN status IN ('pendente', 'executando')
         THEN CONCAT(tenant_id, ':', operacao, ':', alvo)
         ELSE NULL END
  ) PERSISTENT,
  UNIQUE KEY idx_fila_sinc_viva (chave_viva),
  KEY idx_fila_sinc_fila (tenant_id, status, proxima_tentativa),
  KEY idx_fila_sinc_status (status, proxima_tentativa)
);

CREATE TABLE IF NOT EXISTS sync_marcas (
  tenant_id     BIGINT NOT NULL,
  recurso       VARCHAR(40) NOT NULL,
  ate           DATETIME,
  ultimo_id     BIGINT,
  atualizado_em DATETIME NOT NULL,
  PRIMARY KEY (tenant_id, recurso)
);

ALTER TABLE tracking_events ADD COLUMN IF NOT EXISTS id_externo BIGINT;

-- Sem `WHERE`, e correto: no MariaDB um indice UNIQUE aceita quantos NULL
-- quiser, entao as linhas sem id externo nao colidem entre si. A clausula
-- parcial do PostgreSQL existe la porque o comportamento e o mesmo mas a
-- sintaxe do indice parcial e o que torna a intencao legivel; aqui ela seria
-- erro de sintaxe e nao acrescentaria nada.
CREATE UNIQUE INDEX IF NOT EXISTS idx_tracking_events_externo
  ON tracking_events (tenant_id, id_externo);

CREATE INDEX IF NOT EXISTS idx_tracking_events_data
  ON tracking_events (tenant_id, data_hora);
