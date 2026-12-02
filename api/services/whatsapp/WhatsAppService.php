<?php

namespace Services\WhatsApp;

use Services\HttpClient;

class WhatsAppService
{
    private string $apiUrl;
    private string $apiKey;
    private string $session;

    public function __construct(string $apiUrl, string $apiKey, string $session)
    {
        $this->apiUrl = rtrim($apiUrl, '/');
        $this->apiKey = $apiKey;
        $this->session = $session;
    }

    private function headers(): array
    {
        return [
            'apikey: ' . $this->apiKey,
            'Content-Type: application/json',
            'Accept: application/json',
        ];
    }

    private function formatNumber(string $number): string
    {
        $number = preg_replace('/\D/', '', $number);
        if (strpos($number, '55') !== 0) {
            $number = '55' . $number;
        }
        return $number;
    }

    public function sendText(string $number, string $message): array
    {
        return HttpClient::request('POST', $this->apiUrl . '/message/sendText/' . $this->session, [
            'number' => $this->formatNumber($number),
            'text' => $message,
        ], $this->headers());
    }

    public function sendMedia(string $number, string $caption, string $mediaUrl, string $mediaType = 'image'): array
    {
        return HttpClient::request('POST', $this->apiUrl . '/message/sendMedia/' . $this->session, [
            'number' => $this->formatNumber($number),
            'mediatype' => $mediaType,
            'media' => $mediaUrl,
            'caption' => $caption,
        ], $this->headers());
    }

    public function sendDocument(string $number, string $caption, string $documentUrl): array
    {
        return HttpClient::request('POST', $this->apiUrl . '/message/sendMedia/' . $this->session, [
            'number' => $this->formatNumber($number),
            'mediatype' => 'document',
            'media' => $documentUrl,
            'caption' => $caption,
        ], $this->headers());
    }

    public function createInstance(string $instanceName): array
    {
        return HttpClient::request('POST', $this->apiUrl . '/instance/create', [
            'instanceName' => $instanceName,
        ], $this->headers());
    }

    public function connectInstance(string $instanceName): array
    {
        return HttpClient::request('GET', $this->apiUrl . '/instance/connect/' . $instanceName, [], $this->headers());
    }

    public function getQrCode(string $instanceName): array
    {
        return HttpClient::request('GET', $this->apiUrl . '/instance/qrcode/' . $instanceName, [], $this->headers());
    }
}
