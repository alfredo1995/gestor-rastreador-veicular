-- dialeto: postgres

-- Apaga os indices de `vehicles` que existiam em duplicidade
--
-- MOTIVO
-- Os dois indices de leitura da listagem de veiculos estavam declarados DUAS
-- vezes cada no schema Prisma: uma com `map:` (nome proprio) e outra sem. O
-- Prisma cria um indice por linha declarada, entao o banco carregava quatro
-- indices sobre dois pares de colunas:
--
--   vehicles_tenant_nome_plataforma_index   (tenant_id, nome_plataforma)  <- fica
--   vehicles_tenant_id_nome_plataforma_idx  (tenant_id, nome_plataforma)  <- sai
--   vehicles_tenant_ordem_index             (tenant_id, sem_placa, placa) <- fica
--   vehicles_tenant_id_sem_placa_placa_idx  (tenant_id, sem_placa, placa) <- sai
--
-- Indice duplicado nao acelera leitura nenhuma — o planejador escolhe um so —
-- e cobra escrita em TODA gravacao de veiculo, inclusive nas 403 linhas que a
-- sincronizacao diaria atualiza.
--
-- Ficam os NOMEADOS porque e por eles que o resto do sistema se refere a eles:
-- modules/vehicles/vehicles.service.ts, o delta
-- 2026-08-17-vehicles-ordem-sem-filesort.sql e o repetivel
-- repetiveis/02-vehicles-sem-placa.sql.
--
-- As declaracoes repetidas ja sairam dos dois schemas Prisma, entao o
-- `db push` nao as recria. Este arquivo limpa quem ja estava no banco.
--
-- SO PostgreSQL: `DROP INDEX <nome>` sem `ON <tabela>` e sintaxe daqui; no
-- MariaDB seria `DROP INDEX IF EXISTS <nome> ON vehicles`. Nao foi escrita a
-- versao de la porque aquele banco esta congelado desde 19/08/2026 (nao recebe
-- escrita, existe como plano de volta) e indice sobrando custa gravacao — que
-- e justamente o que ele nao faz mais. Se um dia voltar a ser o banco ativo,
-- este arquivo ganha o par.

DROP INDEX IF EXISTS vehicles_tenant_id_nome_plataforma_idx;
DROP INDEX IF EXISTS vehicles_tenant_id_sem_placa_placa_idx;
