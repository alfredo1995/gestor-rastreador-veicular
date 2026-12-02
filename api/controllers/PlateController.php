<?php

namespace Controllers;

use Core\Auth;
use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;
use Services\HttpClient;

/**
 * PlateController - Consulta de placas via API wdapi2.com.br
 *
 * - Cada placa e consultada UMA UNICA VEZ e salva no cache (plate_cache)
 * - Consultas subsequentes usam o cache (economia de creditos)
 * - Token configurado via .env PLATE_API_TOKEN
 */
class PlateController
{
    private string $apiToken;

    public function __construct()
    {
        $this->apiToken = getenv('PLATE_API_TOKEN') ?: '';
    }

    /**
     * GET /plates/lookup?placa=ABC1D23
     * Consulta uma placa (usa cache se disponivel)
     */
    public function lookup(Request $request, Router $router): void
    {
        $placa = strtoupper(trim($request->query('placa', '')));
        $placa = preg_replace('/[^A-Z0-9]/', '', $placa);

        if (!$placa || strlen($placa) < 7) {
            Response::error('Placa invalida. Use o formato AAA0X00 ou AAA9999.', 422);
            return;
        }

        $db = Database::getInstance();

        // 1. Verifica cache
        $stmt = $db->prepare("SELECT * FROM plate_cache WHERE placa = ?");
        $stmt->execute([$placa]);
        $cached = $stmt->fetch();

        if ($cached) {
            $data = json_decode($cached['response_json'], true);
            Response::success([
                'source'  => 'cache',
                'placa'   => $placa,
                'data'    => $data,
                'fields'  => $this->extractFields($data),
                'cached_at' => $cached['created_at'],
            ]);
            return;
        }

        // 2. Consulta API
        if (!$this->apiToken) {
            Response::error('Token da API de placas nao configurado. Configure PLATE_API_TOKEN no .env', 500);
            return;
        }

        // wdapi2 eh API publica com TLS valido - TLS verify=true seguro
        $url = "https://wdapi2.com.br/consulta/{$placa}/{$this->apiToken}";
        $res = HttpClient::request('GET', $url, [], [], 15, ['verify_tls' => true]);

        if (!empty($res['error'])) {
            Response::error('Erro ao consultar API: ' . $res['error'], 500);
            return;
        }

        $httpCode = $res['http_code'] ?? 0;
        if ($httpCode !== 200) {
            $msg = (is_array($res['data']) && isset($res['data']['message']))
                ? $res['data']['message']
                : "Erro HTTP {$httpCode}";
            Response::error("Consulta falhou: {$msg}", $httpCode === 429 ? 429 : 422);
            return;
        }

        $data = is_array($res['data']) ? $res['data'] : null;
        if (!$data || isset($data['message'])) {
            Response::error('Placa nao encontrada: ' . ($data['message'] ?? 'sem resultado'), 404);
            return;
        }

        // 3. Salva no cache (placa so e consultada uma vez)
        $stmt = $db->prepare(
            "INSERT INTO plate_cache (placa, response_json, created_at) VALUES (?, ?, NOW())
             ON DUPLICATE KEY UPDATE response_json = VALUES(response_json), created_at = NOW()"
        );
        $stmt->execute([$placa, json_encode($data, JSON_UNESCAPED_UNICODE)]);

        Response::success([
            'source' => 'api',
            'placa'  => $placa,
            'data'   => $data,
            'fields' => $this->extractFields($data),
        ]);
    }

    /**
     * GET /plates/saldo
     * Consulta saldo de creditos na API
     */
    public function saldo(Request $request, Router $router): void
    {
        if (!$this->apiToken) {
            Response::error('Token nao configurado.', 500);
            return;
        }

        $res = HttpClient::request('GET', "https://wdapi2.com.br/saldo/{$this->apiToken}", [], [], 10, ['verify_tls' => true]);
        Response::success(is_array($res['data']) ? $res['data'] : []);
    }

    /**
     * Extrai campos padronizados para o formulario de veiculos
     */
    private function extractFields(array $data): array
    {
        $extra = $data['extra'] ?? [];

        // Chassi: preferir o campo principal se nao tiver mascara, senao tenta extra
        $chassi = $data['chassi'] ?? '';
        if (strpos($chassi, '*') !== false && !empty($extra['chassi'])) {
            $chassi = $extra['chassi'];
        }

        $anoFab = $extra['ano_fabricacao'] ?? $data['ano'] ?? '';
        $anoMod = $extra['ano_modelo'] ?? $data['anoModelo'] ?? '';

        return [
            'placa'          => $data['placa'] ?? $extra['placa_modelo_novo'] ?? '',
            'marca'          => $data['MARCA'] ?? $data['marca'] ?? '',
            'modelo'         => $data['MODELO'] ?? $data['modelo'] ?? '',
            'ano'            => substr($anoFab, 0, 4),
            'ano_fabricacao' => substr($anoFab, 0, 4),
            'ano_modelo'     => substr($anoMod, 0, 4),
            'cor'            => $data['cor'] ?? '',
            'chassi'         => $chassi,
            'tipo_veiculo'   => $extra['tipo_veiculo'] ?? '',
            'combustivel'    => $extra['combustivel'] ?? '',
            'municipio'      => $data['municipio'] ?? $extra['municipio'] ?? '',
            'uf'             => $data['uf'] ?? $extra['uf'] ?? '',
            'origem'         => $data['origem'] ?? $extra['nacionalidade'] ?? '',
            'especie'        => $extra['especie'] ?? '',
            'cilindradas'    => $extra['cilindradas'] ?? '',
            'situacao'       => $data['situacao'] ?? '',
        ];
    }
}
