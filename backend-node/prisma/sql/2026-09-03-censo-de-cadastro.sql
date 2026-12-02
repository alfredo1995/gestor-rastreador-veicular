-- dialeto: postgres

-- O CENSO QUE PERMITE VER UMA QUEDA
--
-- ─── O que aconteceu em 03/09/2026 ───────────────────────────────────
--
-- A empresa 2 — COMERCIAL J PERES / APOLLOSAT, real, 111 clientes — amanheceu
-- com 403 veiculos e as 09:11 estava com ZERO. As montagens sairam junto e os
-- 403 rastreadores voltaram para o estoque.
--
-- **As 16 verificacoes do vigia ficaram VERDES o dia inteiro.**
--
-- E nao por descuido: o estado resultante era COERENTE. A que existiria para
-- isso, `rastreador_instalado_sem_veiculo`, mede aparelho INSTALADO cujo
-- veiculo sumiu — e os aparelhos foram devolvidos ao estoque na mesma
-- operacao, entao nao havia nenhum instalado sem veiculo. Nao havia orfao,
-- nao havia chave estrangeira violada, nao havia erro em log nenhum.
--
-- A unica pista era o VOLUME: 403 -> 0. E nenhuma verificacao olhava volume de
-- cadastro, porque todas medem ESTADO, e estado nao guarda o que existia
-- ontem.
--
-- ─── Por que uma tabela, e nao uma consulta ──────────────────────────
--
-- Nao da para perguntar ao banco quantos veiculos existiam ontem: a linha
-- apagada nao deixa rastro, e `trilha_de_auditoria` so registra o que passou
-- pela API — a exclusao de 03/09 nao passou, e por isso ela esta vazia.
--
-- Comparar exige ter MEDIDO antes. Esta tabela e essa medicao.
--
-- ─── Por que o historico, e nao so o ultimo valor ────────────────────
--
-- Guardando so a ultima contagem, o alarme dispararia UMA vez e sumiria: na
-- rodada seguinte o novo valor ja seria a referencia, e 0 contra 0 nao e
-- queda. Dez minutos de alarme numa madrugada nao chegam a ninguem.
--
-- Com historico, a verificacao compara o agora contra o MAIOR valor das
-- ultimas 24h — entao a queda fica visivel por um dia inteiro e depois se
-- resolve sozinha, sem ninguem precisar reconhecer nada. E o mesmo desenho de
-- `atos_em_volume_anomalo`, que compara hoje contra o pior dia da janela.
--
-- Alarme que nunca zera leva os outros dezesseis para o lixo junto; alarme que
-- zera em dez minutos nunca e lido. Vinte e quatro horas e o meio-termo.
--
-- ─── Uma medicao por hora, e nao por rodada ─────────────────────────
--
-- O vigia acorda a cada 10 minutos. Gravar em todas seriam 144 linhas por dia
-- por (empresa, entidade) para responder uma pergunta que muda devagar. Uma
-- por hora da 24 pontos na janela, que e resolucao de sobra para "sumiu um
-- terco do cadastro" — e mantem a tabela em algumas centenas de linhas.

-- ─── Por que so PostgreSQL ──────────────────────────────────────────
--
-- `BIGSERIAL` nao existe no MariaDB, e a tabela nao tem nada que o Prisma nao
-- saiba criar: quem instalar sobre MariaDB a recebe pelo `db:schema`, que le o
-- modelo declarado nos DOIS schemas. Este arquivo existe para aplicar em
-- PRODUCAO, onde `db push` nao pode rodar — ele derrubaria as 14 chaves
-- estrangeiras que vivem em `repetiveis/03` e `04`.

CREATE TABLE IF NOT EXISTS censo_de_cadastro (
  id          BIGSERIAL PRIMARY KEY,
  tenant_id   BIGINT       NOT NULL,
  -- 'vehicles', 'clients', 'devices'. Texto e nao enum: entidade nova entra
  -- sem migracao, e o codigo e quem decide o que vale medir.
  entidade    VARCHAR(40)  NOT NULL,
  quantidade  INTEGER      NOT NULL,
  medido_em   TIMESTAMP(3) NOT NULL
);

-- A consulta e sempre "o maior valor desta empresa, desta entidade, nas
-- ultimas N horas". Sem este indice ela varre a tabela inteira a cada rodada.
CREATE INDEX IF NOT EXISTS censo_de_cadastro_busca_idx
  ON censo_de_cadastro (tenant_id, entidade, medido_em);
