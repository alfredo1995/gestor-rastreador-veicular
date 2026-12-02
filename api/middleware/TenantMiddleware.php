<?php

namespace Middleware;

use Core\Auth;
use Core\Request;
use Core\Response;

/**
 * Middleware que garante acesso ao tenant
 * Super admin (perfil=super_admin) passa sem tenant_id
 */
class TenantMiddleware
{
    public function handle(Request $request, array $params = []): void
    {
        if (!Auth::check()) {
            Response::error('Acesso ao tenant nao autorizado.', 403);
        }

        // Super admin pode acessar sem tenant
        if (Auth::perfil() === 'super_admin') {
            return;
        }

        if (!Auth::tenantId()) {
            Response::error('Acesso ao tenant nao autorizado.', 403);
        }
    }
}
