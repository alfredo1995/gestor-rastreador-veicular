<?php

namespace Controllers;

use Core\Auth;
use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;
use Core\Validator;
use Models\Notification;

class NotificationController
{
    private Notification $model;

    public function __construct()
    {
        $this->model = new Notification();
    }

    public function index(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();

        $page = max(1, (int)$request->query('page', 1));
        $perPage = max(1, min(100, (int)$request->query('per_page', 15)));
        $status = $request->query('status');
        $tipo = $request->query('tipo');

        $conditions = ["n.tenant_id = ?"];
        $bindings = [$tenantId];

        if ($status) {
            $conditions[] = "n.status = ?";
            $bindings[] = $status;
        }
        if ($tipo) {
            $conditions[] = "n.tipo = ?";
            $bindings[] = $tipo;
        }

        $where = 'WHERE ' . implode(' AND ', $conditions);

        $stmt = $db->prepare("SELECT COUNT(*) FROM notifications n {$where}");
        $stmt->execute($bindings);
        $total = (int)$stmt->fetchColumn();

        $offset = ($page - 1) * $perPage;
        $stmt = $db->prepare(
            "SELECT n.*, c.nome as client_nome
             FROM notifications n
             LEFT JOIN clients c ON c.id = n.client_id
             {$where}
             ORDER BY n.created_at DESC
             LIMIT {$perPage} OFFSET {$offset}"
        );
        $stmt->execute($bindings);

        Response::paginated($stmt->fetchAll(), $total, $page, $perPage);
    }

    public function store(Request $request, Router $router): void
    {
        Validator::check($request->all(), [
            'client_id'    => 'nullable|integer',
            'tipo'         => 'required|in:whatsapp,email,sms,sistema',
            'assunto'      => 'nullable|string|max:255',
            'mensagem'     => 'required|string',
            'destinatario' => 'nullable|string|max:255',
        ]);

        $data = $request->only(['client_id', 'tipo', 'assunto', 'mensagem', 'destinatario']);
        $data['tenant_id'] = Auth::tenantId();
        $data['status'] = 'pendente';

        $notification = $this->model->create($data);
        Response::success($notification, 'Notificacao criada.', 201);
    }

    public function markAsRead(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());

        $notification = $this->model->update($id, ['status' => 'lido'], Auth::tenantId());
        Response::success($notification, 'Notificacao lida.');
    }

    /**
     * GET /notifications/unread-count - Contagem de nao lidas
     */
    public function unreadCount(Request $request, Router $router): void
    {
        $db = Database::getInstance();
        $stmt = $db->prepare(
            "SELECT COUNT(*) FROM notifications WHERE tenant_id = ? AND status IN ('pendente','enviado')"
        );
        $stmt->execute([Auth::tenantId()]);

        Response::success(['unread' => (int)$stmt->fetchColumn()]);
    }
}
