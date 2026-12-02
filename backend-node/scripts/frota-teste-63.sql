-- Frota de TESTE para o mapa da empresa 63 (EMPRESA TESTE TECNICO LTDA).
--
-- ─── Por que este arquivo existe ─────────────────────────────────────────
-- A 63 e a unica empresa de teste em modo API, mas o demo.traccar so dá posicao
-- de UM aparelho (a placa RSA1T23). O mapa/Posicoes com um carro só nao deixa
-- sentir a usabilidade de uma FROTA — busca, várias linhas, mix de ignicao
-- ligada/desligada, "ver no mapa". Sem isso, testar de verdade exigiria abrir a
-- APOLLOSAT (cliente real, nao se toca — ver memory/nunca-testar-com-cliente-real).
--
-- Este seed cria 10 veiculos ficticios na 63, cada um com uma posicao em Sao
-- Paulo (uns em movimento, uns parados), para o mapa parecer uma operacao real.
--
-- ─── Como usar ────────────────────────────────────────────────────────────
-- Na VPS:
--   docker exec -i rastor-pg psql -U rastor -d rastor < frota-teste-63.sql
-- Idempotente: identifica a propria frota por `nome_plataforma='FIXTURE-MAPA-63'`,
-- apaga e recria. Rodar de novo "refresca" os horarios (a partir de agora).
--
-- ─── Cuidados ─────────────────────────────────────────────────────────────
-- * So mexe em tenant_id = 63. Os veiculos reais 4/5 nao sao tocados.
-- * `last_positions` e UPSERT por (tenant,veiculo) no sync — ele NAO apaga estes
--   veiculos (nao estao no demo.traccar), entao as posicoes fake sobrevivem.
-- * Estes veiculos NAO tem contrato, fatura nem comissao — sao só pontos no mapa.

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

-- Guarda: so roda se a 63 for a empresa de teste esperada.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM tenants WHERE id = 63 AND ambiente = 'producao' AND modo_operacao = 'api') THEN
    RAISE EXCEPTION 'Abortado: empresa 63 nao é a empresa de teste esperada neste banco.';
  END IF;
END $$;

-- Limpa a frota-fixture anterior (posicoes primeiro, por causa da FK).
DELETE FROM last_positions
 WHERE tenant_id = 63
   AND vehicle_id IN (SELECT id FROM vehicles WHERE tenant_id = 63 AND nome_plataforma = 'FIXTURE-MAPA-63');
DELETE FROM vehicles
 WHERE tenant_id = 63 AND nome_plataforma = 'FIXTURE-MAPA-63';

-- Cria a frota e a posicao de cada um, correlacionando pela placa.
WITH dados(placa, marca, modelo, cor, client_id, lat, lng, vel, ign, curso, endereco, min_atras) AS (
  VALUES
    ('FTC1A23','Fiat','Toro','Prata',        9, -23.5320, -46.6520, 48, 1,  90, 'Av. Paulista, 1500 - Bela Vista',              2),
    ('VWX2B45','Volkswagen','Saveiro','Branco',9,-23.5680, -46.6490,  0, 0,   0, 'R. Vergueiro, 3000 - Vila Mariana',           12),
    ('MBZ3C67','Mercedes-Benz','Sprinter','Branco',10,-23.5450,-46.6360,32,1, 180, 'Av. do Estado, 4200 - Mooca',                  1),
    ('HYU4D89','Hyundai','HR','Branco',      10, -23.5900, -46.6800,  0, 0,   0, 'R. Domingos de Morais, 2100 - Saúde',         25),
    ('FRD5E01','Ford','Cargo','Vermelho',     9, -23.5100, -46.6200, 61, 1, 270, 'Marginal Tietê - Ponte das Bandeiras',         3),
    ('CHV6F23','Chevrolet','S10','Preto',     9, -23.6100, -46.6600,  0, 0,   0, 'Av. Jabaquara, 1400 - Mirandópolis',          40),
    ('REN7G45','Renault','Master','Cinza',   10, -23.5550, -46.7300, 27, 1,  45, 'Av. Francisco Morato, 2500 - Butantã',         5),
    ('IVE8H67','Iveco','Daily','Branco',      9, -23.5300, -46.7900, 53, 1, 315, 'Rod. Raposo Tavares, km 14 - Vila Sônia',      2),
    ('SCA9I89','Scania','R450','Azul',       10, -23.4950, -46.6100, 74, 1, 135, 'Marginal Tietê, sentido Ayrton Senna',         1),
    ('TOY0J12','Toyota','Hilux','Prata',      9, -23.5780, -46.6120,  0, 0,   0, 'R. da Mooca, 3500 - Mooca',                   18)
),
novos AS (
  INSERT INTO vehicles
    (tenant_id, client_id, placa, marca, modelo, cor, tipo_veiculo, status, nome_plataforma, created_at, updated_at)
  SELECT 63, d.client_id, d.placa, d.marca, d.modelo, d.cor, 'caminhonete', 'ativo', 'FIXTURE-MAPA-63', (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')
  FROM dados d
  RETURNING id, placa
)
INSERT INTO last_positions
  (tenant_id, vehicle_id, latitude, longitude, velocidade, ignicao, curso, endereco, data_hora, created_at, updated_at)
SELECT 63, n.id, d.lat, d.lng, d.vel, d.ign, d.curso, d.endereco,
       (now() AT TIME ZONE 'UTC') - (d.min_atras * interval '1 minute'), (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')
FROM novos n
JOIN dados d ON d.placa = n.placa;

COMMIT;

-- Confere quantos veiculos-fixture e posicoes ficaram.
SELECT
  (SELECT count(*) FROM vehicles WHERE tenant_id = 63 AND nome_plataforma = 'FIXTURE-MAPA-63') AS veiculos_fixture,
  (SELECT count(*) FROM last_positions WHERE tenant_id = 63) AS posicoes_no_mapa;
