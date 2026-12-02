<?php

namespace Controllers;

use Core\Auth;
use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;
use Core\Validator;
use Models\ServiceOrder;

class ServiceOrderController
{
    private ServiceOrder $model;

    public function __construct()
    {
        $this->model = new ServiceOrder();
    }

    public function index(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $page = max(1, (int)$request->query('page', 1));
        $perPage = max(1, min(100, (int)$request->query('per_page', 15)));
        $search = $request->query('search');
        $status = $request->query('status');
        $tipoServico = $request->query('tipo_servico');
        $clientId = $request->query('client_id');

        $db = Database::getInstance();
        $conditions = ["so.tenant_id = ?"];
        $bindings = [$tenantId];

        if ($search) {
            $conditions[] = "(so.numero_os LIKE ? OR c.nome LIKE ?)";
            $bindings[] = "%{$search}%";
            $bindings[] = "%{$search}%";
        }
        if ($status) {
            $conditions[] = "so.status = ?";
            $bindings[] = $status;
        }
        if ($tipoServico) {
            $conditions[] = "so.tipo_servico = ?";
            $bindings[] = $tipoServico;
        }
        if ($clientId) {
            $conditions[] = "so.client_id = ?";
            $bindings[] = $clientId;
        }

        $where = 'WHERE ' . implode(' AND ', $conditions);

        $stmt = $db->prepare("SELECT COUNT(*) FROM service_orders so LEFT JOIN clients c ON c.id = so.client_id {$where}");
        $stmt->execute($bindings);
        $total = (int)$stmt->fetchColumn();

        $offset = ($page - 1) * $perPage;
        $sql = "SELECT so.*, c.nome as client_nome, v.placa as vehicle_placa, v.modelo as vehicle_modelo,
                       i.nome as installer_nome
                FROM service_orders so
                LEFT JOIN clients c ON c.id = so.client_id
                LEFT JOIN vehicles v ON v.id = so.vehicle_id
                LEFT JOIN installers i ON i.id = so.installer_id
                {$where}
                ORDER BY so.created_at DESC
                LIMIT {$perPage} OFFSET {$offset}";

        $stmt = $db->prepare($sql);
        $stmt->execute($bindings);
        $items = $stmt->fetchAll();

        Response::paginated($items, $total, $page, $perPage);
    }

    public function store(Request $request, Router $router): void
    {
        Validator::check($request->all(), [
            'tipo_servico'      => 'required|in:instalacao,manutencao,retirada,troca_equipamento,vistoria,suporte_tecnico',
            'client_id'         => 'required|integer|exists:clients,id',
            'vehicle_id'        => 'nullable|integer',
            'device_id'         => 'nullable|integer',
            'installer_id'      => 'nullable|integer',
            'endereco'          => 'nullable|string|max:255',
            'valor'             => 'nullable|numeric|min:0',
            'data_agendada'     => 'nullable|date',
            'descricao_problema' => 'nullable|string',
            'observacoes'       => 'nullable|string',
        ]);

        $tenantId = Auth::tenantId();

        // Gera numero_os
        $db = Database::getInstance();
        $stmt = $db->prepare("SELECT MAX(id) FROM service_orders WHERE tenant_id = ?");
        $stmt->execute([$tenantId]);
        $lastId = (int)$stmt->fetchColumn();
        $numeroOs = 'OS-' . str_pad($lastId + 1, 6, '0', STR_PAD_LEFT);

        $data = $request->only([
            'tipo_servico', 'client_id', 'vehicle_id', 'device_id', 'installer_id',
            'endereco', 'valor', 'data_agendada', 'descricao_problema', 'observacoes',
        ]);
        $data['tenant_id'] = $tenantId;
        $data['numero_os'] = $numeroOs;
        $data['status'] = 'aberta';

        $order = $this->model->create($data);
        Response::success($order, 'Ordem de servico criada com sucesso.', 201);
    }

    public function show(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $order = $this->model->findOrFail($id, Auth::tenantId());

        $db = Database::getInstance();

        // Client
        $stmt = $db->prepare("SELECT id, nome, cpf_cnpj, telefone, email FROM clients WHERE id = ?");
        $stmt->execute([$order['client_id']]);
        $order['client'] = $stmt->fetch() ?: null;

        // Vehicle
        if ($order['vehicle_id']) {
            $stmt = $db->prepare("SELECT id, placa, marca, modelo FROM vehicles WHERE id = ?");
            $stmt->execute([$order['vehicle_id']]);
            $order['vehicle'] = $stmt->fetch() ?: null;
        }

        // Installer
        if ($order['installer_id']) {
            $stmt = $db->prepare("SELECT id, nome, telefone FROM installers WHERE id = ?");
            $stmt->execute([$order['installer_id']]);
            $order['installer'] = $stmt->fetch() ?: null;
        }

        // Items
        $stmt = $db->prepare("SELECT * FROM service_order_items WHERE service_order_id = ? AND tenant_id = ?");
        $stmt->execute([$id, Auth::tenantId()]);
        $order['items'] = $stmt->fetchAll();

        // Photos
        $stmt = $db->prepare("SELECT * FROM service_order_photos WHERE service_order_id = ? AND tenant_id = ?");
        $stmt->execute([$id, Auth::tenantId()]);
        $order['photos'] = $stmt->fetchAll();

        // Checklists
        $stmt = $db->prepare("SELECT * FROM service_order_checklists WHERE service_order_id = ? AND tenant_id = ?");
        $stmt->execute([$id, Auth::tenantId()]);
        $order['checklists'] = $stmt->fetchAll();

        Response::success($order);
    }

