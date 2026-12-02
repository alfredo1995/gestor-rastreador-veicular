<?php

namespace Models;

use Core\Model;

class Tenant extends Model
{
    protected string $table = 'tenants';
    protected bool $multiTenant = false;
    protected array $fillable = [
        'empresa_nome', 'nome_fantasia', 'cnpj', 'email', 'telefone',
        'endereco', 'bairro', 'cidade', 'estado', 'cep', 'logo', 'plano',
        'site', 'dns_rastor', 'platform_plan_id', 'status', 'modo_operacao',
        'api_plataforma', 'api_url', 'api_porta', 'api_email', 'api_senha', 'api_token',
        'ultima_sync',
        'integ_whatsapp_url', 'integ_whatsapp_token', 'integ_whatsapp_session',
        'integ_billing_tipo', 'integ_billing_url', 'integ_billing_token',
        'integ_smtp_host', 'integ_smtp_porta', 'integ_smtp_usuario', 'integ_smtp_senha',
        'integ_smtp_criptografia', 'integ_smtp_remetente',
        'integ_sms_provedor', 'integ_sms_url', 'integ_sms_token', 'integ_sms_remetente',
        'portal_api_token',
    ];
}
