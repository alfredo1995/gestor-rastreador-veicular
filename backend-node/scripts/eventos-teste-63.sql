-- Acervo de eventos de TESTE para a empresa 63 (EMPRESA TESTE TECNICO LTDA).
--
-- ─── Por que este arquivo existe ─────────────────────────────────────────
-- A 63 e a unica empresa de teste em modo API, mas o feed dela (demo.traccar)
-- so emite POSICAO — nunca EVENTO. Resultado: a tela de Eventos no celular vive
-- vazia ("0 eventos"), e nao da para SENTIR a usabilidade (icones, cores,
-- agrupamento por dia, "carregar mais") sem abrir a APOLLOSAT — que e cliente
-- real e nao se toca (regra do dono, ver memory/nunca-testar-com-cliente-real).
--
-- Este seed resolve isso: da a 63 um historico CRIVEL e PERMANENTE de eventos,
-- para exercitar a tela no aparelho quando quiser, sem cliente real no meio.
--
-- ─── Como usar ────────────────────────────────────────────────────────────
-- Na VPS:
--   docker exec -i rastor-pg psql -U rastor -d rastor < eventos-teste-63.sql
-- Rode de novo quando quiser "refrescar" as datas: e IDEMPOTENTE — apaga a
-- propria leva (id_externo 900000..900999, faixa reservada a fixture) e reinsere
-- com os horarios recalculados a partir de agora.
--
-- ─── Cuidados ─────────────────────────────────────────────────────────────
-- * So mexe em tenant_id = 63. NAO toca em nenhum outro tenant.
-- * `data_hora` e relativo a agora (sempre no passado), entao Hoje/Ontem/data
--   sempre caem certo, independente do dia em que rodar.
-- * O sync-eventos real NAO apaga estas linhas (ele so INSERE o que a plataforma
--   manda); e demo.traccar nao manda evento, entao nao ha conflito.
-- * A faixa de id_externo 900000..900999 e desta fixture — nao a use para dado
--   de verdade.

-- ─── Por que `now() AT TIME ZONE 'UTC'` e nao `now()` ─────────────────────
-- As colunas de data sao `timestamp` SEM fuso, e todo o sistema as grava em
-- UTC (o Prisma converte o `Date` antes de mandar, e e assim que o
-- `sync-posicoes` deixa a hora no banco). Mas a sessao do PostgreSQL na VPS
-- esta em `America/Sao_Paulo`: `now()::timestamp` devolve a hora LOCAL, tres
-- horas atras do que o resto do banco chama de agora.
--
-- Medido em 01/10/2026 com uma fixture identica a esta: as posicoes entraram
-- no mapa marcando "ha 3 h", e o painel vermelho "As posicoes abaixo nao sao
-- as atuais" apareceu em cima de dado inserido naquele segundo. A fixture
-- estava errada; a tela, certa. Ver memory/tres-relogios-vps-app-banco.

BEGIN;

-- Guarda: aborta se os veiculos esperados nao forem da 63 (evita rodar num
-- banco onde os ids 4/5 pertencam a outra empresa).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vehicles WHERE id = 4 AND tenant_id = 63)
     OR NOT EXISTS (SELECT 1 FROM vehicles WHERE id = 5 AND tenant_id = 63) THEN
    RAISE EXCEPTION 'Abortado: veiculos 4/5 nao pertencem a empresa 63 neste banco.';
  END IF;
END $$;

-- Limpa a leva anterior desta fixture (idempotencia).
DELETE FROM tracking_events WHERE tenant_id = 63 AND id_externo BETWEEN 900000 AND 900999;

-- Reinsere. Cada linha: (veiculo, minutos_atras, tipo, descricao).
-- Os minutos espalham por ~3 dias: <~12h = Hoje, ~24-36h = Ontem, ~48h+ = data.
INSERT INTO tracking_events (tenant_id, vehicle_id, tipo, descricao, data_hora, created_at, id_externo)
SELECT 63,
       x.vehicle_id,
       x.tipo,
       x.descricao,
       (now() AT TIME ZONE 'UTC') - (x.min_atras * interval '1 minute'),
       (now() AT TIME ZONE 'UTC'),
       900000 + row_number() OVER (ORDER BY x.min_atras)
FROM (VALUES
  -- HOJE (RSA1T23 rodando)
  (4,   35, 'ignitionOff',     'ignitionOff'),
  (4,   90, 'alarm',           'alarme: powerCut'),
  (4,  150, 'deviceOverspeed', 'acima do limite de 80'),
  (4,  210, 'geofenceEnter',   'entrou na cerca 15702'),
  (4,  360, 'deviceOverspeed', 'acima do limite de 60'),
  (4,  480, 'ignitionOn',      'ignitionOn'),
  (5,  120, 'ignitionOff',     'ignitionOff'),   -- RSB2U45, para a visao "todos os veiculos"
  (5,  260, 'alarm',           'alarme: Bateria Baixa'),
  -- ONTEM
  (4, 1500, 'ignitionOff',     'ignitionOff'),
  (4, 1560, 'geofenceExit',    'saiu da cerca 15702'),
  (4, 1620, 'alarm',           'alarme: Vibrando'),
  (4, 1740, 'deviceOverspeed', 'acima do limite de 80'),
  (4, 1900, 'ignitionOn',      'ignitionOn'),
  (5, 1680, 'deviceOffline',   'deviceOffline'),
  -- ANTEONTEM
  (4, 2880, 'ignitionOff',     'ignitionOff'),
  (4, 2950, 'alarm',           'alarme: sos'),
  (4, 3040, 'geofenceEnter',   'entrou na cerca 15702'),
  (4, 3180, 'deviceOverspeed', 'acima do limite de 100'),
  (4, 3320, 'ignitionOn',      'ignitionOn'),
  (4, 3400, 'deviceOffline',   'deviceOffline'),
  (5, 3100, 'ignitionOff',     'ignitionOff'),
  (5, 3260, 'geofenceExit',    'saiu da cerca 15702')
) AS x(vehicle_id, min_atras, tipo, descricao);

COMMIT;

-- Confere quantas linhas a fixture deixou.
SELECT count(*) AS eventos_da_fixture
FROM tracking_events
WHERE tenant_id = 63 AND id_externo BETWEEN 900000 AND 900999;
