<?php

namespace Controllers;

use Core\Auth;
use Core\Request;
use Core\Response;
use Core\Router;
use Core\Validator;
use Models\User;

class UserController
{
    private User $model;

    public function __construct()
    {
        $this->model = new User();
    }

    public function index(Request $request, Router $router): void
    {
        $options = [
            'tenant_id'      => Auth::tenantId(),
            'page'           => $request->query('page', 1),
            'per_page'       => $request->query('per_page', 15),
            'search'         => $request->query('search'),
            'search_columns' => ['nome', 'email'],
            'order_by'       => 'nome ASC',
            'where'          => [],
        ];

        if ($request->query('perfil')) {
            $options['where'][] = ['perfil', $request->query('perfil')];
        }
        if ($request->query('status')) {
            $options['where'][] = ['status', $request->query('status')];
        }

        $result = $this->model->paginate($options);
        Response::paginated($result['items'], $result['total'], $result['page'], $result['perPage']);
    }

    public function store(Request $request, Router $router): void
    {
        Validator::check($request->all(), [
            'nome'     => 'required|string|max:255',
            'email'    => 'required|email|max:255',
            'senha'    => 'required|string|min:6',
            'telefone' => 'nullable|string|max:20',
            'perfil'   => 'required|in:admin,financeiro,supervisor,vendedor,instalador,suporte',
            'comissao' => 'nullable|numeric|min:0|max:100',
        ]);

        // Verifica email unico no tenant
        $existing = $this->model->firstWhere(['email' => $request->input('email')], Auth::tenantId());
        if ($existing) {
            Response::error('Este e-mail ja esta cadastrado.', 422, ['email' => ['E-mail ja em uso.']]);
        }

        $data = $request->only(['nome', 'email', 'telefone', 'perfil', 'comissao']);
        $data['senha'] = password_hash($request->input('senha'), PASSWORD_BCRYPT, ['cost' => 12]);
        $data['tenant_id'] = Auth::tenantId();
        $data['status'] = 'ativo';

        $user = $this->model->create($data);
        Response::success($user, 'Usuario criado com sucesso.', 201);
    }

    public function show(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $user = $this->model->findOrFail($id, Auth::tenantId());
        Response::success($user);
    }

    public function update(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());

        Validator::check($request->all(), [
            'nome'     => 'sometimes|string|max:255',
            'email'    => 'sometimes|email|max:255',
            'senha'    => 'sometimes|string|min:6',
            'telefone' => 'sometimes|nullable|string|max:20',
            'perfil'   => 'sometimes|in:admin,financeiro,supervisor,vendedor,instalador,suporte',
            'comissao' => 'sometimes|nullable|numeric|min:0|max:100',
            'status'   => 'sometimes|in:ativo,inativo',
        ]);

        $data = $request->only(['nome', 'email', 'telefone', 'perfil', 'comissao', 'status']);

        // Verifica email unico se alterado
        if (isset($data['email'])) {
            $existing = $this->model->firstWhere(['email' => $data['email']], Auth::tenantId());
            if ($existing && (int)$existing['id'] !== $id) {
                Response::error('Este e-mail ja esta cadastrado.', 422);
            }
        }

        // Hash senha se fornecida
        if ($request->input('senha')) {
            $data['senha'] = password_hash($request->input('senha'), PASSWORD_BCRYPT, ['cost' => 12]);
        }

        $user = $this->model->update($id, $data, Auth::tenantId());
        Response::success($user, 'Usuario atualizado com sucesso.');
    }

    public function destroy(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');

        if ($id === Auth::id()) {
            Response::error('Voce nao pode desativar sua propria conta.', 403);
        }

        $this->model->findOrFail($id, Auth::tenantId());
        $this->model->softDelete($id, Auth::tenantId(), 'inativo');
        Response::success(null, 'Usuario desativado com sucesso.');
    }
}
