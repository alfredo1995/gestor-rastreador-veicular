-- CLIENTES, ORDENS DE SERVICO e AGENDA de TESTE para o tecnico da empresa 63.
--
-- ─── Por que este arquivo existe ─────────────────────────────────────────
-- A 63 (EMPRESA TESTE TECNICO LTDA) e onde o CELULAR do instalador e
-- exercitado. Ate 08/10/2026 ela tinha DUAS ordens, as duas `concluida` e as
-- duas no dia 23/09 — ou seja: a agenda do tecnico abria VAZIA todos os dias,
-- e "Minhas Ordens" nao tinha nada para abrir, iniciar nem concluir.
--
-- Agenda vazia nao reprova nem aprova nada. Nao da para sentir a ordem do dia,
-- a rota, o cartao de visita, o botao da conversa, nem o "o que eu faco
-- amanha" — e testar isso de verdade exigiria abrir a APOLLOSAT, que e cliente
-- real e nao se toca (ver memory/nunca-testar-com-cliente-real).
--
-- Este seed cria 8 clientes ficticios, 12 veiculos com rastreador e chip
-- montados, e 17 ordens atribuidas ao tecnico, espalhadas de 6 dias atras a
-- 6 dias a frente, com hora combinada e mistura de estados.
--
-- ─── Como usar ───────────────────────────────────────────────────────────
-- Na VPS:
--   docker exec -i rastor-pg psql -U rastor -d rastor < clientes-e-agenda-63.sql
--
-- Da maquina de desenvolvimento, sem copiar o arquivo:
--   ssh rastor-tec "docker exec -i rastor-pg psql -U rastor -d rastor" \
--     < backend-node/scripts/clientes-e-agenda-63.sql
--
-- Idempotente, e por isso REFRESCAVEL: as datas sao relativas a `current_date`,
-- entao rodar de novo apaga a leva anterior e remarca tudo a partir de hoje.
-- E assim que a agenda continua tendo "hoje" e "amanha" uma semana depois.
--
-- ─── O que ele NAO faz, de proposito ─────────────────────────────────────
-- * NAO grava `device_assignments.ativado_em`. E a unica linha que separa este
--   seed de uma COBRANCA: `faturas-recorrentes` fatura por
--   `status='ativo' AND ativado_em IS NOT NULL` (invoices/mensalidade.ts), e em
--   producao esse worker esta LIGADO. Em 30/08/2026 cobranca automatica em
--   massa chegou a cliente de verdade, e os telefones aqui sao inventados —
--   um (18) 99... inventado pertence a alguem. Ver
--   memory/financeiro-nunca-rodou e memory/simular-antes-de-ligar-worker.
--   Quem concluir uma ordem de instalacao pelo celular ativa a placa pelo
--   caminho de verdade, que e o teste; o seed nao ativa nada por atalho.
-- * NAO cria plano em `plan_vehicle` nem preenche `clients.valor_mensal` —
--   a segunda tranca da mesma porta.
-- * NAO resolve as coordenadas do endereco. `latitude`/`longitude` nascem
--   nulas porque a geocodificacao acontece no codigo, na gravacao da ordem
--   (modules/service-orders/mapa-do-atendimento.ts), e SQL nao passa por la.
--   A tela diz "sem mapa", que e honesto. Para desenhar o pino:
--   `node scripts/geocodificar-ordens.mjs` (cuidado com o 429 do
--   geocodificador — ver memory/geocodificador-429-marca-endereco-bom).
--
-- ─── Dois detalhes que ja produziram defeito ─────────────────────────────
-- 1. `data_agendada` e `timestamp` SEM fuso e a agenda busca o dia no
--    intervalo [00:00:00.000, 23:59:59.999] montado em UTC (`core/dates.ts`).
--    Entao o dia tem de entrar a MEIA-NOITE CRAVADA: `current_date + n` em
--    `timestamp` da exatamente isso. Hora do dia mora em `hora_agendada`
--    ('HH:MM'), e nao dentro da data — foi a hora enfiada no timestamp que
--    deixava a agenda do dia 07 abrindo "17:35, 11:01, 15:30".
-- 2. `data_inicio`/`data_conclusao` SAO instantes, e o sistema os grava em UTC.
--    Por isso levam `+ interval '3 hours'` sobre a hora local: a sessao do
--    PostgreSQL na VPS esta em America/Sao_Paulo, e sem a soma a conclusao
--    aparece tres horas no passado. Ver memory/tres-relogios-vps-app-banco.
--
-- ─── Caixa do cadastro ───────────────────────────────────────────────────
-- Texto de cadastro vai em MAIUSCULAS SEM ACENTO e e-mail em minusculas, que
-- e a regra que o servidor aplica em `core/caixa-do-cadastro.ts`. Dado semeado
-- fora dela faz "Sao Paulo" e "SAO PAULO" virarem duas cidades no relatorio.
--
-- CPF e CNPJ tem digito verificador que FECHA (conferido com a mesma conta de
-- `core/documento.ts`): documento invalido faria a tela recusar uma edicao de
-- telefone no cadastro semeado, e o gateway recusa para sempre.

