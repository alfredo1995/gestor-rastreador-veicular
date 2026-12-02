---
name: Incidente 01/09/2026 - cobranca com preco simulado na APOLLOSAT
description: Preco inventado por script de simulacao virou boleto real no Asaas para 32 clientes de uma empresa real, e a empresa avisou a base que era golpe.
metadata:
  type: project
---

# 01/09/2026 — a simulacao cobrou clientes de verdade

**A cadeia, em ordem:**

1. **28/08 19:01** — `simular-empresa.mjs` criou 4 planos com preco INVENTADO por
   faixa de porte de frota (44,90 / 54,90 / 69,90 / 79,90) e aplicou em 393 placas
   da **empresa 2, APOLLOSAT — que e real, com 110 clientes reais**. O
   `valor_mensal` negociado de 10 clientes foi zerado (guardado em `client_notes`).
2. **28/08** — o faturamento gerou **96 faturas** sobre esses precos.
3. **30/08** — o dono percebeu e cancelou 5, com a nota certa: *"nasceu do
   faturamento automatico com preco SIMULADO"*. **As outras 91 nao foram
   canceladas: so tiveram o vencimento empurrado de 10/08 para 10/09.** Foi essa
   a decisao que custou caro — adiar nao e desfazer.
4. **30/08 a 01/09** — `emitir-cobrancas` (diario, 07:30) foi emitindo no Asaas em
   levas de ~14 (o WAF corta o resto): 24 + 4 + 5 = 33. **Cada emissao dispara
   e-mail automatico** (v6.6.0, "e-mail SEMPRE, sem custo").
5. **01/09 07:30** — mais uma leva. A APOLLOSAT, **sem reconhecer o proprio
   sistema**, publicou para a base inteira um alerta dizendo que a cobranca era
   **tentativa de golpe** — com print do e-mail, um X vermelho em cima, e
   "NAO enviamos links de pagamento ou boletos por e-mail".

## O que tornou isso invisivel por tres dias

- **O remetente nao parece a empresa.** `alertas-email@alertas-email.com.br` e o
  SMTP da PLATAFORMA (v6.8.2, servidor unico para todas as empresas). Para quem
  recebe — e para a propria APOLLOSAT — nao ha nada ligando aquilo ao RASTOR.
- **Adiar o vencimento manteve tudo elegivel.** As 91 seguiram `pendente`, que e
  exatamente o que a emissao procura.
- **Desligar `WORKER_FATURAS_RECORRENTES` nao para a emissao.** Sao dois
  interruptores: um cria fatura, o outro (`FATURAS_EMITEM_COBRANCA`) a manda ao
  gateway e dispara e-mail. O primeiro estava `false` e o segundo, `true`.
- **Nenhum vigia cobre isto.** Ha 14 verificacoes; nenhuma pergunta "o preco
  desta fatura veio de onde?".

## O estrago medido

| | |
|---|---|
| Faturas emitidas no Asaas | 32 (~R$ 8,3 mil) |
| Dessas, com e-mail cadastrado | 24 — receberam a mensagem |
| **Pagas** | **0** — nenhum dinheiro entrou indevido |
| Maiores | Municipio de Pirapozinho R$ 1.751,10 · Vitoria Regia R$ 2.110,30 |

## O que foi feito

- `FATURAS_EMITEM_COBRANCA=false` e container recriado (20:02).
- `dunning_rules.ativo=0` na empresa 2 — a regua entraria em D-3 no dia 07/09 e
  suspenderia rastreamento em D+25.
- 32 cobrancas canceladas no Asaas pela rota propria (`svc.cancelar`), que apaga
  link, PIX e linha digitavel — **link de cobranca cancelada que fica aberto e o
  cliente pagando o que ninguem espera receber**.
- 59 faturas sem emissao canceladas, com nota no historico de cada cliente.
- 9 `valor_mensal` restaurados das notas de 28/08; `plan_vehicle` zerada (393).

## O que ficou aberto, de proposito

- **Cliente 102, MUNICIPIO DE PIRAPOZINHO.** A nota diz R$ 28.000,00 e o cadastro
  esta `periodicidade='mensal'`. A v6.8.18 apurou que esse valor e **ANUAL**
  (28000/40 veiculos/12 = R$ 58,33 por placa/mes, que bate com quem tem uma placa
  so) e afirmou que ela seria a unica anual com valor — **e hoje ela esta como
  mensal**. Alguem ou algo mudou depois. Restaurar 28000 num campo que significa
  POR MES cobraria doze vezes o devido de uma prefeitura. Nao e decisao de script.

## As licoes

1. **Adiar nao e desfazer.** Em 30/08 a causa foi identificada com precisao e
   escrita na nota do cliente; o vencimento foi empurrado e a fatura continuou
   `pendente`, que e o estado que a emissao procura. Cancelar as 91 naquele dia
   custava o mesmo que empurrar.
2. **Script de simulacao nao pode escrever em empresa com cliente real.** O nome
   `simular-empresa.mjs` descreve a intencao, nao a consequencia: o que ele grava
   e preco de verdade, numa tabela de verdade, que o faturamento le sem saber a
   origem.
3. **Emitir e faturar sao dois interruptores, e o segundo sozinho basta para
   cobrar.** Quem desliga um achando que parou tudo, nao parou.
4. **Cancelar em lote esbarra no WAF do Asaas**, que e por VOLUME e cumulativo:
   ~14 chamadas por janela. Parar e voltar depois cancela; insistir nao.

## A trava, feita no mesmo dia (973d302)

`tenants.ambiente` — `producao` (padrao) ou `sandbox` —, e os cinco scripts que
inventam dado consultam a coluna antes de emitir o token.

- **Sandbox e opt-in**: empresa nova nasce protegida sem ninguem lembrar de
  marcar nada. Marcar as reais teria a falha oposta.
- **Nao e derivavel do dado**: em 28/08 a empresa 2 tinha ZERO faturas, igual as
  de teste. Heuristica de "parece vazia" teria aprovado o caso do estrago.
- **A trava ja existia pela metade**: `if (TENANT === 2)` em dois dos cinco.
  Lista de id envelhece na primeira empresa real nova.
- **Falha fechada** e **`$queryRaw` com template** (a API tipada exigiria o
  client regerado, e a trava ficaria inerte em container antigo).
- Exercitada em producao: empresa 2 recusada, 1/3/5 liberadas, 99 recusada.
