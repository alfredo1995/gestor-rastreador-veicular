<?php

namespace Controllers;

use Core\Auth;
use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;
use Core\Validator;

class GeofenceController
{
    /**
     * GET /geofences - Lista cercas virtuais
     */
    public function index(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();
        $page = max(1, (int)$request->query('page', 1));
        $perPage = max(1, min(100, (int)$request->query('per_page', 15)));
        $offset = ($page - 1) * $perPage;
        $search = $request->query('search');

        $conditions = ["tenant_id = ?"];
        $bindings = [$tenantId];

        if ($search) {
            $conditions[] = "nome LIKE ?";
            $bindings[] = "%{$search}%";
        }

        $where = 'WHERE ' . implode(' AND ', $conditions);

        $stmt = $db->prepare("SELECT COUNT(*) FROM geofences {$where}");
        $stmt->execute($bindings);
        $total = (int)$stmt->fetchColumn();

        $stmt = $db->prepare(
            "SELECT * FROM geofences {$where} ORDER BY nome ASC LIMIT {$perPage} OFFSET {$offset}"
        );
        $stmt->execute($bindings);

        Response::paginated($stmt->fetchAll(), $total, $page, $perPage);
    }

    /**
     * POST /geofences - Criar cerca virtual
     */
    public function store(Request $request, Router $router): void
    {
        Validator::check($request->all(), [
            'nome'      => 'required|string|max:255',
            'tipo'      => 'required|string',
            'coordenadas' => 'required',
        ]);

        $db = Database::getInstance();
        $tenantId = Auth::tenantId();

        $coordenadas = $request->input('coordenadas');
        if (is_array($coordenadas)) {
            $coordenadas = json_encode($coordenadas);
        }

        $stmt = $db->prepare(
            "INSERT INTO geofences (tenant_id, nome, tipo, coordenadas, raio, cor, alerta_entrada, alerta_saida, velocidade_max, status, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ativo', NOW(), NOW())"
        );
        $stmt->execute([
            $tenantId,
            $request->input('nome'),
            $request->input('tipo'),
            $coordenadas,
            $request->input('raio'),
            $request->input('cor', '#FF0000'),
            $request->input('alerta_entrada', 1),
            $request->input('alerta_saida', 1),
            $request->input('velocidade_max'),
        ]);

        $id = $db->lastInsertId();
        $stmt = $db->prepare("SELECT * FROM geofences WHERE id = ?");
        $stmt->execute([$id]);

        Response::success($stmt->fetch(), 'Cerca virtual criada.', 201);
    }

    /**
     * GET /geofences/{id} - Detalhe da cerca
     */
    public function show(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();

        $stmt = $db->prepare("SELECT * FROM geofences WHERE id = ? AND tenant_id = ?");
        $stmt->execute([$id, $tenantId]);
        $geofence = $stmt->fetch();

        if (!$geofence) {
            Response::error('Cerca virtual nao encontrada.', 404);
        }

        // Veiculos vinculados
        $stmt = $db->prepare(
            "SELECT gv.vehicle_id, v.placa, v.modelo, c.nome as client_nome
             FROM geofence_vehicles gv
             LEFT JOIN vehicles v ON v.id = gv.vehicle_id
             LEFT JOIN clients c ON c.id = v.client_id
             WHERE gv.geofence_id = ?"
        );
        $stmt->execute([$id]);
        $geofence['vehicles'] = $stmt->fetchAll();

        if ($geofence['coordenadas']) {
            $decoded = json_decode($geofence['coordenadas'], true);
            if ($decoded) $geofence['coordenadas'] = $decoded;
        }

        Response::success($geofence);
    }

