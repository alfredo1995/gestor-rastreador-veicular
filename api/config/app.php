<?php
/**
 * RASTOR V1.0 - Application Configuration
 *
 * CORS: allowlist explicita (nunca '*' em API autenticada).
 * Para liberar uma origem nova, adicionar em cors.allowed_origins
 * ou definir CORS_ALLOWED_ORIGINS no .env (separado por virgula).
 */

$envOrigins = getenv('CORS_ALLOWED_ORIGINS');
$defaultOrigins = [
    'https://trackmax.com.br',
    'https://www.trackmax.com.br',
];
$allowedOrigins = $envOrigins
    ? array_values(array_filter(array_map('trim', explode(',', $envOrigins))))
    : $defaultOrigins;

return [
    'name'     => 'Rastor V1.0',
    'env'      => getenv('APP_ENV') ?: 'production',
    'debug'    => (getenv('APP_DEBUG') ?: 'false') === 'true',
    'url'      => getenv('APP_URL') ?: 'https://trackmax.com.br/sistemas/rastor/rastor_v1',
    'timezone' => 'America/Sao_Paulo',

    'jwt_secret'      => getenv('JWT_SECRET') ?: '',
    'jwt_ttl'         => 60,    // 60 minutos
    'jwt_refresh_ttl' => 2880,  // 48 horas (antes: 14 dias)

    'per_page' => 15,

    'cors' => [
        'allowed_origins' => $allowedOrigins,
        'allowed_methods' => ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
        'allowed_headers' => [
            'Content-Type', 'Authorization', 'X-Requested-With',
            'X-Tenant-Token', 'X-Client-Doc', 'X-DB-Token',
        ],
        'max_age'         => 86400,
    ],
];
