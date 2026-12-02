-- dialeto: postgres

-- INDICADORES — quem traz cliente sem ser cliente.
--
-- Ate hoje indicador so podia ser CLIENTE (`referrals.indicador_client_id`).
-- O parceiro que mais indica numa empresa de rastreamento costuma ser o
-- mecanico, o despachante ou o corretor de seguro — e ele nao tinha onde ser
-- cadastrado. Pedido do dono em 26/09/2026, dentro de Equipe.
--
-- Aditivo e idempotente (`IF NOT EXISTS`), como os demais: aplicado depois do
-- `db push` nao faz nada; sem ele, poe a tabela de pe.

CREATE TABLE IF NOT EXISTS indicadores (
    id                BIGSERIAL PRIMARY KEY,
    tenant_id         BIGINT       NOT NULL,
    nome              VARCHAR(255) NOT NULL,
    cpf_cnpj          VARCHAR(20),
    telefone          VARCHAR(20),
    email             VARCHAR(255),
    cidade            VARCHAR(100),
    chave_pix         VARCHAR(120),
    recompensa_padrao DECIMAL(10, 2),
    observacao        TEXT,
    status            VARCHAR(20)  NOT NULL DEFAULT 'ativo',
    created_at        TIMESTAMP(3),
    updated_at        TIMESTAMP(3)
);

CREATE INDEX IF NOT EXISTS indicadores_tenant_id_status_idx ON indicadores (tenant_id, status);
