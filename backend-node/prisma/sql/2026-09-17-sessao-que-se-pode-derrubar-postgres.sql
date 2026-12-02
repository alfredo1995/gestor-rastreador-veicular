-- dialeto: postgres

-- SESSAO QUE SE PODE DERRUBAR
--
-- Ate 17/09/2026 nao havia como revogar um token do RASTOR. `POST /auth/logout`
-- so apagava o token no navegador ("JWT stateless: logout limpa client-side",
-- dizia o codigo), e trocar a senha nao invalidava nada. Como `/auth/refresh`
-- assina um token novo com `iat` novo, a janela de 48h recomecava a cada
-- renovacao: um token vazado valia para sempre.
--
-- A coluna guarda o instante a partir do qual as sessoes valem. `requireAuth` e
-- o refresh comparam o `iat` do token com ela; sair da conta e trocar a senha
-- gravam `now()`.
--
-- NULL = nenhuma revogacao ate hoje, que e o estado de toda conta existente:
-- ninguem e deslogado pela aplicacao deste delta.

ALTER TABLE users ADD COLUMN IF NOT EXISTS sessoes_validas_apos TIMESTAMP(3) NULL;
