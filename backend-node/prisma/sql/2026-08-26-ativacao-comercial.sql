-- dialeto: ambos

-- ATIVACAO COMERCIAL DA MONTAGEM
--
-- ─── O buraco que esta coluna fecha ──────────────────────────────────
--
-- A vistoria de 26/08/2026 encontrou tres transicoes de status que nenhuma
-- linha de codigo executava. A primeira: concluir a Ordem de Servico gravava
-- `status='concluida'`, avisava o cliente, disparava o NPS — e terminava ali.
-- Nao mexia na montagem, nao gerava contrato e nao iniciava cobranca.
--
-- A causa de fundo nao era um `if` faltando: **nao existia, em lugar nenhum do
-- sistema, o conceito de ativacao comercial**. `device_assignments` sabia que
-- um rastreador estava fisicamente instalado num veiculo (`status='ativo'`) e
-- nao sabia se aquela placa estava FATURANDO. Sao coisas diferentes:
-- equipamento em comodato aguardando assinatura esta instalado e nao fatura;
-- cliente em teste gratuito idem.
--
-- ─── Por que a DATA, e nao um booleano ───────────────────────────────
--
-- Porque o contrato que o cliente assina pede a data, em tres lugares:
--
--   6.2   "A prestacao dos servicos tem inicio com a instalacao e ativacao"
--   12.2  "A primeira mensalidade sera calculada PRO RATA DIE a contar da
--          data de ativacao"
--   13.1  "O contrato vigorara pelo prazo indicado, contado da ativacao"
--
-- Um booleano responderia "esta ativo?" e deixaria "desde quando?" sem
-- resposta — e e o "desde quando" que decide quanto o cliente paga na primeira
-- fatura e quando o contrato vence. `ativado_em IS NOT NULL` da o booleano de
-- graca; o caminho inverso nao existe.
--
-- ─── As 403 montagens que ja existiam ────────────────────────────────
--
-- Elas NAO vieram de Ordem de Servico: vieram da sincronizacao com a
-- plataforma, e as 403 estao com `status='ativo'`, em operacao real, com
-- posicao chegando. Trata-las como "nao ativadas" faria a base inteira da
-- empresa nascer sem poder ser faturada.
--
-- Entao a migracao adota `data_instalacao` como data de ativacao onde ela
-- existe — que e a melhor evidencia disponivel de quando o servico comecou.
--
-- **57 das 403 nao tem `data_instalacao`.** Para essas, `ativado_em` fica
-- NULO de proposito. Inventar uma data aqui seria escolher, no escuro, quanto
-- o cliente paga na primeira fatura: a cluasula 12.2 conta os dias a partir
-- dela. Campo em branco e honesto e aparece no relatorio; campo chutado mente
-- com confianca e ninguem vai conferir depois.
--
-- Quem precisa preencher esses 57 e a operacao, olhando a ordem de servico em
-- papel ou o historico da plataforma. O vigia acusa enquanto houver montagem
-- ativa sem data.
--
-- Idempotente: rodar duas vezes nao muda nada, porque so preenche onde esta
-- nulo.

UPDATE device_assignments
   SET ativado_em = data_instalacao
 WHERE ativado_em IS NULL
   AND data_instalacao IS NOT NULL
   AND status = 'ativo';
