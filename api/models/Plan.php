<?php

namespace Models;

use Core\Model;

class Plan extends Model
{
    protected string $table = 'plans';
    protected bool $multiTenant = true;
    protected array $fillable = [
        'tenant_id', 'nome', 'descricao', 'valor', 'periodicidade',
        'tempo_contrato', 'modelo_contrato_id', 'carencia_dias',
        'promocional', 'status',
    ];
}
