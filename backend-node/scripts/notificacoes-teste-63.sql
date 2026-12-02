-- Acervo de NOTIFICACOES de teste para a empresa 63 (EMPRESA TESTE TECNICO LTDA).
--
-- ─── Por que este arquivo existe ─────────────────────────────────────────
-- A tabela `notifications` esta VAZIA em producao, em todas as empresas. Nao e
-- defeito: quem escreve nela e a regua de cobranca (que esta desligada por
-- decisao do dono, ver memory/financeiro-nunca-rodou) e a entrega de contrato.
--
-- O efeito colateral e que a tela de Notificacoes nunca teve o que mostrar — e
-- por isso passou de 25/08 a 10/2026 com QUATRO desencontros de campo sem
-- ninguem notar (o cabecalho de Notifications.jsx conta a historia). Tela que
-- existe nao prova comportamento que acontece, e tela sem dado nao se avalia:
-- o dono olhou a tela no celular, no login de instalador, e viu uma lista
-- vazia — nao o desenho.
--
-- Este seed da a 63 um historico CRIVEL e PERMANENTE de avisos, para exercitar
-- a tela no aparelho sem abrir a APOLLOSAT, que e cliente real e nao se toca
-- (regra do dono, ver memory/nunca-testar-com-cliente-real).
--
-- ─── Como usar ────────────────────────────────────────────────────────────
-- Na VPS:
--   docker exec -i rastor-pg psql -U rastor -d rastor < notificacoes-teste-63.sql
-- Rode de novo quando quiser "refrescar" as datas: e IDEMPOTENTE — apaga a
-- propria leva (assunto com o prefixo reservado abaixo) e reinsere com os
-- horarios recalculados a partir de agora.
--
-- ─── Cuidados ─────────────────────────────────────────────────────────────
-- * So mexe em tenant_id = 63. NAO toca em nenhum outro tenant.
-- * O TEXTO dos avisos vai ACENTUADO, ao contrario dos comentarios deste
--   arquivo: ele aparece na tela e num print, e 'Instalacao confirmada para
--   amanha' num cartao do painel le-se como descuido, nao como fixture.
-- * `created_at` e relativo a (now() AT TIME ZONE 'UTC'), sempre no passado,
--   entao "agora", "ha N min", "ontem" e a data sempre caem certo.
--
--   O `AT TIME ZONE 'UTC'` NAO e enfeite, e a primeira versao deste arquivo
--   errou: a coluna e `timestamp without time zone` e o Prisma grava UTC nela,
--   mas o Postgres do container roda com TimeZone=America/Sao_Paulo — `now()`
--   cru gravava a hora LOCAL, tres horas atras do que o painel entende. O
--   efeito na tela foi imediato e visivel: um aviso de QUATRO MINUTOS atras
--   apareceu como "ha 3 h". Ver memory/tres-relogios-vps-app-banco.
-- * A leva e identificada pelo campo `destinatario` = 'fixture@teste63.local'
--   nas de sistema e por telefone/e-mail da fixture nas outras. NAO use esses
--   enderecos para dado de verdade.
-- * Cobre os QUATRO canais do `z.enum` de notifications.routes.ts (whatsapp,
--   email, sms, sistema) e os TRES status (pendente, enviado, lido), porque e
--   exatamente o cruzamento que a tela colore — com um canal ou status de fora
--   o print nao prova que a cor esta certa.

BEGIN;

-- Guarda: aborta se a 63 nao for a empresa de teste esperada. Semear aviso em
-- empresa de cliente real seria dado inventado na caixa de entrada de alguem.
DO $$
DECLARE
  nome TEXT;
BEGIN
  SELECT empresa_nome INTO nome FROM tenants WHERE id = 63;
  IF nome IS NULL THEN
    RAISE EXCEPTION 'Abortado: empresa 63 nao existe neste banco.';
  END IF;
  IF nome NOT ILIKE '%TESTE%' THEN
    RAISE EXCEPTION 'Abortado: a empresa 63 deste banco e "%", que nao parece de teste.', nome;
  END IF;
