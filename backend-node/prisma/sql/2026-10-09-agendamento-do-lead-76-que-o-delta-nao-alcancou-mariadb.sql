-- dialeto: mysql

-- O CONSERTO DO LEAD 76 QUE RODOU, FICOU VERDE E NAO MEXEU EM NADA
--
-- Gemeo do `-postgres.sql`, onde esta a historia inteira. Em resumo: o delta de
-- 08/10 comparava `proxima_acao` com um literal de timestamp SEM fuso contra
-- uma coluna `timestamptz`, o PostgreSQL resolveu o literal na zona da sessao
-- (`America/Sao_Paulo`) e o `WHERE` nunca casou — zero linhas, nenhum erro,
-- nome gravado como aplicado.
--
-- ─── Por que o gemeo MySQL nao tinha esse defeito ───────────────────
--
-- Aqui a coluna e `DATETIME`, que nao tem fuso: o valor e guardado naive em UTC
-- e a comparacao com `'2026-10-16 21:00:00'` e literal, sem zona nenhuma para
-- escolher errado. O defeito era exclusivo do dialeto com fuso — que e
-- justamente o que roda em producao.
--
-- ─── Por que aqui nao ha a guarda que estoura ───────────────────────
--
-- A versao PostgreSQL ESTOURA quando nao acha a linha, que e o conserto de
-- fundo. No MySQL isso exigiria `SIGNAL` dentro de um bloco composto, e o
-- migrador manda UM comando por chamada (`$executeRawUnsafe`) — bloco composto
-- nao passa. O MariaDB tambem saiu de producao em 28/09/2026 e este arquivo
-- existe so para manter os dois dialetos em paralelo, enquanto o type-base
-- MySQL nao e excisado.
--
-- ANA FABIA (empresa 65, DRIVE RASTREAMENTO), 16/10: a tela mostrava 18:00 e
-- passa a mostrar 15:00. `updated_at` fica como esta de proposito — conserto de
-- dado nao e trabalho feito no lead.

UPDATE client_leads
   SET proxima_acao = DATE_SUB(proxima_acao, INTERVAL 3 HOUR)
 WHERE id = 76
   AND tenant_id = 65
   AND proxima_acao = '2026-10-16 21:00:00';
