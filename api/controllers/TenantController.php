<?php

namespace Controllers;

use Core\Auth;
use Core\Crypto;
use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;
use Core\Validator;
use Models\Tenant;
use Models\User;

class TenantController
{
    private Tenant $model;

    /**
     * Campos sensiveis cifrados via Core\Crypto antes de gravar.
     * Leitura faz maybeDecrypt no ponto de uso (ex: TraccarClientFactory).
     */
    private const ENCRYPTED_FIELDS = [
        'api_email', 'api_senha', 'api_token',
        'integ_whatsapp_token',
        'integ_billing_token',
        'integ_smtp_senha',
        'integ_sms_token',
    ];

    public function __construct()
    {
        $this->model = new Tenant();
    }

    /**
     * Cifra campos listados em ENCRYPTED_FIELDS antes de persistir.
     * Backward compatible: maybeEncrypt no-op em valor null/vazio/ja cifrado.
     */
    private function encryptSensitive(array $data): array
    {
        foreach (self::ENCRYPTED_FIELDS as $field) {
            if (array_key_exists($field, $data) && $data[$field] !== null && $data[$field] !== '') {
                $data[$field] = Crypto::maybeEncrypt((string)$data[$field]);
            }
        }
        return $data;
    }

    public function index(Request $request, Router $router): void
    {
        $page = max(1, (int)$request->query('page', 1));
        $perPage = max(1, min(100, (int)$request->query('per_page', 15)));
        $search = $request->query('search');
        $status = $request->query('status');

        $db = Database::getInstance();
        $conditions = [];
        $bindings = [];

        if ($search) {
            $conditions[] = "(t.empresa_nome LIKE ? OR t.cnpj LIKE ? OR t.email LIKE ?)";
            $bindings[] = "%{$search}%";
            $bindings[] = "%{$search}%";
            $bindings[] = "%{$search}%";
        }
        if ($status) {
            $conditions[] = "t.status = ?";
            $bindings[] = $status;
        }

        $where = !empty($conditions) ? 'WHERE ' . implode(' AND ', $conditions) : '';

        $stmt = $db->prepare("SELECT COUNT(*) FROM tenants t {$where}");
        $stmt->execute($bindings);
        $total = (int)$stmt->fetchColumn();

        $offset = ($page - 1) * $perPage;
        $sql = "SELECT t.*,
                    pp.nome as plano_nome, pp.plataforma, pp.max_veiculos, pp.valor as plano_valor,
                    (SELECT COUNT(*) FROM users WHERE tenant_id = t.id AND status = 'ativo') as users_count,
                    (SELECT COUNT(*) FROM clients WHERE tenant_id = t.id) as clients_count,
                    (SELECT COUNT(*) FROM vehicles WHERE tenant_id = t.id) as vehicles_count
                FROM tenants t
                LEFT JOIN platform_plans pp ON pp.id = t.platform_plan_id
                {$where}
                ORDER BY t.empresa_nome ASC
                LIMIT {$perPage} OFFSET {$offset}";

        $stmt = $db->prepare($sql);
        $stmt->execute($bindings);
        $items = $stmt->fetchAll();

        Response::paginated($items, $total, $page, $perPage);
    }

    public function store(Request $request, Router $router): void
    {
        Validator::check($request->all(), [
            'empresa_nome'  => 'required|string|max:255',
            'nome_fantasia' => 'nullable|string|max:255',
            'cnpj'          => 'required|string|max:20',
            'email'         => 'required|email|max:255',
            'telefone'      => 'nullable|string|max:20',
            'endereco'      => 'nullable|string|max:255',
            'cidade'        => 'nullable|string|max:100',
            'estado'        => 'nullable|string|max:2',
            'plano'         => 'nullable|string|max:50',
            // Admin inicial
            'admin_nome'    => 'required|string|max:255',
            'admin_email'   => 'required|email|max:255',
            'admin_senha'   => 'required|string|min:6',
        ]);

        $db = Database::getInstance();

        // Verifica CNPJ unico
        $stmt = $db->prepare("SELECT id FROM tenants WHERE cnpj = ?");
        $stmt->execute([$request->input('cnpj')]);
        if ($stmt->fetch()) {
            Response::error('CNPJ ja cadastrado.', 422, ['cnpj' => ['Este CNPJ ja esta em uso.']]);
        }

        // Cria tenant
        $tenantData = $request->only([
            'empresa_nome', 'nome_fantasia', 'cnpj', 'email', 'telefone',
            'endereco', 'bairro', 'cidade', 'estado', 'cep', 'plano',
            'site', 'dns_rastor',
            'platform_plan_id', 'modo_operacao',
            'api_plataforma', 'api_url', 'api_porta', 'api_email', 'api_senha', 'api_token',
            'api_verify_tls',
        ]);
        $tenantData['status'] = 'ativo';
        if (empty($tenantData['modo_operacao'])) {
            $tenantData['modo_operacao'] = 'manual';
        }
        $tenantData = $this->encryptSensitive($tenantData);

        $tenant = $this->model->create($tenantData);

        // Cria admin do tenant
        $userModel = new User();
        $userData = [
            'tenant_id' => $tenant['id'],
            'nome'      => $request->input('admin_nome'),
            'email'     => $request->input('admin_email'),
            'senha'     => password_hash($request->input('admin_senha'), PASSWORD_BCRYPT, ['cost' => 12]),
            'perfil'    => 'admin',
            'status'    => 'ativo',
        ];
        $admin = $userModel->create($userData);

        $tenant['admin'] = $admin;

        Response::success($tenant, 'Empresa criada com sucesso.', 201);
    }

