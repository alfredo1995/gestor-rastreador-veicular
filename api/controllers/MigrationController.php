<?php

namespace Controllers;

use Core\Auth;
use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;
use Services\HttpClient;

/**
 * MigrationController - Migracao de dados de plataformas externas para o RASTOR
 *
 * TrackMax e Traccar usam a mesma API (TrackMax e um fork do Traccar).
 * Auth: POST /session com email+password (form-urlencoded) → cookie JSESSIONID
 * Tambem aceita Basic Auth (email:password base64)
 *
 * Endpoints API: /devices, /groups (clientes), /users, /positions, /notifications
 * Base URL: http://host:port/api
 */
class MigrationController
{
    private static array $platforms = [
        'trackmax' => [
            'nome'        => 'TrackMax',
            'auth_type'   => 'session',
            'auth_fields' => [
                ['key' => 'url',      'label' => 'URL do Servidor',              'type' => 'url',      'placeholder' => 'http://sistema.trackmax.com.br',   'required' => true,  'hint' => 'Sem /api no final'],
                ['key' => 'port',     'label' => 'Porta',                        'type' => 'text',     'placeholder' => '8082',                              'required' => false, 'hint' => 'Padrao: 8082 (deixe vazio se nao souber)'],
                ['key' => 'email',    'label' => 'Email (perfil admin/revenda)', 'type' => 'email',    'placeholder' => 'revenda@exemplo.com',               'required' => true],
                ['key' => 'password', 'label' => 'Senha',                        'type' => 'password', 'placeholder' => '********',                          'required' => true],
            ],
            'tables' => [
                'devices'       => ['endpoint' => '/api/devices',       'label' => 'Dispositivos/Veiculos'],
                'groups'        => ['endpoint' => '/api/groups',        'label' => 'Grupos (Clientes)'],
                'users'         => ['endpoint' => '/api/users',         'label' => 'Usuarios'],
                'positions'     => ['endpoint' => '/api/positions',     'label' => 'Ultimas Posicoes'],
                'notifications' => ['endpoint' => '/api/notifications', 'label' => 'Regras de Notificacao'],
            ],
        ],
        'traccar_v5' => [
            'nome'        => 'Traccar v5',
            'auth_type'   => 'session',
            'auth_fields' => [
                ['key' => 'url',      'label' => 'URL do Servidor',              'type' => 'url',      'placeholder' => 'https://traccar.exemplo.com',       'required' => true,  'hint' => 'Sem /api no final'],
                ['key' => 'port',     'label' => 'Porta',                        'type' => 'text',     'placeholder' => '8082',                              'required' => false, 'hint' => 'Padrao: 8082 (deixe vazio para porta padrao)'],
                ['key' => 'email',    'label' => 'Email (admin/revenda)',        'type' => 'email',    'placeholder' => 'admin@exemplo.com',                 'required' => true],
                ['key' => 'password', 'label' => 'Senha',                        'type' => 'password', 'placeholder' => '********',                          'required' => true],
            ],
            'tables' => [
                'devices'       => ['endpoint' => '/api/devices',       'label' => 'Dispositivos/Veiculos'],
                'groups'        => ['endpoint' => '/api/groups',        'label' => 'Grupos (Clientes)'],
                'users'         => ['endpoint' => '/api/users',         'label' => 'Usuarios'],
                'positions'     => ['endpoint' => '/api/positions',     'label' => 'Ultimas Posicoes'],
                'geofences'     => ['endpoint' => '/api/geofences',     'label' => 'Geocercas'],
                'drivers'       => ['endpoint' => '/api/drivers',       'label' => 'Motoristas'],
                'notifications' => ['endpoint' => '/api/notifications', 'label' => 'Regras de Notificacao'],
                'commands'      => ['endpoint' => '/api/commands',      'label' => 'Comandos Salvos'],
            ],
        ],
        'traccar_v6' => [
            'nome'        => 'Traccar v6',
            'auth_type'   => 'session_or_token',
            'auth_fields' => [
                ['key' => 'url',      'label' => 'URL do Servidor',              'type' => 'url',      'placeholder' => 'https://traccar.exemplo.com',       'required' => true,  'hint' => 'Sem /api no final'],
                ['key' => 'port',     'label' => 'Porta',                        'type' => 'text',     'placeholder' => '8082',                              'required' => false, 'hint' => 'Padrao: 8082 (deixe vazio para porta padrao)'],
                ['key' => 'email',    'label' => 'Email (admin/revenda)',        'type' => 'email',    'placeholder' => 'admin@exemplo.com',                 'required' => false],
                ['key' => 'password', 'label' => 'Senha',                        'type' => 'password', 'placeholder' => '********',                          'required' => false],
                ['key' => 'token',    'label' => 'Token API (alternativo)',       'type' => 'text',     'placeholder' => 'Token gerado no painel Traccar',    'required' => false, 'hint' => 'Use email+senha OU token'],
            ],
            'tables' => [
                'devices'       => ['endpoint' => '/api/devices',       'label' => 'Dispositivos/Veiculos'],
                'groups'        => ['endpoint' => '/api/groups',        'label' => 'Grupos (Clientes)'],
                'users'         => ['endpoint' => '/api/users',         'label' => 'Usuarios'],
                'positions'     => ['endpoint' => '/api/positions',     'label' => 'Ultimas Posicoes'],
                'geofences'     => ['endpoint' => '/api/geofences',     'label' => 'Geocercas'],
                'drivers'       => ['endpoint' => '/api/drivers',       'label' => 'Motoristas'],
                'notifications' => ['endpoint' => '/api/notifications', 'label' => 'Regras de Notificacao'],
                'commands'      => ['endpoint' => '/api/commands',      'label' => 'Comandos Salvos'],
            ],
        ],
    ];

