<?php
/**
 * RASTOR - Health check completo
 *
 * Acesse: /api/status.php?token=<DB_UPDATE_TOKEN>
 *
 * Retorna JSON com estado real do deploy: versao da API, migrations
 * aplicadas, schema do banco, arquivos do frontend, .env.
 *
 * Use sempre que precisar confirmar que uma release foi efetivamente
 * aplicada em producao.
 */

error_reporting(E_ALL);
ini_set('display_errors', 0);
date_default_timezone_set('America/Sao_Paulo');

header('Content-Type: application/json; charset=utf-8');

require __DIR__ . '/autoload.php';
\Core\Env::load(dirname(__DIR__) . '/.env');

// Guarda
$expected = getenv('DB_UPDATE_TOKEN') ?: '';
$provided = $_GET['token'] ?? $_SERVER['HTTP_X_DB_TOKEN'] ?? '';
if ($expected === '' || !is_string($provided) || !hash_equals($expected, $provided)) {
    http_response_code(403);
    echo json_encode(['error' => 'token invalido ou ausente']);
    exit;
}

$root = dirname(__DIR__);

// ----------------------------------------------------------
// Env / Crypto check
// ----------------------------------------------------------
$envCheck = [
    'app_env'         => getenv('APP_ENV'),
    'app_debug'       => getenv('APP_DEBUG'),
    'app_key_present' => getenv('APP_KEY') !== '' && strncmp(getenv('APP_KEY'), 'base64:', 7) === 0,
    'db_password_decrypted' => getenv('DB_PASSWORD') !== '' && strncmp(getenv('DB_PASSWORD'), 'ENC:', 4) !== 0,
    'jwt_secret_decrypted'  => getenv('JWT_SECRET') !== '' && strncmp(getenv('JWT_SECRET'), 'ENC:', 4) !== 0,
    'plate_token_decrypted' => getenv('PLATE_API_TOKEN') !== '' && strncmp(getenv('PLATE_API_TOKEN'), 'ENC:', 4) !== 0,
    'cors_allowlist'        => array_filter(explode(',', getenv('CORS_ALLOWED_ORIGINS') ?: '')),
    'tls_verify_default'    => getenv('HTTP_TLS_VERIFY_DEFAULT'),
];

// ----------------------------------------------------------
// API version (le diretamente do index.php)
// ----------------------------------------------------------
$indexSrc = @file_get_contents(__DIR__ . '/index.php');
$apiVersion = null;
if ($indexSrc && preg_match("/'version'\s*=>\s*'([^']+)'/", $indexSrc, $m)) {
    $apiVersion = $m[1];
}

// ----------------------------------------------------------
// Banco: conexao + migrations + schema
// ----------------------------------------------------------
$db = ['connected' => false];
try {
    $pdo = new PDO(
        sprintf('mysql:host=%s;port=%s;dbname=%s;charset=utf8mb4',
            getenv('DB_HOST') ?: 'localhost',
            getenv('DB_PORT') ?: '3306',
            getenv('DB_DATABASE') ?: 'tracktvo_rastor_v1'),
        getenv('DB_USERNAME'),
        getenv('DB_PASSWORD'),
        [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]
    );
    $db['connected'] = true;
    $db['version']   = $pdo->query('SELECT VERSION() v')->fetch()['v'];

    // Migrations
    $migs = $pdo->query("SELECT migration FROM rastor_migrations ORDER BY id")->fetchAll(PDO::FETCH_COLUMN);
    $db['migrations_count'] = count($migs);
    $db['last_migration']   = end($migs) ?: null;
    $db['has_v5_5_3']       = in_array('v5_5_3_security_hardening', $migs, true);

    // Schema check: colunas que a v5_5_3 deveria ter criado
    $checkColumn = function (\PDO $pdo, string $table, string $column): bool {
        $stmt = $pdo->prepare(
            "SELECT COUNT(*) FROM information_schema.COLUMNS
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?"
        );
        $stmt->execute([$table, $column]);
        return (int)$stmt->fetchColumn() === 1;
    };
    $db['schema_v5_5_3'] = [
        'tenants.portal_api_token_hash' => $checkColumn($pdo, 'tenants', 'portal_api_token_hash'),
        'tenants.api_verify_tls'        => $checkColumn($pdo, 'tenants', 'api_verify_tls'),
        'users.must_change_password'    => $checkColumn($pdo, 'users', 'must_change_password'),
    ];

    // Tenants em modo API (para validar TLS)
    $db['tenants_api'] = $pdo->query(
        "SELECT id, empresa_nome, api_url, api_verify_tls FROM tenants WHERE modo_operacao='api' LIMIT 50"
    )->fetchAll();

    // Resumo de uso
    $db['counts'] = [
        'tenants'  => (int)$pdo->query("SELECT COUNT(*) FROM tenants")->fetchColumn(),
        'users'    => (int)$pdo->query("SELECT COUNT(*) FROM users")->fetchColumn(),
        'clients'  => (int)$pdo->query("SELECT COUNT(*) FROM clients")->fetchColumn(),
        'vehicles' => (int)$pdo->query("SELECT COUNT(*) FROM vehicles")->fetchColumn(),
    ];
} catch (Throwable $e) {
    $db['error'] = $e->getMessage();
}