    /**
     * PUT /geofences/{id} - Atualizar cerca
     */
    public function update(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();

        $stmt = $db->prepare("SELECT id FROM geofences WHERE id = ? AND tenant_id = ?");
        $stmt->execute([$id, $tenantId]);
        if (!$stmt->fetch()) {
            Response::error('Cerca virtual nao encontrada.', 404);
        }

        $allowed = ['nome', 'tipo', 'coordenadas', 'raio', 'cor', 'alerta_entrada', 'alerta_saida', 'velocidade_max', 'status'];
        $data = $request->only($allowed);

        if (isset($data['coordenadas']) && is_array($data['coordenadas'])) {
            $data['coordenadas'] = json_encode($data['coordenadas']);
        }

        $sets = [];
        $bindings = [];
        foreach ($data as $key => $value) {
            $sets[] = "`{$key}` = ?";
            $bindings[] = $value;
        }
        $sets[] = "updated_at = NOW()";
        $bindings[] = $id;
        $bindings[] = $tenantId;

        $db->prepare("UPDATE geofences SET " . implode(', ', $sets) . " WHERE id = ? AND tenant_id = ?")->execute($bindings);

        $stmt = $db->prepare("SELECT * FROM geofences WHERE id = ?");
        $stmt->execute([$id]);
        Response::success($stmt->fetch(), 'Cerca virtual atualizada.');
    }

    /**
     * DELETE /geofences/{id} - Remover cerca
     */
    public function destroy(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();

        $stmt = $db->prepare("SELECT id FROM geofences WHERE id = ? AND tenant_id = ?");
        $stmt->execute([$id, $tenantId]);
        if (!$stmt->fetch()) {
            Response::error('Cerca virtual nao encontrada.', 404);
        }

        $db->prepare("DELETE FROM geofence_vehicles WHERE geofence_id = ?")->execute([$id]);
        $db->prepare("DELETE FROM geofences WHERE id = ? AND tenant_id = ?")->execute([$id, $tenantId]);

        Response::success(null, 'Cerca virtual removida.');
    }

    /**
     * POST /geofences/{id}/vehicles - Vincular veiculos a cerca
     */
    public function addVehicles(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();

        $stmt = $db->prepare("SELECT id FROM geofences WHERE id = ? AND tenant_id = ?");
        $stmt->execute([$id, $tenantId]);
        if (!$stmt->fetch()) {
            Response::error('Cerca virtual nao encontrada.', 404);
        }

        $vehicleIds = $request->input('vehicle_ids', []);
        if (!is_array($vehicleIds) || empty($vehicleIds)) {
            Response::error('Informe vehicle_ids (array).', 422);
        }

        $added = 0;
        foreach ($vehicleIds as $vehicleId) {
            // Verifica se veiculo pertence ao tenant
            $stmt = $db->prepare("SELECT id FROM vehicles WHERE id = ? AND tenant_id = ?");
            $stmt->execute([$vehicleId, $tenantId]);
            if (!$stmt->fetch()) continue;

            // Evita duplicata
            $stmt = $db->prepare("SELECT id FROM geofence_vehicles WHERE geofence_id = ? AND vehicle_id = ?");
            $stmt->execute([$id, $vehicleId]);
            if ($stmt->fetch()) continue;

            $db->prepare(
                "INSERT INTO geofence_vehicles (geofence_id, vehicle_id, created_at) VALUES (?, ?, NOW())"
            )->execute([$id, $vehicleId]);
            $added++;
        }

        Response::success(['added' => $added], "{$added} veiculo(s) vinculado(s) a cerca.");
    }

    /**
     * DELETE /geofences/{id}/vehicles - Desvincular veiculos
     */
    public function removeVehicles(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();

        $stmt = $db->prepare("SELECT id FROM geofences WHERE id = ? AND tenant_id = ?");
        $stmt->execute([$id, $tenantId]);
        if (!$stmt->fetch()) {
            Response::error('Cerca virtual nao encontrada.', 404);
        }

        $vehicleIds = $request->input('vehicle_ids', []);
        if (!is_array($vehicleIds) || empty($vehicleIds)) {
            Response::error('Informe vehicle_ids (array).', 422);
        }

        $placeholders = implode(',', array_fill(0, count($vehicleIds), '?'));
        $bindings = array_merge([$id], $vehicleIds);

        $db->prepare("DELETE FROM geofence_vehicles WHERE geofence_id = ? AND vehicle_id IN ({$placeholders})")
            ->execute($bindings);

        Response::success(null, 'Veiculo(s) desvinculado(s).');
    }
}
