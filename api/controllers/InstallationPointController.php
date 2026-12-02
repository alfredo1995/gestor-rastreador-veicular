<?php

namespace Controllers;

use Core\Auth;
use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;
use Core\Validator;

class InstallationPointController
{
    public function index(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();

        $page = max(1, (int)$request->query('page', 1));
        $perPage = max(1, min(100, (int)$request->query('per_page', 15)));
        $search = $request->query('search');
        $status = $request->query('status');

        $conditions = ["tenant_id = ?"];
        $bindings = [$tenantId];

        if ($search) {
            $conditions[] = "(nome LIKE ? OR responsavel LIKE ? OR cidade LIKE ?)";
            $bindings[] = "%{$search}%";
            $bindings[] = "%{$search}%";
            $bindings[] = "%{$search}%";
        }
        if ($status) {
            $conditions[] = "status = ?";
            $bindings[] = $status;
        }

        $where = 'WHERE ' . implode(' AND ', $conditions);

        $stmt = $db->prepare("SELECT COUNT(*) FROM installation_points {$where}");
        $stmt->execute($bindings);
        $total = (int)$stmt->fetchColumn();

        $offset = ($page - 1) * $perPage;
        $stmt = $db->prepare(
            "SELECT * FROM installation_points {$where} ORDER BY nome ASC LIMIT {$perPage} OFFSET {$offset}"
        );
        $stmt->execute($bindings);

        Response::paginated($stmt->fetchAll(), $total, $page, $perPage);
    }

    public function store(Request $request, Router $router): void
    {
        Validator::check($request->all(), [
            'nome'                => 'required|string|max:255',
            'responsavel'         => 'nullable|string|max:255',
            'endereco'            => 'nullable|string|max:255',
            'cidade'              => 'nullable|string|max:100',
            'estado'              => 'nullable|string|max:2',
            'telefone'            => 'nullable|string|max:20',
            'valor_por_instalacao' => 'nullable|numeric|min:0',
        ]);

        $data = $request->only(['nome', 'responsavel', 'endereco', 'cidade', 'estado', 'telefone', 'valor_por_instalacao']);
        $db = Database::getInstance();
        $cols = array_merge(['tenant_id', 'status'], array_keys($data));
        $vals = array_merge([Auth::tenantId(), 'ativo'], array_values($data));
        $placeholders = implode(', ', array_fill(0, count($vals), '?'));

        $stmt = $db->prepare("INSERT INTO installation_points (" . implode(', ', $cols) . ", created_at) VALUES ({$placeholders}, NOW())");
        $stmt->execute($vals);

        $id = (int)$db->lastInsertId();
        $stmt = $db->prepare("SELECT * FROM installation_points WHERE id = ?");
        $stmt->execute([$id]);

        Response::success($stmt->fetch(), 'Ponto de instalacao criado.', 201);
    }

    public function show(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $db = Database::getInstance();

        $stmt = $db->prepare("SELECT * FROM installation_points WHERE id = ? AND tenant_id = ?");
        $stmt->execute([$id, Auth::tenantId()]);
        $point = $stmt->fetch();

        if (!$point) {
            Response::error('Ponto de instalacao nao encontrado.', 404);
        }

        // OS vinculadas (por endereco ou instalador do ponto)
        $stmt = $db->prepare(
            "SELECT COUNT(*) as total_os,
                    SUM(CASE WHEN status = 'concluida' THEN 1 ELSE 0 END) as concluidas,
                    SUM(CASE WHEN status IN ('aberta','agendada','em_andamento') THEN 1 ELSE 0 END) as pendentes
             FROM service_orders WHERE tenant_id = ? AND endereco LIKE ?"
        );
        $stmt->execute([Auth::tenantId(), '%' . ($point['nome'] ?? '') . '%']);
        $point['os_stats'] = $stmt->fetch();

        Response::success($point);
    }

    public function update(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $db = Database::getInstance();

        $stmt = $db->prepare("SELECT id FROM installation_points WHERE id = ? AND tenant_id = ?");
        $stmt->execute([$id, Auth::tenantId()]);
        if (!$stmt->fetch()) {
            Response::error('Ponto de instalacao nao encontrado.', 404);
        }

        $data = $request->only(['nome', 'responsavel', 'endereco', 'cidade', 'estado', 'telefone', 'valor_por_instalacao', 'status']);
        $sets = [];
        $bindings = [];
        foreach ($data as $col => $val) {
            $sets[] = "{$col} = ?";
            $bindings[] = $val;
        }
        $sets[] = "updated_at = NOW()";
        $bindings[] = $id;
        $bindings[] = Auth::tenantId();

        $db->prepare("UPDATE installation_points SET " . implode(', ', $sets) . " WHERE id = ? AND tenant_id = ?")->execute($bindings);

        $stmt = $db->prepare("SELECT * FROM installation_points WHERE id = ?");
        $stmt->execute([$id]);
        Response::success($stmt->fetch(), 'Ponto atualizado.');
    }

    public function destroy(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $db = Database::getInstance();
        $db->prepare("UPDATE installation_points SET status = 'inativo', updated_at = NOW() WHERE id = ? AND tenant_id = ?")
            ->execute([$id, Auth::tenantId()]);
        Response::success(null, 'Ponto desativado.');
    }
}
