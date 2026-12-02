-- dialeto: postgres

-- Cadastro da Empresa como base central de parametrizacao.
--
-- ── Por que ────────────────────────────────────────────────────────────
--
-- A mesma empresa estava gravada em DOIS lugares: `tenants` (formulario do
-- super_admin) e `tenant_settings.empresa_*` (secao "Minha Empresa" da tela de
-- Configuracoes). Nada mantinha os dois iguais, e os consumidores estavam
-- divididos: a geracao de contrato lia `tenants.empresa_nome` e
-- `tenants.cnpj`, enquanto a tela gravava em `tenant_settings.empresa_nome` e
-- `tenant_settings.empresa_cnpj`.
--
-- Efeito pratico: corrigir o CNPJ na tela de Configuracoes NAO mudava o CNPJ
-- do contrato gerado, e nada avisava. O contrato saia com o dado velho ate
-- alguem conferir a mao.
--
-- Conferido em 21/08/2026 na producao: as colunas `empresa_*` de
-- `tenant_settings` estao TODAS vazias nos dois tenants — a secao existe na
-- tela desde sempre e nunca foi preenchida. Por isso a copia abaixo nao tem
-- conflito a resolver: nao ha valor divergente, ha um lado vazio.
--
-- Fonte unica a partir daqui: `tenants`. As colunas `empresa_*` continuam
-- existindo para nao quebrar leitura antiga, mas nada mais escreve nelas.
--
-- ── O que este arquivo faz ─────────────────────────────────────────────
--
--   1. acrescenta a `tenants` os campos que so existiam em tenant_settings
--      (IE, IM, responsavel, numero, complemento, ...) e os fiscais novos;
--   2. copia para `tenants` o que porventura exista em `tenant_settings`,
--      SEM sobrescrever valor ja preenchido em `tenants`;
--   3. cria `tenant_parametros`, onde ficam os grupos de parametro que nao
--      tem coluna propria (contratos, ordens de servico, cobranca).
--
-- Idempotente: pode rodar duas vezes.

-- ── 1. Colunas novas em tenants ────────────────────────────────────────

ALTER TABLE tenants ADD COLUMN IF NOT EXISTS numero              VARCHAR(20);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS complemento         VARCHAR(100);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS pais                VARCHAR(50) DEFAULT 'Brasil';
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS responsavel         VARCHAR(255);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS cpf_responsavel     VARCHAR(14);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS data_abertura       DATE;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS email_financeiro    VARCHAR(255);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS whatsapp            VARCHAR(20);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS logo_url            VARCHAR(500);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS inscricao_estadual  VARCHAR(30);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS inscricao_municipal VARCHAR(30);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS regime_tributario   VARCHAR(30);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS cnae                VARCHAR(20);

-- ── 2. Copia do que existir em tenant_settings ─────────────────────────
--
-- `NULLIF(x, '')` porque a tela gravava string vazia, nao NULL: sem isto a
-- copia trocaria o dado bom de `tenants` por vazio. `COALESCE` na ordem
-- (tenants, settings) garante que o lado ja preenchido vence.

UPDATE tenants t SET
  numero              = COALESCE(NULLIF(t.numero, ''),              NULLIF(s.empresa_numero, '')),
  complemento         = COALESCE(NULLIF(t.complemento, ''),         NULLIF(s.empresa_complemento, '')),
  pais                = COALESCE(NULLIF(t.pais, ''),                NULLIF(s.empresa_pais, ''), 'Brasil'),
  responsavel         = COALESCE(NULLIF(t.responsavel, ''),         NULLIF(s.empresa_responsavel, '')),
  cpf_responsavel     = COALESCE(NULLIF(t.cpf_responsavel, ''),     NULLIF(s.empresa_cpf_responsavel, '')),
  email_financeiro    = COALESCE(NULLIF(t.email_financeiro, ''),    NULLIF(s.empresa_email_financeiro, '')),
  whatsapp            = COALESCE(NULLIF(t.whatsapp, ''),            NULLIF(s.empresa_whatsapp, '')),
  logo_url            = COALESCE(NULLIF(t.logo_url, ''),            NULLIF(s.empresa_logo_url, '')),
  inscricao_estadual  = COALESCE(NULLIF(t.inscricao_estadual, ''),  NULLIF(s.empresa_ie, '')),
  inscricao_municipal = COALESCE(NULLIF(t.inscricao_municipal, ''), NULLIF(s.empresa_im, '')),
  -- Endereco e contato: `tenants` ja e o lado povoado hoje, mas se um dia
  -- alguem tiver preenchido so a tela, o dado vem para ca em vez de sumir.
  endereco            = COALESCE(NULLIF(t.endereco, ''),            NULLIF(s.empresa_endereco, '')),
  bairro              = COALESCE(NULLIF(t.bairro, ''),              NULLIF(s.empresa_bairro, '')),
  cidade              = COALESCE(NULLIF(t.cidade, ''),              NULLIF(s.empresa_cidade, '')),
  estado              = COALESCE(NULLIF(t.estado, ''),              NULLIF(s.empresa_uf, '')),
  cep                 = COALESCE(NULLIF(t.cep, ''),                 NULLIF(s.empresa_cep, '')),
  site                = COALESCE(NULLIF(t.site, ''),                NULLIF(s.empresa_site, '')),
  nome_fantasia       = COALESCE(NULLIF(t.nome_fantasia, ''),       NULLIF(s.empresa_nome_fantasia, '')),
  updated_at          = t.updated_at
FROM tenant_settings s
WHERE s.tenant_id = t.id;

-- Inscricao municipal do fiscal: quem ja configurou NFS-e informou a IM em
-- `fiscal_settings`. Trazer para o cadastro evita pedir de novo o mesmo dado —
-- e evita as duas divergirem, que e o problema que este arquivo resolve.
UPDATE tenants t
   SET inscricao_municipal = NULLIF(f.inscricao_municipal, '')
  FROM fiscal_settings f
 WHERE f.tenant_id = t.id
   AND COALESCE(t.inscricao_municipal, '') = ''
   AND COALESCE(f.inscricao_municipal, '') <> '';

-- ── 3. Parametros sem coluna propria ───────────────────────────────────
--
-- Grupo por linha, valores em JSONB. O formato de cada grupo e declarado em
-- src/modules/empresa/empresa.catalogo.ts, que tambem valida a escrita — a
-- coluna aceitar qualquer JSON nao significa que a API aceite.
--
-- Por que JSONB e nao uma coluna por parametro: sao ~40 parametros hoje e a
-- lista cresce a cada modulo novo. Coluna por parametro faria `tenants` passar
-- de 100 colunas e exigiria migracao para cada ajuste de regra de negocio.

CREATE TABLE IF NOT EXISTS tenant_parametros (
  id         BIGSERIAL PRIMARY KEY,
  tenant_id  BIGINT NOT NULL,
  grupo      VARCHAR(40) NOT NULL,
  valores    JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMP,
  updated_at TIMESTAMP
);

-- Um grupo por empresa. Sem isto, duas gravacoes concorrentes criam duas
-- linhas do mesmo grupo e a leitura passa a devolver uma delas ao acaso —
-- parametro que muda sozinho entre dois F5.
CREATE UNIQUE INDEX IF NOT EXISTS tenant_parametros_tenant_grupo_key
  ON tenant_parametros (tenant_id, grupo);
