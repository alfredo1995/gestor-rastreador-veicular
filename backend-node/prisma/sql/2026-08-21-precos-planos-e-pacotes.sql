-- dialeto: postgres

-- Tabela de precos do RASTOR: faixas de mensalidade, pacotes e assinaturas
--
-- ── O que existia ──────────────────────────────────────────────────────
--
-- `platform_plans` guardava so `max_veiculos` e um valor. A tabela comercial e
-- por FAIXA ("51 a 100 placas"), e a primeira faixa nao e valor fixo: e R$ 1,00
-- por placa com piso de R$ 50,00. Sem `min_veiculos` nao da para dizer a qual
-- faixa uma empresa pertence, e sem `valor_minimo` nao da para representar o
-- piso — os dois estavam faltando.
--
-- Os 12 planos gravados sao anteriores a esta tabela e nao batem com ela
-- (Plano 50 Placas estava R$ 100,00; a tabela diz R$ 50,00 de piso). Este
-- arquivo NAO os altera: quem troca preco de plano contratado e decisao
-- comercial, nao migracao. O seed cria as faixas novas ao lado.
--
-- `fiscal_packages` + `fiscal_contracts` ja resolviam o problema — para UM
-- modulo. Cobranca digital, captura de notas, consulta de placa e WhatsApp
-- precisam do mesmo: catalogo de pacotes, contratacao por empresa, franquia e
-- excedente. Repetir o par por modulo seriam cinco copias divergindo; as
-- tabelas abaixo generalizam, e o fiscal passa a ser mais um caso.
--
-- ── O que este arquivo cria ────────────────────────────────────────────
--
--   platform_plans      +min_veiculos, +valor_minimo, +setup, +sob_consulta
--   catalogo_pacotes    o preco de cada pacote, por modulo (super_admin edita)
--   tenant_assinaturas  o que CADA empresa contratou, e por quanto
--   consumo_eventos     o registro de uso dos modulos que nao tinham tabela
--
-- Idempotente.

-- ── 1. Faixas de placas em platform_plans ──────────────────────────────

-- Onde a faixa comeca. Sem ele, "51 a 100" e indistinguivel de "ate 100".
ALTER TABLE platform_plans ADD COLUMN IF NOT EXISTS min_veiculos INTEGER NOT NULL DEFAULT 0;

-- Piso da cobranca por placa. Usado quando `valor_por_veiculo` > 0: a conta e
-- `max(quantidade * valor_por_veiculo, valor_minimo)`. Fora desse caso e nulo,
-- e o preco e o `valor` fixo da faixa.
ALTER TABLE platform_plans ADD COLUMN IF NOT EXISTS valor_minimo NUMERIC(10,2);

-- Implantacao. Gratuita para quem usa a plataforma TrackMax, R$ 199,00 para
-- quem usa outra — por isso mora no PLANO, e nao numa constante: a regra e
-- por tabela de preco, e muda com ela.
ALTER TABLE platform_plans ADD COLUMN IF NOT EXISTS setup NUMERIC(10,2) NOT NULL DEFAULT 0;

-- A ultima faixa ("acima de 10.000 placas") nao tem preco de tabela. Marcar e
-- diferente de gravar zero: zero seria cobrar nada, e o que se quer dizer e
-- "este caso passa pelo comercial".
ALTER TABLE platform_plans ADD COLUMN IF NOT EXISTS sob_consulta SMALLINT NOT NULL DEFAULT 0;

-- Ordem de exibicao. `max_veiculos` quase serve, mas a faixa "acima de 10.000"
-- precisaria de um max artificialmente alto so para ficar por ultimo.
ALTER TABLE platform_plans ADD COLUMN IF NOT EXISTS ordem INTEGER NOT NULL DEFAULT 0;

-- Marca as faixas que vieram da tabela oficial, para o seed poder atualizar o
-- preco delas sem tocar em plano criado a mao para um cliente especifico.
ALTER TABLE platform_plans ADD COLUMN IF NOT EXISTS referencia VARCHAR(60);

-- O unico de `referencia` e criado em antes-do-push/02-precos-unico-de-referencia.sql,
-- porque o `prisma db push` recusa adiciona-lo a tabela que ja tem linhas.
-- Sem `WHERE`: indice parcial nao casaria com o `@unique` do schema Prisma.

-- ── 2. Catalogo de pacotes dos modulos ─────────────────────────────────

CREATE TABLE IF NOT EXISTS catalogo_pacotes (
  id              BIGSERIAL PRIMARY KEY,
  -- Chave declarada em src/modules/precos/precos.catalogo.ts. A validacao
  -- acontece na API: a coluna aceitar texto livre nao significa que a rota
  -- aceite modulo que nenhuma linha de codigo sabe cobrar.
  modulo          VARCHAR(30)  NOT NULL,
  nome            VARCHAR(120) NOT NULL,
  descricao       VARCHAR(255),
  -- Quantas unidades cabem no mes. Zero = pacote sem franquia (so avulso).
  franquia        INTEGER      NOT NULL DEFAULT 0,
  valor_mensal    NUMERIC(10,2) NOT NULL DEFAULT 0,
  -- NULO = o pacote NAO admite excedente: estourou a franquia, para ate trocar
  -- de pacote. E a diferenca entre "cobra mais" e "nao deixa passar", e ela
  -- precisa ser explicita — mesma regra que ja valia em fiscal_packages.
  valor_excedente NUMERIC(10,2),
  -- Preco por unidade para quem NAO tem pacote (R$ 0,99 a nota, R$ 0,50 a
  -- cobranca). Nulo = o modulo nao e vendido avulso.
  valor_avulso    NUMERIC(10,2),
  ordem           INTEGER      NOT NULL DEFAULT 0,
  status          VARCHAR(20)  NOT NULL DEFAULT 'ativo',
  -- Mesma funcao de `platform_plans.referencia`: distingue o que veio da
  -- tabela oficial do que alguem criou para um cliente.
  referencia      VARCHAR(60),
  created_at      TIMESTAMP,
  updated_at      TIMESTAMP
);

