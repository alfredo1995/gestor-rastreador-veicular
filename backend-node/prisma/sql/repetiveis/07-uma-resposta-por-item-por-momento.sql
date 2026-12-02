-- dialeto: postgres

-- Uma resposta por item, por passagem — o unico que o `prisma db push` desfaz
--
-- MOTIVO
-- E um indice unico PARCIAL (`WHERE chave IS NOT NULL`), e o Prisma 5 nao
-- expressa unicidade parcial. Tudo que nao esta no schema o `db push` REMOVE
-- quando roda, sem avisar e sem erro.
--
-- Sem ele nada quebra na hora. Quebra no dia em que um erro de escopo na
-- gravacao deixar DUAS respostas do mesmo item na mesma passagem: a pergunta
-- "o farol funcionava antes?" passaria a ter duas respostas contraditorias, e
-- a comparacao antes x depois dependeria de qual linha o banco devolvesse
-- primeiro. Numa disputa sobre avaria preexistente, e o pior desfecho
-- possivel — a prova diz as duas coisas.
--
-- PARCIAL porque `chave` e opcional: item digitado a mao, fora do catalogo,
-- nao entra na regra, e varias linhas sem chave nao podem colidir entre si.
--
-- CONFERIDO ANTES: `service_order_checklists` estava em ZERO em producao em
-- 27/08/2026 — o modulo de OS nunca executou. O indice entra sem precisar
-- limpar nada.

CREATE UNIQUE INDEX IF NOT EXISTS uk_checklist_item_por_momento
  ON service_order_checklists (tenant_id, service_order_id, momento, chave)
  WHERE chave IS NOT NULL;
