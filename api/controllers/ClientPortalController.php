<?php

namespace Controllers;

use Core\Crypto;
use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;
use Core\Security;

/**
 * API publica para app de rastreamento
 * Autenticacao: token do tenant + CPF/CNPJ do cliente
 *
 * Header: X-Tenant-Token (token gerado por tenant)
 * Header: X-Client-Doc (CPF ou CNPJ do cliente)
 */
class ClientPortalController
{
    /**
     * Autentica e retorna tenant_id + client.
     *
     * Aplica rate limit em duas dimensoes para evitar enumeracao de CPF/CNPJ
     * por quem obteve um portal_api_token leakado:
     *   - 60 tentativas/IP a cada 5 min
     *   - 200 tentativas/token a cada 5 min
     *
     * Lookup por hash SHA-256 (campo portal_api_token_hash, v5.5.3+).
     * Texto plano nao e mais armazenado nos tokens novos.
     */
    private function authenticate(Request $request): array
    {
        $ip = $request->ip();
        if (!Security::rateLimit('portal_auth_ip', $ip, 60, 300)) {
            Response::error('Muitas tentativas. Tente novamente em 5 minutos.', 429);
        }

        $tenantToken = $request->header('X-Tenant-Token');
        $clientDoc   = $request->header('X-Client-Doc');

        if (!$tenantToken || !$clientDoc) {
            Response::error('Token e documento do cliente são obrigatórios.', 401);
        }

        if (!Security::rateLimit('portal_auth_token', (string)$tenantToken, 200, 300)) {
            Response::error('Muitas tentativas para este token. Tente novamente em 5 minutos.', 429);
        }

        $db = Database::getInstance();

        // Lookup por HASH do token (v5.5.3+). Migration popula hash dos legacy.
        $tokenHash = hash('sha256', (string)$tenantToken);
        $stmt = $db->prepare(
            "SELECT id FROM tenants WHERE portal_api_token_hash = ? AND status = 'ativo' LIMIT 1"
        );
        $stmt->execute([$tokenHash]);
        $tenant = $stmt->fetch();

        if (!$tenant) {
            Response::error('Token inválido ou empresa inativa.', 401);
        }

        $tenantId = (int)$tenant['id'];

        // Limpar documento (somente numeros)
        $doc = preg_replace('/\D/', '', $clientDoc);

        // Buscar cliente pelo CPF/CNPJ
        $stmt = $db->prepare(
            "SELECT id, nome, cpf_cnpj, email, telefone, status
             FROM clients
             WHERE tenant_id = ? AND REPLACE(REPLACE(REPLACE(cpf_cnpj, '.', ''), '-', ''), '/', '') = ?
             AND status = 'ativo'
             LIMIT 1"
        );
        $stmt->execute([$tenantId, $doc]);
        $client = $stmt->fetch();

        if (!$client) {
            Response::error('Cliente não encontrado ou inativo.', 404);
        }

        return [
            'tenant_id' => $tenantId,
            'client'    => $client,
        ];
    }

    /**
     * POST /portal/auth - Autentica cliente e retorna dados basicos
     */
    public function auth(Request $request, Router $router): void
    {
        $auth = $this->authenticate($request);
        $client = $auth['client'];
        $tenantId = $auth['tenant_id'];
        $db = Database::getInstance();

        // Dados da empresa
        $stmt = $db->prepare("SELECT empresa_nome, nome_fantasia, telefone, email, logo FROM tenants WHERE id = ?");
        $stmt->execute([$tenantId]);
        $tenant = $stmt->fetch();

        // Resumo financeiro
        $stmt = $db->prepare(
            "SELECT
                COUNT(CASE WHEN status = 'pendente' THEN 1 END) as pendentes,
                COUNT(CASE WHEN status = 'atrasado' OR (status = 'pendente' AND vencimento < CURDATE()) THEN 1 END) as atrasadas,
                COUNT(CASE WHEN status = 'pago' THEN 1 END) as pagas,
                COALESCE(SUM(CASE WHEN status IN ('pendente') AND vencimento >= CURDATE() THEN valor END), 0) as total_pendente,
                COALESCE(SUM(CASE WHEN status = 'pendente' AND vencimento < CURDATE() THEN valor END), 0) as total_atrasado
             FROM invoices WHERE tenant_id = ? AND client_id = ?"
        );
        $stmt->execute([$tenantId, $client['id']]);
        $resumo = $stmt->fetch();

        Response::success([
            'cliente' => [
                'id'       => (int)$client['id'],
                'nome'     => $client['nome'],
                'documento'=> $client['cpf_cnpj'],
                'email'    => $client['email'],
                'telefone' => $client['telefone'],
            ],
            'empresa' => [
                'nome'     => $tenant['nome_fantasia'] ?: $tenant['empresa_nome'],
                'telefone' => $tenant['telefone'],
                'email'    => $tenant['email'],
                'logo'     => $tenant['logo'],
            ],
            'resumo_financeiro' => [
                'faturas_pendentes' => (int)$resumo['pendentes'],
                'faturas_atrasadas' => (int)$resumo['atrasadas'],
                'faturas_pagas'     => (int)$resumo['pagas'],
                'total_pendente'    => (float)$resumo['total_pendente'],
                'total_atrasado'    => (float)$resumo['total_atrasado'],
            ],
        ]);
    }