    /**
     * Mapeamento de campos: tabela API -> tabela RASTOR
     * TrackMax e Traccar usam os mesmos schemas (Device, Group, User, Position)
     */
    private static array $mappings = [
        'default' => [
            'devices' => [
                'rastor_table' => 'vehicles',
                'fields' => [
                    'name'       => 'modelo',
                    'uniqueId'   => 'placa',
                    'phone'      => 'telefone',
                    'model'      => 'tipo',
                    'contact'    => 'observacao',
                ],
            ],
            'groups' => [
                'rastor_table' => 'clients',
                'fields' => [
                    'name' => 'nome',
                ],
            ],
            'users' => [
                'rastor_table' => 'users',
                'fields' => [
                    'name'  => 'nome',
                    'email' => 'email',
                    'phone' => 'telefone',
                ],
            ],
            'positions' => [
                'rastor_table' => 'position_history',
                'fields' => [
                    'latitude'   => 'latitude',
                    'longitude'  => 'longitude',
                    'speed'      => 'velocidade',
                    'course'     => 'curso',
                    'altitude'   => 'altitude',
                    'address'    => 'endereco',
                    'deviceTime' => 'data_hora',
                ],
            ],
            'geofences' => [
                'rastor_table' => 'geofences',
                'fields' => [
                    'name'        => 'nome',
                    'description' => 'tipo',
                    'area'        => 'coordenadas',
                ],
            ],
        ],
    ];

    /**
     * Monta a URL base com porta opcional
     */
    private function buildBaseUrl(Request $request): string
    {
        $url = rtrim($request->input('url', ''), '/');
        $port = $request->input('port', '');

        // Remove porta existente se tiver
        $parsed = parse_url($url);
        $scheme = $parsed['scheme'] ?? 'http';
        $host = $parsed['host'] ?? $url;

        // Remove scheme se ficou no host
        $host = preg_replace('#^https?://#', '', $host);
        // Remove porta do host se tiver
        $host = preg_replace('#:\d+$#', '', $host);
        // Remove path
        $host = explode('/', $host)[0];

        if ($port) {
            return "{$scheme}://{$host}:{$port}";
        }

        return "{$scheme}://{$host}";
    }

