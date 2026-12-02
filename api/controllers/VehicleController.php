<?php

namespace Controllers;

use Core\Auth;
use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;
use Core\Validator;
use Models\Vehicle;
use Services\Tracking\TraccarClientFactory;

class VehicleController
{
    private Vehicle $model;

    public function __construct()
    {
        $this->model = new Vehicle();
    }

    public function index(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $page = max(1, (int)$request->query('page', 1));
        $perPage = max(1, min(100, (int)$request->query('per_page', 15)));
        $search = $request->query('search');
        $status = $request->query('status');
        $clientId = $request->query('client_id');

        $db = Database::getInstance();
        $conditions = ["v.tenant_id = ?"];
        $bindings = [$tenantId];

        if ($search) {
            $conditions[] = "(v.placa LIKE ? OR v.modelo LIKE ? OR v.marca LIKE ?)";
            $bindings = array_merge($bindings, ["%{$search}%", "%{$search}%", "%{$search}%"]);
        }
        if ($status) {
            $conditions[] = "v.status = ?";
            $bindings[] = $status;
        }
        if ($clientId) {
            $conditions[] = "v.client_id = ?";
            $bindings[] = $clientId;
        }

        $where = 'WHERE ' . implode(' AND ', $conditions);

        // Count
        $stmt = $db->prepare("SELECT COUNT(*) FROM vehicles v {$where}");
        $stmt->execute($bindings);
        $total = (int)$stmt->fetchColumn();

        // Fetch with client join
        $offset = ($page - 1) * $perPage;
        $sql = "SELECT v.*, c.nome as client_nome, c.cpf_cnpj as client_cpf_cnpj
                FROM vehicles v
                LEFT JOIN clients c ON c.id = v.client_id
                {$where}
                ORDER BY v.placa ASC
                LIMIT {$perPage} OFFSET {$offset}";

        $stmt = $db->prepare($sql);
        $stmt->execute($bindings);
        $items = $stmt->fetchAll();

        Response::paginated($items, $total, $page, $perPage);
    }

    public function store(Request $request, Router $router): void
    {
        Validator::check($request->all(), [
            'client_id'      => 'nullable|integer',
            'placa'          => 'required|string|max:10',
            'marca'          => 'nullable|string|max:100',
            'modelo'         => 'nullable|string|max:100',
            'ano'            => 'nullable|string',
            'ano_fabricacao' => 'nullable|string',
            'ano_modelo'     => 'nullable|string',
            'cor'            => 'nullable|string|max:30',
            'municipio'      => 'nullable|string|max:100',
            'uf'             => 'nullable|string|max:2',
            'chassi'         => 'nullable|string|max:50',
            'renavam'        => 'nullable|string|max:20',
            'tipo'           => 'nullable|string|max:50',
            'tipo_veiculo'   => 'nullable|string|max:50',
            'combustivel'    => 'nullable|string|max:50',
        ]);

        // Verificar limite de veiculos do plano
        $db = Database::getInstance();
        $tenantId = Auth::tenantId();
        $stmt = $db->prepare(
            "SELECT pp.max_veiculos, pp.nome as plano_nome
             FROM tenants t
             JOIN platform_plans pp ON pp.id = t.platform_plan_id
             WHERE t.id = ?"
        );
        $stmt->execute([$tenantId]);
        $plano = $stmt->fetch();

        if ($plano) {
            $stmt = $db->prepare("SELECT COUNT(*) FROM vehicles WHERE tenant_id = ? AND status != 'cancelado'");
            $stmt->execute([$tenantId]);
            $veiculosAtivos = (int)$stmt->fetchColumn();

            if ($veiculosAtivos >= (int)$plano['max_veiculos']) {
                Response::error(
                    "Limite de veiculos atingido. Seu plano ({$plano['plano_nome']}) permite ate {$plano['max_veiculos']} veiculos. Voce ja tem {$veiculosAtivos} cadastrados. Entre em contato com o suporte para fazer upgrade.",
                    422
                );
            }
        }

        $data = $request->only([
            'client_id', 'placa', 'marca', 'modelo', 'ano', 'ano_fabricacao', 'ano_modelo',
            'cor', 'municipio', 'uf', 'chassi', 'renavam', 'tipo', 'tipo_veiculo', 'combustivel',
        ]);
        $data['tenant_id'] = $tenantId;
        $data['status'] = 'ativo';

        // Trunca anos a 4 chars
        foreach (['ano', 'ano_fabricacao', 'ano_modelo'] as $anoField) {
            if (!empty($data[$anoField])) {
                $data[$anoField] = substr((string)$data[$anoField], 0, 4);
            }
        }
        // ano = ano_fabricacao se vazio
        if (empty($data['ano']) && !empty($data['ano_fabricacao'])) {
            $data['ano'] = $data['ano_fabricacao'];
        }

        // client_id nullable
        if (empty($data['client_id'])) {
            $data['client_id'] = null;
        }

        $vehicle = $this->model->create($data);
        Response::success($vehicle, 'Veiculo criado com sucesso.', 201);
    }

