<?php

namespace Controllers;

use Core\Auth;
use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;
use Core\Validator;
use Models\Invoice;

class InvoiceController
{
    private Invoice $model;

    public function __construct()
    {
        $this->model = new Invoice();
    }

    public function index(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $page = max(1, (int)$request->query('page', 1));
        $perPage = max(1, min(100, (int)$request->query('per_page', 15)));
        $search = $request->query('search');
        $status = $request->query('status');
        $clientId = $request->query('client_id');
        $vencDe = $request->query('vencimento_de');
        $vencAte = $request->query('vencimento_ate');

        $db = Database::getInstance();
        $conditions = ["inv.tenant_id = ?"];
        $bindings = [$tenantId];

        if ($search) {
            $conditions[] = "(c.nome LIKE ? OR c.cpf_cnpj LIKE ?)";
            $bindings[] = "%{$search}%";
            $bindings[] = "%{$search}%";
        }
        if ($status) {
            $conditions[] = "inv.status = ?";
            $bindings[] = $status;
        }
        if ($clientId) {
            $conditions[] = "inv.client_id = ?";
            $bindings[] = $clientId;
        }
        if ($vencDe) {
            $conditions[] = "inv.vencimento >= ?";
            $bindings[] = $vencDe;
        }
        if ($vencAte) {
            $conditions[] = "inv.vencimento <= ?";
            $bindings[] = $vencAte;
        }

        $where = 'WHERE ' . implode(' AND ', $conditions);

        $stmt = $db->prepare("SELECT COUNT(*) FROM invoices inv LEFT JOIN clients c ON c.id = inv.client_id {$where}");
        $stmt->execute($bindings);
        $total = (int)$stmt->fetchColumn();

        $offset = ($page - 1) * $perPage;
        $sql = "SELECT inv.*, c.nome as client_nome, c.cpf_cnpj as client_cpf_cnpj
                FROM invoices inv
                LEFT JOIN clients c ON c.id = inv.client_id
                {$where}
                ORDER BY inv.vencimento DESC
                LIMIT {$perPage} OFFSET {$offset}";

        $stmt = $db->prepare($sql);
        $stmt->execute($bindings);
        $items = $stmt->fetchAll();

        Response::paginated($items, $total, $page, $perPage);
    }

    public function store(Request $request, Router $router): void
    {
        Validator::check($request->all(), [
            'client_id'        => 'required|integer|exists:clients,id',
            'valor'            => 'required|numeric|min:0',
            'vencimento'       => 'required|date',
            'provider'         => 'nullable|string|max:30',
            'cpf_cliente'      => 'nullable|string|max:20',
            'telefone_cliente' => 'nullable|string|max:20',
            'recorrente'       => 'nullable|boolean',
        ]);

        $data = $request->only([
            'client_id', 'valor', 'vencimento', 'provider',
            'cpf_cliente', 'telefone_cliente', 'recorrente', 'proximo_vencimento',
        ]);
        $data['tenant_id'] = Auth::tenantId();
        $data['status'] = 'pendente';

        $invoice = $this->model->create($data);

        // Auto-gerar cobranca Asaas se integrado
        $asaasResult = $this->generateAsaasCharge($invoice, $data);
        if ($asaasResult) {
            $invoice['asaas'] = $asaasResult;
        }

        Response::success($invoice, 'Fatura criada com sucesso.', 201);
    }

    public function show(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $invoice = $this->model->findOrFail($id, Auth::tenantId());

        $db = Database::getInstance();

        // Client
        $stmt = $db->prepare("SELECT id, nome, cpf_cnpj, telefone, email FROM clients WHERE id = ?");
        $stmt->execute([$invoice['client_id']]);
        $invoice['client'] = $stmt->fetch() ?: null;

        // Payments
        $stmt = $db->prepare("SELECT * FROM payments WHERE invoice_id = ? AND tenant_id = ?");
        $stmt->execute([$id, Auth::tenantId()]);
        $invoice['payments'] = $stmt->fetchAll();

        Response::success($invoice);
    }

    public function update(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());

        $data = $request->only([
            'client_id', 'valor', 'vencimento', 'status', 'provider',
            'cpf_cliente', 'telefone_cliente', 'recorrente', 'proximo_vencimento',
        ]);

