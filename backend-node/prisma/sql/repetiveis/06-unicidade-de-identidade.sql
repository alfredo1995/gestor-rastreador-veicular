-- dialeto: postgres

-- Os quatro UNICOS de identidade que o `prisma db push` desfaz
--
-- MOTIVO
-- Sao indices sobre EXPRESSAO (`regexp_replace`, `upper`) e PARCIAIS. O
-- Prisma 5 nao expressa nenhuma das duas coisas, entao eles nao existem no
-- schema — e tudo que nao esta no schema o `db push` REMOVE quando roda, sem
-- avisar e sem erro.
--
-- Sem eles nada quebra na hora. Quebra quando alguem importar uma planilha
-- com a mesma placa duas vezes, ou cadastrar o mesmo CNPJ com e sem mascara:
-- passa, e a base fica com dois clientes que sao a mesma empresa.
--
-- O raciocinio completo de cada um — por que normalizado, por que por
-- empresa, por que parcial — esta em
-- prisma/sql/2026-08-27-unicidade-de-identidade.sql.
--
-- CONFERIDO ANTES: zero duplicatas em producao em 27/08/2026, inclusive na
-- comparacao normalizada. Se um dia a criacao falhar, e porque ha duplicata
-- — e a duplicata e o problema, nao o indice.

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

-- A LINHA DO CHIP — o telefone do SIM. So digito.
--
-- Entrou em 29/09/2026, quando a auditoria de isolamento apontou que a dedup
-- de chip vivia so no codigo. Metade era passado: `uk_chips_tenant_iccid`
-- existe desde 20/08 e esta declarado no schema. A LINHA e que nao tinha nada
-- no banco — so duas checagens em TypeScript, uma na rota
-- (`recusarSeJaExiste`) e outra no sync (`donoDaLinha`), e quem gravasse por
-- fora das duas passava.
--
-- Linha repetida nao da erro na hora: da erro quando alguem manda SMS de
-- comando para o numero e dois chips do cadastro dizem ser aquele telefone.
--
-- NORMALIZADO, e nao a coluna crua, pela mesma razao da placa: um unico cru
-- aceitaria `55-11-90000.0902` ao lado de `5511900000902` — o mesmo telefone,
-- duas linhas do cadastro.
--
-- O que ele NAO resolve, e e bom estar escrito: a mascara antiga da tela
-- (`(11) 98755-2412`) normaliza para 11 digitos, e a forma internacional que
-- a tela grava hoje tem 13. Sao numeros diferentes depois de tirar a
-- pontuacao, e o indice nao os junta — nem deveria.
--
-- PARCIAL porque chip sem linha e normal: 4 dos 403 em producao nao tem
-- numero (chip novo, ainda sem ativar na operadora).
--
-- CONFERIDO ANTES, em 29/09/2026: 403 chips, zero duplicata na comparacao
-- normalizada, zero linha mascarada, zero linha que normaliza para vazio.
CREATE UNIQUE INDEX IF NOT EXISTS uk_chips_tenant_linha
  ON chips (tenant_id, regexp_replace(linha, '[^0-9]', '', 'g'))
  WHERE linha IS NOT NULL AND regexp_replace(linha, '[^0-9]', '', 'g') <> '';
