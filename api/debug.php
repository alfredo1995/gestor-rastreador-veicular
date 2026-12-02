<?php
/**
 * RASTOR V1.0 - Debug da API PHP Pura
 * Acesse: /api/debug.php?token=rastor2025debug
 */

error_reporting(E_ALL);
ini_set('display_errors', 1);

if (($_GET['token'] ?? '') !== 'rastor2025debug') {
    die('Use: ?token=rastor2025debug');
}

header('Content-Type: text/html; charset=utf-8');
echo '<pre>';
echo "=== RASTOR V1.0 - API DEBUG (PHP Puro) ===\n";
echo "Data: " . date('Y-m-d H:i:s') . "\n\n";

// PHP
echo "== PHP ==\n";
echo "Versao: " . PHP_VERSION . "\n";
echo "SAPI: " . PHP_SAPI . "\n";
$exts = ['pdo_mysql','mbstring','openssl','json','curl','fileinfo'];
foreach ($exts as $e) {
    echo "  " . str_pad($e, 15) . (extension_loaded($e) ? 'OK' : 'FALTA') . "\n";
}

// .env
echo "\n== .ENV ==\n";
require __DIR__ . '/autoload.php';
\Core\Env::load(dirname(__DIR__) . '/.env');
echo "  APP_ENV: " . getenv('APP_ENV') . "\n";
echo "  APP_DEBUG: " . getenv('APP_DEBUG') . "\n";
echo "  DB_HOST: " . getenv('DB_HOST') . "\n";
echo "  DB_DATABASE: " . getenv('DB_DATABASE') . "\n";
echo "  JWT_SECRET: " . (strlen(getenv('JWT_SECRET')) > 0 ? 'SET (' . strlen(getenv('JWT_SECRET')) . ' chars)' : 'MISSING') . "\n";

// Database
echo "\n== BANCO DE DADOS ==\n";
try {
    $db = \Core\Database::getInstance();
    echo "  Status: CONECTADO\n";
    echo "  Version: " . $db->getAttribute(PDO::ATTR_SERVER_VERSION) . "\n";

    $tables = $db->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN);
    echo "  Tabelas: " . count($tables) . "\n";

    $users = $db->query("SELECT COUNT(*) FROM users")->fetchColumn();
    $tenants = $db->query("SELECT COUNT(*) FROM tenants")->fetchColumn();
    echo "  Tenants: {$tenants} | Users: {$users}\n";
} catch (\Exception $e) {
    echo "  ERRO: " . $e->getMessage() . "\n";
}

// JWT
echo "\n== JWT ==\n";
try {
    $jwt = new \Core\JWT();
    $token = $jwt->encode(['sub' => 1, 'tenant_id' => 1, 'perfil' => 'admin']);
    $decoded = $jwt->decode($token);
    echo "  Encode: OK\n";
    echo "  Decode: OK (sub=" . $decoded['sub'] . ")\n";
    echo "  TTL: " . $jwt->getTtlSeconds() . "s\n";
} catch (\Exception $e) {
    echo "  ERRO: " . $e->getMessage() . "\n";
}

// Router
echo "\n== ROUTER ==\n";
echo "  Autoload: OK\n";
echo "  Classes disponiveis:\n";
$classes = [
    'Core\\Request', 'Core\\Response', 'Core\\Router', 'Core\\Database',
    'Core\\JWT', 'Core\\Auth', 'Core\\Validator', 'Core\\Model',
    'Controllers\\AuthController', 'Controllers\\DashboardController',
    'Controllers\\ClientController', 'Controllers\\VehicleController',
    'Middleware\\AuthMiddleware', 'Middleware\\ProfileMiddleware',
    'Models\\User', 'Models\\Client', 'Models\\Vehicle',
    'Services\\HttpClient',
];
foreach ($classes as $c) {
    echo "    " . str_pad($c, 40) . (class_exists($c) ? 'OK' : 'FAIL') . "\n";
}

// Login test
if (isset($_GET['test_login'])) {
    echo "\n== TESTE LOGIN ==\n";
    $stmt = $db->prepare("SELECT id, nome, email, senha, tenant_id, perfil FROM users WHERE email = ? LIMIT 1");
    $stmt->execute(['admin@rastor.com.br']);
    $admin = $stmt->fetch();
    if ($admin) {
        $ok = password_verify('Admin@2025', $admin['senha']);
        echo "  User: {$admin['nome']} ({$admin['email']})\n";
        echo "  Perfil: {$admin['perfil']}\n";
        echo "  Tenant: {$admin['tenant_id']}\n";
        echo "  Senha OK: " . ($ok ? 'SIM' : 'NAO') . "\n";

        if ($ok) {
            $jwt = new \Core\JWT();
            $token = $jwt->encode(['sub' => $admin['id'], 'tenant_id' => $admin['tenant_id'], 'perfil' => $admin['perfil']]);
            echo "  Token: " . substr($token, 0, 50) . "...\n";
        }
    } else {
        echo "  admin@rastor.com.br NAO ENCONTRADO\n";
    }
}

// Connectivity
echo "\n== CONECTIVIDADE ==\n";
$urls = [
    'Asaas' => 'https://api.asaas.com/v3',
    'MercadoPago' => 'https://api.mercadopago.com',
];
foreach ($urls as $name => $url) {
    $ch = curl_init($url);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_TIMEOUT, 5);
    curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, false);
    curl_setopt($ch, CURLOPT_NOBODY, true);
    curl_exec($ch);
    $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    echo "  " . str_pad($name, 15) . ($code > 0 ? "OK (HTTP {$code})" : "FALHOU") . "\n";
}

echo "\n== FILES ==\n";
$files = ['autoload.php', 'index.php', '.htaccess', 'config/database.php', 'config/app.php'];
foreach ($files as $f) {
    echo "  " . str_pad($f, 25) . (file_exists(__DIR__ . '/' . $f) ? 'OK' : 'FALTA') . "\n";
}

echo "\n=== TUDO PRONTO! ===\n";
echo "Teste o login: POST /api/auth/login {email, senha}\n";
echo "Adicione &test_login=1 para testar credenciais\n";
echo '</pre>';
