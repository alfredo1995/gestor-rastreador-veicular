<?php

namespace Core;

/**
 * Carrega e gerencia variaveis de ambiente do arquivo .env
 * Valores com prefixo ENC: sao descriptografados automaticamente via AES-256-CBC
 */
class Env
{
    private static bool $loaded = false;
    private static string $appKey = '';

    public static function load(string $path): void
    {
        if (self::$loaded) {
            return;
        }

        if (!file_exists($path)) {
            return;
        }

        $lines = file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
        if (!$lines) {
            return;
        }

        // Primeiro passo: carregar TODAS as variaveis (incluindo APP_KEY)
        $vars = [];
        foreach ($lines as $line) {
            $line = trim($line);
            if ($line === '' || $line[0] === '#') {
                continue;
            }

            $pos = strpos($line, '=');
            if ($pos === false) {
                continue;
            }

            $key = trim(substr($line, 0, $pos));
            $value = trim(substr($line, $pos + 1));
            $value = trim($value, '"\'');

            // Resolve referencias ${VAR}
            $value = preg_replace_callback('/\$\{(\w+)\}/', function ($m) use ($vars) {
                return $vars[$m[1]] ?? getenv($m[1]) ?: '';
            }, $value);

            $vars[$key] = $value;
        }

        // Extrair APP_KEY para descriptografia
        self::$appKey = $vars['APP_KEY'] ?? '';

        // Segundo passo: descriptografar valores ENC: e registrar
        foreach ($vars as $key => $value) {
            if (self::$appKey !== '' && Crypto::isEncrypted($value)) {
                try {
                    $value = Crypto::decrypt($value, self::$appKey);
                } catch (\RuntimeException $e) {
                    // Se falhar, mantém o valor criptografado (evita crash total)
                    error_log("RASTOR Crypto: Falha ao descriptografar {$key}: " . $e->getMessage());
                }
            }

            putenv("{$key}={$value}");
            $_ENV[$key] = $value;
        }

        self::$loaded = true;
    }

    public static function get(string $key, string $default = ''): string
    {
        return getenv($key) ?: $default;
    }

    /**
     * Retorna a APP_KEY carregada (para uso interno)
     */
    public static function getAppKey(): string
    {
        return self::$appKey;
    }
}