    /**
     * GET /portal/invoices - Lista faturas do cliente
     * Query params: status (pendente|pago|atrasado|cancelado), page, per_page
     */
    public function invoices(Request $request, Router $router): void
    {
        $auth = $this->authenticate($request);
        $tenantId = $auth['tenant_id'];
        $clientId = $auth['client']['id'];
        $db = Database::getInstance();

        $page = max(1, (int)$request->query('page', 1));
        $perPage = max(1, min(50, (int)$request->query('per_page', 15)));
        $status = $request->query('status');

        $conditions = ['i.tenant_id = ?', 'i.client_id = ?'];
        $bindings = [$tenantId, $clientId];

        if ($status) {
            $conditions[] = 'i.status = ?';
            $bindings[] = $status;
        }

        $where = 'WHERE ' . implode(' AND ', $conditions);

        // Count
        $stmt = $db->prepare("SELECT COUNT(*) FROM invoices i {$where}");
        $stmt->execute($bindings);
        $total = (int)$stmt->fetchColumn();

        // Dados
        $offset = ($page - 1) * $perPage;
        $stmt = $db->prepare(
            "SELECT i.id, i.valor, i.vencimento, i.status,
                    i.link_boleto, i.qr_code, i.pdf,
                    i.provider, i.recorrente,
                    i.created_at
             FROM invoices i
             {$where}
             ORDER BY i.vencimento DESC
             LIMIT {$perPage} OFFSET {$offset}"
        );
        $stmt->execute($bindings);
        $invoices = $stmt->fetchAll();

        // Marcar atrasadas
        $today = date('Y-m-d');
        foreach ($invoices as &$inv) {
            if ($inv['status'] === 'pendente' && $inv['vencimento'] < $today) {
                $inv['status_real'] = 'atrasado';
            } else {
                $inv['status_real'] = $inv['status'];
            }
            $inv['valor'] = (float)$inv['valor'];
        }

        Response::paginated($invoices, $total, $page, $perPage);
    }

