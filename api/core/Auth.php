<?php

namespace Core;

/**
 * Gerencia estado de autenticacao global
 * Armazena o usuario e tenant autenticados no request
 */
class Auth
{
    private static ?array $user = null;
    private static ?int $tenantId = null;

    public static function setUser(array $user): void
    {
        self::$user = $user;
        self::$tenantId = (int)($user['tenant_id'] ?? 0);
    }

    public static function user(): ?array
    {
        return self::$user;
    }

    public static function id(): ?int
    {
        return self::$user ? (int)self::$user['id'] : null;
    }

    public static function tenantId(): ?int
    {
        return self::$tenantId;
    }

    public static function perfil(): ?string
    {
        return self::$user['perfil'] ?? null;
    }

    public static function check(): bool
    {
        return self::$user !== null;
    }

    public static function clear(): void
    {
        self::$user = null;
        self::$tenantId = null;
    }
}
