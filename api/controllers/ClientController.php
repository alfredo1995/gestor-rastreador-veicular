<?php

namespace Controllers;

use Core\Auth;
use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;
use Core\Validator;
use Models\Client;

class ClientController
{
    private Client $model;

    public function __construct()
    {
        $this->model = new Client();
    }

    public function index(Request $request, Router $router): void
    {
        $options = [
            'tenant_id'      => Auth::tenantId(),
            'page'           => $request->query('page', 1),
            'per_page'       => $request->query('per_page', 15),
            'search'         => $request->query('search'),
            'search_columns' => ['nome', 'cpf_cnpj', 'telefone', 'whatsapp', 'email', 'cidade'],
            'order_by'       => 'nome ASC',
            'where'          => [],
        ];

        if ($request->query('status')) {
            $options['where'][] = ['status', $request->query('status')];
        }

        if ($request->query('tipo_cadastro')) {
            $options['where'][] = ['tipo_cadastro', $request->query('tipo_cadastro')];
        } else {
            // Por padrao, exclui ficticios (so mostra com filtro explicito)
            $options['where'][] = "(COALESCE(`clients`.`tipo_cadastro`, 'completo') != 'ficticio')";
        }

        $result = $this->model->paginate($options);
        Response::paginated($result['items'], $result['total'], $result['page'], $result['perPage']);
    }

    public function store(Request $request, Router $router): void
    {
        $tipoCadastro = $request->input('tipo_cadastro', 'completo');

        $rules = [
            'nome'           => 'required|string|max:255',
            'nome_fantasia'  => 'nullable|string|max:255',
            'telefone'       => 'nullable|string|max:20',
            'whatsapp'       => 'nullable|string|max:20',
            'telefone_fixo'  => 'nullable|string|max:20',
            'contato_emergencia'   => 'nullable|string|max:100',
            'telefone_emergencia'  => 'nullable|string|max:20',
            'email'          => 'nullable|email|max:255',
            'email_secundario' => 'nullable|email|max:255',
            'endereco'       => 'nullable|string|max:255',
            'numero_endereco' => 'nullable|string|max:20',
            'complemento'   => 'nullable|string|max:100',
            'bairro'         => 'nullable|string|max:100',
            'cidade'         => 'nullable|string|max:100',
            'estado'         => 'nullable|string|max:2',
            'cep'            => 'nullable|string|max:10',
            'pais'           => 'nullable|string|max:50',
            'usuario_plataforma' => 'nullable|string|max:100',
            'tipo_cadastro'  => 'nullable|in:completo,ficticio',
            'forma_pagamento' => 'nullable|in:boleto,pix,cartao,dinheiro,cortesia,em_teste',
            'periodicidade'  => 'nullable|in:semanal,quinzenal,mensal,bimestral,trimestral,semestral,anual',
            'valor_mensal'   => 'nullable|numeric|min:0',
            'desconto'       => 'nullable|numeric|min:0',
            'quant_veiculos' => 'nullable|integer|min:0',
            'vendedor_id'    => 'nullable|integer',
        ];

        // Para cadastro ficticio, cpf_cnpj e totalmente opcional
        if ($tipoCadastro === 'ficticio') {
            $rules['cpf_cnpj'] = 'nullable|string|max:20';
        } else {
            $rules['cpf_cnpj'] = 'nullable|string|max:20';
        }

        Validator::check($request->all(), $rules);

        $data = $request->only([
            'nome', 'nome_fantasia', 'cpf_cnpj', 'telefone', 'whatsapp', 'telefone_fixo',
            'contato_emergencia', 'telefone_emergencia',
            'email', 'email_secundario',
            'endereco', 'numero_endereco', 'complemento', 'bairro',
            'cidade', 'estado', 'cep', 'pais', 'referencia',
            'usuario_plataforma', 'tipo_cadastro',
            'forma_pagamento',
            'periodicidade', 'valor_mensal', 'desconto', 'quant_veiculos',
            'vendedor_id', 'modelo_contrato',
        ]);
        $data['tenant_id'] = Auth::tenantId();
        $data['status'] = 'ativo';

        $client = $this->model->create($data);

        // Registra ativacao inicial no historico
        $db = Database::getInstance();
        $db->prepare(
            "INSERT INTO client_status_history (tenant_id, client_id, status_anterior, status_novo, motivo, user_id, created_at)
             VALUES (?, ?, 'novo', 'ativo', 'Cadastro inicial', ?, NOW())"
        )->execute([Auth::tenantId(), $client['id'], Auth::id()]);

        // Registra venda automatica se tem vendedor (Kraft)
        if (!empty($data['vendedor_id'])) {
            $stmt = $db->prepare(
                "SELECT id FROM sellers WHERE user_id = ? AND tenant_id = ? AND status = 'ativo' LIMIT 1"
            );
            $stmt->execute([$data['vendedor_id'], Auth::tenantId()]);
            $seller = $stmt->fetch();

            if ($seller) {
                // Registra seller_sales
                $db->prepare(
                    "INSERT INTO seller_sales (tenant_id, seller_id, client_id, valor, data, created_at)
                     VALUES (?, ?, ?, ?, CURDATE(), NOW())"
                )->execute([
                    Auth::tenantId(),
                    $seller['id'],
                    $client['id'],
                    $data['valor_mensal'] ?? 0,
                ]);

                // Gera comissao automatica
                $stmt = $db->prepare("SELECT comissao FROM sellers WHERE id = ?");
                $stmt->execute([$seller['id']]);
                $comissaoPercent = (float)$stmt->fetchColumn();

                if ($comissaoPercent > 0 && ($data['valor_mensal'] ?? 0) > 0) {
                    $valorComissao = round((float)$data['valor_mensal'] * $comissaoPercent / 100, 2);
                    $db->prepare(
                        "INSERT INTO seller_commissions (tenant_id, seller_id, valor, status, data_receber, created_at)
                         VALUES (?, ?, ?, 'pendente', DATE_ADD(CURDATE(), INTERVAL 30 DAY), NOW())"
                    )->execute([Auth::tenantId(), $seller['id'], $valorComissao]);
                }
            }
        }

        Response::success($client, 'Cliente criado com sucesso.', 201);
    }

