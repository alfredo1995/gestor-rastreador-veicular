<?php

namespace Controllers;

use Core\Auth;
use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;

/**
 * Automacoes do sistema (executar via cron ou manualmente)
 * Todos endpoints exigem perfil admin
 */
class AutomationController
{
    /**
     * POST /automations/block-overdue - Bloqueia clientes inadimplentes (Proposta RASTOR)
     * Marca como 'inadimplente' clientes com faturas vencidas ha mais de X dias
     */
    public function blockOverdue(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();
        $diasTolerancia = (int)$request->input('dias', 15);

        // Busca clientes ativos com faturas vencidas
        $stmt = $db->prepare(
            "SELECT DISTINCT c.id, c.nome, c.telefone,
                    COUNT(inv.id) as faturas_atrasadas,
                    MIN(inv.vencimento) as vencimento_mais_antigo
             FROM clients c
             JOIN invoices inv ON inv.client_id = c.id AND inv.tenant_id = c.tenant_id
             WHERE c.tenant_id = ? AND c.status = 'ativo'
             AND inv.status = 'pendente' AND inv.vencimento < DATE_SUB(CURDATE(), INTERVAL ? DAY)
             GROUP BY c.id, c.nome, c.telefone"
        );
        $stmt->execute([$tenantId, $diasTolerancia]);
        $clientes = $stmt->fetchAll();

        $bloqueados = 0;
        foreach ($clientes as $cliente) {
            // Atualiza status para inadimplente
            $db->prepare("UPDATE clients SET status = 'inadimplente', updated_at = NOW() WHERE id = ? AND tenant_id = ?")
                ->execute([$cliente['id'], $tenantId]);

            // Registra no historico
            $db->prepare(
                "INSERT INTO client_status_history (tenant_id, client_id, user_id, status_anterior, status_novo, motivo, created_at)
                 VALUES (?, ?, ?, 'ativo', 'inadimplente', ?, NOW())"
            )->execute([
                $tenantId,
                $cliente['id'],
                Auth::id(),
                "Bloqueio automatico: {$cliente['faturas_atrasadas']} fatura(s) vencida(s) ha mais de {$diasTolerancia} dias",
            ]);

            $bloqueados++;
        }

        Response::success([
            'bloqueados'       => $bloqueados,
            'dias_tolerancia'  => $diasTolerancia,
            'clientes'         => $clientes,
        ], "Bloqueio automatico: {$bloqueados} cliente(s) marcados como inadimplente.");
    }

    /**
     * POST /automations/generate-invoices - Gera faturas recorrentes
     * Cria faturas para clientes ativos com periodicidade configurada
     */
    public function generateInvoices(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();

        // Busca clientes ativos com valor_mensal e sem fatura pendente para o mes atual
        $stmt = $db->prepare(
            "SELECT c.id, c.nome, c.valor_mensal, c.desconto, c.forma_pagamento, c.cpf_cnpj, c.telefone
             FROM clients c
             WHERE c.tenant_id = ? AND c.status = 'ativo' AND c.valor_mensal > 0
             AND c.id NOT IN (
                 SELECT inv.client_id FROM invoices inv
                 WHERE inv.tenant_id = ? AND inv.vencimento >= ?
                 AND inv.status != 'cancelado'
             )"
        );
        $vencimento = date('Y-m-10'); // dia 10 do mes atual
        $stmt->execute([$tenantId, $tenantId, date('Y-m-01')]);
        $clientes = $stmt->fetchAll();

        $geradas = 0;
        foreach ($clientes as $cliente) {
            $valor = (float)$cliente['valor_mensal'] - (float)($cliente['desconto'] ?? 0);
            if ($valor <= 0) continue;

            $db->prepare(
                "INSERT INTO invoices (tenant_id, client_id, valor, vencimento, status, cpf_cliente, telefone_cliente, recorrente, created_at)
                 VALUES (?, ?, ?, ?, 'pendente', ?, ?, 1, NOW())"
            )->execute([
                $tenantId,
                $cliente['id'],
                $valor,
                $vencimento,
                $cliente['cpf_cnpj'],
                $cliente['telefone'],
            ]);

            $geradas++;
        }

        Response::success([
            'faturas_geradas' => $geradas,
            'vencimento'      => $vencimento,
        ], "Geradas {$geradas} fatura(s) recorrente(s).");
    }

    /**
     * POST /automations/notify-overdue - Notifica clientes com faturas vencidas via WhatsApp (Proposta)
     */
    public function notifyOverdue(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();

        $stmt = $db->prepare(
            "SELECT c.id, c.nome, c.telefone, inv.id as invoice_id, inv.valor, inv.vencimento,
                    DATEDIFF(CURDATE(), inv.vencimento) as dias_atraso
             FROM invoices inv
             JOIN clients c ON c.id = inv.client_id
             WHERE inv.tenant_id = ? AND inv.status = 'pendente' AND inv.vencimento < CURDATE()
             AND c.telefone IS NOT NULL AND c.telefone != ''
             ORDER BY inv.vencimento ASC"
        );
        $stmt->execute([$tenantId]);
        $faturas = $stmt->fetchAll();

        $enfileiradas = 0;
        foreach ($faturas as $fatura) {
            $texto = "Ola {$fatura['nome']}, identificamos que sua fatura no valor de R$ "
                . number_format((float)$fatura['valor'], 2, ',', '.')
                . " venceu em " . date('d/m/Y', strtotime($fatura['vencimento']))
                . " ({$fatura['dias_atraso']} dias). Por favor, regularize para evitar suspensao do servico.";

            $db->prepare(
                "INSERT INTO whatsapp_queue (tenant_id, numero, cliente_nome, texto, invoice_id, status, created_at)
                 VALUES (?, ?, ?, ?, ?, 'pendente', NOW())"
            )->execute([$tenantId, $fatura['telefone'], $fatura['nome'], $texto, $fatura['invoice_id']]);

            $enfileiradas++;
        }

        Response::success([
            'mensagens_enfileiradas' => $enfileiradas,
            'faturas_vencidas'       => count($faturas),
        ], "{$enfileiradas} mensagem(ns) adicionada(s) a fila do WhatsApp.");
    }

