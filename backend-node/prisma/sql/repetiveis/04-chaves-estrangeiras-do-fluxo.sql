-- dialeto: postgres

-- Em `repetiveis/` pelo mesmo motivo do `03`: o `prisma db push` apaga toda
-- chave estrangeira que o schema Prisma nao declara, e o deploy roda o push
-- ANTES do migrador. Medido em 27/08/2026 — 22 chaves antes do push, 3 depois.
-- Ver o cabecalho de `03-chaves-estrangeiras.sql` para a medicao completa.

-- AS CHAVES DAS LIGACOES NOVAS
--
-- Separada de `2026-08-26-fluxo-de-ponta-a-ponta.sql` porque aquela e "ambos"
-- e esta e so PostgreSQL: o bloco DO/EXECUTE que torna a criacao idempotente e
-- PL/pgSQL, sem equivalente no MariaDB. Misturar as duas obrigaria a marcar o
-- delta inteiro como postgres, e as colunas — que servem aos dois bancos —
-- deixariam de ser criadas no plano de volta.
--
-- ─── Por que cada ON DELETE e o que e ────────────────────────────────
--
-- A regra que a v6.8.15 estabeleceu vale igual: a acao sai do que o codigo
-- REALMENTE apaga, e nao do que parece elegante.
--
--   service_orders.contract_id -> contracts .......... SET NULL
--     A ordem de servico e trabalho que ACONTECEU em campo — tecnico, data,
--     fotos, assinatura. Apagar o registro do contrato nao pode apagar a prova
--     de que alguem foi ate o cliente. Nulo aqui significa "OS aberta a mao",
--     que e um caso legitimo e ja existe.
--
--   device_assignments.service_order_id -> service_orders ... SET NULL
--     A montagem e o equipamento FISICAMENTE parafusado no carro. Nenhuma
--     exclusao de papel pode desmonta-lo. CASCADE aqui apagaria o vinculo
--     rastreador->placa de um veiculo que segue rodando e reportando posicao,
--     e a plataforma continuaria mandando dados de um device que o RASTOR
--     deixou de conhecer.
--
--   plan_vehicle.vehicle_id -> vehicles .............. CASCADE
--     A linha so existe para dar preco a uma placa. Sem a placa ela e lixo, e
--     lixo com preco dentro e pior que lixo: a fatura soma o que encontra.
--
--   service_orders.installation_point_id -> installation_points ... SET NULL
--   service_orders.seller_id -> sellers .............. SET NULL
--     As duas telas APAGAM (`DELETE /sellers/:id` e
--     `DELETE /installation-points/:id` existem e funcionam hoje), entao
--     RESTRICT quebraria fluxo que roda. E a ordem de servico e o registro de
--     um trabalho que ACONTECEU: apagar o cadastro do vendedor nao pode apagar
--     a prova de que o tecnico foi ate o cliente. Mesmo raciocinio do
--     `contract_id` acima. O preco, dito na cara: a OS perde de quem era a
--     venda. Quem PAGOU ja esta guardado em `seller_commissions` e em
--     `payouts`, que tem chave propria — a OS nao e o registro do pagamento.
--
--   plan_vehicle.client_id -> clients ................ RESTRICT
--   plan_vehicle.plan_id   -> plans .................. RESTRICT
--     As duas envolvem DINHEIRO. Na pratica nenhuma dispara: cliente o sistema
--     INATIVA em vez de apagar, e `plans.softDelete` so troca o status para
--     'inativo' — nao existe DELETE de plano em lugar nenhum do codigo. O
--     RESTRICT e para o dia em que alguem escrever esse DELETE achando que e
--     inofensivo: o banco recusa em vez de deixar faturas orfas de preco.
--
-- Idempotente: cada constraint so e criada se ainda nao existir.

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      -- filho,                coluna,              pai,               acao
      ('service_orders',      'contract_id',       'contracts',       'SET NULL'),
      ('service_orders',      'installation_point_id', 'installation_points', 'SET NULL'),
      ('service_orders',      'seller_id',         'sellers',         'SET NULL'),
      ('device_assignments',  'service_order_id',  'service_orders',  'SET NULL'),
      ('plan_vehicle',        'vehicle_id',        'vehicles',        'CASCADE'),
      ('plan_vehicle',        'client_id',         'clients',         'RESTRICT'),
      ('plan_vehicle',        'plan_id',           'plans',           'RESTRICT')
    ) AS t(filho, coluna, pai, acao)
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
       WHERE conname = 'fk_' || r.filho || '_' || r.coluna
    ) THEN
      EXECUTE format(
        'ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES %I(id) ON DELETE %s',
        r.filho, 'fk_' || r.filho || '_' || r.coluna, r.coluna, r.pai, r.acao
      );
      RAISE NOTICE 'criada: fk_%_% -> % (ON DELETE %)', r.filho, r.coluna, r.pai, r.acao;
    END IF;
  END LOOP;
END $$;
