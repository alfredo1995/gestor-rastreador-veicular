<?php

namespace Services\Tracking;

use Core\Crypto;
use Core\Database;

/**
 * Factory que garante UM TraccarService por tenant dentro do mesmo request.
 *
 * Principio (TrackMax integration guidelines):
 *   "1 cliente Traccar unico. Nao duplicar (2o bug mais grave do TrackMax)."
 *
 * Faz lookup em 3 fontes (prioridade decrescente):
 *   1. tenants.api_*           (modo_operacao='api')
 *   2. tenant_integrations     (tipo LIKE 'traccar%' AND status='ativo')
 *   3. tracking_accounts       (fonte legacy, status='ativo')
 *
 * Uso:
 *   $traccar = TraccarClientFactory::forTenant(Auth::tenantId());
 *   if (!$traccar) { ...tenant sem config de rastreamento... }
 *   $devices = $traccar->getAllDevices();
 */
class TraccarClientFactory
{
    /** @var array<int, TraccarService|null> */
    private static array $cache = [];

    public static function forTenant(int $tenantId): ?TraccarService
    {
        if (array_key_exists($tenantId, self::$cache)) {
            return self::$cache[$tenantId];
        }

        $db = Database::getInstance();

        // 1. tenants.api_*
        $service = self::tryFromTenantsTable($db, $tenantId);
        if ($service) return self::$cache[$tenantId] = $service;

        // 2. tenant_integrations
        $service = self::tryFromIntegrations($db, $tenantId);
        if ($service) return self::$cache[$tenantId] = $service;

        // 3. tracking_accounts (legacy)
        $service = self::tryFromTrackingAccounts($db, $tenantId);
        if ($service) return self::$cache[$tenantId] = $service;

        return self::$cache[$tenantId] = null;
    }

    public static function reset(): void
    {
        self::$cache = [];
    }

    // =========================================================================
    // SOURCES
    // =========================================================================

    private static function tryFromTenantsTable(\PDO $db, int $tenantId): ?TraccarService
    {
        // api_verify_tls pode nao existir em instalacoes pre-v5.5.3
        try {
            $stmt = $db->prepare(
                "SELECT modo_operacao, api_plataforma, api_url, api_porta,
                        api_email, api_senha, api_token, api_verify_tls
                 FROM tenants WHERE id = ?"
            );
            $stmt->execute([$tenantId]);
            $row = $stmt->fetch();
        } catch (\PDOException $e) {
            $stmt = $db->prepare(
                "SELECT modo_operacao, api_plataforma, api_url, api_porta,
                        api_email, api_senha, api_token
                 FROM tenants WHERE id = ?"
            );
            $stmt->execute([$tenantId]);
            $row = $stmt->fetch();
        }

        if (!$row || ($row['modo_operacao'] ?? '') !== 'api' || empty($row['api_url'])) {
            return null;
        }

        $baseUrl = self::buildBaseUrl($row['api_url'], $row['api_porta'] ?? '');
        $plataforma = (string)($row['api_plataforma'] ?? '');
        $version = str_contains($plataforma, 'v5') ? 'v5' : 'v6';

        // Decifra valores ENC: (cifrados a partir de v5.5.3); legado em texto plano passa direto.
        $email = (string)Crypto::maybeDecrypt((string)($row['api_email'] ?? ''));
        $senha = (string)Crypto::maybeDecrypt((string)($row['api_senha'] ?? ''));
        $token = (string)Crypto::maybeDecrypt((string)($row['api_token'] ?? ''));

        $basicAuth = ($email !== '' && $senha !== '') ? base64_encode($email . ':' . $senha) : '';

        $service = new TraccarService($baseUrl, $basicAuth, $version);
        if ($token !== '') {
            $service->setBearerToken($token);
        }

        // Override de TLS por tenant (1=verificar, 0=aceitar self-signed). Default 1.
        if (array_key_exists('api_verify_tls', $row)) {
            $service->setVerifyTls((int)$row['api_verify_tls'] === 1);
        }

        return $service;
    }

    private static function tryFromIntegrations(\PDO $db, int $tenantId): ?TraccarService
    {
        $stmt = $db->prepare(
            "SELECT url, api_key, config_extra FROM tenant_integrations
             WHERE tenant_id = ? AND tipo LIKE 'traccar%' AND status = 'ativo'
             ORDER BY id DESC LIMIT 1"
        );
        $stmt->execute([$tenantId]);
        $row = $stmt->fetch();
        if (!$row) return null;

        $config = json_decode($row['config_extra'] ?? '{}', true) ?: [];
        $version = $config['version'] ?? 'v6';

        // tenant_integrations.api_key ja eh o Basic auth (base64) OU bearer.
        // Cifrado a partir de v5.5.3; legado em texto plano passa direto.
        $apiKey = (string)Crypto::maybeDecrypt((string)($row['api_key'] ?? ''));

        return new TraccarService($row['url'], $apiKey, $version);
    }

    private static function tryFromTrackingAccounts(\PDO $db, int $tenantId): ?TraccarService
    {
        try {
            $stmt = $db->prepare(
                "SELECT url, auth_basic, versao FROM tracking_accounts
                 WHERE tenant_id = ? AND status = 'ativo'
                 ORDER BY id DESC LIMIT 1"
            );
            $stmt->execute([$tenantId]);
            $row = $stmt->fetch();
            if (!$row) return null;

            $authBasic = (string)Crypto::maybeDecrypt((string)($row['auth_basic'] ?? ''));
            return new TraccarService($row['url'], $authBasic, $row['versao'] ?? 'v6');
        } catch (\PDOException $e) {
            // tabela pode nao existir em algumas instalacoes
            return null;
        }
    }

    // =========================================================================
    // HELPERS
    // =========================================================================

    private static function buildBaseUrl(string $url, string $port): string
    {
        $url = rtrim($url, '/');
        $parsed = parse_url($url);
        $scheme = $parsed['scheme'] ?? 'http';
        $host = $parsed['host'] ?? $url;
        $host = preg_replace('#^https?://#', '', $host);
        $host = preg_replace('#:\d+$#', '', $host);
        $host = explode('/', $host)[0];
        return $port !== '' ? "{$scheme}://{$host}:{$port}" : "{$scheme}://{$host}";
    }
}
