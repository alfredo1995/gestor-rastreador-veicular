-- dialeto: postgres

-- O ICONE DA EMPRESA — o que aparece na ABA, antes de qualquer login
--
-- ─── O que faltava, e por que o logo nao resolve ─────────────────────
--
-- `tenants.logo_url` existe desde 21/08/2026 e ja e usado: e o logo que
-- aparece na barra lateral, no topo do painel, na pagina de NPS, na de
-- indicacao e na fatura publica. Ele e HORIZONTAL por natureza — o da
-- primeira empresa que exercitou isto tem 900x219.
--
-- Nada disso serve para o icone da aba, para o atalho na tela do celular nem
-- para o icone do PWA: os tres querem um QUADRADO. Encolher 900x219 para
-- 32x32 produz uma tira ilegivel, e foi por isso que a aba continuava
-- dizendo "RASTOR" mesmo com o logo da empresa dentro do painel — a marca
-- chegava depois do login e nao antes.
--
-- ─── Por que UMA coluna, e nao uma por tamanho ───────────────────────
--
-- A tentacao e guardar 16, 32, 180, 192 e 512, como o site da empresa faz.
-- Mas quem cadastra e uma pessoa, uma vez, e pedir cinco arquivos garante
-- que ela suba zero. Um PNG quadrado grande (512) serve aos cinco: o
-- navegador reduz, e reduzir e a operacao que ele faz bem. O que ele nao faz
-- e inventar o recorte quadrado de uma imagem larga.
--
-- Nulo continua sendo o normal: empresa sem icone proprio usa o do RASTOR,
-- que e exatamente o comportamento de antes desta coluna existir.

ALTER TABLE tenants ADD COLUMN IF NOT EXISTS icone_url VARCHAR(500);
