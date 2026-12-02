-- dialeto: postgres

-- SEGREDO CIFRADO NAO CABE EM VARCHAR(255)
--
-- ─── O defeito, medido em producao em 28/08/2026 ─────────────────────
--
-- O dono tentou cadastrar a chave do Asaas oito vezes pela tela do Painel
-- Master. As oito responderam **HTTP 500**, e o painel mostrou "Estamos
-- passando por uma instabilidade" — a mensagem generica de erro nao tratado.
-- Do lado dele parecia que salvava e o valor sumia; so dava para sair do modal
-- pelo Cancelar.
--
-- A excecao real era:
--
--   Invalid `prisma.tenants.update()` invocation:
--   The provided value for the column is too long for the column's type.
--
-- ─── A aritmetica ────────────────────────────────────────────────────
--
-- `tenants.integ_billing_token` guarda o segredo CIFRADO (AES-256-CBC, prefixo
-- `ENC:`, IV + corpo em base64). A cifra cresce o valor em ~35%:
--
--     chave de 160 chars  ->  260 cifrada    ESTOURA
--     chave de 178 chars  ->  284 cifrada    ESTOURA
--     chave de 200 chars  ->  304 cifrada    ESTOURA
--
-- A chave do Asaas tem ~178 caracteres. **Nenhuma chave Asaas jamais coube
-- nesta coluna** — e como ela e o unico caminho com TELA para configurar
-- gateway, o efeito e que NENHUMA empresa poderia usar o Asaas por aqui.
--
-- A vistoria registrava "Meio de pagamento — nenhum gateway configurado" e a
-- leitura natural era "ninguem contratou". A causa era outra: o sistema era
-- FISICAMENTE INCAPAZ de guardar a credencial.
--
-- ─── Por que 255 estava errado desde sempre ──────────────────────────
--
-- 255 e um limite pensado para o valor EM CLARO. Depois que a coluna passou a
-- guardar o valor cifrado (a paridade com o PHP, em `core/crypto.ts`), o
-- limite deixou de ter relacao com o conteudo: o tamanho final depende do
-- comprimento do segredo, e segredo de gateway nao tem tamanho previsivel —
-- o do Asaas tem 178 caracteres, o do Inter e um certificado inteiro.
--
-- ─── TEXT, e nao um numero maior ─────────────────────────────────────
--
-- Trocar 255 por 500 adiaria o mesmo defeito para a proxima credencial longa,
-- e o sintoma voltaria identico: 500 mudo, valor que "some". `tenant_integrations`
-- — a tabela nova, para o mesmo tipo de dado — ja usa TEXT desde que nasceu.
-- Isto e alinhar as duas, e nao inventar um limite.
--
-- ─── As sete colunas, e nao so a que quebrou ─────────────────────────
--
-- Todas as sete sao cifradas por `ENCRYPTED_FIELDS` em `tenants.service.ts`.
-- Corrigir so `integ_billing_token` deixaria as outras seis esperando a
-- primeira credencial longa — e o defeito voltaria com outro nome.
--
-- CONFERIDO ANTES, no banco de producao: nenhuma das sete e indexada (o unico
-- indice de coluna parecida e `tenants_portal_api_token_hash_idx`, que e de
-- outra coluna), e o maior valor gravado hoje tem 68 caracteres. No PostgreSQL
-- varchar->text nao reescreve a tabela.
--
-- O gemeo MariaDB e `-mariadb.sql`: la a sintaxe e `MODIFY`, e nao
-- `ALTER COLUMN ... TYPE`.

ALTER TABLE tenants ALTER COLUMN api_email TYPE TEXT;
ALTER TABLE tenants ALTER COLUMN api_senha TYPE TEXT;
ALTER TABLE tenants ALTER COLUMN api_token TYPE TEXT;
ALTER TABLE tenants ALTER COLUMN integ_whatsapp_token TYPE TEXT;
ALTER TABLE tenants ALTER COLUMN integ_billing_token TYPE TEXT;
ALTER TABLE tenants ALTER COLUMN integ_smtp_senha TYPE TEXT;
ALTER TABLE tenants ALTER COLUMN integ_sms_token TYPE TEXT;
