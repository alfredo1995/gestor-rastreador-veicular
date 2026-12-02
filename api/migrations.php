<?php
/**
 * RASTOR - Database Update Tool
 * Acesse: /api/migrations.php?token=<DB_UPDATE_TOKEN>
 *
 * Renomeado de db-update.php em v5.5.4 (ModSecurity OWASP CRS bloqueia
 * o nome anterior em hospedagens compartilhadas LiteSpeed/cPanel).
 *         ou via header X-DB-Token: <DB_UPDATE_TOKEN>
 *
 * Token vem do .env (DB_UPDATE_TOKEN). Sem token correto: 403.
 */

error_reporting(E_ALL);
ini_set('display_errors', 0); // nunca vazar stack trace
date_default_timezone_set('America/Sao_Paulo');

// Load .env (com auto-decrypt ENC:) via Core\Env
require __DIR__ . '/autoload.php';
\Core\Env::load(dirname(__DIR__) . '/.env');

// ── Guarda de acesso ────────────────────────────────────────
$expectedToken = getenv('DB_UPDATE_TOKEN') ?: '';
if ($expectedToken === '') {
    http_response_code(503);
    header('Content-Type: text/plain; charset=utf-8');
    echo "DB_UPDATE_TOKEN nao configurado no .env. Migrations bloqueadas.";
    exit;
}

$providedToken = $_GET['token']
    ?? $_SERVER['HTTP_X_DB_TOKEN']
    ?? '';

if (!is_string($providedToken) || !hash_equals($expectedToken, $providedToken)) {
    http_response_code(403);
    header('Content-Type: text/plain; charset=utf-8');
    echo "403 Forbidden";
    // log basico
    @file_put_contents(
        __DIR__ . '/storage/logs/db_update_blocked_' . date('Y-m-d') . '.log',
        sprintf("[%s] IP %s | UA %s | URI %s\n",
            date('Y-m-d H:i:s'),
            $_SERVER['REMOTE_ADDR'] ?? '?',
            substr($_SERVER['HTTP_USER_AGENT'] ?? '', 0, 200),
            substr($_SERVER['REQUEST_URI'] ?? '', 0, 300)
        ),
        FILE_APPEND | LOCK_EX
    );
    exit;
}

$dbConfig = require __DIR__ . '/config/database.php';

