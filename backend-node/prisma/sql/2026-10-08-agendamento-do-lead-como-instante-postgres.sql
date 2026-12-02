-- dialeto: postgres

-- O AGENDAMENTO DO LEAD PASSA A SER UM INSTANTE DE VERDADE
--
-- ─── O prejuizo real, medido em 08/10/2026 ──────────────────────────
--
-- Relato, pela terceira vez em dois dias: "o agendamento ainda troca o
-- horario". O campo e a Proxima Acao do lead — o unico `datetime-local` do
-- painel, e o que a equipe de vendas chama de agendamento.
--
-- A correcao da manha de 08/10 partiu de uma premissa DEDUZIDA do codigo: que
-- a coluna guardava o instante (`17:30Z`) e que a tela errava ao recortar o
-- ISO. Medido depois, pelo Prisma, contra a coluna de verdade:
--
--   instante enviado:    2026-10-08T16:40:00.000Z   (13:40 em Sao Paulo)
--   gravado na coluna:   13:40            <- a HORA DE PAREDE, nao o instante
--   Prisma devolve:      13:40:00.000Z    <- um `Z` que e MENTIRA
--
-- `timestamp without time zone` nao guarda fuso. O Prisma converte o instante
-- pelo fuso da SESSAO do PostgreSQL na ESCRITA (aqui `America/Sao_Paulo`) e
-- **nao converte na LEITURA**: carimba `Z` em hora de parede. Essa assimetria
-- e a causa, e ela nao esta no frontend.
--
-- Entao o recorte do ISO estava CERTO para esta coluna. Trocar o recorte por
-- conversao fez a ficha e o formulario concordarem em **-3h** — o defeito
-- trocou de sinal, e so. Era isso o "ainda".
--
-- ─── Por que a coluna, e nao a tela ─────────────────────────────────
--
-- Tres telas leem este campo (formulario do funil, ficha do lead, cartao da
-- lista) e DUAS delas convertem o `Z`. Consertar na tela exigiria que as tres
-- soubessem que o `Z` da API e falso — uma regra invisivel, que a quarta tela
-- nao vai saber e que nenhuma medicao revela.
--
-- Com `timestamptz` o `Z` passa a ser verdade e as tres ficam certas sem
-- combinar nada. De quebra, a escrita deixa de depender do fuso da sessao do
-- PostgreSQL, que ninguem declara em lugar nenhum deste repositorio — ver
-- [[tres-relogios-vps-app-banco]].
--
-- ─── Por que a conversao do dado existente esta certa ───────────────
--
-- Os valores guardados sao hora de parede de Sao Paulo: tanto a escrita de
-- antes ("2026-10-09T14:30" cru, resolvido no `TZ` da API) quanto a de hoje
-- (instante explicito, convertido pela sessao do banco) gravaram a hora
-- combinada. `AT TIME ZONE 'America/Sao_Paulo'` le cada uma nesse relogio e
-- devolve o instante correspondente.
--
-- O fuso vai ESCRITO, e nao herdado da sessao: um delta que dependesse de
-- `SHOW timezone` daria resultado diferente se rodasse na restauracao de
-- backup, onde quem executa e o cron do HOST (relogio de Berlin) — e a
-- diferenca seriam 5h caladas em cima do dado de 1.379 leads.

DO $$
BEGIN
  -- Idempotente pelo TIPO, nao por tabela de controle: delta convertido duas
  -- vezes deslocaria todo agendamento de novo, e o `migrar.mjs` nao e a unica
  -- forma de este arquivo ser executado (restauracao, banco novo, maquina de
  -- quem desenvolve).
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'client_leads'
       AND column_name = 'proxima_acao'
       AND data_type = 'timestamp without time zone'
  ) THEN
    ALTER TABLE client_leads
      ALTER COLUMN proxima_acao TYPE timestamptz(3)
      USING proxima_acao AT TIME ZONE 'America/Sao_Paulo';
    RAISE NOTICE 'client_leads.proxima_acao convertida para timestamptz(3)';
  ELSE
    RAISE NOTICE 'client_leads.proxima_acao ja e timestamptz — nada a fazer';
  END IF;
END $$;
