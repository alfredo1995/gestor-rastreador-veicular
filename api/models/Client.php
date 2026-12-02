<?php

namespace Models;

use Core\Model;

class Client extends Model
{
    protected string $table = 'clients';
    protected bool $multiTenant = true;
    protected array $fillable = [
        'tenant_id', 'nome', 'nome_fantasia', 'cpf_cnpj', 'telefone', 'whatsapp', 'telefone_fixo',
        'contato_emergencia', 'telefone_emergencia',
        'email', 'email_secundario',
        'endereco', 'numero_endereco', 'complemento', 'bairro', 'cidade', 'estado', 'cep', 'pais',
        'referencia', 'foto', 'identidade', 'assinatura_digital', 'data_assinatura',
        'navegador_contrato', 'so_contrato', 'ip_contrato',
        'id_plataforma', 'id_gateway',
        'usuario_plataforma', 'tipo_cadastro',
        'forma_pagamento', 'periodicidade', 'valor_mensal', 'desconto',
        'quant_veiculos', 'vendedor_id', 'modelo_contrato', 'status',
    ];
}
