<?php

namespace Models;

use Core\Model;

class Invoice extends Model
{
    protected string $table = 'invoices';
    protected bool $multiTenant = true;
    protected array $fillable = [
        'tenant_id', 'client_id', 'valor', 'vencimento', 'status',
        'provider', 'provider_id', 'provider_customer_id',
        'cpf_cliente', 'telefone_cliente', 'qr_code', 'link_boleto', 'pdf',
        'notification_id', 'recorrente', 'proximo_vencimento',
    ];
}
