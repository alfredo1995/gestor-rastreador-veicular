<?php

namespace Core;

/**
 * JWT (JSON Web Token) - Implementacao pura sem dependencias
 * Suporta HMAC-SHA256 (HS256)
 */
class JWT
{
    private string $secret;
    private int $ttl;       // minutos
    private int $refreshTtl; // minutos

    public function __construct()
    {
        $config = require __DIR__ . '/../config/app.php';
        $this->secret = $config['jwt_secret'];
        $this->ttl = $config['jwt_ttl'];
        $this->refreshTtl = $config['jwt_refresh_ttl'];

        if (empty($this->secret)) {
            throw new \RuntimeException('JWT_SECRET nao configurado');
        }
    }

    /**
     * Gera um token JWT
     */
    public function encode(array $payload): string
    {
        $header = [
            'typ' => 'JWT',
            'alg' => 'HS256',
        ];

        $now = time();
        $payload['iat'] = $now;
        $payload['exp'] = $now + ($this->ttl * 60);
        $payload['nbf'] = $now;
        $payload['jti'] = bin2hex(random_bytes(16));

        $segments = [];
        $segments[] = $this->base64UrlEncode(json_encode($header));
        $segments[] = $this->base64UrlEncode(json_encode($payload));

        $signingInput = implode('.', $segments);
        $signature = hash_hmac('sha256', $signingInput, $this->secret, true);
        $segments[] = $this->base64UrlEncode($signature);

        return implode('.', $segments);
    }

    /**
     * Decodifica e valida um token JWT
     * Retorna o payload ou null se invalido
     */
    public function decode(string $token): ?array
    {
        $parts = explode('.', $token);
        if (count($parts) !== 3) {
            return null;
        }

        [$headerB64, $payloadB64, $signatureB64] = $parts;

        // Verifica assinatura
        $signingInput = $headerB64 . '.' . $payloadB64;
        $expectedSignature = hash_hmac('sha256', $signingInput, $this->secret, true);

        if (!hash_equals($this->base64UrlEncode($expectedSignature), $signatureB64)) {
            return null;
        }

        // Decodifica payload
        $payload = json_decode($this->base64UrlDecode($payloadB64), true);
        if (!is_array($payload)) {
            return null;
        }

        // Verifica expiracao
        if (isset($payload['exp']) && $payload['exp'] < time()) {
            return null;
        }

        // Verifica nbf (not before)
        if (isset($payload['nbf']) && $payload['nbf'] > time()) {
            return null;
        }

        return $payload;
    }

    /**
     * Gera um novo token (refresh) a partir de um token expirado
     * Permite refresh dentro do refreshTtl
     */
    public function refresh(string $token): ?string
    {
        $parts = explode('.', $token);
        if (count($parts) !== 3) {
            return null;
        }

        [$headerB64, $payloadB64, $signatureB64] = $parts;

        // Verifica assinatura (mesmo que expirado)
        $signingInput = $headerB64 . '.' . $payloadB64;
        $expectedSignature = hash_hmac('sha256', $signingInput, $this->secret, true);

        if (!hash_equals($this->base64UrlEncode($expectedSignature), $signatureB64)) {
            return null;
        }

        $payload = json_decode($this->base64UrlDecode($payloadB64), true);
        if (!is_array($payload)) {
            return null;
        }

        // Verifica se esta dentro do periodo de refresh
        $iat = $payload['iat'] ?? 0;
        $maxRefresh = $iat + ($this->refreshTtl * 60);

        if (time() > $maxRefresh) {
            return null;
        }

        // Remove claims de tempo antigos
        unset($payload['iat'], $payload['exp'], $payload['nbf'], $payload['jti']);

        return $this->encode($payload);
    }

    /**
     * TTL em segundos (para retornar na resposta)
     */
    public function getTtlSeconds(): int
    {
        return $this->ttl * 60;
    }

    private function base64UrlEncode(string $data): string
    {
        return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
    }

    private function base64UrlDecode(string $data): string
    {
        return base64_decode(strtr($data, '-_', '+/'));
    }
}