    /**
     * GET /portal/invoices/{id} - Detalhe da fatura com dados de pagamento
     */
    public function invoiceDetail(Request $request, Router $router): void
    {
        $auth = $this->authenticate($request);
        $tenantId = $auth['tenant_id'];
        $clientId = $auth['client']['id'];
        $invoiceId = (int)$router->getParam('id');
        $db = Database::getInstance();

        $stmt = $db->prepare(
            "SELECT i.*, c.nome as cliente_nome, c.cpf_cnpj as cliente_documento
             FROM invoices i
             JOIN clients c ON c.id = i.client_id
             WHERE i.id = ? AND i.tenant_id = ? AND i.client_id = ?"
        );
        $stmt->execute([$invoiceId, $tenantId, $clientId]);
        $invoice = $stmt->fetch();

        if (!$invoice) {
            Response::error('Fatura não encontrada.', 404);
        }

        // Buscar pagamentos vinculados
        $stmt = $db->prepare(
            "SELECT id, valor, metodo, status, data_pagamento, created_at
             FROM payments
             WHERE invoice_id = ? AND tenant_id = ?
             ORDER BY created_at DESC"
        );
        $stmt->execute([$invoiceId, $tenantId]);
        $payments = $stmt->fetchAll();

        // Buscar links de pagamento
        $stmt = $db->prepare(
            "SELECT id, url, status, expires_at, created_at
             FROM payment_links
             WHERE invoice_id = ? AND tenant_id = ? AND status = 'ativo'
             ORDER BY created_at DESC"
        );
        $stmt->execute([$invoiceId, $tenantId]);
        $links = $stmt->fetchAll();

        // Calcular multa/juros se atrasada
        $multa_juros = null;
        $today = date('Y-m-d');
        if ($invoice['status'] === 'pendente' && $invoice['vencimento'] < $today) {
            $stmt = $db->prepare(
                "SELECT valor FROM tenant_settings WHERE tenant_id = ? AND chave IN ('multa_atraso', 'juros_atraso') ORDER BY chave"
            );
            $stmt->execute([$tenantId]);
            $settings = $stmt->fetchAll(\PDO::FETCH_KEY_PAIR);

            $juros = (float)($settings['juros_atraso'] ?? 0);
            $multa = (float)($settings['multa_atraso'] ?? 0);
            $valor = (float)$invoice['valor'];
            $diasAtraso = (int)((strtotime($today) - strtotime($invoice['vencimento'])) / 86400);

            $valorMulta = $valor * ($multa / 100);
            $valorJuros = $valor * ($juros / 100) * $diasAtraso;
            $totalAtualizado = $valor + $valorMulta + $valorJuros;

            $multa_juros = [
                'dias_atraso'      => $diasAtraso,
                'multa_percent'    => $multa,
                'juros_percent'    => $juros,
                'valor_original'   => $valor,
                'valor_multa'      => round($valorMulta, 2),
                'valor_juros'      => round($valorJuros, 2),
                'total_atualizado' => round($totalAtualizado, 2),
            ];
        }

        // Remover campos sensiveis
        unset($invoice['provider_id'], $invoice['provider_customer_id'], $invoice['notification_id']);

        $invoice['valor'] = (float)$invoice['valor'];

        Response::success([
            'fatura'      => $invoice,
            'pagamentos'  => $payments,
            'links'       => $links,
            'multa_juros' => $multa_juros,
        ]);
    }

    /**
     * GET /portal/invoices/{id}/segunda-via - Gera/retorna segunda via
     * Retorna link_boleto, qr_code (PIX) e PDF se disponiveis
     */
    public function segundaVia(Request $request, Router $router): void
    {
        $auth = $this->authenticate($request);
        $tenantId = $auth['tenant_id'];
        $clientId = $auth['client']['id'];
        $invoiceId = (int)$router->getParam('id');
        $db = Database::getInstance();

        $stmt = $db->prepare(
            "SELECT id, valor, vencimento, status, provider, provider_id,
                    link_boleto, qr_code, pdf
             FROM invoices
             WHERE id = ? AND tenant_id = ? AND client_id = ?"
        );
        $stmt->execute([$invoiceId, $tenantId, $clientId]);
        $invoice = $stmt->fetch();

        if (!$invoice) {
            Response::error('Fatura não encontrada.', 404);
        }

        if ($invoice['status'] === 'pago') {
            Response::error('Esta fatura já foi paga.', 422);
        }

        if ($invoice['status'] === 'cancelado') {
            Response::error('Esta fatura foi cancelada.', 422);
        }

        $result = [
            'fatura_id'   => (int)$invoice['id'],
            'valor'       => (float)$invoice['valor'],
            'vencimento'  => $invoice['vencimento'],
            'link_boleto' => $invoice['link_boleto'],
            'qr_code_pix' => $invoice['qr_code'],
            'pdf'         => $invoice['pdf'],
        ];

        // Se tem provider (Asaas), tenta buscar dados atualizados
        if ($invoice['provider'] === 'asaas' && $invoice['provider_id']) {
            try {
                $stmt = $db->prepare(
                    "SELECT integ_billing_token, integ_billing_url FROM tenants WHERE id = ?"
                );
                $stmt->execute([$tenantId]);
                $tenant = $stmt->fetch();

                $billingToken = (string)Crypto::maybeDecrypt((string)($tenant['integ_billing_token'] ?? ''));
                if ($billingToken !== '') {
                    $sandbox = str_contains($tenant['integ_billing_url'] ?? '', 'sandbox');
                    $service = new \Services\Billing\AsaasService($billingToken, $sandbox);
                    $charge = $service->getCharge($invoice['provider_id']);

                    if ($charge) {
                        if (!empty($charge['bankSlipUrl'])) {
                            $result['link_boleto'] = $charge['bankSlipUrl'];
                        }
                        if (!empty($charge['invoiceUrl'])) {
                            $result['link_pagamento'] = $charge['invoiceUrl'];
                        }

                        // Atualizar no banco se mudou
                        if (!empty($charge['bankSlipUrl']) && $charge['bankSlipUrl'] !== $invoice['link_boleto']) {
                            $db->prepare("UPDATE invoices SET link_boleto = ? WHERE id = ?")
                                ->execute([$charge['bankSlipUrl'], $invoiceId]);
                        }
                    }
                }
            } catch (\Throwable $e) {
                // Silencia erro - retorna dados locais
            }
        }

        // Buscar links de pagamento ativos
        $stmt = $db->prepare(
            "SELECT url, expires_at FROM payment_links
             WHERE invoice_id = ? AND tenant_id = ? AND status = 'ativo'
             ORDER BY created_at DESC LIMIT 1"
        );
        $stmt->execute([$invoiceId, $tenantId]);
        $link = $stmt->fetch();
        if ($link) {
            $result['link_pagamento'] = $link['url'];
            $result['link_expira_em'] = $link['expires_at'];
        }

        Response::success($result);
    }

