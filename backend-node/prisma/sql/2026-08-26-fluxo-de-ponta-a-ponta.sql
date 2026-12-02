-- dialeto: ambos

-- AS LIGACOES QUE FALTAVAM PARA O FLUXO SER UMA CORRENTE
--
-- ─── O que a medicao de 26/08/2026 mostrou ───────────────────────────
--
-- O fluxo que o dono descreve tem oito etapas:
--
--   cliente e venda -> contrato assinado -> OS de instalacao
--     -> instalacao e montagem -> ativacao -> faturamento
--       -> regua de comunicacao -> bloqueio/desbloqueio
--
-- Cada etapa existia e funcionava sozinha. O que nao existia eram as
-- LIGACOES entre elas — e ligacao que so existe na cabeca de quem opera nao e
-- fluxo, e sequencia de coincidencias:
--
--   | ligacao                  | como estava             |
--   |--------------------------|-------------------------|
--   | venda -> preco da placa  | `plan_vehicle` com ZERO linhas e nenhuma
--   |                          | linha de codigo escrevendo nela. O preco
--   |                          | morava em `clients.valor_mensal`, por
--   |                          | CLIENTE, sem relacao com quantas placas
--   |                          | estao no ar.
--   | contrato -> OS           | nao existia coluna nenhuma. Assinar
--   |                          | gravava o aceite e terminava.
--   | OS -> montagem           | nao existia coluna nenhuma. A ativacao
--   |                          | adivinhava a montagem pelo `vehicle_id`.
--   | fatura -> competencia    | a fatura sabia o VENCIMENTO e nao sabia
--   |                          | QUE PERIODO cobre — e sem periodo nao ha
--   |                          | como calcular o pro rata die que a
--   |                          | clausula 12.2 promete.
--
-- Este delta cria as quatro. Idempotente nos dois bancos.

-- ─────────────────────────────────────────────────────────────────────
-- 1. CONTRATO -> ORDEM DE SERVICO
--
-- Nasce da assinatura. Fica no FILHO (a OS) e nao no pai, porque um contrato
-- pode gerar mais de uma OS ao longo da vida — troca de equipamento, segunda
-- placa — e o contrario obrigaria uma tabela de ligacao para o caso comum.
--
-- ON DELETE SET NULL: a OS e trabalho que ACONTECEU em campo. Apagar o
-- registro do contrato nao pode apagar a prova de que o tecnico foi ate la.
-- ─────────────────────────────────────────────────────────────────────
ALTER TABLE service_orders ADD COLUMN IF NOT EXISTS contract_id BIGINT NULL;
CREATE INDEX IF NOT EXISTS idx_service_orders_contract ON service_orders (contract_id);

-- ─────────────────────────────────────────────────────────────────────
-- 2. ORDEM DE SERVICO -> MONTAGEM
--
-- A v6.8.17 barrou a conclusao de OS de instalacao sem montagem, e escreveu no
-- codigo o motivo de a guarda ser grosseira: "a OS e a montagem NAO SE
-- CONHECEM — nao ha coluna ligando as duas, e a ativacao adivinha o vinculo
-- pelo `vehicle_id`". Adivinhar pelo veiculo erra em dois casos reais:
--
--   - troca de rastreador no mesmo veiculo (duas montagens, uma historica);
--   - segunda OS no mesmo veiculo (manutencao depois da instalacao).
--
-- Com a coluna, a ativacao pergunta "a montagem DESTA ordem", que e a pergunta
-- que ela sempre quis fazer.
--
-- ON DELETE SET NULL: a montagem e o equipamento FISICAMENTE instalado no
-- carro do cliente. Apagar a OS nao pode desmontar nada.
-- ─────────────────────────────────────────────────────────────────────
ALTER TABLE device_assignments ADD COLUMN IF NOT EXISTS service_order_id BIGINT NULL;
CREATE INDEX IF NOT EXISTS idx_device_assignments_os ON device_assignments (service_order_id);

-- ─────────────────────────────────────────────────────────────────────
-- 3. A FATURA PASSA A SABER QUE PERIODO COBRE
--
-- Ate aqui a fatura tinha `vencimento` — QUANDO o dinheiro deve entrar — e
-- nada dizendo POR QUAL PERIODO. Os dois se confundem no caso simples e se
-- separam exatamente no caso que importa: a primeira fatura de quem ativou no
-- dia 20 cobre onze dias e vence no dia 10 do mes seguinte.
--
-- Sem estas duas colunas o pro rata die da clausula 12.2 nao tem denominador,
-- e a conferencia "esta cobranca ja foi feita?" continuaria sendo deduzida da
-- data de vencimento, que e uma proxy que erra sempre que o vencimento muda.
-- ─────────────────────────────────────────────────────────────────────
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS periodo_inicio DATE NULL;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS periodo_fim    DATE NULL;
CREATE INDEX IF NOT EXISTS idx_invoices_competencia ON invoices (tenant_id, client_id, periodo_inicio);

-- ─────────────────────────────────────────────────────────────────────
-- 4. UMA PLACA, UM PLANO — o indice unico NAO esta aqui
--
-- Ele mora em `antes-do-push/03-plan-vehicle-uma-placa-um-plano.sql`, e nao
-- por capricho de organizacao: `prisma db push` RECUSA adicionar indice unico
-- a tabela que ja tem linhas, mesmo sem duplicata nenhuma, e o deploy nao usa
-- `--accept-data-loss` de proposito. Criado antes, o push encontra o que
-- esperava e nao propoe mudanca. Mesmo caminho de `platform_plans.referencia`.
--
-- Deltas desta pasta rodam DEPOIS do push, e por isso este nao serviria.
-- ─────────────────────────────────────────────────────────────────────
