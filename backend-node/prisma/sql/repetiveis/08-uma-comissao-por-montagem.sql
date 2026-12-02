-- dialeto: postgres

-- UMA COMISSAO DE ATIVACAO POR MONTAGEM
--
-- Em `repetiveis/` pelo mesmo motivo do `05`: o Prisma 5 nao expressa
-- unicidade PARCIAL, entao este indice nao pode ser declarado no schema — e
-- tudo que nao esta no schema o `prisma db push` REMOVE, sem avisar e sem
-- erro. O deploy roda o push ANTES do migrador, entao sem este arquivo o
-- indice desapareceria a cada publicacao.
--
-- ─── O que ele impede ────────────────────────────────────────────────
--
-- A comissao passou a nascer na ATIVACAO da montagem (v6.8.26). Sem o indice,
-- qualquer caminho que ative a mesma montagem de novo cria uma segunda linha,
-- e o vendedor recebe duas vezes pela mesma placa. O codigo ja confere antes
-- de gravar; este indice e o que garante quando a conferencia e o INSERT
-- acontecem em paralelo — duas conclusoes da mesma OS ao mesmo tempo passam
-- as duas pela leitura e chegam juntas na escrita.
--
-- ─── Por que por MONTAGEM, e nao por PLACA ───────────────────────────
--
-- Sao dois casos reais e opostos:
--
--   REEXECUCAO ...... concluir a mesma OS duas vezes nao pode pagar duas
--                     vezes. Por montagem, nao paga: a linha ja existe.
--
--   CLIENTE QUE VOLTA  cliente cancela, o rastreador e retirado
--                     (`status='removido'`), e dois anos depois ele contrata
--                     de novo. E uma venda NOVA, com montagem NOVA, e deve
--                     pagar. Um unico por PLACA impediria — e o vendedor da
--                     segunda venda ficaria sem comissao, sem nada no sistema
--                     dizendo por que.
--
-- ─── Por que PARCIAL ─────────────────────────────────────────────────
--
-- `WHERE device_assignment_id IS NOT NULL` porque a comissao do caminho ANTIGO
-- (`origem='cadastro'`) nao tem montagem. Sem o `WHERE`, a segunda comissao de
-- cadastro colidiria com a primeira — as duas com a coluna nula.
--
-- CONFERIDO ANTES: `seller_commissions` estava em ZERO linhas em 27/08/2026,
-- entao o indice entra sem precisar limpar nada.

CREATE UNIQUE INDEX IF NOT EXISTS idx_comissao_por_montagem
  ON seller_commissions (tenant_id, device_assignment_id)
  WHERE device_assignment_id IS NOT NULL;
