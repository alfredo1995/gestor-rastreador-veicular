-- dialeto: postgres

-- O unico de e-mail voltou a barrar o que barrava antes do corte de banco
--
-- MOTIVO
-- No MariaDB a coluna usa collation `utf8mb4_unicode_ci` — o `ci` final e
-- "case-insensitive". Entao `UNIQUE (email)` la nunca deixou entrar
-- "Joao@x.com" ao lado de "joao@x.com": para aquele banco, sao o MESMO valor.
--
-- O PostgreSQL compara texto literalmente. O indice unico continua existindo e
-- continua parecendo o mesmo (`users_email_key`), mas passou a permitir os
-- dois cadastros. A garantia sumiu sem que nada mudasse de aparencia — nem no
-- schema, nem na tela, nem em erro nenhum.
--
-- E nao e so o banco: `LOWER()` no indice tambem e o que faz o PostgreSQL usar
-- o indice na consulta insensivel do login, em vez de varrer a tabela.
--
-- CONFERIDO ANTES: 0 duplicatas por maiuscula em `users` e em `clients` na
-- producao de 19/08/2026 — o indice entra sem precisar limpar nada. Se um dia
-- falhar na criacao, e porque ha duplicata, e ai a duplicata e o problema.
--
-- A APLICACAO TAMBEM FOI CORRIGIDA (core/busca.ts, funcao `igual`), e as duas
-- coisas nao se substituem: a aplicacao da a mensagem boa ao usuario, o indice
-- garante que nao entra pelos caminhos que a aplicacao nao cobre — importacao
-- em lote, sincronizacao, seed, INSERT na mao.
--
-- `clients.email` NAO ganha unico: cliente sem e-mail e comum (10 dos 109 nem
-- tem), e a mesma pessoa pode ser cliente de duas empresas do sistema. Ali a
-- checagem de duplicado e da aplicacao, por tenant, e continua sendo.

-- ────────────────────────── PostgreSQL ──────────────────────────
-- (banco de producao — rodar este bloco)
DROP INDEX IF EXISTS users_email_lower_key;
CREATE UNIQUE INDEX users_email_lower_key ON users (LOWER(email));

-- ─────────────────────────── MariaDB ────────────────────────────
-- Nada a fazer: a collation `_ci` da coluna ja faz o unico existente ignorar
-- maiusculas. Criar um indice funcional aqui seria repetir a mesma regra por
-- outro caminho — e o MariaDB so aceita indice em expressao a partir do 10.5,
-- com sintaxe propria, o que so criaria diferenca entre os dois bancos.