BEGIN;

-- ─── Guarda 1: a empresa 63 e a de teste esperada NESTE banco ────────────
-- O mesmo arquivo pode ser apontado para o banco errado por um tunel SSH
-- esquecido (ver memory/suite-aponta-para-producao). Em outro banco, 63 pode
-- ser qualquer empresa — inclusive uma com cliente real.
DO $guarda$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM tenants
     WHERE id = 63 AND ambiente = 'producao' AND modo_operacao = 'api'
       AND empresa_nome ILIKE '%TESTE TECNICO%'
  ) THEN
    RAISE EXCEPTION 'Abortado: a empresa 63 deste banco nao e a EMPRESA TESTE TECNICO.';
  END IF;
END
$guarda$;

-- ─── Guarda 2: o tecnico tem UM cadastro de instalador, e so um ──────────
-- Um login em DOIS cadastros de instalador e defeito silencioso: o backend
-- resolve o instalador por `findFirst` sem ordem, escolhe um, e as ordens
-- atribuidas ao outro respondem 404 para o proprio tecnico. Ver
-- memory/vinculo-duplo-some-com-as-ordens. Semear ordens antes de conferir
-- isso seria semear metade delas num buraco.
DO $guarda$
DECLARE quantos int;
BEGIN
  SELECT count(*) INTO quantos
    FROM installers i JOIN users u ON u.id = i.user_id
   WHERE i.tenant_id = 63 AND u.email = 'tecnico.teste@rastor.com.br';
  IF quantos <> 1 THEN
    RAISE EXCEPTION 'Abortado: tecnico.teste tem % cadastros de instalador na 63 (esperado 1).', quantos;
  END IF;
END
$guarda$;

-- ─── Limpeza da leva anterior ────────────────────────────────────────────
-- A ordem importa pelas chaves estrangeiras, e os marcadores sao estes:
--   clients   -> id_externo entre 963001 e 963099
--   vehicles  -> nome_plataforma = 'FIXTURE-AGENDA-63'
--   devices   -> lote = 'FIXTURE-AGENDA-63'
--   chips     -> fornecedor = 'FIXTURE-AGENDA-63'
--   ordens    -> pertencem a um dos clientes acima
--
-- `clients.id_externo` e o marcador porque e a UNICA coluna de cliente que nao
-- aparece em tela nenhuma: usar `referencia` (campo do formulario) poria
-- "FIXTURE-AGENDA-63" na ficha de quem esta justamente testando a ficha.
-- A faixa 963xxx fica longe do que `sync-cadastros` grava ali — ele casa
-- cliente pelo id do GRUPO na plataforma (modules/sync/sync.routes.ts), que no
-- demo.traccar e numero de duas casas.
DELETE FROM service_order_mensagens
 WHERE tenant_id = 63
   AND service_order_id IN (
     SELECT id FROM service_orders
      WHERE tenant_id = 63
        AND client_id IN (SELECT id FROM clients WHERE tenant_id = 63 AND id_externo BETWEEN 963001 AND 963099));
