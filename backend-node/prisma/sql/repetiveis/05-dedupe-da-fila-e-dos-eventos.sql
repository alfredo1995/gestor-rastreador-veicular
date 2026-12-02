-- dialeto: postgres

-- Os dois indices UNICOS PARCIAIS que o `prisma db push` desfaz
--
-- MOTIVO
-- O Prisma 5 nao expressa unicidade parcial. Os dois indices abaixo tem
-- clausula `WHERE`, entao nao podem ser declarados no schema — e tudo que nao
-- esta no schema o `db push` REMOVE quando roda, sem avisar e sem erro. Este
-- arquivo e o que os traz de volta, e por isso mora em `repetiveis/`.
--
-- Sem eles nada quebra na hora. Quebra depois, e das duas piores maneiras:
--
--   `idx_fila_sinc_viva`      duas intencoes vivas para o mesmo aparelho. O
--                             caso concreto: a regua manda bloquear e a
--                             plataforma esta fora; o cliente paga uma hora
--                             depois e a reativacao entra na fila ao lado.
--                             Com duas linhas, a ordem de drenagem decide — e
--                             se o bloqueio for aplicado por ultimo, quem
--                             pagou fica sem rastreamento e o sistema acha que
--                             reativou.
--
--   idx_tracking_events_...   o mesmo evento gravado de novo a cada
--                             retentativa. Um corte de energia (`powerCut`)
--                             apareceria tres vezes no historico do veiculo, e
--                             quem lesse contaria tres ocorrencias.
--
-- POR QUE PARCIAL, E NAO UNICO SIMPLES
-- `idx_fila_sinc_viva` sem o `WHERE` significaria "esta operacao so pode
-- acontecer uma vez na historia": bloquear um aparelho em marco impediria
-- bloquea-lo em abril. A unicidade vale entre as linhas VIVAS, e so.
--
-- Em `tracking_events`, o `WHERE id_externo IS NOT NULL` existe porque nem
-- todo evento vem da plataforma. Sem ele, a segunda linha de outra origem
-- colidiria com a primeira — as duas com id externo nulo.
--
-- CONFERIDO ANTES: as duas tabelas nasceram em 27/08/2026 e `tracking_events`
-- estava em ZERO linhas, entao os indices entram sem precisar limpar nada. Se
-- um dia a criacao falhar, e porque ha duplicata — e a duplicata e o problema,
-- nao o indice.

CREATE UNIQUE INDEX IF NOT EXISTS idx_fila_sinc_viva
  ON fila_de_sincronizacao (tenant_id, operacao, alvo)
  WHERE status IN ('pendente', 'executando');

CREATE UNIQUE INDEX IF NOT EXISTS idx_tracking_events_externo
  ON tracking_events (tenant_id, id_externo)
  WHERE id_externo IS NOT NULL;
