-- dialeto: ambos

-- Indices para last_positions
--
-- MOTIVO
-- A tabela nasceu apenas com PRIMARY KEY (id) e UNIQUE (device_id). As duas
-- consultas mais quentes do rastreamento filtram por colunas sem indice, e o
-- EXPLAIN confirmava varredura completa (type: ALL, possible_keys: NULL):
--
--   GET /tracking/positions       -> WHERE lp.tenant_id = ?  ORDER BY lp.updated_at DESC
--   GET /tracking/positions/:id   -> WHERE lp.vehicle_id = ? AND lp.tenant_id = ?
--
-- Como last_positions tem uma linha por rastreador ativo, o custo cresce
-- linearmente com a frota. A tela de mapa consulta isso em intervalo curto,
-- entao o scan e pago repetidamente.
--
-- Ambos os indices sao aditivos: nenhuma coluna, dado ou constraint e alterado.

-- Filtro por tenant + ordenacao por recencia (atende a listagem inteira)
CREATE INDEX IF NOT EXISTS idx_last_positions_tenant_updated
  ON last_positions (tenant_id, updated_at);

-- Busca pontual por veiculo dentro do tenant
CREATE INDEX IF NOT EXISTS idx_last_positions_vehicle_tenant
  ON last_positions (vehicle_id, tenant_id);
