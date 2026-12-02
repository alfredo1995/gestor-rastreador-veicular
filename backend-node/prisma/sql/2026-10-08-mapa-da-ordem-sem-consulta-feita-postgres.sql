-- dialeto: postgres

-- A MARCA DE "JA TENTAMOS" SAI DE QUEM NUNCA FOI PERGUNTADO
--
-- ─── O prejuizo real ────────────────────────────────────────────────
--
-- Relato de 08/10/2026, com print da OS-000339 aberta no celular: "mapa nao
-- sendo exibido". A tela dizia "Sem mapa para este endereco — ele nao foi
-- reconhecido, ou foi cadastrado antes do mapa existir. Salve o cadastro de
-- novo para tentar outra vez", e o endereco era
-- "RUA JOAQUIM NABUCO, 875 - VILA MARCONDES - PRESIDENTE PRUDENTE/SP" — que o
-- Nominatim conhece, conferido na mao (-22.1285417, -51.3904801).
--
-- Medindo o banco, apareceu um segundo caso, pior que o da ordem do print:
-- **42 ordens da empresa 66, em cinco clientes, carimbadas como
-- irresoluveis sem que uma unica consulta tivesse sido feita.**
--
-- ─── Por que a consulta nao aconteceu ───────────────────────────────
--
-- O endereco da ordem e texto livre e quase nunca traz cidade, entao a cidade
-- e a UF vem do CLIENTE. `enderecoParaBusca` exige dois pedacos: sem cidade
-- nem UF, ela recusa a consulta ANTES da rede — "RUA DAS OFICINAS, 45" sozinho
-- existe em meia duzia de municipios, e um pino no palpite e pior que nenhum.
--
-- O defeito estava no que se fazia com essa recusa: `coordenadasDoAtendimento`
-- (e a carga de `scripts/geocodificar-ordens.mjs`) gravava `geocodificado_em`
-- assim mesmo. E `geocodificado_em` e, literalmente, a marca de "ja tentamos,
-- nao tente de novo". Enderecos bons — "Av. Morangueira, 1500 - Zona 6,
-- Maringa", "Av. Tiradentes, 2200 - Zona 7, Maringa" — ficaram sem mapa para
-- sempre porque o CADASTRO DO CLIENTE estava sem cidade.
--
-- O pior: completar a cidade do cliente nao consertava nada, porque a marca ja
-- dizia que nao havia o que tentar.
--
-- E a mesma forma do defeito de 07/10/2026 (o 429 do Nominatim carimbando 42
-- enderecos bons), com outra roupa: duas coisas diferentes com a mesma cara.
-- "Nao existe" e definitivo; "nao perguntamos" nao e resposta nenhuma.
-- O codigo ja foi corrigido nas duas pontas; este delta conserta o DADO.
--
-- ─── Por que a condicao e esta, e nao mais larga ────────────────────
--
-- So sai a marca de quem comprovadamente NAO foi consultado: cliente sem
-- cidade E sem UF (com UF a consulta acontece, porque dois pedacos bastam).
-- As demais ordens sem coordenada foram perguntadas e o servico respondeu que
-- nao conhece — "RUA SEGUNDA", "ROD. BR-376, KM, 124", "4 VIRA CONCLUIDA" —,
-- e tirar a marca delas faria cada rodada da carga gastar consulta num servico
-- de cortesia limitado a uma por segundo, para sempre, sem nunca achar nada.
--
-- Limpar a marca nao desenha mapa nenhum sozinho: ela so devolve a ordem a
-- fila de `scripts/geocodificar-ordens.mjs` e permite que a proxima gravacao
-- tente de novo. Enquanto o cliente seguir sem cidade, a tentativa continua
-- custando zero consulta — ela para antes da rede, como sempre parou.
--
-- `updated_at` fica como esta: conserto de marca interna nao e trabalho feito
-- na ordem, e bate-la mentiria para quem ordena ou filtra por isso.

UPDATE service_orders o
   SET geocodificado_em = NULL
  FROM (SELECT id, cidade, estado FROM clients) c
 WHERE o.latitude IS NULL
   AND o.geocodificado_em IS NOT NULL
   AND coalesce(o.endereco, '') <> ''
   AND o.client_id = c.id
   AND coalesce(c.cidade, '') = ''
   AND coalesce(c.estado, '') = '';

-- Ordem SEM cliente nenhum cai no mesmo caminho: sem client_id nao ha cidade,
-- e a consulta tambem nunca foi feita. Hoje sao zero linhas (medido em
-- 08/10/2026) — e esta aqui porque delta datado roda uma vez: o que nao cobrir
-- agora nao cobre nunca.
UPDATE service_orders
   SET geocodificado_em = NULL
 WHERE latitude IS NULL
   AND geocodificado_em IS NOT NULL
   AND coalesce(endereco, '') <> ''
   AND client_id IS NULL;
