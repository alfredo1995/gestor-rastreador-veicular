-- dialeto: postgres

-- O TESTE DE TRANSMISSAO DA INSTALACAO — o que a OS nunca registrou
--
-- ─── O que faltava ───────────────────────────────────────────────────
--
-- O check-list de instalacao prova o estado do VEICULO (farol, seta, buzina,
-- antes e depois) e nao tem uma linha sobre o equipamento que a instalacao
-- existe para instalar. O tecnico montava o conjunto, colhia a assinatura e
-- ia embora; a primeira pessoa a descobrir que o aparelho nunca reportou era
-- o cliente, dias depois, abrindo o mapa vazio — com a OS concluida, a placa
-- ativada e a primeira fatura emitida.
--
-- ─── Por que guardar, se da para medir de novo a qualquer hora ───────
--
-- Porque o que interessa nao e o estado de agora, e sim **o que se sabia no
-- momento em que o tecnico foi embora**. Medir de novo uma semana depois
-- responde outra pergunta: um aparelho que hoje fala pode ter ficado mudo por
-- tres dias, e um que hoje esta mudo pode ter sido arrancado num furto. A
-- linha gravada aqui e o que separa "instalacao entregue funcionando" de
-- "instalacao entregue no escuro" — e e a unica versao disso que sobrevive.
--
-- ─── Por que nao virou linha de check-list ───────────────────────────
--
-- Era o lugar obvio, e teria sumido sozinho. `salvarChecklist` apaga TODAS as
-- linhas da passagem antes de regravar (`deleteMany` por momento, em
-- service-orders.service.ts): a resposta de transmissao seria apagada no
-- proximo "Salvar" do tecnico, sem erro nenhum. E `conferirRespostas` recusa
-- chave fora do catalogo, entao ela nem entraria pela porta normal.
--
-- ─── Por que TRES colunas, e nao um booleano ─────────────────────────
--
-- Porque "nao transmite" e "nao sei" nao podem ter a mesma cara. O status
-- guarda QUAL elo faltou (sem_montagem, sem_plataforma, sem_vinculo,
-- plataforma_indisponivel, sem_posicao, posicao_antiga, transmitindo), o
-- detalhe guarda a frase medida — com a idade da ultima posicao — e o
-- carimbo diz quando. Um booleano transformaria "a plataforma estava fora do
-- ar" em "o rastreador esta mudo", que e a conclusao que manda o tecnico
-- desmontar o painel do carro por nada.
--
-- Nulo nas tres e o normal: ordem em que ninguem rodou o teste. Nao se deduz
-- nada dele, e em especial nao se deduz reprovacao.

ALTER TABLE service_orders ADD COLUMN IF NOT EXISTS transmissao_status VARCHAR(30);
ALTER TABLE service_orders ADD COLUMN IF NOT EXISTS transmissao_detalhe VARCHAR(255);
ALTER TABLE service_orders ADD COLUMN IF NOT EXISTS transmissao_em TIMESTAMP(3);
