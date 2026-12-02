-- RASTOR: Criar Super Admin
-- Executar no phpMyAdmin
-- Login: super@rastor.com.br / Super@2025

INSERT INTO users (tenant_id, nome, email, senha, perfil, status, created_at, updated_at)
VALUES (
    NULL,
    'Super Administrador',
    'super@rastor.com.br',
    '$2y$12$yCDHWjXsKy5.S1JiCV1JKegvCNCPorK9.9GwX0A9BRgyTLb/JDSPm',
    'super_admin',
    'ativo',
    NOW(),
    NOW()
);
