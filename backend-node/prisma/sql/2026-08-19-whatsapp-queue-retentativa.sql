-- dialeto: mysql
--
-- Escrito quando o MariaDB era producao (ate 19/08/2026). Todo o conteudo
-- deste arquivo esta declarado nos DOIS schemas Prisma, entao uma instalacao
-- nova sobre PostgreSQL recebe a mesma estrutura pelo `prisma db push` — este
-- delta existe so para o banco MariaDB que ja estava de pe. Conferido em
-- 21/08/2026, coluna a coluna, contra schema.postgres.prisma.

-- Fila de WhatsApp: retentativa, motivo da falha e reserva do lote
--
-- MOTIVO
-- A fila existe desde a v4.3 e ate agora ninguem a consumia sozinho: quem
-- processava era `POST /automations/process-whatsapp-queue`, um clique de
-- admin, um tenant por vez. Esse processador tratava qualquer falha como
-- definitiva — provedor fora do ar por trinta segundos, e a mensagem virava
-- `status = 'erro'` para sempre, sem registro do motivo e sem ninguem para
-- tentar de novo. Como a regua de cobranca, o NPS pos-OS e a confirmacao D-1
-- da agenda todos terminam em `whatsapp_queue`, uma instabilidade curta do
-- provedor apagava silenciosamente a comunicacao daquele dia.
--
-- As tres colunas sao o que falta para um worker poder insistir:
--
--   `tentativas`        quantas vezes ja se tentou. E o que distingue "falhou
--                       agora" de "falhou tres vezes, desiste".
--   `erro`              o motivo da ultima falha. Sem ele, a mensagem parada
--                       nao explica por que parou, e a investigacao vira
--                       leitura de log do container. TEXT, igual ao de
--                       `sms_queue`, que ja resolveu esse mesmo problema.
--   `proxima_tentativa` quando vale tentar de novo. E o backoff: insistir de
--                       imediato contra um provedor caido so gasta o limite
--                       de requisicoes e atrasa as mensagens que iriam passar.
--                       NULL = pode ir agora, que e o certo para toda linha
--                       ja existente e para toda linha nova.
--
-- SOBRE O STATUS 'enviando'
-- Nenhuma coluna nova para isso: o worker reserva o lote gravando
-- `status = 'enviando'` antes de sair enviando, e so entao dispara. E o que
-- impede o tick seguinte — ou o clique manual do admin, que continua
-- existindo — de pegar a mesma mensagem e mandar duas vezes. Se o processo
-- morrer no meio, essas linhas ficariam presas nesse estado, entao o worker
-- comeca cada rodada devolvendo para `pendente` o que estiver `enviando` ha
-- mais tempo do que qualquer envio levaria.
--
-- O indice e o do worker: ele pergunta sempre "desta empresa, o que esta
-- pendente e ja pode ir?". Sem `proxima_tentativa` no indice, o filtro de
-- backoff viraria varredura das linhas pendentes a cada tick.
--
-- Aditivo e reaplicavel: nenhuma coluna existente muda, as tres novas aceitam
-- nulo ou tem default, e rodar duas vezes nao faz efeito na segunda. Os
-- `IF NOT EXISTS` sao do MariaDB — o banco desta instalacao (10.11) — e
-- evitam o bloco PREPARE/EXECUTE, que o driver do Prisma nao executa.

ALTER TABLE whatsapp_queue
  ADD COLUMN IF NOT EXISTS tentativas TINYINT UNSIGNED NOT NULL DEFAULT 0 AFTER status,
  ADD COLUMN IF NOT EXISTS erro TEXT NULL AFTER tentativas,
  ADD COLUMN IF NOT EXISTS proxima_tentativa DATETIME(3) NULL AFTER erro,
  ADD INDEX IF NOT EXISTS idx_wq_fila (tenant_id, status, proxima_tentativa);
