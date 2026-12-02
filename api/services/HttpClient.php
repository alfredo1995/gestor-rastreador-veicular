<?php

namespace Services;

/**
 * HTTP Client usando cURL nativo
 * Substitui GuzzleHttp sem dependencias externas
 *
 * Principios (TrackMax integration guidelines):
 *  - Accept: application/json sempre injetado
 *  - verify_tls controlavel por request (default do env HTTP_TLS_VERIFY_DEFAULT)
 *  - Quando return_headers=true, devolve cookie extraido
 *  - Suporte a form encoding para APIs legacy (Traccar /api/session)
 *  - Datas sempre normalizadas para UTC ISO8601 via utcIso8601()
 */
class HttpClient
{
    /**
     * @param array $options {
     *   @var bool|null verify_tls Se null, usa HTTP_TLS_VERIFY_DEFAULT do env. true forca, false desliga.
     *   @var bool form Se true, serializa $data como application/x-www-form-urlencoded
     *   @var bool return_headers Se true, captura CURLOPT_HEADER e retorna cookie + headers_raw
     *   @var string|null cookie Cookie a anexar no request (ex: JSESSIONID=xxx)
     * }
     */
    public static function request(
        string $method,
        string $url,
        array $data = [],
        array $headers = [],
        int $timeout = 30,
        array $options = []
    ): array {
        $method = strtoupper($method);

        $verifyTls = $options['verify_tls'] ?? self::tlsDefault();
        $asForm = (bool)($options['form'] ?? false);
        $returnHeaders = (bool)($options['return_headers'] ?? false);
        $cookie = $options['cookie'] ?? null;

        $finalHeaders = array_merge(['Accept: application/json'], $headers);
        if ($cookie) {
            $finalHeaders[] = 'Cookie: ' . $cookie;
        }

        $ch = curl_init();

        $curlOptions = [
            CURLOPT_URL            => $url,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT        => $timeout,
            CURLOPT_CONNECTTIMEOUT => 10,
            CURLOPT_SSL_VERIFYPEER => (bool)$verifyTls,
            CURLOPT_SSL_VERIFYHOST => $verifyTls ? 2 : 0,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_HTTPHEADER     => $finalHeaders,
            CURLOPT_HEADER         => $returnHeaders,
        ];

        switch ($method) {
            case 'POST':
                $curlOptions[CURLOPT_POST] = true;
                if (!empty($data)) {
                    $curlOptions[CURLOPT_POSTFIELDS] = $asForm ? http_build_query($data) : json_encode($data);
                }
                break;

            case 'PUT':
            case 'PATCH':
                $curlOptions[CURLOPT_CUSTOMREQUEST] = $method;
                if (!empty($data)) {
                    $curlOptions[CURLOPT_POSTFIELDS] = $asForm ? http_build_query($data) : json_encode($data);
                }
                break;

            case 'DELETE':
                $curlOptions[CURLOPT_CUSTOMREQUEST] = 'DELETE';
                if (!empty($data)) {
                    $curlOptions[CURLOPT_POSTFIELDS] = $asForm ? http_build_query($data) : json_encode($data);
                }
                break;

            case 'GET':
            default:
                if (!empty($data) && strpos($url, '?') === false) {
                    $curlOptions[CURLOPT_URL] = $url . '?' . http_build_query($data);
                }
                break;
        }

        curl_setopt_array($ch, $curlOptions);

        $response = curl_exec($ch);
        $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $headerSize = curl_getinfo($ch, CURLINFO_HEADER_SIZE);
        $error = curl_error($ch);
        curl_close($ch);

        if ($error) {
            return [
                'success' => false,
                'error' => $error,
                'http_code' => 0,
            ];
        }

        $body = $response;
        $rawHeaders = '';
        if ($returnHeaders) {
            $rawHeaders = substr($response, 0, $headerSize);
            $body = substr($response, $headerSize);
        }

        $decoded = json_decode($body, true);

        $result = [
            'success'   => $httpCode >= 200 && $httpCode < 300,
            'http_code' => $httpCode,
            'data'      => is_array($decoded) ? $decoded : $body,
        ];

        if ($returnHeaders) {
            $result['headers_raw'] = $rawHeaders;
            $result['cookie'] = self::extractCookie($rawHeaders);
        }

        return $result;
    }

    /**
     * Flag global de TLS verification. Default FALSE para nao quebrar integracoes existentes
     * (Traccar self-hosted costuma ter cert self-signed). Ativar em producao via .env:
     *   HTTP_TLS_VERIFY_DEFAULT=true
     * Overrides per-request: passar ['verify_tls' => true|false] em options.
     */
    private static function tlsDefault(): bool
    {
        $v = null;
        if (class_exists('\\Core\\Env')) {
            $v = \Core\Env::get('HTTP_TLS_VERIFY_DEFAULT');
        }
        if ($v === null) {
            $v = $_ENV['HTTP_TLS_VERIFY_DEFAULT'] ?? getenv('HTTP_TLS_VERIFY_DEFAULT') ?: 'false';
        }
        return in_array(strtolower((string)$v), ['1', 'true', 'yes', 'on'], true);
    }

    /**
     * Extrai o primeiro Set-Cookie dos headers raw. Prioriza JSESSIONID (padrao Traccar).
     */
    private static function extractCookie(string $rawHeaders): ?string
    {
        if (preg_match('/Set-Cookie:\s*(JSESSIONID=[^;\s]+)/i', $rawHeaders, $m)) {
            return $m[1];
        }
        if (preg_match('/Set-Cookie:\s*([^;\r\n]+)/i', $rawHeaders, $m)) {
            return trim($m[1]);
        }
        return null;
    }

    /**
     * Normaliza datas para UTC ISO8601 (YYYY-MM-DDTHH:MM:SSZ).
     * Aceita string parseavel por strtotime, timestamp numerico, null (= now).
     * Retorna '' quando nao for possivel parsear.
     */
    public static function utcIso8601($date = null): string
    {
        if ($date === null) {
            $ts = time();
        } elseif (is_numeric($date)) {
            $ts = (int)$date;
        } else {
            $ts = strtotime((string)$date);
            if ($ts === false) return '';
        }
        return gmdate('Y-m-d\TH:i:s\Z', $ts);
    }
}