    // =====================================================================
    // ENDPOINTS
    // =====================================================================

    public function platforms(Request $request, Router $router): void
    {
        $result = [];
        foreach (self::$platforms as $key => $p) {
            $result[] = [
                'key'         => $key,
                'nome'        => $p['nome'],
                'auth_type'   => $p['auth_type'],
                'auth_fields' => $p['auth_fields'],
                'tables'      => array_keys($p['tables']),
            ];
        }
        Response::success($result);
    }

    public function testConnection(Request $request, Router $router): void
    {
        $platform = $request->input('platform');
        if (!isset(self::$platforms[$platform])) {
            Response::error('Plataforma nao suportada.', 422);
        }

        $config = self::$platforms[$platform];
        $baseUrl = $this->buildBaseUrl($request);
        $authResult = $this->authenticate($config, $baseUrl, $request);

        if ($authResult['success']) {
            // Testa lendo devices
            $result = $this->makeAuthenticatedRequest('GET', $baseUrl . '/api/devices', $authResult);
            Response::success([
                'connected' => $result['success'],
                'message'   => $result['success']
                    ? 'Conexao com ' . $config['nome'] . ' estabelecida! (' . (is_array($result['data']) ? count($result['data']) : '?') . ' devices encontrados)'
                    : 'Autenticou mas falhou ao ler dados: HTTP ' . ($result['http_code'] ?? '?'),
                'http_code' => $result['http_code'] ?? 0,
            ]);
        } else {
            Response::success([
                'connected' => false,
                'message'   => 'Falha na autenticacao: ' . ($authResult['error'] ?? 'HTTP ' . ($authResult['http_code'] ?? '?')),
                'http_code' => $authResult['http_code'] ?? 0,
            ]);
        }
    }

    public function readTables(Request $request, Router $router): void
    {
        $platform = $request->input('platform');
        if (!isset(self::$platforms[$platform])) {
            Response::error('Plataforma nao suportada.', 422);
        }

        $config = self::$platforms[$platform];
        $baseUrl = $this->buildBaseUrl($request);
        $authResult = $this->authenticate($config, $baseUrl, $request);

        if (!$authResult['success']) {
            Response::error('Falha na autenticacao: ' . ($authResult['error'] ?? 'credenciais invalidas'), 401);
        }

        $tables = [];
        foreach ($config['tables'] as $tableKey => $tableInfo) {
            $endpoint = $baseUrl . $tableInfo['endpoint'];
            $result = $this->makeAuthenticatedRequest('GET', $endpoint, $authResult);

            $data = [];
            $count = 0;
            $columns = [];

            if ($result['success'] && is_array($result['data'])) {
                $data = $result['data'];
                $count = count($data);
                if ($count > 0) {
                    $first = is_array($data[0]) ? $data[0] : (array)$data[0];
                    $columns = array_keys($first);
                }
            }

            $tables[] = [
                'key'     => $tableKey,
                'label'   => $tableInfo['label'],
                'count'   => $count,
                'columns' => $columns,
                'preview' => array_slice($data, 0, 5),
                'data'    => $data,
            ];
        }

        Response::success([
            'platform' => $config['nome'],
            'tables'   => $tables,
        ]);
    }

