<?php

namespace Controllers;

use Core\Auth;
use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;
use Core\Validator;
use Models\Device;
use Models\DeviceAssignment;

class DeviceController
{
    private Device $model;

    public function __construct()
    {
        $this->model = new Device();
    }

    public function index(Request $request, Router $router): void
    {
        $options = [
            'tenant_id'      => Auth::tenantId(),
            'page'           => $request->query('page', 1),
            'per_page'       => $request->query('per_page', 15),
            'search'         => $request->query('search'),
            'search_columns' => ['imei', 'identificador', 'modelo', 'fabricante', 'fornecedor', 'tecnologia'],
            'order_by'       => 'created_at DESC',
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
            'imei'            => 'required|string|max:20',
            'identificador'   => 'nullable|string|max:50',
            'device_model_id' => 'nullable|integer',
            'modelo'          => 'nullable|string|max:50',
            'fabricante'      => 'nullable|string|max:50',
            'tecnologia'      => 'nullable|string|max:50',
            'comodato'        => 'nullable',
            'fornecedor'      => 'nullable|string|max:100',
            'data_compra'     => 'nullable|date',
            'valor'           => 'nullable|numeric|min:0',
            'com_chip'        => 'nullable',
            'contingencia'    => 'nullable|string|max:100',
            'lote'            => 'nullable|string|max:50',
            'observacoes'     => 'nullable|string',
        ]);

        $data = $request->only([
            'imei', 'identificador', 'device_model_id', 'modelo', 'fabricante',
            'tecnologia', 'comodato', 'fornecedor', 'data_compra', 'valor',
            'com_chip', 'contingencia', 'lote', 'observacoes',
        ]);
        $data['tenant_id'] = Auth::tenantId();
        $data['status'] = 'estoque';
        $data['comodato'] = !empty($data['comodato']) && $data['comodato'] !== '0' && $data['comodato'] !== 'nao' ? 1 : 0;
        $data['com_chip'] = !empty($data['com_chip']) && $data['com_chip'] !== '0' && $data['com_chip'] !== 'nao' ? 1 : 0;

        $device = $this->model->create($data);
        Response::success($device, 'Dispositivo criado com sucesso.', 201);
    }

    public function show(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $device = $this->model->findOrFail($id, Auth::tenantId());

        // Carrega assignments com veiculo e cliente
        $db = Database::getInstance();
        $stmt = $db->prepare(
            "SELECT da.*, v.placa, v.modelo as veiculo_modelo, c.nome as client_nome
             FROM device_assignments da
             LEFT JOIN vehicles v ON v.id = da.vehicle_id
             LEFT JOIN clients c ON c.id = v.client_id
             WHERE da.device_id = ? AND da.tenant_id = ?
             ORDER BY da.created_at DESC"
        );
        $stmt->execute([$id, Auth::tenantId()]);
        $device['assignments'] = $stmt->fetchAll();

        Response::success($device);
    }

    public function update(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());

        $data = $request->only([
            'imei', 'identificador', 'device_model_id', 'modelo', 'fabricante',
            'tecnologia', 'comodato', 'fornecedor', 'data_compra', 'valor',
            'com_chip', 'contingencia', 'lote', 'observacoes', 'status',
        ]);

        if (array_key_exists('comodato', $data)) {
            $data['comodato'] = !empty($data['comodato']) && $data['comodato'] !== '0' && $data['comodato'] !== 'nao' ? 1 : 0;
        }
        if (array_key_exists('com_chip', $data)) {
            $data['com_chip'] = !empty($data['com_chip']) && $data['com_chip'] !== '0' && $data['com_chip'] !== 'nao' ? 1 : 0;
        }

        $device = $this->model->update($id, $data, Auth::tenantId());
        Response::success($device, 'Dispositivo atualizado com sucesso.');
    }

    public function destroy(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());
        $this->model->softDelete($id, Auth::tenantId(), 'cancelado');
        Response::success(null, 'Dispositivo cancelado com sucesso.');
    }

    public function assign(Request $request, Router $router): void
    {
        $deviceId = (int)$router->getParam('id');
        $this->model->findOrFail($deviceId, Auth::tenantId());

        Validator::check($request->all(), [
            'vehicle_id'      => 'required|integer|exists:vehicles,id',
            'chip_id'         => 'nullable|integer',
            'data_instalacao' => 'required|date',
        ]);

        $tenantId = Auth::tenantId();
        $db = Database::getInstance();

        // Desativa assignment ativo anterior deste device
        $db->prepare(
            "UPDATE device_assignments SET status = 'removido', data_remocao = NOW(), updated_at = NOW()
             WHERE device_id = ? AND tenant_id = ? AND status = 'ativo'"
        )->execute([$deviceId, $tenantId]);

        // Cria novo assignment
        $assignment = new DeviceAssignment();
        $result = $assignment->create([
            'tenant_id'       => $tenantId,
            'device_id'       => $deviceId,
            'vehicle_id'      => $request->input('vehicle_id'),
            'chip_id'         => $request->input('chip_id'),
            'data_instalacao' => $request->input('data_instalacao'),
            'status'          => 'ativo',
        ]);

        // Atualiza status do device
        $this->model->update($deviceId, ['status' => 'instalado'], $tenantId);

        Response::success($result, 'Dispositivo vinculado com sucesso.', 201);
    }
}
