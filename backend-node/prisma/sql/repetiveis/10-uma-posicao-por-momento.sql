-- dialeto: ambos

-- UMA POSICAO POR VEICULO POR MOMENTO
--
-- MOTIVO
-- A sincronizacao roda a cada 120s e a plataforma devolve a MESMA posicao
-- enquanto o veiculo nao se move. Sem esta restricao, um carro parado gravaria
-- a mesma linha 30 vezes por hora: o historico de rota viraria uma pilha de
-- repeticoes, e a retencao apagaria trajeto de verdade para dar lugar a elas.
--
-- Ela tambem e o que faz a insercao "ignorando repetido" funcionar: no
-- PostgreSQL, `ON CONFLICT (colunas) DO NOTHING` EXIGE um indice unico sobre
-- exatamente essas colunas — sem ele o comando nao e invalido, e um ERRO.
-- Ver `inserirIgnorandoRepetido` em `src/config/dialeto.ts` e a gravacao em
-- `src/modules/sync/sync.posicao.ts`.
--
-- POR QUE EM `repetiveis/` E NAO NO SCHEMA
-- Ela cabe no Prisma (`@@unique`), ao contrario dos indices parciais e sobre
-- expressao que moram aqui por impossibilidade. O impedimento e outro:
-- `prisma db push` trata "adicionar restricao unica" como possivel PERDA DE
-- DADO e recusa sem `--accept-data-loss`, bandeira que o `deploy.sh` nao passa
-- de proposito. Medido em 18/09/2026: o deploy parou no passo 3/5 com
--
--   "A unique constraint covering the columns [tenant_id,vehicle_id,data_hora]
--    on the table position_history will be added. If there are existing
--    duplicate values, this will fail."
--
-- Como o push roda ANTES do migrador e REMOVE o que nao esta no schema, este
-- arquivo tem de ser repetivel: ele reconstroi o indice a cada publicacao.
--
-- Idempotente. `CREATE UNIQUE INDEX IF NOT EXISTS` vale nos dois bancos
-- (PostgreSQL, e MariaDB desde a 10.1).

CREATE UNIQUE INDEX IF NOT EXISTS uk_posicao_por_momento
  ON position_history (tenant_id, vehicle_id, data_hora);
