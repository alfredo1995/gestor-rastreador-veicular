-- dialeto: postgres

-- O TIPO E A COR DO VEICULO NO LEAD — para o icone do funil dizer a verdade
--
-- Pedido do dono em 07/10/2026, apontando o icone do veiculo no quadro e no
-- formulario: "mostrar o icone com o tipo de veiculo e a cor do mesmo que
-- aparece nesse cadastro".
--
-- O painel ja sabia desenhar os onze tipos na cor cadastrada
-- (`components/IconeDoVeiculo.jsx`, de 05/10) — mas o lead nao tinha o que
-- informar: `client_leads` guardava marca, modelo, ano e placa, e nada mais.
-- O cartao do funil chamava o desenho com `null` de proposito, so para o
-- painel nao misturar emoji e icone na mesma lista. Resultado: carro para
-- tudo, inclusive para a moto e para o caminhao.
--
-- As duas colunas sao do MESMO formato de `vehicles` (codigo em maiusculas no
-- tipo, nome da cor por extenso), porque e a mesma pergunta respondida duas
-- vezes no funil: antes da venda, no lead; depois, no cadastro do veiculo.
-- Nomes diferentes obrigariam o desenho a conhecer dois vocabularios.

ALTER TABLE client_leads ADD COLUMN IF NOT EXISTS veiculo_tipo VARCHAR(20) NULL;
ALTER TABLE client_leads ADD COLUMN IF NOT EXISTS veiculo_cor VARCHAR(30) NULL;
