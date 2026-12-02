<?php

namespace Controllers;

use Core\Auth;
use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;
use Core\Validator;

class OperadoraController
{
    public function index(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();

        $stmt = $db->prepare(
            "SELECT * FROM operadoras WHERE tenant_id = ? ORDER BY nome ASC"
        );
        $stmt->execute([$tenantId]);
        Response::success($stmt->fetchAll());
    }

    public function store(Request $request, Router $router): void
    {
        Validator::check($request->all(), [
            'nome'       => 'required|string|max:100',
            'tipo'       => 'nullable|string|max:10',
            'contato'    => 'nullable|string|max:100',
            'telefone'   => 'nullable|string|max:20',
            'site'       => 'nullable|string|max:255',
            'observacao' => 'nullable|string',
            'status'     => 'nullable|string',
        ]);

        $db = Database::getInstance();
        $stmt = $db->prepare(
            "INSERT INTO operadoras (tenant_id, nome, tipo, contato, telefone, site, observacao, status, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())"
        );
        $stmt->execute([
            Auth::tenantId(),
            $request->input('nome'),
            $request->input('tipo', 'movel'),
            $request->input('contato'),
            $request->input('telefone'),
            $request->input('site'),
            $request->input('observacao'),
            $request->input('status', 'ativo'),
        ]);

        $id = (int)$db->lastInsertId();
        $stmt = $db->prepare("SELECT * FROM operadoras WHERE id = ?");
        $stmt->execute([$id]);
        Response::success($stmt->fetch(), 'Operadora cadastrada.', 201);
    }

    public function show(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $db = Database::getInstance();
        $stmt = $db->prepare("SELECT * FROM operadoras WHERE id = ? AND tenant_id = ?");
        $stmt->execute([$id, Auth::tenantId()]);
        $item = $stmt->fetch();
        if (!$item) Response::error('Operadora nao encontrada.', 404);
        Response::success($item);
    }

    public function update(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $db = Database::getInstance();

        $data = $request->only(['nome', 'tipo', 'contato', 'telefone', 'site', 'observacao', 'status']);
        $sets = [];
        $bindings = [];
        foreach ($data as $col => $val) {
            $sets[] = "{$col} = ?";
            $bindings[] = $val;
        }
        $sets[] = "updated_at = NOW()";
        $bindings[] = $id;
        $bindings[] = Auth::tenantId();

        $db->prepare("UPDATE operadoras SET " . implode(', ', $sets) . " WHERE id = ? AND tenant_id = ?")->execute($bindings);

        $stmt = $db->prepare("SELECT * FROM operadoras WHERE id = ?");
        $stmt->execute([$id]);
        Response::success($stmt->fetch(), 'Operadora atualizada.');
    }

    public function destroy(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();

        // Verificar se tem APNs vinculadas
        $stmt = $db->prepare("SELECT COUNT(*) FROM apns WHERE operadora_id = ? AND tenant_id = ?");
        $stmt->execute([$id, $tenantId]);
        if ((int)$stmt->fetchColumn() > 0) {
            Response::error('Operadora em uso por APNs. Remova os vinculos primeiro.', 422);
        }

        // Verificar se tem pacotes vinculados
        $stmt = $db->prepare("SELECT COUNT(*) FROM pacotes_mb WHERE operadora_id = ? AND tenant_id = ?");
        $stmt->execute([$id, $tenantId]);
        if ((int)$stmt->fetchColumn() > 0) {
            Response::error('Operadora em uso por Pacotes MB. Remova os vinculos primeiro.', 422);
        }

        $db->prepare("DELETE FROM operadoras WHERE id = ? AND tenant_id = ?")->execute([$id, $tenantId]);
        Response::success(null, 'Operadora removida.');
    }
}
