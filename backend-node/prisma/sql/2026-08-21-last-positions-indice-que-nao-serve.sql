-- dialeto: postgres

-- Apaga `idx_last_positions_vehicle_tenant`, que nenhuma consulta usa
--
-- MOTIVO
-- Dois deltas discordam entre si, e ate hoje ninguem tinha percebido porque
-- nada aplicava a pasta em ordem:
--
--   2026-08-13-indices-last-positions.sql   CRIA (vehicle_id, tenant_id)
--   2026-08-19-indices-que-o-push-desfazia  documenta que ele NAO deve ser
--                                           recriado, e explica por que
--
-- A explicacao de 19/08, na integra: "Nenhuma consulta do sistema filtra
-- `last_positions` por veiculo sem o tenant junto — o upsert do worker usa
-- (tenant_id, vehicle_id), que o UNIQUE ja cobre. Um indice a mais custa
-- escrita em toda atualizacao de posicao, que hoje sao 400 linhas a cada 2
-- minutos, para nao servir a consulta nenhuma."
--
-- Em producao ele nao existe: sumiu num `prisma db push` e a decisao foi
-- deixar assim. Mas num banco NOVO, aplicando os deltas em ordem, o de 13/08
-- o ressuscita — e a instalacao nova nasceria diferente da producao, pagando
-- escrita por um indice que a propria equipe decidiu nao ter.
--
-- Este arquivo faz a decisao de 19/08 valer tambem para quem instala do zero.
-- O delta de 13/08 NAO foi editado: delta e historico, e reescrever um ja
-- aplicado faz dois bancos com o mesmo registro terem estruturas diferentes.
--
-- O par (tenant_id, updated_at), que a tela do mapa usa de verdade, continua.

DROP INDEX IF EXISTS idx_last_positions_vehicle_tenant;