    public function show(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $client = $this->model->findOrFail($id, Auth::tenantId());

        // Carrega contagem de veiculos e faturas
        $db = Database::getInstance();

        $stmt = $db->prepare("SELECT COUNT(*) FROM vehicles WHERE client_id = ? AND tenant_id = ?");
        $stmt->execute([$id, Auth::tenantId()]);
        $client['vehicles_count'] = (int)$stmt->fetchColumn();

        $stmt = $db->prepare("SELECT COUNT(*) FROM invoices WHERE client_id = ? AND tenant_id = ?");
        $stmt->execute([$id, Auth::tenantId()]);
        $client['invoices_count'] = (int)$stmt->fetchColumn();

        Response::success($client);
    }

    public function update(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());

        Validator::check($request->all(), [
            'nome'           => 'sometimes|string|max:255',
            'nome_fantasia'  => 'sometimes|nullable|string|max:255',
            'cpf_cnpj'       => 'sometimes|nullable|string|max:20',
            'telefone'       => 'sometimes|nullable|string|max:20',
            'whatsapp'       => 'sometimes|nullable|string|max:20',
            'telefone_fixo'  => 'sometimes|nullable|string|max:20',
            'contato_emergencia'   => 'sometimes|nullable|string|max:100',
            'telefone_emergencia'  => 'sometimes|nullable|string|max:20',
            'email'          => 'sometimes|nullable|email|max:255',
            'email_secundario' => 'sometimes|nullable|email|max:255',
            'endereco'       => 'sometimes|nullable|string|max:255',
            'numero_endereco' => 'sometimes|nullable|string|max:20',
            'complemento'   => 'sometimes|nullable|string|max:100',
            'bairro'         => 'sometimes|nullable|string|max:100',
            'cidade'         => 'sometimes|nullable|string|max:100',
            'estado'         => 'sometimes|nullable|string|max:2',
            'cep'            => 'sometimes|nullable|string|max:10',
            'pais'           => 'sometimes|nullable|string|max:50',
            'usuario_plataforma' => 'sometimes|nullable|string|max:100',
            'tipo_cadastro'  => 'sometimes|in:completo,ficticio',
            'forma_pagamento' => 'sometimes|nullable|in:boleto,pix,cartao,dinheiro,cortesia,em_teste',
            'periodicidade'  => 'sometimes|nullable|in:semanal,quinzenal,mensal,bimestral,trimestral,semestral,anual',
            'valor_mensal'   => 'sometimes|nullable|numeric|min:0',
            'status'         => 'sometimes|in:ativo,inativo,suspenso,cancelado,inadimplente',
        ]);

