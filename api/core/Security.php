<?php

namespace Core;

/**
 * Camada de seguranca: rate limiting, deteccao de injection, sanitizacao
 * Protege banco e sistema contra ataques maliciosos
 */
class Security
{
    // ── Rate Limiting (DB-based, sem Redis) ──

    /**
     * Verifica rate limit para uma acao (ex: login)
     * @param string $action Nome da acao (login, api, etc)
     * @param string $identifier IP ou user identifier
     * @param int $maxAttempts Maximo de tentativas
     * @param int $windowSeconds Janela de tempo em segundos
     * @return bool true = permitido, false = bloqueado
     */
    public static function rateLimit(string $action, string $identifier, int $maxAttempts = 5, int $windowSeconds = 300): bool
    {
        try {
            $db = Database::getInstance();

            // Garante que a tabela existe
            self::ensureRateLimitTable($db);

            // Limpa entradas expiradas
            $db->prepare(
                "DELETE FROM rate_limits WHERE expires_at < NOW()"
            )->execute();

            // Conta tentativas na janela
            $stmt = $db->prepare(
                "SELECT COUNT(*) FROM rate_limits WHERE action = ? AND identifier = ? AND expires_at > NOW()"
            );
            $stmt->execute([$action, $identifier]);
            $count = (int)$stmt->fetchColumn();

            if ($count >= $maxAttempts) {
                // Pega quando expira o bloqueio
                $stmt = $db->prepare(
                    "SELECT MAX(expires_at) FROM rate_limits WHERE action = ? AND identifier = ?"
                );
                $stmt->execute([$action, $identifier]);
                return false;
            }

            // Registra tentativa
            $db->prepare(
                "INSERT INTO rate_limits (action, identifier, expires_at, created_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL ? SECOND), NOW())"
            )->execute([$action, $identifier, $windowSeconds]);

            return true;
        } catch (\Exception $e) {
            // Se falhar (ex: tabela nao existe), permite a acao (fail-open)
            return true;
        }
    }

    /**
     * Limpa rate limit apos acao bem-sucedida (ex: login OK)
     */
    public static function clearRateLimit(string $action, string $identifier): void
    {
        try {
            $db = Database::getInstance();
            $db->prepare("DELETE FROM rate_limits WHERE action = ? AND identifier = ?")->execute([$action, $identifier]);
        } catch (\Exception $e) {
            // silencioso
        }
    }

    /**
     * Retorna tentativas restantes
     */
    public static function remainingAttempts(string $action, string $identifier, int $maxAttempts = 5): int
    {
        try {
            $db = Database::getInstance();
            $stmt = $db->prepare(
                "SELECT COUNT(*) FROM rate_limits WHERE action = ? AND identifier = ? AND expires_at > NOW()"
            );
            $stmt->execute([$action, $identifier]);
            $count = (int)$stmt->fetchColumn();
            return max(0, $maxAttempts - $count);
        } catch (\Exception $e) {
            return $maxAttempts;
        }
    }

    private static bool $tableChecked = false;