    public function rastorTables(Request $request, Router $router): void
    {
        $db = Database::getInstance();
        $tenantId = Auth::tenantId();

        $rastorTables = [
            'clients' => [
                'label'   => 'Clientes',
                'columns' => ['nome', 'cpf_cnpj', 'email', 'telefone', 'endereco', 'bairro', 'cidade', 'estado', 'cep', 'plano', 'valor', 'status'],
                'count'   => $this->countTable($db, 'clients', $tenantId),
            ],
            'vehicles' => [
                'label'   => 'Veiculos',
                'columns' => ['placa', 'modelo', 'cor', 'ano', 'chassi', 'tipo', 'status', 'client_id'],
                'count'   => $this->countTable($db, 'vehicles', $tenantId),
            ],
            'devices' => [
                'label'   => 'Dispositivos',
                'columns' => ['imei', 'modelo', 'fabricante', 'chip_operadora', 'chip_numero', 'status'],
                'count'   => $this->countTable($db, 'devices', $tenantId),
            ],
            'geofences' => [
                'label'   => 'Geocercas',
                'columns' => ['nome', 'tipo', 'coordenadas', 'raio', 'cor', 'alerta_entrada', 'alerta_saida', 'status'],
                'count'   => $this->countTable($db, 'geofences', $tenantId),
            ],
            'position_history' => [
                'label'   => 'Historico de Posicoes',
                'columns' => ['vehicle_id', 'latitude', 'longitude', 'velocidade', 'ignicao', 'curso', 'altitude', 'endereco', 'data_hora'],
                'count'   => $this->countTable($db, 'position_history', $tenantId),
            ],
            'users' => [
                'label'   => 'Usuarios',
                'columns' => ['nome', 'email', 'telefone', 'perfil', 'status'],
                'count'   => $this->countTable($db, 'users', $tenantId),
            ],
        ];

        Response::success($rastorTables);
    }

    public function mapping(Request $request, Router $router): void
    {
        $platform = $request->query('platform');
        if (!isset(self::$platforms[$platform])) {
            Response::error('Plataforma nao suportada.', 422);
        }

        // Todas as plataformas usam o mesmo mapping (mesma API Traccar)
        $mapping = self::$mappings['default'] ?? [];

        $result = [];
        foreach ($mapping as $sourceTable => $info) {
            $result[] = [
                'source_table' => $sourceTable,
                'rastor_table' => $info['rastor_table'],
                'fields'       => $info['fields'],
            ];
        }

        Response::success($result);
    }

    public function execute(Request $request, Router $router): void
    {
        $platform = $request->input('platform');
        $selectedTables = $request->input('tables', []);

        if (!isset(self::$platforms[$platform])) {
            Response::error('Plataforma nao suportada.', 422);
        }
        if (empty($selectedTables)) {
            Response::error('Selecione pelo menos uma tabela para migrar.', 422);
        }

        $config = self::$platforms[$platform];
        $baseUrl = $this->buildBaseUrl($request);
        $mappings = self::$mappings['default'] ?? [];

        $db = Database::getInstance();
        $tenantId = Auth::tenantId();

        $authResult = $this->authenticate($config, $baseUrl, $request);
        if (!$authResult['success']) {
            Response::error('Falha na autenticacao.', 401);
        }

        $results = [];
        foreach ($selectedTables as $tableKey) {
            if (!isset($config['tables'][$tableKey])) continue;
            if (!isset($mappings[$tableKey])) {
                $results[$tableKey] = ['status' => 'skip', 'message' => 'Sem mapeamento definido'];
                continue;
            }

            $tableInfo = $config['tables'][$tableKey];
            $mapping = $mappings[$tableKey];
            $endpoint = $baseUrl . $tableInfo['endpoint'];

            $result = $this->makeAuthenticatedRequest('GET', $endpoint, $authResult);

            if (!$result['success'] || !is_array($result['data'])) {
                $results[$tableKey] = ['status' => 'error', 'message' => 'Falha ao ler dados', 'count' => 0];
                continue;
            }

            $rows = $result['data'];
            $imported = 0;
            $errors = 0;
            $rastorTable = $mapping['rastor_table'];
            $fieldMap = $mapping['fields'];

            foreach ($rows as $row) {
                $row = is_array($row) ? $row : (array)$row;
                $insertData = ['tenant_id' => $tenantId];

                foreach ($fieldMap as $sourceField => $rastorField) {
                    $value = $row[$sourceField] ?? null;

                    // Velocidade em knots → km/h
                    if ($sourceField === 'speed' && $value !== null) {
                        $value = round((float)$value * 1.852);
                    }
                    // Geofence area (WKT) → string
                    if ($sourceField === 'area' && $value !== null && !is_string($value)) {
                        $value = json_encode($value);
                    }

                    $insertData[$rastorField] = $value;
                }

                $insertData['created_at'] = date('Y-m-d H:i:s');
                $insertData['updated_at'] = date('Y-m-d H:i:s');

                // Status padrao
                if (!isset($insertData['status']) && in_array($rastorTable, ['clients', 'vehicles', 'devices', 'geofences', 'users'])) {
                    $insertData['status'] = 'ativo';
                }

                // Users migrados
                if ($rastorTable === 'users') {
                    $insertData['senha'] = password_hash('Mudar@123', PASSWORD_BCRYPT, ['cost' => 12]);
                    $insertData['perfil'] = 'vendedor';
                }

                try {
                    $columns = array_keys($insertData);
                    $placeholders = array_fill(0, count($columns), '?');
                    $sql = "INSERT INTO `{$rastorTable}` (`" . implode('`, `', $columns) . "`) VALUES (" . implode(', ', $placeholders) . ")";
                    $stmt = $db->prepare($sql);
                    $stmt->execute(array_values($insertData));
                    $imported++;
                } catch (\PDOException $e) {
                    $errors++;
                }
            }

            $results[$tableKey] = [
                'status'   => 'done',
                'total'    => count($rows),
                'imported' => $imported,
                'errors'   => $errors,
                'table'    => $rastorTable,
            ];
        }

        Response::success([
            'message' => 'Migracao concluida.',
            'results' => $results,
        ]);
    }