DELETE FROM device_assignments
 WHERE tenant_id = 63
   AND vehicle_id IN (SELECT id FROM vehicles WHERE tenant_id = 63 AND nome_plataforma = 'FIXTURE-AGENDA-63');
DELETE FROM service_orders
 WHERE tenant_id = 63
   AND client_id IN (SELECT id FROM clients WHERE tenant_id = 63 AND id_externo BETWEEN 963001 AND 963099);
DELETE FROM chips   WHERE tenant_id = 63 AND fornecedor = 'FIXTURE-AGENDA-63';
DELETE FROM devices WHERE tenant_id = 63 AND lote = 'FIXTURE-AGENDA-63';
DELETE FROM last_positions
 WHERE tenant_id = 63
   AND vehicle_id IN (SELECT id FROM vehicles WHERE tenant_id = 63 AND nome_plataforma = 'FIXTURE-AGENDA-63');
DELETE FROM vehicles WHERE tenant_id = 63 AND nome_plataforma = 'FIXTURE-AGENDA-63';
DELETE FROM clients  WHERE tenant_id = 63 AND id_externo BETWEEN 963001 AND 963099;

-- ─── Os clientes ─────────────────────────────────────────────────────────
-- Presidente Prudente e regiao, que e a cidade do tecnico (installers.cidade):
-- rota de um dia que cruza o estado nao se testa, so se olha.
-- Mistura de PJ e PF de proposito — a ficha, o contrato e a NFS-e se comportam
-- diferente nos dois, e com so um tipo metade dos caminhos fica sem cobaia.
INSERT INTO clients
  (tenant_id, id_externo, nome, cpf_cnpj, telefone, whatsapp, email,
   endereco, numero_endereco, bairro, cidade, estado, cep, pais,
   tipo_cadastro, status, created_at, updated_at)