    private static function ensureRateLimitTable(\PDO $db): void
    {
        if (self::$tableChecked) return;
        $db->exec(
            "CREATE TABLE IF NOT EXISTS `rate_limits` (
                `id` bigint unsigned NOT NULL AUTO_INCREMENT,
                `action` varchar(50) NOT NULL,
                `identifier` varchar(100) NOT NULL,
                `expires_at` datetime NOT NULL,
                `created_at` datetime NOT NULL,
                PRIMARY KEY (`id`),
                KEY `idx_rate_action_id` (`action`, `identifier`),
                KEY `idx_rate_expires` (`expires_at`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
        );
        self::$tableChecked = true;
    }

    // ── Deteccao de SQL Injection no Body ──

    private static array $sqlPatterns = [
        '/\bUNION\s+SELECT\b/i',
        '/\bSELECT\b.*\bFROM\b.*\bWHERE\b/i',
        '/\bINSERT\s+INTO\b/i',
        '/\bDELETE\s+FROM\b/i',
        '/\bDROP\s+(TABLE|DATABASE)\b/i',
        '/\bALTER\s+TABLE\b/i',
        '/\bUPDATE\b.*\bSET\b/i',
        '/\bEXEC(\s|\()/i',
        '/\bEXECUTE\s/i',
        '/\bxp_cmdshell\b/i',
        '/\bSLEEP\s*\(/i',
        '/\bBENCHMARK\s*\(/i',
        '/\bWAITFOR\s+DELAY\b/i',
        '/\bLOAD_FILE\s*\(/i',
        '/\bINTO\s+(OUT|DUMP)FILE\b/i',
        '/\binformation_schema\b/i',
        '/\bCONCAT\s*\(/i',
        '/0x[0-9a-f]{16,}/i',
        '/\'\s*(OR|AND)\s+\d+\s*=\s*\d+/i',       // ' OR 1=1
        '/\"\s*(OR|AND)\s+\d+\s*=\s*\d+/i',       // " OR 1=1
        '/--\s*$/m',                                 // SQL comment at end
        '/;\s*(DROP|DELETE|INSERT|UPDATE|ALTER)\b/i', // Stacked queries
    ];

    private static array $xssPatterns = [
        '/<script[\s>]/i',
        '/javascript\s*:/i',
        '/vbscript\s*:/i',
        '/on(load|error|click|mouseover|focus|blur)\s*=/i',
        '/document\s*\.\s*(cookie|write|location)/i',
        '/eval\s*\(/i',
        '/<iframe[\s>]/i',
        '/<object[\s>]/i',
        '/<embed[\s>]/i',
        '/<svg[\s>].*?on\w+\s*=/i',
    ];

    /**
     * Verifica se o request contem payloads maliciosos
     * Escaneia query string + body JSON recursivamente
     * @return string|null null = limpo, string = tipo de ataque detectado
     */
    public static function scanRequest(Request $request): ?string
    {
        // Scan query string
        $queryString = $_SERVER['QUERY_STRING'] ?? '';
        if ($queryString) {
            if (self::containsSqlInjection($queryString)) return 'sql_injection_query';
            if (self::containsXss($queryString)) return 'xss_query';
        }

        // Scan URI
        $uri = $request->uri();
        if (self::containsPathTraversal($uri)) return 'path_traversal';

        // Scan body (recursivo para JSON aninhado)
        $body = $request->all();
        if (!empty($body)) {
            $threat = self::scanArray($body);
            if ($threat) return $threat;
        }

        return null;
    }

    private static function scanArray(array $data, int $depth = 0): ?string
    {
        if ($depth > 5) return null; // evita recursao infinita

        foreach ($data as $key => $value) {
            // Scan na key tambem
            if (is_string($key)) {
                if (self::containsSqlInjection($key)) return 'sql_injection_key';
            }

            if (is_string($value)) {
                if (self::containsSqlInjection($value)) return 'sql_injection_body';
                if (self::containsXss($value)) return 'xss_body';
            } elseif (is_array($value)) {
                $threat = self::scanArray($value, $depth + 1);
                if ($threat) return $threat;
            }
        }

        return null;
    }

    private static function containsSqlInjection(string $input): bool
    {
        foreach (self::$sqlPatterns as $pattern) {
            if (preg_match($pattern, $input)) {
                return true;
            }
        }
        return false;
    }

    private static function containsXss(string $input): bool
    {
        // Decodifica entidades HTML para detectar ofuscacao
        $decoded = html_entity_decode($input, ENT_QUOTES, 'UTF-8');
        $decoded = urldecode($decoded);

        foreach (self::$xssPatterns as $pattern) {
            if (preg_match($pattern, $decoded)) {
                return true;
            }
        }
        return false;
    }

    private static function containsPathTraversal(string $input): bool
    {
        $decoded = urldecode($input);
        return (bool)preg_match('/(\.\.\/)|(\.\.\\\\)|(%2e%2e)/i', $decoded);
    }

    // ── Sanitizacao de Output ──

    /**
     * Sanitiza string para output seguro (previne XSS stored)
     */
    public static function sanitize(string $input): string
    {
        return htmlspecialchars($input, ENT_QUOTES | ENT_HTML5, 'UTF-8');
    }

    /**
     * Sanitiza array recursivamente
     */
    public static function sanitizeArray(array $data): array
    {
        $clean = [];
        foreach ($data as $key => $value) {
            $cleanKey = is_string($key) ? self::sanitize($key) : $key;
            if (is_string($value)) {
                $clean[$cleanKey] = self::sanitize($value);
            } elseif (is_array($value)) {
                $clean[$cleanKey] = self::sanitizeArray($value);
            } else {
                $clean[$cleanKey] = $value;
            }
        }
        return $clean;
    }

    // ── Log de Ataques ──

    /**
     * Registra tentativa de ataque no log
     */
    public static function logAttack(string $type, Request $request): void
    {
        $logDir = dirname(__DIR__) . '/storage/logs';
        if (!is_dir($logDir)) {
            @mkdir($logDir, 0750, true);
        }

        $logFile = $logDir . '/security_' . date('Y-m-d') . '.log';
        $entry = sprintf(
            "[%s] BLOCKED %s | IP: %s | URI: %s | UA: %s\n",
            date('Y-m-d H:i:s'),
            strtoupper($type),
            $request->ip(),
            substr($request->uri(), 0, 500),
            substr($request->userAgent(), 0, 200)
        );

        @file_put_contents($logFile, $entry, FILE_APPEND | LOCK_EX);
    }
}
