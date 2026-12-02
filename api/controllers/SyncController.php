<?php

namespace Controllers;

use Core\Auth;
use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;
use Services\HttpClient;
use Services\Tracking\TraccarClientFactory;

/**
 * SyncController - Sincroniza dados do tenant com a plataforma de rastreamento configurada.
 *
 * Funciona SOMENTE para tenants com modo_operacao='api'.
 * Toda comunicacao HTTP usa TraccarClientFactory (1 cliente unico por tenant).
 *
 * Endpoints:
 *   GET  /sync/status   - Verifica modo, conexao e contagem
 *   POST /sync/execute  - Sincroniza groups, devices, positions
 *   POST /sync/test     - Testa conexao com a plataforma
 */
class SyncController
{
    /**
     * Retorna status da configuracao e ultima sincronizacao
     */
    public function status(Request $request, Router $router): void
    {
        $tenant = $this->getTenantConfig();

        if (($tenant['modo_operacao'] ?? '') !== 'api') {
            Response::success([
                'modo'      => 'manual',
                'message'   => 'Esta empresa opera em modo manual. Sincronizacao desabilitada.',
                'connected' => false,
            ]);
            return;
        }

        $db = Database::getInstance();
        $tenantId = (int)Auth::tenantId();

        $traccar = TraccarClientFactory::forTenant($tenantId);

        Response::success([
            'modo'           => 'api',
            'plataforma'     => $tenant['api_plataforma'] ?? null,
            'url'            => $tenant['api_url'] ?? null,
            'porta'          => $tenant['api_porta'] ?? null,
            'ultima_sync'    => $tenant['ultima_sync'] ?? null,
            'connected'      => $traccar !== null,
            'counts'         => [
                'vehicles' => $this->countTable($db, 'vehicles', $tenantId),
                'clients'  => $this->countTable($db, 'clients', $tenantId),
                'devices'  => $this->countTable($db, 'devices', $tenantId),
            ],
        ]);
    }

    /**
     * Testa conexao com a plataforma via Factory.
     */
    public function test(Request $request, Router $router): void
    {
        $tenant = $this->getTenantConfig();

        if (($tenant['modo_operacao'] ?? '') !== 'api') {
            Response::error('Empresa configurada em modo manual.', 422);
            return;
        }

        $traccar = TraccarClientFactory::forTenant((int)Auth::tenantId());
        if (!$traccar) {
            Response::success([
                'connected' => false,
                'message'   => 'Falha ao montar cliente Traccar (config incompleta).',
            ]);
            return;
        }

        $result = $traccar->getAllDevices();
        $count = ($result['success'] && is_array($result['data'])) ? count($result['data']) : 0;

        Response::success([
            'connected' => $result['success'],
            'message'   => $result['success']
                ? "Conectado! {$count} dispositivos encontrados na plataforma."
                : 'Falha na conexao: HTTP ' . ($result['http_code'] ?? '?'),
            'devices_count' => $count,
        ]);
    }