VALUES
  (63, 963001, 'TRANSPORTES AGUIA DOURADA LTDA', '41.287.356/0001-35', '(18) 3221-4410', '(18) 99741-4410', 'contato@aguiadourada.teste',
   'AVENIDA BRASIL', '2410', 'JARDIM BONGIOVANI', 'PRESIDENTE PRUDENTE', 'SP', '19050-320', 'Brasil', 'completo', 'ativo', (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')),
  (63, 963002, 'DISTRIBUIDORA VALE VERDE LTDA', '52.914.738/0001-68', '(18) 3222-8870', '(18) 99830-8870', 'compras@valeverde.teste',
   'RUA JOAQUIM NABUCO', '875', 'VILA MARCONDES', 'PRESIDENTE PRUDENTE', 'SP', '19030-140', 'Brasil', 'completo', 'ativo', (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')),
  (63, 963003, 'MARIA APARECIDA DOS SANTOS', '528.391.047-41', '(18) 3903-1120', '(18) 99612-1120', 'maria.santos@exemplo.teste',
   'RUA DAS ACACIAS', '132', 'JARDIM PAULISTA', 'PRESIDENTE PRUDENTE', 'SP', '19063-450', 'Brasil', 'completo', 'ativo', (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')),
  (63, 963004, 'JOSE CARLOS FERREIRA', '614.728.395-28', '(18) 3905-7745', '(18) 99755-7745', 'jc.ferreira@exemplo.teste',
   'AVENIDA WASHINGTON LUIZ', '1540', 'CENTRO', 'PRESIDENTE PRUDENTE', 'SP', '19010-090', 'Brasil', 'completo', 'ativo', (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')),
  (63, 963005, 'LOCADORA PRUDENTE VEICULOS LTDA', '63.025.841/0001-73', '(18) 3226-5500', '(18) 99726-5500', 'frota@locadoraprudente.teste',
   'AVENIDA MANOEL GOULART', '3200', 'VILA LIBERDADE', 'PRESIDENTE PRUDENTE', 'SP', '19013-600', 'Brasil', 'completo', 'ativo', (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')),
  (63, 963006, 'FRIGORIFICO SAO JUDAS LTDA', '74.138.952/0001-02', '(18) 3918-2200', '(18) 99918-2200', 'logistica@saojudas.teste',
   'RODOVIA RAPOSO TAVARES KM 561', 'S/N', 'DISTRITO INDUSTRIAL', 'PRESIDENTE PRUDENTE', 'SP', '19067-000', 'Brasil', 'completo', 'ativo', (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')),
  (63, 963007, 'ANA BEATRIZ LIMA', '739.154.826-09', '(18) 3907-3390', '(18) 99607-3390', 'ana.lima@exemplo.teste',
   'RUA TENENTE NICOLAU MAFFEI', '410', 'VILA FURQUIM', 'PRESIDENTE PRUDENTE', 'SP', '19025-700', 'Brasil', 'completo', 'ativo', (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')),
  (63, 963008, 'CONSTRUTORA HORIZONTE LTDA', '85.241.063/0001-92', '(18) 3229-9080', '(18) 99729-9080', 'obras@horizonteconstrutora.teste',
   'RUA DOUTOR JOSE FORIO', '288', 'PARQUE SAO MATHEUS', 'PRESIDENTE PRUDENTE', 'SP', '19060-280', 'Brasil', 'completo', 'ativo', (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC'));

-- ─── Os veiculos ─────────────────────────────────────────────────────────
-- `tipo_veiculo` vai nas grafias que `frontend/src/utils/tipoDoVeiculo.js`
-- RECONHECE (CARRO, CAMINHAO, MOTO, PICAPE, VAN...). Valor fora daquela lista
-- nao da erro: o cartao cai no reserva e desenha carro cinza para tudo — que e
-- exatamente o jeito de um dado faltando passar despercebido. A frota e mista
-- de proposito, para o icone e a cor do cartao terem o que mostrar.
INSERT INTO vehicles
  (tenant_id, client_id, placa, marca, modelo, cor, ano, ano_modelo,
   tipo, tipo_veiculo, status, nome_plataforma, created_at, updated_at)
SELECT 63, c.id, d.placa, d.marca, d.modelo, d.cor, d.ano, d.ano,
       'CARRO', d.tipo_veiculo, 'ativo', 'FIXTURE-AGENDA-63',
       (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')
  FROM (VALUES
    (963001, 'AGD4F18', 'VOLVO',         'FH 460',          'BRANCO',   '2022', 'CAMINHAO'),
    (963001, 'AGD5G29', 'SCANIA',        'R 450',           'CINZA',    '2021', 'CAMINHAO'),
    (963002, 'VLV7H31', 'MERCEDES-BENZ', 'ACCELO 1016',     'BRANCO',   '2023', 'CAMINHAO'),
    (963002, 'VLV8J42', 'FIAT',          'FIORINO',         'VERMELHO', '2020', 'VAN'),
    (963003, 'MAS2K53', 'HONDA',         'CIVIC',           'PRATA',    '2019', 'CARRO'),
    (963004, 'JCF3L64', 'YAMAHA',        'FAZER 250',       'AZUL',     '2021', 'MOTO'),
    (963005, 'LPV6M75', 'CHEVROLET',     'ONIX',            'BRANCO',   '2024', 'CARRO'),
    (963005, 'LPV9N86', 'HYUNDAI',       'HB20',            'PRETO',    '2023', 'CARRO'),
    (963006, 'FSJ1P97', 'VOLKSWAGEN',    'DELIVERY 11.180', 'BRANCO',   '2022', 'CAMINHAO'),
    (963007, 'ABL4Q08', 'RENAULT',       'KWID',            'VERDE',    '2022', 'CARRO'),
    (963008, 'CHZ5R19', 'TOYOTA',        'HILUX',           'PRATA',    '2023', 'PICAPE'),
    (963008, 'CHZ6S21', 'FORD',          'RANGER',          'CINZA',    '2021', 'PICAPE')
  ) AS d(ext, placa, marca, modelo, cor, ano, tipo_veiculo)
  JOIN clients c ON c.tenant_id = 63 AND c.id_externo = d.ext;

-- ─── Rastreador + chip + montagem ────────────────────────────────────────
-- Os 12 veiculos saem montados porque e a GESTAO que monta o conjunto, nunca o
-- tecnico — no celular ele CONFERE o IMEI e o ICCID contra o aparelho que esta
-- na mao, e leva 403 em `vehicle-assembly`. Ver memory/tecnico-so-confere-nao-monta.
-- Sem montagem, a tela de conferencia nao tem o que comparar e a ordem de
-- instalacao nem conclui (`exigeMontagem` em tipo-de-servico.catalogo.ts).
--
-- `ativado_em` fica NULO em todas. Ver o cabecalho: e a tranca da cobranca.
WITH kit(placa, imei, iccid, linha, operadora, modelo, fabricante) AS (VALUES
    ('AGD4F18', '867440060000101', '89550312345679020001', '5518999770001', 'VIVO',  'GT06N',   'CONCOX'),
    ('AGD5G29', '867440060000102', '89550312345679020002', '5518999770002', 'VIVO',  'GT06N',   'CONCOX'),
    ('VLV7H31', '867440060000103', '89550312345679020003', '5518999770003', 'CLARO', 'ST310U',  'SUNTECH'),
    ('VLV8J42', '867440060000104', '89550312345679020004', '5518999770004', 'CLARO', 'ST310U',  'SUNTECH'),
    ('MAS2K53', '867440060000105', '89550312345679020005', '5518999770005', 'TIM',   'JM-VL01', 'JIMI'),
    ('JCF3L64', '867440060000106', '89550312345679020006', '5518999770006', 'TIM',   'JM-VL01', 'JIMI'),
    ('LPV6M75', '867440060000107', '89550312345679020007', '5518999770007', 'VIVO',  'GT06N',   'CONCOX'),
    ('LPV9N86', '867440060000108', '89550312345679020008', '5518999770008', 'VIVO',  'GT06N',   'CONCOX'),
    ('FSJ1P97', '867440060000109', '89550312345679020009', '5518999770009', 'CLARO', 'ST310U',  'SUNTECH'),
    ('ABL4Q08', '867440060000110', '89550312345679020010', '5518999770010', 'TIM',   'GT06N',   'CONCOX'),
    ('CHZ5R19', '867440060000111', '89550312345679020011', '5518999770011', 'VIVO',  'ST310U',  'SUNTECH'),
    ('CHZ6S21', '867440060000112', '89550312345679020012', '5518999770012', 'VIVO',  'GT06N',   'CONCOX')
),
novos_devices AS (
  INSERT INTO devices
    (tenant_id, imei, modelo, fabricante, tecnologia, com_chip, lote, status, created_at, updated_at)
  SELECT 63, k.imei, k.modelo, k.fabricante, '4G', 1, 'FIXTURE-AGENDA-63', 'instalado',
         (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')
    FROM kit k
  RETURNING id, imei
),
novos_chips AS (
  INSERT INTO chips
    (tenant_id, device_id, iccid, numero, linha, telefone, operadora, apn, fornecedor, status, created_at, updated_at)
  SELECT 63, d.id, k.iccid, k.linha, k.linha, k.linha, k.operadora, 'virtueyes.com.br',
         'FIXTURE-AGENDA-63', 'em_uso', (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')
    FROM kit k JOIN novos_devices d ON d.imei = k.imei
  RETURNING id, iccid
)
INSERT INTO device_assignments
  (tenant_id, device_id, vehicle_id, chip_id, data_instalacao, ativado_em, status, created_at, updated_at)
SELECT 63, d.id, v.id, ch.id, current_date - 30, NULL, 'ativo',
       (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')
  FROM kit k
  JOIN novos_devices d  ON d.imei  = k.imei
  JOIN novos_chips   ch ON ch.iccid = k.iccid
  JOIN vehicles      v  ON v.tenant_id = 63 AND v.placa = k.placa;

-- ─── As ordens de servico ────────────────────────────────────────────────
-- `dia` e relativo a HOJE: negativo e passado (historico para o tecnico ver o
-- que ja fez), zero e o dia de hoje, positivo e o que vem. E o que faz a tela
-- "Minhas Ordens" e a agenda terem as tres coisas ao mesmo tempo.
--
-- A ultima ordem entra SEM HORA de proposito: a agenda ordena por dia e depois
-- por `hora_agendada`, e a ordem sem relogio tem de cair no FIM da lista. Sem
-- um caso assim no banco, essa regra nao tem como ser conferida na tela.
--
-- Todos os sete tipos do catalogo aparecem, porque o tipo decide o que a
-- conclusao faz com a cobranca (nova / herda / nao mexe) e tambem se ela EXIGE
-- montagem — e um seed com instalacao so exercita um terco disso.
WITH agenda(placa, tipo, dia, hora, estado, valor, problema, obs, no_ponto) AS (VALUES
    -- Passado: o historico do tecnico.
    ('AGD4F18', 'instalacao',        -6, '08:00', 'concluida',    350.00, 'INSTALACAO DO RASTREADOR NA FROTA NOVA',                 'CLIENTE ACOMPANHOU A INSTALACAO E ASSINOU NO LOCAL.',     false),
    ('AGD5G29', 'instalacao',        -4, '13:30', 'concluida',    350.00, 'INSTALACAO DO RASTREADOR NA FROTA NOVA',                 'SEGUNDO CAMINHAO DA MESMA FROTA.',                        false),
    ('MAS2K53', 'manutencao',        -2, '09:00', 'concluida',    120.00, 'RASTREADOR SEM COMUNICAR DESDE SABADO',                  'CHICOTE REMENDADO. TROCADO E TESTADO NO LOCAL.',          true),
    ('JCF3L64', 'vistoria',          -2, '15:00', 'cancelada',     80.00, 'VISTORIA ANUAL DA MOTO',                                 'CLIENTE PEDIU PARA REMARCAR. NAO COMPARECEU.',            true),
    ('VLV7H31', 'instalacao',        -1, '10:00', 'concluida',    300.00, 'INSTALACAO EM CAMINHAO DE ENTREGA',                      'INSTALADO ATRAS DO PAINEL, ALIMENTACAO DIRETA.',          false),
    -- Hoje.
    ('LPV6M75', 'instalacao',         0, '08:00', 'em_andamento', 280.00, 'INSTALACAO EM CARRO DE LOCACAO',                         'PRIMEIRO DA LEVA DE DOIS. CLIENTE PEDIU DISCRICAO.',      false),
    ('LPV9N86', 'instalacao',         0, '10:30', 'agendada',     280.00, 'INSTALACAO EM CARRO DE LOCACAO',                         'SEGUNDO DA MESMA LEVA, MESMO ENDERECO.',                  false),
    ('VLV8J42', 'manutencao',         0, '13:30', 'agendada',     120.00, 'RASTREADOR PERDE SINAL AO LIGAR O AR',                   'SUSPEITA DE MAU CONTATO NO POSITIVO.',                    false),
    ('ABL4Q08', 'suporte_tecnico',    0, '15:00', 'agendada',      60.00, 'CLIENTE NAO CONSEGUE ENTRAR NO APLICATIVO',              'ORIENTAR NO LOCAL E CONFERIR O CADASTRO.',                false),
    -- Amanha.
    ('CHZ5R19', 'instalacao',         1, '08:30', 'agendada',     300.00, 'INSTALACAO EM PICAPE DA OBRA',                           'OBRA NA ZONA NORTE. ENTRAR PELO PORTAO DE SERVICO.',      false),
    ('CHZ6S21', 'troca_equipamento',  1, '11:00', 'agendada',     150.00, 'RASTREADOR COM FALHA INTERMITENTE, TROCAR O APARELHO',   'A PLACA JA ESTA ATIVA. NAO REINICIAR A VIGENCIA.',        false),
    ('FSJ1P97', 'manutencao',         1, '14:00', 'agendada',     120.00, 'BLOQUEIO NAO RESPONDE AO COMANDO',                       'CONFERIR O RELE E O CHICOTE DE BLOQUEIO.',                false),
    -- Depois de amanha.
    ('AGD4F18', 'vistoria',           2, '09:00', 'agendada',      80.00, 'VISTORIA SEMESTRAL DA FROTA',                            'CONFERIR IMEI, ICCID E POSICAO DE CADA APARELHO.',        true),
    ('MAS2K53', 'migracao',           2, '16:00', 'agendada',     100.00, 'CLIENTE VEM DE OUTRA RASTREADORA, APONTAR PARA A NOSSA', 'APARELHO JA ESTA NO CARRO. PODE NAO PRECISAR DE VISITA.', false),
    -- Resto da semana.
    ('VLV7H31', 'manutencao',         3, '10:00', 'agendada',     120.00, 'REVISAO DA INSTALACAO FEITA NA SEMANA PASSADA',          'CLIENTE PEDIU CONFERENCIA ANTES DA VIAGEM.',              false),
    ('JCF3L64', 'vistoria',           4, '08:00', 'agendada',      80.00, 'VISTORIA ANUAL DA MOTO, REMARCADA',                      'REMARCACAO DA ORDEM CANCELADA NA SEGUNDA.',               true),
    -- Sem hora combinada: tem de cair no FIM da lista do dia.
    ('ABL4Q08', 'retirada',           6, NULL,    'aberta',       100.00, 'CLIENTE ENCERROU O CONTRATO, RETIRAR O EQUIPAMENTO',     'HORA AINDA NAO COMBINADA COM O CLIENTE.',                 false)
)
INSERT INTO service_orders
  (tenant_id, numero_os, tipo_servico, client_id, vehicle_id, device_id,
   installation_point_id, seller_id, installer_id, endereco, valor,
   descricao_problema, observacoes, status,
   data_agendada, hora_agendada, data_inicio, data_conclusao, created_at, updated_at)
SELECT
  63,
  -- Nulo agora; o numero sai do proprio id logo abaixo, no formato que
  -- `service-orders.service.ts` gera (prefixo + id em seis casas).
  NULL,
  a.tipo,
  v.client_id,
  v.id,
  da.device_id,
  -- No ponto da empresa (oficina) ou no endereco do cliente. Os dois existem
  -- na vida real, e o relatorio de instalacoes por ponto so tem o que mostrar
  -- se houver ordem atribuida a um ponto.
  CASE WHEN a.no_ponto THEN (SELECT id FROM installation_points WHERE tenant_id = 63 ORDER BY id LIMIT 1) END,
  (SELECT id FROM sellers WHERE tenant_id = 63 ORDER BY id LIMIT 1),
  (SELECT i.id FROM installers i JOIN users u ON u.id = i.user_id
    WHERE i.tenant_id = 63 AND u.email = 'tecnico.teste@rastor.com.br'),
  CASE WHEN a.no_ponto
       THEN (SELECT endereco FROM installation_points WHERE tenant_id = 63 ORDER BY id LIMIT 1)
       ELSE c.endereco || ', ' || c.numero_endereco || ' - ' || c.bairro || ' - ' || c.cidade || '/' || c.estado
  END,
  a.valor,
  a.problema,
  a.obs,
  a.estado,
  -- MEIA-NOITE CRAVADA. Ver o detalhe 1 do cabecalho.
  (current_date + a.dia)::timestamp,
  a.hora,
  -- Iniciada: o relogio combinado, convertido para UTC (+3h). Ver detalhe 2.
  CASE WHEN a.estado IN ('concluida', 'em_andamento')
       THEN (current_date + a.dia)::timestamp + a.hora::interval + interval '3 hours' END,
  -- Concluida: duas horas depois de iniciada, que e a duracao tipica da visita.
  CASE WHEN a.estado = 'concluida'
       THEN (current_date + a.dia)::timestamp + a.hora::interval + interval '5 hours' END,
  (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')
FROM agenda a
JOIN vehicles v ON v.tenant_id = 63 AND v.placa = a.placa
JOIN clients  c ON c.id = v.client_id
LEFT JOIN device_assignments da
       ON da.tenant_id = 63 AND da.vehicle_id = v.id AND da.status = 'ativo';

-- O numero da ordem, no mesmo formato que a criacao pela API produz.
UPDATE service_orders
   SET numero_os = 'OS-' || lpad(id::text, 6, '0')
 WHERE tenant_id = 63 AND numero_os IS NULL;

-- ─── Recados, para o botao da conversa ter numero ────────────────────────
-- Botao de conversa sem numero nao diz se ha algo para ler, e abrir conversa
-- vazia por engano ensina a ignorar o botao. Uma linha por mensagem, com autor
-- gravado — campo unico de texto nao guarda conversa: a resposta apagaria o
-- recado anterior sem erro e sem historico. Ver memory/campo-unico-nao-guarda-conversa.
INSERT INTO service_order_mensagens
  (tenant_id, service_order_id, user_id, autor_nome, autor_perfil, texto, created_at)
SELECT 63, so.id, u.id, u.nome, u.perfil, m.texto, (now() AT TIME ZONE 'UTC') - m.atras
  FROM (VALUES
    ('CHZ5R19', 'admin.tecteste@rastor.com.br', 'CLIENTE PEDIU PARA LIGAR ANTES DE SAIR. A PORTARIA DA OBRA FECHA AS 17H.',   interval '3 hours'),
    ('CHZ5R19', 'tecnico.teste@rastor.com.br',  'LIGUEI, CONFIRMADO PARA O HORARIO. LEVO O CHICOTE EXTRA.',                   interval '2 hours'),
    ('VLV8J42', 'admin.tecteste@rastor.com.br', 'SE FOR MAU CONTATO NO POSITIVO, TROCA O TERMINAL E NAO O APARELHO.',         interval '90 minutes'),
    ('VLV8J42', 'tecnico.teste@rastor.com.br',  'ENTENDIDO. SE PRECISAR DE APARELHO NOVO EU AVISO POR AQUI.',                 interval '30 minutes')
  ) AS m(placa, email, texto, atras)
  JOIN users u ON u.tenant_id = 63 AND u.email = m.email
  JOIN vehicles v ON v.tenant_id = 63 AND v.placa = m.placa
  JOIN service_orders so ON so.tenant_id = 63 AND so.vehicle_id = v.id
   AND so.status IN ('agendada', 'em_andamento')
   AND so.data_agendada >= current_date::timestamp;

COMMIT;

-- ─── Conferencia ─────────────────────────────────────────────────────────
SELECT
  (SELECT count(*) FROM clients  WHERE tenant_id = 63 AND id_externo BETWEEN 963001 AND 963099) AS clientes,
  (SELECT count(*) FROM vehicles WHERE tenant_id = 63 AND nome_plataforma = 'FIXTURE-AGENDA-63') AS veiculos,
  (SELECT count(*) FROM devices  WHERE tenant_id = 63 AND lote = 'FIXTURE-AGENDA-63')            AS rastreadores,
  (SELECT count(*) FROM chips    WHERE tenant_id = 63 AND fornecedor = 'FIXTURE-AGENDA-63')      AS chips,
  (SELECT count(*) FROM device_assignments da JOIN vehicles v ON v.id = da.vehicle_id
    WHERE da.tenant_id = 63 AND v.nome_plataforma = 'FIXTURE-AGENDA-63')                         AS montagens,
  (SELECT count(*) FROM device_assignments da JOIN vehicles v ON v.id = da.vehicle_id
    WHERE da.tenant_id = 63 AND v.nome_plataforma = 'FIXTURE-AGENDA-63'
      AND da.ativado_em IS NOT NULL)                                                             AS ativadas_deve_ser_zero;

-- A agenda do tecnico, dia por dia, na MESMA ordem em que a tela mostra
-- (`modules/agenda/consulta-do-dia.ts`): por dia, e dentro do dia por hora,
-- com a ordem sem relogio no fim.
SELECT so.data_agendada::date AS dia,
       COALESCE(so.hora_agendada, '--:--') AS hora,
       so.numero_os, so.tipo_servico, so.status,
       v.placa, c.nome AS cliente,
       (SELECT count(*) FROM service_order_mensagens m
         WHERE m.service_order_id = so.id AND m.tenant_id = 63) AS recados
  FROM service_orders so
  JOIN clients c ON c.id = so.client_id
  LEFT JOIN vehicles v ON v.id = so.vehicle_id
 WHERE so.tenant_id = 63
   AND c.id_externo BETWEEN 963001 AND 963099
 ORDER BY DATE(so.data_agendada) ASC, (so.hora_agendada IS NULL) ASC,
          so.hora_agendada ASC, so.id ASC;
