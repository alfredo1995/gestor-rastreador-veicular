<?php

namespace Controllers;

use Core\Auth;
use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;
use Core\Validator;
use Models\ContractTemplate;

class ContractController
{
    private ContractTemplate $model;

    public function __construct()
    {
        $this->model = new ContractTemplate();
    }

    public function index(Request $request, Router $router): void
    {
        $result = $this->model->paginate([
            'tenant_id' => Auth::tenantId(),
            'page'      => $request->query('page', 1),
            'per_page'  => $request->query('per_page', 15),
            'search'    => $request->query('search'),
            'search_columns' => ['nome', 'referencia'],
            'order_by'  => 'nome ASC',
        ]);
        Response::paginated($result['items'], $result['total'], $result['page'], $result['perPage']);
    }

    public function store(Request $request, Router $router): void
    {
        Validator::check($request->all(), [
            'nome'       => 'required|string|max:255',
            'referencia' => 'nullable|string|max:50',
            'conteudo'   => 'required|string',
        ]);

        $data = $request->only(['nome', 'referencia', 'conteudo']);
        $data['tenant_id'] = Auth::tenantId();

        $template = $this->model->create($data);
        Response::success($template, 'Modelo de contrato criado.', 201);
    }

    public function show(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $template = $this->model->findOrFail($id, Auth::tenantId());
        Response::success($template);
    }

    public function update(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());

