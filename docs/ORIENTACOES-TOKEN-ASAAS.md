# Como gerar a chave de API do Asaas — documento do cliente

> Documento de ENTREGA para a empresa cliente: o que ELA faz no painel do
> Asaas para o RASTOR emitir as cobrancas dela e dar baixa sozinho.
> Versao ilustrada (link para enviar, com uma tela desenhada por passo):
> https://claude.ai/code/artifact/1b5a81b7-00f6-40b9-844a-ccdab5c788e0
> PDF para WhatsApp: `RASTOR - Como gerar a chave de API do Asaas.pdf`.
>
> **O que o cliente recebe e SO o passo a passo** (decisao do dono em
> 28/09/2026): as cinco telas, e nada mais. O resto deste arquivo — os dois
> valores, o que ele nos envia, como saber que deu certo — e a nossa colinha
> ao receber a credencial, e nao foi para o PDF. As ilustracoes sao desenho
> com dado ficticio; trocar por print real do painel quando houver um.
>
> **Os tres campos sao os declarados em `services/billing/registro.ts`**
> (gateway `asaas`), e nao uma lista escrita a mao: campo que nao esta la nao
> tem onde ser preenchido na tela de Cobrancas.
>
> | campo | rotulo na tela | o que e |
> |---|---|---|
> | `api_key` | Chave de API | `access_token` da conta Asaas |
> | `api_secret` | Token do webhook | o mesmo valor cadastrado no Asaas em Integracoes › Webhooks; chega no header `asaas-access-token` |
> | `url` | URL da API | vazio = producao; contendo `sandbox` = homologacao |
>
> Endereco do webhook, conferido em `modules/webhooks/webhooks.routes.ts`:
> **`https://painel.rastor.com.br/api/webhooks/payments`** — a rota que
> reconhece os eventos `PAYMENT_*` e `INVOICE_*` do Asaas. Nao e
> `/webhooks/cobranca/...`, que serve Efi, Cora, Inter e Mercado Pago. O
> endereco fica em `APP_URL` mesmo quando a empresa tem dominio proprio.
>
> Caminho do painel do Asaas conferido na documentacao oficial em 28/09/2026
> (central de ajuda e docs.asaas.com): menu do usuario › Integracoes › aba
> Chaves API › Gerar chave de API (nome ate 100 chars, expiracao opcional,
> confirmacao por Token App/SMS, ate 10 chaves, **exibida uma unica vez**); e
> aba Webhooks, com token de autenticacao de **32 a 255 caracteres**.

Para o RASTOR emitir as cobrancas da empresa — boleto, PIX e cartao — e dar
baixa sozinho quando o cliente paga, sao necessarios DOIS valores da conta
Asaas dela.

| Valor | Onde nasce | Para que serve |
|---|---|---|
| Chave de API | Integracoes › Chaves API | e com ela que o RASTOR cria a cobranca na conta |
| Token do webhook | Integracoes › Webhooks | prova que o aviso de "pago" veio mesmo do Asaas |

Sem o primeiro, nenhuma cobranca e emitida. Sem o segundo, as cobrancas saem,
mas a fatura so e baixada na conferencia do dia seguinte
(`WORKER_CONFERIR_COBRANCAS`, 07:00) — o cliente paga e continua vendo "em
aberto" por horas.

## Antes de comecar

- A conta Asaas precisa estar **aprovada**, com atividade e faturamento
  preenchidos. Sem isso o proprio Asaas bloqueia a geracao da chave.
- Tenha em maos o **Token App ou SMS** do Asaas: ele pede essa confirmacao.
- Para receber por **PIX**, a conta precisa ter uma chave PIX criada. Sem ela
  o Asaas recusa o meio e a cobranca sai so como boleto (medido em 30/08/2026,
  e registrado na `observacao` do registro de gateways).

## Passo a passo

1. No painel do Asaas, abra o **menu do seu usuario** (canto superior direito)
   e escolha **Integracoes**.
2. Abra a aba **Chaves API** e clique em **Gerar chave de API**.
3. De um nome que identifique a chave — sugestao: `RASTOR`. A expiracao e
   opcional; deixe em branco, ou escolha uma data distante: chave vencida para
   de emitir cobranca sem avisar ninguem. Clique em **Avancar** e confirme com
   o **Token App ou SMS**.
4. **Copie a chave** — ela e exibida uma unica vez e nao pode ser recuperada.
   Comeca com `$aact_`.
5. Ainda em Integracoes, abra a aba **Webhooks** e cadastre um novo:
   - **URL:** `https://painel.rastor.com.br/api/webhooks/payments`
   - **Token de autenticacao:** de 32 a 255 caracteres (se houver botao de
     gerar automatico, use). **Esse valor precisa vir para nos.**
   - **Versao da API:** v3 (e a que o `AsaasService` consome:
     `https://api.asaas.com/v3`).
   - **Eventos de cobranca:** recebida, confirmada, vencida, estornada e
     removida — os que o webhook traduz sao `PAYMENT_RECEIVED`,
     `PAYMENT_CONFIRMED`, `PAYMENT_RECEIVED_IN_CASH`, `PAYMENT_OVERDUE`,
     `PAYMENT_DELETED`, `PAYMENT_REFUNDED` e `PAYMENT_CHARGEBACK_REQUESTED`.
   - **Eventos de nota fiscal** (`INVOICE_*`): so se a empresa emitir NFS-e
     pelo Asaas.
   - E-mail de aviso de falha: o do financeiro da empresa.

## O que a empresa nos envia

- [ ] A **chave de API** (comeca com `$aact_`)
- [ ] O **token de autenticacao do webhook**, o mesmo que cadastrou
- [ ] Se a conta e de **producao** ou de **teste (sandbox)**
- [ ] Se vai emitir **nota fiscal** pelo Asaas

**Como enviar:** a chave da acesso a conta financeira — com ela e possivel
criar cobranca em nome da empresa. Nunca em grupo de WhatsApp nem em e-mail
encaminhado; conversa direta com o responsavel. Guardamos cifrada
(`maybeEncrypt`, AES-256), e ela nunca volta para nenhuma tela. Se a chave
vazar, a empresa revoga no proprio Asaas e gera outra: a antiga morre na hora.

## Como saber que deu certo

- **Testar** na tela de Cobrancas (`POST /cobrancas/gateway/testar`): autentica
  na conta e responde na hora, sem criar nada nem mover um centavo.
- A primeira cobranca emitida aparece tambem no painel do Asaas, com o mesmo
  valor e vencimento.
- Quando o cliente paga, a fatura vira **paga** em segundos. Se so mudar no dia
  seguinte, o token do webhook esta errado e a baixa esta vindo da conferencia
  diaria — ver `modules/cobrancas/baixa-pelo-gateway.ts`.

---

**Cuidado ao ligar cobranca em empresa que ja tem faturas antigas:** a regua e
a emissao alcancam TODO o passivo na primeira execucao. Em 30/08/2026 isso
disparou cobranca indevida em massa. Ver `memory/` (regua-conta-da-criacao) e
simule antes de ligar o worker.
