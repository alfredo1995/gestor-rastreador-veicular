-- dialeto: postgres

-- COMO A PLATAFORMA COBRA ESTA EMPRESA — o combinado que so existia no papel
--
-- O cadastro de empresa sabe QUEM ela e (razao social, CNPJ, responsavel) e
-- QUANTO ela paga (`platform_plan_id` + `tenant_assinaturas`). Nao sabia
-- QUANDO a fatura sai, nem se sai com nota fiscal.
--
-- Isso apareceu em 28/09/2026 com a ficha da DRIVE RASTREAMENTO (empresa 65),
-- que trazia "DIA DE FATURAMENTO: 15" e "PRECISA DE NOTA FISCAL: Sim" — dois
-- campos do contrato que nao tinham onde morar. O destino errado obvio era
-- `tenant_parametros` grupo `cobranca` (`dia_vencimento_padrao`), e ele diz o
-- CONTRARIO: aquele e o dia em que a empresa cobra os CLIENTES dela. Gravar a
-- data da plataforma ali mudaria o vencimento das faturas dos clientes da
-- empresa — o inverso do que foi combinado.
--
-- `tenant_assinaturas` tambem nao serve: ela e por MODULO (NF-e, Cobranca,
-- WhatsApp), e o dia de faturamento e um so para a empresa inteira. Uma
-- empresa com quatro modulos teria quatro respostas para uma pergunta unica.
--
-- Por que NULO, e nao 10 e "nao":
--   as sete empresas que ja existem nunca declararam dia nem nota. Um padrao
--   faria o cadastro AFIRMAR um combinado que ninguem fez, e "dia 10" escrito
--   na tela e indistinguivel de "dia 10 acordado com o cliente". Nulo mostra
--   "nao informado", que e a verdade.
--
-- E por que fica FORA de `empresa.catalogo.ts`: este e o combinado da
-- PLATAFORMA com a empresa, editavel so pelo super_admin. No catalogo, a
-- propria empresa mudaria pela tela de Cadastro da Empresa o dia em que ela e
-- cobrada.
--
-- Nada le estas colunas ainda: hoje elas registram o contrato para quem
-- fatura a mao. Quem um dia ligar a cobranca automatica da plataforma le
-- daqui, e precisa tratar nulo como "nao combinado", nunca como zero.

ALTER TABLE tenants ADD COLUMN IF NOT EXISTS faturamento_dia SMALLINT;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS faturamento_emite_nota SMALLINT;