        $data = $request->only(['nome', 'referencia', 'conteudo']);
        $template = $this->model->update($id, $data, Auth::tenantId());
        Response::success($template, 'Modelo atualizado.');
    }

    public function destroy(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());
        $this->model->delete($id, Auth::tenantId());
        Response::success(null, 'Modelo removido.');
    }

    /**
     * POST /contracts/{id}/generate - Gera contrato para um cliente
     * Substitui variaveis: {cliente_nome}, {cpf_cnpj}, {placa}, {valor}, {data}, etc
     */
    public function generate(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $template = $this->model->findOrFail($id, Auth::tenantId());

        Validator::check($request->all(), [
            'client_id' => 'required|integer|exists:clients,id',
        ]);

        $db = Database::getInstance();
        $clientId = (int)$request->input('client_id');

        // Busca dados do cliente
        $stmt = $db->prepare("SELECT * FROM clients WHERE id = ? AND tenant_id = ?");
        $stmt->execute([$clientId, Auth::tenantId()]);
        $client = $stmt->fetch();

        if (!$client) {
            Response::error('Cliente nao encontrado.', 404);
        }

        // Busca veiculo principal
        $stmt = $db->prepare("SELECT * FROM vehicles WHERE client_id = ? AND tenant_id = ? AND status = 'ativo' LIMIT 1");
        $stmt->execute([$clientId, Auth::tenantId()]);
        $vehicle = $stmt->fetch();

        // Busca tenant
        $stmt = $db->prepare("SELECT * FROM tenants WHERE id = ?");
        $stmt->execute([Auth::tenantId()]);
        $tenant = $stmt->fetch();

        // Substitui variaveis no conteudo
        $vars = [
            '{cliente_nome}'    => $client['nome'] ?? '',
            '{cpf_cnpj}'        => $client['cpf_cnpj'] ?? '',
            '{telefone}'        => $client['telefone'] ?? '',
            '{email}'           => $client['email'] ?? '',
            '{endereco}'        => $client['endereco'] ?? '',
            '{bairro}'          => $client['bairro'] ?? '',
            '{cidade}'          => $client['cidade'] ?? '',
            '{estado}'          => $client['estado'] ?? '',
            '{cep}'             => $client['cep'] ?? '',
            '{valor_mensal}'    => number_format((float)($client['valor_mensal'] ?? 0), 2, ',', '.'),
            '{forma_pagamento}' => $client['forma_pagamento'] ?? '',
            '{placa}'           => $vehicle['placa'] ?? '',
            '{veiculo_marca}'   => $vehicle['marca'] ?? '',
            '{veiculo_modelo}'  => $vehicle['modelo'] ?? '',
            '{veiculo_ano}'     => $vehicle['ano'] ?? '',
            '{veiculo_cor}'     => $vehicle['cor'] ?? '',
            '{chassi}'          => $vehicle['chassi'] ?? '',
            '{empresa_nome}'    => $tenant['empresa_nome'] ?? '',
            '{empresa_cnpj}'    => $tenant['cnpj'] ?? '',
            '{data_atual}'      => date('d/m/Y'),
            '{data_extenso}'    => strftime('%d de %B de %Y'),
        ];

        $conteudo = str_replace(array_keys($vars), array_values($vars), $template['conteudo']);

        // Gera token unico e salva contrato na tabela contracts
        $token = bin2hex(random_bytes(32));
        $expiresAt = date('Y-m-d H:i:s', strtotime('+30 days'));

        $stmt = $db->prepare(
            "INSERT INTO contracts (tenant_id, template_id, client_id, conteudo, token, status, expires_at, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, 'pendente', ?, NOW(), NOW())"
        );
        $stmt->execute([Auth::tenantId(), $id, $clientId, $conteudo, $token, $expiresAt]);
        $contractId = $db->lastInsertId();

        Response::success([
            'contract_id'   => (int)$contractId,
            'template_id'   => $id,
            'template_nome' => $template['nome'],
            'client_id'     => $clientId,
            'client_nome'   => $client['nome'],
            'token'         => $token,
            'sign_url'      => '/api/contracts/sign/' . $token,
            'expires_at'    => $expiresAt,
            'conteudo'      => $conteudo,
        ]);
    }

    /**
     * GET /contracts/sign/{token} - Pagina publica de assinatura (retorna dados do contrato)
     * Rota PUBLICA (sem auth)
     */
    public function signPage(Request $request, Router $router): void
    {
        $token = $router->getParam('token');
        $db = Database::getInstance();

        $stmt = $db->prepare(
            "SELECT c.*, ct.nome as template_nome, cl.nome as client_nome, cl.cpf_cnpj, t.empresa_nome
             FROM contracts c
             LEFT JOIN contract_templates ct ON ct.id = c.template_id
             LEFT JOIN clients cl ON cl.id = c.client_id
             LEFT JOIN tenants t ON t.id = c.tenant_id
             WHERE c.token = ?"
        );
        $stmt->execute([$token]);
        $contract = $stmt->fetch();

        if (!$contract) {
            Response::error('Contrato nao encontrado.', 404);
        }

        if ($contract['status'] === 'assinado') {
            Response::success([
                'status'      => 'assinado',
                'assinado_em' => $contract['assinado_em'],
                'message'     => 'Este contrato ja foi assinado.',
            ]);
            return;
        }

        if ($contract['status'] === 'expirado' || ($contract['expires_at'] && strtotime($contract['expires_at']) < time())) {
            Response::error('Este contrato expirou.', 410);
        }

        if ($contract['status'] === 'cancelado') {
            Response::error('Este contrato foi cancelado.', 410);
        }

        Response::success([
            'contract_id'   => (int)$contract['id'],
            'empresa'       => $contract['empresa_nome'],
            'template'      => $contract['template_nome'],
            'client_nome'   => $contract['client_nome'],
            'client_cpf'    => $contract['cpf_cnpj'],
            'conteudo'      => $contract['conteudo'],
            'status'        => $contract['status'],
            'expires_at'    => $contract['expires_at'],
        ]);
    }

    /**
     * POST /contracts/sign/{token} - Assinar contrato digitalmente
     * Rota PUBLICA (sem auth)
     */
    public function sign(Request $request, Router $router): void
    {
        $token = $router->getParam('token');
        $db = Database::getInstance();

        $stmt = $db->prepare("SELECT * FROM contracts WHERE token = ?");
        $stmt->execute([$token]);
        $contract = $stmt->fetch();

        if (!$contract) {
            Response::error('Contrato nao encontrado.', 404);
        }

        if ($contract['status'] === 'assinado') {
            Response::error('Este contrato ja foi assinado.', 422);
        }

        if ($contract['status'] !== 'pendente') {
            Response::error('Este contrato nao pode ser assinado.', 422);
        }

        if ($contract['expires_at'] && strtotime($contract['expires_at']) < time()) {
            $db->prepare("UPDATE contracts SET status = 'expirado', updated_at = NOW() WHERE id = ?")
                ->execute([$contract['id']]);
            Response::error('Este contrato expirou.', 410);
        }

        Validator::check($request->all(), [
            'nome' => 'required|string|max:255',
            'cpf'  => 'required|string|max:20',
        ]);

        $ip = $_SERVER['REMOTE_ADDR'] ?? $_SERVER['HTTP_X_FORWARDED_FOR'] ?? 'unknown';

        $db->prepare(
            "UPDATE contracts SET status = 'assinado', assinado_em = NOW(), assinatura_ip = ?,
             assinatura_nome = ?, assinatura_cpf = ?, updated_at = NOW() WHERE id = ?"
        )->execute([
            $ip,
            $request->input('nome'),
            $request->input('cpf'),
            $contract['id'],
        ]);

        Response::success([
            'contract_id' => (int)$contract['id'],
            'status'      => 'assinado',
            'assinado_em' => date('Y-m-d H:i:s'),
        ], 'Contrato assinado com sucesso.');
    }

    /**
     * GET /contracts/signed - Lista contratos gerados/assinados (admin)
     */
    public function signed(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();
        $page = max(1, (int)$request->query('page', 1));
        $perPage = max(1, min(100, (int)$request->query('per_page', 15)));
        $offset = ($page - 1) * $perPage;
        $status = $request->query('status');

        $conditions = ["c.tenant_id = ?"];
        $bindings = [$tenantId];

        if ($status) {
            $conditions[] = "c.status = ?";
            $bindings[] = $status;
        }

        $where = 'WHERE ' . implode(' AND ', $conditions);

        $stmt = $db->prepare("SELECT COUNT(*) FROM contracts c {$where}");
        $stmt->execute($bindings);
        $total = (int)$stmt->fetchColumn();

        $stmt = $db->prepare(
            "SELECT c.id, c.template_id, c.client_id, c.token, c.status,
                    c.assinado_em, c.assinatura_nome, c.expires_at, c.created_at,
                    cl.nome as client_nome, ct.nome as template_nome
             FROM contracts c
             LEFT JOIN clients cl ON cl.id = c.client_id
             LEFT JOIN contract_templates ct ON ct.id = c.template_id
             {$where}
             ORDER BY c.created_at DESC
             LIMIT {$perPage} OFFSET {$offset}"
        );
        $stmt->execute($bindings);

        Response::paginated($stmt->fetchAll(), $total, $page, $perPage);
    }

    /**
     * POST /contracts/{id}/send-whatsapp - Envia contrato via WhatsApp
     */
    public function sendWhatsApp(Request $request, Router $router): void
    {
        $contractId = (int)$router->getParam('id');
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();

        // Busca contrato
        $stmt = $db->prepare(
            "SELECT c.*, cl.nome as client_nome, cl.telefone as client_telefone
             FROM contracts c
             LEFT JOIN clients cl ON cl.id = c.client_id
             WHERE c.id = ? AND c.tenant_id = ?"
        );
        $stmt->execute([$contractId, $tenantId]);
        $contract = $stmt->fetch();

        if (!$contract) {
            Response::error('Contrato nao encontrado.', 404);
        }

        $telefone = $request->input('telefone') ?: $contract['client_telefone'];
        if (empty($telefone)) {
            Response::error('Telefone do cliente nao informado.', 422);
        }

        $signUrl = $request->input('base_url', '') . '/api/contracts/sign/' . $contract['token'];

        $texto = "Ola {$contract['client_nome']}!\n\n"
            . "Seu contrato esta disponivel para assinatura digital.\n"
            . "Acesse o link abaixo para visualizar e assinar:\n\n"
            . "{$signUrl}\n\n"
            . "O link expira em " . date('d/m/Y', strtotime($contract['expires_at'])) . ".";

        // Enfileira no WhatsApp
        $db->prepare(
            "INSERT INTO whatsapp_queue (tenant_id, numero, cliente_nome, texto, status, created_at)
             VALUES (?, ?, ?, ?, 'pendente', NOW())"
        )->execute([$tenantId, $telefone, $contract['client_nome'], $texto]);

        Response::success([
            'contract_id' => $contractId,
            'telefone'    => $telefone,
            'sign_url'    => $signUrl,
        ], 'Contrato enfileirado para envio via WhatsApp.');
    }
}
