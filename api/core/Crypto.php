<?php

namespace Core;

/**
 * Criptografia AES-256-CBC para credenciais sensiveis
 *
 * Valores criptografados sao armazenados como: ENC:base64(iv.ciphertext)
 * A chave mestra (APP_KEY) descriptografa tudo em runtime
 */
class Crypto
{
    private const CIPHER = 'aes-256-cbc';
    private const PREFIX = 'ENC:';

    /**
     * Gera uma APP_KEY aleatoria segura (256 bits = 32 bytes, base64)
     */
    public static function generateKey(): string
    {
        return 'base64:' . base64_encode(openssl_random_pseudo_bytes(32));
    }

    /**
     * Extrai a chave binaria da APP_KEY
     */
    private static function parseKey(string $appKey): string
    {
        if (str_starts_with($appKey, 'base64:')) {
            $decoded = base64_decode(substr($appKey, 7), true);
            if ($decoded === false || strlen($decoded) !== 32) {
                throw new \RuntimeException('APP_KEY invalida: decodificacao base64 falhou ou tamanho incorreto.');
            }
            return $decoded;
        }

        // Se a chave nao tem prefixo base64:, usa hash SHA-256 para derivar 32 bytes
        return hash('sha256', $appKey, true);
    }

    /**
     * Criptografa um valor com AES-256-CBC
     * @return string Formato: ENC:base64(iv.ciphertext)
     */
    public static function encrypt(string $value, string $appKey): string
    {
        $key = self::parseKey($appKey);
        $ivLength = openssl_cipher_iv_length(self::CIPHER);
        $iv = openssl_random_pseudo_bytes($ivLength);

        $encrypted = openssl_encrypt($value, self::CIPHER, $key, OPENSSL_RAW_DATA, $iv);
        if ($encrypted === false) {
            throw new \RuntimeException('Falha na criptografia AES-256-CBC.');
        }

        // iv (16 bytes) + ciphertext concatenados e codificados em base64
        $payload = base64_encode($iv . $encrypted);

        return self::PREFIX . $payload;
    }

    /**
     * Descriptografa um valor ENC:base64(iv.ciphertext)
     */
    public static function decrypt(string $encryptedValue, string $appKey): string
    {
        if (!self::isEncrypted($encryptedValue)) {
            return $encryptedValue;
        }

        $key = self::parseKey($appKey);
        $payload = substr($encryptedValue, strlen(self::PREFIX));
        $data = base64_decode($payload, true);

        if ($data === false) {
            throw new \RuntimeException('Valor criptografado corrompido: base64 invalido.');
        }

        $ivLength = openssl_cipher_iv_length(self::CIPHER);
        if (strlen($data) < $ivLength + 1) {
            throw new \RuntimeException('Valor criptografado corrompido: payload muito curto.');
        }

        $iv = substr($data, 0, $ivLength);
        $ciphertext = substr($data, $ivLength);

        $decrypted = openssl_decrypt($ciphertext, self::CIPHER, $key, OPENSSL_RAW_DATA, $iv);
        if ($decrypted === false) {
            throw new \RuntimeException('Falha na descriptografia. APP_KEY incorreta ou dados corrompidos.');
        }

        return $decrypted;
    }

    /**
     * Verifica se o valor esta criptografado (prefixo ENC:)
     */
    public static function isEncrypted(string $value): bool
    {
        return str_starts_with($value, self::PREFIX);
    }

    /**
     * Cifra se possivel (APP_KEY disponivel + valor nao-vazio + ainda nao cifrado).
     * Caso contrario, retorna o valor original.
     *
     * Uso: gravacao defensiva de credenciais em colunas do banco
     * (api_senha, integ_*, tokens). Backward compatible com valores
     * legados em texto plano.
     */
    public static function maybeEncrypt(?string $value): ?string
    {
        if ($value === null || $value === '') {
            return $value;
        }
        if (self::isEncrypted($value)) {
            return $value;
        }
        $appKey = Env::getAppKey();
        if ($appKey === '') {
            return $value;
        }
        try {
            return self::encrypt($value, $appKey);
        } catch (\Throwable $e) {
            return $value;
        }
    }

    /**
     * Decifra se for ENC:; senao retorna como esta.
     * Falha silenciosamente para nao quebrar leituras de campos
     * legados em texto plano.
     */
    public static function maybeDecrypt(?string $value): ?string
    {
        if ($value === null || $value === '' || !self::isEncrypted($value)) {
            return $value;
        }
        $appKey = Env::getAppKey();
        if ($appKey === '') {
            return $value;
        }
        try {
            return self::decrypt($value, $appKey);
        } catch (\Throwable $e) {
            return $value;
        }
    }
}
