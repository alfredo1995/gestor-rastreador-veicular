<?php

namespace Controllers;

use Core\Auth;
use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;

class TrackingController
{
    /**
     * Retorna 1 TraccarService unico por tenant (cached no Factory).
     * Fontes de config: tenants.api_* -> tenant_integrations -> tracking_accounts.
     */
    private function getService(): ?\Services\Tracking\TraccarService
    {
        return \Services\Tracking\TraccarClientFactory::forTenant(Auth::tenantId());
    }

    /**
     * GET /tracking/status - Status da integracao
     */
    public function status(Request $request, Router $router): void
    {
        $service = $this->getService();
        Response::success([
            'connected' => $service !== null,
            'message'   => $service ? 'Integracao Traccar configurada.' : 'Traccar nao configurado.',
        ]);
    }

    /**
     * GET /tracking/positions - Posicoes em tempo real
     */
    public function positions(Request $request, Router $router): void
    {
        $db = Database::getInstance();
        $tenantId = Auth::tenantId();

        // Busca last_positions com dados do veiculo
        $stmt = $db->prepare(
            "SELECT lp.*, v.placa, v.modelo as veiculo_modelo, c.nome as client_nome
             FROM last_positions lp
             LEFT JOIN vehicles v ON v.id = lp.vehicle_id
             LEFT JOIN clients c ON c.id = v.client_id
             WHERE lp.tenant_id = ?
             ORDER BY lp.updated_at DESC"
        );
        $stmt->execute([$tenantId]);

        Response::success($stmt->fetchAll());
    }

    /**
     * GET /tracking/positions/{vehicleId} - Posicao de um veiculo
     */
    public function vehiclePosition(Request $request, Router $router): void
    {
        $vehicleId = (int)$router->getParam('id');
        $db = Database::getInstance();
        $tenantId = Auth::tenantId();

        $stmt = $db->prepare(
            "SELECT lp.*, v.placa, v.modelo as veiculo_modelo
             FROM last_positions lp
             LEFT JOIN vehicles v ON v.id = lp.vehicle_id
             WHERE lp.vehicle_id = ? AND lp.tenant_id = ?
             LIMIT 1"
        );
        $stmt->execute([$vehicleId, $tenantId]);
        $position = $stmt->fetch();

        if (!$position) {
            Response::error('Posicao nao encontrada para este veiculo.', 404);
        }

        Response::success($position);
    }

    /**
     * GET /tracking/events - Eventos de rastreamento
     */
    public function events(Request $request, Router $router): void
    {
        $db = Database::getInstance();
        $tenantId = Auth::tenantId();
        $page = max(1, (int)$request->query('page', 1));
        $perPage = 20;
        $offset = ($page - 1) * $perPage;
        $vehicleId = $request->query('vehicle_id');

        $conditions = ["te.tenant_id = ?"];
        $bindings = [$tenantId];

        if ($vehicleId) {
            $conditions[] = "te.vehicle_id = ?";
            $bindings[] = $vehicleId;
        }

        $where = 'WHERE ' . implode(' AND ', $conditions);

        $stmt = $db->prepare("SELECT COUNT(*) FROM tracking_events te {$where}");
        $stmt->execute($bindings);
        $total = (int)$stmt->fetchColumn();

        $stmt = $db->prepare(
            "SELECT te.*, v.placa
             FROM tracking_events te
             LEFT JOIN vehicles v ON v.id = te.vehicle_id
             {$where}
             ORDER BY te.created_at DESC
             LIMIT {$perPage} OFFSET {$offset}"
        );
        $stmt->execute($bindings);

        Response::paginated($stmt->fetchAll(), $total, $page, $perPage);
    }