// ============================================================
// MIGRATIONS - Adicione novas migrations aqui
// Cada migration tem: nome unico, SQL array
// ============================================================
$migrations = [

    // v3.0.0 - Schema base (ja aplicado via import)
    'v3_0_0_super_admin' => [
        "ALTER TABLE `users` MODIFY COLUMN `perfil` ENUM('super_admin','admin','financeiro','supervisor','vendedor','instalador','suporte') NOT NULL DEFAULT 'admin'",
        "ALTER TABLE `users` MODIFY COLUMN `tenant_id` bigint unsigned DEFAULT NULL",
    ],

    // v3.1.0 - Planos da Plataforma
    'v3_1_0_platform_plans' => [
        "CREATE TABLE IF NOT EXISTS `platform_plans` (
            `id` bigint unsigned NOT NULL AUTO_INCREMENT,
            `plataforma` enum('trackmax','traccar') NOT NULL,
            `nome` varchar(255) NOT NULL,
            `max_veiculos` int NOT NULL,
            `valor` decimal(10,2) NOT NULL,
            `valor_por_veiculo` decimal(10,2) NOT NULL DEFAULT 0.00,
            `status` enum('ativo','inativo') NOT NULL DEFAULT 'ativo',
            `created_at` timestamp NULL DEFAULT NULL,
            `updated_at` timestamp NULL DEFAULT NULL,
            PRIMARY KEY (`id`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
    ],

    'v3_1_0_tenants_plan_id' => [
        "SET @col_exists = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tenants' AND COLUMN_NAME = 'platform_plan_id');
         SET @sql = IF(@col_exists = 0, 'ALTER TABLE `tenants` ADD COLUMN `platform_plan_id` bigint unsigned DEFAULT NULL AFTER `plano`', 'SELECT 1');
         PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt",
    ],

    'v3_1_0_seed_plans_trackmax' => [
        "INSERT INTO `platform_plans` (`plataforma`, `nome`, `max_veiculos`, `valor`, `valor_por_veiculo`, `status`, `created_at`, `updated_at`)
         SELECT 'trackmax', 'Plano 50 Placas', 50, 100.00, 2.00, 'ativo', NOW(), NOW()
         FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `platform_plans` WHERE `plataforma`='trackmax' AND `max_veiculos`=50)",
        "INSERT INTO `platform_plans` (`plataforma`, `nome`, `max_veiculos`, `valor`, `valor_por_veiculo`, `status`, `created_at`, `updated_at`)
         SELECT 'trackmax', 'Plano 100 Placas', 100, 189.00, 1.89, 'ativo', NOW(), NOW()
         FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `platform_plans` WHERE `plataforma`='trackmax' AND `max_veiculos`=100)",
        "INSERT INTO `platform_plans` (`plataforma`, `nome`, `max_veiculos`, `valor`, `valor_por_veiculo`, `status`, `created_at`, `updated_at`)
         SELECT 'trackmax', 'Plano 200 Placas', 200, 349.00, 1.74, 'ativo', NOW(), NOW()
         FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `platform_plans` WHERE `plataforma`='trackmax' AND `max_veiculos`=200)",
        "INSERT INTO `platform_plans` (`plataforma`, `nome`, `max_veiculos`, `valor`, `valor_por_veiculo`, `status`, `created_at`, `updated_at`)
         SELECT 'trackmax', 'Plano 500 Placas', 500, 599.00, 1.19, 'ativo', NOW(), NOW()
         FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `platform_plans` WHERE `plataforma`='trackmax' AND `max_veiculos`=500)",
        "INSERT INTO `platform_plans` (`plataforma`, `nome`, `max_veiculos`, `valor`, `valor_por_veiculo`, `status`, `created_at`, `updated_at`)
         SELECT 'trackmax', 'Plano 1000 Placas', 1000, 899.00, 0.89, 'ativo', NOW(), NOW()
         FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `platform_plans` WHERE `plataforma`='trackmax' AND `max_veiculos`=1000)",
        "INSERT INTO `platform_plans` (`plataforma`, `nome`, `max_veiculos`, `valor`, `valor_por_veiculo`, `status`, `created_at`, `updated_at`)
         SELECT 'trackmax', 'Plano 2000 Placas', 2000, 999.00, 0.49, 'ativo', NOW(), NOW()
         FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `platform_plans` WHERE `plataforma`='trackmax' AND `max_veiculos`=2000)",
    ],

    'v3_1_0_seed_plans_traccar' => [
        "INSERT INTO `platform_plans` (`plataforma`, `nome`, `max_veiculos`, `valor`, `valor_por_veiculo`, `status`, `created_at`, `updated_at`)
         SELECT 'traccar', 'Plano 50 Placas', 50, 120.00, 2.40, 'ativo', NOW(), NOW()
         FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `platform_plans` WHERE `plataforma`='traccar' AND `max_veiculos`=50)",
        "INSERT INTO `platform_plans` (`plataforma`, `nome`, `max_veiculos`, `valor`, `valor_por_veiculo`, `status`, `created_at`, `updated_at`)
         SELECT 'traccar', 'Plano 100 Placas', 100, 226.80, 2.27, 'ativo', NOW(), NOW()
         FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `platform_plans` WHERE `plataforma`='traccar' AND `max_veiculos`=100)",
        "INSERT INTO `platform_plans` (`plataforma`, `nome`, `max_veiculos`, `valor`, `valor_por_veiculo`, `status`, `created_at`, `updated_at`)
         SELECT 'traccar', 'Plano 200 Placas', 200, 418.80, 2.09, 'ativo', NOW(), NOW()
         FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `platform_plans` WHERE `plataforma`='traccar' AND `max_veiculos`=200)",
        "INSERT INTO `platform_plans` (`plataforma`, `nome`, `max_veiculos`, `valor`, `valor_por_veiculo`, `status`, `created_at`, `updated_at`)
         SELECT 'traccar', 'Plano 500 Placas', 500, 718.80, 1.44, 'ativo', NOW(), NOW()
         FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `platform_plans` WHERE `plataforma`='traccar' AND `max_veiculos`=500)",
        "INSERT INTO `platform_plans` (`plataforma`, `nome`, `max_veiculos`, `valor`, `valor_por_veiculo`, `status`, `created_at`, `updated_at`)
         SELECT 'traccar', 'Plano 1000 Placas', 1000, 1078.80, 1.08, 'ativo', NOW(), NOW()
         FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `platform_plans` WHERE `plataforma`='traccar' AND `max_veiculos`=1000)",
        "INSERT INTO `platform_plans` (`plataforma`, `nome`, `max_veiculos`, `valor`, `valor_por_veiculo`, `status`, `created_at`, `updated_at`)
         SELECT 'traccar', 'Plano 2000 Placas', 2000, 1198.80, 0.60, 'ativo', NOW(), NOW()
         FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `platform_plans` WHERE `plataforma`='traccar' AND `max_veiculos`=2000)",
    ],

    // v4.0.0 - Installation Points
    'v4_0_0_installation_points' => [
        "CREATE TABLE IF NOT EXISTS `installation_points` (
            `id` bigint unsigned NOT NULL AUTO_INCREMENT,
            `tenant_id` bigint unsigned NOT NULL,
            `nome` varchar(255) NOT NULL,
            `responsavel` varchar(255) DEFAULT NULL,
            `endereco` varchar(255) DEFAULT NULL,
            `cidade` varchar(255) DEFAULT NULL,
            `estado` varchar(2) DEFAULT NULL,
            `telefone` varchar(20) DEFAULT NULL,
            `valor_por_instalacao` decimal(10,2) DEFAULT NULL,
            `status` enum('ativo','inativo') NOT NULL DEFAULT 'ativo',
            `created_at` timestamp NULL DEFAULT NULL,
            `updated_at` timestamp NULL DEFAULT NULL,
            PRIMARY KEY (`id`),
            KEY `ip_tenant_id_idx` (`tenant_id`),
            CONSTRAINT `ip_tenant_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
    ],

    // v4.3.0 - Geofences
    'v4_3_0_geofences' => [
        "CREATE TABLE IF NOT EXISTS `geofences` (
            `id` bigint unsigned NOT NULL AUTO_INCREMENT,
            `tenant_id` bigint unsigned NOT NULL,
            `nome` varchar(255) NOT NULL,
            `tipo` enum('circle','polygon','corridor') NOT NULL DEFAULT 'circle',
            `coordenadas` longtext DEFAULT NULL,
            `raio` int DEFAULT NULL,
            `cor` varchar(7) NOT NULL DEFAULT '#FF0000',
            `alerta_entrada` tinyint(1) NOT NULL DEFAULT 1,
            `alerta_saida` tinyint(1) NOT NULL DEFAULT 1,
            `velocidade_max` int DEFAULT NULL,
            `status` enum('ativo','inativo') NOT NULL DEFAULT 'ativo',
            `created_at` timestamp NULL DEFAULT NULL,
            `updated_at` timestamp NULL DEFAULT NULL,
            PRIMARY KEY (`id`),
            KEY `geofences_tenant_id_idx` (`tenant_id`),
            CONSTRAINT `geofences_tenant_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
    ],

    'v4_3_0_geofence_vehicles' => [
        "CREATE TABLE IF NOT EXISTS `geofence_vehicles` (
            `id` bigint unsigned NOT NULL AUTO_INCREMENT,
            `geofence_id` bigint unsigned NOT NULL,
            `vehicle_id` bigint unsigned NOT NULL,
            `created_at` timestamp NULL DEFAULT NULL,
            PRIMARY KEY (`id`),
            UNIQUE KEY `geofence_vehicle_unique` (`geofence_id`, `vehicle_id`),
            CONSTRAINT `gv_geofence_fk` FOREIGN KEY (`geofence_id`) REFERENCES `geofences` (`id`) ON DELETE CASCADE,
            CONSTRAINT `gv_vehicle_fk` FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles` (`id`) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
    ],

    // v4.3.0 - Contracts (assinatura digital)
    'v4_3_0_contracts' => [
        "CREATE TABLE IF NOT EXISTS `contracts` (
            `id` bigint unsigned NOT NULL AUTO_INCREMENT,
            `tenant_id` bigint unsigned NOT NULL,
            `template_id` bigint unsigned DEFAULT NULL,
            `client_id` bigint unsigned NOT NULL,
            `conteudo` longtext NOT NULL,
            `token` varchar(64) NOT NULL,
            `status` enum('pendente','assinado','expirado','cancelado') NOT NULL DEFAULT 'pendente',
            `assinado_em` timestamp NULL DEFAULT NULL,
            `assinatura_ip` varchar(45) DEFAULT NULL,
            `assinatura_nome` varchar(255) DEFAULT NULL,
            `assinatura_cpf` varchar(20) DEFAULT NULL,
            `expires_at` timestamp NULL DEFAULT NULL,
            `created_at` timestamp NULL DEFAULT NULL,
            `updated_at` timestamp NULL DEFAULT NULL,
            PRIMARY KEY (`id`),
            UNIQUE KEY `contracts_token_unique` (`token`),
            KEY `contracts_tenant_id_idx` (`tenant_id`),
            KEY `contracts_client_id_idx` (`client_id`),
            CONSTRAINT `contracts_tenant_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
            CONSTRAINT `contracts_client_fk` FOREIGN KEY (`client_id`) REFERENCES `clients` (`id`) ON DELETE CASCADE,
            CONSTRAINT `contracts_template_fk` FOREIGN KEY (`template_id`) REFERENCES `contract_templates` (`id`) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
    ],

    // v4.3.0 - Position History (rota/playback)
    'v4_3_0_position_history' => [
        "CREATE TABLE IF NOT EXISTS `position_history` (
            `id` bigint unsigned NOT NULL AUTO_INCREMENT,
            `tenant_id` bigint unsigned NOT NULL,
            `vehicle_id` bigint unsigned NOT NULL,
            `latitude` decimal(10,7) NOT NULL,
            `longitude` decimal(10,7) NOT NULL,
            `velocidade` int DEFAULT 0,
            `ignicao` tinyint(1) DEFAULT NULL,
            `curso` int DEFAULT NULL,
            `altitude` int DEFAULT NULL,
            `endereco` varchar(255) DEFAULT NULL,
            `data_hora` timestamp NOT NULL,
            PRIMARY KEY (`id`),
            KEY `ph_tenant_vehicle_idx` (`tenant_id`, `vehicle_id`, `data_hora`),
            KEY `ph_data_hora_idx` (`data_hora`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
    ],

    // v4.4.0 - Modo operacao tenant (manual/api) + conexao plataforma
    'v4_4_0_tenant_modo_operacao' => [
        "ALTER TABLE `tenants` ADD COLUMN IF NOT EXISTS `modo_operacao` ENUM('manual','api') NOT NULL DEFAULT 'manual' AFTER `status`",
        "ALTER TABLE `tenants` ADD COLUMN IF NOT EXISTS `api_plataforma` ENUM('trackmax','traccar_v5','traccar_v6') DEFAULT NULL AFTER `modo_operacao`",
        "ALTER TABLE `tenants` ADD COLUMN IF NOT EXISTS `api_url` VARCHAR(255) DEFAULT NULL AFTER `api_plataforma`",
        "ALTER TABLE `tenants` ADD COLUMN IF NOT EXISTS `api_porta` VARCHAR(10) DEFAULT NULL AFTER `api_url`",
        "ALTER TABLE `tenants` ADD COLUMN IF NOT EXISTS `api_email` VARCHAR(255) DEFAULT NULL AFTER `api_porta`",
        "ALTER TABLE `tenants` ADD COLUMN IF NOT EXISTS `api_senha` VARCHAR(255) DEFAULT NULL AFTER `api_email`",
        "ALTER TABLE `tenants` ADD COLUMN IF NOT EXISTS `api_token` VARCHAR(255) DEFAULT NULL AFTER `api_senha`",
        "ALTER TABLE `tenants` ADD COLUMN IF NOT EXISTS `ultima_sync` TIMESTAMP NULL DEFAULT NULL AFTER `api_token`",
        // id_externo em clients para sync com groups da plataforma
        "ALTER TABLE `clients` ADD COLUMN IF NOT EXISTS `id_externo` INT DEFAULT NULL AFTER `tenant_id`",
        "ALTER TABLE `clients` ADD INDEX IF NOT EXISTS `clients_id_externo_idx` (`tenant_id`, `id_externo`)",
    ],

    // v4.5.0 - Cache de consulta de placas + campos extras em vehicles
    'v4_5_0_plate_cache' => [
        "CREATE TABLE IF NOT EXISTS `plate_cache` (
            `id` bigint unsigned NOT NULL AUTO_INCREMENT,
            `placa` varchar(10) NOT NULL,
            `response_json` longtext NOT NULL,
            `created_at` timestamp NULL DEFAULT NULL,
            PRIMARY KEY (`id`),
            UNIQUE KEY `plate_cache_placa_unique` (`placa`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
        "ALTER TABLE `vehicles` ADD COLUMN IF NOT EXISTS `tipo_veiculo` VARCHAR(50) DEFAULT NULL AFTER `tipo`",
        "ALTER TABLE `vehicles` ADD COLUMN IF NOT EXISTS `combustivel` VARCHAR(50) DEFAULT NULL AFTER `tipo_veiculo`",
        "ALTER TABLE `vehicles` ADD COLUMN IF NOT EXISTS `ano_fabricacao` VARCHAR(4) DEFAULT NULL AFTER `ano`",
        "ALTER TABLE `vehicles` ADD COLUMN IF NOT EXISTS `ano_modelo` VARCHAR(4) DEFAULT NULL AFTER `ano_fabricacao`",
        "ALTER TABLE `vehicles` ADD COLUMN IF NOT EXISTS `municipio` VARCHAR(100) DEFAULT NULL AFTER `cor`",
        "ALTER TABLE `vehicles` ADD COLUMN IF NOT EXISTS `uf` VARCHAR(2) DEFAULT NULL AFTER `municipio`",
        "ALTER TABLE `vehicles` MODIFY COLUMN `tipo` VARCHAR(50) DEFAULT 'carro'",
        "ALTER TABLE `vehicles` MODIFY COLUMN `client_id` bigint unsigned DEFAULT NULL",
        "ALTER TABLE `vehicles` MODIFY COLUMN `placa` VARCHAR(10) DEFAULT NULL",
    ],

    // v4.6.0 - Drop FK client_id em vehicles (permite NULL)
    'v4_6_0_vehicles_drop_fk_client' => [
        "SET @fk_exists = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'vehicles' AND CONSTRAINT_NAME = 'vehicles_client_id_foreign' AND CONSTRAINT_TYPE = 'FOREIGN KEY');
         SET @sql = IF(@fk_exists > 0, 'ALTER TABLE `vehicles` DROP FOREIGN KEY `vehicles_client_id_foreign`', 'SELECT 1');
         PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt",
    ],

    // v4.3.1 - Fix user seeding (super_admin + admin tenant)
    'v4_3_1_fix_users_seed_v3' => [
        // Garante tenant demo existe
        "INSERT INTO `tenants` (`id`, `empresa_nome`, `cnpj`, `email`, `telefone`, `status`, `created_at`, `updated_at`)
         SELECT 1, 'RASTOR Demo', '00.000.000/0001-00', 'contato@rastor.com.br', '(11) 99999-0000', 'ativo', NOW(), NOW()
         FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `tenants` WHERE `id` = 1)",
        // Remove usuarios antigos para recriar corretamente
        "DELETE FROM `users` WHERE `email` IN ('super@rastor.com.br', 'admin@rastor.com.br')",
        // Super admin (tenant_id=NULL)
        "INSERT INTO `users` (`nome`, `email`, `senha`, `perfil`, `tenant_id`, `status`, `created_at`, `updated_at`)
         VALUES ('Super Admin', 'super@rastor.com.br', '" . password_hash('Super@2025', PASSWORD_BCRYPT, ['cost' => 12]) . "', 'super_admin', NULL, 'ativo', NOW(), NOW())",
        // Admin tenant demo (tenant_id=1)
        "INSERT INTO `users` (`nome`, `email`, `senha`, `perfil`, `tenant_id`, `status`, `created_at`, `updated_at`)
         VALUES ('Admin Demo', 'admin@rastor.com.br', '" . password_hash('Admin@2025', PASSWORD_BCRYPT, ['cost' => 12]) . "', 'admin', 1, 'ativo', NOW(), NOW())",
    ],

    // v4.8.0 - Novos campos chips e devices (fix: coluna telefone, nao numero)
    'v4_8_0_chips_devices_fields_v2' => [
        // Chips: adicionar numero (alias de telefone), linha, e novos campos
        "ALTER TABLE `chips` ADD COLUMN IF NOT EXISTS `numero` VARCHAR(20) DEFAULT NULL AFTER `telefone`",
        "ALTER TABLE `chips` ADD COLUMN IF NOT EXISTS `linha` VARCHAR(20) DEFAULT NULL AFTER `numero`",
        "ALTER TABLE `chips` ADD COLUMN IF NOT EXISTS `multioperadora` TINYINT(1) DEFAULT 0 AFTER `operadora`",
        "ALTER TABLE `chips` ADD COLUMN IF NOT EXISTS `fornecedor` VARCHAR(100) DEFAULT NULL AFTER `multioperadora`",
        "ALTER TABLE `chips` ADD COLUMN IF NOT EXISTS `valor` DECIMAL(10,2) DEFAULT NULL AFTER `fornecedor`",
        "ALTER TABLE `chips` ADD COLUMN IF NOT EXISTS `pacote_dados` VARCHAR(50) DEFAULT NULL AFTER `valor`",
        // Copiar telefone -> numero para dados existentes
        "UPDATE `chips` SET `numero` = `telefone` WHERE `numero` IS NULL AND `telefone` IS NOT NULL",
        // Devices: novos campos
        "ALTER TABLE `devices` ADD COLUMN IF NOT EXISTS `identificador` VARCHAR(50) DEFAULT NULL AFTER `imei`",
        "ALTER TABLE `devices` ADD COLUMN IF NOT EXISTS `tecnologia` VARCHAR(50) DEFAULT NULL AFTER `modelo`",
        "ALTER TABLE `devices` ADD COLUMN IF NOT EXISTS `comodato` TINYINT(1) DEFAULT 0 AFTER `tecnologia`",
        "ALTER TABLE `devices` ADD COLUMN IF NOT EXISTS `com_chip` TINYINT(1) DEFAULT 0 AFTER `status`",
        "ALTER TABLE `devices` ADD COLUMN IF NOT EXISTS `contingencia` VARCHAR(100) DEFAULT NULL AFTER `com_chip`",
        // Devices: ajustar status para os novos valores
        "ALTER TABLE `devices` MODIFY COLUMN `status` VARCHAR(30) DEFAULT 'estoque'",
    ],

    // v4.9.0 - Novos campos clientes + remover numero chips
    'v4_9_0_clients_fields' => [
        // Clients: novos campos
        "ALTER TABLE `clients` ADD COLUMN IF NOT EXISTS `whatsapp` VARCHAR(20) DEFAULT NULL AFTER `telefone`",
        "ALTER TABLE `clients` ADD COLUMN IF NOT EXISTS `telefone_fixo` VARCHAR(20) DEFAULT NULL AFTER `whatsapp`",
        "ALTER TABLE `clients` ADD COLUMN IF NOT EXISTS `contato_emergencia` VARCHAR(100) DEFAULT NULL AFTER `telefone_fixo`",
        "ALTER TABLE `clients` ADD COLUMN IF NOT EXISTS `telefone_emergencia` VARCHAR(20) DEFAULT NULL AFTER `contato_emergencia`",
        "ALTER TABLE `clients` ADD COLUMN IF NOT EXISTS `email_secundario` VARCHAR(255) DEFAULT NULL AFTER `email`",
        "ALTER TABLE `clients` ADD COLUMN IF NOT EXISTS `pais` VARCHAR(50) DEFAULT 'Brasil' AFTER `cep`",
        "ALTER TABLE `clients` ADD COLUMN IF NOT EXISTS `complemento` VARCHAR(100) DEFAULT NULL AFTER `endereco`",
        "ALTER TABLE `clients` ADD COLUMN IF NOT EXISTS `numero_endereco` VARCHAR(20) DEFAULT NULL AFTER `endereco`",
    ],

    // v4.9.1 - Nome fantasia para clientes PJ
    'v4_9_1_clients_nome_fantasia' => [
        "ALTER TABLE `clients` ADD COLUMN IF NOT EXISTS `nome_fantasia` VARCHAR(255) DEFAULT NULL AFTER `nome`",
    ],

    // v4.9.2 - Novos campos em planos
    'v4_9_2_plans_fields' => [
        "ALTER TABLE `plans` ADD COLUMN IF NOT EXISTS `periodicidade` VARCHAR(20) DEFAULT 'mensal' AFTER `valor`",
        "ALTER TABLE `plans` ADD COLUMN IF NOT EXISTS `tempo_contrato` INT DEFAULT NULL AFTER `periodicidade`",
        "ALTER TABLE `plans` ADD COLUMN IF NOT EXISTS `modelo_contrato_id` BIGINT UNSIGNED DEFAULT NULL AFTER `tempo_contrato`",
        "ALTER TABLE `plans` ADD COLUMN IF NOT EXISTS `carencia_dias` INT DEFAULT 0 AFTER `modelo_contrato_id`",
        "ALTER TABLE `plans` ADD COLUMN IF NOT EXISTS `promocional` TINYINT(1) DEFAULT 0 AFTER `carencia_dias`",
    ],

    // v5.1.0 - Site, DNS e Integrações no cadastro de tenants
    'v5_1_0_tenants_site_dns' => [
        "ALTER TABLE `tenants` ADD COLUMN IF NOT EXISTS `site` VARCHAR(255) DEFAULT NULL AFTER `cep`",
        "ALTER TABLE `tenants` ADD COLUMN IF NOT EXISTS `dns_rastor` VARCHAR(255) DEFAULT NULL AFTER `site`",
    ],

    'v5_1_1_tenants_integracoes' => [
        "ALTER TABLE `tenants` ADD COLUMN IF NOT EXISTS `integ_whatsapp_url` VARCHAR(255) DEFAULT NULL AFTER `ultima_sync`",
        "ALTER TABLE `tenants` ADD COLUMN IF NOT EXISTS `integ_whatsapp_token` VARCHAR(255) DEFAULT NULL AFTER `integ_whatsapp_url`",
        "ALTER TABLE `tenants` ADD COLUMN IF NOT EXISTS `integ_whatsapp_session` VARCHAR(100) DEFAULT NULL AFTER `integ_whatsapp_token`",
        "ALTER TABLE `tenants` ADD COLUMN IF NOT EXISTS `integ_billing_tipo` VARCHAR(30) DEFAULT NULL AFTER `integ_whatsapp_session`",
        "ALTER TABLE `tenants` ADD COLUMN IF NOT EXISTS `integ_billing_url` VARCHAR(255) DEFAULT NULL AFTER `integ_billing_tipo`",
        "ALTER TABLE `tenants` ADD COLUMN IF NOT EXISTS `integ_billing_token` VARCHAR(255) DEFAULT NULL AFTER `integ_billing_url`",
    ],

    // v5.1.2 - SMTP e SMS no cadastro de tenants
    'v5_1_2_tenants_smtp_sms' => [
        // SMTP
        "ALTER TABLE `tenants` ADD COLUMN IF NOT EXISTS `integ_smtp_host` VARCHAR(255) DEFAULT NULL AFTER `integ_billing_token`",
        "ALTER TABLE `tenants` ADD COLUMN IF NOT EXISTS `integ_smtp_porta` VARCHAR(10) DEFAULT NULL AFTER `integ_smtp_host`",
        "ALTER TABLE `tenants` ADD COLUMN IF NOT EXISTS `integ_smtp_usuario` VARCHAR(255) DEFAULT NULL AFTER `integ_smtp_porta`",
        "ALTER TABLE `tenants` ADD COLUMN IF NOT EXISTS `integ_smtp_senha` VARCHAR(255) DEFAULT NULL AFTER `integ_smtp_usuario`",
        "ALTER TABLE `tenants` ADD COLUMN IF NOT EXISTS `integ_smtp_criptografia` VARCHAR(10) DEFAULT NULL AFTER `integ_smtp_senha`",
        "ALTER TABLE `tenants` ADD COLUMN IF NOT EXISTS `integ_smtp_remetente` VARCHAR(255) DEFAULT NULL AFTER `integ_smtp_criptografia`",
        // SMS
        "ALTER TABLE `tenants` ADD COLUMN IF NOT EXISTS `integ_sms_provedor` VARCHAR(30) DEFAULT NULL AFTER `integ_smtp_remetente`",
        "ALTER TABLE `tenants` ADD COLUMN IF NOT EXISTS `integ_sms_url` VARCHAR(255) DEFAULT NULL AFTER `integ_sms_provedor`",
        "ALTER TABLE `tenants` ADD COLUMN IF NOT EXISTS `integ_sms_token` VARCHAR(255) DEFAULT NULL AFTER `integ_sms_url`",
        "ALTER TABLE `tenants` ADD COLUMN IF NOT EXISTS `integ_sms_remetente` VARCHAR(50) DEFAULT NULL AFTER `integ_sms_token`",
    ],

    // v5.1.0 - Minha Empresa + Rastreamento Web/Marketing em tenant_settings
    'v5_1_0_tenant_settings_empresa' => [
        // Identificação
        "ALTER TABLE `tenant_settings` ADD COLUMN IF NOT EXISTS `empresa_nome` VARCHAR(255) DEFAULT NULL AFTER `multa_atraso`",
        "ALTER TABLE `tenant_settings` ADD COLUMN IF NOT EXISTS `empresa_nome_fantasia` VARCHAR(255) DEFAULT NULL AFTER `empresa_nome`",
        "ALTER TABLE `tenant_settings` ADD COLUMN IF NOT EXISTS `empresa_cnpj` VARCHAR(20) DEFAULT NULL AFTER `empresa_nome_fantasia`",
        "ALTER TABLE `tenant_settings` ADD COLUMN IF NOT EXISTS `empresa_ie` VARCHAR(30) DEFAULT NULL AFTER `empresa_cnpj`",
        "ALTER TABLE `tenant_settings` ADD COLUMN IF NOT EXISTS `empresa_im` VARCHAR(30) DEFAULT NULL AFTER `empresa_ie`",
        "ALTER TABLE `tenant_settings` ADD COLUMN IF NOT EXISTS `empresa_cpf_responsavel` VARCHAR(14) DEFAULT NULL AFTER `empresa_im`",
        "ALTER TABLE `tenant_settings` ADD COLUMN IF NOT EXISTS `empresa_responsavel` VARCHAR(255) DEFAULT NULL AFTER `empresa_cpf_responsavel`",
        // Contato
        "ALTER TABLE `tenant_settings` ADD COLUMN IF NOT EXISTS `empresa_email` VARCHAR(255) DEFAULT NULL AFTER `empresa_responsavel`",
        "ALTER TABLE `tenant_settings` ADD COLUMN IF NOT EXISTS `empresa_email_financeiro` VARCHAR(255) DEFAULT NULL AFTER `empresa_email`",
        "ALTER TABLE `tenant_settings` ADD COLUMN IF NOT EXISTS `empresa_telefone` VARCHAR(20) DEFAULT NULL AFTER `empresa_email_financeiro`",
        "ALTER TABLE `tenant_settings` ADD COLUMN IF NOT EXISTS `empresa_whatsapp` VARCHAR(20) DEFAULT NULL AFTER `empresa_telefone`",
        "ALTER TABLE `tenant_settings` ADD COLUMN IF NOT EXISTS `empresa_site` VARCHAR(255) DEFAULT NULL AFTER `empresa_whatsapp`",
        "ALTER TABLE `tenant_settings` ADD COLUMN IF NOT EXISTS `empresa_logo_url` VARCHAR(500) DEFAULT NULL AFTER `empresa_site`",
        // Endereço
        "ALTER TABLE `tenant_settings` ADD COLUMN IF NOT EXISTS `empresa_cep` VARCHAR(10) DEFAULT NULL AFTER `empresa_logo_url`",
        "ALTER TABLE `tenant_settings` ADD COLUMN IF NOT EXISTS `empresa_endereco` VARCHAR(255) DEFAULT NULL AFTER `empresa_cep`",
        "ALTER TABLE `tenant_settings` ADD COLUMN IF NOT EXISTS `empresa_numero` VARCHAR(20) DEFAULT NULL AFTER `empresa_endereco`",
        "ALTER TABLE `tenant_settings` ADD COLUMN IF NOT EXISTS `empresa_complemento` VARCHAR(100) DEFAULT NULL AFTER `empresa_numero`",
        "ALTER TABLE `tenant_settings` ADD COLUMN IF NOT EXISTS `empresa_bairro` VARCHAR(100) DEFAULT NULL AFTER `empresa_complemento`",
        "ALTER TABLE `tenant_settings` ADD COLUMN IF NOT EXISTS `empresa_cidade` VARCHAR(100) DEFAULT NULL AFTER `empresa_bairro`",
        "ALTER TABLE `tenant_settings` ADD COLUMN IF NOT EXISTS `empresa_uf` VARCHAR(2) DEFAULT NULL AFTER `empresa_cidade`",
        "ALTER TABLE `tenant_settings` ADD COLUMN IF NOT EXISTS `empresa_pais` VARCHAR(50) DEFAULT 'Brasil' AFTER `empresa_uf`",
        // PIX extras
        "ALTER TABLE `tenant_settings` ADD COLUMN IF NOT EXISTS `pix_tipo` VARCHAR(20) DEFAULT NULL AFTER `chave_pix`",
        "ALTER TABLE `tenant_settings` ADD COLUMN IF NOT EXISTS `pix_beneficiario` VARCHAR(255) DEFAULT NULL AFTER `pix_tipo`",
        // Rastreamento Web e Marketing
        "ALTER TABLE `tenant_settings` ADD COLUMN IF NOT EXISTS `google_analytics_id` VARCHAR(50) DEFAULT NULL AFTER `empresa_pais`",
        "ALTER TABLE `tenant_settings` ADD COLUMN IF NOT EXISTS `google_tag_manager_id` VARCHAR(50) DEFAULT NULL AFTER `google_analytics_id`",
        "ALTER TABLE `tenant_settings` ADD COLUMN IF NOT EXISTS `facebook_pixel_id` VARCHAR(50) DEFAULT NULL AFTER `google_tag_manager_id`",
        "ALTER TABLE `tenant_settings` ADD COLUMN IF NOT EXISTS `link_afiliado` VARCHAR(500) DEFAULT NULL AFTER `facebook_pixel_id`",
        "ALTER TABLE `tenant_settings` ADD COLUMN IF NOT EXISTS `newsletter_ativo` TINYINT(1) DEFAULT 0 AFTER `link_afiliado`",
    ],

    // v5.2.0 - Portal do Cliente (API app rastreamento)
    'v5_2_0_portal_api_token' => [
        "ALTER TABLE `tenants` ADD COLUMN IF NOT EXISTS `portal_api_token` VARCHAR(64) DEFAULT NULL AFTER `integ_sms_remetente`",
        "ALTER TABLE `tenants` ADD UNIQUE INDEX IF NOT EXISTS `tenants_portal_api_token_unique` (`portal_api_token`)",
    ],

    // v5.3.0 - Campos usuario_plataforma e tipo_cadastro em clients + motivo_tipo em historico
    'v5_3_0_clients_usuario_plataforma' => [
        "ALTER TABLE `clients` ADD COLUMN IF NOT EXISTS `usuario_plataforma` VARCHAR(100) DEFAULT NULL AFTER `pais`",
        "ALTER TABLE `clients` ADD COLUMN IF NOT EXISTS `tipo_cadastro` ENUM('completo','ficticio') NOT NULL DEFAULT 'completo' AFTER `status`",
        // Add motivo_tipo to client_status_history for structured reasons
        "ALTER TABLE `client_status_history` ADD COLUMN IF NOT EXISTS `motivo_tipo` VARCHAR(50) DEFAULT NULL AFTER `motivo`",
    ],

    // v5.3.1 - Adiciona 'inativo' ao ENUM status de clients (faltava no schema original)
    'v5_3_1_clients_status_inativo' => [
        "ALTER TABLE `clients` MODIFY COLUMN `status` ENUM('ativo','inativo','suspenso','cancelado','inadimplente') NOT NULL DEFAULT 'ativo'",
    ],

    // v5.4.0 - Cadastros de Rastreadores (Fornecedores, APN, Operadoras, Pacotes MB, Tecnologias)
    'v5_4_0_rastreadores_cadastros' => [
        // Fornecedores de rastreadores
        "CREATE TABLE IF NOT EXISTS `fornecedores` (
            `id` bigint unsigned NOT NULL AUTO_INCREMENT,
            `tenant_id` bigint unsigned NOT NULL,
            `nome` varchar(100) NOT NULL,
            `cnpj` varchar(20) DEFAULT NULL,
            `contato` varchar(100) DEFAULT NULL,
            `telefone` varchar(20) DEFAULT NULL,
            `email` varchar(255) DEFAULT NULL,
            `site` varchar(255) DEFAULT NULL,
            `observacao` text DEFAULT NULL,
            `status` enum('ativo','inativo') NOT NULL DEFAULT 'ativo',
            `created_at` timestamp NULL DEFAULT NULL,
            `updated_at` timestamp NULL DEFAULT NULL,
            PRIMARY KEY (`id`),
            KEY `fornecedores_tenant_idx` (`tenant_id`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",

        // APNs (Access Point Name)
        "CREATE TABLE IF NOT EXISTS `apns` (
            `id` bigint unsigned NOT NULL AUTO_INCREMENT,
            `tenant_id` bigint unsigned NOT NULL,
            `nome` varchar(100) NOT NULL,
            `apn` varchar(100) NOT NULL,
            `usuario` varchar(100) DEFAULT NULL,
            `senha` varchar(100) DEFAULT NULL,
            `operadora_id` bigint unsigned DEFAULT NULL,
            `observacao` text DEFAULT NULL,
            `status` enum('ativo','inativo') NOT NULL DEFAULT 'ativo',
            `created_at` timestamp NULL DEFAULT NULL,
            `updated_at` timestamp NULL DEFAULT NULL,
            PRIMARY KEY (`id`),
            KEY `apns_tenant_idx` (`tenant_id`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",

        // Operadoras de telefonia
        "CREATE TABLE IF NOT EXISTS `operadoras` (
            `id` bigint unsigned NOT NULL AUTO_INCREMENT,
            `tenant_id` bigint unsigned NOT NULL,
            `nome` varchar(100) NOT NULL,
            `tipo` enum('movel','fixa','mvno') NOT NULL DEFAULT 'movel',
            `contato` varchar(100) DEFAULT NULL,
            `telefone` varchar(20) DEFAULT NULL,
            `site` varchar(255) DEFAULT NULL,
            `observacao` text DEFAULT NULL,
            `status` enum('ativo','inativo') NOT NULL DEFAULT 'ativo',
            `created_at` timestamp NULL DEFAULT NULL,
            `updated_at` timestamp NULL DEFAULT NULL,
            PRIMARY KEY (`id`),
            KEY `operadoras_tenant_idx` (`tenant_id`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",

        // Pacotes de dados MB
        "CREATE TABLE IF NOT EXISTS `pacotes_mb` (
            `id` bigint unsigned NOT NULL AUTO_INCREMENT,
            `tenant_id` bigint unsigned NOT NULL,
            `nome` varchar(100) NOT NULL,
            `operadora_id` bigint unsigned DEFAULT NULL,
            `franquia_mb` int DEFAULT NULL,
            `valor` decimal(10,2) DEFAULT NULL,
            `periodicidade` enum('mensal','trimestral','semestral','anual') NOT NULL DEFAULT 'mensal',
            `observacao` text DEFAULT NULL,
            `status` enum('ativo','inativo') NOT NULL DEFAULT 'ativo',
            `created_at` timestamp NULL DEFAULT NULL,
            `updated_at` timestamp NULL DEFAULT NULL,
            PRIMARY KEY (`id`),
            KEY `pacotes_mb_tenant_idx` (`tenant_id`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",

        // Tecnologias de rastreamento
        "CREATE TABLE IF NOT EXISTS `tecnologias` (
            `id` bigint unsigned NOT NULL AUTO_INCREMENT,
            `tenant_id` bigint unsigned NOT NULL,
            `nome` varchar(100) NOT NULL,
            `descricao` text DEFAULT NULL,
            `status` enum('ativo','inativo') NOT NULL DEFAULT 'ativo',
            `created_at` timestamp NULL DEFAULT NULL,
            `updated_at` timestamp NULL DEFAULT NULL,
            PRIMARY KEY (`id`),
            KEY `tecnologias_tenant_idx` (`tenant_id`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
    ],

    // v5.5.0 - Device Models: colunas extras + tenant_id
    'v5_5_0_device_models_extra' => [
        "ALTER TABLE `device_models` ADD COLUMN IF NOT EXISTS `nome` varchar(255) DEFAULT NULL AFTER `id`",
        "UPDATE `device_models` SET `nome` = `modelo` WHERE `nome` IS NULL AND `modelo` IS NOT NULL",
        "ALTER TABLE `device_models` ADD COLUMN IF NOT EXISTS `tenant_id` bigint unsigned DEFAULT NULL AFTER `id`",
        "ALTER TABLE `device_models` ADD COLUMN IF NOT EXISTS `portas` varchar(50) DEFAULT NULL AFTER `protocolo`",
        "ALTER TABLE `device_models` ADD COLUMN IF NOT EXISTS `observacao` text DEFAULT NULL AFTER `portas`",
        "ALTER TABLE `device_models` ADD COLUMN IF NOT EXISTS `status` enum('ativo','inativo') NOT NULL DEFAULT 'ativo' AFTER `observacao`",
    ],

    // v5.5.3 - Hash do portal_api_token + flag de TLS por tenant
    'v5_5_3_security_hardening' => [
        // Hash SHA-256 (hex 64 chars) do portal_api_token; texto puro deixa de ser unico
        // para nao bloquear regravacao durante a transicao.
        "ALTER TABLE `tenants` ADD COLUMN IF NOT EXISTS `portal_api_token_hash` CHAR(64) DEFAULT NULL AFTER `portal_api_token`",
        "ALTER TABLE `tenants` ADD INDEX IF NOT EXISTS `tenants_portal_api_token_hash_idx` (`portal_api_token_hash`)",
        // Migra tokens existentes em texto puro para hash
        "UPDATE `tenants` SET `portal_api_token_hash` = SHA2(`portal_api_token`, 256) WHERE `portal_api_token` IS NOT NULL AND `portal_api_token_hash` IS NULL",
        // Override de TLS por tenant (1 = verificar; 0 = aceitar self-signed)
        "ALTER TABLE `tenants` ADD COLUMN IF NOT EXISTS `api_verify_tls` TINYINT(1) NOT NULL DEFAULT 1 AFTER `api_token`",
        // Flag para forcar troca de senha no proximo login
        "ALTER TABLE `users` ADD COLUMN IF NOT EXISTS `must_change_password` TINYINT(1) NOT NULL DEFAULT 0 AFTER `senha`",
    ],

];

// ============================================================
// ENGINE - Nao mexer abaixo
// ============================================================

$html = '';
$pdo = null;
$connected = false;
$action = $_GET['action'] ?? 'status';

// Test connection
try {
    $dsn = "mysql:host={$dbConfig['host']};port={$dbConfig['port']};dbname={$dbConfig['database']};charset={$dbConfig['charset']}";
    $pdo = new PDO($dsn, $dbConfig['username'], $dbConfig['password'], [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
    $connected = true;

    // Ensure rastor_migrations table exists
    $pdo->exec("CREATE TABLE IF NOT EXISTS `rastor_migrations` (
        `id` int unsigned NOT NULL AUTO_INCREMENT,
        `migration` varchar(255) NOT NULL,
        `executed_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (`id`),
        UNIQUE KEY `rastor_migrations_migration_unique` (`migration`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

} catch (PDOException $e) {
    $html .= '<div class="card error"><h3>Erro de Conexao</h3><p>' . htmlspecialchars($e->getMessage()) . '</p></div>';
}

// Get executed migrations
$executed = [];
if ($connected) {
    $stmt = $pdo->query("SELECT migration FROM rastor_migrations ORDER BY id");
    $executed = $stmt->fetchAll(PDO::FETCH_COLUMN);
}

// Get pending migrations
$pending = [];
foreach ($migrations as $name => $sqls) {
    if (!in_array($name, $executed)) {
        $pending[$name] = $sqls;
    }
}

// Run migrations
$results = [];
if ($action === 'run' && $connected && !empty($pending)) {
    $pdo->exec("SET FOREIGN_KEY_CHECKS = 0");

    foreach ($pending as $name => $sqls) {
        $migResult = ['name' => $name, 'queries' => [], 'success' => true, 'error' => null];

        foreach ($sqls as $sql) {
            try {
                // Handle multi-statement SQL (SET + PREPARE)
                if (strpos($sql, 'PREPARE stmt') !== false) {
                    $pdo->setAttribute(PDO::ATTR_EMULATE_PREPARES, true);
                    $pdo->exec($sql);
                    $pdo->setAttribute(PDO::ATTR_EMULATE_PREPARES, false);
                } else {
                    $pdo->exec($sql);
                }
                $migResult['queries'][] = ['sql' => mb_substr(trim($sql), 0, 120), 'ok' => true];
            } catch (PDOException $e) {
                $msg = $e->getMessage();
                // Ignorar erros de "ja existe" ou "duplicado"
                if (strpos($msg, 'Duplicate') !== false || strpos($msg, 'already exists') !== false || strpos($msg, '1060') !== false) {
                    $migResult['queries'][] = ['sql' => mb_substr(trim($sql), 0, 120), 'ok' => true, 'skip' => $msg];
                } else {
                    $migResult['queries'][] = ['sql' => mb_substr(trim($sql), 0, 120), 'ok' => false, 'error' => $msg];
                    $migResult['success'] = false;
                    $migResult['error'] = $msg;
                    break;
                }
            }
        }

        if ($migResult['success']) {
            $stmt = $pdo->prepare("INSERT IGNORE INTO rastor_migrations (migration) VALUES (?)");
            $stmt->execute([$name]);
        }

        $results[] = $migResult;
    }

    $pdo->exec("SET FOREIGN_KEY_CHECKS = 1");
}

// Get DB info
$dbInfo = [];
if ($connected) {
    $stmt = $pdo->query("SELECT COUNT(*) as total FROM information_schema.tables WHERE table_schema = DATABASE()");
    $dbInfo['tables'] = $stmt->fetch()['total'];

    $stmt = $pdo->query("SELECT VERSION() as v");
    $dbInfo['version'] = $stmt->fetch()['v'];

    $dbInfo['database'] = $dbConfig['database'];
    $dbInfo['host'] = $dbConfig['host'];
}

// ============================================================
// HTML Output
// ============================================================
header('Content-Type: text/html; charset=utf-8');
?>
<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>RASTOR - Database Update</title>
<style>
* { margin: 0; padding: 0; box-sizing: border-box; }
body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: #f5f5f7; color: #1d1d1f; padding: 20px; }
.container { max-width: 800px; margin: 0 auto; }
h1 { font-size: 28px; font-weight: 700; margin-bottom: 4px; }
.subtitle { color: #86868b; font-size: 14px; margin-bottom: 24px; }
.card { background: white; border-radius: 12px; padding: 20px; margin-bottom: 16px; box-shadow: 0 1px 3px rgba(0,0,0,0.08); }
.card h3 { font-size: 16px; font-weight: 600; margin-bottom: 12px; }
.card.error { border-left: 4px solid #ff3b30; }
.card.success { border-left: 4px solid #34c759; }
.card.warning { border-left: 4px solid #ff9500; }
.card.info { border-left: 4px solid #007aff; }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; margin-bottom: 16px; }
.kpi { background: white; border-radius: 12px; padding: 16px; text-align: center; box-shadow: 0 1px 3px rgba(0,0,0,0.08); }
.kpi-value { font-size: 28px; font-weight: 700; color: #007aff; }
.kpi-label { font-size: 12px; color: #86868b; margin-top: 4px; }
.badge { display: inline-block; padding: 3px 10px; border-radius: 20px; font-size: 12px; font-weight: 600; }
.badge-green { background: #e8f7ee; color: #34c759; }
.badge-red { background: #fce8e6; color: #ff3b30; }
.badge-orange { background: #fff3e0; color: #ff9500; }
.badge-blue { background: #e3f2fd; color: #007aff; }
.badge-gray { background: #f0f0f0; color: #86868b; }
table { width: 100%; border-collapse: collapse; }
th, td { padding: 10px 14px; text-align: left; border-bottom: 1px solid #f0f0f0; font-size: 14px; }
th { font-weight: 600; color: #86868b; font-size: 12px; text-transform: uppercase; }
.btn { display: inline-block; padding: 10px 24px; border-radius: 8px; font-size: 15px; font-weight: 600; text-decoration: none; cursor: pointer; border: none; }
.btn-primary { background: #007aff; color: white; }
.btn-primary:hover { background: #0056cc; }
.btn-secondary { background: #e5e5ea; color: #1d1d1f; }
.btn-danger { background: #ff3b30; color: white; }
.actions { display: flex; gap: 10px; margin-top: 20px; }
.sql-preview { background: #f5f5f7; padding: 8px 12px; border-radius: 6px; font-family: monospace; font-size: 12px; color: #555; margin: 4px 0; word-break: break-all; }
.check { color: #34c759; } .cross { color: #ff3b30; } .skip { color: #ff9500; }
.timestamp { color: #86868b; font-size: 12px; }
</style>
</head>
<body>
<div class="container">
    <h1>RASTOR Database Update</h1>
    <p class="subtitle">v4.5.0 | <?= date('d/m/Y H:i:s') ?></p>

    <?php if ($connected): ?>
    <!-- Connection OK -->
    <div class="grid">
        <div class="kpi">
            <div class="kpi-value" style="color: #34c759;">OK</div>
            <div class="kpi-label">Conexao</div>
        </div>
        <div class="kpi">
            <div class="kpi-value"><?= $dbInfo['tables'] ?></div>
            <div class="kpi-label">Tabelas</div>
        </div>
        <div class="kpi">
            <div class="kpi-value"><?= count($executed) ?></div>
            <div class="kpi-label">Migrations OK</div>
        </div>
        <div class="kpi">
            <div class="kpi-value" style="color: <?= count($pending) > 0 ? '#ff9500' : '#34c759' ?>;"><?= count($pending) ?></div>
            <div class="kpi-label">Pendentes</div>
        </div>
    </div>

    <div class="card info">
        <h3>Informacoes do Banco</h3>
        <table>
            <tr><td><strong>Host</strong></td><td><?= htmlspecialchars($dbInfo['host']) ?></td></tr>
            <tr><td><strong>Database</strong></td><td><?= htmlspecialchars($dbInfo['database']) ?></td></tr>
            <tr><td><strong>Versao</strong></td><td><?= htmlspecialchars($dbInfo['version']) ?></td></tr>
            <tr><td><strong>PHP</strong></td><td><?= PHP_VERSION ?></td></tr>
        </table>
    </div>

    <?php if (!empty($results)): ?>
    <!-- Migration Results -->
    <div class="card <?= array_filter($results, fn($r) => !$r['success']) ? 'warning' : 'success' ?>">
        <h3>Resultado da Execucao</h3>
        <?php foreach ($results as $r): ?>
        <div style="margin-bottom: 16px; padding-bottom: 16px; border-bottom: 1px solid #f0f0f0;">
            <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 8px;">
                <span class="<?= $r['success'] ? 'check' : 'cross' ?>" style="font-size: 18px;"><?= $r['success'] ? '&#10003;' : '&#10007;' ?></span>
                <strong><?= htmlspecialchars($r['name']) ?></strong>
                <span class="badge <?= $r['success'] ? 'badge-green' : 'badge-red' ?>"><?= $r['success'] ? 'OK' : 'ERRO' ?></span>
            </div>
            <?php foreach ($r['queries'] as $q): ?>
            <div class="sql-preview">
                <span class="<?= $q['ok'] ? (isset($q['skip']) ? 'skip' : 'check') : 'cross' ?>">
                    <?= $q['ok'] ? (isset($q['skip']) ? '~' : '&#10003;') : '&#10007;' ?>
                </span>
                <?= htmlspecialchars($q['sql']) ?>...
                <?php if (isset($q['error'])): ?><br><span class="cross"><?= htmlspecialchars($q['error']) ?></span><?php endif; ?>
                <?php if (isset($q['skip'])): ?><br><span class="skip">Ignorado: ja existe</span><?php endif; ?>
            </div>
            <?php endforeach; ?>
        </div>
        <?php endforeach; ?>
    </div>
    <?php endif; ?>

    <!-- Migrations Status -->
    <div class="card">
        <h3>Migrations</h3>
        <table>
            <thead>
                <tr><th>Migration</th><th>Status</th></tr>
            </thead>
            <tbody>
                <?php
                // Re-check after run
                if ($action === 'run') {
                    $stmt = $pdo->query("SELECT migration FROM rastor_migrations ORDER BY id");
                    $executed = $stmt->fetchAll(PDO::FETCH_COLUMN);
                    $pending = [];
                    foreach ($migrations as $name => $sqls) {
                        if (!in_array($name, $executed)) $pending[$name] = $sqls;
                    }
                }
                foreach ($migrations as $name => $sqls):
                    $done = in_array($name, $executed);
                ?>
                <tr>
                    <td><?= htmlspecialchars($name) ?></td>
                    <td>
                        <?php if ($done): ?>
                            <span class="badge badge-green">Executado</span>
                        <?php else: ?>
                            <span class="badge badge-orange">Pendente</span>
                        <?php endif; ?>
                    </td>
                </tr>
                <?php endforeach; ?>
            </tbody>
        </table>

        <div class="actions">
            <?php
                // Preserva o token na URL dos botoes de acao,
                // senao cai na guarda DB_UPDATE_TOKEN e devolve 403.
                $tokenQs = '&token=' . urlencode($providedToken);
            ?>
            <?php if (!empty($pending)): ?>
                <a href="?action=run<?= $tokenQs ?>" class="btn btn-primary" onclick="return confirm('Executar <?= count($pending) ?> migration(s) pendente(s)?')">
                    Executar Pendentes (<?= count($pending) ?>)
                </a>
            <?php else: ?>
                <span class="btn btn-secondary" style="cursor: default;">Tudo atualizado</span>
            <?php endif; ?>
            <a href="?action=status<?= $tokenQs ?>" class="btn btn-secondary">Atualizar Status</a>
        </div>
    </div>

    <?php else: ?>
    <!-- Connection Error -->
    <?= $html ?>
    <div class="card">
        <h3>Configuracao</h3>
        <p>Verifique o arquivo <code>.env</code> na raiz do projeto com as credenciais corretas:</p>
        <div class="sql-preview">
            DB_HOST=localhost<br>
            DB_PORT=3306<br>
            DB_DATABASE=tracktvo_rastor_v1<br>
            DB_USERNAME=tracktvo_rastor_v1<br>
            DB_PASSWORD=sua_senha
        </div>
    </div>
    <?php endif; ?>

    <p class="timestamp" style="margin-top: 20px; text-align: center;">
        RASTOR Database Update Tool | <?= date('d/m/Y H:i:s') ?>
    </p>
</div>
</body>
</html>
<?php
