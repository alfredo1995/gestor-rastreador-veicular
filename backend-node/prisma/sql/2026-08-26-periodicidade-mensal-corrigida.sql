-- dialeto: ambos

-- CINCO CLIENTES ESTAVAM MARCADOS COMO ANUAIS E SAO MENSAIS
--
-- ─── Como isso apareceu ──────────────────────────────────────────────
--
-- A v6.8.11 registrou que `faturas-recorrentes.ts` nunca lia
-- `clients.periodicidade` e geraria cobranca mensal para todo mundo. A tese
-- era que, para quem esta marcado como anual, `valor_mensal` guarda o valor do
-- ANO — provada com a aritmetica da prefeitura:
--
--     R$ 28.000 / 40 veiculos / 12 meses = R$ 58,33 por veiculo/mes
--
-- que bate com o que os clientes de UM veiculo pagam (R$ 59, R$ 60).
--
-- ─── Por que a tese estava errada para os outros cinco ───────────────
--
-- Ela so fecha para a prefeitura. Aplicada aos demais anuais, produz preco que
-- nao existe no mercado:
--
--     cliente     valor  veic   se ANUAL (/veic/mes)   se MENSAL (/veic/mes)
--     VALDEMIR      280    12            R$  1,94              R$ 23,33
--     AMIGAO        280     5            R$  4,67              R$ 56,00
--     CERNE         285     5            R$  4,75              R$ 57,00
--     CAPUTO        280     2            R$ 11,67              R$ 140,00
--     MARIA APAR.   300     1            R$ 25,00              R$ 300,00
--
-- Emitir fatura anual de R$ 280 para uma frota de DOZE veiculos cobraria
-- R$ 1,94 por veiculo por mes. O dono confirmou em 26/08/2026: **os 280 sao
-- mensais.** O defeito estava na periodicidade, e nao no valor.
--
-- O sinal que denunciava: cinco clientes com frotas de 1 a 12 veiculos todos
-- com ~R$ 280. Valor identico para frotas tao diferentes tem cara de campo
-- preenchido por padrao, nao de preco negociado.
--
-- ─── Por que um delta, e nao um UPDATE solto ─────────────────────────
--
-- Porque isto muda DADO DE COBRANCA. `trilha_de_auditoria` grava o que passa
-- pela API; SQL direto no banco nao deixa rastro nela. O delta e o registro:
-- fica versionado, com o motivo, e `schema_migrations` guarda quando rodou.
--
-- ─── O que NAO e tocado aqui, de proposito ───────────────────────────
--
-- A PREFEITURA (id 102) continua `anual` — a aritmetica dela fecha, e ela e o
-- unico caso real de cobranca anual da base.
--
-- E os SEIS anuais SEM valor cadastrado (ids 12, 22, 57, 81, 90, 109) ficam
-- como estao. Nao ha valor para julgar se a marca esta certa, e mudar no
-- escuro seria repetir o erro que este arquivo corrige. **Sao a mesma
-- armadilha adiada**: no dia em que alguem preencher o valor deles, viram
-- fatura anual sem ninguem ter decidido isso.
--
-- Idempotente: so mexe em quem AINDA esta marcado como anual.

UPDATE clients
   SET periodicidade = 'mensal',
       updated_at    = CURRENT_TIMESTAMP
 WHERE tenant_id = 2
   AND id IN (38, 56, 68, 104, 108)
   AND lower(trim(coalesce(periodicidade, ''))) = 'anual';
