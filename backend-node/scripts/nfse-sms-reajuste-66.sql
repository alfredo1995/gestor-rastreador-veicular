-- Dado de TESTE para as tres telas que a empresa 66 deixava vazias:
-- NFS-e, SMS e Reajuste.
--
-- ─── Por que este arquivo existe ─────────────────────────────────────────
-- Em 09/10/2026 as listas do painel passaram a ser GRADE de cartoes, e o
-- roteiro `scripts/roteiros/conferir-listas-em-grade.mjs` conferiu isso em
-- producao, tela por tela. Tres telas nao puderam ser provadas por falta de
-- dado na 66: NFS-e (0 notas), SMS (0 envios) e Reajuste (1 linha).
--
-- "Tela sem dado passa na vistoria" e um defeito conhecido deste repositorio
-- (memory/vistoria-passa-tela-sem-dado): a lista vazia esconde o desenho, e
-- foi assim que quatro defeitos sobreviveram cinco semanas. Este seed da as
-- tres telas volume suficiente para a grade APARECER — e para o contador por
-- situacao ter o que contar.
--
-- ─── Como usar ────────────────────────────────────────────────────────────
-- Na VPS:
--   docker exec -i rastor-pg psql -U rastor -d rastor < nfse-sms-reajuste-66.sql
--
-- E IDEMPOTENTE: cada leva tem uma MARCA propria, apagada antes de reinserir.
--   * fiscal_notes e sms_queue -> `provider_id` começando em `fixture-66-`
--   * reajustes                -> `observacao = 'fixture de vistoria (seed 66)'`
-- Rodar de novo refresca as datas (tudo e relativo a `now()`), entao
-- "ha 2 dias" continua querendo dizer dois dias.
--
-- ─── Cuidados ─────────────────────────────────────────────────────────────
-- * So mexe em tenant_id = 66 (TESTE GERAL). Guarda no inicio aborta se a 66
--   nao for essa empresa.
-- * NFS-e e SMS: nenhum worker consome estas tabelas. O agendador nao tem job
--   de fila de SMS (quem envia e a tela, sob comando), e nota fiscal so nasce
--   por pedido explicito. Ou seja: isto NAO manda mensagem nem emite nota.
-- * A `retencao-de-dados` apaga `sms_queue` por IDADE — por isso as datas sao
--   recentes (ate 12 dias), e nao de meses atras.
-- * REAJUSTE mexe em `device_assignments.ativado_em` de oito placas, jogando a
--   ativacao para 14 e 26 meses atras: e a unica forma de uma placa virar
--   candidata (a consulta exige `ativado_em <= now() - 12 months`). Isso NAO
--   liga cobranca de nada: `faturas-recorrentes` so exige `ativado_em IS NOT
--   NULL`, e as 140 placas ativas da 66 ja estavam nessa condicao antes.
-- * `now() AT TIME ZONE 'UTC'` e nao `now()`: as colunas sao `timestamp` sem
--   fuso e o sistema grava UTC, mas a sessao do psql na VPS esta em
--   America/Sao_Paulo — `now()::timestamp` daria tres horas a menos que o
--   resto do banco chama de agora (memory/tres-relogios-vps-app-banco).

BEGIN;

-- ─── Guarda: a 66 e mesmo a TESTE GERAL? ─────────────────────────────────
DO $$
DECLARE nome text;
BEGIN
  SELECT t.empresa_nome INTO nome FROM tenants t WHERE t.id = 66;
  IF nome IS NULL THEN
    RAISE EXCEPTION 'nao existe tenant 66 neste banco — seed abortado';
  END IF;
  IF nome NOT ILIKE '%TESTE%' THEN
    RAISE EXCEPTION 'o tenant 66 aqui e "%" e nao uma empresa de teste — seed abortado', nome;
  END IF;
END $$;

