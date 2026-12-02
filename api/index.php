<?php
/**
 * RASTOR V1.0 - API Entry Point
 * PHP Puro | REST JSON | Multi-Tenant | JWT Auth
 *
 * Base URL: /api/
 */

// Error handling
error_reporting(E_ALL);
ini_set('display_errors', 0);

set_exception_handler(function (\Throwable $e) {
    $debug = (getenv('APP_DEBUG') ?: 'false') === 'true';

    $response = [
        'success' => false,
        'message' => 'Erro interno do servidor.',
    ];

    if ($debug) {
        $response['error'] = $e->getMessage();
        $response['file'] = $e->getFile() . ':' . $e->getLine();
        $response['trace'] = array_slice(array_map(function ($t) {
            return ($t['file'] ?? '?') . ':' . ($t['line'] ?? '?') . ' ' . ($t['class'] ?? '') . ($t['type'] ?? '') . ($t['function'] ?? '');
        }, $e->getTrace()), 0, 10);
    }

    http_response_code(500);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($response, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
    exit;
});

set_error_handler(function (int $severity, string $message, string $file, int $line) {
    throw new \ErrorException($message, 0, $severity, $file, $line);
});

// Timezone
date_default_timezone_set('America/Sao_Paulo');

// Autoloader
require __DIR__ . '/autoload.php';

// Load .env
$envPath = dirname(__DIR__) . '/.env';
\Core\Env::load($envPath);
























































// Debug init (F12 > Network > Response para ver dados)
\Core\Debug::init();

// CORS - allowlist explicita (sem '*'). Eco da Origin somente quando consta na lista.
$config = require __DIR__ . '/config/app.php';
$cors = $config['cors'];
$allowedOrigins = $cors['allowed_origins'] ?? [];

$requestOrigin = $_SERVER['HTTP_ORIGIN'] ?? '';
if ($requestOrigin !== '' && in_array($requestOrigin, $allowedOrigins, true)) {
    header('Access-Control-Allow-Origin: ' . $requestOrigin);
    header('Access-Control-Allow-Credentials: true');
    header('Vary: Origin');
} elseif (!empty($allowedOrigins)) {
    // Sem Origin (curl, app mobile, server-to-server) ou origem nao listada:
    // ecoa a primeira da allowlist como default. CORS so impacta browsers.
    header('Access-Control-Allow-Origin: ' . $allowedOrigins[0]);
    header('Vary: Origin');
}

header('Access-Control-Allow-Methods: ' . implode(', ', $cors['allowed_methods']));
header('Access-Control-Allow-Headers: ' . implode(', ', $cors['allowed_headers']));
header('Access-Control-Max-Age: ' . $cors['max_age']);

// Security Headers
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: SAMEORIGIN');
header('X-XSS-Protection: 1; mode=block');
header_remove('X-Powered-By');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

// Request & Router
$request = new \Core\Request();

// ── Security Scanner: bloqueia payloads maliciosos ──
$threat = \Core\Security::scanRequest($request);
if ($threat !== null) {
    \Core\Security::logAttack($threat, $request);
    \Core\Response::error('Requisicao bloqueada por motivos de seguranca.', 403);
}

$router = new \Core\Router();

// ============================================================
// ROUTES
// ============================================================

// API Info (public)
$router->get('/', function () {
    \Core\Response::json([
        'success' => true,
        'app'     => 'RASTOR API',
        'version' => '5.5.4',
        'status'  => 'online',
        'php'     => PHP_VERSION,
        'docs'    => [
            'login' => 'POST /auth/login',
            'me'    => 'GET /auth/me',
            'dashboard' => 'GET /dashboard',
        ],
    ]);
});

// Public (no auth)
$router->post('/auth/login', [\Controllers\AuthController::class, 'login']);
$router->post('/webhooks/payments', [\Controllers\WebhookController::class, 'payments']);
$router->post('/bot/webhook', [\Controllers\BotController::class, 'webhook']);
$router->get('/contracts/sign/{token}', [\Controllers\ContractController::class, 'signPage']);
$router->post('/contracts/sign/{token}', [\Controllers\ContractController::class, 'sign']);

// Portal do Cliente - API publica para app de rastreamento
// Auth via headers: X-Tenant-Token + X-Client-Doc
$router->post('/portal/auth', [\Controllers\ClientPortalController::class, 'auth']);
$router->get('/portal/invoices', [\Controllers\ClientPortalController::class, 'invoices']);
$router->get('/portal/invoices/{id}', [\Controllers\ClientPortalController::class, 'invoiceDetail']);
$router->get('/portal/invoices/{id}/segunda-via', [\Controllers\ClientPortalController::class, 'segundaVia']);
$router->get('/portal/payments', [\Controllers\ClientPortalController::class, 'payments']);
$router->get('/portal/subscription', [\Controllers\ClientPortalController::class, 'subscription']);

// Super Admin routes (auth + profile:super_admin)
$router->group(['middleware' => ['auth', 'profile:super_admin']], function (\Core\Router $r) {
    $r->get('/admin/stats', [\Controllers\TenantController::class, 'stats']);
    $r->apiResource('/admin/tenants', \Controllers\TenantController::class);
    $r->post('/admin/tenants/{id}/generate-portal-token', [\Controllers\TenantController::class, 'generatePortalToken']);
    $r->apiResource('/admin/platform-plans', \Controllers\PlatformPlanController::class);
    $r->post('/admin/bulk-import', [\Controllers\BulkImportController::class, 'import']);
});

// Protected (auth required)
$router->group(['middleware' => ['auth', 'tenant']], function (\Core\Router $r) {

    // Auth (todos os perfis)
    $r->post('/auth/logout', [\Controllers\AuthController::class, 'logout']);
    $r->post('/auth/refresh', [\Controllers\AuthController::class, 'refresh']);
    $r->get('/auth/me', [\Controllers\AuthController::class, 'me']);

    // Dashboard (todos os perfis)
    $r->get('/dashboard', [\Controllers\DashboardController::class, 'index']);

    // Notifications (todos os perfis)
    $r->get('/notifications/unread-count', [\Controllers\NotificationController::class, 'unreadCount']);
    $r->get('/notifications', [\Controllers\NotificationController::class, 'index']);
    $r->post('/notifications', [\Controllers\NotificationController::class, 'store']);
    $r->post('/notifications/{id}/read', [\Controllers\NotificationController::class, 'markAsRead']);

    // Users (admin only)
    $r->apiResource('/users', \Controllers\UserController::class, ['profile:admin']);

    // Clients (admin, financeiro, supervisor, vendedor)
    $r->get('/clients/check-duplicate', [\Controllers\ClientController::class, 'checkDuplicate'], ['profile:admin,financeiro,supervisor,vendedor']);
    $r->apiResource('/clients', \Controllers\ClientController::class, ['profile:admin,financeiro,supervisor,vendedor']);
    $r->get('/clients/{id}/payments', [\Controllers\ClientController::class, 'payments'], ['profile:admin,financeiro,vendedor']);
    $r->get('/clients/{id}/history', [\Controllers\ClientController::class, 'history'], ['profile:admin,financeiro']);
    $r->get('/clients/{id}/vehicles', [\Controllers\ClientController::class, 'vehicles'], ['profile:admin,financeiro,supervisor,vendedor']);
    $r->get('/clients/{id}/tickets', [\Controllers\ClientController::class, 'tickets'], ['profile:admin,suporte']);
    $r->get('/clients/{id}/notes', [\Controllers\ClientController::class, 'notes'], ['profile:admin,financeiro,supervisor,vendedor']);
    $r->post('/clients/{id}/notes', [\Controllers\ClientController::class, 'addNote'], ['profile:admin,financeiro,supervisor,vendedor']);
    $r->post('/clients/{id}/inactivate', [\Controllers\ClientController::class, 'inactivate'], ['profile:admin,financeiro']);
    $r->post('/clients/{id}/reactivate', [\Controllers\ClientController::class, 'reactivate'], ['profile:admin,financeiro']);

    // Vehicles (admin, supervisor)
    $r->apiResource('/vehicles', \Controllers\VehicleController::class, ['profile:admin,supervisor']);

    // Devices (admin, supervisor)
    $r->apiResource('/devices', \Controllers\DeviceController::class, ['profile:admin,supervisor']);
    $r->post('/devices/{id}/assign', [\Controllers\DeviceController::class, 'assign'], ['profile:admin,supervisor']);

    // Service Orders (admin, supervisor, instalador)
    $r->apiResource('/service-orders', \Controllers\ServiceOrderController::class, ['profile:admin,supervisor,instalador']);
    $r->post('/service-orders/{id}/finish', [\Controllers\ServiceOrderController::class, 'finish'], ['profile:admin,supervisor,instalador']);
    $r->post('/service-orders/{id}/cancel', [\Controllers\ServiceOrderController::class, 'cancel'], ['profile:admin,supervisor']);
    $r->post('/service-orders/{id}/items', [\Controllers\ServiceOrderController::class, 'addItem'], ['profile:admin,supervisor,instalador']);
    $r->delete('/service-orders/{id}/items', [\Controllers\ServiceOrderController::class, 'removeItem'], ['profile:admin,supervisor']);
    $r->post('/service-orders/{id}/checklist', [\Controllers\ServiceOrderController::class, 'saveChecklist'], ['profile:admin,supervisor,instalador']);
    $r->post('/service-orders/{id}/photos', [\Controllers\ServiceOrderController::class, 'addPhoto'], ['profile:admin,supervisor,instalador']);
    $r->delete('/service-orders/{id}/photos', [\Controllers\ServiceOrderController::class, 'removePhoto'], ['profile:admin,supervisor']);

    // Invoices (admin, financeiro)
    $r->get('/invoices/overdue', [\Controllers\InvoiceController::class, 'overdue'], ['profile:admin,financeiro']);
    $r->apiResource('/invoices', \Controllers\InvoiceController::class, ['profile:admin,financeiro']);
    $r->post('/invoices/{id}/pay', [\Controllers\InvoiceController::class, 'markAsPaid'], ['profile:admin,financeiro']);
    $r->get('/invoices/{id}/calculate', [\Controllers\InvoiceController::class, 'calculate'], ['profile:admin,financeiro']);

    // Expenses (admin, financeiro)
    $r->apiResource('/expenses', \Controllers\ExpenseController::class, ['profile:admin,financeiro']);
    $r->post('/expenses/{id}/pay', [\Controllers\ExpenseController::class, 'markAsPaid'], ['profile:admin,financeiro']);

    // Cashflow (admin, financeiro)
    $r->get('/cashflow', [\Controllers\CashflowController::class, 'index'], ['profile:admin,financeiro']);

    // Plans (admin)
    $r->apiResource('/plans', \Controllers\PlanController::class, ['profile:admin']);

    // Sellers (admin, supervisor, vendedor)
    $r->get('/sellers/ranking', [\Controllers\SellerController::class, 'ranking'], ['profile:admin,supervisor']);
    $r->apiResource('/sellers', \Controllers\SellerController::class, ['profile:admin,supervisor,vendedor']);
    $r->get('/sellers/{id}/commissions', [\Controllers\SellerController::class, 'commissions'], ['profile:admin,financeiro,vendedor']);
    $r->post('/sellers/{id}/commissions/pay', [\Controllers\SellerController::class, 'payCommission'], ['profile:admin,financeiro']);

    // Installers (admin, supervisor)
    $r->apiResource('/installers', \Controllers\InstallerController::class, ['profile:admin,supervisor']);

    // Installation Points (admin, supervisor)
    $r->apiResource('/installation-points', \Controllers\InstallationPointController::class, ['profile:admin,supervisor']);

    // Contracts (admin)
    $r->get('/contracts/signed', [\Controllers\ContractController::class, 'signed'], ['profile:admin']);
    $r->apiResource('/contracts', \Controllers\ContractController::class, ['profile:admin']);
    $r->post('/contracts/{id}/generate', [\Controllers\ContractController::class, 'generate'], ['profile:admin']);
    $r->post('/contracts/{id}/send-whatsapp', [\Controllers\ContractController::class, 'sendWhatsApp'], ['profile:admin']);

    // Support Tickets (admin, suporte)
    $r->apiResource('/support-tickets', \Controllers\SupportTicketController::class, ['profile:admin,suporte']);
    $r->post('/support-tickets/{id}/reply', [\Controllers\SupportTicketController::class, 'reply'], ['profile:admin,suporte']);
    $r->post('/support-tickets/{id}/close', [\Controllers\SupportTicketController::class, 'close'], ['profile:admin,suporte']);

    // Chips (admin, supervisor)
    $r->apiResource('/chips', \Controllers\ChipController::class, ['profile:admin,supervisor']);

    // Device Models (admin, supervisor)
    $r->apiResource('/device-models', \Controllers\DeviceModelController::class, ['profile:admin,supervisor']);

    // Fornecedores (admin, supervisor)
    $r->apiResource('/fornecedores', \Controllers\FornecedorController::class, ['profile:admin,supervisor']);

    // APNs (admin, supervisor)
    $r->apiResource('/apns', \Controllers\ApnController::class, ['profile:admin,supervisor']);

    // Operadoras (admin, supervisor)
    $r->apiResource('/operadoras', \Controllers\OperadoraController::class, ['profile:admin,supervisor']);

    // Pacotes MB (admin, supervisor)
    $r->apiResource('/pacotes-mb', \Controllers\PacoteMbController::class, ['profile:admin,supervisor']);

    // Tecnologias (admin, supervisor)
    $r->apiResource('/tecnologias', \Controllers\TecnologiaController::class, ['profile:admin,supervisor']);

    // Tracking (admin, supervisor)
    $r->get('/tracking/status', [\Controllers\TrackingController::class, 'status'], ['profile:admin']);
    $r->get('/tracking/positions', [\Controllers\TrackingController::class, 'positions'], ['profile:admin,supervisor']);
    $r->get('/tracking/positions/{id}', [\Controllers\TrackingController::class, 'vehiclePosition'], ['profile:admin,supervisor']);
    $r->get('/tracking/history/{id}', [\Controllers\TrackingController::class, 'history'], ['profile:admin,supervisor']);
    $r->get('/tracking/events', [\Controllers\TrackingController::class, 'events'], ['profile:admin,supervisor']);
    $r->post('/tracking/command', [\Controllers\TrackingController::class, 'sendCommand'], ['profile:admin']);

    // Geofences (admin, supervisor)
    $r->apiResource('/geofences', \Controllers\GeofenceController::class, ['profile:admin,supervisor']);
    $r->post('/geofences/{id}/vehicles', [\Controllers\GeofenceController::class, 'addVehicles'], ['profile:admin,supervisor']);
    $r->delete('/geofences/{id}/vehicles', [\Controllers\GeofenceController::class, 'removeVehicles'], ['profile:admin,supervisor']);

    // Reports (admin, financeiro)
    $r->get('/reports/financial', [\Controllers\ReportController::class, 'financial'], ['profile:admin,financeiro']);
    $r->get('/reports/sellers', [\Controllers\ReportController::class, 'sellers'], ['profile:admin,supervisor']);
    $r->get('/reports/installations', [\Controllers\ReportController::class, 'installations'], ['profile:admin,supervisor']);
    $r->get('/reports/clients', [\Controllers\ReportController::class, 'clients'], ['profile:admin,financeiro']);

    // Tenant Settings & Integrations (admin)
    $r->get('/settings', [\Controllers\TenantSettingsController::class, 'index'], ['profile:admin']);
    $r->put('/settings', [\Controllers\TenantSettingsController::class, 'update'], ['profile:admin']);

    $r->get('/integrations', [\Controllers\TenantIntegrationsController::class, 'index'], ['profile:admin']);
    $r->get('/integrations/stats', [\Controllers\TenantIntegrationsController::class, 'stats'], ['profile:admin']);
    $r->post('/integrations', [\Controllers\TenantIntegrationsController::class, 'store'], ['profile:admin']);
    $r->get('/integrations/{id}', [\Controllers\TenantIntegrationsController::class, 'show'], ['profile:admin']);
    $r->put('/integrations/{id}', [\Controllers\TenantIntegrationsController::class, 'update'], ['profile:admin']);
    $r->delete('/integrations/{id}', [\Controllers\TenantIntegrationsController::class, 'destroy'], ['profile:admin']);
    $r->post('/integrations/{id}/test', [\Controllers\TenantIntegrationsController::class, 'test'], ['profile:admin']);

    // Bot config (admin)
    $r->get('/bot/config', [\Controllers\BotController::class, 'config'], ['profile:admin']);
    $r->put('/bot/config', [\Controllers\BotController::class, 'updateConfig'], ['profile:admin']);

    // WhatsApp (admin)
    $r->get('/whatsapp/status', [\Controllers\WhatsAppController::class, 'status'], ['profile:admin']);
    $r->get('/whatsapp/qrcode', [\Controllers\WhatsAppController::class, 'qrcode'], ['profile:admin']);
    $r->post('/whatsapp/send', [\Controllers\WhatsAppController::class, 'send'], ['profile:admin']);
    $r->post('/whatsapp/send-media', [\Controllers\WhatsAppController::class, 'sendMedia'], ['profile:admin']);
    $r->get('/whatsapp/history', [\Controllers\WhatsAppController::class, 'history'], ['profile:admin']);

    // Automations (admin)
    $r->post('/automations/block-overdue', [\Controllers\AutomationController::class, 'blockOverdue'], ['profile:admin']);
    $r->post('/automations/generate-invoices', [\Controllers\AutomationController::class, 'generateInvoices'], ['profile:admin']);
    $r->post('/automations/notify-overdue', [\Controllers\AutomationController::class, 'notifyOverdue'], ['profile:admin']);
    $r->post('/automations/notify-due-soon', [\Controllers\AutomationController::class, 'notifyDueSoon'], ['profile:admin']);
    $r->post('/automations/process-whatsapp-queue', [\Controllers\AutomationController::class, 'processWhatsAppQueue'], ['profile:admin']);
    $r->post('/automations/notify-payment', [\Controllers\AutomationController::class, 'notifyPayment'], ['profile:admin']);

    // Plates - Consulta de placas (admin, supervisor)
    $r->get('/plates/lookup', [\Controllers\PlateController::class, 'lookup'], ['profile:admin,supervisor']);
    $r->get('/plates/saldo', [\Controllers\PlateController::class, 'saldo'], ['profile:admin']);

    // Sync - Sincronizacao com plataforma (admin)
    $r->get('/sync/status', [\Controllers\SyncController::class, 'status'], ['profile:admin']);
    $r->post('/sync/test', [\Controllers\SyncController::class, 'test'], ['profile:admin']);
    $r->post('/sync/execute', [\Controllers\SyncController::class, 'execute'], ['profile:admin']);

    // Vehicle Assembly - Montar Veiculo (admin, supervisor)
    $r->get('/vehicle-assembly', [\Controllers\VehicleAssemblyController::class, 'index'], ['profile:admin,supervisor']);
    $r->get('/vehicle-assembly/available', [\Controllers\VehicleAssemblyController::class, 'available'], ['profile:admin,supervisor']);
    $r->post('/vehicle-assembly', [\Controllers\VehicleAssemblyController::class, 'store'], ['profile:admin,supervisor']);
    $r->delete('/vehicle-assembly/{id}', [\Controllers\VehicleAssemblyController::class, 'destroy'], ['profile:admin,supervisor']);

    // Migration (admin)
    $r->get('/migration/platforms', [\Controllers\MigrationController::class, 'platforms'], ['profile:admin']);
    $r->post('/migration/test-connection', [\Controllers\MigrationController::class, 'testConnection'], ['profile:admin']);
    $r->post('/migration/read-tables', [\Controllers\MigrationController::class, 'readTables'], ['profile:admin']);
    $r->get('/migration/rastor-tables', [\Controllers\MigrationController::class, 'rastorTables'], ['profile:admin']);
    $r->get('/migration/mapping', [\Controllers\MigrationController::class, 'mapping'], ['profile:admin']);
    $r->post('/migration/execute', [\Controllers\MigrationController::class, 'execute'], ['profile:admin']);
});

// Dispatch
$router->dispatch($request);
