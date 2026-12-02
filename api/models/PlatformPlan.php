<?php

namespace Models;

use Core\Model;

class PlatformPlan extends Model
{
    protected string $table = 'platform_plans';
    protected bool $multiTenant = false;
    protected array $fillable = [
        'plataforma', 'nome', 'max_veiculos', 'valor', 'valor_por_veiculo', 'status',
    ];
}
