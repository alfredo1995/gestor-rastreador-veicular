<?php

namespace Models;

use Core\Model;

class DeviceAssignment extends Model
{
    protected string $table = 'device_assignments';
    protected bool $multiTenant = true;
    protected array $fillable = [
        'tenant_id', 'device_id', 'vehicle_id', 'chip_id',
        'data_instalacao', 'data_remocao', 'status',
    ];
}