    public function show(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $vehicle = $this->model->findOrFail($id, Auth::tenantId());

        // Carrega client
        $db = Database::getInstance();
        $stmt = $db->prepare("SELECT id, nome, cpf_cnpj, telefone FROM clients WHERE id = ?");
        $stmt->execute([$vehicle['client_id']]);
        $vehicle['client'] = $stmt->fetch() ?: null;

        // Carrega device assignments ativos
        $stmt = $db->prepare(
            "SELECT da.*, d.imei, d.modelo as device_modelo
             FROM device_assignments da
             LEFT JOIN devices d ON d.id = da.device_id
             WHERE da.vehicle_id = ? AND da.tenant_id = ?
             ORDER BY da.created_at DESC"
        );
        $stmt->execute([$id, Auth::tenantId()]);
        $vehicle['device_assignments'] = $stmt->fetchAll();

        Response::success($vehicle);
    }

    public function update(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());

        $data = $request->only([
            'client_id', 'placa', 'marca', 'modelo', 'ano', 'ano_fabricacao', 'ano_modelo',
            'cor', 'municipio', 'uf', 'chassi', 'renavam', 'tipo', 'tipo_veiculo', 'combustivel', 'status',
        ]);

        // Trunca anos a 4 chars
        foreach (['ano', 'ano_fabricacao', 'ano_modelo'] as $anoField) {
            if (!empty($data[$anoField])) {
                $data[$anoField] = substr((string)$data[$anoField], 0, 4);
            }
        }

        $vehicle = $this->model->update($id, $data, Auth::tenantId());
        Response::success($vehicle, 'Veiculo atualizado com sucesso.');
    }

    public function destroy(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $vehicle = $this->model->findOrFail($id, Auth::tenantId());
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();
        $action = $request->query('action', 'inativar');

        switch ($action) {
            case 'inativar':
                $this->model->update($id, ['status' => 'inativo'], $tenantId);
                Response::success(null, 'Veiculo inativado com sucesso.');
                break;

            case 'excluir':
                // Remove assignments
                $db->prepare("DELETE FROM device_assignments WHERE vehicle_id = ? AND tenant_id = ?")
                    ->execute([$id, $tenantId]);
                // Remove veiculo
                $db->prepare("DELETE FROM vehicles WHERE id = ? AND tenant_id = ?")
                    ->execute([$id, $tenantId]);
                Response::success(null, 'Veiculo excluido do banco com sucesso.');
                break;

            case 'excluir_api':
                $idTraccar = $vehicle['id_traccar'] ?? null;

                // Remove do banco local
                $db->prepare("DELETE FROM device_assignments WHERE vehicle_id = ? AND tenant_id = ?")
                    ->execute([$id, $tenantId]);
                $db->prepare("DELETE FROM vehicles WHERE id = ? AND tenant_id = ?")
                    ->execute([$id, $tenantId]);

                // Remove da plataforma API
                $apiMsg = '';
                if ($idTraccar) {
                    $apiMsg = $this->deleteFromPlatform($tenantId, $idTraccar, $db);
                } else {
                    $apiMsg = ' (sem id_traccar, nao removido da plataforma)';
                }

                Response::success(null, 'Veiculo excluido do banco e plataforma.' . $apiMsg);
                break;

            default:
                Response::error('Acao invalida.', 422);
        }
    }

    /**
     * Remove device da plataforma de rastreamento (TrackMax/Traccar)
     * via TraccarClientFactory (1 cliente unico por tenant).
     */
    private function deleteFromPlatform(int $tenantId, $idTraccar, \PDO $db): string
    {
        $traccar = TraccarClientFactory::forTenant($tenantId);
        if (!$traccar) {
            return ' (empresa em modo manual ou sem config api, nao removido da plataforma)';
        }

        $res = $traccar->deleteDevice((string)$idTraccar);
        $httpCode = $res['http_code'] ?? 0;

        if ($httpCode >= 200 && $httpCode < 300) {
            return ' (removido da plataforma com sucesso)';
        }
        return " (erro ao remover da plataforma: HTTP {$httpCode})";
    }
}
