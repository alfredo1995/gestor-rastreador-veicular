-- dialeto: postgres

-- FILA DE SINCRONIZACAO — o repique que nao existia, nas duas direcoes.
--
-- ─── O que a vistoria de 27/08/2026 mediu ────────────────────────────
--
-- Duas linhas do check-list de integracao ficaram em "existe pela metade", e
-- as duas descrevem a MESMA falta:
--
--   "Sentido do fluxo — hoje e unidirecional (plataforma -> RASTOR)"
--   "Reprocessamento — nao ha fila de repique da sincronizacao"
--
-- A causa e uma so: **toda conversa com a plataforma e sem memoria.** Deu
-- certo, seguiu; deu errado, virou uma linha de log e acabou. Nao ha lugar no
-- banco onde uma intencao do RASTOR fique guardada ate a plataforma aceita-la.
--
-- ─── Por que isso nao e teorico ──────────────────────────────────────
--
-- Na madrugada de 27/08/2026 a plataforma recusou conexao 211 vezes em 9h
-- (`Connect Timeout Error` contra sistema.trackmax.com.br:443 — medido no log,
-- o cabecalho de `workers/sync-posicoes.ts` conta a apuracao inteira). Para as
-- POSICOES isso nao custou nada: a rodada seguinte reconsulta o estado atual e
-- o mapa se conserta sozinho.
--
-- Para uma ESCRITA, custa tudo. Se a regua de cobranca tivesse rodado naquela
-- madrugada, os `disabled: true` teriam falhado um a um, `dunning_executions`
-- guardaria `rastreador_falha`, e ninguem teria bloqueado ninguem — a empresa
-- acreditando que suspendeu o servico de quem nao paga. Nada, em lugar nenhum,
-- tentaria de novo.
--
-- ─── O que esta tabela e ─────────────────────────────────────────────
--
-- Uma caixa de saida (e de entrada) duravel: a intencao fica gravada, com o
-- numero de tentativas, o motivo da ultima falha e a hora da proxima. Um
-- worker drena. E o mesmo desenho de `whatsapp_queue`, que ja resolveu este
-- problema para as mensagens — e nao ha razao para inventar um segundo.
--
-- ─── O QUE ELA NAO GUARDA: a recusa por trava ────────────────────────
--
-- Com `TRACKING_SOMENTE_LEITURA=true` — o estado de producao hoje — o cliente
-- Traccar recusa todo metodo que nao seja GET. Essa recusa **nao entra aqui**,
-- e a decisao e deliberada.
--
-- Trava ligada nao e a plataforma fora do ar: e o RASTOR decidindo nao
-- escrever na base de um cliente real. Uma tentativa represada nao melhoraria
-- com o tempo — falharia identica na proxima rodada e na seguinte, para
-- sempre, enchendo a fila de linhas que so sabem falhar.
--
-- E o desfecho pior seria o oposto: se ela ACUMULASSE, no dia em que alguem
-- desligasse a trava desceria de uma vez todo o passivo represado — centenas
-- de `disabled: true` sobre clientes reais, decididos semanas antes, sem
-- ninguem esperando. E exatamente a armadilha que a v6.8.11 documentou para o
-- worker de faturas ("a primeira execucao alcanca todo o passivo de uma vez,
-- sem desfazer"), so que sobre o rastreamento que o cliente paga para ver.
--
-- Entao: trava ligada recusa NA HORA, o chamador registra como ja registrava
-- (`plataforma_somente_leitura` em `dunning_executions`), e a fila nao ve nada.
--
-- ─── Por que `carga`, e nao a promessa de refazer a chamada ──────────
--
-- A linha guarda o que precisa ser dito a plataforma, e nao um pedaco de
-- codigo. Quem drena a fila remonta a chamada a partir de `operacao` + `alvo`
-- + `carga`. Assim uma tentativa gravada hoje continua valendo depois de um
-- deploy que mudou a assinatura da funcao que a originou.
--
-- ─── A dedupe, e por que "a ultima intencao vence" ───────────────────
--
-- O indice unico parcial abaixo permite UMA linha viva (pendente/executando)
-- por (empresa, operacao, alvo). Quem enfileira sobre a mesma chave ATUALIZA
-- a carga em vez de acrescentar uma segunda linha.
--
-- Isto nao e economia de espaco, e correcao. O caso: a regua bloqueia um
-- cliente (`disabled: true`) e a plataforma esta fora; o cliente paga uma hora
-- depois e a reativacao pede `disabled: false`, tambem sem sucesso. Com duas
-- linhas na fila, a ordem de drenagem decide o desfecho — e se o bloqueio for
-- aplicado DEPOIS da reativacao, o cliente que pagou fica sem rastreamento,
-- com o sistema achando que reativou. Uma linha so, com a ultima intencao,
-- nao tem esse desfecho.
--
-- ─── Direcao de entrada ──────────────────────────────────────────────
--
-- `entrada.*` existe porque nem toda leitura se conserta sozinha. Posicao se
-- conserta: a proxima rodada e daqui a 120s e reconsulta tudo. Cadastro NAO:
-- a rodada e diaria, entao uma falha as 04:00 custa o dia inteiro. E evento
-- muito menos: evento e ocorrencia, nao estado — o que passou nao volta a ser
-- consultado por quem so pergunta "como esta agora".

CREATE TABLE IF NOT EXISTS fila_de_sincronizacao (
  id                BIGSERIAL PRIMARY KEY,
  tenant_id         BIGINT NOT NULL,
  -- `saida.*` o RASTOR fala; `entrada.*` o RASTOR pergunta. O prefixo esta no
  -- valor de proposito: quem le a tabela no psql entende a linha sem consultar
  -- o codigo, e um filtro por direcao e um LIKE.
  operacao          VARCHAR(40) NOT NULL,
  -- Quem sofre a operacao: o id do aparelho NA PLATAFORMA para as de saida.
  -- Nas de entrada nao ha alvo — e a empresa inteira —, e entra '-' em vez de
  -- NULL: no PostgreSQL, NULL nao colide com NULL num indice unico, e a dedupe
  -- deixaria de valer justamente para as linhas que mais se repetem.
  alvo              VARCHAR(120) NOT NULL DEFAULT '-',
  -- O que dizer, em JSON. Ver a nota sobre `carga` no cabecalho.
  carga             TEXT,
  -- pendente | executando | concluido | erro
  status            VARCHAR(20) NOT NULL DEFAULT 'pendente',
  tentativas        SMALLINT NOT NULL DEFAULT 0,
  -- O motivo da ULTIMA falha, com o texto que a plataforma deu. So o codigo
  -- HTTP manda quem investiga adivinhar entre credencial, aparelho apagado do
  -- outro lado e servidor saturado.
  erro              TEXT,
  -- Nulo significa "pode ir agora".
  proxima_tentativa TIMESTAMP,
  -- Quem enfileirou: regua, tela, worker. Sem isto, uma fila de 400 linhas
  -- iguais nao diz se veio de uma cobranca ou de alguem clicando.
  origem            VARCHAR(60),
  concluido_em      TIMESTAMP,
  created_at        TIMESTAMP NOT NULL,
  updated_at        TIMESTAMP NOT NULL
);

-- A consulta do worker: o que esta na hora de tentar, por empresa.
CREATE INDEX IF NOT EXISTS idx_fila_sinc_fila
  ON fila_de_sincronizacao (tenant_id, status, proxima_tentativa);

-- A dedupe. PARCIAL: so as linhas VIVAS disputam a chave. Sem o `WHERE`, uma
-- operacao concluida em marco impediria a mesma operacao em abril — e a
-- unicidade passaria a significar "isto so pode acontecer uma vez na
-- historia", que nao e o que se quer dizer.
CREATE UNIQUE INDEX IF NOT EXISTS idx_fila_sinc_viva
  ON fila_de_sincronizacao (tenant_id, operacao, alvo)
  WHERE status IN ('pendente', 'executando');

-- Para a tela e para o vigia: "o que esta encalhado?", sem varrer a tabela.
CREATE INDEX IF NOT EXISTS idx_fila_sinc_status
  ON fila_de_sincronizacao (status, proxima_tentativa);

-- ─── MARCA D'AGUA DA LEITURA ─────────────────────────────────────────
--
-- Onde cada leitura incremental parou. Sem isto, "reprocessar" nao tem de
-- onde recomecar: a alternativa e reconsultar uma janela fixa (perde o que for
-- mais antigo que ela) ou reconsultar tudo (36 mil eventos por dia, medidos em
-- producao em 27/08).
--
-- Tabela propria em vez de coluna em `tenants`: a marca e POR RECURSO
-- (eventos hoje; historico de rota amanha), e uma coluna por recurso faria a
-- tabela de empresas crescer a cada leitura nova.
CREATE TABLE IF NOT EXISTS sync_marcas (
  tenant_id     BIGINT NOT NULL,
  -- 'eventos', e o que vier depois.
  recurso       VARCHAR(40) NOT NULL,
  -- Ate quando ja foi lido. E o corte de tempo do proximo pedido.
  ate           TIMESTAMP,
  -- O maior id de evento ja gravado. O tempo sozinho nao basta: dois eventos
  -- podem cair no mesmo segundo, e um corte por tempo `>` perderia o segundo
  -- deles enquanto um `>=` o traria repetido.
  ultimo_id     BIGINT,
  atualizado_em TIMESTAMP NOT NULL,
  PRIMARY KEY (tenant_id, recurso)
);

-- ─── tracking_events: o id do evento NA PLATAFORMA ───────────────────
--
-- A tabela existia desde o schema V2, com tela que a le (`GET
-- /tracking/events`) e **nenhuma linha de codigo que a escreve**. Medido em
-- 27/08/2026: zero linhas, e `TraccarService` nem tinha metodo de eventos.
--
-- Ao passar a ingerir, a coluna que faltava e esta. Sem ela nao existe
-- reprocessamento: reler uma janela ja lida — que e exatamente o que uma
-- retentativa faz — gravaria o mesmo evento outra vez, e o alarme de corte de
-- energia apareceria em duplicata no historico do veiculo.
--
-- O id da plataforma serve porque e estavel e crescente (medido: 2737812859 a
-- 2738914337 numa janela de 24h). Casar por (veiculo, tipo, data_hora) seria
-- adivinhacao: dois `ignitionOn` do mesmo aparelho no mesmo segundo sao
-- possiveis, e seriam achatados num so.
ALTER TABLE tracking_events ADD COLUMN IF NOT EXISTS id_externo BIGINT;

-- Unico POR EMPRESA, e nao global: o id vem da plataforma de cada uma, e duas
-- empresas em plataformas diferentes podem legitimamente repetir o numero.
-- Parcial porque as linhas que um dia entrarem a mao (ou vierem de outra
-- origem) nao tem id externo, e varias delas com NULL nao podem colidir.
CREATE UNIQUE INDEX IF NOT EXISTS idx_tracking_events_externo
  ON tracking_events (tenant_id, id_externo)
  WHERE id_externo IS NOT NULL;

-- A tela lista por data. Sem isto, `ORDER BY created_at DESC` sobre uma tabela
-- que cresce alguns milhares de linhas por dia vira varredura completa — e o
-- indice que existia era (tenant_id, vehicle_id), que nao ajuda a ordenar.
CREATE INDEX IF NOT EXISTS idx_tracking_events_data
  ON tracking_events (tenant_id, data_hora);
