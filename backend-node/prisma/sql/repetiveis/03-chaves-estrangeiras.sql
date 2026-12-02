-- dialeto: postgres

-- ─── POR QUE ESTE ARQUIVO ESTA EM `repetiveis/` ──────────────────────
--
-- Ele nasceu como delta comum (`2026-08-26-chaves-estrangeiras.sql`, v6.8.15)
-- e foi movido para ca em 27/08/2026, depois de medido:
--
--     FKs no banco ................................. 22
--     npm run db:schema  (= prisma db push)
--     FKs no banco ................................. 3
--
-- **O `prisma db push` APAGA toda chave estrangeira que o schema Prisma nao
-- declara** — e o schema nao declara nenhuma destas, porque elas existem em
-- SQL cru justamente para carregar o `ON DELETE` certo, que o Prisma nao
-- expressa.
--
-- Como delta comum isso era um defeito silencioso e permanente: `db push` as
-- derrubava, `schema_migrations` continuava dizendo "aplicado", e o migrador
-- nunca mais as recriava. E `deploy/vps/deploy.sh` roda, nesta ordem,
-- `db push` e depois o migrador — ou seja, **todo deploy destruia as 19 chaves
-- e nada avisava**. Producao so estava inteira em 27/08 porque nenhum deploy
-- havia acontecido desde que elas foram criadas.
--
-- Em `repetiveis/` o migrador as reaplica a CADA execucao, DEPOIS do push. O
-- arquivo ja era idempotente (o bloco DO/EXECUTE confere antes de criar),
-- entao rodar sempre nao custa nada e devolve o que o push tirou.
--
-- Quem mexer aqui: NAO mova de volta para `prisma/sql/`. A pasta nao e
-- organizacao, e o mecanismo — ver o cabecalho de `prisma/migrar.mjs`.

-- INTEGRIDADE REFERENCIAL NO BANCO
--
-- ─── O buraco ────────────────────────────────────────────────────────
--
-- A vistoria de 26/08/2026 mediu: **3 chaves estrangeiras em 76 tabelas**. As
-- ligacoes centrais do negocio — veiculo→cliente, montagem→rastreador,
-- fatura→cliente, pagamento→fatura — nao eram garantidas pelo banco. A
-- garantia era disciplina de codigo, e disciplina nao sobrevive a um caminho
-- de escrita novo escrito as pressas.
--
-- Nao havia NENHUM orfao em producao no dia desta migracao (14 pares
-- conferidos, todos em zero). Ou seja: a disciplina funcionou ate aqui. Isto
-- aqui e o cinto de seguranca para quando ela falhar.
--
-- ─── Como o ON DELETE foi escolhido ──────────────────────────────────
--
-- FK muda comportamento de EXCLUSAO, e havia fluxos de delete funcionando em
-- producao. Escolher errado quebraria tela que funciona hoje. Entao a regra
-- saiu do que o codigo REALMENTE apaga (levantado em `src/modules`):
--
--   CASCADE   filho que so existe por causa do pai, e cujo pai o codigo apaga
--             de verdade. O `deleteMany` manual que ja existe continua valendo
--             — vira redundante, nao conflitante.
--
--   SET NULL  vinculo opcional: o filho continua fazendo sentido sozinho.
--
--   RESTRICT  ligacao que envolve DINHEIRO ou POSSE. Aqui o certo e barrar:
--             apagar cliente que tem fatura, ou fatura que tem pagamento,
--             destroi historico contabil. Na pratica nunca dispara, porque o
--             sistema INATIVA cliente em vez de apagar — mas se um dia alguem
--             escrever esse delete, o banco recusa em vez de obedecer.
--
-- ─── O que ficou de FORA, de proposito ───────────────────────────────
--
--   devices.device_model_id → device_models   o codigo APAGA modelo de
--       rastreador (`prisma.device_models.delete`), e um RESTRICT ali passaria
--       a barrar uma tela que funciona. Antes de criar essa FK e preciso
--       decidir o que acontece com os rastreadores do modelo apagado.
--
--   contracts.template_id → contract_templates  mesmo caso: modelo de contrato
--       e apagavel pela tela.
--
--   qualquer FK envolvendo tenant_id   FK simples NAO garante isolamento entre
--       empresas: `vehicles.client_id → clients` aceita cliente de OUTRA
--       empresa. Isso continua sendo trabalho do codigo, e ha suite propria
--       para isso (`seguranca.multitenant.test.ts`). Nao confunda esta
--       migracao com protecao de multi-tenancy.
--
-- ─── Sobre os indices ────────────────────────────────────────────────
--
-- Os indices existentes sao compostos comecando por `tenant_id`
-- (`(tenant_id, vehicle_id)`), e o PostgreSQL NAO os usa para checar a FK ao
-- apagar o pai — a coluna lider nao bate. Entao todo DELETE de pai varre a
-- tabela filha. Com 403 montagens e zero ordens de servico isso e irrelevante;
-- no dia em que `position_history` crescer, indices dedicados nas colunas
-- filhas passam a valer a pena.
--
-- Idempotente: cada constraint so e criada se ainda nao existir.

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      -- filho,                     coluna,             pai,             acao
      ('device_assignments',       'vehicle_id',        'vehicles',        'CASCADE'),
      ('device_assignments',       'device_id',         'devices',         'CASCADE'),
      ('device_assignments',       'chip_id',           'chips',           'SET NULL'),
      ('geofence_vehicles',        'geofence_id',       'geofences',       'CASCADE'),
      ('geofence_vehicles',        'vehicle_id',        'vehicles',        'CASCADE'),
      ('service_order_items',      'service_order_id',  'service_orders',  'CASCADE'),
      ('service_order_photos',     'service_order_id',  'service_orders',  'CASCADE'),
      ('service_order_checklists', 'service_order_id',  'service_orders',  'CASCADE'),
      ('dunning_steps',            'dunning_rule_id',   'dunning_rules',   'CASCADE'),
      ('vehicles',                 'client_id',         'clients',         'RESTRICT'),
      ('invoices',                 'client_id',         'clients',         'RESTRICT'),
      ('contracts',                'client_id',         'clients',         'RESTRICT'),
      ('payments',                 'invoice_id',        'invoices',        'RESTRICT'),
      ('dunning_executions',       'invoice_id',        'invoices',        'RESTRICT')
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
