<?php

namespace Middleware;

use Core\Auth;
use Core\Database;
use Core\Debug;
use Core\JWT;
use Core\Request;
use Core\Response;

/**
 * Middleware de autenticacao JWT
 * Valida token, carrega usuario e seta Auth::user()
 */
class AuthMiddleware
{
    public function handle(Request $request, array $params = []): void
    {
        $token = $request->bearerToken();

        if (!$token) {
            Debug::log('auth', 'Token nao fornecido no header Authorization');
            Response::error('Nao autenticado. Token nao fornecido.', 401);
        }

        Debug::log('auth', 'Token recebido', ['token_prefix' => substr($token, 0, 20) . '...']);

        $jwt = new JWT();
        $payload = $jwt->decode($token);

        if (!$payload) {
            Debug::log('auth', 'Token invalido ou expirado');
            Response::error('Token invalido ou expirado.', 401);
        }

        Debug::log('auth', 'JWT decodificado', [
            'sub' => $payload['sub'] ?? null,
            'tenant_id' => $payload['tenant_id'] ?? null,
            'perfil' => $payload['perfil'] ?? null,
            'exp' => isset($payload['exp']) ? date('Y-m-d H:i:s', $payload['exp']) : null,
        ]);

        $userId = $payload['sub'] ?? null;
        if (!$userId) {
            Response::error('Token invalido: usuario nao identificado.', 401);
        }

        // Busca usuario no banco
        $db = Database::getInstance();
        $sql = "SELECT id, tenant_id, nome, email, telefone, perfil, comissao, status, last_login, created_at
                FROM users WHERE id = ? AND status = 'ativo' LIMIT 1";
        $t = microtime(true);
        $stmt = $db->prepare($sql);
        $stmt->execute([$userId]);
        $user = $stmt->fetch();
        Debug::query($sql, [$userId], microtime(true) - $t);

        if (!$user) {
            Debug::log('auth', 'Usuario nao encontrado ou inativo', ['user_id' => $userId]);
            Response::error('Usuario nao encontrado ou inativo.', 401);
        }

        // Super admin nao precisa de tenant
        // Usuarios normais precisam de tenant_id
        if (!$user['tenant_id'] && $user['perfil'] !== 'super_admin') {
            Response::error('Usuario sem acesso a tenant.', 403);
        }

        Debug::log('auth', 'Autenticado com sucesso', [
            'user_id' => $user['id'],
            'nome' => $user['nome'],
            'perfil' => $user['perfil'],
            'tenant_id' => $user['tenant_id'],
        ]);

        Auth::setUser($user);
    }
}
