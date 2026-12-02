-- Acervo de respostas de NPS de TESTE para a empresa 63 (EMPRESA TESTE TECNICO LTDA).
--
-- ─── Por que este arquivo existe ─────────────────────────────────────────
-- Medido em producao em 01/10/2026: havia SETE pesquisas de NPS no banco
-- inteiro (63, 65 e 66) e ZERO respondidas. A tela de NPS, portanto, mostrava
-- score 0, nota media 0, distribuicao vazia e todos os cartoes cinzas de
-- "Pendente" — nenhuma das tres faixas (promotor, neutro, detrator) tinha como
-- aparecer, e e justamente a COR delas que a tela usa para comunicar.
--
-- Avaliar o desenho dessa tela sem resposta e como avaliar a tela de
-- Notificacoes com a tabela vazia: a vistoria automatica aprova (os elementos
-- estao la) e o olho nao ve nada. Ver memory/vistoria-passa-tela-sem-dado.
--
-- ─── Como usar ────────────────────────────────────────────────────────────
-- Na VPS:
--   docker exec -i rastor-pg psql -U rastor -d rastor < nps-teste-63.sql
-- IDEMPOTENTE: apaga a propria leva (tokens com o prefixo 'fixture63-') e
-- reinsere com as datas recalculadas a partir de agora.
--
-- ─── Cuidados ─────────────────────────────────────────────────────────────
-- * So mexe em tenant_id = 63. NAO toca em nenhum outro tenant.
-- * NAO mexe nas duas pesquisas REAIS da 63 (ids 9 e 10, geradas pelo fluxo de
--   OS em 29/09): elas continuam pendentes, que e o estado verdadeiro delas, e
--   servem de controle — se a fixture quebrar, da para ver a diferenca.
-- * Datas em `(now() AT TIME ZONE 'UTC')`. A coluna e `timestamp without time
--   zone` e o Prisma grava UTC nela, mas o Postgres do container roda com
--   TimeZone=America/Sao_Paulo: `now()` cru gravaria hora local, tres horas
--   deslocado. Ver memory/tres-relogios-vps-app-banco.
-- * O `token` e o que o cliente recebe no link publico (/portal/nps/:token).
--   Os desta leva comecam com 'fixture63-' E NAO SAO SECRETOS — nao use essa
--   forma para pesquisa de verdade.
-- * Cobre as TRES faixas, o pendente, e o caso "WhatsApp nao saiu" (o link
--   nunca chegou ao cliente, entao a falta de resposta nao e dele). Com uma
--   faixa de fora o print nao prova que a cor esta certa.

BEGIN;

-- Guarda: aborta se a 63 nao for a empresa de teste esperada.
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
  IF NOT EXISTS (SELECT 1 FROM clients WHERE id IN (9, 10) AND tenant_id = 63) THEN
    RAISE EXCEPTION 'Abortado: os clientes 9/10 nao pertencem a empresa 63 neste banco.';
  END IF;
END $$;

-- Limpa a propria leva (e so a propria: as pesquisas reais 9 e 10 ficam).
DELETE FROM nps_responses WHERE tenant_id = 63 AND token LIKE 'fixture63-%';

INSERT INTO nps_responses (tenant_id, client_id, service_order_id, token, nota, comentario, whatsapp_enviado, respondido_em, created_at) VALUES
  -- PROMOTORES (9-10): com e sem comentario, porque o cartao muda de altura.
  (63, 9, 7, 'fixture63-p10', 10,
   'Instalação rápida e o técnico explicou tudo. Já indiquei para dois amigos.',
   1, (now() AT TIME ZONE 'UTC') - interval '2 days',  (now() AT TIME ZONE 'UTC') - interval '2 days 4 hours'),
  (63, 10, 8, 'fixture63-p9', 9, NULL,
   1, (now() AT TIME ZONE 'UTC') - interval '4 days',  (now() AT TIME ZONE 'UTC') - interval '4 days 6 hours'),
  (63, 9, NULL, 'fixture63-p10b', 10,
   'Atendimento excelente, respondem no WhatsApp na hora.',
   1, (now() AT TIME ZONE 'UTC') - interval '9 days',  (now() AT TIME ZONE 'UTC') - interval '9 days 3 hours'),

  -- NEUTROS (7-8): a faixa cujo selo era amarelo ilegivel no tema claro.
  (63, 10, 7, 'fixture63-n8', 8,
   'Funciona bem, mas demorou uma semana para agendar a instalação.',
   1, (now() AT TIME ZONE 'UTC') - interval '6 days',  (now() AT TIME ZONE 'UTC') - interval '6 days 5 hours'),
  (63, 9, NULL, 'fixture63-n7', 7, NULL,
   1, (now() AT TIME ZONE 'UTC') - interval '13 days', (now() AT TIME ZONE 'UTC') - interval '13 days 2 hours'),

  -- DETRATOR (0-6): um so, de proposito — e o que faz o score sair de 100 e
  -- virar um numero que precisa ser lido.
  (63, 10, 8, 'fixture63-d4', 4,
   'O rastreador parou de enviar posição no segundo dia e levei três ligações para resolver.',
   1, (now() AT TIME ZONE 'UTC') - interval '11 days', (now() AT TIME ZONE 'UTC') - interval '11 days 7 hours'),

  -- PENDENTE com link ENVIADO: o cliente recebeu e nao respondeu.
  (63, 9, 7, 'fixture63-pend1', NULL, NULL,
   1, NULL, (now() AT TIME ZONE 'UTC') - interval '1 day'),

  -- PENDENTE com WhatsApp NAO ENVIADO: o caso que a tela precisa distinguir.
  -- O link nunca chegou, entao a falta de resposta nao e do cliente — e e por
  -- isso que o chip sai em VERMELHO, e nao no laranja de "aguardando".
  (63, 10, NULL, 'fixture63-pend2', NULL, NULL,
   0, NULL, (now() AT TIME ZONE 'UTC') - interval '3 days');

COMMIT;

-- Conferencia: a distribuicao que a tela vai desenhar.
SELECT
  CASE WHEN nota IS NULL THEN 'pendente'
       WHEN nota >= 9 THEN 'promotor'
       WHEN nota >= 7 THEN 'neutro'
       ELSE 'detrator' END AS faixa,
  count(*)
 FROM nps_responses
WHERE tenant_id = 63
GROUP BY 1
ORDER BY 1;
