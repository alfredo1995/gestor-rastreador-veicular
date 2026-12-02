# Privacidade e LGPD — o que existe, e o que falta

Levantado em 24/08/2026, junto com o módulo `privacidade`. Revalidado contra o código em 16/09/2026 (tabela "O que falta" e prazos atualizados).

## O que este diretório NÃO é

Não é conformidade com a LGPD, e não é parecer jurídico. É o levantamento
técnico feito por quem conhece o sistema: **onde o dado está, o que o sistema
sabe fazer com ele, e o que ainda não sabe**.

A parte que tem valor é a factual. A parte que precisa de advogado está
marcada em cada arquivo.

## O que foi construído (e está no ar)

### 1. O levantamento como código, não como documento

`backend-node/src/modules/privacidade/dados-pessoais.catalogo.ts`

Cada tabela que guarda dado de pessoa está declarada com: de quem é o dado, se
o RASTOR é controlador ou operador, base legal, finalidade escrita por
extenso, campos, prazo sugerido, e se some quando o titular pede eliminação.

**Por que código e não Word:** documento é a primeira coisa a ficar
desatualizada. Uma tabela nova entra no schema, ninguém lembra do arquivo, e
seis meses depois o levantamento descreve um sistema que não existe — o que é
pior do que não ter, porque dá a sensação de resolvido.

### 2. A guarda que impede o levantamento de envelhecer

`dados-pessoais.test.ts` lê o **schema** e reprova qualquer tabela com coluna
de pessoa que não esteja classificada — no catálogo, com finalidade e prazo,
ou na lista de "não é dado pessoal", com o motivo. **Silêncio não passa.**

Há uma lista explícita de exceções (`SEM_DADO_PESSOAL`) justamente para que o
jeito fácil de calar o alerta não seja afrouxar o detector — porque aí a
próxima tabela de verdade passaria junto.

Exercitada: uma tabela plantada com `nome`, `cpf_cnpj` e `telefone` fez a
guarda reprovar, nomeando a tabela e as colunas.

### 3. Direitos do titular

| Rota | O que faz |
|---|---|
| `GET /privacidade/catalogo` | O levantamento, para quem opera saber o que manuseia |
| `GET /privacidade/titular/:clientId` | Acesso e portabilidade: tudo sobre a pessoa, estruturado |
| `POST /privacidade/titular/:clientId/eliminar` | Anonimiza o cadastro, apaga o que só serve para identificar |

**A eliminação não é `DELETE`**, e essa é a decisão central. Apagar a linha do
cliente arrastaria fatura, nota fiscal e contrato assinado — documentos que a
lei manda guardar e que não são do titular apagar. O que a LGPD pede é que a
pessoa deixe de ser identificável.

Então são dois movimentos: **apaga** posições, mensagens, fotos e pesquisas;
**anonimiza** o cadastro. E a resposta diz o que ficou, e por quê — prometer
"apagamos tudo" e manter a nota fiscal seria pior do que explicar antes.

Exige motivo com mínimo real e confirmação explícita de irreversibilidade, em
duas etapas. Fica registrado no histórico do cliente e no log estruturado.

### 4. Parâmetros no cadastro da empresa

Grupo **Privacidade e LGPD**: encarregado (nome e e-mail) e quatro prazos de
retenção (`retencao_historico_rota_dias`, `retencao_mensagens_dias`,
`retencao_leads_dias`, `retencao_nps_dias` — `modules/empresa/empresa.catalogo.ts`).

**Todos os prazos nascem em zero, que significa "não apaga".** Apagar é
irreversível, e escolher o prazo no lugar do dono do negócio seria decidir
quanto tempo ele consegue provar o que fez. Ligar cada um é ato deliberado.

## O que falta — e é substancial

| Falta | Por que importa | Quem resolve |
|---|---|---|
| **Revisão jurídica das minutas** | A política publicada é a promessa pela qual se responde | Advogado |
| **Teste de proporcionalidade** do legítimo interesse | Base legal de leads e NPS depende dele | Advogado |
| ~~Worker de retenção~~ | **Feito:** `backend-node/src/workers/retencao-de-dados.ts`, job diário 03:00 (`WORKER_RETENCAO`, ligado em produção segundo levantamento de 16/09/2026). Apaga `position_history`, mensagens já enviadas (`whatsapp_queue`, `whatsapp_history`, `sms_queue`), `client_leads` e `nps_responses` além do prazo; prazo zero = não apaga | — |
| ~~Trilha de auditoria~~ | **Feito:** tabela `trilha_de_auditoria` gravada por `middleware/trilha-de-auditoria.ts` (quem, quando, quais campos — nunca valores), consultável em `GET /api/auditoria`; atos externos em `atos_do_sistema` | — |
| **Aceite registrado** | Não há onde guardar que o titular leu e aceitou, nem quando | Engenharia |
| **Contrato RASTOR × empresa** | Precisa dizer, por escrito, o que é operador e o que é controlador | Advogado |
| **Plano de incidente** | O art. 48 exige comunicar a ANPD e o titular | Os dois |

**A ordem sugerida:** revisão jurídica primeiro. O worker de retenção já
existe, mas só apaga quando a empresa define um prazo maior que zero — definir
prazo antes da validação jurídica é apagar dado com prazo que pode estar errado,
e esse erro não tem volta.

## Uma decisão a tomar antes de ligar o histórico de rota

`position_history` está declarada no catálogo, com prazo sugerido de 90 dias,
e **hoje nada escreve nela** (conferido em 16/09/2026: só há leitura em
`tracking.routes.ts` e exclusão na retenção/eliminação) — o job `sync-posicoes`
grava só a posição atual em `last_positions`.

Ligar o histórico é decisão de volume e de retenção ao mesmo tempo: 403
veículos a cada 120 segundos dão cerca de 290 mil linhas por dia. É mais fácil
não começar a acumular do que apagar depois.

## Arquivos

- `MINUTA-politica-de-privacidade.md` — para o cliente final ler
- `LEIA-ME.md` — este arquivo
