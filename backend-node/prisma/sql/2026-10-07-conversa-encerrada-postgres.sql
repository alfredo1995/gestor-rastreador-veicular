-- dialeto: postgres

-- ENCERRAR A CONVERSA DA ORDEM — a combinacao esta fechada, nao se escreve mais
--
-- Pedido do dono em 07/10/2026: "a parte da mensagem e para encerrar a conversa
-- e nao poder mais mandar mensagem".
--
-- A conversa da ordem (`service_order_mensagens`, de 06/10) nasceu sem fim: o
-- tecnico e o escritorio podiam escrever para sempre, inclusive meses depois,
-- inclusive em ordem ja concluida. Isso e bom enquanto o assunto esta aberto e
-- vira problema quando ele fecha: o que foi COMBINADO ali e o registro do
-- servico, e registro que qualquer um pode continuar alterando nao serve de
-- prova de nada.
--
-- Encerrar nao apaga nem esconde: a conversa inteira continua a vista, com
-- autor e hora. O que muda e que a porta de ESCRITA fecha.
--
-- `conversa_encerrada_nome` fica gravado ao lado do `conversa_encerrada_por`
-- pelo mesmo motivo de `service_order_mensagens.autor_nome`: conta de
-- funcionario que sai da empresa e apagada ou renomeada, e "quem encerrou"
-- precisa continuar respondido depois disso — e justamente depois que alguem
-- pergunta por que a conversa foi fechada.
--
-- Reabrir e voltar as tres colunas para nulo. Nao ha historico de quantas vezes
-- a conversa foi fechada, e e decisao: o que importa e o estado de agora e quem
-- o colocou. Quem precisar auditar tem a trilha de auditoria.

ALTER TABLE service_orders ADD COLUMN IF NOT EXISTS conversa_encerrada_em TIMESTAMP NULL;
ALTER TABLE service_orders ADD COLUMN IF NOT EXISTS conversa_encerrada_por BIGINT NULL;
ALTER TABLE service_orders ADD COLUMN IF NOT EXISTS conversa_encerrada_nome VARCHAR(150) NULL;
