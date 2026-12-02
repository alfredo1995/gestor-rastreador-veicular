-- dialeto: postgres

-- O BLOQUEIO DO MOTOR NA LISTA DO MAPA
--
-- O cartao do veiculo mostrava dois chips, "Desligada" e "Desligado", e o dono
-- perguntou a coisa certa em 01/10/2026: "o que esta desligado?". Os dois
-- falavam da MESMA ignicao — o segundo era o estado derivado dela —, e nenhum
-- dizia se o motor esta cortado, que e a pergunta de verdade de quem olha a
-- frota.
--
-- O dado existia: `bloqueioDaPosicao` le `attributes.blocked` desde sempre, mas
-- so na consulta de UM veiculo. Perguntar a plataforma carro a carro para
-- desenhar 400 cartoes nao e opcao, entao a coluna vem para ca e o job de
-- posicoes a preenche na mesma leva em que ja grava a ignicao.
--
-- NULO e um terceiro valor, e nao "livre": aparelho que nao sabe responder
-- devolve nulo, e gravar 0 ali afirmaria "este carro esta destravado" a partir
-- de silencio. Foi exatamente esse o defeito da ignicao em 27/08/2026, quando a
-- frota inteira aparecia desligada com cara de informacao apurada.

ALTER TABLE last_positions ADD COLUMN IF NOT EXISTS bloqueio SMALLINT NULL;
