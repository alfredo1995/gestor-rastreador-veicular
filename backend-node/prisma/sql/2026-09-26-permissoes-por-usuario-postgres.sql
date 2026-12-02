-- dialeto: postgres

-- PERMISSOES POR USUARIO — por tela, com "ver" e "alterar".
--
-- Ate hoje o acesso era so por PERFIL, fixo no codigo: todo financeiro via o
-- mesmo que todo financeiro. O dono pediu, em 26/09/2026, marcar e desmarcar
-- tela por tela na conta de cada pessoa. NULO = padrao do perfil, que e
-- exatamente o comportamento de antes: nenhuma conta existente muda.

ALTER TABLE users ADD COLUMN IF NOT EXISTS permissoes TEXT;
