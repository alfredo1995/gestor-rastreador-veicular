-- dialeto: postgres

-- O PADRAO DA COLUNA TAMBEM PRECISA FALAR A MESMA LINGUA
--
-- Desde 28/09/2026 o Cadastro da Empresa grava texto livre em caixa alta (ver
-- `caixa` em empresa.catalogo.ts): a tela digita assim e o servidor normaliza
-- ao salvar. Mas `tenants.pais` tem padrao NA COLUNA, e ele continuava
-- "Brasil": empresa recem-criada nascia com o unico campo em caixa mista da
-- aba de Endereco, sem que ninguem tivesse digitado nada.
--
-- Padrao de coluna nao passa pela regra da aplicacao — e por isso que ele
-- precisa ser corrigido aqui, e nao no catalogo. O valor ja gravado nas
-- empresas existentes e assunto de
-- `scripts/padronizar-caixa-do-cadastro.mjs`, que le a lista de campos do
-- proprio catalogo em vez de repeti-la num UPDATE.

ALTER TABLE tenants ALTER COLUMN pais SET DEFAULT 'BRASIL';
