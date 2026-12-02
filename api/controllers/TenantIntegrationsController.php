<?php

namespace Controllers;

use Core\Auth;
use Core\Crypto;
use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;
use Core\Validator;

class TenantIntegrationsController
{
    /**
     * Campos sensiveis cifrados via Core\Crypto antes de gravar.
     * Decifrados apenas no ponto de uso (test()).
     */
    private const ENCRYPTED_FIELDS = ['api_key', 'api_secret', 'senha', 'token'];

    private static function encryptFields(array $data): array
    {
        foreach (self::ENCRYPTED_FIELDS as $field) {
            if (array_key_exists($field, $data) && $data[$field] !== null && $data[$field] !== '') {
                $data[$field] = Crypto::maybeEncrypt((string)$data[$field]);
            }
        }
        return $data;
    }

    /**
     * GET /integrations - Lista integracoes do tenant
     */
    public function index(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();

        $stmt = $db->prepare(
            "SELECT id, tenant_id, tipo, url, usuario, session_id, config_extra, status, created_at, updated_at
             FROM tenant_integrations WHERE tenant_id = ? ORDER BY tipo"
        );
        $stmt->execute([$tenantId]);

        Response::success($stmt->fetchAll());
    }

    /**
     * POST /integrations - Cria/atualiza integracao
     */
    public function store(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();

        Validator::check($request->all(), [
            'tipo' => 'required|string',
        ]);

        $tipo = $request->input('tipo');
        $db = Database::getInstance();

        // Verifica se ja existe (unique: tenant_id + tipo)
        $stmt = $db->prepare("SELECT id FROM tenant_integrations WHERE tenant_id = ? AND tipo = ?");
        $stmt->execute([$tenantId, $tipo]);
        $existing = $stmt->fetch();

        $data = [
            'url'          => $request->input('url'),
            'api_key'      => $request->input('api_key'),
            'api_secret'   => $request->input('api_secret'),
            'usuario'      => $request->input('usuario'),
            'senha'        => $request->input('senha'),
            'token'        => $request->input('token'),
            'session_id'   => $request->input('session_id'),
            'config_extra' => $request->input('config_extra') ? json_encode($request->input('config_extra')) : null,
            'status'       => $request->input('status', 'ativo'),
        ];
        $data = self::encryptFields($data);

        if ($existing) {
            $sets = [];
            $bindings = [];
            foreach ($data as $key => $value) {
                if ($value !== null) {
                    $sets[] = "`{$key}` = ?";
                    $bindings[] = $value;
                }
            }
            $sets[] = "updated_at = NOW()";
            $bindings[] = $existing['id'];

            $db->prepare("UPDATE tenant_integrations SET " . implode(', ', $sets) . " WHERE id = ?")->execute($bindings);
            $id = $existing['id'];
            $msg = 'Integracao atualizada.';
        } else {
            $fields = ['tenant_id', 'tipo'];
            $values = [$tenantId, $tipo];
            $placeholders = ['?', '?'];

            foreach ($data as $key => $value) {
                if ($value !== null) {
                    $fields[] = "`{$key}`";
                    $values[] = $value;
                    $placeholders[] = '?';
                }
            }
            $fields[] = 'created_at';
            $fields[] = 'updated_at';
            $placeholders[] = 'NOW()';
            $placeholders[] = 'NOW()';

            $sql = "INSERT INTO tenant_integrations (" . implode(', ', $fields) . ") VALUES (" . implode(', ', $placeholders) . ")";
            $db->prepare($sql)->execute($values);
            $id = $db->lastInsertId();
            $msg = 'Integracao criada.';
        }

        $stmt = $db->prepare(
            "SELECT id, tenant_id, tipo, url, usuario, session_id, config_extra, status, created_at, updated_at
             FROM tenant_integrations WHERE id = ?"
        );
        $stmt->execute([$id]);

        Response::success($stmt->fetch(), $msg, $existing ? 200 : 201);
    }

    /**
     * GET /integrations/{id} - Detalhe da integracao
     */
    public function show(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();

        $stmt = $db->prepare("SELECT * FROM tenant_integrations WHERE id = ? AND tenant_id = ?");
        $stmt->execute([$id, $tenantId]);
        $integration = $stmt->fetch();

        if (!$integration) {
            Response::error('Integracao nao encontrada.', 404);
        }

        Response::success($integration);
    }

    /**
     * PUT /integrations/{id} - Atualiza integracao
     */
    public function update(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();

        $stmt = $db->prepare("SELECT id FROM tenant_integrations WHERE id = ? AND tenant_id = ?");
        $stmt->execute([$id, $tenantId]);
        if (!$stmt->fetch()) {
            Response::error('Integracao nao encontrada.', 404);
        }

        $allowed = ['url', 'api_key', 'api_secret', 'usuario', 'senha', 'token', 'session_id', 'config_extra', 'status'];
        $data = $request->only($allowed);

        if (isset($data['config_extra']) && is_array($data['config_extra'])) {
            $data['config_extra'] = json_encode($data['config_extra']);
        }
        $data = self::encryptFields($data);

        $sets = [];
        $bindings = [];
        foreach ($data as $key => $value) {
            $sets[] = "`{$key}` = ?";
            $bindings[] = $value;
        }
        $sets[] = "updated_at = NOW()";
        $bindings[] = $id;

        $db->prepare("UPDATE tenant_integrations SET " . implode(', ', $sets) . " WHERE id = ?")->execute($bindings);

        $stmt = $db->prepare("SELECT * FROM tenant_integrations WHERE id = ?");
        $stmt->execute([$id]);
        Response::success($stmt->fetch(), 'Integracao atualizada.');
    }

