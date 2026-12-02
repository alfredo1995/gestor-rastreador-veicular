-- dialeto: postgres

-- O ATENDIMENTO NO CLIENTE, TAMBEM NO MAPA
--
-- Pedido do dono em 07/10/2026, com dois prints lado a lado: "ao abrir a OS
-- tem que aparecer o mapa nas informacoes; esta em alguns, mas nao em todos".
--
-- O mapa de 06/10 desenha o PONTO DE INSTALACAO, e so ele: a coordenada vinha
-- de `installation_points.latitude/longitude`. Ordem atendida NO CLIENTE —
-- que e a maioria delas — mostrava o endereco por escrito e mais nada, e o
-- tecnico que mais precisa do desenho e justamente o que vai a um lugar que
-- nao e oficina conhecida.
--
-- As colunas guardam o que a geocodificacao encontrou para `endereco`, UMA
-- vez, no momento em que o endereco foi gravado — nao a cada abertura de tela:
-- o Nominatim e servico de cortesia, com limite de uma consulta por segundo.
--
-- NULO e um valor com significado, e nao "zero": ordem sem endereco, endereco
-- que o geocodificador nao reconheceu e ordem anterior a esta coluna ficam
-- todas em nulo — e a tela diz "sem mapa" em vez de cravar um pino em (0,0),
-- que cai no Golfo da Guine e parece informacao.
--
-- `geocodificado_em` separa "nunca tentamos" de "tentamos e nao achamos": sem
-- essa data, o sistema reconsultaria para sempre todo endereco que o Nominatim
-- nao conhece — e endereco de cliente e cheio de referencia ("EM FRENTE AO
-- POSTO") que nenhum geocodificador resolve.

ALTER TABLE service_orders ADD COLUMN IF NOT EXISTS latitude DECIMAL(10, 7) NULL;
ALTER TABLE service_orders ADD COLUMN IF NOT EXISTS longitude DECIMAL(10, 7) NULL;
ALTER TABLE service_orders ADD COLUMN IF NOT EXISTS geocodificado_em TIMESTAMP NULL;

-- Serve ao reaproveitamento: antes de consultar o Nominatim, o sistema procura
-- outra ordem DA MESMA EMPRESA com o mesmo endereco ja resolvido. Dez ordens
-- no mesmo cliente custam uma consulta, e nao dez. Sem o indice, essa busca
-- varre a tabela inteira a cada ordem salva.
CREATE INDEX IF NOT EXISTS idx_service_orders_endereco_geo
  ON service_orders (tenant_id, endereco)
  WHERE latitude IS NOT NULL;