    /**
     * POST /automations/notify-due-soon - Notifica faturas proximas do vencimento (Proposta)
     */
    public function notifyDueSoon(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();
        $diasAntes = (int)$request->input('dias', 3);

        $stmt = $db->prepare(
            "SELECT c.id, c.nome, c.telefone, inv.id as invoice_id, inv.valor, inv.vencimento
             FROM invoices inv
             JOIN clients c ON c.id = inv.client_id
             WHERE inv.tenant_id = ? AND inv.status = 'pendente'
             AND inv.vencimento BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL ? DAY)
             AND c.telefone IS NOT NULL AND c.telefone != ''
             ORDER BY inv.vencimento ASC"
        );
        $stmt->execute([$tenantId, $diasAntes]);
        $faturas = $stmt->fetchAll();

        $enfileiradas = 0;
        foreach ($faturas as $fatura) {
            $texto = "Ola {$fatura['nome']}, lembramos que sua fatura no valor de R$ "
                . number_format((float)$fatura['valor'], 2, ',', '.')
                . " vence em " . date('d/m/Y', strtotime($fatura['vencimento']))
                . ". Evite atrasos e mantenha seu servico ativo!";

            $db->prepare(
                "INSERT INTO whatsapp_queue (tenant_id, numero, cliente_nome, texto, invoice_id, status, created_at)
                 VALUES (?, ?, ?, ?, ?, 'pendente', NOW())"
            )->execute([$tenantId, $fatura['telefone'], $fatura['nome'], $texto, $fatura['invoice_id']]);

            $enfileiradas++;
        }

        Response::success([
            'mensagens_enfileiradas' => $enfileiradas,
            'dias_antecedencia'      => $diasAntes,
        ], "{$enfileiradas} lembrete(s) adicionado(s) a fila do WhatsApp.");
    }

    /**
     * POST /automations/process-whatsapp-queue - Processa fila do WhatsApp
     * Envia mensagens pendentes usando WhatsAppService
     */
    public function processWhatsAppQueue(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();

        // Busca config WhatsApp
        $stmt = $db->prepare(
            "SELECT tipo, api_url, api_key, config FROM tenant_integrations
             WHERE tenant_id = ? AND tipo = 'whatsapp' AND status = 'ativo' LIMIT 1"
        );
        $stmt->execute([$tenantId]);
        $integration = $stmt->fetch();

        if (!$integration) {
            Response::error('WhatsApp nao configurado.', 422);
        }

        $config = json_decode($integration['config'] ?? '{}', true);
        $whatsapp = new \Services\WhatsApp\WhatsAppService(
            $integration['api_url'],
            $integration['api_key'],
            $config['session'] ?? 'default'
        );

        // Busca mensagens pendentes (max 50 por vez)
        $stmt = $db->prepare(
            "SELECT * FROM whatsapp_queue WHERE tenant_id = ? AND status = 'pendente' ORDER BY created_at ASC LIMIT 50"
        );
        $stmt->execute([$tenantId]);
        $mensagens = $stmt->fetchAll();

        $enviadas = 0;
        $erros = 0;

        foreach ($mensagens as $msg) {
            try {
                $whatsapp->sendText($msg['numero'], $msg['texto']);
                $db->prepare("UPDATE whatsapp_queue SET status = 'enviado', enviado_em = NOW(), updated_at = NOW() WHERE id = ?")
                    ->execute([$msg['id']]);
                $enviadas++;
            } catch (\Throwable $e) {
                $db->prepare("UPDATE whatsapp_queue SET status = 'erro', updated_at = NOW() WHERE id = ?")
                    ->execute([$msg['id']]);
                $erros++;
            }
        }

        Response::success([
            'total_fila'  => count($mensagens),
            'enviadas'    => $enviadas,
            'erros'       => $erros,
        ], "Processadas {$enviadas} mensagem(ns), {$erros} erro(s).");
    }

    /**
     * POST /automations/notify-payment - Notifica pagamento confirmado (Proposta)
     */
    public function notifyPayment(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $invoiceId = (int)$request->input('invoice_id');

        $db = Database::getInstance();
        $stmt = $db->prepare(
            "SELECT c.nome, c.telefone, inv.valor, inv.vencimento
             FROM invoices inv JOIN clients c ON c.id = inv.client_id
             WHERE inv.id = ? AND inv.tenant_id = ?"
        );
        $stmt->execute([$invoiceId, $tenantId]);
        $data = $stmt->fetch();

        if (!$data || empty($data['telefone'])) {
            Response::error('Fatura ou telefone nao encontrado.', 422);
        }

        $texto = "Ola {$data['nome']}, confirmamos o recebimento do pagamento de R$ "
            . number_format((float)$data['valor'], 2, ',', '.')
            . " ref. fatura #{$invoiceId}. Obrigado!";

        $db->prepare(
            "INSERT INTO whatsapp_queue (tenant_id, numero, cliente_nome, texto, invoice_id, status, created_at)
             VALUES (?, ?, ?, ?, ?, 'pendente', NOW())"
        )->execute([$tenantId, $data['telefone'], $data['nome'], $texto, $invoiceId]);

        Response::success(null, 'Notificacao de pagamento enfileirada.');
    }
}
