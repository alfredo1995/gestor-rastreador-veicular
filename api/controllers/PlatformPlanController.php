<?php

namespace Controllers;

use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;
use Core\Validator;
use Models\PlatformPlan;

class PlatformPlanController
{
    private PlatformPlan $model;

    public function __construct()
    {
        $this->model = new PlatformPlan();
    }

    public function index(Request $request, Router $router): void
    {
        $page = max(1, (int)$request->query('page', 1));
        $perPage = max(1, min(100, (int)$request->query('per_page', 50)));
        $plataforma = $request->query('plataforma');

        $db = Database::getInstance();
        $conditions = [];
        $bindings = [];

        if ($plataforma) {
            $conditions[] = "plataforma = ?";
            $bindings[] = $plataforma;
        }

        $where = !empty($conditions) ? 'WHERE ' . implode(' AND ', $conditions) : '';

        $stmt = $db->prepare("SELECT COUNT(*) FROM platform_plans {$where}");
        $stmt->execute($bindings);
        $total = (int)$stmt->fetchColumn();

        $offset = ($page - 1) * $perPage;
        $sql = "SELECT pp.*,
                    (SELECT COUNT(*) FROM tenants WHERE platform_plan_id = pp.id) as tenants_count
                FROM platform_plans pp {$where}
                ORDER BY pp.plataforma ASC, pp.max_veiculos ASC
                LIMIT {$perPage} OFFSET {$offset}";

        $stmt = $db->prepare($sql);
        $stmt->execute($bindings);
        $items = $stmt->fetchAll();

        Response::paginated($items, $total, $page, $perPage);
    }

    public function store(Request $request, Router $router): void
    {
        Validator::check($request->all(), [
            'plataforma'       => 'required|in:trackmax,traccar',
            'nome'             => 'required|string|max:255',
            'max_veiculos'     => 'required|integer',
            'valor'            => 'required|numeric',
            'valor_por_veiculo'=> 'nullable|numeric',
        ]);

        $data = $request->only(['plataforma', 'nome', 'max_veiculos', 'valor', 'valor_por_veiculo']);
        $data['status'] = 'ativo';

        if (empty($data['valor_por_veiculo']) && $data['max_veiculos'] > 0) {
            $data['valor_por_veiculo'] = round($data['valor'] / $data['max_veiculos'], 2);
        }

        $plan = $this->model->create($data);
        Response::success($plan, 'Plano criado com sucesso.', 201);
    }

    public function show(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $plan = $this->model->findOrFail($id);

        $db = Database::getInstance();
        $stmt = $db->prepare("SELECT id, empresa_nome, status FROM tenants WHERE platform_plan_id = ?");
        $stmt->execute([$id]);
        $plan['tenants'] = $stmt->fetchAll();

        Response::success($plan);
    }

    public function update(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id);

        $data = $request->only(['plataforma', 'nome', 'max_veiculos', 'valor', 'valor_por_veiculo', 'status']);

        if (isset($data['valor']) && isset($data['max_veiculos']) && $data['max_veiculos'] > 0) {
            if (empty($data['valor_por_veiculo'])) {
                $data['valor_por_veiculo'] = round($data['valor'] / $data['max_veiculos'], 2);
            }
        }

        $plan = $this->model->update($id, $data);
        Response::success($plan, 'Plano atualizado com sucesso.');
    }

    public function destroy(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id);

        $db = Database::getInstance();
        $stmt = $db->prepare("SELECT COUNT(*) FROM tenants WHERE platform_plan_id = ?");
        $stmt->execute([$id]);
        $count = (int)$stmt->fetchColumn();

        if ($count > 0) {
            Response::error("Nao e possivel remover. {$count} empresa(s) usam este plano.", 422);
        }

        $this->model->delete($id);
        Response::success(null, 'Plano removido.');
    }
}
