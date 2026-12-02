<?php

namespace Services\Billing;

use Services\HttpClient;

class AsaasService
{
    private string $baseUrl;
    private string $apiKey;

    public function __construct(string $apiKey, bool $sandbox = false)
    {
        $this->apiKey = $apiKey;
        $this->baseUrl = $sandbox
            ? 'https://sandbox.asaas.com/api/v3'
            : 'https://api.asaas.com/v3';
    }

    private function request(string $method, string $endpoint, array $data = []): array
    {
        return HttpClient::request($method, $this->baseUrl . $endpoint, $data, [
            'access_token: ' . $this->apiKey,
            'Content-Type: application/json',
            'Accept: application/json',
        ]);
    }

    public function createCustomer(array $data): array
    {
        return $this->request('POST', '/customers', $data);
    }

    public function createCharge(array $data): array
    {
        return $this->request('POST', '/payments', $data);
    }

    public function getCharge(string $chargeId): array
    {
        return $this->request('GET', '/payments/' . $chargeId);
    }

    public function cancelCharge(string $chargeId): array
    {
        return $this->request('DELETE', '/payments/' . $chargeId);
    }

    public function createSubscription(array $data): array
    {
        return $this->request('POST', '/subscriptions', $data);
    }

    public function cancelSubscription(string $subscriptionId): array
    {
        return $this->request('DELETE', '/subscriptions/' . $subscriptionId);
    }
}
