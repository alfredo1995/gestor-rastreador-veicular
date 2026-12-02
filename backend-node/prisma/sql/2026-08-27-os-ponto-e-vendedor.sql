-- dialeto: ambos

-- A ORDEM DE SERVICO PASSA A SABER ONDE FOI FEITA E QUEM VENDEU
--
-- ─── O que a vistoria de 27/08/2026 pediu ────────────────────────────
--
-- "Ligar a OS ao ponto de instalacao e ao vendedor. Duas colunas em
-- `service_orders`. Sem elas, `installation_points` segue sendo cadastro sem
-- consequencia — hoje nenhuma linha de codigo a le."
--
-- ─── O que a medicao mostrou, e e pior ───────────────────────────────
--
-- UMA linha de codigo le, e le por ADIVINHACAO. O relatorio de instalacoes
-- (`GET /reports/installations`) atribui a ordem ao ponto assim:
--
--     LEFT JOIN service_orders so
--       ON UPPER(so.endereco) LIKE UPPER(CONCAT('%', ip.nome, '%'))
--
-- Ou seja: procura o NOME do ponto dentro do endereco que alguem digitou a
-- mao. As consequencias nao sao teoricas:
--
--   * ponto chamado "CENTRO" casa com TODO endereco que contenha "centro";
--   * ponto chamado "MATRIZ SAO PAULO" nao casa com nada, a menos que o
--     operador tenha digitado exatamente isso, acento incluido;
--   * a MESMA ordem conta para DOIS pontos se os dois nomes aparecerem;
--   * e, sendo LEFT JOIN sobre LIKE, ordem nenhuma aparece como "sem ponto" —
--     ela simplesmente some da conta, e o relatorio parece completo.
--
-- E `installation_points.valor_por_instalacao` existe: o ponto e pago por
-- instalacao. Isto e, portanto, um relatorio de DINHEIRO decidido por
-- semelhanca de texto.
--
-- Hoje custa zero, porque `service_orders` esta em ZERO (medido). E
-- exatamente por isso o momento e este: trocar a heuristica pela coluna
-- depois de a empresa operar exigiria reatribuir ordens ja feitas, e nao
-- haveria como saber quais o LIKE acertou.
--
-- ─── Por que `seller_id` aponta para `sellers`, e nao para `users` ───
--
-- `clients.vendedor_id` aponta para **users**, e por isso o relatorio de
-- vendedores precisa de `LEFT JOIN clients c ON c.vendedor_id = s.user_id`
-- para chegar ao vendedor. Duas razoes para nao repetir isso aqui:
--
--   1. quem RECEBE e o vendedor: `seller_commissions.seller_id` e `payouts`
--      operam sobre `sellers.id`. Guardar um `users.id` obrigaria a traduzir
--      toda vez que houvesse dinheiro envolvido;
--   2. `sellers.user_id` e NULO — vendedor sem conta no painel (parceiro,
--      representante externo) existe e nao seria representavel como usuario.
--
-- ─── Por que a coluna do vendedor na OS, se o CLIENTE ja tem vendedor ──
--
-- `clients.vendedor_id` diz quem vendeu o CLIENTE. Um servico prestado dois
-- anos depois — a segunda placa, a troca de equipamento, o upgrade de plano —
-- pode ter sido vendido por outra pessoa. Herdar em silencio pagaria comissao
-- a quem nao vendeu aquilo.
--
-- Por isso a coluna guarda o que alguem ESCOLHEU, e a tela e que sugere o
-- vendedor do cliente ja preenchido: o valor gravado e sempre um que uma
-- pessoa viu e aceitou. E o oposto exato do `LIKE` no endereco, onde ninguem
-- escolheu nada e o sistema decidiu por semelhanca.
--
-- ─── Nulo e permitido nas duas ───────────────────────────────────────
--
-- Ordem de manutencao aberta a mao nao tem venda, e servico feito na casa do
-- cliente nao tem ponto. Forcar um valor produziria atribuicao inventada — que
-- e o defeito que este delta corrige.

ALTER TABLE service_orders ADD COLUMN IF NOT EXISTS installation_point_id BIGINT;
ALTER TABLE service_orders ADD COLUMN IF NOT EXISTS seller_id BIGINT;

-- Os dois indices servem as consultas que passam a existir: o relatorio agrupa
-- por ponto e por vendedor, e o fechamento (payouts) somaria por vendedor.
CREATE INDEX IF NOT EXISTS idx_service_orders_ponto
  ON service_orders (tenant_id, installation_point_id);
CREATE INDEX IF NOT EXISTS idx_service_orders_vendedor
  ON service_orders (tenant_id, seller_id);
