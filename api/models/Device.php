<?php

namespace Models;

use Core\Model;

class Device extends Model
{
    protected string $table = 'devices';
    protected bool $multiTenant = true;
    protected array $fillable = [
        'tenant_id', 'imei', 'identificador', 'device_model_id', 'modelo', 'fabricante',
        'tecnologia', 'comodato', 'fornecedor', 'data_compra', 'valor',
        'com_chip', 'contingencia', 'lote', 'observacoes', 'status',
    ];
}