    /**
     * GET /portal/payments - Historico de pagamentos do cliente
     * Query params: page, per_page
     */
    public function payments(Request $request, Router $router): void
    {
        $auth = $this->authenticate($request);
        $tenantId = $auth['tenant_id'];
        $clientId = $auth['client']['id'];
        $db = Database::getInstance();

        $page = max(1, (int)$request->query('page', 1));
        $perPage = max(1, min(50, (int)$request->query('per_page', 15)));

        // Count
        $stmt = $db->prepare(
            "SELECT COUNT(*)
             FROM payments p
             JOIN invoices i ON i.id = p.invoice_id
             WHERE p.tenant_id = ? AND i.client_id = ?"
        );
        $stmt->execute([$tenantId, $clientId]);
        $total = (int)$stmt->fetchColumn();

        // Dados
        $offset = ($page - 1) * $perPage;
        $stmt = $db->prepare(
            "SELECT p.id, p.valor, p.metodo, p.status, p.data_pagamento, p.created_at,
                    i.id as fatura_id, i.vencimento as fatura_vencimento, i.valor as fatura_valor
             FROM payments p
             JOIN invoices i ON i.id = p.invoice_id
             WHERE p.tenant_id = ? AND i.client_id = ?
             ORDER BY p.data_pagamento DESC, p.created_at DESC
             LIMIT {$perPage} OFFSET {$offset}"
        );
        $stmt->execute([$tenantId, $clientId]);
        $payments = $stmt->fetchAll();

        foreach ($payments as &$p) {
            $p['valor'] = (float)$p['valor'];
            $p['fatura_valor'] = (float)$p['fatura_valor'];
        }

        Response::paginated($payments, $total, $page, $perPage);
    }

    /**
     * GET /portal/subscription - Dados da assinatura do cliente
     */
    public function subscription(Request $request, Router $router): void
    {
        $auth = $this->authenticate($request);
        $tenantId = $auth['tenant_id'];
        $clientId = $auth['client']['id'];
        $db = Database::getInstance();

        $stmt = $db->prepare(
            "SELECT id, valor, periodo, status, proximo_vencimento, created_at
             FROM subscriptions
             WHERE tenant_id = ? AND client_id = ? AND status = 'ativa'
             ORDER BY created_at DESC LIMIT 1"
        );
        $stmt->execute([$tenantId, $clientId]);
        $sub = $stmt->fetch();

        if (!$sub) {
            Response::success(null, 'Nenhuma assinatura ativa.');
            return;
        }

        $sub['valor'] = (float)$sub['valor'];

        Response::success($sub);
    }
}
