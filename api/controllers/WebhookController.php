<?php

namespace Controllers;

use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;

class WebhookController
{
    public function payments(Request $request, Router $router): void
    {
        $payload = $request->all();
        $db = Database::getInstance();

        // Detect provider
        $event = $payload['event'] ?? null;
        $action = $payload['action'] ?? null;
        $provider = $payload['provider'] ?? $request->header('x-provider');

        if ($event && strpos($event, 'PAYMENT') === 0) {
            $this->handleAsaas($payload, $db);
        } elseif ($action && isset($payload['data']['id'])) {
            $this->handleMercadoPago($payload, $db);
        } elseif ($provider === 'paytrackmax') {
            $this->handlePayTrackMax($payload, $db);
        } else {
            Response::success(null, 'Webhook recebido.');
        }
    }

    private function handleAsaas(array $payload, \PDO $db): void
    {
        $event = $payload['event'] ?? '';
        $payment = $payload['payment'] ?? [];
        $providerId = $payment['id'] ?? null;

        if (!$providerId) {
            Response::success(null, 'Webhook Asaas recebido (sem payment ID).');
            return;
        }

        $stmt = $db->prepare("SELECT id, tenant_id FROM invoices WHERE provider = 'asaas' AND provider_id = ? LIMIT 1");
        $stmt->execute([$providerId]);
        $invoice = $stmt->fetch();

        if (!$invoice) {
            Response::success(null, 'Fatura nao encontrada.');
            return;
        }

        $statusMap = [
            'PAYMENT_RECEIVED'  => 'pago',
            'PAYMENT_CONFIRMED' => 'pago',
            'PAYMENT_OVERDUE'   => 'atrasado',
            'PAYMENT_DELETED'   => 'cancelado',
            'PAYMENT_REFUNDED'  => 'cancelado',
        ];

        $newStatus = $statusMap[$event] ?? null;
        if ($newStatus) {
            $db->prepare("UPDATE invoices SET status = ?, updated_at = NOW() WHERE id = ?")
               ->execute([$newStatus, $invoice['id']]);
        }

        Response::success(null, 'Webhook Asaas processado.');
    }

    private function handleMercadoPago(array $payload, \PDO $db): void
    {
        $action = $payload['action'] ?? '';
        $providerId = $payload['data']['id'] ?? null;

        if (!$providerId) {
            Response::success(null, 'Webhook MercadoPago recebido.');
            return;
        }

        $stmt = $db->prepare("SELECT id FROM invoices WHERE provider = 'mercadopago' AND provider_id = ? LIMIT 1");
        $stmt->execute([$providerId]);
        $invoice = $stmt->fetch();

        if ($invoice && in_array($action, ['payment.updated', 'payment.created'])) {
            $db->prepare("UPDATE invoices SET status = 'pago', updated_at = NOW() WHERE id = ?")
               ->execute([$invoice['id']]);
        }

        Response::success(null, 'Webhook MercadoPago processado.');
    }

    private function handlePayTrackMax(array $payload, \PDO $db): void
    {
        $status = $payload['status'] ?? '';
        $providerId = $payload['payment_id'] ?? $payload['id'] ?? null;

        if (!$providerId) {
            Response::success(null, 'Webhook PayTrackMax recebido.');
            return;
        }

        $stmt = $db->prepare("SELECT id FROM invoices WHERE provider = 'paytrackmax' AND provider_id = ? LIMIT 1");
        $stmt->execute([$providerId]);
        $invoice = $stmt->fetch();

        if ($invoice) {
            $statusMap = [
                'paid'      => 'pago',
                'approved'  => 'pago',
                'overdue'   => 'atrasado',
                'cancelled' => 'cancelado',
                'refunded'  => 'cancelado',
            ];

            $newStatus = $statusMap[$status] ?? null;
            if ($newStatus) {
                $db->prepare("UPDATE invoices SET status = ?, updated_at = NOW() WHERE id = ?")
                   ->execute([$newStatus, $invoice['id']]);
            }
        }

        Response::success(null, 'Webhook PayTrackMax processado.');
    }
}
