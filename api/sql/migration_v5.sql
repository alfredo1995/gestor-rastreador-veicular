-- Migration V5: Geofences + Contracts signing + WhatsApp history direction
-- Executar via /api/db-update.php ou manualmente

-- Cercas virtuais (geofences)
CREATE TABLE IF NOT EXISTS `geofences` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `nome` varchar(255) NOT NULL,
    `tipo` enum('circle','polygon','corridor') NOT NULL DEFAULT 'circle',
    `coordenadas` longtext DEFAULT NULL COMMENT 'JSON: [{lat, lng}] ou center point',
    `raio` int DEFAULT NULL COMMENT 'Raio em metros (para tipo circle)',
    `cor` varchar(7) NOT NULL DEFAULT '#FF0000',
    `alerta_entrada` tinyint(1) NOT NULL DEFAULT 1,
    `alerta_saida` tinyint(1) NOT NULL DEFAULT 1,
    `velocidade_max` int DEFAULT NULL COMMENT 'Alerta se exceder (km/h)',
    `status` enum('ativo','inativo') NOT NULL DEFAULT 'ativo',
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `geofences_tenant_id_idx` (`tenant_id`),
    CONSTRAINT `geofences_tenant_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Veiculos vinculados a cercas
CREATE TABLE IF NOT EXISTS `geofence_vehicles` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `geofence_id` bigint unsigned NOT NULL,
    `vehicle_id` bigint unsigned NOT NULL,
    `created_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    UNIQUE KEY `geofence_vehicle_unique` (`geofence_id`, `vehicle_id`),
    CONSTRAINT `gv_geofence_fk` FOREIGN KEY (`geofence_id`) REFERENCES `geofences` (`id`) ON DELETE CASCADE,
    CONSTRAINT `gv_vehicle_fk` FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Contratos gerados (instancias assinadas)
CREATE TABLE IF NOT EXISTS `contracts` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `template_id` bigint unsigned DEFAULT NULL,
    `client_id` bigint unsigned NOT NULL,
    `conteudo` longtext NOT NULL,
    `token` varchar(64) NOT NULL COMMENT 'Token unico para link publico',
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Historico de posicoes (para rota/playback)
CREATE TABLE IF NOT EXISTS `position_history` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `vehicle_id` bigint unsigned NOT NULL,
    `latitude` decimal(10,7) NOT NULL,
    `longitude` decimal(10,7) NOT NULL,
    `velocidade` int DEFAULT 0,
    `ignicao` tinyint(1) DEFAULT NULL,
    `curso` int DEFAULT NULL COMMENT 'Direcao em graus',
    `altitude` int DEFAULT NULL,
    `endereco` varchar(255) DEFAULT NULL,
    `data_hora` timestamp NOT NULL,
    PRIMARY KEY (`id`),
    KEY `ph_tenant_vehicle_idx` (`tenant_id`, `vehicle_id`, `data_hora`),
    KEY `ph_data_hora_idx` (`data_hora`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
