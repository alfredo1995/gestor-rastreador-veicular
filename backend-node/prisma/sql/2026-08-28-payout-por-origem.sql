-- dialeto: postgres

-- O FECHAMENTO PAGAVA ZERO A QUEM TRABALHOU
--
-- ─── O que acontecia ─────────────────────────────────────────────────
--
-- `previewTecnicos` devolve DUAS origens de propósito:
--
--   installers  -> o valor apurado das OS concluidas
--   users       -> pessoas com perfil instalador/suporte, sempre com valor 0
--                  ("sem fonte direta de valor a pagar", diz o comentario --
--                  a linha existe para alguem ajustar a mao pelo PUT)
--
-- O unico era `(tenant_id, tipo, pessoa_id, periodo)`, SEM `pessoa_origem`. E
-- `installers.id` e `users.id` sao sequencias INDEPENDENTES: elas colidem o
-- tempo todo.
--
-- Medido em 28/08/2026, no aceite, com o tecnico CARLOS EDUARDO DIAS:
--
--   previa:  pessoa_id 8 · installers · R$ 540,00
--            pessoa_id 8 · users      · R$   0,00
--   gravado: UMA linha  · R$ 0,00
--
-- O `generate` percorre as linhas em ordem: cria a de `installers` com R$ 540 e
-- entao encontra a de `users` como "ja existente" — mesma chave — e ATUALIZA o
-- valor para zero.
--
-- ─── Por que isso e grave e invisivel ────────────────────────────────
--
-- Nao ha erro em lugar nenhum. O fechamento fecha, a tela mostra a pessoa, e o
-- valor e R$ 0,00 — que se le como "nao produziu nada neste mes". Quem confere
-- pela PREVIA ve R$ 540 e quem paga pela LISTAGEM ve zero, e os dois numeros
-- vem do mesmo sistema.
--
-- O defeito so aparece quando o tecnico ganha conta no painel: ate ali existe
-- so a linha de `installers`. Foi exatamente o que fizemos hoje ao testar o app
-- do tecnico, e por isso o achado apareceu agora e nao antes.
--
-- ─── A correcao ──────────────────────────────────────────────────────
--
-- `pessoa_origem` entra no unico. Ela ja existia na tabela e ja vinha na
-- apuracao — o que faltava era o banco saber que duas pessoas de tabelas
-- diferentes com o mesmo id sao duas pessoas.
--
-- Idempotente: so cria o indice novo se ele ainda nao existir, e so derruba o
-- antigo depois.

-- 1. o unico novo, agora com a origem
CREATE UNIQUE INDEX IF NOT EXISTS uk_payouts_pessoa
  ON payouts (tenant_id, tipo, pessoa_origem, pessoa_id, periodo);

-- 2. o antigo sai: manter os dois faria o antigo continuar recusando a segunda
--    origem, e o defeito seguiria de pe com um indice novo por cima
DROP INDEX IF EXISTS payouts_tenant_id_tipo_pessoa_id_periodo_key;
