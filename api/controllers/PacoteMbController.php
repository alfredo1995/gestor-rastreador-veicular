<?php

namespace Controllers;

use Core\Auth;
use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;
use Core\Validator;

class PacoteMbController
{
    public function index(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();

        $stmt = $db->prepare(
            "SELECT p.*, o.nome as operadora_nome
             FROM pacotes_mb p
             LEFT JOIN operadoras o ON o.id = p.operadora_id
             WHERE p.tenant_id = ?
             ORDER BY p.nome ASC"
        );
        $stmt->execute([$tenantId]);
        Response::success($stmt->fetchAll());
    }

    public function store(Request $request, Router $router): void
    {
        Validator::check($request->all(), [
            'nome'           => 'required|string|max:100',
            'operadora_id'   => 'nullable|integer',
            'franquia_mb'    => 'nullable|integer',
            'valor'          => 'nullable|numeric',
            'periodicidade'  => 'nullable|string|max:20',
            'observacao'     => 'nullable|string',
            'status'         => 'nullable|string',
        ]);

        $db = Database::getInstance();
        $stmt = $db->prepare(
            "INSERT INTO pacotes_mb (tenant_id, nome, operadora_id, franquia_mb, valor, periodicidade, observacao, status, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())"
        );
        $stmt->execute([
            Auth::tenantId(),
            $request->input('nome'),
            $request->input('operadora_id'),
            $request->input('franquia_mb'),
            $request->input('valor'),
            $request->input('periodicidade', 'mensal'),
            $request->input('observacao'),
            $request->input('status', 'ativo'),
        ]);

        $id = (int)$db->lastInsertId();
        $stmt = $db->prepare("SELECT * FROM pacotes_mb WHERE id = ?");
        $stmt->execute([$id]);
        Response::success($stmt->fetch(), 'Pacote cadastrado.', 201);
    }

    public function show(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $db = Database::getInstance();
        $stmt = $db->prepare("SELECT * FROM pacotes_mb WHERE id = ? AND tenant_id = ?");
        $stmt->execute([$id, Auth::tenantId()]);
        $item = $stmt->fetch();
        if (!$item) Response::error('Pacote nao encontrado.', 404);
        Response::success($item);
    }

    public function update(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $db = Database::getInstance();

        $data = $request->only(['nome', 'operadora_id', 'franquia_mb', 'valor', 'periodicidade', 'observacao', 'status']);
        $sets = [];
        $bindings = [];
        foreach ($data as $col => $val) {
            $sets[] = "{$col} = ?";
            $bindings[] = $val;
        }
        $sets[] = "updated_at = NOW()";
        $bindings[] = $id;
        $bindings[] = Auth::tenantId();

        $db->prepare("UPDATE pacotes_mb SET " . implode(', ', $sets) . " WHERE id = ? AND tenant_id = ?")->execute($bindings);

        $stmt = $db->prepare("SELECT * FROM pacotes_mb WHERE id = ?");
        $stmt->execute([$id]);
        Response::success($stmt->fetch(), 'Pacote atualizado.');
    }

    public function destroy(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $db = Database::getInstance();

        $db->prepare("DELETE FROM pacotes_mb WHERE id = ? AND tenant_id = ?")->execute([$id, Auth::tenantId()]);
        Response::success(null, 'Pacote removido.');
    }
}
