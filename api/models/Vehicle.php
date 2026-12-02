<?php

namespace Models;

use Core\Model;

class Vehicle extends Model
{
    protected string $table = 'vehicles';
    protected bool $multiTenant = true;
    protected array $fillable = [
        'tenant_id', 'client_id', 'placa', 'marca', 'modelo', 'ano', 'ano_fabricacao', 'ano_modelo',
        'cor', 'municipio', 'uf', 'chassi', 'renavam', 'tipo', 'tipo_veiculo', 'combustivel',
        'foto', 'id_traccar', 'status',
    ];
}
