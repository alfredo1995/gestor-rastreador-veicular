-- dialeto: postgres

-- O CONSERTO DO LEAD 76 QUE RODOU, FICOU VERDE E NAO MEXEU EM NADA
--
-- Este delta refaz o `2026-10-08-agendamento-que-a-tela-empurrou-postgres.sql`.
-- Aquele arquivo esta registrado em `schema_migrations` como aplicado, e
-- atualizou ZERO linhas. Medido em 09/10/2026: `client_leads.proxima_acao` do
-- lead 76 seguia em `2026-10-16 18:00:00-03` e `updated_at` em 02/10 — a linha
-- nunca foi tocada. O relatorio do dia 08 afirmou que estava corrigido.
--
-- ─── Por que nao pegou: literal sem fuso contra coluna COM fuso ─────
--
-- A coluna e `timestamp with time zone`. O `WHERE` de 08/10 comparava com
--
--     proxima_acao = timestamp '2026-10-16 21:00:00'
--
-- um literal SEM fuso, que o PostgreSQL resolve na zona da SESSAO. A sessao do
-- `rastor-pg` roda em `America/Sao_Paulo` (conferido com `SHOW TimeZone`), entao
-- o literal virou 21:00 **-03** — 00:00 UTC do dia 17 — e nunca igualou o valor
-- guardado, que e 21:00 **UTC**. Nenhum erro, nenhuma linha, nome gravado como
-- aplicado.
--
-- E a familia de [[configuracao-que-nao-faz-nada]], e a licao e de [[tres-relogios-vps-app-banco]]:
-- escrever o horario sem dizer o fuso faz o banco escolher um, e ele escolhe o
-- da sessao, que nao e o que estava na cabeca de quem escreveu.
--
-- Os outros deltas de 08/10 foram conferidos e sao os unicos a nao usar esse
-- padrao — os do telefone pegaram (sobrou 1 numero com 55 na frente em 1.311
-- leads da empresa 65, e e o do lead 1462, deixado errado de proposito).
--
-- ─── Duas defesas para nao repetir ──────────────────────────────────
--
-- 1. O literal agora e `timestamptz '... +00'`: o fuso esta ESCRITO, e nao
--    depende de onde a sessao esta.
-- 2. O bloco ESTOURA se nao achar a linha. Delta de conserto de dado que nao
--    encontra o alvo nao e sucesso — e exatamente o estado que levou dias para
--    ser percebido. "Ja esta certo" (18:00 UTC) continua passando, para que uma
--    restauracao de backup antigo + reaplicacao nao quebre o deploy.
--
-- ─── O horario, e de onde ele sai ───────────────────────────────────
--
-- A deriva era +3h a cada Salvar e a `trilha_de_auditoria` registra cada PUT. O
-- lead 76 tem DOIS PUT (02/10 14:22:47 e 21:17:41 UTC): gravado 16/10 21:00 UTC
-- = 18:00 em Sao Paulo na tela, um salto de 3h, logo **15:00** digitado.
--
-- O valor final nao distingue "preencheu no 1o Salvar e derivou no 2o" de
-- "preencheu so no 2o" — os dois dao 21:00 UTC. Quem decidiu foi o INTERVALO
-- entre os Salvar: os 15 leads com 2 Salvar e hora IMPOSSIVEL (derivaram sem
-- duvida) tem media de 419 min entre eles, todos acima de 30 min; o lead 76 tem
-- 415. Ele e do grupo que derivou.
--
-- ANA FABIA, estagio proposta, R$ 59,90, WhatsApp (11) 95984-0418, dona do lead
-- `driveseguros@hotmail.com` (empresa 65, DRIVE RASTREAMENTO). A tela mostrava
-- 16/10 as 18:00; passa a mostrar 15:00. Se a cliente confirmar 18:00, e uma
-- edicao na tela — e este comentario e o registro de por que mudou.
--
-- `updated_at` fica como esta de proposito: conserto de dado nao e trabalho
-- feito no lead, e bater a data mentiria para quem ordena por ela.

DO $$
DECLARE
  alteradas integer;
  ja_certo  boolean;
BEGIN
  UPDATE client_leads
     SET proxima_acao = proxima_acao - interval '3 hours'
   WHERE id = 76
     AND tenant_id = 65
     AND proxima_acao = timestamptz '2026-10-16 21:00:00+00';

  GET DIAGNOSTICS alteradas = ROW_COUNT;

  IF alteradas = 1 THEN
    RAISE NOTICE 'lead 76: agendamento corrigido de 18:00 para 15:00 (Sao Paulo)';
    RETURN;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM client_leads
     WHERE id = 76 AND tenant_id = 65
       AND proxima_acao = timestamptz '2026-10-16 18:00:00+00'
  ) INTO ja_certo;

  IF ja_certo THEN
    RAISE NOTICE 'lead 76: agendamento ja estava em 15:00 (Sao Paulo), nada a fazer';
    RETURN;
  END IF;

  -- Nem corrigiu nem estava certo: o alvo mudou de lugar. Estourar e o ponto
  -- deste delta — o antecessor ficou verde justamente aqui.
  RAISE EXCEPTION
    'lead 76: esperava achar proxima_acao em 2026-10-16 21:00 UTC e corrigir 1 linha; alteradas=%, valor atual=%',
    alteradas,
    (SELECT proxima_acao FROM client_leads WHERE id = 76 AND tenant_id = 65);
END $$;