    public function show(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $tenant = $this->model->findOrFail($id);

        $db = Database::getInstance();

        // Users count
        $stmt = $db->prepare("SELECT COUNT(*) FROM users WHERE tenant_id = ? AND status = 'ativo'");
        $stmt->execute([$id]);
        $tenant['users_count'] = (int)$stmt->fetchColumn();

        // Clients count
        $stmt = $db->prepare("SELECT COUNT(*) FROM clients WHERE tenant_id = ?");
        $stmt->execute([$id]);
        $tenant['clients_count'] = (int)$stmt->fetchColumn();

        // Vehicles count
        $stmt = $db->prepare("SELECT COUNT(*) FROM vehicles WHERE tenant_id = ?");
        $stmt->execute([$id]);
        $tenant['vehicles_count'] = (int)$stmt->fetchColumn();

        // Users list
        $stmt = $db->prepare("SELECT id, nome, email, perfil, status, last_login FROM users WHERE tenant_id = ? ORDER BY nome");
        $stmt->execute([$id]);
        $tenant['users'] = $stmt->fetchAll();

        Response::success($tenant);
    }

    public function update(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id);

        $data = $request->only([
            'empresa_nome', 'nome_fantasia', 'cnpj', 'email', 'telefone',
            'endereco', 'bairro', 'cidade', 'estado', 'cep', 'logo', 'plano',
            'site', 'dns_rastor',
            'platform_plan_id', 'status', 'modo_operacao',
            'api_plataforma', 'api_url', 'api_porta', 'api_email', 'api_senha', 'api_token',
            'api_verify_tls',
            'integ_whatsapp_url', 'integ_whatsapp_token', 'integ_whatsapp_session',
            'integ_billing_tipo', 'integ_billing_url', 'integ_billing_token',
            'integ_smtp_host', 'integ_smtp_porta', 'integ_smtp_usuario', 'integ_smtp_senha',
            'integ_smtp_criptografia', 'integ_smtp_remetente',
            'integ_sms_provedor', 'integ_sms_url', 'integ_sms_token', 'integ_sms_remetente',
            // portal_api_token NAO mais editavel diretamente: usar generatePortalToken
        ]);

        $data = $this->encryptSensitive($data);

        $tenant = $this->model->update($id, $data);
        Response::success($tenant, 'Empresa atualizada com sucesso.');
    }

    /**
     * POST /admin/tenants/{id}/generate-portal-token
     *
     * Gera token novo, salva apenas o hash SHA-256 no banco.
     * O texto puro e devolvido UMA vez ao chamador (admin) e nao
     * pode ser recuperado depois. Para perda, regerar (invalida o anterior).
     */
    public function generatePortalToken(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id);

        $token = bin2hex(random_bytes(32)); // 64 chars hex
        $hash  = hash('sha256', $token);

        // Limpa coluna texto puro (legado) e grava apenas o hash
        $db = Database::getInstance();
        $db->prepare(
            "UPDATE tenants SET portal_api_token = NULL, portal_api_token_hash = ?, updated_at = NOW() WHERE id = ?"
        )->execute([$hash, $id]);

        $tenant = $this->model->find($id) ?: ['id' => $id];

        Response::success([
            'portal_api_token' => $token,
            'aviso' => 'Este token nao sera mostrado novamente. Guarde agora.',
            'tenant' => $tenant,
        ], 'Token do portal gerado com sucesso.');
    }

    public function destroy(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id);
        $this->model->softDelete($id, null, 'inativo');
        Response::success(null, 'Empresa desativada.');
    }

    public function stats(Request $request, Router $router): void
    {
        $db = Database::getInstance();

        $stmt = $db->prepare("SELECT COUNT(*) FROM tenants WHERE status = 'ativo'");
        $stmt->execute();
        $tenants = (int)$stmt->fetchColumn();

        $stmt = $db->prepare("SELECT COUNT(*) FROM tenants WHERE status = 'inativo'");
        $stmt->execute();
        $inativos = (int)$stmt->fetchColumn();

        $stmt = $db->prepare("SELECT COUNT(*) FROM users WHERE status = 'ativo'");
        $stmt->execute();
        $users = (int)$stmt->fetchColumn();

        $stmt = $db->prepare("SELECT COUNT(*) FROM clients");
        $stmt->execute();
        $clients = (int)$stmt->fetchColumn();

        $stmt = $db->prepare("SELECT COUNT(*) FROM vehicles");
        $stmt->execute();
        $vehicles = (int)$stmt->fetchColumn();

        $stmt = $db->prepare("SELECT COUNT(*) FROM platform_plans WHERE status = 'ativo'");
        $stmt->execute();
        $plansCount = (int)$stmt->fetchColumn();

        Response::success([
            'tenants_ativos'   => $tenants,
            'tenants_inativos' => $inativos,
            'total_usuarios'   => $users,
            'total_clientes'   => $clients,
            'total_veiculos'   => $vehicles,
            'total_planos'     => $plansCount,
        ]);
    }
}
