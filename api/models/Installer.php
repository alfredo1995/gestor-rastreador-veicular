<?php

namespace Models;

use Core\Model;

class Installer extends Model
{
    protected string $table = 'installers';
    protected bool $multiTenant = true;
    protected array $fillable = [
        'tenant_id', 'user_id', 'nome', 'telefone', 'cidade',
        'valor_instalacao', 'codigo', 'status',
    ];
}