// ----------------------------------------------------------
// Frontend / arquivos
// ----------------------------------------------------------
$indexHtml = @file_get_contents($root . '/public/index.html');
$jsRef = $cssRef = null;
if ($indexHtml) {
    if (preg_match('#src="([^"]+\.js)"#', $indexHtml, $m)) $jsRef = $m[1];
    if (preg_match('#href="([^"]+\.css)"#', $indexHtml, $m)) $cssRef = $m[1];
}

$fileInfo = function (string $path): array {
    $exists = file_exists($path);
    return [
        'exists' => $exists,
        'size'   => $exists ? filesize($path) : 0,
        'perms'  => $exists ? substr(sprintf('%o', fileperms($path)), -4) : null,
        'sha1'   => $exists ? sha1_file($path) : null,
    ];
};

$frontend = [
    'index_html'           => $fileInfo($root . '/public/index.html'),
    'index_html_js_ref'    => $jsRef,
    'index_html_css_ref'   => $cssRef,
    'assets_in_disk'       => [],
];
foreach (glob($root . '/public/assets/index-*.{js,css}', GLOB_BRACE) ?: [] as $f) {
    $frontend['assets_in_disk'][basename($f)] = $fileInfo($f);
}

// Arquivos PHP criticos (sha1 para detectar versao)
$phpCriticos = [];
foreach ([
    'api/index.php', 'api/migrations.php', 'api/core/Env.php',
    'api/core/Crypto.php', 'api/core/Router.php',
    'api/services/tracking/TraccarClientFactory.php',
    'api/controllers/TenantController.php',
    'api/controllers/ClientPortalController.php',
] as $rel) {
    $phpCriticos[$rel] = $fileInfo($root . '/' . $rel);
}

// ----------------------------------------------------------
// Conferencias finais (boolean checklist)
// ----------------------------------------------------------
$check = [
    'api_version_5_5_4'         => $apiVersion === '5.5.4',
    'env_app_debug_off'         => strtolower((string)getenv('APP_DEBUG')) === 'false',
    'env_secrets_decrypted'     => $envCheck['db_password_decrypted'] && $envCheck['jwt_secret_decrypted'],
    'env_db_update_token'       => getenv('DB_UPDATE_TOKEN') !== '',
    'db_connected'              => $db['connected'] ?? false,
    'db_migration_v5_5_3_done'  => $db['has_v5_5_3'] ?? false,
    'db_schema_v5_5_3_columns'  => isset($db['schema_v5_5_3'])
        && $db['schema_v5_5_3']['tenants.portal_api_token_hash']
        && $db['schema_v5_5_3']['tenants.api_verify_tls']
        && $db['schema_v5_5_3']['users.must_change_password'],
    'frontend_index_aponta_js'  => $jsRef !== null,
    'frontend_assets_no_disco'  => !empty($frontend['assets_in_disk']),
];
$check['ALL_GREEN'] = !in_array(false, $check, true);

echo json_encode([
    'status'          => $check['ALL_GREEN'] ? 'OK' : 'WARNING',
    'check'           => $check,
    'api'             => ['version' => $apiVersion, 'php' => PHP_VERSION, 'sapi' => PHP_SAPI],
    'env'             => $envCheck,
    'db'              => $db,
    'frontend'        => $frontend,
    'php_files_sha1'  => $phpCriticos,
    'now'             => date('Y-m-d H:i:s'),
], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
