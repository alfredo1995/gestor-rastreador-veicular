<?php

namespace Controllers;

use Core\Auth;
use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;
use Core\Validator;
use Models\Seller;

class SellerController
{
    private Seller $model;

    public function __construct()
    {
        $this->model = new Seller();
    }

    public function index(Request $request, Router $router): void
    {
        $options = [
            'tenant_id'      => Auth::tenantId(),
            'page'           => $request->query('page', 1),
            'per_page'       => $request->query('per_page', 15),
            'search'         => $request->query('search'),
            'search_columns' => ['nome', 'telefone'],
            'order_by'       => 'nome ASC',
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
            'nome'       => 'required|string|max:255',
            'telefone'   => 'nullable|string|max:20',
            'cidade'     => 'nullable|string|max:100',
            'comissao'   => 'nullable|numeric|min:0|max:100',
            'meta_mensal' => 'nullable|numeric|min:0',
            'user_id'    => 'nullable|integer',
        ]);

        $data = $request->only(['nome', 'telefone', 'cidade', 'comissao', 'meta_mensal', 'user_id']);
        $data['tenant_id'] = Auth::tenantId();
        $data['status'] = 'ativo';

        $seller = $this->model->create($data);
        Response::success($seller, 'Vendedor criado com sucesso.', 201);
    }

    public function show(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $seller = $this->model->findOrFail($id, Auth::tenantId());
        $db = Database::getInstance();
        $tenantId = Auth::tenantId();

        if ($seller['user_id']) {
            $stmt = $db->prepare("SELECT id, nome, email FROM users WHERE id = ?");
            $stmt->execute([$seller['user_id']]);
            $seller['user'] = $stmt->fetch() ?: null;
        }

        // Vendas do mes
        $monthStart = date('Y-m-01 00:00:00');
        $monthEnd = date('Y-m-t 23:59:59');

        $stmt = $db->prepare(
            "SELECT COUNT(*) as total, COALESCE(SUM(c.valor_mensal), 0) as valor
             FROM clients c
             WHERE c.tenant_id = ? AND c.vendedor_id = ?
             AND c.created_at BETWEEN ? AND ?"
        );
        $stmt->execute([$tenantId, $seller['user_id'] ?? 0, $monthStart, $monthEnd]);
        $vendasMes = $stmt->fetch();

        $seller['vendas_mes'] = (int)$vendasMes['total'];
        $seller['valor_vendas_mes'] = round((float)$vendasMes['valor'], 2);
        $seller['comissao_gerada'] = round((float)$vendasMes['valor'] * (float)$seller['comissao'] / 100, 2);
        $seller['meta_atingida'] = $seller['meta_mensal'] > 0
            ? round((float)$vendasMes['valor'] / (float)$seller['meta_mensal'] * 100, 1)
            : null;

        // Comissoes pendentes e pagas
        $stmt = $db->prepare(
            "SELECT status, COUNT(*) as qtd, COALESCE(SUM(valor), 0) as total
             FROM seller_commissions
             WHERE tenant_id = ? AND seller_id = ?
             GROUP BY status"
        );
        $stmt->execute([$tenantId, $id]);
        $comissoes = $stmt->fetchAll();

        $seller['comissoes'] = [
            'pendente' => 0,
            'pago'     => 0,
        ];
        foreach ($comissoes as $c) {
            $seller['comissoes'][$c['status']] = round((float)$c['total'], 2);
        }

        Response::success($seller);
    }

    public function update(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());

        $data = $request->only(['nome', 'telefone', 'cidade', 'comissao', 'meta_mensal', 'user_id', 'status']);
        $seller = $this->model->update($id, $data, Auth::tenantId());
        Response::success($seller, 'Vendedor atualizado com sucesso.');
    }

    public function destroy(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());
        $this->model->softDelete($id, Auth::tenantId(), 'inativo');
        Response::success(null, 'Vendedor desativado.');
    }

    /**
     * GET /sellers/ranking - Ranking de vendedores do mes
     */
    public function ranking(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();

        $mes = $request->query('mes', date('Y-m'));
        $monthStart = $mes . '-01 00:00:00';
        $monthEnd = date('Y-m-t 23:59:59', strtotime($mes . '-01'));

        $stmt = $db->prepare(
            "SELECT s.id, s.nome, s.comissao as comissao_percent, s.meta_mensal,
                    COUNT(c.id) as vendas_mes,
                    COALESCE(SUM(c.valor_mensal), 0) as valor_vendas
             FROM sellers s
             LEFT JOIN clients c ON c.vendedor_id = s.user_id
                 AND c.tenant_id = s.tenant_id
                 AND c.created_at BETWEEN ? AND ?
             WHERE s.tenant_id = ? AND s.status = 'ativo'
             GROUP BY s.id, s.nome, s.comissao, s.meta_mensal
             ORDER BY vendas_mes DESC, valor_vendas DESC"
        );
        $stmt->execute([$monthStart, $monthEnd, $tenantId]);
        $ranking = $stmt->fetchAll();

        foreach ($ranking as &$v) {
            $v['comissao_gerada'] = round((float)$v['valor_vendas'] * (float)$v['comissao_percent'] / 100, 2);
            $v['meta_atingida'] = $v['meta_mensal'] > 0
                ? round((float)$v['valor_vendas'] / (float)$v['meta_mensal'] * 100, 1)
                : null;
        }
        unset($v);

        Response::success($ranking);
    }

    /**
     * GET /sellers/{id}/commissions - Comissoes do vendedor
     */
    public function commissions(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());

        $db = Database::getInstance();
        $tenantId = Auth::tenantId();
        $status = $request->query('status');

        $conditions = ["sc.tenant_id = ?", "sc.seller_id = ?"];
        $bindings = [$tenantId, $id];

        if ($status) {
            $conditions[] = "sc.status = ?";
            $bindings[] = $status;
        }

        $where = 'WHERE ' . implode(' AND ', $conditions);

        $stmt = $db->prepare(
            "SELECT sc.*, i.vencimento, i.valor as fatura_valor, c.nome as client_nome
             FROM seller_commissions sc
             LEFT JOIN invoices i ON i.id = sc.invoice_id
             LEFT JOIN clients c ON c.id = i.client_id
             {$where}
             ORDER BY sc.created_at DESC"
        );
        $stmt->execute($bindings);

        Response::success($stmt->fetchAll());
    }

    /**
     * POST /sellers/{id}/commissions/pay - Pagar comissao
     */
    public function payCommission(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $this->model->findOrFail($id, Auth::tenantId());

        $db = Database::getInstance();
        $tenantId = Auth::tenantId();

        // Paga todas comissoes pendentes do vendedor
        $stmt = $db->prepare(
            "UPDATE seller_commissions
             SET status = 'pago', data_recebido = CURDATE(), updated_at = NOW()
             WHERE tenant_id = ? AND seller_id = ? AND status = 'pendente'"
        );
        $stmt->execute([$tenantId, $id]);
        $count = $stmt->rowCount();

        Response::success(['comissoes_pagas' => $count], "Comissoes pagas: {$count}.");
    }
}
