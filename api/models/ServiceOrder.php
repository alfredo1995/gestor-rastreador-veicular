<?php

namespace Models;

use Core\Model;

class ServiceOrder extends Model
{
    protected string $table = 'service_orders';
    protected bool $multiTenant = true;
    protected array $fillable = [
        'tenant_id', 'numero_os', 'tipo_servico', 'client_id', 'vehicle_id',
        'device_id', 'installer_id', 'endereco', 'valor',
        'data_agendada', 'data_inicio', 'data_conclusao',
        'status', 'descricao_problema', 'observacoes', 'assinatura',
    ];
}
