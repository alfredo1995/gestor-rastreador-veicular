-- ============================================================
-- RASTOR - Planos da Plataforma (gerenciados pelo super_admin)
-- Controle por quantidade de veiculos/placas
-- ============================================================

SET FOREIGN_KEY_CHECKS = 0;

CREATE TABLE IF NOT EXISTS `platform_plans` (
    `id` bigint unsigned NOT NULL AUTO_INCREMENT,
    `plataforma` enum('trackmax','traccar') NOT NULL,
    `nome` varchar(255) NOT NULL,
    `max_veiculos` int NOT NULL,
    `valor` decimal(10,2) NOT NULL,
    `valor_por_veiculo` decimal(10,2) NOT NULL DEFAULT 0.00,
    `status` enum('ativo','inativo') NOT NULL DEFAULT 'ativo',
    `created_at` timestamp NULL DEFAULT NULL,
    `updated_at` timestamp NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `platform_plans_plataforma_index` (`plataforma`),
    KEY `platform_plans_status_index` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Adicionar coluna platform_plan_id na tabela tenants (se nao existir)
-- ALTER TABLE tenants ADD COLUMN IF NOT EXISTS `platform_plan_id` bigint unsigned DEFAULT NULL AFTER `plano`;

-- Planos TrackMax
INSERT INTO `platform_plans` (`plataforma`, `nome`, `max_veiculos`, `valor`, `valor_por_veiculo`, `status`, `created_at`, `updated_at`) VALUES
('trackmax', 'Plano 50 Placas',   50,   100.00, 2.00, 'ativo', NOW(), NOW()),
('trackmax', 'Plano 100 Placas',  100,  189.00, 1.89, 'ativo', NOW(), NOW()),
('trackmax', 'Plano 200 Placas',  200,  349.00, 1.74, 'ativo', NOW(), NOW()),
('trackmax', 'Plano 500 Placas',  500,  599.00, 1.19, 'ativo', NOW(), NOW()),
('trackmax', 'Plano 1000 Placas', 1000, 899.00, 0.89, 'ativo', NOW(), NOW()),
('trackmax', 'Plano 2000 Placas', 2000, 999.00, 0.49, 'ativo', NOW(), NOW()),
-- Planos Traccar
('traccar', 'Plano 50 Placas',   50,    120.00, 2.40, 'ativo', NOW(), NOW()),
('traccar', 'Plano 100 Placas',  100,   226.80, 2.27, 'ativo', NOW(), NOW()),
('traccar', 'Plano 200 Placas',  200,   418.80, 2.09, 'ativo', NOW(), NOW()),
('traccar', 'Plano 500 Placas',  500,   718.80, 1.44, 'ativo', NOW(), NOW()),
('traccar', 'Plano 1000 Placas', 1000, 1078.80, 1.08, 'ativo', NOW(), NOW()),
('traccar', 'Plano 2000 Placas', 2000, 1198.80, 0.60, 'ativo', NOW(), NOW());

SET FOREIGN_KEY_CHECKS = 1;
