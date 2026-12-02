<?php

namespace Models;

use Core\Model;

class SupportTicket extends Model
{
    protected string $table = 'support_tickets';
    protected bool $multiTenant = true;
    protected array $fillable = [
        'tenant_id', 'client_id', 'user_id', 'assunto',
        'descricao', 'prioridade', 'status',
    ];
}