-- =======================================================================
-- 1. NFS-e — sete notas, uma por situacao que a tela sabe pintar
-- =======================================================================
--
-- A familia do status e o que o contador da tela pergunta: emitida (verde),
-- em andamento (laranja), com problema (vermelho) e cancelada (cinza). Sem
-- as quatro, o contador nasce com tres zeros e nao prova nada.
--
-- `erro` preenchido na recusada de proposito: e a informacao mais util da
-- linha, e era a ultima coluna da tabela antiga.

DELETE FROM fiscal_notes WHERE tenant_id = 66 AND provider_id LIKE 'fixture-66-%';

INSERT INTO fiscal_notes (
  tenant_id, client_id, invoice_id, provider, provider_id, status,
  numero, valor, descricao_servico, competencia, periodo,
  pdf_url, xml_url, erro, excedente, created_at, updated_at
)
SELECT
  66,
  f.client_id,
  f.invoice_id,
  'asaas',
  'fixture-66-nfse-' || v.n,
  v.status,
  v.numero,
  v.valor,
  'Monitoramento e rastreamento veicular — mensalidade',
  date_trunc('month', (now() AT TIME ZONE 'UTC') - (v.meses || ' months')::interval)::date,
  to_char((now() AT TIME ZONE 'UTC') - (v.meses || ' months')::interval, 'YYYY-MM'),
  v.pdf_url,
  v.xml_url,
  v.erro,
  v.excedente,
  (now() AT TIME ZONE 'UTC') - (v.dias || ' days')::interval,
  (now() AT TIME ZONE 'UTC') - (v.dias || ' days')::interval
FROM (
  VALUES
    (1, 'AUTHORIZED',   '2026000412', 189.90::numeric, 0, 2,  0, 'https://painel.rastor.com.br/exemplo/nfse-412.pdf', 'https://painel.rastor.com.br/exemplo/nfse-412.xml', NULL::text),
    (2, 'AUTHORIZED',   '2026000411', 129.90::numeric, 0, 3,  0, 'https://painel.rastor.com.br/exemplo/nfse-411.pdf', 'https://painel.rastor.com.br/exemplo/nfse-411.xml', NULL),
    (3, 'AUTHORIZED',   '2026000398', 249.80::numeric, 1, 9,  1, 'https://painel.rastor.com.br/exemplo/nfse-398.pdf', 'https://painel.rastor.com.br/exemplo/nfse-398.xml', NULL),
    (4, 'SYNCHRONIZED', NULL,         159.90::numeric, 0, 1,  0, NULL, NULL, NULL),
    (5, 'SCHEDULED',    NULL,          99.90::numeric, 0, 0,  0, NULL, NULL, NULL),
    (6, 'ERROR',        NULL,         179.90::numeric, 0, 4,  0, NULL, NULL, 'Inscricao municipal do prestador nao localizada no cadastro da prefeitura (codigo 213). Confira a inscricao em "Dados exigidos pela prefeitura" e reenvie.'),
    (7, 'CANCELED',     '2026000377', 119.90::numeric, 1, 38, 1, 'https://painel.rastor.com.br/exemplo/nfse-377.pdf', NULL, NULL)
  ) AS v(n, status, numero, valor, excedente, dias, meses, pdf_url, xml_url, erro)
CROSS JOIN LATERAL (
  -- Cada nota pendurada numa fatura REAL da 66, para o cliente do cartao ser
  -- um cliente que existe. `ORDER BY i.id` + OFFSET da uma escolha estavel:
  -- rodar de novo pega as mesmas faturas.
  SELECT i.client_id, i.id AS invoice_id
    FROM invoices i
   WHERE i.tenant_id = 66 AND i.client_id IS NOT NULL
   ORDER BY i.id
   OFFSET (v.n - 1) LIMIT 1
) AS f;

-- =======================================================================
-- 2. SMS — nove envios, com entrega, falha e fila
-- =======================================================================
--
-- O contador da tela conta a JANELA carregada (os ultimos 50) e o titulo diz
-- isso. Para ele significar algo, a leva tem enviado, falha e pendente.
--
-- `erro` na falha e `entrega_status` no entregue: sao as duas pontas do que a
-- tela mostra embaixo do texto.

