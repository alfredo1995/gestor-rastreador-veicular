-- dialeto: ambos

-- ONDE O TECNICO ESTAVA
--
-- ─── O buraco ────────────────────────────────────────────────────────
--
-- A vistoria de 26/08/2026 registrou: as evidencias da ordem de servico —
-- foto e assinatura — nao tinham ancora de lugar nenhuma. Uma foto de painel
-- de carro e igual a qualquer outra foto de painel de carro. Provava que
-- ALGUEM fotografou ALGO. No dia em que o cliente contesta a instalacao, a
-- empresa nao tem o que mostrar.
--
-- ─── Por que a PRECISAO ganhou coluna propria ────────────────────────
--
-- Coordenada sem precisao nao vale nada, e este e o detalhe que costuma faltar
-- em sistema de campo. O MESMO par de numeros pode ter vindo do GPS, com 5
-- metros de erro, ou da triangulacao de antena, com CINCO QUILOMETROS. Os dois
-- entram na mesma coluna e parecem igualmente exatos.
--
-- Com `precisao_m`, quem julga a evidencia consegue dizer "isto situa o
-- tecnico no quarteirao" ou "isto situa o tecnico na cidade" — conclusoes
-- muito diferentes sobre o mesmo registro.
--
-- ─── Por que NULO e permitido ────────────────────────────────────────
--
-- Aparelho em subsolo, permissao negada, versao antiga do app. Recusar a foto
-- nesses casos trocaria evidencia fraca por evidencia nenhuma. O que o codigo
-- NAO aceita e coordenada invalida — inclusive o par (0, 0), que e o que
-- aparelho sem sinal devolve e que poria a frota no Golfo da Guine. Ver
-- `modules/service-orders/geolocalizacao.ts`.
--
-- ─── DECIMAL(10,7), e nao float ──────────────────────────────────────
--
-- Sete casas dao ~1 cm, mais do que qualquer GPS de celular entrega, e decimal
-- nao acumula o erro de arredondamento binario que faria a mesma coordenada
-- voltar diferente do banco.
--
-- Idempotente nos dois bancos: `IF NOT EXISTS` no PostgreSQL; no MariaDB o
-- migrador ignora o erro de coluna duplicada — ver `prisma/migrar.mjs`.

ALTER TABLE service_order_photos ADD COLUMN IF NOT EXISTS latitude   DECIMAL(10,7);
ALTER TABLE service_order_photos ADD COLUMN IF NOT EXISTS longitude  DECIMAL(10,7);
ALTER TABLE service_order_photos ADD COLUMN IF NOT EXISTS precisao_m INT;

ALTER TABLE service_orders ADD COLUMN IF NOT EXISTS assinatura_latitude   DECIMAL(10,7);
ALTER TABLE service_orders ADD COLUMN IF NOT EXISTS assinatura_longitude  DECIMAL(10,7);
ALTER TABLE service_orders ADD COLUMN IF NOT EXISTS assinatura_precisao_m INT;
