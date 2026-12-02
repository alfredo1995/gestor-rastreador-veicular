<?php

namespace Controllers;

use Core\Auth;
use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;
use Core\Validator;

class DeviceModelController
{
    public function index(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();

        $stmt = $db->prepare(
            "SELECT dm.*, (SELECT COUNT(*) FROM devices d WHERE d.device_model_id = dm.id AND d.tenant_id = ?) as devices_count
             FROM device_models dm
             WHERE dm.tenant_id = ? OR dm.tenant_id IS NULL
             ORDER BY dm.nome ASC"
        );
        $stmt->execute([$tenantId, $tenantId]);
        Response::success($stmt->fetchAll());
    }

    public function store(Request $request, Router $router): void
    {
        Validator::check($request->all(), [
            'nome'       => 'required|string|max:100',
            'fabricante' => 'nullable|string|max:100',
            'tipo'       => 'nullable|string|max:50',
            'protocolo'  => 'nullable|string|max:50',
            'portas'     => 'nullable|string|max:50',
            'observacao' => 'nullable|string',
        ]);

        $db = Database::getInstance();
        $stmt = $db->prepare(
            "INSERT INTO device_models (tenant_id, nome, fabricante, tipo, protocolo, portas, observacao, status, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())"
        );
        $stmt->execute([
            Auth::tenantId(),
            $request->input('nome'),
            $request->input('fabricante'),
            $request->input('tipo'),
            $request->input('protocolo'),
            $request->input('portas'),
            $request->input('observacao'),
            $request->input('status', 'ativo'),
        ]);

        $id = (int)$db->lastInsertId();
        $stmt = $db->prepare("SELECT * FROM device_models WHERE id = ?");
        $stmt->execute([$id]);
        Response::success($stmt->fetch(), 'Modelo cadastrado.', 201);
    }

    public function show(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $db = Database::getInstance();
        $stmt = $db->prepare("SELECT * FROM device_models WHERE id = ?");
        $stmt->execute([$id]);
        $model = $stmt->fetch();
        if (!$model) Response::error('Modelo nao encontrado.', 404);
        Response::success($model);
    }

    public function update(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $db = Database::getInstance();

        $data = $request->only(['nome', 'fabricante', 'tipo', 'protocolo', 'portas', 'observacao', 'status']);
        $sets = [];
        $bindings = [];
        foreach ($data as $col => $val) {
            $sets[] = "{$col} = ?";
            $bindings[] = $val;
        }
        $sets[] = "updated_at = NOW()";
        $bindings[] = $id;

        $db->prepare("UPDATE device_models SET " . implode(', ', $sets) . " WHERE id = ?")->execute($bindings);

        $stmt = $db->prepare("SELECT * FROM device_models WHERE id = ?");
        $stmt->execute([$id]);
        Response::success($stmt->fetch(), 'Modelo atualizado.');
    }

    public function destroy(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $db = Database::getInstance();

        $stmt = $db->prepare("SELECT COUNT(*) FROM devices WHERE device_model_id = ?");
        $stmt->execute([$id]);
        if ((int)$stmt->fetchColumn() > 0) {
            Response::error('Modelo em uso por dispositivos. Remova os vinculos primeiro.', 422);
        }

        $db->prepare("DELETE FROM device_models WHERE id = ?")->execute([$id]);
        Response::success(null, 'Modelo removido.');
    }
}
