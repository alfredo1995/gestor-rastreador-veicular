-- RASTOR v4.0.0 - Migrations
-- Executar via api/db-update.php ou manualmente no phpMyAdmin

-- Pontos de instalacao (Kraft: oficinas parceiras)
CREATE TABLE IF NOT EXISTS `installation_points` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `tenant_id` bigint unsigned NOT NULL,
    `nome` varchar(255) NOT NULL,
    `responsavel` varchar(255) DEFAULT NULL,
    `endereco` varchar(255) DEFAULT NULL,
    `cidade` varchar(100) DEFAULT NULL,
    `estado` varchar(2) DEFAULT NULL,
    `telefone` varchar(20) DEFAULT NULL,
    `valor_por_instalacao` decimal(10,2) DEFAULT NULL,
    `status` enum('ativo','inativo') NOT NULL DEFAULT 'ativo',
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `installation_points_tenant_id_foreign` (`tenant_id`),
    CONSTRAINT `installation_points_tenant_id_foreign` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Adicionar installation_point_id na service_orders (se nao existir)
-- ALTER TABLE service_orders ADD COLUMN installation_point_id bigint unsigned DEFAULT NULL AFTER installer_id;