CREATE INDEX IF NOT EXISTS catalogo_pacotes_modulo_idx ON catalogo_pacotes (modulo, status);
-- Idem: o unico vem de antes-do-push/02-precos-unico-de-referencia.sql.

-- ── 3. O que cada empresa contratou ────────────────────────────────────

CREATE TABLE IF NOT EXISTS tenant_assinaturas (
  id              BIGSERIAL PRIMARY KEY,
  tenant_id       BIGINT       NOT NULL,
  modulo          VARCHAR(30)  NOT NULL,
  -- NULO = contratado no avulso, sem pacote: paga por unidade usada.
  pacote_id       BIGINT,
  -- Preco combinado com ESTA empresa, quando diferente do pacote. Nulo = vale
  -- o do pacote. Existe porque desconto negociado e comum, e sem um lugar para
  -- ele alguem editaria o pacote — mudando o preco de todo mundo.
  valor_negociado NUMERIC(10,2),
  status          VARCHAR(20)  NOT NULL DEFAULT 'ativo',
  inicio          DATE         NOT NULL,
  -- Vigencia aberta enquanto NULO.
  fim             DATE,
  observacao      TEXT,
  created_at      TIMESTAMP,
  updated_at      TIMESTAMP
);

-- Uma assinatura VIGENTE por modulo e empresa. O indice e parcial porque
-- assinatura encerrada fica no historico: sem o `WHERE`, encerrar e recontratar
-- o mesmo modulo seria impossivel.
CREATE UNIQUE INDEX IF NOT EXISTS tenant_assinaturas_vigente_key
  ON tenant_assinaturas (tenant_id, modulo) WHERE status = 'ativo';

CREATE INDEX IF NOT EXISTS tenant_assinaturas_tenant_idx ON tenant_assinaturas (tenant_id, status);

-- ── 4. Uso dos modulos que nao tinham registro proprio ─────────────────
--
-- A NF-e ja registra cada emissao em `fiscal_notes`, com `periodo` gravado, e
-- continua sendo contada de la — dois registros do mesmo fato divergem, e a
-- diferenca aparece na fatura do cliente.
--
-- Consulta de placa e captura de notas nao tinham nada. `plate_cache` nao
-- serve: e cache GLOBAL por placa, sem `tenant_id`, e a segunda consulta a
-- mesma placa nem chega ao fornecedor.

CREATE TABLE IF NOT EXISTS consumo_eventos (
  id          BIGSERIAL PRIMARY KEY,
  tenant_id   BIGINT      NOT NULL,
  modulo      VARCHAR(30) NOT NULL,
  -- YYYY-MM. Gravado no momento do evento, e nao derivado de `created_at` na
  -- leitura: o container roda em America/Sao_Paulo e a coluna e sem fuso, entao
  -- derivar depois faria evento das 21h de 31/01 cair em fevereiro.
  periodo     VARCHAR(7)  NOT NULL,
  quantidade  INTEGER     NOT NULL DEFAULT 1,
  -- Placa consultada, id do documento capturado. Serve para conferir a conta
  -- com o cliente sem depender de log.
  referencia  VARCHAR(120),
  -- 1 quando o evento passou da franquia. Gravado na hora, como em
  -- fiscal_notes, para nao ter de recontar o mes inteiro para faturar.
  excedente   SMALLINT    NOT NULL DEFAULT 0,
  created_at  TIMESTAMP,
  CONSTRAINT consumo_eventos_quantidade_positiva CHECK (quantidade > 0)
);

CREATE INDEX IF NOT EXISTS consumo_eventos_conta_idx
  ON consumo_eventos (tenant_id, modulo, periodo);

-- ── 5. O fiscal passa a ser mais um modulo ─────────────────────────────
--
-- Traz o pacote e o contrato que ja existiam para as tabelas novas, sem apagar
-- os antigos: `nfse-service.ts` continua lendo `fiscal_contracts` ate ser
-- repontado, e ter os dois lados iguais durante a transicao e o que permite
-- voltar atras sem perder nada.

INSERT INTO catalogo_pacotes (modulo, nome, descricao, franquia, valor_mensal, valor_excedente, status, referencia, created_at, updated_at)
SELECT 'nfe', p.nome, p.descricao, p.notas_incluidas, p.valor_mensal, p.valor_excedente,
       p.status, 'legado:fiscal_package:' || p.id, NOW(), NOW()
  FROM fiscal_packages p
 WHERE NOT EXISTS (
   SELECT 1 FROM catalogo_pacotes c WHERE c.referencia = 'legado:fiscal_package:' || p.id
 );

INSERT INTO tenant_assinaturas (tenant_id, modulo, pacote_id, status, inicio, fim, observacao, created_at, updated_at)
SELECT fc.tenant_id, 'nfe', cp.id, fc.status, fc.inicio, fc.fim,
       COALESCE(fc.observacao, '') || ' [migrado de fiscal_contracts #' || fc.id || ']',
       NOW(), NOW()
  FROM fiscal_contracts fc
  JOIN catalogo_pacotes cp ON cp.referencia = 'legado:fiscal_package:' || fc.package_id
 WHERE NOT EXISTS (
   SELECT 1 FROM tenant_assinaturas a
    WHERE a.tenant_id = fc.tenant_id AND a.modulo = 'nfe' AND a.status = 'ativo'
 );
