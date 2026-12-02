-- dialeto: mysql
--
-- Escrito quando o MariaDB era producao (ate 19/08/2026). Todo o conteudo
-- deste arquivo esta declarado nos DOIS schemas Prisma, entao uma instalacao
-- nova sobre PostgreSQL recebe a mesma estrutura pelo `prisma db push` — este
-- delta existe so para o banco MariaDB que ja estava de pe. Conferido em
-- 21/08/2026, coluna a coluna, contra schema.postgres.prisma.

-- Nota fiscal: campos exigidos pelo provedor CaptureServices
--
-- MOTIVO
-- A emissao de NFS-e ja existia com franquia mensal por pacote (fiscal_packages
-- / fiscal_contracts), mas com um unico caminho de saida: o Asaas. O Asaas
-- guarda o cadastro do prestador na propria conta, entao bastavam servico
-- municipal, aliquota de ISS e deducoes.
--
-- O CaptureServices (portalenfse.com.br/captureservices.asmx) nao guarda nada:
-- cada chamada de eNFSe carrega prestador, inscricao municipal, codigo de
-- tributacao do RPS e os quatro tributos federais (PIS, COFINS, CSLL, IR).
-- Esses valores variam por prefeitura e por regime tributario do emitente,
-- entao sao configuracao da empresa, nao constante de codigo.
--
-- A operacao eNFSe2026 acrescenta IBS e CBS (reforma tributaria). Como as duas
-- operacoes convivem no mesmo contrato do provedor, `layout_2026` escolhe qual
-- usar em vez de forcar a migracao de todo mundo de uma vez.
--
-- O QUE NAO MUDA
-- Nada de franquia. Pacote, contrato, contagem do periodo e marcacao de
-- excedente sao os mesmos para os dois provedores: `fiscal_settings.provider`
-- troca o transporte da nota, nao a regra de quantas cabem no mes. Empresa
-- que nao mexer em nada continua no Asaas — o default da coluna nao muda.
--
-- Tudo aditivo, todas as colunas com default ou nulas. Pode rodar com o
-- sistema no ar; IF NOT EXISTS deixa reaplicar sem erro.

ALTER TABLE fiscal_settings
  ADD COLUMN IF NOT EXISTS inscricao_municipal VARCHAR(30)  NULL          AFTER dias_para_emitir,
  ADD COLUMN IF NOT EXISTS tributacao_rps      VARCHAR(10)  NOT NULL DEFAULT 'T' AFTER inscricao_municipal,
  ADD COLUMN IF NOT EXISTS aliquota_pis        DECIMAL(5,2) NOT NULL DEFAULT 0   AFTER tributacao_rps,
  ADD COLUMN IF NOT EXISTS aliquota_cofins     DECIMAL(5,2) NOT NULL DEFAULT 0   AFTER aliquota_pis,
  ADD COLUMN IF NOT EXISTS aliquota_csll       DECIMAL(5,2) NOT NULL DEFAULT 0   AFTER aliquota_cofins,
  ADD COLUMN IF NOT EXISTS aliquota_ir         DECIMAL(5,2) NOT NULL DEFAULT 0   AFTER aliquota_csll,
  ADD COLUMN IF NOT EXISTS aliquota_ibs        DECIMAL(5,2) NOT NULL DEFAULT 0   AFTER aliquota_ir,
  ADD COLUMN IF NOT EXISTS aliquota_cbs        DECIMAL(5,2) NOT NULL DEFAULT 0   AFTER aliquota_ibs,
  ADD COLUMN IF NOT EXISTS layout_2026         TINYINT      NOT NULL DEFAULT 0   AFTER aliquota_cbs,
  ADD COLUMN IF NOT EXISTS email_notificacao   VARCHAR(255) NULL                 AFTER layout_2026;

-- A credencial do CaptureServices (usuario e senha do portal, cifrados) vai
-- para tenant_integrations com tipo='captureservices', reaproveitando as
-- colunas `usuario`, `senha` e `url` que ja existem. `config_extra` aceita
-- {"team_id":"...","cnpj":"..."} para quem ja recebeu o TeamID pronto do
-- portal e quer poupar a chamada GetTeamID a cada sessao.
--
-- Nenhuma tabela nova: o indice (tenant_id, tipo) ja atende a busca.
