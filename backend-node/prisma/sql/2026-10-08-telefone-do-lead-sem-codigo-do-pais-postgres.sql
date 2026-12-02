-- dialeto: postgres

-- O 55 SAI DA FRENTE DO TELEFONE DO LEAD — os que ja estao no banco
--
-- ─── O prejuizo real ────────────────────────────────────────────────
--
-- Relato de 08/10/2026: "os leads, por exemplo o numero 11991785801, estao
-- ficando salvos como (55) 119917858, ai nao ta dando pra discar".
--
-- Medido no banco de producao no mesmo dia: a empresa 65 tinha **1.018 de
-- 1.311 leads** com treze digitos no telefone, todos comecando em 55 — a
-- carteira dela inteira, subida por planilha exportada de sistema que grava
-- no formato internacional (`5511991785801`).
--
-- Ninguem recusou e ninguem avisou: `varchar(20)` cabe, e a tela mascarava
-- pela regra brasileira, que le os dois primeiros digitos como DDD. Entao
-- `5511991785801` virava "(55) 11991-7858" — o 55 no lugar do DDD, o 11
-- engolido pelo prefixo e o ultimo digito cortado pelo teto de onze.
--
-- O codigo ja foi corrigido nas tres pontas (`core/telefone.ts` com a regra,
-- `bulk-import` e o schema de `/leads` nas portas de escrita, `formatPhone` na
-- leitura). Este delta conserta o DADO: sem ele, a correcao de leitura
-- mascararia certo e o banco seguiria guardando errado — e qualquer consumidor
-- que nao passe pela tela (a regua de cobranca, o disparo de WhatsApp, uma
-- planilha exportada) continuaria com o numero impossivel de discar.
--
-- ─── O que NAO entra aqui, e por que ────────────────────────────────
--
-- A varredura das 24 colunas de telefone do banco achou um segundo lugar com
-- 55 na frente: **`chips.telefone`, 392 linhas**, 390 delas na APOLLOSAT.
-- Essas NAO sao contato de ninguem — sao a linha M2M do chip, como a
-- operadora (CHIPMAX, ALGAR) a registrou e como ela aparece na fatura e no
-- portal dela. Tirar o 55 ali desalinharia 392 chips do registro da
-- operadora para consertar um numero que o painel nunca disca. A coluna
-- tambem nao e mascarada em tela nenhuma (nao e campo de `Chips.jsx`), entao
-- a correcao de leitura nao a alcanca.
--
-- ─── Por que `updated_at` fica como esta ────────────────────────────
--
-- Conserto de dado nao e trabalho feito no lead. Bater `updated_at` em 1.018
-- linhas marcaria a carteira inteira como recem-mexida e mentiria para quem
-- ordena ou filtra por isso.

UPDATE client_leads
   SET telefone = substr(regexp_replace(telefone, '[^0-9]', '', 'g'), 3)
 WHERE telefone IS NOT NULL
   AND length(regexp_replace(telefone, '[^0-9]', '', 'g')) IN (12, 13)
   AND regexp_replace(telefone, '[^0-9]', '', 'g') LIKE '55%';

-- A mesma regra na outra coluna de contato do lead. Hoje ela tem ZERO linha
-- afetada (medido em 08/10/2026) — e esta aqui porque a planilha que trouxe
-- as 1.018 tem coluna de WhatsApp, e a proxima importacao de um cliente novo
-- pode preencher as duas. Delta datado roda uma vez: se nao cobrir agora,
-- nao cobre nunca.
UPDATE client_leads
   SET whatsapp = substr(regexp_replace(whatsapp, '[^0-9]', '', 'g'), 3)
 WHERE whatsapp IS NOT NULL
   AND length(regexp_replace(whatsapp, '[^0-9]', '', 'g')) IN (12, 13)
   AND regexp_replace(whatsapp, '[^0-9]', '', 'g') LIKE '55%';
