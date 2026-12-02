<?php

namespace Controllers;

use Core\Auth;
use Core\Database;
use Core\JWT;
use Core\Request;
use Core\Response;
use Core\Router;
use Core\Security;
use Core\Validator;

class AuthController
{
    public function login(Request $request, Router $router): void
    {
        $ip = $request->ip();

        // Rate limiting: 5 tentativas por IP a cada 5 minutos
        if (!Security::rateLimit('login', $ip, 5, 300)) {
            $remaining = Security::remainingAttempts('login', $ip, 5);
            Response::error('Muitas tentativas de login. Tente novamente em 5 minutos.', 429);
        }

        Validator::check($request->all(), [
            'email' => 'required|email',
            'senha' => 'required|string',
        ]);

        $email = $request->input('email');
        $senha = $request->input('senha');

        // Rate limiting por email tambem: 10 tentativas por email a cada 15 minutos
        if (!Security::rateLimit('login_email', $email, 10, 900)) {
            Response::error('Muitas tentativas para este email. Tente novamente mais tarde.', 429);
        }

        $db = Database::getInstance();
        $stmt = $db->prepare(
            "SELECT u.*, t.empresa_nome, t.status as tenant_status, t.modo_operacao
             FROM users u
             LEFT JOIN tenants t ON t.id = u.tenant_id
             WHERE u.email = ? LIMIT 1"
        );
        $stmt->execute([$email]);
        $user = $stmt->fetch();

        if (!$user || !password_verify($senha, $user['senha'])) {
            Response::error('Credenciais invalidas.', 401);
        }

        // Login OK - limpa rate limit
        Security::clearRateLimit('login', $ip);
        Security::clearRateLimit('login_email', $email);

        if ($user['status'] !== 'ativo') {
            Response::error('Usuario inativo. Contate o administrador.', 403);
        }

        // Super admin nao precisa de tenant ativo
        if ($user['perfil'] !== 'super_admin') {
            if (!$user['tenant_id'] || $user['tenant_status'] !== 'ativo') {
                Response::error('Conta da empresa suspensa.', 403);
            }
        }

        // Atualiza last_login
        $db->prepare("UPDATE users SET last_login = NOW() WHERE id = ?")->execute([$user['id']]);

        // Gera JWT
        $jwt = new JWT();
        $token = $jwt->encode([
            'sub'       => $user['id'],
            'tenant_id' => $user['tenant_id'],
            'perfil'    => $user['perfil'],
        ]);

        Response::success([
            'access_token' => $token,
            'token_type'   => 'bearer',
            'expires_in'   => $jwt->getTtlSeconds(),
            'user'         => [
                'id'             => (int)$user['id'],
                'nome'           => $user['nome'],
                'email'          => $user['email'],
                'telefone'       => $user['telefone'],
                'perfil'         => $user['perfil'],
                'tenant_id'      => (int)$user['tenant_id'],
                'modo_operacao'  => $user['modo_operacao'] ?? 'manual',
            ],
            'tenant_id' => (int)$user['tenant_id'],
        ], 'Login realizado com sucesso.');
    }

    public function me(Request $request, Router $router): void
    {
        $user = Auth::user();

        $db = Database::getInstance();
        $stmt = $db->prepare("SELECT id, empresa_nome, nome_fantasia, cnpj, status, modo_operacao FROM tenants WHERE id = ?");
        $stmt->execute([$user['tenant_id']]);
        $tenant = $stmt->fetch();

        $userData = $user;
        $userData['tenant'] = $tenant;

        Response::success($userData);
    }

    public function logout(Request $request, Router $router): void
    {
        Auth::clear();
        Response::success(null, 'Logout realizado com sucesso.');
    }

    public function refresh(Request $request, Router $router): void
    {
        $token = $request->bearerToken();

        if (!$token) {
            Response::error('Token nao fornecido.', 401);
        }

        $jwt = new JWT();
        $newToken = $jwt->refresh($token);

        if (!$newToken) {
            Response::error('Nao foi possivel renovar o token.', 401);
        }

        $user = Auth::user();

        Response::success([
            'access_token' => $newToken,
            'token_type'   => 'bearer',
            'expires_in'   => $jwt->getTtlSeconds(),
            'user'         => $user,
            'tenant_id'    => Auth::tenantId(),
        ], 'Token renovado com sucesso.');
    }
}
