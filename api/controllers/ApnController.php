<?php

namespace Controllers;

use Core\Auth;
use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;
use Core\Validator;

class ApnController
{
    public function index(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();

        $stmt = $db->prepare(
            "SELECT a.*, o.nome as operadora_nome
             FROM apns a
             LEFT JOIN operadoras o ON o.id = a.operadora_id
             WHERE a.tenant_id = ?
             ORDER BY a.nome ASC"
        );
        $stmt->execute([$tenantId]);
        Response::success($stmt->fetchAll());
    }

    public function store(Request $request, Router $router): void
    {
        Validator::check($request->all(), [
            'nome'          => 'required|string|max:100',
            'apn'           => 'required|string|max:100',
            'usuario'       => 'nullable|string|max:100',
            'senha'         => 'nullable|string|max:100',
            'operadora_id'  => 'nullable|integer',
            'observacao'    => 'nullable|string',
            'status'        => 'nullable|string',
        ]);

        $db = Database::getInstance();
        $stmt = $db->prepare(
            "INSERT INTO apns (tenant_id, nome, apn, usuario, senha, operadora_id, observacao, status, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())"
        );
        $stmt->execute([
            Auth::tenantId(),
            $request->input('nome'),
            $request->input('apn'),
            $request->input('usuario'),
            $request->input('senha'),
            $request->input('operadora_id'),
            $request->input('observacao'),
            $request->input('status', 'ativo'),
        ]);

        $id = (int)$db->lastInsertId();
        $stmt = $db->prepare("SELECT * FROM apns WHERE id = ?");
        $stmt->execute([$id]);
        Response::success($stmt->fetch(), 'APN cadastrada.', 201);
    }

    public function show(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $db = Database::getInstance();
        $stmt = $db->prepare("SELECT * FROM apns WHERE id = ? AND tenant_id = ?");
        $stmt->execute([$id, Auth::tenantId()]);
        $item = $stmt->fetch();
        if (!$item) Response::error('APN nao encontrada.', 404);
        Response::success($item);
    }

    public function update(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $db = Database::getInstance();

        $data = $request->only(['nome', 'apn', 'usuario', 'senha', 'operadora_id', 'observacao', 'status']);
        $sets = [];
        $bindings = [];
        foreach ($data as $col => $val) {
            $sets[] = "{$col} = ?";
            $bindings[] = $val;
        }
        $sets[] = "updated_at = NOW()";
        $bindings[] = $id;
        $bindings[] = Auth::tenantId();

        $db->prepare("UPDATE apns SET " . implode(', ', $sets) . " WHERE id = ? AND tenant_id = ?")->execute($bindings);

        $stmt = $db->prepare("SELECT * FROM apns WHERE id = ?");
        $stmt->execute([$id]);
        Response::success($stmt->fetch(), 'APN atualizada.');
    }

    public function destroy(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $db = Database::getInstance();

        $db->prepare("DELETE FROM apns WHERE id = ? AND tenant_id = ?")->execute([$id, Auth::tenantId()]);
        Response::success(null, 'APN removida.');
    }
}
