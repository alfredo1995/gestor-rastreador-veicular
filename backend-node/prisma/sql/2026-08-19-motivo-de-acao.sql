-- dialeto: mysql
--
-- Escrito quando o MariaDB era producao (ate 19/08/2026). Todo o conteudo
-- deste arquivo esta declarado nos DOIS schemas Prisma, entao uma instalacao
-- nova sobre PostgreSQL recebe a mesma estrutura pelo `prisma db push` — este
-- delta existe so para o banco MariaDB que ja estava de pe. Conferido em
-- 21/08/2026, coluna a coluna, contra schema.postgres.prisma.

-- Onde o motivo de inativar e de excluir passa a ser guardado
--
-- MOTIVO
-- O painel exige motivo para inativar e para excluir: o botao fica desabilitado
-- enquanto nao se escolhe um. Em ~21 telas (todas as que usam `CrudPage`) mais
-- Empresas, Planos da Plataforma e Veiculos, esse motivo era coletado e
-- DESCARTADO — a tela chamava `update(id, {status:'inativo'})` sem enviar o
-- campo. So Clientes gravava de verdade, em `client_status_history`.
--
-- Ou seja: a auditoria de inativacao existia na cabeca de quem operava, nao no
-- banco. Pior que nao pedir, porque quem pediu acredita que ficou registrado.
--
-- Uma tabela unica, e nao uma coluna em cada tabela:
-- o motivo e sempre a mesma coisa (quem, quando, por que, sobre qual
-- registro), e vinte tabelas com quatro colunas repetidas divergem na primeira
-- mudanca. `entidade` guarda o recurso da rota (`vehicles`, `chips`, ...), que
-- e o mesmo nome que o frontend ja usa.
--
-- `client_status_history` continua existindo e nao e tocada: ela tem colunas
-- proprias do ciclo de vida do cliente e e lida pela tela de historico.
--
-- Nao ha FK para `registro_id` de proposito: ele aponta para tabelas
-- diferentes conforme a `entidade`, e o registro precisa sobreviver a exclusao
-- daquilo que ele explica — que e justamente o caso mais importante.

CREATE TABLE IF NOT EXISTS motivos_de_acao (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tenant_id      BIGINT UNSIGNED NULL COMMENT 'nulo quando a acao e do super_admin',
  usuario_id     BIGINT UNSIGNED NULL,
  entidade       VARCHAR(60)     NOT NULL COMMENT 'recurso da rota: vehicles, chips, ...',
  registro_id    VARCHAR(40)     NOT NULL,
  acao           VARCHAR(20)     NOT NULL COMMENT 'inativar|excluir|reativar',
  motivo_tipo    VARCHAR(60)     NULL,
  motivo_detalhe TEXT            NULL,
  created_at     DATETIME(3)     NULL,
  PRIMARY KEY (id),
  KEY idx_motivos_entidade (tenant_id, entidade, registro_id),
  KEY idx_motivos_data (tenant_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
