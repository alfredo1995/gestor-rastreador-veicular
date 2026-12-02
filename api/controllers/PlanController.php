<?php

namespace Controllers;

use Core\Auth;
use Core\Request;
use Core\Response;
use Core\Router;
use Core\Validator;
use Models\Plan;

class PlanController
{
    private Plan $model;

    public function __construct()
    {
        $this->model = new Plan();
    }

    public function index(Request $request, Router $router): void
    {
        $options = [
            'tenant_id'      => Auth::tenantId(),
            'page'           => $request->query('page', 1),
            'per_page'       => $request->query('per_page', 15),
            'search'         => $request->query('search'),
            'search_columns' => ['nome'],
            'order_by'       => 'nome ASC',
            'where'          => [],
        ];

        if ($request->query('status')) {
            $options['where'][] = ['status', $request->query('status')];
        }

        $result = $this->model->paginate($options);

        // Enriquecer itens com labels
        foreach ($result['items'] as &$item) {
            $item['promocional_label'] = !empty($item['promocional']) ? 'Sim' : 'Nao';
        }

        Response::paginated($result['items'], $result['total'], $result['page'], $result['perPage']);
    }

    public function store(Request $request, Router $router): void
    {
        Validator::check($request->all(), [
            'nome'               => 'required|string|max:255',
            'descricao'          => 'nullable|string',
            'valor'              => 'required|numeric|min:0',
            'periodicidade'      => 'nullable|in:semanal,quinzenal,mensal,bimestral,trimestral,semestral,anual',
            'tempo_contrato'     => 'nullable|integer|min:0',
            'modelo_contrato_id' => 'nullable|integer',
            'carencia_dias'      => 'nullable|integer|min:0',
            'promocional'        => 'nullable|in:0,1',
        ]);

        $data = $request->only([
            'nome', 'descricao', 'valor', 'periodicidade', 'tempo_contrato',
            'modelo_contrato_id', 'carencia_dias', 'promocional',
        ]);
        $data['tenant_id'] = Auth::tenantId();
        $data['status'] = 'ativo';

        $plan = $this->model->create($data);
        Response::success($plan, 'Plano criado com sucesso.', 201);
    }

    public function show(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $plan = $this->model->findOrFail($id, Auth::tenantId());
        Response::success($plan);
    }

    public function update(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());

        $data = $request->only([
            'nome', 'descricao', 'valor', 'periodicidade', 'tempo_contrato',
            'modelo_contrato_id', 'carencia_dias', 'promocional', 'status',
        ]);
        $plan = $this->model->update($id, $data, Auth::tenantId());
        Response::success($plan, 'Plano atualizado com sucesso.');
    }

    public function destroy(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());
        $this->model->softDelete($id, Auth::tenantId(), 'inativo');
        Response::success(null, 'Plano desativado.');
    }
}
