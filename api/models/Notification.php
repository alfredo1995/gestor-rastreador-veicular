<?php

namespace Models;

use Core\Model;

class Notification extends Model
{
    protected string $table = 'notifications';
    protected bool $multiTenant = true;
    protected array $fillable = [
        'tenant_id', 'client_id', 'tipo', 'assunto',
        'mensagem', 'destinatario', 'status', 'erro_descricao',
    ];
}
