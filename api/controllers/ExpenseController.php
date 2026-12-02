<?php

namespace Controllers;

use Core\Auth;
use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;
use Core\Validator;
use Models\Expense;

class ExpenseController
{
    private Expense $model;

    public function __construct()
    {
        $this->model = new Expense();
    }

    public function index(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $page = max(1, (int)$request->query('page', 1));
        $perPage = max(1, min(100, (int)$request->query('per_page', 15)));
        $search = $request->query('search');
        $status = $request->query('status');
        $categoria = $request->query('categoria');
        $dataDe = $request->query('data_de');
        $dataAte = $request->query('data_ate');

        $db = Database::getInstance();
        $conditions = ["tenant_id = ?"];
        $bindings = [$tenantId];

        if ($search) {
            $conditions[] = "(descricao LIKE ? OR fornecedor LIKE ?)";
            $bindings[] = "%{$search}%";
            $bindings[] = "%{$search}%";
        }
        if ($status) {
            $conditions[] = "status = ?";
            $bindings[] = $status;
        }
        if ($categoria) {
            $conditions[] = "categoria = ?";
            $bindings[] = $categoria;
        }
        if ($dataDe) {
            $conditions[] = "data >= ?";
            $bindings[] = $dataDe;
        }
        if ($dataAte) {
            $conditions[] = "data <= ?";
            $bindings[] = $dataAte;
        }

        $where = 'WHERE ' . implode(' AND ', $conditions);

        $stmt = $db->prepare("SELECT COUNT(*) FROM expenses {$where}");
        $stmt->execute($bindings);
        $total = (int)$stmt->fetchColumn();

        $offset = ($page - 1) * $perPage;
        $sql = "SELECT * FROM expenses {$where} ORDER BY data DESC LIMIT {$perPage} OFFSET {$offset}";
        $stmt = $db->prepare($sql);
        $stmt->execute($bindings);
        $items = $stmt->fetchAll();

        Response::paginated($items, $total, $page, $perPage);
    }

    public function store(Request $request, Router $router): void
    {
        Validator::check($request->all(), [
            'descricao'  => 'required|string|max:255',
            'categoria'  => 'required|in:instalacao,comissao,marketing,plataforma,operacional,equipamento,outro',
            'valor'      => 'required|numeric|min:0',
            'data'       => 'required|date',
            'fornecedor' => 'nullable|string|max:255',
        ]);

        $data = $request->only(['descricao', 'categoria', 'valor', 'data', 'fornecedor']);
        $data['tenant_id'] = Auth::tenantId();
        $data['status'] = 'pendente';

        $expense = $this->model->create($data);
        Response::success($expense, 'Despesa criada com sucesso.', 201);
    }

    public function show(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $expense = $this->model->findOrFail($id, Auth::tenantId());
        Response::success($expense);
    }

    public function update(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());

        $data = $request->only(['descricao', 'categoria', 'valor', 'data', 'fornecedor', 'status']);
        $expense = $this->model->update($id, $data, Auth::tenantId());
        Response::success($expense, 'Despesa atualizada com sucesso.');
    }

    public function markAsPaid(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());

        $expense = $this->model->update($id, ['status' => 'pago'], Auth::tenantId());
        Response::success($expense, 'Despesa marcada como paga.');
    }

    public function destroy(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());
        $this->model->softDelete($id, Auth::tenantId(), 'cancelado');
        Response::success(null, 'Despesa cancelada.');
    }
}