    /**
     * DELETE /integrations/{id} - Remove integracao
     */
    public function destroy(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();

        $stmt = $db->prepare("SELECT id FROM tenant_integrations WHERE id = ? AND tenant_id = ?");
        $stmt->execute([$id, $tenantId]);
        if (!$stmt->fetch()) {
            Response::error('Integracao nao encontrada.', 404);
        }

        $db->prepare("DELETE FROM tenant_integrations WHERE id = ? AND tenant_id = ?")->execute([$id, $tenantId]);
        Response::success(null, 'Integracao removida.');
    }

    /**
     * GET /integrations/stats - Estatísticas de uso (SMS e Email)
     */
    public function stats(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();

        // Contar e-mails enviados (notifications com canal=email)
        $stmt = $db->prepare(
            "SELECT COUNT(*) FROM notifications WHERE tenant_id = ? AND canal = 'email'"
        );
        $stmt->execute([$tenantId]);
        $emailCount = (int)$stmt->fetchColumn();

        // Contar SMS enviados (notifications com canal=sms)
        $stmt = $db->prepare(
            "SELECT COUNT(*) FROM notifications WHERE tenant_id = ? AND canal = 'sms'"
        );
        $stmt->execute([$tenantId]);
        $smsCount = (int)$stmt->fetchColumn();

        // WhatsApp enviados
        $stmt = $db->prepare(
            "SELECT COUNT(*) FROM whatsapp_history WHERE tenant_id = ?"
        );
        $stmt->execute([$tenantId]);
        $whatsappCount = (int)$stmt->fetchColumn();

        Response::success([
            'email_enviados' => $emailCount,
            'sms_enviados' => $smsCount,
            'whatsapp_enviados' => $whatsappCount,
        ]);
    }

    /**
     * POST /integrations/{id}/test - Testa conexao da integracao
     */
    public function test(Request $request, Router $router): void
    {
        $id = (int)$router->getParam('id');
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();

        $stmt = $db->prepare("SELECT * FROM tenant_integrations WHERE id = ? AND tenant_id = ?");
        $stmt->execute([$id, $tenantId]);
        $integration = $stmt->fetch();

        if (!$integration) {
            Response::error('Integracao nao encontrada.', 404);
        }

        $result = ['tipo' => $integration['tipo'], 'success' => false, 'message' => ''];

        try {
            // Decifra credenciais cifradas (a partir de v5.5.3) antes de usar
            $apiKey = (string)Crypto::maybeDecrypt((string)($integration['api_key'] ?? ''));
            $token  = (string)Crypto::maybeDecrypt((string)($integration['token'] ?? ''));
            $senha  = (string)Crypto::maybeDecrypt((string)($integration['senha'] ?? ''));

            switch ($integration['tipo']) {
                case 'whatsapp':
                    $config = json_decode($integration['config_extra'] ?? '{}', true);
                    $service = new \Services\WhatsApp\WhatsAppService(
                        $integration['url'],
                        $apiKey,
                        $config['session'] ?? $integration['session_id'] ?? 'default'
                    );
                    $service->getQrCode($config['session'] ?? 'default');
                    $result['success'] = true;
                    $result['message'] = 'Conexao WhatsApp OK.';
                    break;

                case 'traccar_v4':
                case 'traccar_v5':
                case 'traccar_v6':
                    // Excecao ao "1 cliente unico": este eh um teste de conexao de uma linha
                    // especifica de tenant_integrations (nao necessariamente a ativa).
                    // NAO usar Factory aqui pois Factory retorna config ativa, nao a linha sob teste.
                    $version = str_replace('traccar_', '', $integration['tipo']);
                    $service = new \Services\Tracking\TraccarService(
                        $integration['url'],
                        $apiKey,
                        $version
                    );
                    $service->getPositions([]);
                    $result['success'] = true;
                    $result['message'] = 'Conexao Traccar OK.';
                    break;

                case 'asaas':
                    $sandbox = str_contains($integration['url'] ?? '', 'sandbox');
                    $service = new \Services\Billing\AsaasService($apiKey, $sandbox);
                    $service->getCharge('test');
                    $result['success'] = true;
                    $result['message'] = 'Conexao Asaas OK.';
                    break;

                default:
                    $result['message'] = 'Teste nao implementado para tipo: ' . $integration['tipo'];
            }
        } catch (\Throwable $e) {
            $result['message'] = 'Erro: ' . $e->getMessage();
        }

        Response::success($result);
    }
}
