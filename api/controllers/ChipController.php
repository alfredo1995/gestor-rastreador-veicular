<?php

namespace Controllers;

use Core\Auth;
use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;
use Core\Validator;

class ChipController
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
            $conditions[] = "(iccid LIKE ? OR numero LIKE ? OR linha LIKE ? OR operadora LIKE ? OR fornecedor LIKE ?)";
            $bindings = array_merge($bindings, ["%{$search}%", "%{$search}%", "%{$search}%", "%{$search}%", "%{$search}%"]);
        }
        if ($status) {
            $conditions[] = "status = ?";
            $bindings[] = $status;
        }

        $where = 'WHERE ' . implode(' AND ', $conditions);

        $stmt = $db->prepare("SELECT COUNT(*) FROM chips {$where}");
        $stmt->execute($bindings);
        $total = (int)$stmt->fetchColumn();

        $offset = ($page - 1) * $perPage;
        $stmt = $db->prepare("SELECT * FROM chips {$where} ORDER BY created_at DESC LIMIT {$perPage} OFFSET {$offset}");
        $stmt->execute($bindings);

        Response::paginated($stmt->fetchAll(), $total, $page, $perPage);
    }

    public function store(Request $request, Router $router): void
    {
        Validator::check($request->all(), [
            'iccid'          => 'required|string|max:30',
            'numero'         => 'nullable|string|max:20',
            'linha'          => 'nullable|string|max:20',
            'operadora'      => 'nullable|string|max:50',
            'multioperadora' => 'nullable',
            'fornecedor'     => 'nullable|string|max:100',
            'valor'          => 'nullable|numeric|min:0',
            'pacote_dados'   => 'nullable|string|max:50',
            'apn'            => 'nullable|string|max:100',
        ]);

        $data = $request->only([
            'iccid', 'numero', 'linha', 'operadora', 'multioperadora',
            'fornecedor', 'valor', 'pacote_dados', 'apn',
        ]);
        $data['tenant_id'] = Auth::tenantId();
        $data['status'] = 'disponivel';
        $data['multioperadora'] = !empty($data['multioperadora']) && $data['multioperadora'] !== '0' && $data['multioperadora'] !== 'nao' ? 1 : 0;

        $db = Database::getInstance();
        $cols = array_keys($data);
        $placeholders = array_fill(0, count($cols), '?');
        $sql = "INSERT INTO chips (" . implode(',', $cols) . ", created_at) VALUES (" . implode(',', $placeholders) . ", NOW())";
        $db->prepare($sql)->execute(array_values($data));

        $id = (int)$db->lastInsertId();
        $stmt = $db->prepare("SELECT * FROM chips WHERE id = ?");
        $stmt->execute([$id]);
        Response::success($stmt->fetch(), 'Chip cadastrado.', 201);
    }

    public function show(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $db = Database::getInstance();
        $stmt = $db->prepare("SELECT * FROM chips WHERE id = ? AND tenant_id = ?");
        $stmt->execute([$id, Auth::tenantId()]);
        $chip = $stmt->fetch();
        if (!$chip) Response::error('Chip nao encontrado.', 404);
        Response::success($chip);
    }

    public function update(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $db = Database::getInstance();

        $data = $request->only([
            'iccid', 'numero', 'linha', 'operadora', 'multioperadora',
            'fornecedor', 'valor', 'pacote_dados', 'apn', 'status',
        ]);

        if (array_key_exists('multioperadora', $data)) {
            $data['multioperadora'] = !empty($data['multioperadora']) && $data['multioperadora'] !== '0' && $data['multioperadora'] !== 'nao' ? 1 : 0;
        }

        $sets = [];
        $bindings = [];
        foreach ($data as $col => $val) {
            $sets[] = "{$col} = ?";
            $bindings[] = $val;
        }
        $sets[] = "updated_at = NOW()";
        $bindings[] = $id;
        $bindings[] = Auth::tenantId();

        $db->prepare("UPDATE chips SET " . implode(', ', $sets) . " WHERE id = ? AND tenant_id = ?")->execute($bindings);

        $stmt = $db->prepare("SELECT * FROM chips WHERE id = ?");
        $stmt->execute([$id]);
        Response::success($stmt->fetch(), 'Chip atualizado.');
    }

    public function destroy(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $db = Database::getInstance();
        $db->prepare("UPDATE chips SET status = 'cancelado', updated_at = NOW() WHERE id = ? AND tenant_id = ?")
            ->execute([$id, Auth::tenantId()]);
        Response::success(null, 'Chip cancelado.');
    }
}
