<?php
/**
 * RASTOR V1.0 - Database Configuration
 *
 * Exige DB_PASSWORD via .env. Sem fallback hardcoded:
 *   - Se .env nao carregar, app deve falhar duro em vez de cair
 *     em uma senha embutida no fonte versionado.
 */

$dbPassword = getenv('DB_PASSWORD');
if ($dbPassword === false || $dbPassword === '') {
    throw new \RuntimeException(
        'DB_PASSWORD ausente. Configure no .env (com prefixo ENC: para AES).'
    );
}

return [
    'host'      => getenv('DB_HOST')     ?: 'localhost',
    'port'      => getenv('DB_PORT')     ?: '3306',
    'database'  => getenv('DB_DATABASE') ?: 'tracktvo_rastor_v1',
    'username'  => getenv('DB_USERNAME') ?: 'tracktvo_rastor_v1',
    'password'  => $dbPassword,
    'charset'   => 'utf8mb4',
    'collation' => 'utf8mb4_unicode_ci',
];
