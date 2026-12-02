-- dialeto: postgres

-- O TELEFONE QUE A TELA MUTILOU — o que o delta anterior nao alcancou
--
-- ─── O prejuizo real ────────────────────────────────────────────────
--
-- O delta `2026-10-08-telefone-do-lead-sem-codigo-do-pais` tirou o 55 de
-- 1.018 leads da DRIVE RASTREAMENTO (empresa 65). Na revisao do mesmo dia,
-- DOIS leads sobraram errados — e sobraram porque chegaram ao banco num
-- estado que aquele delta nao sabia reconhecer:
--
--   id 1461 → `(55) 11986-9573`
--   id 1462 → `(55) 11966-5207`
--
-- Esses dois foram ABERTOS E SALVOS pela tela enquanto o defeito estava vivo.
-- O formulario reenvia todo campo, entao gravou de volta o que estava
-- aparecendo: a mascara. E a mascara nao e so feia — ela tem **onze digitos**,
-- porque o teto de onze da regra brasileira cortou os dois ultimos do numero
-- internacional de treze. O delta anterior so mexia em 12 ou 13 digitos:
-- `5511986957338` ele consertava; `(55) 11986-9573`, com onze, ele leu como
-- telefone valido e deixou passar.
--
-- **A perda e irreversivel pelo proprio banco** — os dois digitos nao estao
-- mais la. O que permite consertar o 1461 e o BACKUP: ele foi salvo pela tela
-- as 10:35 de 08/10, depois do dump de `rastor-pg-20261007-221501.sql.gz`
-- (03:15 de Berlim, que e 22:15 de Sao Paulo do dia 07). O dump guarda a
-- linha inteira, e nela o telefone esta como a planilha o trouxe:
--
--   1461  53.745.153 DAMIAO DOS SANTOS MATIAS  5511986957338
--
-- Sem o 55: **11986957338** → (11) 98695-7338. E o numero que este delta grava.
--
-- ─── O 1462 nao da para recuperar, e e importante dizer por que ─────
--
-- Ele foi criado 07/10 21:12 e mutilado 21:19 — SETE MINUTOS depois, antes de
-- qualquer backup existir. O dump de 07/10 ja o tem errado, e o de 06/10 e
-- anterior ao cadastro. Nao ha copia com o numero inteiro em lugar nenhum.
--
-- Fica como esta, de proposito: `(55) 11966-5207` na tela e visivelmente
-- errado e faz quem atende perguntar de novo. Gravar `11966520` seria trocar
-- um numero obviamente quebrado por um que parece certo e nao disca — o pior
-- dos dois. Quem precisa dele tem o e-mail do lead (cida@maas.com.br).
--
-- ─── O que NAO entra aqui ───────────────────────────────────────────
--
-- A varredura do mesmo dia achou 43 telefones gravados COM mascara
-- ("(16) 98803-8981") nas empresas 63 e 65. Esses NAO perderam digito: tem
-- DDD de verdade e onze digitos de verdade, e todo consumidor que disca tira
-- a mascara antes (`dunning.worker.ts` faz `.replace(/\D/g,'')`). Depois da
-- correcao de 08/10 o `/leads` normaliza na escrita, entao mascara nova nao
-- entra mais. Reescrever 43 linhas de cliente real para ganhar aparencia nao
-- se justifica.
--
-- Guarda contra repetir: `semCodigoDoPais` em `core/telefone.ts` recusa
-- mexer em onze digitos de proposito (nao existe DDD 55, mas existe DDD 11
-- comecando com 1). Quem quiser detectar o estado mutilado procura por onze
-- digitos iniciando em 55 cujo TERCEIRO digito nao e 9 — nenhum DDD do Brasil
-- comeca em 9, entao a forma `55 + 1xxxx-xxxx` nao e telefone deste pais.
-- Medido em 08/10/2026: duas linhas na base inteira, as duas desta revisao.

UPDATE client_leads
   SET telefone = '11986957338'
 WHERE id = 1461
   AND tenant_id = 65
   AND regexp_replace(telefone, '[^0-9]', '', 'g') = '55119869573';
