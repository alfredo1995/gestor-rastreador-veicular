-- dialeto: mysql
--
-- Escrito quando o MariaDB era producao (ate 19/08/2026). Todo o conteudo
-- deste arquivo esta declarado nos DOIS schemas Prisma, entao uma instalacao
-- nova sobre PostgreSQL recebe a mesma estrutura pelo `prisma db push` — este
-- delta existe so para o banco MariaDB que ja estava de pe. Conferido em
-- 21/08/2026, coluna a coluna, contra schema.postgres.prisma.

-- Excluir um modelo do catalogo padrao sem tirar ele das outras empresas
--
-- MOTIVO
-- A tela de Modelos de Rastreador recusava excluir qualquer linha do catalogo
-- padrao: "Modelo do catalogo padrao: nao pode ser alterado nem removido."
-- A recusa protegia algo real — modelo com `tenant_id IS NULL` e GLOBAL, a
-- mesma linha que aparece para todas as empresas do sistema. Um DELETE ali
-- tiraria o modelo da lista de quem nem soube que alguem clicou. Hoje sao duas
-- empresas cadastradas, entao isso deixaria de ser hipotese na primeira vez.
--
-- Mas o efeito pratico da recusa era o usuario nao conseguir limpar a propria
-- tela: 12 modelos globais que ele nao usa, permanentes, sem jeito de sumir.
--
-- Esta tabela separa as duas coisas. Excluir um modelo global passa a
-- significar "nao quero mais ver este na MINHA lista": grava-se uma linha
-- aqui, o modelo some para esta empresa e continua intacto para as outras.
-- Modelo proprio da empresa continua sendo excluido de verdade, como sempre —
-- ele nao e de mais ninguem.
--
-- Sem FK para device_models de proposito: se um dia o catalogo global for
-- reescrito por um seed, a linha orfa aqui e inofensiva (nao esconde nada) e
-- morre no proximo `sincronizar`. FK faria o seed falhar.
--
-- A UNIQUE nao e detalhe: e ela que faz "excluir duas vezes" ser inofensivo,
-- em vez de virar duas linhas dizendo a mesma coisa.

-- ─────────────────────────── MariaDB ───────────────────────────
CREATE TABLE IF NOT EXISTS device_models_ocultos (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tenant_id       BIGINT UNSIGNED NOT NULL,
  device_model_id BIGINT UNSIGNED NOT NULL COMMENT 'modelo global que esta empresa nao quer ver',
  usuario_id      BIGINT UNSIGNED NULL,
  created_at      DATETIME(3)     NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_modelo_oculto (tenant_id, device_model_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ────────────────────────── PostgreSQL ──────────────────────────
-- (o banco de producao desde 19/08/2026 — rodar ESTE bloco, nao o de cima)
--
-- CREATE TABLE IF NOT EXISTS device_models_ocultos (
--   id              BIGSERIAL PRIMARY KEY,
--   tenant_id       BIGINT       NOT NULL,
--   device_model_id BIGINT       NOT NULL,
--   usuario_id      BIGINT       NULL,
--   created_at      TIMESTAMP(3) NULL
-- );
-- COMMENT ON COLUMN device_models_ocultos.device_model_id IS 'modelo global que esta empresa nao quer ver';
-- CREATE UNIQUE INDEX IF NOT EXISTS uk_modelo_oculto
--   ON device_models_ocultos (tenant_id, device_model_id);
