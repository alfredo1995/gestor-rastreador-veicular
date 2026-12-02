-- dialeto: postgres
--
-- SEGUNDO FATOR (TOTP) — o segredo, a data de ativacao e os codigos de resgate.
--
-- ─── Por que existe, se o `db push` ja cria isto ──────────────────────
-- Porque as duas etapas do deploy sao independentes, e o push nao roda em toda
-- publicacao — a de 08/09/2026 recriou so a `api`. Este delta e ADITIVO e
-- IDEMPOTENTE (`IF NOT EXISTS`): aplicado depois do push, nao faz nada;
-- aplicado sem ele, poe a estrutura de pe. E `schema_migrations` guarda quando
-- entrou, que o push nao guarda.
--
-- ─── Por que TEXT, e nao VARCHAR(255) ─────────────────────────────────
-- O segredo tem 32 caracteres em base32 e, cifrado (AES-256-CBC + prefixo
-- `ENC:` + base64), passa de 100. Cabe em 255 hoje — e foi exatamente esse
-- raciocinio que, na v6.8.31, deixou a chave do Asaas sem caber: 255 era um
-- limite pensado para o valor EM CLARO, e quando a coluna passou a guardar o
-- cifrado o limite perdeu relacao com o conteudo. As sete colunas cifradas ja
-- foram alinhadas para TEXT naquele dia; esta nasce alinhada.
--
-- ─── Por que a ativacao e uma DATA, e nao um booleano ─────────────────
-- Mesma escolha de `device_assignments.ativado_em` (v6.8.14): o booleano
-- responde "esta ligado?" e perde "desde quando?" — que e o que se pergunta
-- numa auditoria de acesso. `IS NOT NULL` devolve o booleano de graca; o
-- inverso nao existe.
--
-- E ela e o que separa segredo GERADO de segredo CONFIRMADO. Entre pedir o QR
-- Code e digitar o primeiro codigo, o segredo ja esta gravado e o 2FA ainda
-- NAO vale — senao quem fechasse a tela no meio ficaria trancado para fora,
-- com um segredo que nenhum aplicativo guardou.

ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_segredo TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_ativado_em TIMESTAMP(3);

-- Os codigos de resgate.
--
-- ─── Por que uma tabela, e nao uma coluna com a lista ─────────────────
-- Cada codigo tem estado PROPRIO: ele e de uso unico, e o dia em que foi
-- gasto e a informacao que interessa. Numa coluna JSON, marcar um como usado
-- seria reescrever a lista inteira — e duas sessoes gastando codigos ao mesmo
-- tempo se sobrescreveriam, com a ultima escrita apagando o consumo da outra.
--
-- ─── Por que HASH, e nao o codigo ─────────────────────────────────────
-- Eles sao equivalentes a senha: quem tiver a lista entra sem o celular.
-- Guardados como bcrypt, o dump do banco nao os entrega — a mesma decisao de
-- `users.senha`.
CREATE TABLE IF NOT EXISTS totp_codigos_de_resgate (
    id          BIGSERIAL PRIMARY KEY,
    user_id     BIGINT      NOT NULL,
    codigo_hash VARCHAR(255) NOT NULL,
    usado_em    TIMESTAMP(3),
    created_at  TIMESTAMP(3) NOT NULL,

    -- CASCADE: o codigo so existe por causa do usuario, e a tela de Usuarios
    -- APAGA usuario. Com RESTRICT, excluir alguem com 2FA ligado passaria a
    -- falhar — quebrando um fluxo que funciona hoje.
    CONSTRAINT fk_totp_resgate_user FOREIGN KEY (user_id)
        REFERENCES users (id) ON DELETE CASCADE
);

-- A consulta e sempre "os codigos NAO USADOS deste usuario".
CREATE INDEX IF NOT EXISTS idx_totp_resgate_user ON totp_codigos_de_resgate (user_id, usado_em);