        $data = $request->only([
            'nome', 'nome_fantasia', 'cpf_cnpj', 'telefone', 'whatsapp', 'telefone_fixo',
            'contato_emergencia', 'telefone_emergencia',
            'email', 'email_secundario',
            'endereco', 'numero_endereco', 'complemento', 'bairro',
            'cidade', 'estado', 'cep', 'pais', 'referencia',
            'usuario_plataforma', 'tipo_cadastro',
            'forma_pagamento',
            'periodicidade', 'valor_mensal', 'desconto', 'quant_veiculos',
            'vendedor_id', 'modelo_contrato', 'status',
        ]);

        $client = $this->model->update($id, $data, Auth::tenantId());
        Response::success($client, 'Cliente atualizado com sucesso.');
    }

    public function destroy(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $client = $this->model->findOrFail($id, Auth::tenantId());

        Validator::check($request->all(), [
            'motivo_tipo'    => 'required|string|max:50',
            'motivo_detalhe' => 'nullable|string|max:500',
        ]);

        $motivoTipo = $request->input('motivo_tipo', '');
        $motivoDetalhe = $request->input('motivo_detalhe', '');
        $motivo = $motivoTipo . ($motivoDetalhe ? ' - ' . $motivoDetalhe : '');

        // Registra no historico antes de excluir
        $db = Database::getInstance();
        $db->prepare(
            "INSERT INTO client_status_history (tenant_id, client_id, status_anterior, status_novo, motivo, motivo_tipo, user_id, created_at)
             VALUES (?, ?, ?, 'excluido', ?, ?, ?, NOW())"
        )->execute([
            Auth::tenantId(),
            $id,
            $client['status'] ?? 'ativo',
            $motivo,
            $motivoTipo,
            Auth::id(),
        ]);

        // Soft delete com status 'excluido'
        $this->model->softDelete($id, Auth::tenantId(), 'excluido');
        Response::success(null, 'Cliente excluido com sucesso.');
    }

    /**
     * GET /clients/check-duplicate?field=cpf_cnpj&value=xxx&exclude_id=yyy
     */
    public function checkDuplicate(Request $request, Router $router): void
    {
        $field = $request->query('field');
        $value = $request->query('value');
        $excludeId = $request->query('exclude_id');

        if (!in_array($field, ['cpf_cnpj', 'email'])) {
            Response::error('Campo invalido. Use cpf_cnpj ou email.', 422);
            return;
        }

        if (empty($value)) {
            Response::success(['exists' => false]);
            return;
        }

        $db = Database::getInstance();
        $sql = "SELECT id FROM clients WHERE {$field} = ? AND tenant_id = ?";
        $params = [$value, Auth::tenantId()];

        if ($excludeId) {
            $sql .= " AND id != ?";
            $params[] = (int)$excludeId;
        }

        $sql .= " LIMIT 1";

        $stmt = $db->prepare($sql);
        $stmt->execute($params);
        $exists = (bool)$stmt->fetch();

        Response::success(['exists' => $exists]);
    }

    /**
     * GET /clients/{id}/vehicles - Veiculos vinculados ao cliente
     */
    public function vehicles(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());

        $db = Database::getInstance();
        $stmt = $db->prepare(
            "SELECT id, placa, modelo, marca, cor, status
             FROM vehicles
             WHERE client_id = ? AND tenant_id = ?
             ORDER BY placa ASC"
        );
        $stmt->execute([$id, Auth::tenantId()]);

        Response::success($stmt->fetchAll());
    }

    /**
     * POST /clients/{id}/inactivate - Inativar cliente
     */
    public function inactivate(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $client = $this->model->findOrFail($id, Auth::tenantId());

        Validator::check($request->all(), [
            'motivo_tipo'    => 'required|in:inadimplente,servicos_cancelados,outros',
            'motivo_detalhe' => 'nullable|string|max:500',
            'status'         => 'nullable|in:inativo,suspenso,cancelado,inadimplente',
        ]);

        $motivoTipo = $request->input('motivo_tipo');
        $motivoDetalhe = $request->input('motivo_detalhe', '');
        $novoStatus = $request->input('status', 'inativo');
        $motivo = $motivoTipo . ($motivoDetalhe ? ' - ' . $motivoDetalhe : '');
        $statusAnterior = $client['status'] ?? 'ativo';

        // Registra no historico
        $db = Database::getInstance();
        $db->prepare(
            "INSERT INTO client_status_history (tenant_id, client_id, status_anterior, status_novo, motivo, motivo_tipo, user_id, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, NOW())"
        )->execute([
            Auth::tenantId(),
            $id,
            $statusAnterior,
            $novoStatus,
            $motivo,
            $motivoTipo,
            Auth::id(),
        ]);

        // Atualiza status
        $this->model->update($id, ['status' => $novoStatus], Auth::tenantId());

        Response::success(null, 'Status do cliente alterado com sucesso.');
    }

    /**
     * POST /clients/{id}/reactivate - Reativar cliente
     */
    public function reactivate(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $client = $this->model->findOrFail($id, Auth::tenantId());

        $statusAnterior = $client['status'] ?? 'inativo';

        // Registra no historico
        $db = Database::getInstance();
        $db->prepare(
            "INSERT INTO client_status_history (tenant_id, client_id, status_anterior, status_novo, motivo, user_id, created_at)
             VALUES (?, ?, ?, 'ativo', 'Reativacao manual', ?, NOW())"
        )->execute([
            Auth::tenantId(),
            $id,
            $statusAnterior,
            Auth::id(),
        ]);

        // Atualiza status
        $this->model->update($id, ['status' => 'ativo'], Auth::tenantId());

        Response::success(null, 'Cliente reativado com sucesso.');
    }

    /**
     * GET /clients/{id}/payments - Historico de pagamentos
     */
    public function payments(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());

        $db = Database::getInstance();
        $stmt = $db->prepare(
            "SELECT inv.id, inv.valor, inv.vencimento, inv.status, inv.created_at,
                    p.id as payment_id, p.valor as valor_pago, p.metodo, p.data_pagamento
             FROM invoices inv
             LEFT JOIN payments p ON p.invoice_id = inv.id
             WHERE inv.client_id = ? AND inv.tenant_id = ?
             ORDER BY inv.vencimento DESC"
        );
        $stmt->execute([$id, Auth::tenantId()]);

        Response::success($stmt->fetchAll());
    }

    /**
     * GET /clients/{id}/history - Historico de status (bloqueio/desbloqueio)
     */
    public function history(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());

        $db = Database::getInstance();
        $stmt = $db->prepare(
            "SELECT csh.*, u.nome as user_nome
             FROM client_status_history csh
             LEFT JOIN users u ON u.id = csh.user_id
             WHERE csh.client_id = ? AND csh.tenant_id = ?
             ORDER BY csh.created_at DESC"
        );
        $stmt->execute([$id, Auth::tenantId()]);

        Response::success($stmt->fetchAll());
    }

    /**
     * GET /clients/{id}/tickets - Historico de suporte
     */
    public function tickets(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());

        $db = Database::getInstance();
        $stmt = $db->prepare(
            "SELECT id, assunto, prioridade, status, created_at, updated_at
             FROM support_tickets
             WHERE client_id = ? AND tenant_id = ?
             ORDER BY created_at DESC"
        );
        $stmt->execute([$id, Auth::tenantId()]);

        Response::success($stmt->fetchAll());
    }

    /**
     * POST /clients/{id}/notes - Adicionar nota
     */
    public function addNote(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());

        Validator::check($request->all(), [
            'nota' => 'required|string',
        ]);

        $db = Database::getInstance();
        $stmt = $db->prepare(
            "INSERT INTO client_notes (tenant_id, client_id, user_id, nota, created_at)
             VALUES (?, ?, ?, ?, NOW())"
        );
        $stmt->execute([Auth::tenantId(), $id, Auth::id(), $request->input('nota')]);

        Response::success(null, 'Nota adicionada.', 201);
    }

    /**
     * GET /clients/{id}/notes - Listar notas
     */
    public function notes(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());

        $db = Database::getInstance();
        $stmt = $db->prepare(
            "SELECT cn.*, u.nome as user_nome
             FROM client_notes cn
             LEFT JOIN users u ON u.id = cn.user_id
             WHERE cn.client_id = ? AND cn.tenant_id = ?
             ORDER BY cn.created_at DESC"
        );
        $stmt->execute([$id, Auth::tenantId()]);

        Response::success($stmt->fetchAll());
    }
}
