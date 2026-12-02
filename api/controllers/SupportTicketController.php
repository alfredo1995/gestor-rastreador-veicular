<?php

namespace Controllers;

use Core\Auth;
use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;
use Core\Validator;
use Models\SupportTicket;

class SupportTicketController
{
    private SupportTicket $model;

    public function __construct()
    {
        $this->model = new SupportTicket();
    }

    public function index(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $page = max(1, (int)$request->query('page', 1));
        $perPage = max(1, min(100, (int)$request->query('per_page', 15)));
        $search = $request->query('search');
        $status = $request->query('status');
        $prioridade = $request->query('prioridade');

        $db = Database::getInstance();
        $conditions = ["t.tenant_id = ?"];
        $bindings = [$tenantId];

        if ($search) {
            $conditions[] = "(t.assunto LIKE ? OR c.nome LIKE ?)";
            $bindings[] = "%{$search}%";
            $bindings[] = "%{$search}%";
        }
        if ($status) {
            $conditions[] = "t.status = ?";
            $bindings[] = $status;
        }
        if ($prioridade) {
            $conditions[] = "t.prioridade = ?";
            $bindings[] = $prioridade;
        }

        $where = 'WHERE ' . implode(' AND ', $conditions);

        $stmt = $db->prepare("SELECT COUNT(*) FROM support_tickets t LEFT JOIN clients c ON c.id = t.client_id {$where}");
        $stmt->execute($bindings);
        $total = (int)$stmt->fetchColumn();

        $offset = ($page - 1) * $perPage;
        $stmt = $db->prepare(
            "SELECT t.*, c.nome as client_nome, u.nome as user_nome
             FROM support_tickets t
             LEFT JOIN clients c ON c.id = t.client_id
             LEFT JOIN users u ON u.id = t.user_id
             {$where}
             ORDER BY t.created_at DESC
             LIMIT {$perPage} OFFSET {$offset}"
        );
        $stmt->execute($bindings);

        Response::paginated($stmt->fetchAll(), $total, $page, $perPage);
    }

    public function store(Request $request, Router $router): void
    {
        Validator::check($request->all(), [
            'client_id'  => 'required|integer|exists:clients,id',
            'assunto'    => 'required|string|max:255',
            'descricao'  => 'required|string',
            'prioridade' => 'nullable|in:baixa,media,alta,urgente',
        ]);

        $data = $request->only(['client_id', 'assunto', 'descricao', 'prioridade']);
        $data['tenant_id'] = Auth::tenantId();
        $data['user_id'] = Auth::id();
        $data['status'] = 'aberto';
        if (empty($data['prioridade'])) {
            $data['prioridade'] = 'media';
        }

        $ticket = $this->model->create($data);
        Response::success($ticket, 'Ticket criado.', 201);
    }

    public function show(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $ticket = $this->model->findOrFail($id, Auth::tenantId());

        $db = Database::getInstance();

        // Client
        $stmt = $db->prepare("SELECT id, nome, telefone, email FROM clients WHERE id = ?");
        $stmt->execute([$ticket['client_id']]);
        $ticket['client'] = $stmt->fetch() ?: null;

        // Messages
        $stmt = $db->prepare(
            "SELECT sm.*, u.nome as user_nome
             FROM support_messages sm
             LEFT JOIN users u ON u.id = sm.user_id
             WHERE sm.ticket_id = ? AND sm.tenant_id = ?
             ORDER BY sm.created_at ASC"
        );
        $stmt->execute([$id, Auth::tenantId()]);
        $ticket['messages'] = $stmt->fetchAll();

        Response::success($ticket);
    }

    public function update(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());

        $data = $request->only(['assunto', 'prioridade', 'status', 'user_id']);
        $ticket = $this->model->update($id, $data, Auth::tenantId());
        Response::success($ticket, 'Ticket atualizado.');
    }

    /**
     * POST /support-tickets/{id}/reply - Responder ticket
     */
    public function reply(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());

        Validator::check($request->all(), [
            'mensagem' => 'required|string',
            'arquivo'  => 'nullable|string|max:255',
        ]);

        $db = Database::getInstance();
        $stmt = $db->prepare(
            "INSERT INTO support_messages (tenant_id, ticket_id, user_id, mensagem, arquivo, created_at)
             VALUES (?, ?, ?, ?, ?, NOW())"
        );
        $stmt->execute([
            Auth::tenantId(),
            $id,
            Auth::id(),
            $request->input('mensagem'),
            $request->input('arquivo'),
        ]);

        // Atualiza status para em_andamento se estava aberto
        $stmt = $db->prepare("UPDATE support_tickets SET status = 'em_andamento', updated_at = NOW() WHERE id = ? AND status = 'aberto'");
        $stmt->execute([$id]);

        $msgId = (int)$db->lastInsertId();
        $stmt = $db->prepare("SELECT * FROM support_messages WHERE id = ?");
        $stmt->execute([$msgId]);

        Response::success($stmt->fetch(), 'Resposta enviada.', 201);
    }

    /**
     * POST /support-tickets/{id}/close - Fechar ticket
     */
    public function close(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());

        $ticket = $this->model->update($id, ['status' => 'fechado'], Auth::tenantId());
        Response::success($ticket, 'Ticket fechado.');
    }

    public function destroy(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());
        $this->model->update($id, ['status' => 'fechado'], Auth::tenantId());
        Response::success(null, 'Ticket fechado.');
    }
}
