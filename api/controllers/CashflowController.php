<?php

namespace Controllers;

use Core\Auth;
use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;

class CashflowController
{
    /**
     * GET /cashflow - Fluxo de caixa consolidado
     * Params: mes (YYYY-MM), data_de, data_ate
     */
    public function index(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();

        $mes = $request->query('mes', date('Y-m'));
        $dataDe = $request->query('data_de', $mes . '-01');
        $dataAte = $request->query('data_ate', date('Y-m-t', strtotime($mes . '-01')));

        // Receitas (faturas pagas no periodo)
        $stmt = $db->prepare(
            "SELECT id, client_id, valor, vencimento as data, 'fatura' as origem,
                    CONCAT('Fatura #', id) as descricao
             FROM invoices
             WHERE tenant_id = ? AND status = 'pago'
             AND updated_at BETWEEN ? AND ?
             ORDER BY updated_at"
        );
        $stmt->execute([$tenantId, $dataDe . ' 00:00:00', $dataAte . ' 23:59:59']);
        $receitas = $stmt->fetchAll();

        // Despesas pagas no periodo
        $stmt = $db->prepare(
            "SELECT id, descricao, categoria as origem, valor, data
             FROM expenses
             WHERE tenant_id = ? AND status = 'pago'
             AND data BETWEEN ? AND ?
             ORDER BY data"
        );
        $stmt->execute([$tenantId, $dataDe, $dataAte]);
        $despesas = $stmt->fetchAll();

        $totalReceitas = array_sum(array_column($receitas, 'valor'));
        $totalDespesas = array_sum(array_column($despesas, 'valor'));

        // Despesas por categoria
        $stmt = $db->prepare(
            "SELECT categoria, COUNT(*) as qtd, COALESCE(SUM(valor), 0) as total
             FROM expenses
             WHERE tenant_id = ? AND status != 'cancelado' AND data BETWEEN ? AND ?
             GROUP BY categoria ORDER BY total DESC"
        );
        $stmt->execute([$tenantId, $dataDe, $dataAte]);
        $despesasPorCategoria = $stmt->fetchAll();

        Response::success([
            'periodo'     => ['de' => $dataDe, 'ate' => $dataAte],
            'receitas'    => round($totalReceitas, 2),
            'despesas'    => round($totalDespesas, 2),
            'saldo'       => round($totalReceitas - $totalDespesas, 2),
            'despesas_por_categoria' => $despesasPorCategoria,
            'movimentacoes' => [
                'receitas' => $receitas,
                'despesas' => $despesas,
            ],
        ]);
    }
}
