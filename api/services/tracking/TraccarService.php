<?php

namespace Services\Tracking;

use Services\HttpClient;

/**
 * Cliente Traccar/TrackMax.
 *
 * NUNCA instanciar diretamente - use TraccarClientFactory::forTenant($id).
 * Instanciar varias vezes o mesmo cliente foi o 2o bug mais grave do TrackMax.
 */
class TraccarService
{
    private string $baseUrl;
    private string $basicAuth;
    private string $version;
    private ?string $bearerToken = null;
    private ?bool $verifyTls = null;

    public function __construct(string $baseUrl, string $basicAuth, string $version = 'v6')
    {
        $this->baseUrl = rtrim($baseUrl, '/');
        $this->basicAuth = $basicAuth;
        $this->version = $version;
    }

    public function setBearerToken(string $token): void
    {
        $this->bearerToken = $token;
    }

    public function setVerifyTls(?bool $verify): void
    {
        $this->verifyTls = $verify;
    }

    /**
     * Request HTTP com injecao automatica de Authorization, Content-Type, Accept.
     * Bearer tem prioridade sobre Basic (convencao Traccar v6).
     */
    private function request(string $method, string $endpoint, array $data = []): array
    {
        $headers = ['Content-Type: application/json', 'Accept: application/json'];

        if ($this->bearerToken) {
            $headers[] = 'Authorization: Bearer ' . $this->bearerToken;
        } elseif ($this->basicAuth !== '') {
            $headers[] = 'Authorization: Basic ' . $this->basicAuth;
        }

        $options = [];
        if ($this->verifyTls !== null) {
            $options['verify_tls'] = $this->verifyTls;
        }

        return HttpClient::request($method, $this->baseUrl . $endpoint, $data, $headers, 30, $options);
    }

    // =========================================================================
    // DEVICES
    // =========================================================================

    public function getDevice(string $deviceId): array
    {
        return $this->request('GET', '/api/devices/' . $deviceId);
    }

    public function getAllDevices(): array
    {
        return $this->request('GET', '/api/devices');
    }

    /**
     * GET /api/groups - usado pelo Sync para mapear groups -> clients.
     */
    public function getGroups(): array
    {
        return $this->request('GET', '/api/groups');
    }

    public function createDevice(array $data): array
    {
        return $this->request('POST', '/api/devices', $data);
    }

    public function updateDevice(string $deviceId, array $data): array
    {
        $data['id'] = (int)$deviceId;
        return $this->request('PUT', '/api/devices/' . $deviceId, $data);
    }

    public function deleteDevice(string $deviceId): array
    {
        return $this->request('DELETE', '/api/devices/' . $deviceId);
    }

    /**
     * Atualiza atributos do device SEM sobrescrever outros atributos setados
     * concorrentemente. Faz GET -> merge -> PUT.
     *
     * Principio (TrackMax integration guidelines):
     *   "Toda atualizacao de device via safeUpdateDeviceAttrs"
     *
     * Uso:
     *   $traccar->safeUpdateDeviceAttrs('123', ['blocked' => true]);
     *   $traccar->safeUpdateDeviceAttrs('123', ['tag' => 'VIP', 'notify' => false]);
     */
    public function safeUpdateDeviceAttrs(string $deviceId, array $newAttrs): array
    {
        $current = $this->getDevice($deviceId);
        if (!$current['success'] || !is_array($current['data'])) {
            return [
                'success'   => false,
                'http_code' => $current['http_code'] ?? 0,
                'error'     => 'Nao foi possivel ler device ' . $deviceId . ' antes do update',
            ];
        }

        $device = $current['data'];
        $currentAttrs = (isset($device['attributes']) && is_array($device['attributes']))
            ? $device['attributes']
            : [];

        $device['attributes'] = array_merge($currentAttrs, $newAttrs);
        $device['id'] = (int)$deviceId;

        return $this->request('PUT', '/api/devices/' . $deviceId, $device);
    }

    // =========================================================================
    // POSITIONS
    // =========================================================================

    public function getPosition(string $deviceId): array
    {
        return $this->request('GET', '/api/positions?deviceId=' . $deviceId);
    }

    public function getPositions(array $deviceIds = []): array
    {
        $query = '';
        if (!empty($deviceIds)) {
            if ($this->version === 'v6') {
                $query = '?' . implode('&', array_map(fn($id) => "deviceId={$id}", $deviceIds));
            } else {
                $query = '?deviceId=' . implode(',', $deviceIds);
            }
        }
        return $this->request('GET', '/api/positions' . $query);
    }

    /**
     * Historico de posicoes em intervalo. Datas em UTC ISO8601 sao obrigatorias
     * pela spec Traccar (YYYY-MM-DDTHH:MM:SSZ).
     */
    public function getPositionsInRange(string $deviceId, string $fromIso, string $toIso): array
    {
        $query = '?deviceId=' . urlencode($deviceId)
            . '&from=' . urlencode($fromIso)
            . '&to=' . urlencode($toIso);
        return $this->request('GET', '/api/reports/route' . $query);
    }

    // =========================================================================
    // COMMANDS
    // =========================================================================

    public function sendCommand(string $deviceId, string $command, array $params = []): array
    {
        $payload = [
            'deviceId' => (int)$deviceId,
            'type' => $command,
        ];
        if (!empty($params)) {
            $payload['attributes'] = $params;
        }
        return $this->request('POST', '/api/commands/send', $payload);
    }

    // =========================================================================
    // USERS
    // =========================================================================

    public function createUser(array $data): array
    {
        return $this->request('POST', '/api/users', $data);
    }

    public function enableUser(string $userId): array
    {
        return $this->request('PUT', '/api/users/' . $userId, ['id' => (int)$userId, 'disabled' => false]);
    }

    public function disableUser(string $userId): array
    {
        return $this->request('PUT', '/api/users/' . $userId, ['id' => (int)$userId, 'disabled' => true]);
    }
}
