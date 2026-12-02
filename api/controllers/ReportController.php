<?php

namespace Controllers;

use Core\Auth;
use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;

class ReportController
{
    /**
     * GET /reports/financial - Relatorio financeiro mensal (Kraft)
     */
    public function financial(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();
        $mes = $request->query('mes', date('Y-m'));
        $dataDe = $mes . '-01';
        $dataAte = date('Y-m-t', strtotime($dataDe));

        // Receitas por status
        $stmt = $db->prepare(
            "SELECT status, COUNT(*) as qtd, COALESCE(SUM(valor), 0) as total
             FROM invoices WHERE tenant_id = ? AND vencimento BETWEEN ? AND ?
             GROUP BY status"
        );
        $stmt->execute([$tenantId, $dataDe, $dataAte]);
        $faturasPorStatus = $stmt->fetchAll();

        // Despesas por categoria
        $stmt = $db->prepare(
            "SELECT categoria, COUNT(*) as qtd, COALESCE(SUM(valor), 0) as total
             FROM expenses WHERE tenant_id = ? AND status != 'cancelado' AND data BETWEEN ? AND ?
             GROUP BY categoria ORDER BY total DESC"
        );
        $stmt->execute([$tenantId, $dataDe, $dataAte]);
        $despesasPorCategoria = $stmt->fetchAll();

        // Totais
        $stmt = $db->prepare("SELECT COALESCE(SUM(valor), 0) FROM invoices WHERE tenant_id = ? AND status = 'pago' AND updated_at BETWEEN ? AND ?");
        $stmt->execute([$tenantId, $dataDe . ' 00:00:00', $dataAte . ' 23:59:59']);
        $totalReceita = (float)$stmt->fetchColumn();

        $stmt = $db->prepare("SELECT COALESCE(SUM(valor), 0) FROM expenses WHERE tenant_id = ? AND status != 'cancelado' AND data BETWEEN ? AND ?");
        $stmt->execute([$tenantId, $dataDe, $dataAte]);
        $totalDespesa = (float)$stmt->fetchColumn();

        // Comissoes do mes
        $stmt = $db->prepare(
            "SELECT s.nome, COALESCE(SUM(sc.valor), 0) as total_comissao, sc.status
             FROM seller_commissions sc
             JOIN sellers s ON s.id = sc.seller_id
             WHERE sc.tenant_id = ? AND sc.created_at BETWEEN ? AND ?
             GROUP BY s.id, s.nome, sc.status"
        );
        $stmt->execute([$tenantId, $dataDe . ' 00:00:00', $dataAte . ' 23:59:59']);
        $comissoes = $stmt->fetchAll();

        // Inadimplencia
        $stmt = $db->prepare(
            "SELECT COUNT(*) as qtd, COALESCE(SUM(valor), 0) as total
             FROM invoices WHERE tenant_id = ? AND status = 'pendente' AND vencimento < CURDATE()"
        );
        $stmt->execute([$tenantId]);
        $inadimplencia = $stmt->fetch();

        Response::success([
            'periodo'              => $mes,
            'receita_total'        => round($totalReceita, 2),
            'despesa_total'        => round($totalDespesa, 2),
            'lucro_liquido'        => round($totalReceita - $totalDespesa, 2),
            'faturas_por_status'   => $faturasPorStatus,
            'despesas_por_categoria' => $despesasPorCategoria,
            'comissoes'            => $comissoes,
            'inadimplencia'        => $inadimplencia,
        ]);
    }

    /**
     * GET /reports/sellers - Relatorio de vendedores (Kraft)
     */
    public function sellers(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();
        $mes = $request->query('mes', date('Y-m'));
        $dataDe = $mes . '-01 00:00:00';
        $dataAte = date('Y-m-t 23:59:59', strtotime($mes . '-01'));

        $stmt = $db->prepare(
            "SELECT s.id, s.nome, s.comissao as comissao_percent, s.meta_mensal,
                    COUNT(c.id) as vendas,
                    COALESCE(SUM(c.valor_mensal), 0) as valor_vendas,
                    COALESCE(SUM(c.valor_mensal) * s.comissao / 100, 0) as comissao_gerada,
                    (SELECT COALESCE(SUM(sc2.valor), 0) FROM seller_commissions sc2 WHERE sc2.seller_id = s.id AND sc2.status = 'pago' AND sc2.data_recebido BETWEEN ? AND ?) as comissao_paga
             FROM sellers s
             LEFT JOIN clients c ON c.vendedor_id = s.user_id AND c.tenant_id = s.tenant_id AND c.created_at BETWEEN ? AND ?
             WHERE s.tenant_id = ? AND s.status = 'ativo'
             GROUP BY s.id, s.nome, s.comissao, s.meta_mensal
             ORDER BY vendas DESC"
        );
        $stmt->execute([$mes . '-01', date('Y-m-t', strtotime($mes . '-01')), $dataDe, $dataAte, $tenantId]);
        $vendedores = $stmt->fetchAll();

        foreach ($vendedores as &$v) {
            $v['comissao_gerada'] = round((float)$v['comissao_gerada'], 2);
            $v['comissao_paga'] = round((float)$v['comissao_paga'], 2);
            $v['comissao_pendente'] = round((float)$v['comissao_gerada'] - (float)$v['comissao_paga'], 2);
            $v['meta_atingida'] = $v['meta_mensal'] > 0
                ? round((float)$v['valor_vendas'] / (float)$v['meta_mensal'] * 100, 1)
                : null;
        }
        unset($v);

        Response::success($vendedores);
    }

