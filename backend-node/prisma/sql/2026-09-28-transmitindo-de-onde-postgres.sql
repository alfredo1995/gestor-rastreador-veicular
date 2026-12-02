-- dialeto: postgres

-- "TRANSMITINDO DE ONDE?" — o defeito que passa pelo teste com luz verde
--
-- ─── O que o teste de 25/09 nao pergunta ─────────────────────────────
--
-- As colunas `transmissao_*` daquele dia respondem se o rastreador falou e ha
-- quanto tempo. Nao respondem se e ESTE o rastreador.
--
-- O caminho do defeito e curto e comum: o tecnico monta o conjunto e digita o
-- IMEI errado — um digito, ou o aparelho de cima da caixa em vez do de baixo.
-- A montagem passa a apontar para um rastreador que esta noutro carro, ou
-- ainda na prateleira do escritorio. Esse aparelho esta LIGADO, entao reporta
-- posicao; entao o teste fica verde; entao a OS e concluida, a placa e
-- ativada e a fatura sai. O cliente descobre semanas depois, ao abrir o mapa e
-- ver o carro de outra pessoa — ou o proprio escritorio da empresa, parado.
--
-- Nada nesse caminho emite erro. A unica pista disponivel no momento da
-- instalacao e que a posicao reportada nao fica onde o tecnico esta.
--
-- ─── Contra o que a posicao e comparada ──────────────────────────────
--
-- Contra a evidencia que a PROPRIA ORDEM guarda sobre onde o servico
-- aconteceu: a coordenada da assinatura, e as das fotos (colunas de
-- `service_order_photos`, gravadas pelo aparelho do tecnico em campo).
--
-- Nao contra o GPS de quem aperta o botao, embora fosse o dado mais fresco: a
-- mesma tela abre no navegador do ESCRITORIO, e um supervisor reconferindo a
-- ordem no dia seguinte produziria dez quilometros de divergencia numa
-- instalacao perfeita. Alarme falso desse tipo ensina a operacao a ignorar o
-- aviso, e ai o aviso deixa de existir na pratica.
--
-- ─── Por que a COORDENADA fica gravada, e nao so a distancia ─────────
--
-- Porque "12 km" nao diz se o aparelho estava no escritorio da empresa, na
-- casa do tecnico ou na rua do cliente anterior — e e exatamente isso que se
-- procura ao investigar uma troca de aparelho depois da reclamacao. A
-- distancia responde "tem problema?"; a coordenada responde "qual?".
--
-- Nulo em todas e o normal: ordem em que ninguem rodou o teste, ou em que a
-- plataforma nao devolveu posicao. Nao se deduz reprovacao de nulo.

ALTER TABLE service_orders ADD COLUMN IF NOT EXISTS transmissao_local_status VARCHAR(30);
ALTER TABLE service_orders ADD COLUMN IF NOT EXISTS transmissao_distancia_m INTEGER;
ALTER TABLE service_orders ADD COLUMN IF NOT EXISTS transmissao_latitude NUMERIC(10,7);
ALTER TABLE service_orders ADD COLUMN IF NOT EXISTS transmissao_longitude NUMERIC(10,7);