-- ── A tela de SMS so EXISTE se houver gateway cadastrado ────────────────
--
-- Medido em 09/10/2026: com as nove mensagens no banco, a tela continuava
-- mostrando "Gateway de SMS nao configurado" — ela inteira fica atras de
-- `status.configurado`, e sem integracao nem o historico aparece. (A de
-- WhatsApp faz o contrario: mostra o historico mesmo desconectada.)
--
-- Por isso a fixture cadastra um gateway de MENTIRA, e de proposito com uma
-- URL que nao resolve: assim a tela abre, o historico aparece, o cartao de
-- saldo cai no estado "saldo indisponivel" (que e um estado de verdade, e
-- precisa ser visto), e NENHUMA mensagem tem como sair daqui — nem por
-- engano, nem por clique. A regua da 66 esta desligada (`dunning_rules.ativo
-- = 0`), entao tambem nao ha quem tente mandar sozinho.
DELETE FROM tenant_integrations
 WHERE tenant_id = 66 AND tipo = 'sms' AND api_key LIKE 'tmx_fixture%';

INSERT INTO tenant_integrations (tenant_id, tipo, url, api_key, status, config_extra, created_at, updated_at)
SELECT 66, 'sms', 'https://sms-de-mentira.invalido', 'tmx_fixture_66_nao_envia', 'ativo',
       '{"remetente":"RASTOR TESTE"}',
       (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')
 WHERE NOT EXISTS (
   SELECT 1 FROM tenant_integrations WHERE tenant_id = 66 AND tipo = 'sms'
 );

DELETE FROM sms_queue WHERE tenant_id = 66 AND provider_id LIKE 'fixture-66-%';

INSERT INTO sms_queue (
  tenant_id, client_id, numero, cliente_nome, texto, status,
  provider_id, entrega_status, operadora, erro, enviado_em, created_at, updated_at
)
SELECT
  66,
  c.id,
  c.numero,
  c.nome,
  v.texto,
  v.status,
  'fixture-66-sms-' || v.n,
  v.entrega,
  v.operadora,
  v.erro,
  CASE WHEN v.status = 'pendente' THEN NULL
       ELSE (now() AT TIME ZONE 'UTC') - (v.horas || ' hours')::interval END,
  (now() AT TIME ZONE 'UTC') - (v.horas || ' hours')::interval - interval '2 minutes',
  (now() AT TIME ZONE 'UTC') - (v.horas || ' hours')::interval
FROM (
  VALUES
    (1, 'enviado',  'Sua mensalidade vence em 3 dias. Pague pelo link: rastor.com.br/f/8KQ2',                     'entregue'::text, 'Vivo'::text, NULL::text, 2),
    (2, 'enviado',  'Instalacao confirmada para amanha, das 9h as 11h. Qualquer coisa, responda este SMS.',        'entregue',   'Claro', NULL,  7),
    (3, 'enviado',  'Recebemos seu pagamento. Obrigado!',                                                          'entregue',   'TIM',   NULL, 20),
    (4, 'falha',    'Sua mensalidade esta em aberto desde ontem. Evite a suspensao: rastor.com.br/f/3HD9',          'rejeitado',  'Vivo',  'Numero fora de area de cobertura (DLR 4) — a operadora devolveu a mensagem', 26),
    (5, 'enviado',  'Tecnico a caminho. Previsao de chegada: 40 minutos.',                                          'entregue',   'Claro', NULL, 32),
    (6, 'falha',    'Confirmacao de agendamento da manutencao de sexta.',                                           'invalido',   NULL,    'Numero com 8 digitos no celular — falta o nono digito no cadastro do cliente', 50),
    (7, 'enviado',  'Seu contrato foi assinado com sucesso. A via em PDF esta no link que enviamos por WhatsApp.',   'entregue',   'TIM',   NULL, 74),
    (8, 'pendente', 'Pesquisa de satisfacao: de 0 a 10, quanto voce nos recomendaria? Responda com o numero.',       NULL,         NULL,    NULL,  1),
    (9, 'pendente', 'Lembrete: a vistoria anual do seu veiculo vence neste mes.',                                    NULL,         NULL,    NULL,  0)
  ) AS v(n, status, texto, entrega, operadora, erro, horas)
CROSS JOIN LATERAL (
  -- Cliente real da 66, com o telefone dele quando houver. Sem telefone no
  -- cadastro o SMS nunca teria saido — entao a fixture cai num numero de
  -- teste, e nao num numero de outra pessoa.
  SELECT cl.id, cl.nome,
         COALESCE(NULLIF(regexp_replace(COALESCE(cl.telefone, ''), '[^0-9]', '', 'g'), ''), '5511999990000') AS numero
    FROM clients cl
   WHERE cl.tenant_id = 66
   ORDER BY cl.id
   OFFSET (v.n - 1) LIMIT 1
) AS c(id, nome, numero);

-- =======================================================================
-- 3. REAJUSTE — as tres listas da tela
-- =======================================================================
--
-- A tela mostra tres listas, e cada uma precisa de uma condicao diferente:
--
--   a) A REAJUSTAR  -> placa ativa, ativado_em <= now() - 12 meses, com PLANO
--                      (o valor vigente sai do plano da placa) e sem reajuste
--                      que ja cubra o aniversario.
--   b) IMPEDIDAS    -> a mesma coisa, mas SEM plano: valor vigente zero, e a
--                      tela explica que o preco ainda sai do cadastro do
--                      cliente. E reajuste que o contrato autoriza e a empresa
--                      nao esta cobrando.
--   c) APLICADOS    -> historico na tabela `reajustes`.

