<?php

namespace Controllers;

use Core\Auth;
use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;
use Core\Validator;
use Models\Installer;

class InstallerController
{
    private Installer $model;

    public function __construct()
    {
        $this->model = new Installer();
    }

    public function index(Request $request, Router $router): void
    {
        $options = [
            'tenant_id'      => Auth::tenantId(),
            'page'           => $request->query('page', 1),
            'per_page'       => $request->query('per_page', 15),
            'search'         => $request->query('search'),
            'search_columns' => ['nome', 'telefone', 'cidade'],
            'order_by'       => 'nome ASC',
            'where'          => [],
        ];

        if ($request->query('status')) {
            $options['where'][] = ['status', $request->query('status')];
        }

        $result = $this->model->paginate($options);
        Response::paginated($result['items'], $result['total'], $result['page'], $result['perPage']);
    }

    public function store(Request $request, Router $router): void
    {
        Validator::check($request->all(), [
            'nome'             => 'required|string|max:255',
            'telefone'         => 'nullable|string|max:20',
            'cidade'           => 'nullable|string|max:100',
            'valor_instalacao' => 'nullable|numeric|min:0',
            'codigo'           => 'nullable|string|max:20',
            'user_id'          => 'nullable|integer',
        ]);

        $data = $request->only(['nome', 'telefone', 'cidade', 'valor_instalacao', 'codigo', 'user_id']);
        $data['tenant_id'] = Auth::tenantId();
        $data['status'] = 'ativo';

        $installer = $this->model->create($data);
        Response::success($installer, 'Instalador criado com sucesso.', 201);
    }

    public function show(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $installer = $this->model->findOrFail($id, Auth::tenantId());

        if ($installer['user_id']) {
            $db = Database::getInstance();
            $stmt = $db->prepare("SELECT id, nome, email FROM users WHERE id = ?");
            $stmt->execute([$installer['user_id']]);
            $installer['user'] = $stmt->fetch() ?: null;
        }

        Response::success($installer);
    }

    public function update(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());

        $data = $request->only(['nome', 'telefone', 'cidade', 'valor_instalacao', 'codigo', 'user_id', 'status']);
        $installer = $this->model->update($id, $data, Auth::tenantId());
        Response::success($installer, 'Instalador atualizado com sucesso.');
    }

    public function destroy(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());
        $this->model->softDelete($id, Auth::tenantId(), 'inativo');
        Response::success(null, 'Instalador desativado.');
    }
}
