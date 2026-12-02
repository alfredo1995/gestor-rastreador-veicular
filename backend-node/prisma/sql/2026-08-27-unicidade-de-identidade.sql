-- dialeto: postgres

-- QUEM E QUEM: unicidade de IMEI, PLACA, CPF/CNPJ e do id da plataforma
--
-- ─── O que a vistoria de 27/08/2026 mediu ────────────────────────────
--
-- Em 76 tabelas, DUAS colunas de identidade tinham restricao no banco:
-- `chips.iccid` e `users.email`. IMEI, placa e CPF/CNPJ nao tinham nenhuma.
--
-- E nao havia duplicata nenhuma — conferido antes de escrever este arquivo,
-- e conferido de novo NORMALIZADO, que e a conta que importa:
--
--     coluna              linhas   vazios   distintos(cru)   distintos(so digito)
--     devices.imei           403        0             403                    403
--     vehicles.placa         403       91             312                    312
--     clients.cpf_cnpj       110        9             101                    101
--
-- Ou seja: a disciplina de codigo funcionou por 403 veiculos e 110 clientes.
-- Estes indices sao o cinto para o dia em que ela falhar — exatamente o mesmo
-- caso das 14 chaves estrangeiras da v6.8.15, que tambem entraram com zero
-- orfaos na base.
--
-- ─── POR QUE NORMALIZADO, E NAO A COLUNA CRUA ────────────────────────
--
-- Esta e a decisao que faz o indice valer alguma coisa. Um
-- `UNIQUE (tenant_id, placa)` aceitaria, lado a lado:
--
--     ABC1234        ABC-1234        abc1234
--     12345678000100 12.345.678/0001-00
--
-- Os tres primeiros sao a MESMA placa; os dois ultimos, o MESMO CNPJ. O banco
-- os veria como valores diferentes, o indice nao reclamaria, e o duplicado
-- entraria — com a agravante de que agora existiria uma restricao dando a
-- impressao de que o assunto estava resolvido.
--
-- Hoje os dados estao limpos (placa sem hifen, documento so com digito), mas
-- isso e efeito da sincronizacao e da normalizacao do frontend, e nao do
-- banco. `BulkImportController` importa planilha, e planilha vem como o
-- cliente digitou. E o mesmo raciocinio do indice `LOWER(email)` em
-- `repetiveis/01`: normalizar na comparacao, porque a aplicacao nao cobre
-- todos os caminhos de escrita (importacao, sincronizacao, seed, INSERT na
-- mao).
--
-- ─── POR QUE POR EMPRESA, E NAO GLOBAL ───────────────────────────────
--
-- Todos levam `tenant_id` como primeira coluna. As razoes, em ordem de peso:
--
-- 1. **A mesma pessoa pode ser cliente de duas empresas do sistema.** Isso ja
--    estava decidido e escrito em `repetiveis/01`, que por esse motivo recusou
--    unico global em `clients.email`. CPF/CNPJ segue a mesma regra.
--
-- 2. **A mesma placa pode ser atendida por duas empresas** — durante uma troca
--    de fornecedor as duas tem o veiculo cadastrado ao mesmo tempo. Unico
--    global barraria o cliente novo ate o antigo apagar o registro dele.
--
-- 3. **Unico global VAZA informacao entre empresas.** Uma restricao global
--    responde "este documento ja existe" para um valor que esta na base de
--    OUTRA empresa. Bastaria tentar cadastrar CPFs para descobrir quem e
--    cliente de quem — sem nunca ter acesso ao dado.
--
-- O preco, dito na cara: o MESMO rastreador fisico pode ser cadastrado por
-- duas empresas ao mesmo tempo, e o banco nao vai reclamar. E o caso da
-- revenda de equipamento; enquanto a empresa antiga nao der baixa, os dois
-- registros coexistem. Preferimos isso a barrar quem comprou o aparelho.
--
-- ─── POR QUE PARCIAIS ────────────────────────────────────────────────
--
-- 91 veiculos nao tem placa (maquina pesada, implemento) e 9 clientes nao tem
-- documento. Conferido: sao NULL de verdade, nenhuma string vazia. No
-- PostgreSQL NULL nao colide com NULL, entao o `WHERE ... IS NOT NULL` seria
-- dispensavel — ele esta ali para o SEGUNDO caso, o da string vazia, que hoje
-- nao existe e nada impede de passar a existir: sem o predicado, o dia em que
-- duas linhas gravassem '' a segunda seria recusada com "placa duplicada",
-- sobre um campo que ninguem preencheu.
--
-- ─── vehicles.id_traccar: o que NAO estava no pedido ─────────────────
--
-- Entrou porque a duplicata dele nao gera erro, gera SUMICO. `mapaDeVeiculos`
-- (sync.posicao.ts, usado tambem por sync.evento.ts) monta um `Map` com o
-- id da plataforma como chave: com duas linhas apontando para o mesmo
-- aparelho, a segunda sobrescreve a primeira e um dos veiculos simplesmente
-- para de receber posicao — sem log, sem alerta, com o mapa mostrando a
-- ultima posicao conhecida como se fosse atual.
--
-- ─── O que ficou de FORA, e por que ──────────────────────────────────
--
-- `vehicles.chassi` (81 preenchidos, todos distintos) e `vehicles.renavam`
-- (ZERO preenchidos). Sao documentacao do veiculo, nao chave operacional:
-- nenhuma linha de codigo procura veiculo por eles, e por isso uma duplicata
-- ali nao quebra fluxo nenhum. Entram no dia em que alguem passar a consultar
-- por eles.

-- Nao esta em `repetiveis/` por engano: TODOS os quatro sao indices sobre
-- EXPRESSAO, que o Prisma nao declara e o `prisma db push` remove. A copia
-- reaplicavel vive em `repetiveis/06-unicidade-de-identidade.sql`; este
-- arquivo existe para o delta ficar registrado em `schema_migrations` com a
-- data e o motivo.

-- IMEI — o identificador do rastreador. So digito conta.
CREATE UNIQUE INDEX IF NOT EXISTS uk_devices_imei
  ON devices (tenant_id, regexp_replace(imei, '[^0-9]', '', 'g'))
  WHERE imei IS NOT NULL AND regexp_replace(imei, '[^0-9]', '', 'g') <> '';

-- PLACA — letra e digito, em maiuscula. Hifen, ponto e espaco somem.
CREATE UNIQUE INDEX IF NOT EXISTS uk_vehicles_placa
  ON vehicles (tenant_id, upper(regexp_replace(placa, '[^A-Za-z0-9]', '', 'g')))
  WHERE placa IS NOT NULL AND upper(regexp_replace(placa, '[^A-Za-z0-9]', '', 'g')) <> '';

-- CPF/CNPJ — so digito. Mascara e enfeite de tela.
CREATE UNIQUE INDEX IF NOT EXISTS uk_clients_cpf_cnpj
  ON clients (tenant_id, regexp_replace(cpf_cnpj, '[^0-9]', '', 'g'))
  WHERE cpf_cnpj IS NOT NULL AND regexp_replace(cpf_cnpj, '[^0-9]', '', 'g') <> '';

-- O id do aparelho NA PLATAFORMA. Numero, entao nao ha o que normalizar — mas
-- e indice parcial igual, porque 1 dos 403 veiculos nao tem vinculo.
CREATE UNIQUE INDEX IF NOT EXISTS uk_vehicles_id_traccar
  ON vehicles (tenant_id, id_traccar)
  WHERE id_traccar IS NOT NULL;
