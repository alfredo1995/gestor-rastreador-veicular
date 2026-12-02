-- dialeto: mysql

-- A MARCA DE "JA TENTAMOS" SAI DE QUEM FOI PERGUNTADO ERRADO
--
-- ─── O prejuizo real ────────────────────────────────────────────────
--
-- Relato de 08/10/2026, com print da OS-000022 (empresa 65) aberta: "o mapa
-- nao esta sendo visualizado, mesmo tendo o mapa preenchido". A tela mostrava
-- o endereco por escrito e, no lugar do mapa, "Sem mapa para este endereco —
-- ele nao foi reconhecido".
--
--   endereco da ordem : "RUA SALVADOR DISI 311, JARDIM SONIA MARIA
--                        - TAUBATE/SP 12081-410"
--   cidade do cliente : SAO PAULO
--
-- O cliente MORA em Sao Paulo e o veiculo foi instalado em Taubate. A consulta
-- montada pelo codigo somava o endereco da ordem com a cidade do CLIENTE, e
-- saiu assim (medido contra o Nominatim no mesmo dia):
--
--   "RUA SALVADOR DISI 311, JARDIM SONIA MARIA, SAO PAULO, SP"  ->  sem resultado
--   "RUA SALVADOR DISI 311, JARDIM SONIA MARIA, TAUBATE,   SP"  ->  sem resultado
--   "RUA SALVADOR DISI 311,                     TAUBATE,   SP"  ->  -23.0357, -45.5355
--
-- Ou seja, DOIS defeitos no mesmo endereco, e os dois no recorte do texto:
--
--  1. a cidade vinha do cadastro do cliente, embora o endereco da ordem
--     dissesse "TAUBATE/SP" por escrito — cadastro de cliente e endereco de
--     cobranca, endereco da ordem e onde o tecnico vai;
--  2. o segundo pedaco depois da virgula era o BAIRRO, e nao o numero, porque
--     o numero veio colado na rua ("RUA SALVADOR DISI 311"). O codigo guardava
--     sempre os dois primeiros pedacos, no pressuposto "rua, numero", e levar
--     bairro na consulta e o que fazia o servico nao achar.
--
-- O codigo foi corrigido em `services/geocodificacao.ts`
-- (`ondeFicaOAtendimento` e `pareceNumeroDaPorta`); este delta conserta o DADO.
--
-- ─── Por que o dado precisa de conserto separado ────────────────────
--
-- `geocodificado_em` e, literalmente, a marca de "ja tentamos, nao tente de
-- novo" — e a ordem do print esta marcada desde 08/10/2026 13:47. Sem tirar a
-- marca, o codigo novo nunca chega a fazer a pergunta certa: a carga de
-- `scripts/geocodificar-ordens.mjs` pula a linha, e a tela continua dizendo
-- "salve o cadastro de novo para tentar outra vez" sem que salvar mude nada.
--
-- E o mesmo formato de defeito de 07/10 (429 do Nominatim) e da manha de 08/10
-- (consulta que nem aconteceu): a marca registra "perguntamos e nao existe"
-- quando o que houve foi outra coisa. Aqui a outra coisa e "perguntamos
-- errado".
--
-- ─── Por que a condicao e esta, e nao mais larga ────────────────────
--
-- So perde a marca a ordem para a qual o codigo novo monta uma consulta
-- DIFERENTE da que ja foi feita — ou porque o endereco escreve a cidade na
-- forma `CIDADE/UF`, ou porque o segundo pedaco depois da virgula nao e numero
-- de porta (e portanto deixa de entrar na busca).
--
-- As demais ordens sem coordenada foram perguntadas da mesma forma que o
-- codigo novo perguntaria, e o servico respondeu que nao conhece — "RUA
-- SEGUNDA", "ROD. BR-376, KM, 124", "4 VIRA CONCLUIDA". Tirar a marca delas
-- faria cada rodada da carga gastar consulta, para sempre, num servico de
-- cortesia limitado a uma por segundo, sem nunca achar nada.
--
-- Medido no banco de producao em 08/10/2026, antes de aplicar: 8 ordens em 7
-- enderecos distintos (empresa 63: 3 · empresa 65: 1 · empresa 66: 4).
--
-- Limpar a marca nao desenha mapa nenhum sozinho: ela so devolve a ordem a
-- fila de `scripts/geocodificar-ordens.mjs` e permite que a proxima gravacao
-- tente de novo — agora com a pergunta certa.
--
-- `updated_at` fica como esta: conserto de marca interna nao e trabalho feito
-- na ordem, e bate-la mentiria para quem ordena ou filtra por isso.

UPDATE service_orders
   SET geocodificado_em = NULL
 WHERE latitude IS NULL
   AND geocodificado_em IS NOT NULL
   AND coalesce(endereco, '') <> ''
   AND (
     -- 1. O endereco escreve a cidade: "... - TAUBATE/SP 12081-410".
     --    A sigla e conferida contra as 27 UFs, senao "GALPAO 4/B" entraria.
     endereco REGEXP '/(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)([^A-Za-z]|$)'
     -- 2. O segundo pedaco e bairro, e nao numero de porta. "S/N" e "KM" sao
     --    numero sem algarismo e por isso continuam valendo como numero.
     --    O travessao e cortado nas duas grafias (hifen e em-dash) antes de
     --    separar por virgula, do mesmo jeito que `semComplemento` faz.
     OR (
       trim(substring_index(substring_index(
         substring_index(replace(endereco, ' — ', ' - '), ' - ', 1), ',', 2), ',', -1)) <> ''
       AND trim(substring_index(substring_index(
         substring_index(replace(endereco, ' — ', ' - '), ' - ', 1), ',', 2), ',', -1)) NOT REGEXP '[0-9]'
       AND trim(substring_index(substring_index(
         substring_index(replace(endereco, ' — ', ' - '), ' - ', 1), ',', 2), ',', -1)) NOT REGEXP '^[Ss]/?[Nn]\.?$|^[Kk][Mm]\.?$'
       -- Sem virgula nenhuma, `substring_index(...,',',2)` devolve a string
       -- inteira e o `-1` devolveria a RUA. A condicao abaixo so deixa passar
       -- quem tem de fato um segundo pedaco.
       AND substring_index(replace(endereco, ' — ', ' - '), ' - ', 1) LIKE '%,%'
     )
   );
