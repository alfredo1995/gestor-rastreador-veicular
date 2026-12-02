<?php

namespace Middleware;

use Core\Auth;
use Core\Request;
use Core\Response;

/**
 * Middleware de verificacao de perfil
 * Uso: 'profile:admin,financeiro'
 */
class ProfileMiddleware
{
    public function handle(Request $request, array $params = []): void
    {
        if (!Auth::check()) {
            Response::error('Nao autenticado.', 401);
        }

        $allowedProfiles = $params;

        if (!empty($allowedProfiles) && !in_array(Auth::perfil(), $allowedProfiles)) {
            Response::error('Perfil sem permissao para esta acao.', 403);
        }
    }
}
