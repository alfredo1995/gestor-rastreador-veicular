-- ============================================================
-- RASTOR V2.0 - Schema Completo do Banco de Dados
-- ERP SaaS Multi-Tenant para Rastreamento Veicular
-- ============================================================
-- CORRECOES vs V1:
--   - users.tenant_id agora aceita NULL (super_admin)
--   - users.perfil ENUM inclui 'super_admin'
--   - FK users_tenant_id_foreign removida (super_admin nao tem tenant)
--   - Tabelas faltantes adicionadas (whatsapp_queue, whatsapp_history, etc)
--
-- INSTRUCOES:
--   1. No phpMyAdmin, selecione o banco: tracktvo_rastor_v1
--   2. Aba "SQL" > cole tudo > "Executar"
--   3. Usa IF NOT EXISTS, seguro para rodar em banco existente
--
-- PARA RESETAR O BANCO (CUIDADO - APAGA TUDO):
--   DROP DATABASE tracktvo_rastor_v1;
--   CREATE DATABASE tracktvo_rastor_v1 CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
-- ============================================================

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;
SET SQL_MODE = 'NO_AUTO_VALUE_ON_ZERO';

-- ============================================================
-- 1. SISTEMA (Laravel/cache/jobs)
-- ============================================================
CREATE TABLE IF NOT EXISTS `migrations` (
    `id` int unsigned NOT NULL AUTO_INCREMENT,
    `migration` varchar(255) NOT NULL,
    `batch` int NOT NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `sessions` (
    `id` varchar(255) NOT NULL,
    `user_id` bigint unsigned DEFAULT NULL,
    `ip_address` varchar(45) DEFAULT NULL,
    `user_agent` text DEFAULT NULL,
    `payload` longtext NOT NULL,
    `last_activity` int NOT NULL,
    PRIMARY KEY (`id`),
    KEY `sessions_user_id_index` (`user_id`),
    KEY `sessions_last_activity_index` (`last_activity`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `password_reset_tokens` (
    `email` varchar(255) NOT NULL,
    `token` varchar(255) NOT NULL,
    `created_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `cache` (
    `key` varchar(255) NOT NULL,
    `value` mediumtext NOT NULL,
    `expiration` int NOT NULL,
    PRIMARY KEY (`key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `cache_locks` (
    `key` varchar(255) NOT NULL,
    `owner` varchar(255) NOT NULL,
    `expiration` int NOT NULL,
    PRIMARY KEY (`key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `jobs` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `queue` varchar(255) NOT NULL,
    `payload` longtext NOT NULL,
    `attempts` tinyint unsigned NOT NULL,
    `reserved_at` int unsigned DEFAULT NULL,
    `available_at` int unsigned NOT NULL,
    `created_at` int unsigned NOT NULL,
    PRIMARY KEY (`id`),
    KEY `jobs_queue_index` (`queue`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `job_batches` (
    `id` varchar(255) NOT NULL,
    `name` varchar(255) NOT NULL,
    `total_jobs` int NOT NULL,
    `pending_jobs` int NOT NULL,
    `failed_jobs` int NOT NULL,
    `failed_job_ids` longtext NOT NULL,
    `options` mediumtext DEFAULT NULL,
    `cancelled_at` int DEFAULT NULL,
    `created_at` int NOT NULL,
    `finished_at` int DEFAULT NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `failed_jobs` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `uuid` varchar(255) NOT NULL,
    `connection` text NOT NULL,
    `queue` text NOT NULL,
    `payload` longtext NOT NULL,
    `exception` longtext NOT NULL,
    `failed_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `failed_jobs_uuid_unique` (`uuid`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 2. MULTI-TENANT
-- ============================================================
CREATE TABLE IF NOT EXISTS `tenants` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `empresa_nome` varchar(255) NOT NULL,
    `nome_fantasia` varchar(255) DEFAULT NULL,
    `cnpj` varchar(20) NOT NULL,
    `email` varchar(255) NOT NULL,
    `telefone` varchar(20) DEFAULT NULL,
    `endereco` varchar(255) DEFAULT NULL,
    `bairro` varchar(255) DEFAULT NULL,
    `cidade` varchar(255) DEFAULT NULL,
    `estado` varchar(2) DEFAULT NULL,
    `cep` varchar(10) DEFAULT NULL,
    `logo` varchar(255) DEFAULT NULL,
    `plano` varchar(255) NOT NULL DEFAULT 'basico',
    `status` enum('ativo','suspenso','cancelado') NOT NULL DEFAULT 'ativo',
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `tenants_cnpj_unique` (`cnpj`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `tenant_settings` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `timezone` varchar(255) NOT NULL DEFAULT 'America/Fortaleza',
    `moeda` varchar(5) NOT NULL DEFAULT 'BRL',
    `dias_bloqueio` int NOT NULL DEFAULT 10,
    `dias_notificacao` int NOT NULL DEFAULT 5,
    `texto_contrato` text DEFAULT NULL,
    `texto_fatura` text DEFAULT NULL,
    `texto_fatura_atraso` text DEFAULT NULL,
    `texto_bot_whatsapp` text DEFAULT NULL,
    `bot_whatsapp_ativo` tinyint(1) NOT NULL DEFAULT 0,
    `hora_inicio_disparo` varchar(5) NOT NULL DEFAULT '08:00',
    `hora_fim_disparo` varchar(5) NOT NULL DEFAULT '20:00',
    `chave_pix` varchar(255) DEFAULT NULL,
    `juros_atraso` decimal(5,2) NOT NULL DEFAULT 0.00,
    `multa_atraso` decimal(5,2) NOT NULL DEFAULT 0.00,
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `tenant_settings_tenant_id_foreign` (`tenant_id`),
    CONSTRAINT `tenant_settings_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `tenant_integrations` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `tipo` enum('trackmax','traccar_v4','traccar_v5','traccar_v6','asaas','mercadopago','paytrackmax','whatsapp','sms') NOT NULL,
    `url` varchar(255) DEFAULT NULL,
    `api_key` varchar(255) DEFAULT NULL,
    `api_secret` varchar(255) DEFAULT NULL,
    `usuario` varchar(255) DEFAULT NULL,
    `senha` varchar(255) DEFAULT NULL,
    `token` varchar(255) DEFAULT NULL,
    `session_id` varchar(255) DEFAULT NULL,
    `config_extra` longtext DEFAULT NULL,
    `status` enum('ativo','inativo') NOT NULL DEFAULT 'ativo',
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `tenant_integrations_tenant_id_tipo_unique` (`tenant_id`,`tipo`),
    CONSTRAINT `tenant_integrations_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 3. USUARIOS
-- IMPORTANTE: tenant_id aceita NULL para super_admin
-- SEM foreign key em tenant_id (super_admin tem tenant_id=NULL)
-- ============================================================
CREATE TABLE IF NOT EXISTS `users` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned DEFAULT NULL,
    `nome` varchar(255) NOT NULL,
    `email` varchar(255) NOT NULL,
    `senha` varchar(255) NOT NULL,
    `telefone` varchar(20) DEFAULT NULL,
    `foto` varchar(255) DEFAULT NULL,
    `assinatura` varchar(255) DEFAULT NULL,
    `perfil` enum('super_admin','admin','financeiro','supervisor','vendedor','instalador','suporte') NOT NULL DEFAULT 'admin',
    `comissao` decimal(5,2) NOT NULL DEFAULT 0.00,
    `status` enum('ativo','inativo') NOT NULL DEFAULT 'ativo',
    `last_login` timestamp NULL DEFAULT NULL,
    `remember_token` varchar(100) DEFAULT NULL,
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `users_email_unique` (`email`),
    KEY `users_tenant_id_index` (`tenant_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `user_permissions` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `user_id` bigint unsigned NOT NULL,
    `modulo` varchar(255) NOT NULL,
    `permissao` varchar(255) NOT NULL,
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `user_permissions_user_id_modulo_permissao_unique` (`user_id`,`modulo`,`permissao`),
    KEY `user_permissions_tenant_id_foreign` (`tenant_id`),
    CONSTRAINT `user_permissions_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
    CONSTRAINT `user_permissions_user_id_foreign` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `user_sessions` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `user_id` bigint unsigned NOT NULL,
    `token` varchar(500) NOT NULL,
    `ip` varchar(45) DEFAULT NULL,
    `device` varchar(255) DEFAULT NULL,
    `expires_at` timestamp NULL DEFAULT NULL,
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `user_sessions_token_index` (`token`(191)),
    KEY `user_sessions_tenant_id_foreign` (`tenant_id`),
    KEY `user_sessions_user_id_foreign` (`user_id`),
    CONSTRAINT `user_sessions_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
    CONSTRAINT `user_sessions_user_id_foreign` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 4. CRM DE CLIENTES
-- ============================================================
CREATE TABLE IF NOT EXISTS `clients` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `nome` varchar(255) NOT NULL,
    `cpf_cnpj` varchar(20) DEFAULT NULL,
    `telefone` varchar(20) DEFAULT NULL,
    `email` varchar(255) DEFAULT NULL,
    `endereco` varchar(255) DEFAULT NULL,
    `bairro` varchar(255) DEFAULT NULL,
    `cidade` varchar(255) DEFAULT NULL,
    `estado` varchar(2) DEFAULT NULL,
    `cep` varchar(10) DEFAULT NULL,
    `referencia` varchar(20) DEFAULT NULL,
    `foto` varchar(255) DEFAULT NULL,
    `identidade` varchar(255) DEFAULT NULL,
    `assinatura_digital` varchar(255) DEFAULT NULL,
    `data_assinatura` timestamp NULL DEFAULT NULL,
    `navegador_contrato` varchar(255) DEFAULT NULL,
    `so_contrato` varchar(255) DEFAULT NULL,
    `ip_contrato` varchar(45) DEFAULT NULL,
    `id_plataforma` varchar(255) DEFAULT NULL,
    `id_gateway` varchar(255) DEFAULT NULL,
    `forma_pagamento` varchar(30) DEFAULT NULL,
    `periodicidade` enum('mensal','bimestral','trimestral','semestral','anual') NOT NULL DEFAULT 'mensal',
    `valor_mensal` decimal(10,2) NOT NULL DEFAULT 0.00,
    `desconto` decimal(10,2) NOT NULL DEFAULT 0.00,
    `quant_veiculos` int NOT NULL DEFAULT 0,
    `vendedor_id` bigint unsigned DEFAULT NULL,
    `modelo_contrato` varchar(255) DEFAULT NULL,
    `status` enum('ativo','suspenso','cancelado','inadimplente') NOT NULL DEFAULT 'ativo',
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `clients_tenant_id_cpf_cnpj_index` (`tenant_id`,`cpf_cnpj`),
    KEY `clients_tenant_id_status_index` (`tenant_id`,`status`),
    KEY `clients_tenant_id_referencia_index` (`tenant_id`,`referencia`),
    KEY `clients_vendedor_id_foreign` (`vendedor_id`),
    CONSTRAINT `clients_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
    CONSTRAINT `clients_vendedor_id_foreign` FOREIGN KEY (`vendedor_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `client_contacts` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `client_id` bigint unsigned NOT NULL,
    `nome` varchar(255) NOT NULL,
    `telefone` varchar(20) DEFAULT NULL,
    `email` varchar(255) DEFAULT NULL,
    `cargo` varchar(255) DEFAULT NULL,
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `client_contacts_tenant_id_foreign` (`tenant_id`),
    KEY `client_contacts_client_id_foreign` (`client_id`),
    CONSTRAINT `client_contacts_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
    CONSTRAINT `client_contacts_client_id_foreign` FOREIGN KEY (`client_id`) REFERENCES `clients` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `client_notes` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `client_id` bigint unsigned NOT NULL,
    `user_id` bigint unsigned NOT NULL,
    `descricao` text NOT NULL,
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `client_notes_tenant_id_foreign` (`tenant_id`),
    KEY `client_notes_client_id_foreign` (`client_id`),
    KEY `client_notes_user_id_foreign` (`user_id`),
    CONSTRAINT `client_notes_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
    CONSTRAINT `client_notes_client_id_foreign` FOREIGN KEY (`client_id`) REFERENCES `clients` (`id`) ON DELETE CASCADE,
    CONSTRAINT `client_notes_user_id_foreign` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `client_status_history` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `client_id` bigint unsigned NOT NULL,
    `status_anterior` varchar(20) NOT NULL,
    `status_novo` varchar(20) NOT NULL,
    `motivo` varchar(255) DEFAULT NULL,
    `user_id` bigint unsigned DEFAULT NULL,
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `client_status_history_tenant_id_foreign` (`tenant_id`),
    KEY `client_status_history_client_id_foreign` (`client_id`),
    KEY `client_status_history_user_id_foreign` (`user_id`),
    CONSTRAINT `client_status_history_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
    CONSTRAINT `client_status_history_client_id_foreign` FOREIGN KEY (`client_id`) REFERENCES `clients` (`id`) ON DELETE CASCADE,
    CONSTRAINT `client_status_history_user_id_foreign` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `client_leads` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `nome` varchar(255) NOT NULL,
    `cpf_cnpj` varchar(20) DEFAULT NULL,
    `telefone` varchar(20) DEFAULT NULL,
    `email` varchar(255) DEFAULT NULL,
    `endereco` varchar(255) DEFAULT NULL,
    `cidade` varchar(255) DEFAULT NULL,
    `estado` varchar(2) DEFAULT NULL,
    `cep` varchar(10) DEFAULT NULL,
    `veiculo_modelo` varchar(255) DEFAULT NULL,
    `veiculo_placa` varchar(10) DEFAULT NULL,
    `plano` varchar(255) DEFAULT NULL,
    `vendedor_id` bigint unsigned DEFAULT NULL,
    `status` enum('novo','contatado','convertido','descartado') NOT NULL DEFAULT 'novo',
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `client_leads_tenant_id_foreign` (`tenant_id`),
    KEY `client_leads_vendedor_id_foreign` (`vendedor_id`),
    CONSTRAINT `client_leads_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
    CONSTRAINT `client_leads_vendedor_id_foreign` FOREIGN KEY (`vendedor_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 5. VEICULOS
-- ============================================================
CREATE TABLE IF NOT EXISTS `vehicles` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `client_id` bigint unsigned NOT NULL,
    `placa` varchar(10) NOT NULL,
    `marca` varchar(255) DEFAULT NULL,
    `modelo` varchar(255) DEFAULT NULL,
    `ano` varchar(10) DEFAULT NULL,
    `cor` varchar(30) DEFAULT NULL,
    `chassi` varchar(30) DEFAULT NULL,
    `renavam` varchar(20) DEFAULT NULL,
    `tipo` enum('carro','moto','caminhao','onibus','outro') NOT NULL DEFAULT 'carro',
    `foto` varchar(255) DEFAULT NULL,
    `id_traccar` varchar(255) DEFAULT NULL,
    `status` enum('ativo','inativo','cancelado') NOT NULL DEFAULT 'ativo',
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `vehicles_tenant_id_placa_index` (`tenant_id`,`placa`),
    KEY `vehicles_tenant_id_client_id_index` (`tenant_id`,`client_id`),
    CONSTRAINT `vehicles_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
    CONSTRAINT `vehicles_client_id_foreign` FOREIGN KEY (`client_id`) REFERENCES `clients` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `vehicle_documents` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `vehicle_id` bigint unsigned NOT NULL,
    `tipo` varchar(50) NOT NULL,
    `arquivo` varchar(255) NOT NULL,
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `vehicle_documents_tenant_id_foreign` (`tenant_id`),
    KEY `vehicle_documents_vehicle_id_foreign` (`vehicle_id`),
    CONSTRAINT `vehicle_documents_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
    CONSTRAINT `vehicle_documents_vehicle_id_foreign` FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 6. DISPOSITIVOS
-- ============================================================
CREATE TABLE IF NOT EXISTS `device_models` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `modelo` varchar(255) NOT NULL,
    `fabricante` varchar(255) DEFAULT NULL,
    `tipo` varchar(30) DEFAULT NULL,
    `protocolo` varchar(50) DEFAULT NULL,
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `devices` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `imei` varchar(20) NOT NULL,
    `device_model_id` bigint unsigned DEFAULT NULL,
    `modelo` varchar(50) DEFAULT NULL,
    `fabricante` varchar(50) DEFAULT NULL,
    `lote` varchar(30) DEFAULT NULL,
    `fornecedor` varchar(255) DEFAULT NULL,
    `data_compra` date DEFAULT NULL,
    `valor` decimal(10,2) DEFAULT NULL,
    `observacoes` varchar(255) DEFAULT NULL,
    `status` enum('estoque','instalado','manutencao','cancelado') NOT NULL DEFAULT 'estoque',
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `devices_tenant_id_imei_index` (`tenant_id`,`imei`),
    KEY `devices_tenant_id_status_index` (`tenant_id`,`status`),
    KEY `devices_device_model_id_foreign` (`device_model_id`),
    CONSTRAINT `devices_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
    CONSTRAINT `devices_device_model_id_foreign` FOREIGN KEY (`device_model_id`) REFERENCES `device_models` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `chips` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `iccid` varchar(25) DEFAULT NULL,
    `telefone` varchar(20) DEFAULT NULL,
    `operadora` varchar(30) DEFAULT NULL,
    `apn` varchar(255) DEFAULT NULL,
    `plano` varchar(50) DEFAULT NULL,
    `lote` varchar(30) DEFAULT NULL,
    `data_inicio` date DEFAULT NULL,
    `data_final` date DEFAULT NULL,
    `contratante` varchar(255) DEFAULT NULL,
    `observacoes` varchar(255) DEFAULT NULL,
    `status` enum('disponivel','em_uso','cancelado','defeito') NOT NULL DEFAULT 'disponivel',
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `chips_tenant_id_iccid_index` (`tenant_id`,`iccid`),
    CONSTRAINT `chips_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `device_assignments` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `device_id` bigint unsigned NOT NULL,
    `vehicle_id` bigint unsigned NOT NULL,
    `chip_id` bigint unsigned DEFAULT NULL,
    `data_instalacao` date NOT NULL,
    `data_remocao` date DEFAULT NULL,
    `status` enum('ativo','removido') NOT NULL DEFAULT 'ativo',
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `device_assignments_tenant_id_status_index` (`tenant_id`,`status`),
    KEY `device_assignments_device_id_foreign` (`device_id`),
    KEY `device_assignments_vehicle_id_foreign` (`vehicle_id`),
    KEY `device_assignments_chip_id_foreign` (`chip_id`),
    CONSTRAINT `device_assignments_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
    CONSTRAINT `device_assignments_device_id_foreign` FOREIGN KEY (`device_id`) REFERENCES `devices` (`id`) ON DELETE CASCADE,
    CONSTRAINT `device_assignments_vehicle_id_foreign` FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles` (`id`) ON DELETE CASCADE,
    CONSTRAINT `device_assignments_chip_id_foreign` FOREIGN KEY (`chip_id`) REFERENCES `chips` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 7. RASTREAMENTO
-- ============================================================
CREATE TABLE IF NOT EXISTS `tracking_accounts` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `plataforma` enum('trackmax','traccar_v4','traccar_v5','traccar_v6') NOT NULL,
    `url` varchar(255) NOT NULL,
    `usuario` varchar(255) DEFAULT NULL,
    `senha` varchar(255) DEFAULT NULL,
    `token` varchar(255) DEFAULT NULL,
    `basic_auth` varchar(255) DEFAULT NULL,
    `status` enum('ativo','inativo') NOT NULL DEFAULT 'ativo',
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `tracking_accounts_tenant_id_plataforma_unique` (`tenant_id`,`plataforma`),
    CONSTRAINT `tracking_accounts_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `tracking_devices` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `device_id` bigint unsigned NOT NULL,
    `platform_device_id` varchar(255) NOT NULL,
    `plataforma` varchar(30) NOT NULL,
    `status` enum('ativo','inativo') NOT NULL DEFAULT 'ativo',
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `tracking_devices_tenant_id_device_id_index` (`tenant_id`,`device_id`),
    CONSTRAINT `tracking_devices_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
    CONSTRAINT `tracking_devices_device_id_foreign` FOREIGN KEY (`device_id`) REFERENCES `devices` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `last_positions` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `device_id` bigint unsigned NOT NULL,
    `latitude` decimal(10,7) NOT NULL,
    `longitude` decimal(10,7) NOT NULL,
    `velocidade` decimal(8,2) NOT NULL DEFAULT 0.00,
    `ignicao` tinyint(1) NOT NULL DEFAULT 0,
    `altitude` decimal(10,2) DEFAULT NULL,
    `curso` int DEFAULT NULL,
    `endereco` varchar(255) DEFAULT NULL,
    `data` timestamp NOT NULL,
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `last_positions_device_id_unique` (`device_id`),
    CONSTRAINT `last_positions_device_id_foreign` FOREIGN KEY (`device_id`) REFERENCES `devices` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `tracking_events` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `device_id` bigint unsigned NOT NULL,
    `tipo` varchar(50) NOT NULL,
    `descricao` text DEFAULT NULL,
    `dados` longtext DEFAULT NULL,
    `data` timestamp NOT NULL,
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `tracking_events_device_id_tipo_index` (`device_id`,`tipo`),
    KEY `tracking_events_data_index` (`data`),
    CONSTRAINT `tracking_events_device_id_foreign` FOREIGN KEY (`device_id`) REFERENCES `devices` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `tracking_commands` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `device_id` bigint unsigned NOT NULL,
    `command` varchar(255) NOT NULL,
    `resposta` text DEFAULT NULL,
    `status` enum('pendente','enviado','executado','erro') NOT NULL DEFAULT 'pendente',
    `data_envio` timestamp NULL DEFAULT NULL,
    `data_resposta` timestamp NULL DEFAULT NULL,
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `tracking_commands_tenant_id_foreign` (`tenant_id`),
    KEY `tracking_commands_device_id_foreign` (`device_id`),
    CONSTRAINT `tracking_commands_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
    CONSTRAINT `tracking_commands_device_id_foreign` FOREIGN KEY (`device_id`) REFERENCES `devices` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `sms_templates` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `device_model_id` bigint unsigned NOT NULL,
    `comando` varchar(50) NOT NULL,
    `sms` varchar(200) NOT NULL,
    `descricao` varchar(255) DEFAULT NULL,
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `sms_templates_device_model_id_foreign` (`device_model_id`),
    CONSTRAINT `sms_templates_device_model_id_foreign` FOREIGN KEY (`device_model_id`) REFERENCES `device_models` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 8. MODULO TECNICO
-- ============================================================
CREATE TABLE IF NOT EXISTS `plans` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `nome` varchar(255) NOT NULL,
    `descricao` varchar(255) DEFAULT NULL,
    `valor` decimal(10,2) NOT NULL,
    `status` enum('ativo','inativo') NOT NULL DEFAULT 'ativo',
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `plans_tenant_id_foreign` (`tenant_id`),
    CONSTRAINT `plans_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `installers` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `user_id` bigint unsigned DEFAULT NULL,
    `nome` varchar(255) NOT NULL,
    `telefone` varchar(20) DEFAULT NULL,
    `cidade` varchar(255) DEFAULT NULL,
    `valor_instalacao` decimal(10,2) NOT NULL DEFAULT 0.00,
    `codigo` varchar(30) DEFAULT NULL,
    `status` enum('ativo','inativo') NOT NULL DEFAULT 'ativo',
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `installers_tenant_id_foreign` (`tenant_id`),
    KEY `installers_user_id_foreign` (`user_id`),
    CONSTRAINT `installers_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
    CONSTRAINT `installers_user_id_foreign` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `service_orders` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `numero_os` varchar(20) NOT NULL,
    `tipo_servico` enum('instalacao','manutencao','retirada','troca_equipamento','vistoria','suporte_tecnico') NOT NULL,
    `client_id` bigint unsigned NOT NULL,
    `vehicle_id` bigint unsigned DEFAULT NULL,
    `device_id` bigint unsigned DEFAULT NULL,
    `installer_id` bigint unsigned DEFAULT NULL,
    `endereco` varchar(255) DEFAULT NULL,
    `valor` decimal(10,2) NOT NULL DEFAULT 0.00,
    `data_agendada` date DEFAULT NULL,
    `data_inicio` timestamp NULL DEFAULT NULL,
    `data_conclusao` timestamp NULL DEFAULT NULL,
    `status` enum('aberta','agendada','em_andamento','aguardando_peca','concluida','cancelada') NOT NULL DEFAULT 'aberta',
    `descricao_problema` text DEFAULT NULL,
    `observacoes` text DEFAULT NULL,
    `assinatura` varchar(255) DEFAULT NULL,
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `service_orders_tenant_id_numero_os_index` (`tenant_id`,`numero_os`),
    KEY `service_orders_tenant_id_status_index` (`tenant_id`,`status`),
    KEY `service_orders_client_id_foreign` (`client_id`),
    KEY `service_orders_vehicle_id_foreign` (`vehicle_id`),
    KEY `service_orders_device_id_foreign` (`device_id`),
    KEY `service_orders_installer_id_foreign` (`installer_id`),
    CONSTRAINT `service_orders_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
    CONSTRAINT `service_orders_client_id_foreign` FOREIGN KEY (`client_id`) REFERENCES `clients` (`id`) ON DELETE CASCADE,
    CONSTRAINT `service_orders_vehicle_id_foreign` FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles` (`id`) ON DELETE SET NULL,
    CONSTRAINT `service_orders_device_id_foreign` FOREIGN KEY (`device_id`) REFERENCES `devices` (`id`) ON DELETE SET NULL,
    CONSTRAINT `service_orders_installer_id_foreign` FOREIGN KEY (`installer_id`) REFERENCES `installers` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `service_order_items` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `service_order_id` bigint unsigned NOT NULL,
    `descricao` varchar(255) NOT NULL,
    `valor` decimal(10,2) NOT NULL DEFAULT 0.00,
    `quantidade` int NOT NULL DEFAULT 1,
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `service_order_items_tenant_id_foreign` (`tenant_id`),
    KEY `service_order_items_service_order_id_foreign` (`service_order_id`),
    CONSTRAINT `service_order_items_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
    CONSTRAINT `service_order_items_service_order_id_foreign` FOREIGN KEY (`service_order_id`) REFERENCES `service_orders` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `service_order_photos` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `service_order_id` bigint unsigned NOT NULL,
    `arquivo` varchar(255) NOT NULL,
    `descricao` varchar(255) DEFAULT NULL,
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `service_order_photos_tenant_id_foreign` (`tenant_id`),
    KEY `service_order_photos_service_order_id_foreign` (`service_order_id`),
    CONSTRAINT `service_order_photos_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
    CONSTRAINT `service_order_photos_service_order_id_foreign` FOREIGN KEY (`service_order_id`) REFERENCES `service_orders` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `service_order_checklists` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `service_order_id` bigint unsigned NOT NULL,
    `item` varchar(255) NOT NULL,
    `status` tinyint(1) NOT NULL DEFAULT 0,
    `observacao` varchar(255) DEFAULT NULL,
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `service_order_checklists_tenant_id_foreign` (`tenant_id`),
    KEY `service_order_checklists_service_order_id_foreign` (`service_order_id`),
    CONSTRAINT `service_order_checklists_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
    CONSTRAINT `service_order_checklists_service_order_id_foreign` FOREIGN KEY (`service_order_id`) REFERENCES `service_orders` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `technical_history` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `vehicle_id` bigint unsigned NOT NULL,
    `service_order_id` bigint unsigned DEFAULT NULL,
    `descricao` text NOT NULL,
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `technical_history_tenant_id_foreign` (`tenant_id`),
    KEY `technical_history_vehicle_id_foreign` (`vehicle_id`),
    KEY `technical_history_service_order_id_foreign` (`service_order_id`),
    CONSTRAINT `technical_history_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
    CONSTRAINT `technical_history_vehicle_id_foreign` FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles` (`id`) ON DELETE CASCADE,
    CONSTRAINT `technical_history_service_order_id_foreign` FOREIGN KEY (`service_order_id`) REFERENCES `service_orders` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `plan_vehicle` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `vehicle_id` bigint unsigned NOT NULL,
    `plan_id` bigint unsigned NOT NULL,
    `client_id` bigint unsigned NOT NULL,
    `vendedor_id` bigint unsigned DEFAULT NULL,
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `plan_vehicle_tenant_id_foreign` (`tenant_id`),
    KEY `plan_vehicle_vehicle_id_foreign` (`vehicle_id`),
    KEY `plan_vehicle_plan_id_foreign` (`plan_id`),
    KEY `plan_vehicle_client_id_foreign` (`client_id`),
    KEY `plan_vehicle_vendedor_id_foreign` (`vendedor_id`),
    CONSTRAINT `plan_vehicle_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
    CONSTRAINT `plan_vehicle_vehicle_id_foreign` FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles` (`id`) ON DELETE CASCADE,
    CONSTRAINT `plan_vehicle_plan_id_foreign` FOREIGN KEY (`plan_id`) REFERENCES `plans` (`id`) ON DELETE CASCADE,
    CONSTRAINT `plan_vehicle_client_id_foreign` FOREIGN KEY (`client_id`) REFERENCES `clients` (`id`) ON DELETE CASCADE,
    CONSTRAINT `plan_vehicle_vendedor_id_foreign` FOREIGN KEY (`vendedor_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 9. VENDEDORES
-- ============================================================
CREATE TABLE IF NOT EXISTS `sellers` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `user_id` bigint unsigned DEFAULT NULL,
    `nome` varchar(255) NOT NULL,
    `telefone` varchar(20) DEFAULT NULL,
    `cidade` varchar(255) DEFAULT NULL,
    `comissao` decimal(5,2) NOT NULL DEFAULT 0.00,
    `meta_mensal` decimal(10,2) NOT NULL DEFAULT 0.00,
    `status` enum('ativo','inativo') NOT NULL DEFAULT 'ativo',
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `sellers_tenant_id_foreign` (`tenant_id`),
    KEY `sellers_user_id_foreign` (`user_id`),
    CONSTRAINT `sellers_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
    CONSTRAINT `sellers_user_id_foreign` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `seller_sales` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `seller_id` bigint unsigned NOT NULL,
    `client_id` bigint unsigned NOT NULL,
    `valor` decimal(10,2) NOT NULL,
    `data` date NOT NULL,
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `seller_sales_tenant_id_foreign` (`tenant_id`),
    KEY `seller_sales_seller_id_foreign` (`seller_id`),
    KEY `seller_sales_client_id_foreign` (`client_id`),
    CONSTRAINT `seller_sales_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
    CONSTRAINT `seller_sales_seller_id_foreign` FOREIGN KEY (`seller_id`) REFERENCES `sellers` (`id`) ON DELETE CASCADE,
    CONSTRAINT `seller_sales_client_id_foreign` FOREIGN KEY (`client_id`) REFERENCES `clients` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `seller_commissions` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `seller_id` bigint unsigned NOT NULL,
    `invoice_id` bigint unsigned DEFAULT NULL,
    `valor` decimal(10,2) NOT NULL,
    `status` enum('pendente','pago','cancelado') NOT NULL DEFAULT 'pendente',
    `data_receber` date DEFAULT NULL,
    `data_recebido` date DEFAULT NULL,
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `seller_commissions_tenant_id_foreign` (`tenant_id`),
    KEY `seller_commissions_seller_id_foreign` (`seller_id`),
    CONSTRAINT `seller_commissions_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
    CONSTRAINT `seller_commissions_seller_id_foreign` FOREIGN KEY (`seller_id`) REFERENCES `sellers` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 10. FINANCEIRO
-- ============================================================
CREATE TABLE IF NOT EXISTS `invoices` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `client_id` bigint unsigned NOT NULL,
    `valor` decimal(10,2) NOT NULL,
    `vencimento` date NOT NULL,
    `status` enum('pendente','pago','atrasado','cancelado') NOT NULL DEFAULT 'pendente',
    `provider` varchar(30) DEFAULT NULL,
    `provider_id` varchar(255) DEFAULT NULL,
    `provider_customer_id` varchar(255) DEFAULT NULL,
    `cpf_cliente` varchar(20) DEFAULT NULL,
    `telefone_cliente` varchar(20) DEFAULT NULL,
    `qr_code` longtext DEFAULT NULL,
    `link_boleto` varchar(255) DEFAULT NULL,
    `pdf` varchar(255) DEFAULT NULL,
    `notification_id` varchar(255) DEFAULT NULL,
    `recorrente` tinyint(1) NOT NULL DEFAULT 0,
    `proximo_vencimento` date DEFAULT NULL,
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `invoices_tenant_id_status_index` (`tenant_id`,`status`),
    KEY `invoices_tenant_id_vencimento_index` (`tenant_id`,`vencimento`),
    KEY `invoices_tenant_id_client_id_index` (`tenant_id`,`client_id`),
    KEY `invoices_provider_id_index` (`provider_id`),
    CONSTRAINT `invoices_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
    CONSTRAINT `invoices_client_id_foreign` FOREIGN KEY (`client_id`) REFERENCES `clients` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `payments` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `invoice_id` bigint unsigned NOT NULL,
    `valor` decimal(10,2) NOT NULL,
    `metodo` enum('pix','boleto','cartao','dinheiro','transferencia') DEFAULT NULL,
    `status` enum('pendente','aprovado','recusado','estornado') NOT NULL DEFAULT 'pendente',
    `transaction_id` varchar(255) DEFAULT NULL,
    `data_pagamento` timestamp NULL DEFAULT NULL,
    `dados_gateway` longtext DEFAULT NULL,
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `payments_transaction_id_index` (`transaction_id`),
    KEY `payments_tenant_id_foreign` (`tenant_id`),
    KEY `payments_invoice_id_foreign` (`invoice_id`),
    CONSTRAINT `payments_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
    CONSTRAINT `payments_invoice_id_foreign` FOREIGN KEY (`invoice_id`) REFERENCES `invoices` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `subscriptions` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `client_id` bigint unsigned NOT NULL,
    `valor` decimal(10,2) NOT NULL,
    `periodo` enum('mensal','bimestral','trimestral','semestral','anual') NOT NULL DEFAULT 'mensal',
    `provider` varchar(30) DEFAULT NULL,
    `provider_subscription_id` varchar(255) DEFAULT NULL,
    `proximo_vencimento` date DEFAULT NULL,
    `status` enum('ativa','pausada','cancelada') NOT NULL DEFAULT 'ativa',
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `subscriptions_tenant_id_foreign` (`tenant_id`),
    KEY `subscriptions_client_id_foreign` (`client_id`),
    CONSTRAINT `subscriptions_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
    CONSTRAINT `subscriptions_client_id_foreign` FOREIGN KEY (`client_id`) REFERENCES `clients` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `payment_links` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `invoice_id` bigint unsigned NOT NULL,
    `url` varchar(255) NOT NULL,
    `status` enum('ativo','expirado','usado') NOT NULL DEFAULT 'ativo',
    `expires_at` timestamp NULL DEFAULT NULL,
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `payment_links_tenant_id_foreign` (`tenant_id`),
    KEY `payment_links_invoice_id_foreign` (`invoice_id`),
    CONSTRAINT `payment_links_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
    CONSTRAINT `payment_links_invoice_id_foreign` FOREIGN KEY (`invoice_id`) REFERENCES `invoices` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `billing_providers` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `provider` enum('paytrackmax','asaas','mercadopago') NOT NULL,
    `api_key` varchar(255) NOT NULL,
    `api_secret` varchar(255) DEFAULT NULL,
    `config_extra` longtext DEFAULT NULL,
    `status` enum('ativo','inativo') NOT NULL DEFAULT 'ativo',
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `billing_providers_tenant_id_provider_unique` (`tenant_id`,`provider`),
    CONSTRAINT `billing_providers_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `expenses` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `descricao` varchar(255) NOT NULL,
    `categoria` enum('instalacao','comissao','marketing','plataforma','operacional','equipamento','outro') NOT NULL,
    `valor` decimal(10,2) NOT NULL,
    `data` date NOT NULL,
    `fornecedor` varchar(255) DEFAULT NULL,
    `status` enum('pendente','pago','cancelado') NOT NULL DEFAULT 'pendente',
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `expenses_tenant_id_foreign` (`tenant_id`),
    CONSTRAINT `expenses_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `cashflow` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `tipo` enum('receita','despesa') NOT NULL,
    `descricao` varchar(255) NOT NULL,
    `valor` decimal(10,2) NOT NULL,
    `data` date NOT NULL,
    `invoice_id` bigint unsigned DEFAULT NULL,
    `expense_id` bigint unsigned DEFAULT NULL,
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `cashflow_tenant_id_data_index` (`tenant_id`,`data`),
    KEY `cashflow_tenant_id_tipo_index` (`tenant_id`,`tipo`),
    KEY `cashflow_invoice_id_foreign` (`invoice_id`),
    KEY `cashflow_expense_id_foreign` (`expense_id`),
    CONSTRAINT `cashflow_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
    CONSTRAINT `cashflow_invoice_id_foreign` FOREIGN KEY (`invoice_id`) REFERENCES `invoices` (`id`) ON DELETE SET NULL,
    CONSTRAINT `cashflow_expense_id_foreign` FOREIGN KEY (`expense_id`) REFERENCES `expenses` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 11. SUPORTE
-- ============================================================
CREATE TABLE IF NOT EXISTS `support_tickets` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `client_id` bigint unsigned NOT NULL,
    `user_id` bigint unsigned DEFAULT NULL,
    `assunto` varchar(255) NOT NULL,
    `descricao` text NOT NULL,
    `prioridade` enum('baixa','media','alta','urgente') NOT NULL DEFAULT 'media',
    `status` enum('aberto','em_andamento','aguardando','resolvido','fechado') NOT NULL DEFAULT 'aberto',
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `support_tickets_tenant_id_status_index` (`tenant_id`,`status`),
    KEY `support_tickets_client_id_foreign` (`client_id`),
    KEY `support_tickets_user_id_foreign` (`user_id`),
    CONSTRAINT `support_tickets_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
    CONSTRAINT `support_tickets_client_id_foreign` FOREIGN KEY (`client_id`) REFERENCES `clients` (`id`) ON DELETE CASCADE,
    CONSTRAINT `support_tickets_user_id_foreign` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `support_messages` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `ticket_id` bigint unsigned NOT NULL,
    `user_id` bigint unsigned DEFAULT NULL,
    `mensagem` text NOT NULL,
    `arquivo` varchar(255) DEFAULT NULL,
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `support_messages_tenant_id_foreign` (`tenant_id`),
    KEY `support_messages_ticket_id_foreign` (`ticket_id`),
    KEY `support_messages_user_id_foreign` (`user_id`),
    CONSTRAINT `support_messages_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
    CONSTRAINT `support_messages_ticket_id_foreign` FOREIGN KEY (`ticket_id`) REFERENCES `support_tickets` (`id`) ON DELETE CASCADE,
    CONSTRAINT `support_messages_user_id_foreign` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `contract_templates` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `nome` varchar(255) NOT NULL,
    `referencia` varchar(50) DEFAULT NULL,
    `conteudo` longtext NOT NULL,
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `contract_templates_tenant_id_foreign` (`tenant_id`),
    CONSTRAINT `contract_templates_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 12. NOTIFICACOES E LOGS
-- ============================================================
CREATE TABLE IF NOT EXISTS `notifications` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `client_id` bigint unsigned DEFAULT NULL,
    `tipo` enum('whatsapp','email','sms','sistema') NOT NULL,
    `assunto` varchar(255) DEFAULT NULL,
    `mensagem` text NOT NULL,
    `destinatario` varchar(255) DEFAULT NULL,
    `status` enum('pendente','enviado','erro','lido') NOT NULL DEFAULT 'pendente',
    `erro_descricao` varchar(255) DEFAULT NULL,
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `notifications_tenant_id_status_index` (`tenant_id`,`status`),
    KEY `notifications_tenant_id_tipo_index` (`tenant_id`,`tipo`),
    KEY `notifications_client_id_foreign` (`client_id`),
    CONSTRAINT `notifications_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
    CONSTRAINT `notifications_client_id_foreign` FOREIGN KEY (`client_id`) REFERENCES `clients` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `whatsapp_queue` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `numero` varchar(20) NOT NULL,
    `cliente_nome` varchar(255) DEFAULT NULL,
    `texto` text NOT NULL,
    `media_url` text DEFAULT NULL,
    `media_type` varchar(20) DEFAULT NULL,
    `invoice_id` bigint unsigned DEFAULT NULL,
    `status` enum('pendente','enviado','erro') NOT NULL DEFAULT 'pendente',
    `enviado_em` timestamp NULL DEFAULT NULL,
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `whatsapp_queue_tenant_id_status_index` (`tenant_id`,`status`),
    KEY `whatsapp_queue_invoice_id_foreign` (`invoice_id`),
    CONSTRAINT `whatsapp_queue_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
    CONSTRAINT `whatsapp_queue_invoice_id_foreign` FOREIGN KEY (`invoice_id`) REFERENCES `invoices` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `whatsapp_history` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `numero` varchar(20) NOT NULL,
    `cliente_nome` varchar(255) DEFAULT NULL,
    `mensagem` text NOT NULL,
    `direcao` enum('enviado','recebido') NOT NULL DEFAULT 'enviado',
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `whatsapp_history_tenant_id_foreign` (`tenant_id`),
    CONSTRAINT `whatsapp_history_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `audit_logs` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `user_id` bigint unsigned DEFAULT NULL,
    `acao` varchar(50) NOT NULL,
    `modulo` varchar(50) DEFAULT NULL,
    `entidade_tipo` varchar(50) DEFAULT NULL,
    `entidade_id` bigint unsigned DEFAULT NULL,
    `descricao` text DEFAULT NULL,
    `dados_anteriores` longtext DEFAULT NULL,
    `dados_novos` longtext DEFAULT NULL,
    `ip` varchar(45) DEFAULT NULL,
    `user_agent` varchar(255) DEFAULT NULL,
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `audit_logs_tenant_id_acao_index` (`tenant_id`,`acao`),
    KEY `audit_logs_tenant_id_modulo_index` (`tenant_id`,`modulo`),
    KEY `audit_logs_created_at_index` (`created_at`),
    KEY `audit_logs_user_id_foreign` (`user_id`),
    CONSTRAINT `audit_logs_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
    CONSTRAINT `audit_logs_user_id_foreign` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `api_logs` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned DEFAULT NULL,
    `endpoint` varchar(255) NOT NULL,
    `metodo` varchar(10) NOT NULL,
    `status_code` int DEFAULT NULL,
    `request_body` text DEFAULT NULL,
    `response_body` text DEFAULT NULL,
    `duration_ms` int DEFAULT NULL,
    `ip` varchar(45) DEFAULT NULL,
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `api_logs_created_at_index` (`created_at`),
    KEY `api_logs_tenant_id_index` (`tenant_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `reports` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `user_id` bigint unsigned NOT NULL,
    `tipo` varchar(50) NOT NULL,
    `data_inicio` date NOT NULL,
    `data_fim` date NOT NULL,
    `arquivo` varchar(255) DEFAULT NULL,
    `formato` enum('pdf','excel','csv') NOT NULL DEFAULT 'pdf',
    `status` enum('gerando','pronto','erro') NOT NULL DEFAULT 'gerando',
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `reports_tenant_id_foreign` (`tenant_id`),
    KEY `reports_user_id_foreign` (`user_id`),
    CONSTRAINT `reports_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE,
    CONSTRAINT `reports_user_id_foreign` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `files` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `fileable_type` varchar(255) NOT NULL,
    `fileable_id` bigint unsigned NOT NULL,
    `tipo` varchar(50) DEFAULT NULL,
    `nome_original` varchar(255) NOT NULL,
    `caminho` varchar(255) NOT NULL,
    `mime_type` varchar(100) DEFAULT NULL,
    `tamanho` int DEFAULT NULL,
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `files_fileable_type_fileable_id_index` (`fileable_type`,`fileable_id`),
    KEY `files_tenant_id_foreign` (`tenant_id`),
    CONSTRAINT `files_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 13. DADOS INICIAIS
-- ============================================================

-- Super Admin (login: super@rastor.com.br / Super@2025)
INSERT INTO `users` (`id`, `tenant_id`, `nome`, `email`, `senha`, `perfil`, `status`, `created_at`, `updated_at`)
VALUES (1, NULL, 'Super Administrador', 'super@rastor.com.br',
    '$2y$12$yCDHWjXsKy5.S1JiCV1JKegvCNCPorK9.9GwX0A9BRgyTLb/JDSPm',
    'super_admin', 'ativo', NOW(), NOW())
ON DUPLICATE KEY UPDATE `perfil` = 'super_admin', `tenant_id` = NULL;

-- Tenant Demo
INSERT INTO `tenants` (`id`, `empresa_nome`, `nome_fantasia`, `cnpj`, `email`, `telefone`, `plano`, `status`, `created_at`, `updated_at`)
VALUES (1, 'RASTOR Demo', 'Rastor', '00.000.000/0001-00', 'demo@rastor.com.br', '(00) 0000-0000', 'basico', 'ativo', NOW(), NOW())
ON DUPLICATE KEY UPDATE `id` = `id`;

-- Admin do Tenant Demo (login: admin@rastor.com.br / Admin@2025)
INSERT INTO `users` (`id`, `tenant_id`, `nome`, `email`, `senha`, `perfil`, `status`, `created_at`, `updated_at`)
VALUES (2, 1, 'Administrador', 'admin@rastor.com.br',
    '$2y$12$yCDHWjXsKy5.S1JiCV1JKegvCNCPorK9.9GwX0A9BRgyTLb/JDSPm',
    'admin', 'ativo', NOW(), NOW())
ON DUPLICATE KEY UPDATE `id` = `id`;

-- Planos padrao
INSERT INTO `plans` (`tenant_id`, `nome`, `descricao`, `valor`, `status`, `created_at`, `updated_at`) VALUES
(1, 'Basico', 'Rastreamento basico', 39.90, 'ativo', NOW(), NOW()),
(1, 'Intermediario', 'Rastreamento + bloqueio', 59.90, 'ativo', NOW(), NOW()),
(1, 'Avancado', 'Rastreamento completo', 79.90, 'ativo', NOW(), NOW()),
(1, 'Premium', 'Rastreamento + camera', 119.90, 'ativo', NOW(), NOW()),
(1, 'Frota', 'Plano para frotas', 49.90, 'ativo', NOW(), NOW()),
(1, 'Moto', 'Plano para motos', 29.90, 'ativo', NOW(), NOW())
ON DUPLICATE KEY UPDATE `id` = `id`;

-- Modelos de rastreador
INSERT INTO `device_models` (`modelo`, `fabricante`, `tipo`, `protocolo`, `created_at`, `updated_at`) VALUES
('ST-901', 'Suntech', 'veiculo', 'suntech', NOW(), NOW()),
('ST-310U', 'Suntech', 'veiculo', 'suntech', NOW(), NOW()),
('GT06N', 'Concox', 'veiculo', 'gt06', NOW(), NOW()),
('JM-VL01', 'JiMi', 'veiculo', 'gt06', NOW(), NOW()),
('JM-VL02', 'JiMi', 'veiculo', 'gt06', NOW(), NOW()),
('TK-103', 'Coban', 'veiculo', 'gps103', NOW(), NOW()),
('TK-303', 'Coban', 'veiculo', 'gps103', NOW(), NOW()),
('G52', 'Queclink', 'veiculo', 'queclink', NOW(), NOW()),
('MT530', 'Mitsubishi', 'veiculo', 'teltonika', NOW(), NOW()),
('FMB120', 'Teltonika', 'veiculo', 'teltonika', NOW(), NOW()),
('FMB920', 'Teltonika', 'veiculo', 'teltonika', NOW(), NOW()),
('LK-209', 'LKGPS', 'pessoal', 'watch', NOW(), NOW())
ON DUPLICATE KEY UPDATE `id` = `id`;

-- ============================================================
SET FOREIGN_KEY_CHECKS = 1;
-- FIM DO SCHEMA
-- ============================================================
