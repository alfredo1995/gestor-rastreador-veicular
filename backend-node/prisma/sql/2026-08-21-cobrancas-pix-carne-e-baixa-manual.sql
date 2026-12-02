-- dialeto: postgres

-- O que faltava para a cobranca fechar o ciclo
--
-- ── PIX pela metade ────────────────────────────────────────────────────
--
-- `invoices.qr_code` ja guardava o copia-e-cola (o payload EMV), e o portal do
-- cliente ja o mostrava. Faltavam a IMAGEM do QR Code e a validade: quem abre
-- no celular quer apontar a camera, nao selecionar um texto de 200 caracteres.
-- E faltava a LINHA DIGITAVEL do boleto, que exige uma segunda chamada a API e
-- por isso nunca era buscada.
--
-- ── Carne ──────────────────────────────────────────────────────────────
--
-- Nao existia. Um carne e um GRUPO de faturas com vencimentos programados —
-- nao uma entidade a parte. `carne_id` amarra as parcelas; `parcela` e
-- `total_parcelas` dizem "3 de 12" sem precisar contar o grupo toda vez.
--
-- Tabela propria foi descartada: ela teria id, tenant e nada mais. O que se
-- quer saber ("quais faturas sao deste carne", "quantas faltam") sao consultas
-- sobre as parcelas.
--
-- ── Baixa manual ───────────────────────────────────────────────────────
--
-- O gestor precisa baixar pagamento recebido FORA do gateway: transferencia,
-- acordo, compensacao, credito. Nao havia como — e, sem auditoria, tambem nao
-- havia como diferenciar dinheiro que entrou de erro de digitacao.
--
-- Os campos entram em `payments`, e nao numa tabela nova, porque baixa manual
-- E um pagamento. Duas tabelas de pagamento fariam todo relatorio somar as
-- duas, e o primeiro que esquecesse uma delas mostraria receita a menos.
--
-- Idempotente.

-- ── 1. Cobranca: meio, PIX completo e boleto ───────────────────────────

-- Meio escolhido: boleto, pix, cartao ou indefinido. Sem ele nao da para
-- dizer na tela como o cliente vai pagar, nem oferecer o dado certo.
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS meio_pagamento VARCHAR(20);

-- PNG do QR Code em base64, sem o prefixo `data:`. `qr_code` (que ja existia)
-- segue guardando o copia-e-cola — os dois nomes se parecem e sao coisas
-- diferentes: um se cola, o outro se aponta a camera.
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS pix_qrcode_imagem TEXT;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS pix_expira_em TIMESTAMP;

-- Linha digitavel do boleto. Vem de uma chamada SEPARADA no Asaas
-- (`/identificationField`), e por isso nunca era buscada.
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS linha_digitavel VARCHAR(80);

-- Descricao da fatura. NAO existia: o que a cobranca dizia ao cliente vinha
-- montado na hora ("Fatura #12"), e a parcela de um carne precisa dizer
-- "Mensalidade (3/12)" — informacao que nao da para reconstruir depois.
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS descricao VARCHAR(255);

-- Quando o dinheiro entrou. Diferente de `updated_at`, que muda a cada edicao,
-- e diferente de `vencimento`, que e quando DEVERIA ter entrado. Sem ela, o
-- relatorio de recebimento so sabe dizer "em algum momento".
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS data_pagamento TIMESTAMP;

-- ── 2. Carne ───────────────────────────────────────────────────────────

ALTER TABLE invoices ADD COLUMN IF NOT EXISTS carne_id VARCHAR(40);
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS parcela INTEGER;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS total_parcelas INTEGER;

-- A consulta que a tela faz: "as parcelas deste carne, em ordem".
CREATE INDEX IF NOT EXISTS invoices_carne_idx ON invoices (tenant_id, carne_id, parcela)
  WHERE carne_id IS NOT NULL;

-- ── 3. Assinatura ligada ao gateway ────────────────────────────────────

-- O id da assinatura NO gateway. Sem ele, cancelar no RASTOR deixaria a
-- assinatura viva no Asaas, cobrando o cliente todo mes.
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS provider VARCHAR(30);
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS provider_id VARCHAR(100);
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS meio_pagamento VARCHAR(20);
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS descricao VARCHAR(255);

CREATE INDEX IF NOT EXISTS subscriptions_provider_idx
  ON subscriptions (provider, provider_id) WHERE provider_id IS NOT NULL;

-- ── 4. Auditoria da baixa ──────────────────────────────────────────────

-- De onde veio o dinheiro no sistema: `gateway` (webhook ou consulta) ou
-- `manual` (o gestor deu baixa). Sem esta coluna, conferir a conta com o
-- extrato do gateway exigiria adivinhar quais lancamentos passaram por ele.
ALTER TABLE payments ADD COLUMN IF NOT EXISTS origem VARCHAR(20) NOT NULL DEFAULT 'gateway';

-- QUEM deu a baixa. Nulo quando veio do gateway — la nao ha usuario.
ALTER TABLE payments ADD COLUMN IF NOT EXISTS usuario_id BIGINT;

-- POR QUE. Obrigatorio na baixa manual (a API exige), livre no resto:
-- "acordo", "transferencia recebida em 20/08", "credito de fatura cancelada".
ALTER TABLE payments ADD COLUMN IF NOT EXISTS observacao TEXT;

-- Quando o lancamento foi REGISTRADO, que nao e quando foi PAGO. A diferenca
-- e o que uma auditoria pergunta primeiro: um pagamento de 20/08 lancado em
-- 21/08 as 23h conta uma historia; lancado em 15/09, outra.
ALTER TABLE payments ADD COLUMN IF NOT EXISTS registrado_em TIMESTAMP;

CREATE INDEX IF NOT EXISTS payments_origem_idx ON payments (tenant_id, origem, data_pagamento);

-- Os lancamentos que ja existiam vieram todos do gateway (era o unico caminho
-- que havia). O DEFAULT acima ja os marca; esta linha cuida de quem tenha
-- nascido nulo por algum caminho antigo.
UPDATE payments SET origem = 'gateway' WHERE origem IS NULL;
