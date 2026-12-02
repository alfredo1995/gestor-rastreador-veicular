<?php

namespace Controllers;

use Core\Auth;
use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;
use Core\Validator;

class VehicleAssemblyController
{
    /**
     * Lista todas as montagens (device_assignments ativos)
     */
    public function index(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();
        $page = max(1, (int)$request->query('page', 1));
        $perPage = max(1, min(100, (int)$request->query('per_page', 15)));
        $search = $request->query('search');
        $status = $request->query('status');

        $conditions = ["da.tenant_id = ?"];
        $bindings = [$tenantId];

        if ($search) {
            $conditions[] = "(v.placa LIKE ? OR v.modelo LIKE ? OR d.imei LIKE ? OR ch.numero LIKE ? OR c.nome LIKE ?)";
            $bindings[] = "%{$search}%";
            $bindings[] = "%{$search}%";
            $bindings[] = "%{$search}%";
            $bindings[] = "%{$search}%";
            $bindings[] = "%{$search}%";
        }
        if ($status) {
            $conditions[] = "da.status = ?";
            $bindings[] = $status;
        }

        $where = 'WHERE ' . implode(' AND ', $conditions);

        $stmt = $db->prepare("SELECT COUNT(*) FROM device_assignments da
            LEFT JOIN vehicles v ON v.id = da.vehicle_id
            LEFT JOIN devices d ON d.id = da.device_id
            LEFT JOIN chips ch ON ch.id = da.chip_id
            LEFT JOIN clients c ON c.id = v.client_id
            {$where}");
        $stmt->execute($bindings);
        $total = (int)$stmt->fetchColumn();

        $offset = ($page - 1) * $perPage;
        $stmt = $db->prepare(
            "SELECT da.id, da.device_id, da.vehicle_id, da.chip_id,
                    da.data_instalacao, da.data_remocao, da.status,
                    v.placa, v.marca, v.modelo as veiculo_modelo, v.cor, v.ano,
                    d.imei, d.modelo as device_modelo, d.fabricante,
                    ch.iccid, ch.numero as chip_numero, ch.operadora,
                    c.nome as client_nome, c.id as client_id
             FROM device_assignments da
             LEFT JOIN vehicles v ON v.id = da.vehicle_id
             LEFT JOIN devices d ON d.id = da.device_id
             LEFT JOIN chips ch ON ch.id = da.chip_id
             LEFT JOIN clients c ON c.id = v.client_id
             {$where}
             ORDER BY da.created_at DESC
             LIMIT {$perPage} OFFSET {$offset}"
        );
        $stmt->execute($bindings);

        Response::paginated($stmt->fetchAll(), $total, $page, $perPage);
    }

    /**
     * Retorna veiculos, dispositivos e chips disponiveis (nao vinculados)
     */
    public function available(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();

        // Veiculos sem assignment ativo
        $stmt = $db->prepare(
            "SELECT v.id, v.placa, v.marca, v.modelo, v.cor, v.ano, c.nome as client_nome
             FROM vehicles v
             LEFT JOIN clients c ON c.id = v.client_id
             WHERE v.tenant_id = ? AND v.status = 'ativo'
               AND v.id NOT IN (
                   SELECT vehicle_id FROM device_assignments
                   WHERE tenant_id = ? AND status = 'ativo'
               )
             ORDER BY v.placa ASC"
        );
        $stmt->execute([$tenantId, $tenantId]);
        $vehicles = $stmt->fetchAll();

        // Dispositivos sem assignment ativo (em estoque)
        $stmt = $db->prepare(
            "SELECT d.id, d.imei, d.modelo, d.fabricante
             FROM devices d
             WHERE d.tenant_id = ? AND d.status IN ('estoque', 'ativo')
               AND d.id NOT IN (
                   SELECT device_id FROM device_assignments
                   WHERE tenant_id = ? AND status = 'ativo'
               )
             ORDER BY d.imei ASC"
        );
        $stmt->execute([$tenantId, $tenantId]);
        $devices = $stmt->fetchAll();

        // Chips sem assignment ativo
        $stmt = $db->prepare(
            "SELECT ch.id, ch.iccid, ch.numero, ch.operadora
             FROM chips ch
             WHERE ch.tenant_id = ? AND ch.status = 'disponivel'
               AND ch.id NOT IN (
                   SELECT chip_id FROM device_assignments
                   WHERE tenant_id = ? AND status = 'ativo' AND chip_id IS NOT NULL
               )
             ORDER BY ch.numero ASC"
        );
        $stmt->execute([$tenantId, $tenantId]);
        $chips = $stmt->fetchAll();

        Response::success([
            'vehicles' => $vehicles,
            'devices'  => $devices,
            'chips'    => $chips,
        ]);
    }

    /**
     * Cria uma montagem (vincula veiculo + dispositivo + chip)
     */
    public function store(Request $request, Router $router): void
    {
        Validator::check($request->all(), [
            'vehicle_id'      => 'required|integer|exists:vehicles,id',
            'device_id'       => 'required|integer|exists:devices,id',
            'chip_id'         => 'nullable|integer',
            'data_instalacao' => 'required|date',
        ]);

        $tenantId = Auth::tenantId();
        $db = Database::getInstance();
        $vehicleId = (int)$request->input('vehicle_id');
        $deviceId = (int)$request->input('device_id');
        $chipId = $request->input('chip_id') ? (int)$request->input('chip_id') : null;

        // Verifica se veiculo ja tem montagem ativa
        $stmt = $db->prepare(
            "SELECT id FROM device_assignments WHERE vehicle_id = ? AND tenant_id = ? AND status = 'ativo'"
        );
        $stmt->execute([$vehicleId, $tenantId]);
        if ($stmt->fetch()) {
            Response::error('Este veiculo ja possui uma montagem ativa. Remova antes de criar outra.', 422);
            return;
        }

        // Verifica se dispositivo ja tem montagem ativa
        $stmt = $db->prepare(
            "SELECT id FROM device_assignments WHERE device_id = ? AND tenant_id = ? AND status = 'ativo'"
        );
        $stmt->execute([$deviceId, $tenantId]);
        if ($stmt->fetch()) {
            Response::error('Este dispositivo ja esta vinculado a outro veiculo. Remova antes.', 422);
            return;
        }

        // Verifica se chip ja tem montagem ativa
        if ($chipId) {
            $stmt = $db->prepare(
                "SELECT id FROM device_assignments WHERE chip_id = ? AND tenant_id = ? AND status = 'ativo'"
            );
            $stmt->execute([$chipId, $tenantId]);
            if ($stmt->fetch()) {
                Response::error('Este chip ja esta vinculado a outro dispositivo. Remova antes.', 422);
                return;
            }
        }

        // Cria assignment
        $stmt = $db->prepare(
            "INSERT INTO device_assignments (tenant_id, device_id, vehicle_id, chip_id, data_instalacao, status, created_at)
             VALUES (?, ?, ?, ?, ?, 'ativo', NOW())"
        );
        $stmt->execute([$tenantId, $deviceId, $vehicleId, $chipId, $request->input('data_instalacao')]);
        $id = (int)$db->lastInsertId();

        // Atualiza status do device -> instalado
        $db->prepare("UPDATE devices SET status = 'instalado', updated_at = NOW() WHERE id = ? AND tenant_id = ?")
            ->execute([$deviceId, $tenantId]);

        // Atualiza status do chip -> em_uso
        if ($chipId) {
            $db->prepare("UPDATE chips SET status = 'em_uso', updated_at = NOW() WHERE id = ? AND tenant_id = ?")
                ->execute([$chipId, $tenantId]);
        }

        // Retorna montagem completa
        $stmt = $db->prepare(
            "SELECT da.*, v.placa, v.marca, v.modelo as veiculo_modelo,
                    d.imei, d.modelo as device_modelo, d.fabricante,
                    ch.iccid, ch.numero as chip_numero, ch.operadora,
                    c.nome as client_nome
             FROM device_assignments da
             LEFT JOIN vehicles v ON v.id = da.vehicle_id
             LEFT JOIN devices d ON d.id = da.device_id
             LEFT JOIN chips ch ON ch.id = da.chip_id
             LEFT JOIN clients c ON c.id = v.client_id
             WHERE da.id = ?"
        );
        $stmt->execute([$id]);

        Response::success($stmt->fetch(), 'Montagem criada com sucesso.', 201);
    }

    /**
     * Remove uma montagem (desvincula)
     */
    public function destroy(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();

        $stmt = $db->prepare("SELECT * FROM device_assignments WHERE id = ? AND tenant_id = ?");
        $stmt->execute([$id, $tenantId]);
        $assignment = $stmt->fetch();

        if (!$assignment) {
            Response::error('Montagem nao encontrada.', 404);
            return;
        }

        // Remove assignment
        $db->prepare(
            "UPDATE device_assignments SET status = 'removido', data_remocao = NOW(), updated_at = NOW()
             WHERE id = ? AND tenant_id = ?"
        )->execute([$id, $tenantId]);

        // Volta device pra estoque
        $db->prepare("UPDATE devices SET status = 'estoque', updated_at = NOW() WHERE id = ? AND tenant_id = ?")
            ->execute([$assignment['device_id'], $tenantId]);

        // Volta chip pra disponivel
        if ($assignment['chip_id']) {
            $db->prepare("UPDATE chips SET status = 'disponivel', updated_at = NOW() WHERE id = ? AND tenant_id = ?")
                ->execute([$assignment['chip_id'], $tenantId]);
        }

        Response::success(null, 'Montagem removida com sucesso.');
    }
}
