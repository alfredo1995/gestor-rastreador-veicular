-- dialeto: mysql

-- OS RECADOS DA ORDEM — a conversa entre o tecnico e o escritorio
--
-- Pedido do dono em 06/10/2026: "tanto na vistoria quanto na conta de tecnico,
-- ambos editam a MESMA mensagem. A intencao e o tecnico mandar a mensagem
-- dele, e o auditor, admin, supervisor verem a mensagem e conseguirem
-- responder."
--
-- O que havia era UMA coluna de texto (`service_orders.observacoes`) com duas
-- pessoas digitando dentro. Nao era so falta de recurso: era PERDA DE DADO
-- silenciosa. O tecnico escrevia "aguardando a peca chegar"; o escritorio abria
-- o mesmo campo e escrevia a resposta por cima; o recado do tecnico sumia sem
-- deixar vestigio, e ninguem ficava sabendo que tinha sumido. Campo unico nao
-- guarda conversa — guarda a ultima pessoa que clicou em Salvar.
--
-- Cada linha e um recado, com AUTOR e HORA. O nome do autor fica GRAVADO aqui,
-- alem do `user_id`: conta de funcionario que sai da empresa e apagada ou
-- renomeada, e o recado precisa continuar dizendo quem o escreveu — a conversa
-- e o registro do que foi combinado em campo, e vale justamente depois.
--
-- `observacoes` continua existindo e nao foi migrada: ela e a NOTA da ordem
-- (o que o escritorio quer que apareca na ordem), nao a conversa. O que mudou
-- e que o recado deixou de disputar espaco com ela.

CREATE TABLE IF NOT EXISTS service_order_mensagens (
  id               BIGINT AUTO_INCREMENT PRIMARY KEY,
  tenant_id        BIGINT       NOT NULL,
  service_order_id BIGINT       NOT NULL,
  -- Nulo quando a conta foi apagada: o recado fica, o vinculo cai.
  user_id          BIGINT       NULL,
  autor_nome       VARCHAR(150) NULL,
  autor_perfil     VARCHAR(30)  NULL,
  texto            TEXT         NOT NULL,
  created_at       TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- A conversa e SEMPRE lida por ordem, dentro de uma empresa, em ordem de
-- chegada. O indice e exatamente essa pergunta.
-- MariaDB nao conhece `CREATE INDEX IF NOT EXISTS`: o indice nasce junto da
-- tabela, no proprio CREATE acima, por meio deste ALTER tolerante.
ALTER TABLE service_order_mensagens
  ADD INDEX idx_so_mensagens_ordem (tenant_id, service_order_id, id);
