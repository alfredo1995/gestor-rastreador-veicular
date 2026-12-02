-- dialeto: mysql

-- OS SETE ANUAIS QUE SOBRARAM VIRAM MENSAIS, E O CAMPO-BOMBA E DESARMADO
--
-- ─── O que ficou pendente em 26/08 ───────────────────────────────────
--
-- O delta `2026-08-26-periodicidade-mensal-corrigida.sql` corrigiu CINCO
-- clientes de anual para mensal e deixou os demais de proposito, com o motivo
-- escrito: "nao ha valor para julgar se a marca esta certa, e mudar no escuro
-- repetiria o erro que o delta corrige". Ele mesmo os chamou de "a mesma
-- armadilha adiada".
--
-- A armadilha disparou em 28/08, no ensaio do faturamento:
--
--     92 faturas   R$ 44.861,11   vencimento 10/08/2026
--
--     por placa (o modelo certo)   91 clientes   299 placas   R$ 17.100,10
--     pelo cadastro, por ANUAIS     5 clientes    47 placas   R$ 28.000,00
--
-- Cinco clientes respondiam por 62% do faturamento sem terem preco por placa —
-- e quatro deles saiam SEM COBRANCA NENHUMA, porque o fallback le
-- `valor_mensal` e o campo deles esta zerado. Placa no ar, servico prestado,
-- fatura nenhuma.
--
-- ─── Por que anual forca o fallback ──────────────────────────────────
--
-- `calcularMensalidade` recusa somar plano por placa para cliente anual, e a
-- recusa e deliberada (ver `ehAnual` em `invoices/mensalidade.ts`): os planos
-- sao todos mensais, e transformar plano mensal em preco anual exigiria saber
-- se e vezes doze e com qual desconto de anuidade. Inventar erraria um contrato
-- inteiro de uma vez.
--
-- A consequencia pratica e que **enquanto estiverem marcados como anuais, o
-- preco por placa nao os alcanca** — nem depois de todas as 393 placas terem
-- sido precificadas em 28/08.
--
-- ─── O que muda para cada um ─────────────────────────────────────────
--
--     cliente                        placas   hoje (cadastro)   passa a (placa)
--     MUNICIPIO DE PIRAPOZINHO           40   R$ 28.000,00/ano  R$ 1.796,00/mes
--     EYT - ASSESSORIA ADMINISTRATIVA     7   nada              R$   384,30/mes
--     MARCIO GASPARIM                     2   nada              R$   139,80/mes
--     REGINALDO PAULINO DOS SANTOS        1   nada              R$    79,90/mes
--     MAURICIO LUIZARI GOMES              1   nada              R$    79,90/mes
--     CORREA E SOLER LTDA                 1   nada              R$    79,90/mes
--     TRANSCAROLINA LTDA                  0   nada              nao fatura
--
-- Seis passam de nao-faturados para faturados. A prefeitura passa de
-- R$ 28.000/ano para R$ 21.552/ano — e isso e consequencia da tabela de precos
-- SIMULADA de 28/08, nao de renegociacao: as 403 placas desta empresa vieram de
-- uma sincronizacao feita para teste, e o dono confirmou no mesmo dia que os
-- clientes sao mensais.
--
-- ─── A SEGUNDA METADE, QUE E A QUE EVITA UM DESASTRE ─────────────────
--
-- Trocar so a periodicidade deixaria `valor_mensal = 28000` num campo que
-- passa a significar POR MES. Enquanto todas as placas da prefeitura tiverem
-- plano, o valor vem do plano e o campo fica dormindo. Mas basta UMA placa
-- perder o plano — uma exclusao, uma placa nova cadastrada sem plano, um
-- `plan_vehicle` apagado — para `calcularMensalidade` cair no fallback e emitir
-- **R$ 28.000 numa unica fatura mensal**, todo mes, sem nada quebrar.
--
-- Por isso o campo e zerado para quem tem 100% das placas ativas com plano: ali
-- ele e morto e perigoso ao mesmo tempo. Para quem NAO tem, o campo continua
-- sendo o unico preco que existe e nao pode ser apagado — e nenhum deles tem
-- valor, entao na pratica nada se perde.
--
-- ─── E O VALOR ANTIGO NAO SE PERDE ───────────────────────────────────
--
-- O ensaio (transacao com ROLLBACK, contra os dados reais) mostrou que a
-- condicao alcanca **10 clientes**, e nao so a prefeitura: como as 393 placas
-- foram precificadas em 28/08, todo cliente com valor no cadastro passou a ter
-- 100% das placas com plano. O cadastro ficaria sem preco nenhum.
--
-- Zerar sem registrar apagaria o que foi NEGOCIADO com cada um — informacao que
-- ninguem consegue reconstruir depois, e que a proxima conversa comercial vai
-- precisar. Por isso o valor antigo vai antes para `client_notes`, que e a
-- tabela de anotacoes que ja aparece na ficha do cliente. Fica visivel para
-- quem for negociar, em vez de existir so no historico do git.
--
-- ─── Idempotente ─────────────────────────────────────────────────────
--
-- Os dois UPDATEs so tocam quem ainda esta no estado antigo, e o INSERT confere
-- se a anotacao ja existe. Rodar de novo nao faz nada.
--
-- Gemeo do delta PostgreSQL: aqui a concatenacao e `CONCAT` e o numero sai por
-- `FORMAT`, porque `||` no MariaDB e OR e viraria comparacao booleana em silencio.

