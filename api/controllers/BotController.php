<?php

namespace Controllers;

use Core\Auth;
use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;

/**
 * Bot WhatsApp - Respostas automaticas
 * Processa mensagens recebidas e responde automaticamente
 */
class BotController
{
    /**
     * POST /bot/webhook - Webhook para receber mensagens do WhatsApp
     * Rota publica (sem auth) - chamada pela Evolution API
     */
    public function webhook(Request $request, Router $router): void
    {
        $data = $request->all();
        $number = $data['data']['key']['remoteJid'] ?? $data['number'] ?? null;
        $message = $data['data']['message']['conversation']
            ?? $data['data']['message']['extendedTextMessage']['text']
            ?? $data['message'] ?? null;

        if (!$number || !$message) {
            Response::success(null, 'Ignorado.');
            return;
        }

        // Limpa numero (remove @s.whatsapp.net e nao-digitos)
        $number = preg_replace('/@.*$/', '', $number);
        $number = preg_replace('/\D/', '', $number);

        // Identifica tenant pelo numero WhatsApp configurado
        $db = Database::getInstance();
        $stmt = $db->prepare(
            "SELECT ti.tenant_id, ts.bot_whatsapp_ativo, ts.texto_bot_whatsapp
             FROM tenant_integrations ti
             LEFT JOIN tenant_settings ts ON ts.tenant_id = ti.tenant_id
             WHERE ti.tipo = 'whatsapp' AND ti.status = 'ativo'"
        );
        $stmt->execute();
        $tenants = $stmt->fetchAll();

        // Tenta encontrar cliente pelo telefone em qualquer tenant com bot ativo
        foreach ($tenants as $tenant) {
            if (!(int)$tenant['bot_whatsapp_ativo']) continue;

            $tenantId = $tenant['tenant_id'];

            // Busca cliente pelo telefone
            $cleanNumber = $number;
            if (strpos($cleanNumber, '55') === 0) {
                $cleanNumber = substr($cleanNumber, 2);
            }

            $stmt = $db->prepare(
                "SELECT c.id, c.nome, c.telefone, c.status FROM clients c
                 WHERE c.tenant_id = ? AND (
                     REPLACE(REPLACE(REPLACE(REPLACE(c.telefone, '(', ''), ')', ''), '-', ''), ' ', '') LIKE ?
                     OR REPLACE(REPLACE(REPLACE(REPLACE(c.telefone, '(', ''), ')', ''), '-', ''), ' ', '') LIKE ?
                 ) LIMIT 1"
            );
            $stmt->execute([$tenantId, "%{$cleanNumber}%", "%{$number}%"]);
            $client = $stmt->fetch();

            if (!$client) continue;

            $msgLower = mb_strtolower(trim($message));
            $resposta = $this->processCommand($msgLower, $client, $tenantId, $db);

            if ($resposta) {
                // Enfileira resposta
                $db->prepare(
                    "INSERT INTO whatsapp_queue (tenant_id, numero, cliente_nome, texto, status, created_at)
                     VALUES (?, ?, ?, ?, 'pendente', NOW())"
                )->execute([$tenantId, $number, $client['nome'], $resposta]);

                // Log da mensagem recebida
                $db->prepare(
                    "INSERT INTO whatsapp_history (tenant_id, numero, direcao, mensagem, created_at)
                     VALUES (?, ?, 'recebida', ?, NOW())"
                )->execute([$tenantId, $number, $message]);
            }

            Response::success(null, 'Processado.');
            return;
        }

        Response::success(null, 'Cliente nao identificado.');
    }

