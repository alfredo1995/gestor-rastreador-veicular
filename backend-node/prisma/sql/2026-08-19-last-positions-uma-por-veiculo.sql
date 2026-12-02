-- dialeto: mysql
--
-- Escrito quando o MariaDB era producao (ate 19/08/2026). Todo o conteudo
-- deste arquivo esta declarado nos DOIS schemas Prisma, entao uma instalacao
-- nova sobre PostgreSQL recebe a mesma estrutura pelo `prisma db push` — este
-- delta existe so para o banco MariaDB que ja estava de pe. Conferido em
-- 21/08/2026, coluna a coluna, contra schema.postgres.prisma.

-- Uma posicao por veiculo, garantida pelo banco
--
-- MOTIVO
-- `last_positions` guarda A ultima posicao conhecida de cada veiculo — uma
-- linha por veiculo, por definicao. Mas o indice era comum, nao unico: nada
-- no banco impedia duas linhas para o mesmo par. O codigo que gravava fazia
-- "procura, achou? atualiza : cria", e duas execucoes simultaneas podem as
-- duas nao achar antes de qualquer uma criar. O resultado seria o mapa
-- mostrando o mesmo veiculo em dois lugares, com a tela escolhendo um dos
-- dois por sorte da ordenacao.
--
-- Ate agora isso nunca aconteceu porque a sincronizacao so rodava quando
-- alguem clicava, uma vez por vez. A partir do job automatico ela passa a
-- rodar sozinha em intervalo curto, e "duas ao mesmo tempo" deixa de ser
-- hipotese: basta uma rodada demorar mais que o intervalo, ou alguem clicar
-- em Sincronizar enquanto o job roda.
--
-- O UNIQUE tambem e o que permite gravar as 400 posicoes com
-- `INSERT ... ON DUPLICATE KEY UPDATE`, em vez de duas consultas por posicao.
-- A gravacao antiga fazia ~1200 idas ao banco dentro de uma transacao de dois
-- minutos de timeout. A cada dois minutos, isso seria o banco inteiro
-- ocupado carregando posicao.
--
-- O indice comum sai: com o unico cobrindo as mesmas colunas na mesma ordem,
-- manter os dois so custa escrita duplicada em toda gravacao.
--
-- Conferido antes: zero pares duplicados nas 399 linhas de producao, entao o
-- UNIQUE entra sem precisar limpar nada. Se um dia entrar numa base que tem
-- duplicata, o ALTER falha — de proposito: e melhor falhar do que escolher
-- sozinho qual das duas posicoes do veiculo e a verdadeira.

ALTER TABLE last_positions
  ADD UNIQUE INDEX IF NOT EXISTS uk_last_positions_veiculo (tenant_id, vehicle_id);

DROP INDEX IF EXISTS last_positions_tenant_id_vehicle_id_idx ON last_positions;
