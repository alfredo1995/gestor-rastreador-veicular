<?php

namespace Controllers;

use Core\Auth;
use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;
use Core\Validator;

class WhatsAppController
{
    private function getService(): ?\Services\WhatsApp\WhatsAppService
    {
        $db = Database::getInstance();
        $tenantId = Auth::tenantId();

        // Busca config WhatsApp na tabela tenant_integrations
        $stmt = $db->prepare(
            "SELECT tipo, url, api_key, config_extra, session_id FROM tenant_integrations
             WHERE tenant_id = ? AND tipo = 'whatsapp' AND status = 'ativo' LIMIT 1"
        );
        $stmt->execute([$tenantId]);
        $integration = $stmt->fetch();

        if (!$integration) {
            return null;
        }

        $config = json_decode($integration['config_extra'] ?? '{}', true);
        return new \Services\WhatsApp\WhatsAppService(
            $integration['url'],
            $integration['api_key'],
            $integration['session_id'] ?? $config['session'] ?? 'default'
        );
    }

    /**
     * GET /whatsapp/status - Status da conexao
     */
    public function status(Request $request, Router $router): void
    {
        $service = $this->getService();
        if (!$service) {
            Response::success(['connected' => false, 'message' => 'WhatsApp nao configurado.']);
            return;
        }

        Response::success(['connected' => true, 'message' => 'Configuracao encontrada.']);
    }

    /**
     * GET /whatsapp/qrcode - QR Code para conectar
     */
    public function qrcode(Request $request, Router $router): void
    {
        $service = $this->getService();
        if (!$service) {
            Response::error('WhatsApp nao configurado para este tenant.', 422);
        }

        $result = $service->getQrCode($request->query('instance', 'default'));
        Response::success($result);
    }

    /**
     * POST /whatsapp/send - Enviar mensagem
     */
    public function send(Request $request, Router $router): void
    {
        $service = $this->getService();
        if (!$service) {
            Response::error('WhatsApp nao configurado.', 422);
        }

        Validator::check($request->all(), [
            'numero'   => 'required|string',
            'mensagem' => 'required|string',
        ]);

        $result = $service->sendText(
            $request->input('numero'),
            $request->input('mensagem')
        );

        // Log na fila
        $db = Database::getInstance();
        $stmt = $db->prepare(
            "INSERT INTO whatsapp_queue (tenant_id, numero, cliente_nome, texto, status, enviado_em, created_at)
             VALUES (?, ?, ?, ?, 'enviado', NOW(), NOW())"
        );
        $stmt->execute([
            Auth::tenantId(),
            $request->input('numero'),
            $request->input('cliente_nome'),
            $request->input('mensagem'),
        ]);

        Response::success($result, 'Mensagem enviada.');
    }

    /**
     * POST /whatsapp/send-media - Enviar midia
     */
    public function sendMedia(Request $request, Router $router): void
    {
        $service = $this->getService();
        if (!$service) {
            Response::error('WhatsApp nao configurado.', 422);
        }

        Validator::check($request->all(), [
            'numero'    => 'required|string',
            'media_url' => 'required|string',
            'caption'   => 'nullable|string',
        ]);

        $result = $service->sendMedia(
            $request->input('numero'),
            $request->input('caption', ''),
            $request->input('media_url'),
            $request->input('media_type', 'image')
        );

        Response::success($result, 'Midia enviada.');
    }

    /**
     * GET /whatsapp/history - Historico de mensagens
     */
    public function history(Request $request, Router $router): void
    {
        $db = Database::getInstance();
        $tenantId = Auth::tenantId();
        $page = max(1, (int)$request->query('page', 1));
        $perPage = 20;
        $offset = ($page - 1) * $perPage;

        $stmt = $db->prepare("SELECT COUNT(*) FROM whatsapp_queue WHERE tenant_id = ?");
        $stmt->execute([$tenantId]);
        $total = (int)$stmt->fetchColumn();

        $stmt = $db->prepare(
            "SELECT * FROM whatsapp_queue WHERE tenant_id = ? ORDER BY created_at DESC LIMIT {$perPage} OFFSET {$offset}"
        );
        $stmt->execute([$tenantId]);

        Response::paginated($stmt->fetchAll(), $total, $page, $perPage);
    }
}
