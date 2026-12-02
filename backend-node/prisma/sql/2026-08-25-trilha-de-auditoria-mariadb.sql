-- dialeto: mysql

-- A mesma trilha de auditoria do arquivo irmao, para o MariaDB.
--
-- O porque da tabela, e a decisao de guardar NOME de campo e nunca valor,
-- estao escritos uma vez so em `2026-08-25-trilha-de-auditoria.sql`. Aqui fica
-- so o motivo de haver dois arquivos.
--
-- ─── Por que nao deu para usar `-- dialeto: ambos` ───────────────────
--
-- Chave primaria auto-incrementada nao se escreve igual nos dois bancos:
-- `BIGSERIAL` no PostgreSQL, `BIGINT UNSIGNED AUTO_INCREMENT` aqui. Um arquivo
-- so falharia no segundo banco em que rodasse.
--
-- ─── Por que o MariaDB recebe isto, se nao e mais producao ───────────
--
-- Ele continua de pe como plano de volta: trocar DB_PROVIDER para `mysql` e
-- recriar a api desfaz o corte de 19/08/2026 SEM DEPLOY (ver CLAUDE.md). Se a
-- tabela nao existisse la, o dia da volta seria o dia em que a auditoria para
-- de gravar — e em silencio, porque a gravacao roda em `.catch()` justamente
-- para nao derrubar a operacao de quem esta usando o sistema.

CREATE TABLE IF NOT EXISTS trilha_de_auditoria (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tenant_id    BIGINT UNSIGNED NULL,
  usuario_id   BIGINT UNSIGNED NULL,
  usuario_nome VARCHAR(120) NULL,
  perfil       VARCHAR(30) NULL,
  metodo       VARCHAR(10) NOT NULL,
  rota         VARCHAR(200) NOT NULL,
  entidade     VARCHAR(60) NOT NULL,
  registro_id  VARCHAR(40) NULL,
  campos       TEXT NULL,
  acao         VARCHAR(40) NOT NULL,
  resumo       VARCHAR(200) NULL,
  status_http  INT NOT NULL,
  ip           VARCHAR(45) NULL,
  criado_em    DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  INDEX idx_trilha_data (tenant_id, criado_em),
  INDEX idx_trilha_registro (tenant_id, entidade, registro_id),
  INDEX idx_trilha_usuario (tenant_id, usuario_id, criado_em)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
