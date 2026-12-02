-- dialeto: postgres

-- EMPRESA NOVA OPERA EM MODO API
--
-- Decisao do dono em 01/10/2026, falando da DRIVE RASTREAMENTO: "essa empresa
-- e os novos clientes que entrarem e pra operar no modo API". Quem contrata o
-- RASTOR ja tem plataforma de rastreamento; nascer em `manual` significava
-- digitar a mao o que a plataforma entrega, ate alguem reparar que existia um
-- interruptor.
--
-- A porta de verdade e `tenants.service.ts` (`input.modo_operacao ?? 'api'`),
-- e e por ela que passa todo cadastro feito na tela. Este DEFAULT so vale para
-- INSERT direto — seed, script, SQL de manutencao. Ele existe para os dois nao
-- discordarem: documentacao e banco que afirmam coisas diferentes mandam a
-- proxima pessoa concluir errado, e ja mandaram antes.
--
-- Nao mexe em nenhuma empresa existente: DEFAULT vale para linha nova.

ALTER TABLE tenants ALTER COLUMN modo_operacao SET DEFAULT 'api';
