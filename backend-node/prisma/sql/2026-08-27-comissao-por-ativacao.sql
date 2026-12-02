-- dialeto: ambos

-- A COMISSAO PASSA A NASCER NA ATIVACAO, E NAO NO CADASTRO
--
-- ─── O que a vistoria de 27/08/2026 pediu ────────────────────────────
--
-- "Comissao por ativacao, e nao pelo cadastro. Hoje ela nasce quando o cliente
-- e cadastrado, sobre um valor que esta migrando para a placa. Vai zerar
-- sozinha conforme `plan_vehicle` for preenchida."
--
-- ─── Por que o cadastro e o momento errado ───────────────────────────
--
-- `clients.service.ts` cria a comissao DENTRO da transacao do cadastro, sobre
-- `clients.valor_mensal`. Isso paga o vendedor antes de existir instalacao,
-- antes de o servico comecar e antes de a empresa receber o primeiro centavo.
-- Negocio que nao chega a ser instalado ja teve comissao lancada.
--
-- O contrato diz onde a prestacao comeca, e nao e no cadastro:
--
--   6.2   "A prestacao dos servicos tem inicio com a instalacao e ativacao"
--   12.2  "A primeira mensalidade sera calculada pro rata die a contar da
--          DATA DE ATIVACAO"
--
-- E o mesmo marco que a v6.8.14 adotou para faturar. Comissao e faturamento
-- passam a comecar juntos, que e o unico jeito de a comissao nunca ser paga
-- sobre receita que nao entrou.
--
-- ─── E, medido, a comissao de hoje NUNCA PODE disparar ───────────────
--
-- `registrarVendaEComissao` exige `clients.vendedor_id`. Em producao,
-- 27/08/2026:
--
--     clients com vendedor_id ....... 0
--     sellers ....................... 0
--     seller_commissions ............ 0
--     seller_sales .................. 0
--     plan_vehicle .................. 0
--
-- Nao e que a comissao esteja errada: ela nunca gerou uma linha, e nao teria
-- como. A troca de momento nao converte dado nenhum.
--
-- ─── A UNIDADE e a MONTAGEM, e nao a placa ───────────────────────────
--
-- `device_assignment_id` guarda qual montagem gerou a comissao, e o indice
-- unico parcial garante UMA comissao por montagem, para sempre.
--
-- Por montagem, e nao por placa (`vehicle_id`), por causa de dois casos reais
-- e opostos:
--
--   * REEXECUCAO. Concluir a mesma OS duas vezes, ou qualquer caminho que
--     chame a ativacao de novo, nao pode pagar duas vezes. Por montagem, nao
--     paga: a linha ja existe.
--   * CLIENTE QUE VOLTA. Cliente cancela, o rastreador e retirado
--     (`status='removido'`), e dois anos depois ele contrata de novo. E uma
--     venda NOVA, e a montagem tambem e nova — entao paga, e deve pagar. Um
--     unico por PLACA impediria isso e o vendedor da segunda venda ficaria sem
--     nada, sem nada no sistema explicando por que.
--
-- `vehicle_id` entra junto, mas so para ler e auditar sem precisar de JOIN.
--
-- ─── `origem` separa as duas eras ────────────────────────────────────
--
-- 'cadastro' e o que o caminho antigo criava; 'ativacao' e o novo. Com zero
-- linhas em producao isso nao converte nada — existe para que, no dia em que
-- alguem olhar uma comissao antiga, o sistema saiba dizer de onde ela veio em
-- vez de deixar a pessoa deduzir pela data.
--
-- O padrao e 'cadastro' de proposito: linha gravada por codigo que nao conhece
-- a coluna e, por definicao, do caminho antigo.

ALTER TABLE seller_commissions ADD COLUMN IF NOT EXISTS device_assignment_id BIGINT;
ALTER TABLE seller_commissions ADD COLUMN IF NOT EXISTS vehicle_id BIGINT;
ALTER TABLE seller_commissions ADD COLUMN IF NOT EXISTS origem VARCHAR(20) DEFAULT 'cadastro';

CREATE INDEX IF NOT EXISTS idx_seller_commissions_veiculo
  ON seller_commissions (tenant_id, vehicle_id);
