<?php

namespace Controllers;

use Core\Auth;
use Core\Database;
use Core\Request;
use Core\Response;
use Core\Router;
use Core\Validator;

class TenantSettingsController
{
    /**
     * GET /settings - Retorna todas configuracoes do tenant
     */
    public function index(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();

        $stmt = $db->prepare("SELECT * FROM tenant_settings WHERE tenant_id = ? LIMIT 1");
        $stmt->execute([$tenantId]);
        $settings = $stmt->fetch();

        if (!$settings) {
            // Cria settings padrao
            $db->prepare(
                "INSERT INTO tenant_settings (tenant_id, created_at, updated_at) VALUES (?, NOW(), NOW())"
            )->execute([$tenantId]);

            $stmt = $db->prepare("SELECT * FROM tenant_settings WHERE tenant_id = ? LIMIT 1");
            $stmt->execute([$tenantId]);
            $settings = $stmt->fetch();
        }

        Response::success($settings);
    }

    /**
     * PUT /settings - Atualiza configuracoes do tenant
     */
    public function update(Request $request, Router $router): void
    {
        $tenantId = Auth::tenantId();
        $db = Database::getInstance();

        $allowed = [
            'timezone', 'moeda', 'dias_bloqueio', 'dias_notificacao',
            'texto_contrato', 'texto_fatura', 'texto_fatura_atraso',
            'texto_bot_whatsapp', 'bot_whatsapp_ativo',
            'hora_inicio_disparo', 'hora_fim_disparo',
            'chave_pix', 'pix_tipo', 'pix_beneficiario',
            'juros_atraso', 'multa_atraso',
            // Minha Empresa
            'empresa_nome', 'empresa_nome_fantasia', 'empresa_cnpj',
            'empresa_ie', 'empresa_im',
            'empresa_cpf_responsavel', 'empresa_responsavel',
            'empresa_email', 'empresa_email_financeiro',
            'empresa_telefone', 'empresa_whatsapp',
            'empresa_site', 'empresa_logo_url',
            'empresa_cep', 'empresa_endereco', 'empresa_numero',
            'empresa_complemento', 'empresa_bairro',
            'empresa_cidade', 'empresa_uf', 'empresa_pais',
            // Rastreamento Web e Marketing
            'google_analytics_id', 'google_tag_manager_id',
            'facebook_pixel_id', 'link_afiliado', 'newsletter_ativo',
        ];

        $data = $request->only($allowed);

        if (empty($data)) {
            Response::error('Nenhum campo para atualizar.', 422);
        }

        // Garante que existe
        $stmt = $db->prepare("SELECT id FROM tenant_settings WHERE tenant_id = ?");
        $stmt->execute([$tenantId]);
        if (!$stmt->fetch()) {
            $db->prepare(
                "INSERT INTO tenant_settings (tenant_id, created_at, updated_at) VALUES (?, NOW(), NOW())"
            )->execute([$tenantId]);
        }

        $sets = [];
        $bindings = [];
        foreach ($data as $key => $value) {
            if (in_array($key, $allowed)) {
                $sets[] = "`{$key}` = ?";
                $bindings[] = $value;
            }
        }
        $sets[] = "updated_at = NOW()";
        $bindings[] = $tenantId;

        $sql = "UPDATE tenant_settings SET " . implode(', ', $sets) . " WHERE tenant_id = ?";
        $db->prepare($sql)->execute($bindings);

        // Retorna atualizado
        $stmt = $db->prepare("SELECT * FROM tenant_settings WHERE tenant_id = ? LIMIT 1");
        $stmt->execute([$tenantId]);

        Response::success($stmt->fetch(), 'Configuracoes atualizadas.');
    }
}
