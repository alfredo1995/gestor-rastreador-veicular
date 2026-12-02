-- dialeto: postgres

-- O UNICO AGENDAMENTO DERIVADO QUE AINDA VAI ACONTECER
--
-- ─── Por que so um, se 94 derivaram ─────────────────────────────────
--
-- O defeito de fuso empurrava `client_leads.proxima_acao` +3h a cada Salvar
-- (corrigido em `cc3e57d`). Na empresa 65, 94 leads passaram por dois ou mais
-- Salvar e portanto derivaram. **91 deles ja tinham PASSADO** quando a revisao
-- aconteceu (05 a 07/10) — consertar compromisso vencido nao atende ninguem na
-- hora certa, e por isso eles ficam como estao, com a historia registrada em
-- `memory/ESTADO-ATUAL.md` e na planilha da revisao.
--
-- Dos tres com data futura, dois venceram no proprio dia 08. Sobrou este.
--
-- ─── Como se sabe que horario era, sem perguntar ────────────────────
--
-- A deriva e deterministica (+3h por Salvar) e a `trilha_de_auditoria` registra
-- cada PUT com `proxima_acao` em `campos` — o formulario antigo reenviava todo
-- campo, entao todo Salvar conta. Logo:
--
--     horario digitado = gravado - 3h x (PUTs - 1)
--
-- O lead 76 tem DOIS PUT (02/10 14:22:47 e 21:17:41 UTC). Gravado 16/10 21:00
-- UTC = 18:00 em Sao Paulo na tela. Um salto de 3h → **15:00**.
--
-- O que nao da para ler do valor final e se o campo foi preenchido no primeiro
-- Salvar (e derivou no segundo) ou ja no segundo (e nao derivou). As duas
-- hipoteses produzem exatamente o mesmo 21:00 UTC. O que separa as duas e o
-- INTERVALO entre os Salvar, medido na populacao:
--
--   leads com 2 Salvar e hora IMPOSSIVEL (derivaram, sem duvida): 15 leads,
--     media de 419 min entre os dois Salvar, e os 15 acima de 30 min
--   lead 76: 415 min
--
-- Ele e do grupo que derivou — preencher o agendamento ao trabalhar o lead e
-- salvar de novo horas depois e o habito desta operacao, nao a excecao.
--
-- ─── O que fica registrado, caso a cliente discorde ─────────────────
--
-- ANA FABIA, estagio proposta, R$ 59,90, WhatsApp (11) 95984-0418. A tela
-- mostrava 16/10 as 18:00; passa a mostrar 15:00. Se ela confirmar 18:00, e
-- uma edicao na tela — e este comentario e o registro de por que mudou.
--
-- `updated_at` fica como esta de proposito: conserto de dado nao e trabalho
-- feito no lead, e bater a data mentiria para quem ordena por ela.

UPDATE client_leads
   SET proxima_acao = proxima_acao - interval '3 hours'
 WHERE id = 76
   AND tenant_id = 65
   AND proxima_acao = timestamp '2026-10-16 21:00:00';
