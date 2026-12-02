<?php

namespace Controllers;

use Core\Auth;
use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;
use Core\Validator;

class FornecedorController
{
    public function index(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();

        $stmt = $db->prepare(
            "SELECT * FROM fornecedores WHERE tenant_id = ? ORDER BY nome ASC"
        );
        $stmt->execute([$tenantId]);
        Response::success($stmt->fetchAll());
    }

    public function store(Request $request, Router $router): void
    {
        Validator::check($request->all(), [
            'nome'       => 'required|string|max:100',
            'cnpj'       => 'nullable|string|max:20',
            'contato'    => 'nullable|string|max:100',
            'telefone'   => 'nullable|string|max:20',
            'email'      => 'nullable|string|max:255',
            'site'       => 'nullable|string|max:255',
            'observacao' => 'nullable|string',
            'status'     => 'nullable|string',
        ]);

        $db = Database::getInstance();
        $stmt = $db->prepare(
            "INSERT INTO fornecedores (tenant_id, nome, cnpj, contato, telefone, email, site, observacao, status, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())"
        );
        $stmt->execute([
            Auth::tenantId(),
            $request->input('nome'),
            $request->input('cnpj'),
            $request->input('contato'),
            $request->input('telefone'),
            $request->input('email'),
            $request->input('site'),
            $request->input('observacao'),
            $request->input('status', 'ativo'),
        ]);

        $id = (int)$db->lastInsertId();
        $stmt = $db->prepare("SELECT * FROM fornecedores WHERE id = ?");
        $stmt->execute([$id]);
        Response::success($stmt->fetch(), 'Fornecedor cadastrado.', 201);
    }

    public function show(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $db = Database::getInstance();
        $stmt = $db->prepare("SELECT * FROM fornecedores WHERE id = ? AND tenant_id = ?");
        $stmt->execute([$id, Auth::tenantId()]);
        $item = $stmt->fetch();
        if (!$item) Response::error('Fornecedor nao encontrado.', 404);
        Response::success($item);
    }

    public function update(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $db = Database::getInstance();

        $data = $request->only(['nome', 'cnpj', 'contato', 'telefone', 'email', 'site', 'observacao', 'status']);
        $sets = [];
        $bindings = [];
        foreach ($data as $col => $val) {
            $sets[] = "{$col} = ?";
            $bindings[] = $val;
        }
        $sets[] = "updated_at = NOW()";
        $bindings[] = $id;
        $bindings[] = Auth::tenantId();

        $db->prepare("UPDATE fornecedores SET " . implode(', ', $sets) . " WHERE id = ? AND tenant_id = ?")->execute($bindings);

        $stmt = $db->prepare("SELECT * FROM fornecedores WHERE id = ?");
        $stmt->execute([$id]);
        Response::success($stmt->fetch(), 'Fornecedor atualizado.');
    }

    public function destroy(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $db = Database::getInstance();

        $db->prepare("DELETE FROM fornecedores WHERE id = ? AND tenant_id = ?")->execute([$id, Auth::tenantId()]);
        Response::success(null, 'Fornecedor removido.');
    }
}