-- ── (a) seis placas COM plano viram candidatas ──────────────────────────
--
-- Uma delas vai para 26 meses atras: com dois aniversarios vencidos a tela
-- mostra o selo "2 vencidos", e esse e o caso que a regra trata um de cada vez.
WITH escolhidas AS (
  SELECT da.id,
         row_number() OVER (ORDER BY da.id) AS pos
    FROM device_assignments da
    JOIN vehicles v ON v.id = da.vehicle_id AND v.tenant_id = da.tenant_id
    JOIN plan_vehicle pv ON pv.vehicle_id = v.id AND pv.tenant_id = v.tenant_id
    JOIN plans p ON p.id = pv.plan_id AND p.tenant_id = v.tenant_id AND p.valor > 0
   WHERE da.tenant_id = 66
     AND da.status = 'ativo'
     AND da.ativado_em IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM reajustes r WHERE r.tenant_id = 66 AND r.vehicle_id = da.vehicle_id)
   ORDER BY da.id
   LIMIT 6
)
UPDATE device_assignments da
   SET ativado_em = (now() AT TIME ZONE 'UTC')
                    - (CASE WHEN e.pos = 1 THEN 26 ELSE 13 + e.pos END || ' months')::interval
  FROM escolhidas e
 WHERE da.id = e.id AND da.tenant_id = 66;

-- ── (b) duas placas viram IMPEDIDAS: ativacao velha e nenhum plano ──────
--
-- "Impedida" nao e erro do sistema: e reajuste que o contrato autoriza e a
-- empresa NAO esta cobrando, porque o preco daquela placa ainda sai do
-- cadastro do cliente. Na 66 todas as placas tinham plano (159 de 162), entao
-- a fixture precisa CRIAR o caso — e cria nas duas ultimas placas por id, que
-- nenhum outro bloco deste arquivo usa.
--
-- Idempotente: na segunda rodada as mesmas duas continuam sendo as ultimas
-- por id e ja estao sem plano; o DELETE nao acha nada e o UPDATE repete a
-- mesma data.
WITH duas_ultimas AS (
  SELECT da.id, da.vehicle_id
    FROM device_assignments da
   WHERE da.tenant_id = 66
     AND da.status = 'ativo'
     AND da.ativado_em IS NOT NULL
   ORDER BY da.id DESC
   LIMIT 2
)
DELETE FROM plan_vehicle pv
 USING duas_ultimas u
 WHERE pv.tenant_id = 66 AND pv.vehicle_id = u.vehicle_id;