        $invoice = $this->model->update($id, $data, Auth::tenantId());
        Response::success($invoice, 'Fatura atualizada com sucesso.');
    }

    public function markAsPaid(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());

        $invoice = $this->model->update($id, ['status' => 'pago'], Auth::tenantId());
        Response::success($invoice, 'Fatura marcada como paga.');
    }

    public function destroy(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());
        $this->model->softDelete($id, Auth::tenantId(), 'cancelado');
        Response::success(null, 'Fatura cancelada.');
    }

    /**
     * GET /invoices/{id}/calculate - Calcula multa e juros por atraso
     */
    public function calculate(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $invoice = $this->model->findOrFail($id, Auth::tenantId());

        $vencimento = strtotime($invoice['vencimento']);
        $hoje = strtotime(date('Y-m-d'));
        $diasAtraso = max(0, (int)(($hoje - $vencimento) / 86400));

        // Busca config do tenant
        $db = Database::getInstance();
        $stmt = $db->prepare(
            "SELECT multa_atraso, juros_atraso FROM tenant_settings WHERE tenant_id = ? LIMIT 1"
        );
        $stmt->execute([Auth::tenantId()]);
        $settings = $stmt->fetch();

        $multaPercent = (float)($settings['multa_atraso'] ?? 2); // 2% padrao
        $jurosPercent = (float)($settings['juros_atraso'] ?? 1); // 1% ao mes padrao
        $jurosTipo = 'mensal'; // padrao mensal

        $valor = (float)$invoice['valor'];
        $multa = 0;
        $juros = 0;

        if ($diasAtraso > 0) {
            $multa = round($valor * $multaPercent / 100, 2);
            if ($jurosTipo === 'diario') {
                $juros = round($valor * ($jurosPercent / 30) / 100 * $diasAtraso, 2);
            } else {
                $mesesAtraso = ceil($diasAtraso / 30);
                $juros = round($valor * $jurosPercent / 100 * $mesesAtraso, 2);
            }
        }

        Response::success([
            'invoice_id'    => $id,
            'valor_original' => $valor,
            'vencimento'    => $invoice['vencimento'],
            'dias_atraso'   => $diasAtraso,
            'multa'         => $multa,
            'juros'         => $juros,
            'valor_total'   => round($valor + $multa + $juros, 2),
            'config' => [
                'multa_percent' => $multaPercent,
                'juros_percent' => $jurosPercent,
                'juros_tipo'    => $jurosTipo,
            ],
        ]);
    }

    /**
     * GET /invoices/overdue - Lista faturas vencidas
     */
    public function overdue(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();

        $stmt = $db->prepare(
            "SELECT inv.*, c.nome as client_nome, c.telefone as client_telefone,
                    DATEDIFF(CURDATE(), inv.vencimento) as dias_atraso
             FROM invoices inv
             LEFT JOIN clients c ON c.id = inv.client_id
             WHERE inv.tenant_id = ? AND inv.status = 'pendente' AND inv.vencimento < CURDATE()
             ORDER BY inv.vencimento ASC"
        );
        $stmt->execute([$tenantId]);

        Response::success($stmt->fetchAll());
    }

    /**
     * Gera cobranca automatica no Asaas (boleto/pix) se integrado
     */
    private function generateAsaasCharge(array $invoice, array $data): ?array
    {
        $db = Database::getInstance();
        $tenantId = Auth::tenantId();

        // Verifica se Asaas esta configurado
        $stmt = $db->prepare(
            "SELECT url, api_key, config_extra FROM tenant_integrations
             WHERE tenant_id = ? AND tipo = 'asaas' AND status = 'ativo' LIMIT 1"
        );
        $stmt->execute([$tenantId]);
        $integration = $stmt->fetch();

        if (!$integration) return null;

        try {
            $sandbox = str_contains($integration['url'] ?? '', 'sandbox');
            $asaas = new \Services\Billing\AsaasService($integration['api_key'], $sandbox);

            // Busca dados do cliente
            $stmt = $db->prepare("SELECT nome, cpf_cnpj, email FROM clients WHERE id = ? AND tenant_id = ?");
            $stmt->execute([$invoice['client_id'], $tenantId]);
            $client = $stmt->fetch();

            if (!$client || empty($client['cpf_cnpj'])) return null;

            // Cria cobranca
            $chargeData = [
                'customer'      => $client['cpf_cnpj'],
                'billingType'   => 'UNDEFINED', // aceita boleto, pix, cartao
                'value'         => (float)$invoice['valor'],
                'dueDate'       => $invoice['vencimento'],
                'description'   => "Fatura #{$invoice['id']} - Rastreamento veicular",
                'externalReference' => (string)$invoice['id'],
            ];

            $result = $asaas->createCharge($chargeData);

            // Salva referencia do Asaas na fatura
            if (!empty($result['id'])) {
                $db->prepare(
                    "UPDATE invoices SET provider = 'asaas', provider_id = ?, updated_at = NOW() WHERE id = ?"
                )->execute([$result['id'], $invoice['id']]);
            }

            return [
                'charge_id'   => $result['id'] ?? null,
                'status'      => $result['status'] ?? null,
                'bankSlipUrl' => $result['bankSlipUrl'] ?? null,
                'invoiceUrl'  => $result['invoiceUrl'] ?? null,
            ];
        } catch (\Throwable $e) {
            // Nao bloqueia criacao da fatura se Asaas falhar
            return ['error' => $e->getMessage()];
        }
    }
}