    /**
     * GET /reports/installations - Relatorio de instalacoes (Kraft)
     */
    public function installations(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();
        $mes = $request->query('mes', date('Y-m'));
        $dataDe = $mes . '-01 00:00:00';
        $dataAte = date('Y-m-t 23:59:59', strtotime($mes . '-01'));

        // Por instalador
        $stmt = $db->prepare(
            "SELECT i.id, i.nome, i.valor_instalacao,
                    COUNT(so.id) as total_os,
                    SUM(CASE WHEN so.status = 'concluida' THEN 1 ELSE 0 END) as concluidas,
                    SUM(CASE WHEN so.status IN ('aberta','agendada','em_andamento') THEN 1 ELSE 0 END) as pendentes,
                    COALESCE(SUM(CASE WHEN so.status = 'concluida' THEN so.valor ELSE 0 END), 0) as valor_total
             FROM installers i
             LEFT JOIN service_orders so ON so.installer_id = i.id AND so.tenant_id = i.tenant_id AND so.created_at BETWEEN ? AND ?
             WHERE i.tenant_id = ? AND i.status = 'ativo'
             GROUP BY i.id, i.nome, i.valor_instalacao
             ORDER BY total_os DESC"
        );
        $stmt->execute([$dataDe, $dataAte, $tenantId]);
        $porInstalador = $stmt->fetchAll();

        // Por tipo de servico
        $stmt = $db->prepare(
            "SELECT tipo_servico, COUNT(*) as total,
                    SUM(CASE WHEN status = 'concluida' THEN 1 ELSE 0 END) as concluidas,
                    COALESCE(SUM(valor), 0) as valor_total
             FROM service_orders WHERE tenant_id = ? AND created_at BETWEEN ? AND ?
             GROUP BY tipo_servico ORDER BY total DESC"
        );
        $stmt->execute([$tenantId, $dataDe, $dataAte]);
        $porTipo = $stmt->fetchAll();

        // Por ponto de instalacao
        $stmt = $db->prepare(
            "SELECT ip.id, ip.nome, ip.cidade,
                    COUNT(so.id) as total_os,
                    SUM(CASE WHEN so.status = 'concluida' THEN 1 ELSE 0 END) as concluidas
             FROM installation_points ip
             LEFT JOIN service_orders so ON so.endereco LIKE CONCAT('%', ip.nome, '%') AND so.tenant_id = ip.tenant_id AND so.created_at BETWEEN ? AND ?
             WHERE ip.tenant_id = ? AND ip.status = 'ativo'
             GROUP BY ip.id, ip.nome, ip.cidade
             ORDER BY total_os DESC"
        );
        $stmt->execute([$dataDe, $dataAte, $tenantId]);
        $porPonto = $stmt->fetchAll();

        Response::success([
            'periodo'         => $mes,
            'por_instalador'  => $porInstalador,
            'por_tipo'        => $porTipo,
            'por_ponto'       => $porPonto,
        ]);
    }

    /**
     * GET /reports/clients - Relatorio de clientes
     */
    public function clients(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();
        $mes = $request->query('mes', date('Y-m'));
        $dataDe = $mes . '-01 00:00:00';
        $dataAte = date('Y-m-t 23:59:59', strtotime($mes . '-01'));

        // Por status
        $stmt = $db->prepare(
            "SELECT status, COUNT(*) as total FROM clients WHERE tenant_id = ? GROUP BY status"
        );
        $stmt->execute([$tenantId]);
        $porStatus = $stmt->fetchAll();

        // Novos no mes
        $stmt = $db->prepare("SELECT COUNT(*) FROM clients WHERE tenant_id = ? AND created_at BETWEEN ? AND ?");
        $stmt->execute([$tenantId, $dataDe, $dataAte]);
        $novos = (int)$stmt->fetchColumn();

        // Cancelados no mes
        $stmt = $db->prepare("SELECT COUNT(*) FROM clients WHERE tenant_id = ? AND status = 'cancelado' AND updated_at BETWEEN ? AND ?");
        $stmt->execute([$tenantId, $dataDe, $dataAte]);
        $cancelados = (int)$stmt->fetchColumn();

        // Top inadimplentes
        $stmt = $db->prepare(
            "SELECT c.id, c.nome, c.telefone, COUNT(inv.id) as faturas_atrasadas,
                    COALESCE(SUM(inv.valor), 0) as valor_total_atraso
             FROM clients c
             JOIN invoices inv ON inv.client_id = c.id AND inv.status = 'pendente' AND inv.vencimento < CURDATE()
             WHERE c.tenant_id = ?
             GROUP BY c.id, c.nome, c.telefone
             ORDER BY valor_total_atraso DESC
             LIMIT 20"
        );
        $stmt->execute([$tenantId]);
        $topInadimplentes = $stmt->fetchAll();

        Response::success([
            'periodo'           => $mes,
            'por_status'        => $porStatus,
            'novos_mes'         => $novos,
            'cancelados_mes'    => $cancelados,
            'top_inadimplentes' => $topInadimplentes,
        ]);
    }
}
