-- dialeto: postgres

-- Trilha de auditoria: quem fez o que, e quando.
--
-- O sistema nao tinha resposta para "quem alterou este cadastro". Havia dois
-- pedacos, e nenhum dos dois era uma trilha:
--
--   motivos_de_acao        so inativar / excluir / reativar, e so quando a
--                          tela mandou o motivo.
--   client_status_history  so o ciclo de vida do cliente.
--
-- Alterar preco, trocar credencial de gateway, dar baixa em fatura, eliminar
-- titular pela LGPD ou disparar WhatsApp para a base inteira nao deixavam
-- rastro NENHUM no banco. Os dois ultimos saiam por `logger.warn`, que vive no
-- arquivo de log do container e some no primeiro `docker compose down -v`.
--
-- A ausencia ficou mais cara em 24/08/2026, quando eliminar titular, disparo
-- em massa e baixa manual viraram botao na tela.
--
-- ─── `campos` guarda NOME de campo, nunca valor ──────────────────────
--
-- Copiar o corpo da requisicao teria dois efeitos, os dois ruins:
--
--   1. `PUT /integrations` carrega `api_key`, `senha` e `token`, que vivem
--      CIFRADOS em tenant_integrations. A copia os deixaria em texto puro numa
--      tabela que a tela de Auditoria mostra: a tabela criada para vigiar
--      seria a maior brecha do sistema.
--   2. `PUT /clients/12` carrega CPF, telefone e endereco. A eliminacao de
--      titular anonimiza `clients` e nao alcancaria a copia daqui — a empresa
--      responderia "apagamos" com o dado ainda no banco.
--
-- O custo aceito, dito na cara: a trilha NAO diz o valor anterior.
--
-- Ver middleware/trilha-de-auditoria.ts e modules/auditoria/auditoria.routes.ts.
--
-- ─── Por que este arquivo existe, se o `db push` cria a tabela ───────
--
-- Porque `deploy.sh` faz push E migrador, mas nem todo caminho passa pelos
-- dois — e uma tabela ausente aqui nao derruba nada: a gravacao roda em
-- `.catch()`, para nao transformar falha de auditoria em falha da operacao do
-- usuario. O sintoma seria a trilha simplesmente nao registrar, que e
-- indistinguivel de "ninguem mexeu em nada".
--
-- Idempotente de proposito: numa instalacao onde o push ja passou, este
-- arquivo nao faz nada e registra-se como aplicado.

CREATE TABLE IF NOT EXISTS trilha_de_auditoria (
  id           BIGSERIAL PRIMARY KEY,
  -- Nulo em rota publica: login, webhook de gateway, assinatura de contrato
  -- pelo link. Essas linhas so aparecem para o super_admin.
  tenant_id    BIGINT,
  usuario_id   BIGINT,
  -- Congelado no momento da acao: o usuario pode ser renomeado ou desligado
  -- depois, e a trilha tem de continuar dizendo quem era naquele dia.
  usuario_nome VARCHAR(120),
  perfil       VARCHAR(30),
  metodo       VARCHAR(10) NOT NULL,
  rota         VARCHAR(200) NOT NULL,
  entidade     VARCHAR(60) NOT NULL,
  registro_id  VARCHAR(40),
  acao         VARCHAR(40) NOT NULL,
  -- Nomes dos campos enviados, separados por virgula. NUNCA os valores.
  campos       TEXT,
  resumo       VARCHAR(200),
  -- Sucesso, ou a recusa (401/403) que e evento de seguranca.
  status_http  INTEGER NOT NULL,
  ip           VARCHAR(45),
  criado_em    TIMESTAMP NOT NULL
);

-- Sem FK para `usuario_id` nem para `registro_id`, de proposito: a trilha tem
-- de sobreviver ao registro que ela descreve. Uma FK faria a exclusao de um
-- usuario apagar (ou impedir) justamente o historico do que ele fez.
CREATE INDEX IF NOT EXISTS idx_trilha_data
  ON trilha_de_auditoria (tenant_id, criado_em);
CREATE INDEX IF NOT EXISTS idx_trilha_registro
  ON trilha_de_auditoria (tenant_id, entidade, registro_id);
CREATE INDEX IF NOT EXISTS idx_trilha_usuario
  ON trilha_de_auditoria (tenant_id, usuario_id, criado_em);