END $$;

-- Limpa a propria leva (e so a propria).
DELETE FROM notifications
 WHERE tenant_id = 63
   AND destinatario IN (
     'fixture@teste63.local',
     '5585999990001',
     '5585999990002',
     'contato@teste63.local'
   );

INSERT INTO notifications (tenant_id, client_id, tipo, canal, assunto, mensagem, destinatario, status, created_at, updated_at) VALUES
  -- WhatsApp, na fila: o caso que a tela precisa distinguir de "enviado".
  -- "o cliente recebeu?" tem resposta diferente nos dois, e antes os dois
  -- apareciam com o mesmo crachá cinza.
  (63, NULL, 'whatsapp', 'whatsapp',
   'Contrato pronto para assinar',
   'Olá! Seu contrato de monitoramento está pronto. Toque no link para assinar pelo celular — leva menos de um minuto.',
   '5585999990001', 'pendente', (now() AT TIME ZONE 'UTC') - interval '4 minutes', (now() AT TIME ZONE 'UTC') - interval '4 minutes'),

  -- E-mail enviado hoje.
  (63, NULL, 'email', 'email',
   'Fatura de outubro disponível',
   'A fatura de outubro foi emitida e vence no dia 10. O PIX e o boleto estão no portal do cliente.',
   'contato@teste63.local', 'enviado', (now() AT TIME ZONE 'UTC') - interval '2 hours', (now() AT TIME ZONE 'UTC') - interval '2 hours'),

  -- SMS lido: prova o cartao "apagado", sem a borda grossa nem o ponto azul.
  (63, NULL, 'sms', 'sms',
   'Instalação confirmada para amanhã',
   'Sua instalação está confirmada para amanhã entre 9h e 11h. O técnico liga antes de sair.',
   '5585999990002', 'lido', (now() AT TIME ZONE 'UTC') - interval '7 hours', (now() AT TIME ZONE 'UTC') - interval '6 hours'),

  -- Sistema, enviado, de ontem: exercita o "ontem" do calculo de data.
  (63, NULL, 'sistema', 'sistema',
   'Rastreador sem comunicar há 24h',
   'O rastreador da placa ABC1D23 não envia posição desde ontem às 14h. Verificar alimentação e antena.',
   'fixture@teste63.local', 'enviado', (now() AT TIME ZONE 'UTC') - interval '1 day 3 hours', (now() AT TIME ZONE 'UTC') - interval '1 day 3 hours'),

  -- Sistema, pendente, de alguns dias atras: exercita "ha N dias" e mostra que
  -- aviso antigo pode continuar pendente (é o que o filtro "Nao lidas" acha).
  (63, NULL, 'sistema', 'sistema',
   'Chip com franquia quase estourada',
   'O chip 8955170000000012345 consumiu 92% do pacote de dados do mês. Trocar de pacote ou aguardar a virada.',
   'fixture@teste63.local', 'pendente', (now() AT TIME ZONE 'UTC') - interval '5 days', (now() AT TIME ZONE 'UTC') - interval '5 days'),

  -- WhatsApp lido, mais antigo: da corpo ao historico quando o filtro e "Todas".
  (63, NULL, 'whatsapp', 'whatsapp',
   'Pesquisa de satisfação',
   'Como foi o atendimento na sua instalação? Responda de 0 a 10 — leva dez segundos e nos ajuda muito.',
   '5585999990001', 'lido', (now() AT TIME ZONE 'UTC') - interval '12 days', (now() AT TIME ZONE 'UTC') - interval '11 days');

COMMIT;

-- Conferencia (nao faz parte da transacao): quantos ficaram, por canal e status.
SELECT canal, status, count(*)
  FROM notifications
 WHERE tenant_id = 63
 GROUP BY canal, status
 ORDER BY canal, status;