-- 1. anual -> mensal
UPDATE clients
   SET periodicidade = 'mensal'
 WHERE tenant_id = 2
   AND LOWER(TRIM(COALESCE(periodicidade, ''))) = 'anual';

-- 2. registra o valor negociado ANTES de zera-lo (so uma vez, por idempotencia)
INSERT INTO client_notes (tenant_id, client_id, user_id, nota, created_at)
SELECT c.tenant_id, c.id, NULL,
       CONCAT('Valor mensal do cadastro (R$ ', FORMAT(c.valor_mensal, 2),
              ') zerado em 28/08/2026: o preco passou a sair do plano de cada placa. ',
              'Registro do que estava negociado, para nao se perder.'),
       CURRENT_TIMESTAMP
  FROM clients c
 WHERE c.tenant_id = 2
   AND COALESCE(c.valor_mensal, 0) > 0
   AND EXISTS (
     SELECT 1 FROM vehicles v
      WHERE v.client_id = c.id AND v.tenant_id = c.tenant_id AND v.status = 'ativo'
   )
   AND NOT EXISTS (
     SELECT 1 FROM vehicles v
      WHERE v.client_id = c.id AND v.tenant_id = c.tenant_id AND v.status = 'ativo'
        AND NOT EXISTS (SELECT 1 FROM plan_vehicle pv WHERE pv.vehicle_id = v.id)
   )
   AND NOT EXISTS (
     SELECT 1 FROM client_notes n
      WHERE n.client_id = c.id AND n.nota LIKE '%zerado em 28/08/2026%'
   );

-- 3. desarma o campo de fallback de quem ja tem preco em TODAS as placas ativas
UPDATE clients c
   SET valor_mensal = 0
 WHERE c.tenant_id = 2
   AND COALESCE(c.valor_mensal, 0) > 0
   AND EXISTS (
     SELECT 1 FROM vehicles v
      WHERE v.client_id = c.id AND v.tenant_id = c.tenant_id AND v.status = 'ativo'
   )
   AND NOT EXISTS (
     SELECT 1 FROM vehicles v
      WHERE v.client_id = c.id AND v.tenant_id = c.tenant_id AND v.status = 'ativo'
        AND NOT EXISTS (SELECT 1 FROM plan_vehicle pv WHERE pv.vehicle_id = v.id)
   );