    /**
     * POST /tracking/command - Enviar comando (bloquear/desbloquear)
     */
    public function sendCommand(Request $request, Router $router): void
    {
        $service = $this->getService();
        if (!$service) {
            Response::error('Traccar nao configurado.', 422);
        }

        $vehicleId = (int)$request->input('vehicle_id');
        $command = $request->input('command', 'engineStop');

        $db = Database::getInstance();
        $tenantId = Auth::tenantId();

        // Busca tracking_device_id
        $stmt = $db->prepare(
            "SELECT td.platform_device_id
             FROM tracking_devices td
             WHERE td.vehicle_id = ? AND td.tenant_id = ?
             LIMIT 1"
        );
        $stmt->execute([$vehicleId, $tenantId]);
        $td = $stmt->fetch();

        if (!$td) {
            Response::error('Veiculo nao vinculado a plataforma de rastreamento.', 422);
        }

        // Envia comando
        $result = $service->sendCommand($td['platform_device_id'], $command);

        // Registra no banco
        $stmt = $db->prepare(
            "INSERT INTO tracking_commands (tenant_id, vehicle_id, comando, parametros, status, created_at)
             VALUES (?, ?, ?, ?, 'enviado', NOW())"
        );
        $stmt->execute([$tenantId, $vehicleId, $command, json_encode($result)]);

        Response::success($result, 'Comando enviado.');
    }

    /**
     * GET /tracking/history/{vehicleId} - Historico de posicoes (rota/playback)
     * Params: data_de, data_ate (obrigatorios, formato Y-m-d ou Y-m-d H:i:s)
     */
    public function history(Request $request, Router $router): void
    {
        $vehicleId = (int)$router->getParam('id');
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();

        $dataDe = $request->query('data_de');
        $dataAte = $request->query('data_ate');

        if (!$dataDe || !$dataAte) {
            Response::error('Informe data_de e data_ate.', 422);
        }

        // Valida que veiculo pertence ao tenant
        $stmt = $db->prepare("SELECT id, placa FROM vehicles WHERE id = ? AND tenant_id = ?");
        $stmt->execute([$vehicleId, $tenantId]);
        $vehicle = $stmt->fetch();

        if (!$vehicle) {
            Response::error('Veiculo nao encontrado.', 404);
        }

        // Limita a 24h por consulta para evitar queries pesadas
        $diffHours = (strtotime($dataAte) - strtotime($dataDe)) / 3600;
        if ($diffHours > 72) {
            Response::error('Periodo maximo: 72 horas por consulta.', 422);
        }

        // Busca posicoes no periodo
        $stmt = $db->prepare(
            "SELECT latitude, longitude, velocidade, ignicao, curso, altitude, endereco, data_hora
             FROM position_history
             WHERE tenant_id = ? AND vehicle_id = ? AND data_hora BETWEEN ? AND ?
             ORDER BY data_hora ASC"
        );
        $stmt->execute([$tenantId, $vehicleId, $dataDe, $dataAte]);
        $positions = $stmt->fetchAll();

        // Calcula resumo
        $totalKm = 0;
        $maxSpeed = 0;
        $prevLat = null;
        $prevLng = null;

        foreach ($positions as $p) {
            $speed = (int)$p['velocidade'];
            if ($speed > $maxSpeed) $maxSpeed = $speed;

            if ($prevLat !== null) {
                $totalKm += $this->haversine($prevLat, $prevLng, (float)$p['latitude'], (float)$p['longitude']);
            }
            $prevLat = (float)$p['latitude'];
            $prevLng = (float)$p['longitude'];
        }

        Response::success([
            'vehicle_id' => $vehicleId,
            'placa'      => $vehicle['placa'],
            'data_de'    => $dataDe,
            'data_ate'   => $dataAte,
            'total_pontos' => count($positions),
            'distancia_km' => round($totalKm, 2),
            'velocidade_max' => $maxSpeed,
            'positions'  => $positions,
        ]);
    }

    /**
     * Calcula distancia entre dois pontos (Haversine formula) em km
     */
    private function haversine(float $lat1, float $lng1, float $lat2, float $lng2): float
    {
        $r = 6371; // raio terra km
        $dLat = deg2rad($lat2 - $lat1);
        $dLng = deg2rad($lng2 - $lng1);
        $a = sin($dLat / 2) * sin($dLat / 2)
            + cos(deg2rad($lat1)) * cos(deg2rad($lat2)) * sin($dLng / 2) * sin($dLng / 2);
        $c = 2 * atan2(sqrt($a), sqrt(1 - $a));
        return $r * $c;
    }
}
