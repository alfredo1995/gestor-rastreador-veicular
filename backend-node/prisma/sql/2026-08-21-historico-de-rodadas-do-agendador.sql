-- dialeto: postgres

-- Historico de rodadas do agendador.
--
-- O estado dos jobs vivia so na memoria do processo. Duas consequencias:
--
--   1. Depois de qualquer restart, `GET /automations/workers` devolvia
--      `ultima_execucao: null` para os jobs diarios, e a tela de
--      Sincronizacao dizia "ainda nao rodou". Em 21/08/2026 o sync tinha
--      rodado as 04:00 — `tenants.ultima_sync` provava — e a tela afirmava o
--      contrario. Tela que contradiz o sistema manda consertar o que nao
--      esta errado.
--
--   2. Pior e silencioso: `diaAtendido` tambem sumia, e a janela do job
--      diario tem 55 minutos. Um restart entre 04:00 e 04:55 fazia o job
--      rodar DE NOVO. Em `regua-cobranca` isso e a leva inteira de cobrancas
--      saindo duas vezes para os mesmos clientes.
--
-- Ver workers/registro-de-execucoes.ts.
CREATE TABLE IF NOT EXISTS job_runs (
  id           BIGSERIAL PRIMARY KEY,
  nome         VARCHAR(60) NOT NULL,
  dia_atendido VARCHAR(10),
  iniciado_em  TIMESTAMP NOT NULL,
  concluido_em TIMESTAMP NOT NULL,
  ok           BOOLEAN NOT NULL,
  resultado    TEXT,
  erro         TEXT
);

CREATE INDEX IF NOT EXISTS job_runs_nome_concluido_em_idx
  ON job_runs (nome, concluido_em);