    // =====================================================================
    // AUTH
    // =====================================================================

    private function authenticate(array $config, string $baseUrl, Request $request): array
    {
        $authType = $config['auth_type'];

        if ($authType === 'session_or_token') {
            $token = $request->input('token', '');
            if ($token) {
                return ['success' => true, 'method' => 'bearer', 'token' => $token, 'http_code' => 200];
            }
        }

        // Session auth: POST /api/session com email+password (form-urlencoded)
        // Traccar responde com JSESSIONID no Set-Cookie; HttpClient extrai via return_headers.
        $email = $request->input('email', '');
        $password = $request->input('password', '');

        $res = HttpClient::request(
            'POST',
            $baseUrl . '/api/session',
            ['email' => $email, 'password' => $password],
            ['Content-Type: application/x-www-form-urlencoded'],
            15,
            ['form' => true, 'return_headers' => true]
        );

        if (!empty($res['error'])) {
            return ['success' => false, 'error' => 'Erro de conexao: ' . $res['error'], 'http_code' => 0];
        }

        $httpCode = $res['http_code'] ?? 0;
        $success = $res['success'] ?? false;

        return [
            'success'   => $success,
            'method'    => 'cookie',
            'cookie'    => $res['cookie'] ?? null,
            'http_code' => $httpCode,
            'error'     => $success ? null : ($httpCode === 401 ? 'Email ou senha incorretos' : 'HTTP ' . $httpCode),
        ];
    }

    private function makeAuthenticatedRequest(string $method, string $url, array $auth): array
    {
        $headers = [];
        $options = [];

        switch ($auth['method'] ?? '') {
            case 'cookie':
                if (!empty($auth['cookie'])) $options['cookie'] = $auth['cookie'];
                break;
            case 'bearer':
                $headers[] = 'Authorization: Bearer ' . ($auth['token'] ?? '');
                break;
        }

        $res = HttpClient::request($method, $url, [], $headers, 30, $options);

        if (!empty($res['error'])) {
            return ['success' => false, 'error' => $res['error'], 'http_code' => 0];
        }

        return [
            'success'   => $res['success'] ?? false,
            'http_code' => $res['http_code'] ?? 0,
            'data'      => $res['data'] ?? [],
        ];
    }

    private function countTable(\PDO $db, string $table, int $tenantId): int
    {
        try {
            $stmt = $db->prepare("SELECT COUNT(*) FROM `{$table}` WHERE tenant_id = ?");
            $stmt->execute([$tenantId]);
            return (int)$stmt->fetchColumn();
        } catch (\PDOException $e) {
            return 0;
        }
    }
}
