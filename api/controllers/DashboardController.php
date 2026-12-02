<?php

namespace Controllers;

use Core\Auth;
use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;

class DashboardController
{
    public function index(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();

        $monthStart = date('Y-m-01');
        $monthEnd = date('Y-m-t');
        $monthRange = [$monthStart . ' 00:00:00', $monthEnd . ' 23:59:59'];

        // Clientes ativos
        $stmt = $db->prepare("SELECT COUNT(*) FROM clients WHERE tenant_id = ? AND status = 'ativo'");
        $stmt->execute([$tenantId]);
        $clientesAtivos = (int)$stmt->fetchColumn();

        // Clientes inadimplentes
        $stmt = $db->prepare("SELECT COUNT(*) FROM clients WHERE tenant_id = ? AND status = 'inadimplente'");
        $stmt->execute([$tenantId]);
        $clientesInadimplentes = (int)$stmt->fetchColumn();

        // Cancelamentos do mes
        $stmt = $db->prepare(
            "SELECT COUNT(*) FROM clients
             WHERE tenant_id = ? AND status = 'cancelado'
             AND updated_at BETWEEN ? AND ?"
        );
        $stmt->execute([$tenantId, $monthRange[0], $monthRange[1]]);
        $cancelamentosMes = (int)$stmt->fetchColumn();

        // Instalacoes do mes
        $stmt = $db->prepare(
            "SELECT COUNT(*) FROM service_orders
             WHERE tenant_id = ? AND tipo_servico = 'instalacao'
             AND created_at BETWEEN ? AND ?"
        );
        $stmt->execute([$tenantId, $monthRange[0], $monthRange[1]]);
        $instalacoesMes = (int)$stmt->fetchColumn();

        // OS pendentes (aberta + agendada + em_andamento)
        $stmt = $db->prepare(
            "SELECT COUNT(*) FROM service_orders
             WHERE tenant_id = ? AND status IN ('aberta','agendada','em_andamento')"
        );
        $stmt->execute([$tenantId]);
        $osPendentes = (int)$stmt->fetchColumn();

        // Receita mensal (faturas pagas)
        $stmt = $db->prepare(
            "SELECT COALESCE(SUM(valor), 0) FROM invoices
             WHERE tenant_id = ? AND status = 'pago'
             AND updated_at BETWEEN ? AND ?"
        );
        $stmt->execute([$tenantId, $monthRange[0], $monthRange[1]]);
        $receitaMensal = (float)$stmt->fetchColumn();

        // Despesas do mes
        $stmt = $db->prepare(
            "SELECT COALESCE(SUM(valor), 0) FROM expenses
             WHERE tenant_id = ? AND status != 'cancelado'
             AND data BETWEEN ? AND ?"
        );
        $stmt->execute([$tenantId, $monthStart, $monthEnd]);
        $despesasMensal = (float)$stmt->fetchColumn();

        // Novos clientes no mes
        $stmt = $db->prepare(
            "SELECT COUNT(*) FROM clients
             WHERE tenant_id = ? AND created_at BETWEEN ? AND ?"
        );
        $stmt->execute([$tenantId, $monthRange[0], $monthRange[1]]);
        $novosClientesMes = (int)$stmt->fetchColumn();

        // Veiculos ativos
        $stmt = $db->prepare("SELECT COUNT(*) FROM vehicles WHERE tenant_id = ? AND status = 'ativo'");
        $stmt->execute([$tenantId]);
        $veiculosAtivos = (int)$stmt->fetchColumn();

        // Total veiculos (exceto cancelados) e limite do plano
        $stmt = $db->prepare("SELECT COUNT(*) FROM vehicles WHERE tenant_id = ? AND status != 'cancelado'");
        $stmt->execute([$tenantId]);
        $veiculosTotal = (int)$stmt->fetchColumn();

        $stmt = $db->prepare(
            "SELECT pp.max_veiculos, pp.nome as plano_nome, pp.plataforma
             FROM tenants t
             LEFT JOIN platform_plans pp ON pp.id = t.platform_plan_id
             WHERE t.id = ?"
        );
        $stmt->execute([$tenantId]);
        $plano = $stmt->fetch();

        // Ranking vendedores do mes (top 5)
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
             ORDER BY vendas_mes DESC
             LIMIT 5"
        );
        $stmt->execute([$monthRange[0], $monthRange[1], $tenantId]);
        $rankingVendedores = $stmt->fetchAll();

        // Calcula comissao gerada para cada vendedor
        foreach ($rankingVendedores as &$v) {
            $v['comissao_gerada'] = round((float)$v['valor_vendas'] * (float)$v['comissao_percent'] / 100, 2);
            $v['meta_atingida'] = $v['meta_mensal'] > 0
                ? round((float)$v['valor_vendas'] / (float)$v['meta_mensal'] * 100, 1)
                : null;
        }
        unset($v);

        // Faturas vencidas (atrasadas)
        $stmt = $db->prepare(
            "SELECT COUNT(*) FROM invoices
             WHERE tenant_id = ? AND status = 'pendente' AND vencimento < CURDATE()"
        );
        $stmt->execute([$tenantId]);
        $faturasAtrasadas = (int)$stmt->fetchColumn();

        // Meta vs Resultado (Kraft) - soma das metas dos vendedores vs vendas reais
        $stmt = $db->prepare(
            "SELECT COALESCE(SUM(meta_mensal), 0) as meta_total FROM sellers WHERE tenant_id = ? AND status = 'ativo'"
        );
        $stmt->execute([$tenantId]);
        $metaTotal = (float)$stmt->fetchColumn();

        $stmt = $db->prepare(
            "SELECT COALESCE(SUM(c.valor_mensal), 0) FROM clients c
             WHERE c.tenant_id = ? AND c.created_at BETWEEN ? AND ?"
        );
        $stmt->execute([$tenantId, $monthRange[0], $monthRange[1]]);
        $resultadoTotal = (float)$stmt->fetchColumn();

        // Tickets abertos
        $stmt = $db->prepare(
            "SELECT COUNT(*) FROM support_tickets WHERE tenant_id = ? AND status IN ('aberto','em_andamento')"
        );
        $stmt->execute([$tenantId]);
        $ticketsAbertos = (int)$stmt->fetchColumn();

        Response::success([
            'clientes_ativos'        => $clientesAtivos,
            'clientes_inadimplentes' => $clientesInadimplentes,
            'cancelamentos_mes'      => $cancelamentosMes,
            'instalacoes_mes'        => $instalacoesMes,
            'os_pendentes'           => $osPendentes,
            'receita_mensal'         => round($receitaMensal, 2),
            'despesas_mensal'        => round($despesasMensal, 2),
            'lucro_mensal'           => round($receitaMensal - $despesasMensal, 2),
            'novos_clientes_mes'     => $novosClientesMes,
            'veiculos_ativos'        => $veiculosAtivos,
            'veiculos_total'         => $veiculosTotal,
            'veiculos_limite'        => $plano ? (int)$plano['max_veiculos'] : null,
            'plano_nome'             => $plano['plano_nome'] ?? null,
            'plataforma'             => $plano['plataforma'] ?? null,
            'faturas_atrasadas'      => $faturasAtrasadas,
            'ranking_vendedores'     => $rankingVendedores,
            'meta_total'             => round($metaTotal, 2),
            'resultado_total'        => round($resultadoTotal, 2),
            'meta_atingida_percent'  => $metaTotal > 0 ? round($resultadoTotal / $metaTotal * 100, 1) : null,
            'tickets_abertos'        => $ticketsAbertos,
        ]);
    }
}
