<?php

namespace Core;

/**
 * Respostas JSON padronizadas da API
 */
class Response
{
    public static function json(array $data, int $code = 200): void
    {
        // Injeta debug data se APP_DEBUG=true
        $debugData = Debug::getData();
        if ($debugData) {
            $data = array_merge($data, $debugData);
        }

        http_response_code($code);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
        exit;
    }

    public static function success($data = null, string $message = 'Sucesso', int $code = 200): void
    {
        $response = [
            'success' => true,
            'message' => $message,
        ];

        if ($data !== null) {
            $response['data'] = $data;
        }

        self::json($response, $code);
    }

    public static function error(string $message = 'Erro', int $code = 400, array $errors = []): void
    {
        $response = [
            'success' => false,
            'message' => $message,
        ];

        if (!empty($errors)) {
            $response['errors'] = $errors;
        }

        self::json($response, $code);
    }

    public static function paginated(array $items, int $total, int $page, int $perPage, string $message = 'Sucesso'): void
    {
        $lastPage = (int) ceil($total / $perPage);

        self::json([
            'success' => true,
            'message' => $message,
            'data'    => $items,
            'meta'    => [
                'current_page' => $page,
                'last_page'    => $lastPage,
                'per_page'     => $perPage,
                'total'        => $total,
                'from'         => $total > 0 ? (($page - 1) * $perPage) + 1 : 0,
                'to'           => min($page * $perPage, $total),
            ],
        ]);
    }
}
