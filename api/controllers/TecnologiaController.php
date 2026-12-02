<?php

namespace Controllers;

use Core\Auth;
use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;
use Core\Validator;

class TecnologiaController
{
    public function index(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();

        $stmt = $db->prepare(
            "SELECT * FROM tecnologias WHERE tenant_id = ? ORDER BY nome ASC"
        );
        $stmt->execute([$tenantId]);
        Response::success($stmt->fetchAll());
    }

    public function store(Request $request, Router $router): void
    {
        Validator::check($request->all(), [
            'nome'       => 'required|string|max:100',
            'descricao'  => 'nullable|string',
            'status'     => 'nullable|string',
        ]);

        $db = Database::getInstance();
        $stmt = $db->prepare(
            "INSERT INTO tecnologias (tenant_id, nome, descricao, status, created_at)
             VALUES (?, ?, ?, ?, NOW())"
        );
        $stmt->execute([
            Auth::tenantId(),
            $request->input('nome'),
            $request->input('descricao'),
            $request->input('status', 'ativo'),
        ]);

        $id = (int)$db->lastInsertId();
        $stmt = $db->prepare("SELECT * FROM tecnologias WHERE id = ?");
        $stmt->execute([$id]);
        Response::success($stmt->fetch(), 'Tecnologia cadastrada.', 201);
    }

    public function show(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $db = Database::getInstance();
        $stmt = $db->prepare("SELECT * FROM tecnologias WHERE id = ? AND tenant_id = ?");
        $stmt->execute([$id, Auth::tenantId()]);
        $item = $stmt->fetch();
        if (!$item) Response::error('Tecnologia nao encontrada.', 404);
        Response::success($item);
    }

    public function update(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $db = Database::getInstance();

        $data = $request->only(['nome', 'descricao', 'status']);
        $sets = [];
        $bindings = [];
        foreach ($data as $col => $val) {
            $sets[] = "{$col} = ?";
            $bindings[] = $val;
        }
        $sets[] = "updated_at = NOW()";
        $bindings[] = $id;
        $bindings[] = Auth::tenantId();

        $db->prepare("UPDATE tecnologias SET " . implode(', ', $sets) . " WHERE id = ? AND tenant_id = ?")->execute($bindings);

        $stmt = $db->prepare("SELECT * FROM tecnologias WHERE id = ?");
        $stmt->execute([$id]);
        Response::success($stmt->fetch(), 'Tecnologia atualizada.');
    }

    public function destroy(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $db = Database::getInstance();

        $db->prepare("DELETE FROM tecnologias WHERE id = ? AND tenant_id = ?")->execute([$id, Auth::tenantId()]);
        Response::success(null, 'Tecnologia removida.');
    }
}