WITH duas_ultimas AS (
  SELECT da.id
    FROM device_assignments da
   WHERE da.tenant_id = 66
     AND da.status = 'ativo'
     AND da.ativado_em IS NOT NULL
   ORDER BY da.id DESC
   LIMIT 2
)
UPDATE device_assignments da
   SET ativado_em = (now() AT TIME ZONE 'UTC') - interval '15 months'
  FROM duas_ultimas u
 WHERE da.id = u.id AND da.tenant_id = 66;

-- ── (c) seis reajustes APLICADOS, em placas que nao estao nas listas acima ──
--
-- A janela de cada um e a de verdade: termina no mes ANTERIOR a vigencia
-- (o IPCA do mes corrente ainda nao foi publicado) e cobre 12 meses. Guardar
-- a janela e o par de valores e o que permite refazer a conta anos depois,
-- quando o cliente contestar o aumento.
DELETE FROM reajustes
 WHERE tenant_id = 66 AND observacao = 'fixture de vistoria (seed 66)';

INSERT INTO reajustes (
  tenant_id, vehicle_id, vigencia, janela_inicio, janela_fim,
  indice, variacao_pct, valor_anterior, valor_novo, observacao, created_at
)
SELECT
  66,
  a.vehicle_id,
  a.vigencia,
  (date_trunc('month', a.vigencia) - interval '12 months')::date,
  (date_trunc('month', a.vigencia) - interval '1 month')::date,
  'ipca',
  a.variacao,
  a.anterior,
  round(a.anterior * (1 + a.variacao / 100), 2),
  'fixture de vistoria (seed 66)',
  (now() AT TIME ZONE 'UTC') - (a.meses || ' months')::interval
FROM (
  SELECT
    da.vehicle_id,
    (date_trunc('month', (now() AT TIME ZONE 'UTC')) - (v.meses || ' months')::interval + interval '9 days')::date AS vigencia,
    v.variacao,
    v.anterior,
    v.meses
  FROM (
    VALUES (1, 4.62::numeric, 129.90::numeric, 1),
           (2, 4.62::numeric,  99.90::numeric, 2),
           (3, 3.88::numeric, 189.90::numeric, 4),
           (4, 3.88::numeric, 149.90::numeric, 5),
           (5, 4.21::numeric, 219.90::numeric, 8),
           (6, 4.21::numeric,  89.90::numeric, 11)
    ) AS v(n, variacao, anterior, meses)
  CROSS JOIN LATERAL (
    -- As ULTIMAS placas ativas, para nao coincidir com as seis candidatas
    -- escolhidas acima (que vem das primeiras por `da.id`).
    SELECT d.vehicle_id
      FROM device_assignments d
     WHERE d.tenant_id = 66 AND d.status = 'ativo'
     ORDER BY d.id DESC
     OFFSET (v.n + 1) LIMIT 1
  ) AS da(vehicle_id)
) AS a
-- O unico de (tenant, placa, vigencia) e um INDICE, e nao uma constraint
-- nomeada (veio de `prisma db push`): `ON CONFLICT ON CONSTRAINT` nao o
-- enxerga, e a lista de colunas enxerga.
ON CONFLICT (tenant_id, vehicle_id, vigencia) DO NOTHING;

-- ─── O que entrou ────────────────────────────────────────────────────────
SELECT 'fiscal_notes' AS tabela, count(*) FROM fiscal_notes WHERE tenant_id = 66
UNION ALL SELECT 'sms_queue', count(*) FROM sms_queue WHERE tenant_id = 66
UNION ALL SELECT 'reajustes', count(*) FROM reajustes WHERE tenant_id = 66
UNION ALL SELECT 'gateway de sms (fixture)', count(*) FROM tenant_integrations WHERE tenant_id = 66 AND tipo = 'sms'
UNION ALL SELECT 'placas candidatas (>12 meses)', count(*)
  FROM device_assignments
 WHERE tenant_id = 66 AND status = 'ativo'
   AND ativado_em <= (now() AT TIME ZONE 'UTC') - interval '12 months';

COMMIT;
