-- Uso real por tabela — insumo da reuniao de escopo.
--
-- Responde a pergunta que o codigo NAO responde: alguem usa isto?
--
-- Rode na PRODUCAO (painel.rastor.com.br). Rodar no banco local nao serve:
-- os dados de la sao de demonstracao, criados pelo seed.
--
--   docker compose exec -T mariadb \
--     mysql -uroot -p"$DB_PASSWORD" "$DB_DATABASE" < docs/uso-por-tabela.sql > uso.tsv
--
-- Leitura das colunas:
--   total        linhas na tabela desde sempre
--   ultimos_90d  linhas criadas nos ultimos 90 dias
--   mais_recente data do registro mais novo
--
-- O que importa e a RECENCIA, nao o total. Uma tabela com 4.000 linhas todas
-- vindas da migracao inicial esta morta; uma com 12 linhas da semana passada
-- esta viva. Duas tabelas ficaram de fora por nao terem created_at
-- (dunning_executions, position_history).

SELECT 'apns' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `apns`
UNION ALL
SELECT 'chips' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `chips`
UNION ALL
SELECT 'client_leads' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `client_leads`
UNION ALL
SELECT 'client_notes' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `client_notes`
UNION ALL
SELECT 'client_status_history' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `client_status_history`
UNION ALL
SELECT 'clients' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `clients`
UNION ALL
SELECT 'contract_templates' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `contract_templates`
UNION ALL
SELECT 'contracts' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `contracts`
UNION ALL
SELECT 'device_assignments' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `device_assignments`
UNION ALL
SELECT 'device_models' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `device_models`
UNION ALL
SELECT 'devices' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `devices`
UNION ALL
SELECT 'dunning_rules' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `dunning_rules`
UNION ALL
SELECT 'dunning_steps' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `dunning_steps`
UNION ALL
SELECT 'expenses' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `expenses`
UNION ALL
SELECT 'fornecedores' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `fornecedores`
UNION ALL
SELECT 'geofence_vehicles' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `geofence_vehicles`
UNION ALL
SELECT 'geofences' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `geofences`
UNION ALL
SELECT 'installation_points' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `installation_points`
UNION ALL
SELECT 'installers' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `installers`
UNION ALL
SELECT 'invoices' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `invoices`
UNION ALL
SELECT 'last_positions' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `last_positions`
UNION ALL
SELECT 'notifications' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `notifications`
UNION ALL
SELECT 'nps_responses' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `nps_responses`
UNION ALL
SELECT 'operadoras' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `operadoras`
UNION ALL
SELECT 'pacotes_mb' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `pacotes_mb`
UNION ALL
SELECT 'payment_links' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `payment_links`
UNION ALL
SELECT 'payments' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `payments`
UNION ALL
SELECT 'payouts' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `payouts`
UNION ALL
SELECT 'plan_vehicle' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `plan_vehicle`
UNION ALL
SELECT 'plans' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `plans`
UNION ALL
SELECT 'plate_cache' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `plate_cache`
UNION ALL
SELECT 'platform_plans' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `platform_plans`
UNION ALL
SELECT 'referrals' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `referrals`
UNION ALL
SELECT 'seller_commissions' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `seller_commissions`
UNION ALL
SELECT 'sellers' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `sellers`
UNION ALL
SELECT 'service_order_checklists' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `service_order_checklists`
UNION ALL
SELECT 'service_order_items' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `service_order_items`
UNION ALL
SELECT 'service_order_photos' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `service_order_photos`
UNION ALL
SELECT 'service_orders' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `service_orders`
UNION ALL
SELECT 'subscriptions' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `subscriptions`
UNION ALL
SELECT 'support_messages' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `support_messages`
UNION ALL
SELECT 'support_tickets' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `support_tickets`
UNION ALL
SELECT 'tecnologias' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `tecnologias`
UNION ALL
SELECT 'tenant_integrations' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `tenant_integrations`
UNION ALL
SELECT 'tenant_settings' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `tenant_settings`
UNION ALL
SELECT 'tenants' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `tenants`
UNION ALL
SELECT 'tracking_commands' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `tracking_commands`
UNION ALL
SELECT 'tracking_devices' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `tracking_devices`
UNION ALL
SELECT 'tracking_events' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `tracking_events`
UNION ALL
SELECT 'users' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `users`
UNION ALL
SELECT 'vehicles' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `vehicles`
UNION ALL
SELECT 'whatsapp_history' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `whatsapp_history`
UNION ALL
SELECT 'whatsapp_queue' AS tabela, COUNT(*) AS total,
       SUM(created_at >= NOW() - INTERVAL 90 DAY) AS ultimos_90d,
       MAX(created_at) AS mais_recente FROM `whatsapp_queue`
ORDER BY mais_recente DESC;
