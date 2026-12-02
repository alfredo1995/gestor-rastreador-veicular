-- dialeto: postgres

-- O PONTO DE INSTALACAO NO MAPA
--
-- Pedido do dono em 06/10/2026: ver o endereco do ponto desenhado no mapa, na
-- ficha do ponto e dentro da ordem de servico — o mesmo que a tela de posicoes
-- ja faz com o veiculo.
--
-- Desenhar endereco exige COORDENADA, e o cadastro so tinha texto. As duas
-- colunas guardam o que a geocodificacao encontrou, uma vez, no momento em que
-- o endereco foi gravado: perguntar de novo a cada abertura de tela sairia caro
-- (o Nominatim pede no maximo 1 consulta por segundo e e um servico de
-- cortesia) e ainda deixaria o mapa na mao da rede do navegador.
--
-- NULO e um valor com significado, e nao "zero": ponto sem endereco, endereco
-- que o geocodificador nao reconheceu e ponto cadastrado antes desta coluna
-- ficam todos em nulo — e a tela diz "sem mapa" em vez de cravar um pino no
-- meio do oceano, que e onde (0,0) cai.
--
-- `geocodificado_em` separa "nunca tentamos" de "tentamos e nao achamos": sem
-- essa data, o sistema reconsultaria para sempre todo endereco que o Nominatim
-- nao conhece.

ALTER TABLE installation_points ADD COLUMN IF NOT EXISTS latitude DECIMAL(10, 7) NULL;
ALTER TABLE installation_points ADD COLUMN IF NOT EXISTS longitude DECIMAL(10, 7) NULL;
ALTER TABLE installation_points ADD COLUMN IF NOT EXISTS geocodificado_em TIMESTAMP NULL;
