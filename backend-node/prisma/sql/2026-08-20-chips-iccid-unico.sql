-- dialeto: ambos

-- ICCID unico por empresa.
--
-- Por que no BANCO e nao so na rota: a rota /chips ja recusa duplicado, mas a
-- sincronizacao grava chip direto pelo Prisma (sync.routes.ts) e nao passa por
-- ela. O indice pega os dois caminhos.
--
-- Conferido em 20/08/2026 ANTES de criar, porque indice unico sobre base suja
-- falha e deixa o deploy pela metade:
--
--   377 chips, todos de um tenant
--   0 ICCID duplicado dentro do tenant
--   0 ICCID duplicado entre tenants
--   0 ICCID nulo ou vazio
--
-- A LINHA nao ganhou indice. Ela e opcional, e um indice unico comum trataria
-- varias linhas vazias como colisao; o certo seria um indice PARCIAL, que o
-- Prisma nao sabe declarar — ficaria so aqui, e o `db push` do deploy o
-- desfaria (foi o que aconteceu com uk_chips_device). Enquanto isso a linha
-- duplicada e barrada na rota e prevenida na sincronizacao.
--
-- Aditivo e reaplicavel.

CREATE UNIQUE INDEX IF NOT EXISTS uk_chips_tenant_iccid ON chips (tenant_id, iccid);
