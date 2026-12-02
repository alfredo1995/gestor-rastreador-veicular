<?php

namespace Core;

/**
 * Sistema de debug para desenvolvimento
 * Adiciona informacoes de debug no JSON de resposta quando APP_DEBUG=true
 * Visivel no F12 > Network > Response de cada request
 */
class Debug
{
    private static bool $enabled = false;
    private static float $startTime = 0;
    private static int $startMemory = 0;
    private static array $logs = [];
    private static array $queries = [];
    private static array $timeline = [];
    private static ?string $matchedRoute = null;
    private static ?string $matchedHandler = null;
    private static array $middlewares = [];

    /**
     * Inicializa o debug (chamar no inicio do request)
     */
    public static function init(): void
    {
        self::$enabled = (getenv('APP_DEBUG') ?: 'false') === 'true';
        self::$startTime = microtime(true);
        self::$startMemory = memory_get_usage();
        self::$logs = [];
        self::$queries = [];
        self::$timeline = [];
        self::$matchedRoute = null;
        self::$matchedHandler = null;
        self::$middlewares = [];

        if (self::$enabled) {
            self::addTimeline('request_start', 'Request iniciado');
        }
    }

    public static function isEnabled(): bool
    {
        return self::$enabled;
    }

    /**
     * Registra uma mensagem de log
     */
    public static function log(string $category, string $message, $data = null): void
    {
        if (!self::$enabled) return;

        $entry = [
            'time'     => round((microtime(true) - self::$startTime) * 1000, 2) . 'ms',
            'category' => $category,
            'message'  => $message,
        ];
        if ($data !== null) {
            $entry['data'] = $data;
        }
        self::$logs[] = $entry;
    }

    /**
     * Registra uma query SQL executada
     */
    public static function query(string $sql, array $bindings = [], ?float $duration = null): void
    {
        if (!self::$enabled) return;

        self::$queries[] = [
            'sql'      => $sql,
            'bindings' => $bindings,
            'time'     => $duration ? round($duration * 1000, 2) . 'ms' : null,
        ];
    }

    /**
     * Registra evento no timeline
     */
    public static function addTimeline(string $event, string $description): void
    {
        if (!self::$enabled) return;

        self::$timeline[] = [
            'event'       => $event,
            'description' => $description,
            'at'          => round((microtime(true) - self::$startTime) * 1000, 2) . 'ms',
        ];
    }

    /**
     * Registra a rota matchada
     */
    public static function setRoute(string $method, string $uri, string $handler): void
    {
        if (!self::$enabled) return;

        self::$matchedRoute = "{$method} {$uri}";
        self::$matchedHandler = $handler;
        self::addTimeline('route_matched', "Rota: {$method} {$uri} -> {$handler}");
    }

    /**
     * Registra middleware executado
     */
    public static function addMiddleware(string $name, string $status = 'passed'): void
    {
        if (!self::$enabled) return;

        self::$middlewares[] = ['name' => $name, 'status' => $status];
        self::addTimeline('middleware', "{$name}: {$status}");
    }

    /**
     * Retorna todos os dados de debug para incluir na response
     */
    public static function getData(): ?array
    {
        if (!self::$enabled) return null;

        self::addTimeline('response_sent', 'Resposta enviada');

        $totalTime = round((microtime(true) - self::$startTime) * 1000, 2);
        $peakMemory = memory_get_peak_usage();

        return [
            '_debug' => [
                'execution_time' => $totalTime . 'ms',
                'memory_usage'   => self::formatBytes(memory_get_usage() - self::$startMemory),
                'memory_peak'    => self::formatBytes($peakMemory),
                'php_version'    => PHP_VERSION,
                'server'         => $_SERVER['SERVER_SOFTWARE'] ?? 'unknown',
                'request'        => [
                    'method'      => $_SERVER['REQUEST_METHOD'] ?? '',
                    'uri'         => $_SERVER['REQUEST_URI'] ?? '',
                    'ip'          => $_SERVER['REMOTE_ADDR'] ?? '',
                    'user_agent'  => substr($_SERVER['HTTP_USER_AGENT'] ?? '', 0, 100),
                    'content_type' => $_SERVER['CONTENT_TYPE'] ?? '',
                ],
                'route'    => self::$matchedRoute,
                'handler'  => self::$matchedHandler,
                'middleware' => self::$middlewares,
                'auth'     => [
                    'authenticated' => Auth::check(),
                    'user_id'       => Auth::id(),
                    'tenant_id'     => Auth::tenantId(),
                    'perfil'        => Auth::perfil(),
                ],
                'queries'  => [
                    'count' => count(self::$queries),
                    'list'  => self::$queries,
                ],
                'logs'     => self::$logs,
                'timeline' => self::$timeline,
            ],
        ];
    }

    private static function formatBytes(int $bytes): string
    {
        if ($bytes >= 1048576) {
            return round($bytes / 1048576, 2) . ' MB';
        }
        if ($bytes >= 1024) {
            return round($bytes / 1024, 2) . ' KB';
        }
        return $bytes . ' B';
    }
}
