<?php

namespace Models;

use Core\Model;

class Expense extends Model
{
    protected string $table = 'expenses';
    protected bool $multiTenant = true;
    protected array $fillable = [
        'tenant_id', 'descricao', 'categoria', 'valor',
        'data', 'fornecedor', 'status',
    ];
}
