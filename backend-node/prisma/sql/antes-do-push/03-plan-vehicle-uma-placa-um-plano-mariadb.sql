-- dialeto: mysql

-- UMA PLACA, UM PLANO — versao MariaDB de 03-plan-vehicle-uma-placa-um-plano.sql
--
-- Separado em 17/09/2026, quando o arquivo original (que era `dialeto: ambos`)
-- ganhou no PostgreSQL a guarda de tabela inexistente — ver o motivo la. O
-- MariaDB nao tem bloco `DO`, entao aqui fica o comando de antes, sem mudanca.
--
-- LIMITE CONHECIDO: numa instalacao NOVA em MariaDB este comando ainda falha,
-- porque a tabela nao existe antes do push. O MariaDB e o plano de volta de um
-- banco ja populado, e o CI nao roda nele desde 19/08/2026; instalar do zero
-- em MariaDB nao e caminho suportado hoje.

CREATE UNIQUE INDEX IF NOT EXISTS uq_plan_vehicle_placa ON plan_vehicle (tenant_id, vehicle_id);
