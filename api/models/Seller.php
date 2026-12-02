<?php

namespace Models;

use Core\Model;

class Seller extends Model
{
    protected string $table = 'sellers';
    protected bool $multiTenant = true;
    protected array $fillable = [
        'tenant_id', 'user_id', 'nome', 'telefone', 'cidade',
        'comissao', 'meta_mensal', 'status',
    ];
}
