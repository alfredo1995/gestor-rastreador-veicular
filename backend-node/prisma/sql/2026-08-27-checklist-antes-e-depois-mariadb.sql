-- dialeto: mysql

-- CHECK-LIST ANTES E DEPOIS (gemeo MariaDB)
--
-- O raciocinio inteiro — por que texto e nao booleano, por que o padrao e
-- 'antes' no check-list, e por que a FOTO aceita nulo — esta em
-- `2026-08-27-checklist-antes-e-depois.sql`. Aqui so muda o que o dialeto
-- obriga.
--
-- O MariaDB nao recebe escrita desde o corte para PostgreSQL em 19/08/2026 —
-- existe como plano de volta. E por isso mesmo este arquivo precisa existir:
-- um plano de volta que sobe sem as garantias do original nao e plano de volta.
--
-- ─── A UNICA diferenca, e ela e a de sempre ──────────────────────────
--
-- Nao ha indice unico PARCIAL. O indice do PostgreSQL exclui as linhas sem
-- `chave` (item digitado a mao, fora do catalogo), e aqui isso sai de graca por
-- outro motivo: no MariaDB, como la, um indice UNIQUE aceita quantos NULL
-- quiser. Entao varias linhas sem chave nao colidem, e a clausula `WHERE` seria
-- erro de sintaxe sem acrescentar nada.
--
-- Note que a coluna `momento` entra no indice sem truque nenhum: ela e texto
-- comum, com valor sempre preenchido no check-list. Diferente da unicidade de
-- identidade da mesma data, aqui NAO ha expressao para normalizar — os dois
-- unicos valores sao gravados pelo codigo, e nao digitados por ninguem.

ALTER TABLE service_order_checklists
  ADD COLUMN IF NOT EXISTS momento VARCHAR(10) NOT NULL DEFAULT 'antes';

ALTER TABLE service_order_photos
  ADD COLUMN IF NOT EXISTS momento VARCHAR(10) NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uk_checklist_item_por_momento
  ON service_order_checklists (tenant_id, service_order_id, momento, chave);
