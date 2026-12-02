-- dialeto: postgres

-- CHECK-LIST ANTES E DEPOIS: a segunda passagem ganha onde ser gravada
--
-- ─── O que a vistoria de 27/08/2026 mediu ────────────────────────────
--
-- "Existe uma passagem so. Nem `service_order_checklists` nem
-- `service_order_photos` tem campo de momento. O catalogo e de avaria
-- preexistente, ou seja, o ANTES; o DEPOIS nao tem onde ser gravado."
--
-- E era pior do que "falta uma coluna". `salvarChecklist` faz DELETE de todas
-- as linhas da ordem e regrava a leva inteira. Quem tentasse registrar a
-- segunda passagem escrevendo por cima **apagaria a primeira** — e a primeira
-- e justamente a que protege a empresa numa disputa por avaria preexistente.
-- A funcionalidade nao estava so faltando: o caminho obvio para improvisa-la
-- destruia a prova.
--
-- ─── O que cada passagem responde ────────────────────────────────────
--
--   ANTES   "o que ja estava quebrado quando eu cheguei" — protege o
--           instalador da acusacao de ter estragado o que ja estava assim.
--   DEPOIS  "o que continua funcionando quando eu sai" — protege o CLIENTE, e
--           e a unica coisa que prova que a instalacao nao quebrou nada.
--
-- Sao as duas metades da mesma defesa, e o valor nao esta em ter duas listas:
-- esta na COMPARACAO. Item que estava `funciona` no antes e aparece
-- `nao funciona` no depois e o unico que interessa — e o que hoje nao havia
-- como nem perguntar.
--
-- ─── Por que TEXTO, e nao um booleano `depois` ───────────────────────
--
-- Um booleano responde "esta e a de depois?" e obriga quem le a saber que a
-- ausencia significa "antes". Em `psql`, `momento = 'depois'` se entende sem
-- consultar codigo nenhum. E no dia em que existir uma terceira passagem
-- (revisita, manutencao), texto acomoda e booleano nao.
--
-- ─── Por que o padrao e 'antes' no CHECK-LIST ────────────────────────
--
-- Porque o catalogo de itens E o de avaria preexistente — a propria vistoria
-- concluiu isso. Toda linha ja gravada foi respondida com essa intencao, entao
-- 'antes' nao e chute: e o que aquelas linhas sempre significaram.
--
-- Medido antes de escrever: `service_orders`, `service_order_checklists`,
-- `service_order_photos` e `service_order_items` estao TODAS em ZERO em
-- producao — o modulo de OS nunca executou. O padrao nao converte nada hoje;
-- ele existe para os bancos de desenvolvimento e para qualquer caminho de
-- escrita que ainda nao informe o momento.
--
-- ─── Por que a FOTO aceita NULO, e o check-list nao ──────────────────
--
-- No check-list o momento e ESTRUTURAL: uma passagem inteira e "antes" ou
-- "depois", e nao ha linha solta sem pertencer a uma delas. `NOT NULL`.
--
-- Na foto o momento e um ROTULO que o tecnico da. Ele fotografa o painel
-- amassado na chegada e o rastreador escondido na saida, mas tambem fotografa
-- coisas que nao sao nem uma nem outra — a nota fiscal, o chassi, a rua.
-- Forcar um rotulo errado e pior do que registrar "nao informado": seria
-- exatamente o defeito da ignicao, que gravava zero para quem nao respondeu e
-- fazia a frota inteira parecer desligada.
--
-- Nulo aqui aparece na tela como "sem momento" e manda alguem classificar;
-- 'antes' chutado se confunde com o que foi de fato marcado como antes.

ALTER TABLE service_order_checklists
  ADD COLUMN IF NOT EXISTS momento VARCHAR(10) NOT NULL DEFAULT 'antes';

ALTER TABLE service_order_photos
  ADD COLUMN IF NOT EXISTS momento VARCHAR(10);

-- ─── A unicidade da resposta ─────────────────────────────────────────
--
-- Um item so pode ter UMA resposta por passagem. Hoje `salvarChecklist` apaga
-- e regrava, entao a duplicata nao acontece por esse caminho — mas o caminho
-- passa a ser "apaga e regrava DAQUELE momento", e um erro de escopo ali
-- deixaria duas respostas do mesmo item na mesma passagem. Duas respostas
-- contraditorias para "o farol funcionava?" e pior que nenhuma: a comparacao
-- passaria a depender de qual linha o banco devolvesse primeiro.
--
-- PARCIAL porque `chave` e opcional: item digitado a mao (sem chave do
-- catalogo) nao entra na regra, e varios NULL nao podem colidir entre si.
CREATE UNIQUE INDEX IF NOT EXISTS uk_checklist_item_por_momento
  ON service_order_checklists (tenant_id, service_order_id, momento, chave)
  WHERE chave IS NOT NULL;

-- Nao ha indice novo por `momento` sozinho, e e decisao: sao ~21 linhas por
-- ordem (o catalogo do carro), e o indice (tenant_id, service_order_id) que ja
-- existe traz a ordem inteira numa busca so. Filtrar 21 linhas na memoria custa
-- menos que manter mais um indice.