    public function update(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());

        $data = $request->only([
            'tipo_servico', 'client_id', 'vehicle_id', 'device_id', 'installer_id',
            'endereco', 'valor', 'data_agendada', 'descricao_problema', 'observacoes', 'status',
        ]);

        $order = $this->model->update($id, $data, Auth::tenantId());
        Response::success($order, 'Ordem de servico atualizada com sucesso.');
    }

    public function finish(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());

        $order = $this->model->update($id, [
            'status' => 'concluida',
            'data_conclusao' => date('Y-m-d H:i:s'),
        ], Auth::tenantId());

        Response::success($order, 'Ordem de servico concluida com sucesso.');
    }

    public function cancel(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());
        $this->model->softDelete($id, Auth::tenantId(), 'cancelada');
        Response::success(null, 'Ordem de servico cancelada.');
    }

    public function destroy(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());
        $this->model->softDelete($id, Auth::tenantId(), 'cancelada');
        Response::success(null, 'Ordem de servico cancelada.');
    }

    // =========================================================
    // SUB-RESOURCES: Items, Photos, Checklists
    // =========================================================

    /**
     * POST /service-orders/{id}/items - Adicionar item
     */
    public function addItem(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());

        Validator::check($request->all(), [
            'descricao'  => 'required|string|max:255',
            'valor'      => 'nullable|numeric|min:0',
            'quantidade' => 'nullable|integer|min:1',
        ]);

        $db = Database::getInstance();
        $stmt = $db->prepare(
            "INSERT INTO service_order_items (tenant_id, service_order_id, descricao, valor, quantidade, created_at)
             VALUES (?, ?, ?, ?, ?, NOW())"
        );
        $stmt->execute([
            Auth::tenantId(),
            $id,
            $request->input('descricao'),
            $request->input('valor', 0),
            $request->input('quantidade', 1),
        ]);

        $itemId = (int)$db->lastInsertId();
        $stmt = $db->prepare("SELECT * FROM service_order_items WHERE id = ?");
        $stmt->execute([$itemId]);

        Response::success($stmt->fetch(), 'Item adicionado.', 201);
    }

    /**
     * DELETE /service-orders/{id}/items/{itemId} - Remover item
     */
    public function removeItem(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());

        $itemId = (int)$request->input('item_id');
        $db = Database::getInstance();
        $stmt = $db->prepare(
            "DELETE FROM service_order_items WHERE id = ? AND service_order_id = ? AND tenant_id = ?"
        );
        $stmt->execute([$itemId, $id, Auth::tenantId()]);

        Response::success(null, 'Item removido.');
    }

    /**
     * POST /service-orders/{id}/checklist - Adicionar/atualizar checklist
     */
    public function saveChecklist(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());

        $items = $request->input('items', []);
        if (empty($items)) {
            Response::error('Informe os items do checklist.', 422);
        }

        $db = Database::getInstance();
        $tenantId = Auth::tenantId();

        // Remove checklist anterior
        $stmt = $db->prepare("DELETE FROM service_order_checklists WHERE service_order_id = ? AND tenant_id = ?");
        $stmt->execute([$id, $tenantId]);

        // Insere novos items
        $insert = $db->prepare(
            "INSERT INTO service_order_checklists (tenant_id, service_order_id, item, status, observacao, created_at)
             VALUES (?, ?, ?, ?, ?, NOW())"
        );
        foreach ($items as $item) {
            $insert->execute([
                $tenantId,
                $id,
                $item['item'] ?? '',
                !empty($item['status']) ? 1 : 0,
                $item['observacao'] ?? null,
            ]);
        }

        // Retorna checklist atualizado
        $stmt = $db->prepare("SELECT * FROM service_order_checklists WHERE service_order_id = ? AND tenant_id = ?");
        $stmt->execute([$id, $tenantId]);

        Response::success($stmt->fetchAll(), 'Checklist salvo.');
    }

    /**
     * POST /service-orders/{id}/photos - Upload de foto (base64)
     */
    public function addPhoto(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());

        Validator::check($request->all(), [
            'arquivo'   => 'required|string',
            'descricao' => 'nullable|string|max:255',
        ]);

        $db = Database::getInstance();
        $stmt = $db->prepare(
            "INSERT INTO service_order_photos (tenant_id, service_order_id, arquivo, descricao, created_at)
             VALUES (?, ?, ?, ?, NOW())"
        );
        $stmt->execute([
            Auth::tenantId(),
            $id,
            $request->input('arquivo'),
            $request->input('descricao'),
        ]);

        $photoId = (int)$db->lastInsertId();
        $stmt = $db->prepare("SELECT * FROM service_order_photos WHERE id = ?");
        $stmt->execute([$photoId]);

        Response::success($stmt->fetch(), 'Foto adicionada.', 201);
    }

    /**
     * DELETE /service-orders/{id}/photos - Remover foto
     */
    public function removePhoto(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());

        $photoId = (int)$request->input('photo_id');
        $db = Database::getInstance();
        $stmt = $db->prepare(
            "DELETE FROM service_order_photos WHERE id = ? AND service_order_id = ? AND tenant_id = ?"
        );
        $stmt->execute([$photoId, $id, Auth::tenantId()]);

        Response::success(null, 'Foto removida.');
    }
}
