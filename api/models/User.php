<?php

namespace Models;

use Core\Model;

class User extends Model
{
    protected string $table = 'users';
    protected bool $multiTenant = true;
    protected array $fillable = [
        'tenant_id', 'nome', 'email', 'senha', 'telefone', 'foto', 'assinatura',
        'perfil', 'comissao', 'status', 'last_login',
    ];
    protected array $hidden = ['senha', 'remember_token'];
}
