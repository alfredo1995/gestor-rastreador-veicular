<?php

namespace Models;

use Core\Model;

class ContractTemplate extends Model
{
    protected string $table = 'contract_templates';
    protected bool $multiTenant = true;
    protected array $fillable = [
        'tenant_id', 'nome', 'referencia', 'conteudo',
    ];
}