    /**
     * Processa comando do cliente e retorna resposta
     */
    private function processCommand(string $message, array $client, int $tenantId, \PDO $db): ?string
    {
        // Menu principal
        if (in_array($message, ['menu', 'oi', 'ola', 'olá', 'hi', 'bom dia', 'boa tarde', 'boa noite', 'inicio', 'ajuda'])) {
            return "Ola {$client['nome']}! Sou o assistente virtual.\n\n"
                . "Digite o numero da opcao desejada:\n"
                . "1 - Segunda via de fatura\n"
                . "2 - Status do meu servico\n"
                . "3 - Carta de apresentacao\n"
                . "4 - Falar com suporte\n"
                . "0 - Encerrar";
        }

        // 1 - Segunda via fatura
        if ($message === '1' || str_contains($message, 'segunda via') || str_contains($message, 'fatura') || str_contains($message, 'boleto')) {
            $stmt = $db->prepare(
                "SELECT id, valor, vencimento, status FROM invoices
                 WHERE client_id = ? AND tenant_id = ? AND status = 'pendente'
                 ORDER BY vencimento ASC LIMIT 3"
            );
            $stmt->execute([$client['id'], $tenantId]);
            $faturas = $stmt->fetchAll();

            if (empty($faturas)) {
                return "Voce nao possui faturas pendentes no momento. Tudo em dia!";
            }

            $texto = "Suas faturas pendentes:\n\n";
            foreach ($faturas as $f) {
                $texto .= "Fatura #{$f['id']}\n"
                    . "Valor: R$ " . number_format((float)$f['valor'], 2, ',', '.') . "\n"
                    . "Vencimento: " . date('d/m/Y', strtotime($f['vencimento'])) . "\n\n";
            }

            // Busca chave PIX do tenant
            $stmt = $db->prepare("SELECT chave_pix FROM tenant_settings WHERE tenant_id = ?");
            $stmt->execute([$tenantId]);
            $settings = $stmt->fetch();

            if (!empty($settings['chave_pix'])) {
                $texto .= "Chave PIX: {$settings['chave_pix']}\n";
            }

            $texto .= "\nPara mais opcoes, digite *menu*.";
            return $texto;
        }

        // 2 - Status do servico
        if ($message === '2' || str_contains($message, 'status') || str_contains($message, 'servico')) {
            $statusMap = [
                'ativo' => 'Ativo - Tudo funcionando normalmente',
                'inadimplente' => 'Inadimplente - Regularize suas faturas para manter o servico',
                'suspenso' => 'Suspenso - Entre em contato com o suporte',
                'cancelado' => 'Cancelado',
            ];

            $statusText = $statusMap[$client['status']] ?? $client['status'];

            // Conta veiculos
            $stmt = $db->prepare("SELECT COUNT(*) FROM vehicles WHERE client_id = ? AND tenant_id = ? AND status = 'ativo'");
            $stmt->execute([$client['id'], $tenantId]);
            $veiculos = (int)$stmt->fetchColumn();

            return "Status da sua conta: *{$statusText}*\n"
                . "Veiculos ativos: {$veiculos}\n\n"
                . "Para mais opcoes, digite *menu*.";
        }

        // 3 - Carta de apresentacao
        if ($message === '3' || str_contains($message, 'carta') || str_contains($message, 'apresenta')) {
            $stmt = $db->prepare("SELECT empresa_nome, cnpj, telefone, email FROM tenants WHERE id = ?");
            $stmt->execute([$tenantId]);
            $tenant = $stmt->fetch();

            // Busca veiculos do cliente
            $stmt = $db->prepare(
                "SELECT v.placa, v.marca, v.modelo FROM vehicles v
                 WHERE v.client_id = ? AND v.tenant_id = ? AND v.status = 'ativo'"
            );
            $stmt->execute([$client['id'], $tenantId]);
            $veiculos = $stmt->fetchAll();

            $texto = "CARTA DE APRESENTACAO\n\n"
                . "A empresa *{$tenant['empresa_nome']}* (CNPJ: {$tenant['cnpj']}) "
                . "declara que o(a) Sr(a) *{$client['nome']}* e nosso(a) cliente "
                . "e possui servico de rastreamento veicular ativo.\n\n";

            if (!empty($veiculos)) {
                $texto .= "Veiculos monitorados:\n";
                foreach ($veiculos as $v) {
                    $texto .= "- {$v['placa']} ({$v['marca']} {$v['modelo']})\n";
                }
            }

            $texto .= "\nContato: {$tenant['telefone']}\n"
                . "Email: {$tenant['email']}\n"
                . "Data: " . date('d/m/Y') . "\n\n"
                . "Para mais opcoes, digite *menu*.";

            return $texto;
        }

        // 4 - Suporte
        if ($message === '4' || str_contains($message, 'suporte') || str_contains($message, 'atendente') || str_contains($message, 'humano')) {
            // Cria ticket automatico
            $db->prepare(
                "INSERT INTO support_tickets (tenant_id, client_id, assunto, descricao, prioridade, status, created_at, updated_at)
                 VALUES (?, ?, 'Solicitacao via WhatsApp', 'Cliente solicitou atendimento via bot WhatsApp.', 'media', 'aberto', NOW(), NOW())"
            )->execute([$tenantId, $client['id']]);

            return "Sua solicitacao de atendimento foi registrada! "
                . "Em breve um de nossos atendentes entrara em contato.\n\n"
                . "Para mais opcoes, digite *menu*.";
        }

        // 0 - Encerrar
        if ($message === '0' || str_contains($message, 'encerrar') || str_contains($message, 'sair')) {
            return "Atendimento encerrado. Obrigado, {$client['nome']}! Qualquer duvida, digite *menu*.";
        }

        // Comando nao reconhecido
        return "Desculpe, nao entendi. Digite *menu* para ver as opcoes disponiveis.";
    }

    /**
     * GET /bot/config - Retorna configuracao do bot (admin)
     */
    public function config(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();

        $stmt = $db->prepare(
            "SELECT bot_whatsapp_ativo, texto_bot_whatsapp, hora_inicio_disparo, hora_fim_disparo
             FROM tenant_settings WHERE tenant_id = ?"
        );
        $stmt->execute([$tenantId]);
        $config = $stmt->fetch();

        Response::success($config ?: [
            'bot_whatsapp_ativo' => 0,
            'texto_bot_whatsapp' => null,
            'hora_inicio_disparo' => '08:00',
            'hora_fim_disparo' => '20:00',
        ]);
    }

    /**
     * PUT /bot/config - Atualiza configuracao do bot (admin)
     */
    public function updateConfig(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();

        $stmt = $db->prepare("SELECT id FROM tenant_settings WHERE tenant_id = ?");
        $stmt->execute([$tenantId]);
        if (!$stmt->fetch()) {
            $db->prepare("INSERT INTO tenant_settings (tenant_id, created_at, updated_at) VALUES (?, NOW(), NOW())")->execute([$tenantId]);
        }

        $sets = [];
        $bindings = [];

        $allowed = ['bot_whatsapp_ativo', 'texto_bot_whatsapp', 'hora_inicio_disparo', 'hora_fim_disparo'];
        foreach ($allowed as $field) {
            $value = $request->input($field);
            if ($value !== null) {
                $sets[] = "`{$field}` = ?";
                $bindings[] = $value;
            }
        }

        if (empty($sets)) {
            Response::error('Nenhum campo para atualizar.', 422);
        }

        $sets[] = "updated_at = NOW()";
        $bindings[] = $tenantId;

        $db->prepare("UPDATE tenant_settings SET " . implode(', ', $sets) . " WHERE tenant_id = ?")->execute($bindings);

        Response::success(null, 'Configuracao do bot atualizada.');
    }
}