    /**
     * Executa sincronizacao completa: groups->clients, devices->vehicles+devices, positions->last_positions.
     *
     * Cada etapa roda em transacao independente: se devices falhar, groups ja
     * persistido nao reverte. UX melhor que single-transaction quando o
     * volume e alto.
     */
    public function execute(Request $request, Router $router): void
    {
        $tenant = $this->getTenantConfig();

        if (($tenant['modo_operacao'] ?? '') !== 'api') {
            Response::error('Empresa configurada em modo manual.', 422);
            return;
        }

        $traccar = TraccarClientFactory::forTenant((int)Auth::tenantId());
        if (!$traccar) {
            Response::error('Cliente Traccar nao configurado para este tenant.', 422);
            return;
        }

        $db = Database::getInstance();
        $tenantId = (int)Auth::tenantId();
        $results = [];

        // 1. Sync Groups -> Clients (transacao isolada)
        $groupsResult = $traccar->getGroups();
        if ($groupsResult['success'] && is_array($groupsResult['data'])) {
            $synced = 0;
            $created = 0;
            $db->beginTransaction();
            try {
                foreach ($groupsResult['data'] as $group) {
                    $group = (array)$group;
                    $name = $group['name'] ?? 'Sem nome';
                    $extId = (int)($group['id'] ?? 0);

                    $stmt = $db->prepare("SELECT id FROM clients WHERE tenant_id = ? AND id_externo = ?");
                    $stmt->execute([$tenantId, $extId]);
                    $existing = $stmt->fetch();

                    if ($existing) {
                        $db->prepare("UPDATE clients SET nome = ?, updated_at = NOW() WHERE id = ?")
                            ->execute([$name, $existing['id']]);
                        $synced++;
                    } else {
                        $db->prepare(
                            "INSERT INTO clients (tenant_id, nome, id_externo, status, created_at, updated_at)
                             VALUES (?, ?, ?, 'ativo', NOW(), NOW())"
                        )->execute([$tenantId, $name, $extId]);
                        $created++;
                    }
                }
                $db->commit();
                $results['groups'] = [
                    'total' => count($groupsResult['data']),
                    'created' => $created,
                    'updated' => $synced,
                    'label' => 'Clientes (Groups)',
                ];
            } catch (\Throwable $e) {
                $db->rollBack();
                $results['groups'] = ['status' => 'error', 'message' => $e->getMessage()];
            }
        }

        // 2. Sync Devices -> Vehicles + Devices (transacao isolada)
        $devicesResult = $traccar->getAllDevices();
        if ($devicesResult['success'] && is_array($devicesResult['data'])) {
            $synced = 0;
            $created = 0;
            $db->beginTransaction();
            try {
                foreach ($devicesResult['data'] as $device) {
                    $device = (array)$device;
                    $uniqueId = $device['uniqueId'] ?? '';
                    $name = $device['name'] ?? $uniqueId;
                    $extId = (int)($device['id'] ?? 0);
                    $groupId = $device['groupId'] ?? null;
                    $phone = $device['phone'] ?? null;
                    $model = $device['model'] ?? null;
                    $contact = $device['contact'] ?? null;
                    $deviceStatus = !empty($device['disabled']) ? 'inativo' : 'ativo';

                    // Encontra client_id pelo group
                    $clientId = null;
                    if ($groupId) {
                        $stmt = $db->prepare("SELECT id FROM clients WHERE tenant_id = ? AND id_externo = ?");
                        $stmt->execute([$tenantId, $groupId]);
                        $cl = $stmt->fetch();
                        if ($cl) $clientId = $cl['id'];
                    }

                    // Veiculo: existente?
                    $stmt = $db->prepare("SELECT id FROM vehicles WHERE tenant_id = ? AND id_traccar = ?");
                    $stmt->execute([$tenantId, $extId]);
                    $existingVehicle = $stmt->fetch();

                    if ($existingVehicle) {
                        $db->prepare(
                            "UPDATE vehicles SET placa = ?, modelo = ?, tipo = ?, client_id = ?, status = ?, updated_at = NOW()
                             WHERE id = ?"
                        )->execute([$uniqueId, $name, $model, $clientId, $deviceStatus, $existingVehicle['id']]);
                        $synced++;
                    } else {
                        $db->prepare(
                            "INSERT INTO vehicles (tenant_id, placa, modelo, tipo, client_id, id_traccar, status, created_at, updated_at)
                             VALUES (?, ?, ?, ?, ?, ?, ?, NOW(), NOW())"
                        )->execute([$tenantId, $uniqueId, $name, $model, $clientId, $extId, $deviceStatus]);
                        $created++;
                    }

                    // Sync dispositivo (tracker hardware)
                    if ($uniqueId) {
                        $stmt = $db->prepare("SELECT id FROM devices WHERE tenant_id = ? AND imei = ?");
                        $stmt->execute([$tenantId, $uniqueId]);
                        if (!$stmt->fetch()) {
                            $db->prepare(
                                "INSERT INTO devices (tenant_id, imei, modelo, fabricante, status, created_at, updated_at)
                                 VALUES (?, ?, ?, ?, 'instalado', NOW(), NOW())"
                            )->execute([$tenantId, $uniqueId, $model ?? $name, $contact]);
                        }
                    }
                }
                $db->commit();
                $results['devices'] = [
                    'total' => count($devicesResult['data']),
                    'created' => $created,
                    'updated' => $synced,
                    'label' => 'Veiculos/Dispositivos',
                ];
            } catch (\Throwable $e) {
                $db->rollBack();
                $results['devices'] = ['status' => 'error', 'message' => $e->getMessage()];
            }
        }

        // 3. Sync Positions -> last_positions (transacao isolada)
        $posResult = $traccar->getPositions();
        if ($posResult['success'] && is_array($posResult['data'])) {
            $posCount = 0;
            $db->beginTransaction();
            try {
                foreach ($posResult['data'] as $pos) {
                    $pos = (array)$pos;
                    $deviceExtId = $pos['deviceId'] ?? null;
                    if (!$deviceExtId) continue;

                    $stmt = $db->prepare("SELECT id FROM vehicles WHERE tenant_id = ? AND id_traccar = ?");
                    $stmt->execute([$tenantId, $deviceExtId]);
                    $vehicle = $stmt->fetch();
                    if (!$vehicle) continue;

                    $lat = $pos['latitude'] ?? 0;
                    $lng = $pos['longitude'] ?? 0;
                    $speed = isset($pos['speed']) ? round((float)$pos['speed'] * 1.852) : 0;
                    $course = $pos['course'] ?? null;
                    $address = $pos['address'] ?? null;
                    // Normaliza deviceTime para UTC ISO8601 (spec Traccar); fallback now()
                    $deviceTime = !empty($pos['deviceTime'])
                        ? HttpClient::utcIso8601($pos['deviceTime'])
                        : HttpClient::utcIso8601();

                    $stmt = $db->prepare("SELECT id FROM last_positions WHERE tenant_id = ? AND vehicle_id = ?");
                    $stmt->execute([$tenantId, $vehicle['id']]);
                    $existingPos = $stmt->fetch();

                    if ($existingPos) {
                        $db->prepare(
                            "UPDATE last_positions SET latitude = ?, longitude = ?, velocidade = ?, curso = ?,
                             endereco = ?, data_hora = ?, updated_at = NOW() WHERE id = ?"
                        )->execute([$lat, $lng, $speed, $course, $address, $deviceTime, $existingPos['id']]);
                    } else {
                        $db->prepare(
                            "INSERT INTO last_positions (tenant_id, vehicle_id, latitude, longitude, velocidade, curso, endereco, data_hora, created_at, updated_at)
                             VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())"
                        )->execute([$tenantId, $vehicle['id'], $lat, $lng, $speed, $course, $address, $deviceTime]);
                    }
                    $posCount++;
                }
                $db->commit();
                $results['positions'] = [
                    'total' => count($posResult['data']),
                    'synced' => $posCount,
                    'label' => 'Posicoes',
                ];
            } catch (\Throwable $e) {
                $db->rollBack();
                $results['positions'] = ['status' => 'error', 'message' => $e->getMessage()];
            }
        }

        // Atualiza ultima_sync (fora de transacao)
        $db->prepare("UPDATE tenants SET ultima_sync = NOW(), updated_at = NOW() WHERE id = ?")
            ->execute([$tenantId]);

        Response::success([
            'message'   => 'Sincronizacao concluida.',
            'results'   => $results,
            'synced_at' => date('Y-m-d H:i:s'),
        ]);
    }

    // =====================================================================
    // HELPERS
    // =====================================================================

    private function getTenantConfig(): array
    {
        $db = Database::getInstance();
        $tenantId = Auth::tenantId();
        $stmt = $db->prepare("SELECT * FROM tenants WHERE id = ?");
        $stmt->execute([$tenantId]);
        $tenant = $stmt->fetch();
        if (!$tenant) {
            Response::error('Tenant nao encontrado.', 404);
            exit;
        }
        return $tenant;
    }

    private function countTable(\PDO $db, string $table, int $tenantId): int
    {
        try {
            $stmt = $db->prepare("SELECT COUNT(*) FROM `{$table}` WHERE tenant_id = ?");
            $stmt->execute([$tenantId]);
            return (int)$stmt->fetchColumn();
        } catch (\PDOException $e) {
            return 0;
        }
    }
}
