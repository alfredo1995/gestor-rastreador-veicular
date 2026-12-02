# Narracao palavra por palavra — os 6 videos do nucleo

> Escrito em 23/09/2026. Complementa `docs/ROTEIROS-TUTORIAL-VIDEO.md` (o que
> mostrar) com **o que dizer, na ordem, com o clique de cada fala**. A ideia e
> que gravar deixe de exigir preparo: abre o painel, aperta gravar, le.
>
> Os outros 9 tutoriais tem roteiro detalhado no arquivo de roteiros e recebem
> este mesmo tratamento quando os seis primeiros estiverem no ar — nao vale
> escrever narracao para video que talvez mude de formato depois do primeiro.

## Como gravar no Windows sem instalar nada

1. **Entre na empresa 63** (`admin.tecteste@rastor.com.br`). Nunca em empresa
   real: `/uploads/` responde **200 sem login**, medido em producao, e video
   com dado de cliente real fica publico a quem tiver o endereco.
2. Chrome em **janela nova**, sem outras abas, zoom em 100%, tela em 1280x720
   (ou maximize num monitor 1080p e recorte depois).
3. Desligue notificacoes (Windows: `Win+A` → Assistente de foco) e feche
   WhatsApp Web, e-mail e qualquer coisa com nome de gente.
4. **`Win+Alt+R`** comeca e para a gravacao da JANELA ativa (Xbox Game Bar, ja
   presente nesta maquina). O arquivo sai em
   `Videos\Capturas` como `.mp4`.
5. Erre sem parar a gravacao: refaca a frase e corte depois. Parar e recomecar
   custa mais que cortar.

### Cortar e compactar (precisa do ffmpeg, que NAO esta instalado aqui)

```powershell
winget install --id Gyan.FFmpeg -e      # uma vez
```

```bash
# corta do segundo 4 ao 2:38 e compacta para ~720p, mirando menos de 5 MB
ffmpeg -ss 4 -to 158 -i bruto.mp4 -vf "scale=1280:-2,fps=24" \
  -c:v libx264 -crf 28 -preset slow -c:a aac -b:a 64k -movflags +faststart \
  fluxo-do-rastor-v1.mp4
```

`-movflags +faststart` nao e enfeite: sem ele o navegador precisa baixar o fim
do arquivo antes de comecar a tocar, e no 4G da oficina isso parece travamento.

### Depois de cada video

```bash
./scripts/enviar-tutorial.sh fluxo-do-rastor-v1.mp4 fluxo-do-rastor-v1.vtt
# preencha `arquivo` e carimbe `telaMudouEm` em frontend/src/tutoriais/catalogo.js
cd frontend && npm run conferir:tutoriais
```

### Legenda

Cada bloco de narracao abaixo ja traz o tempo previsto. Depois de gravar,
confira os tempos reais na barra do player e escreva o `.vtt` assim:

```
WEBVTT

00:00:00.000 --> 00:00:12.000
O RASTOR cuida do negócio: de quem é o veículo, quem pagou...
```

---

# 1. O fluxo do RASTOR em 3 minutos

**Arquivo:** `fluxo-do-rastor-v1.mp4` · **alvo:** 3:00 · **abre sozinho** no
Dashboard, para admin, supervisor e financeiro.

Este e o video mais importante e o que menos mostra tela — por isso e o que
envelhece mais devagar. Fique no Dashboard e no menu; nao entre em formulario.

| tempo | o que fazer na tela | o que dizer |
|---|---|---|
| 0:00–0:20 | Dashboard parado | "Antes de qualquer botao, uma coisa que explica quase tudo neste sistema: o RASTOR cuida do NEGOCIO — de quem e o veiculo, qual o plano, quem pagou, quem instalou. Onde o carro esta agora, quem sabe e a plataforma de rastreamento. Sao dois sistemas diferentes, e confundir os dois e a fonte de metade das duvidas." |
| 0:20–0:45 | ainda no Dashboard | "O sistema tem uma ordem, e ela nao e opcional. Cada etapa parece funcionar sozinha, e e justamente por isso que da errado: voce cadastra, salva, tudo aceita — e no fim nao aparece cobranca nenhuma, porque um elo la atras nao foi feito." |
| 0:45–1:15 | passe o mouse por Planos, Clientes, Veiculos (sem clicar) | "A corrente e esta. Primeiro o PLANO, porque e dele que sai o preco da mensalidade. Depois o CLIENTE. Depois o VEICULO, que pertence ao cliente. Nada disso cobra nada ainda." |
| 1:15–1:45 | mouse em Rastreadores, Chips, Ordens de Servico | "Em paralelo existe o estoque: o RASTREADOR e o CHIP, que existem antes de ter dono. Com cliente, veiculo e aparelho, abre-se a ORDEM DE SERVICO — o trabalho que alguem vai fazer em campo." |
| 1:45–2:15 | mouse em Montar Veiculo | "Na instalacao nasce a MONTAGEM: rastreador mais chip mais placa, um conjunto so. Quem monta e a gestao, aqui no painel. O tecnico nao monta — ele recebe o conjunto pronto e confere, com o aparelho na mao." |
| 2:15–2:40 | mouse em Faturas, Cobrancas | "E aqui esta a frase que resolve a duvida mais comum do sistema: nada e cobrado antes da ATIVACAO da placa. Placa cadastrada nao e placa cobrada. A ativacao e o que faz a fatura existir, e e ela tambem que faz a comissao do vendedor existir." |
| 2:40–3:00 | Dashboard | "Guarde a ordem: venda, contrato, ordem de servico, montagem, ativacao, cobranca. Se alguma coisa nao aparece onde voce espera, quase sempre e porque um elo anterior ficou para tras. Nos proximos videos, cada etapa com a tela na frente." |

---

# 2. Primeiro dia: plano, cliente e veiculo

**Arquivo:** `primeiro-dia-v1.mp4` · **alvo:** 2:30 · admin, supervisor, vendedor

| tempo | na tela | o que dizer |
|---|---|---|
| 0:00–0:15 | menu → **Planos** | "Primeiro dia de sistema, tres cadastros, nesta ordem. E comeca pelo plano, que nao e obvio: quase todo mundo quer cadastrar o cliente primeiro." |
| 0:15–0:45 | abra um plano | "O plano diz o que voce vende e por quanto: nome, valor, de quanto em quanto tempo cobra. Sem plano cadastrado, o cliente entra no sistema e nao ha de onde tirar o valor da mensalidade." |
| 0:45–1:15 | menu → **Clientes** → Novo | "Agora o cliente. Nome, documento, telefone. O documento merece atencao: e ele que vai no boleto, registrado no banco. Documento errado aqui e cobranca emitida contra a pessoa errada — e isso nao se apaga pedindo desculpa." |
| 1:15–1:40 | salve e mostre na lista | "Salvo, o cliente aparece na lista. Repare que ele ainda nao tem veiculo nenhum, e nao esta sendo cobrado: cliente cadastrado nao gera fatura." |
| 1:40–2:15 | menu → **Veiculos** → Novo | "O veiculo. Placa, marca, modelo, e o cliente a quem ele pertence. Se o plano for por veiculo, e aqui que ele entra. O rastreador ainda nao aparece: o aparelho e estoque, e vem no proximo video." |
| 2:15–2:30 | lista de veiculos | "Com plano, cliente e veiculo, a base esta feita. Nada foi cobrado ainda — e isso esta certo." |

---

# 3. Estoque: rastreador e chip

**Arquivo:** `estoque-rastreador-chip-v1.mp4` · **alvo:** 2:00 · admin, supervisor

| tempo | na tela | o que dizer |
|---|---|---|
| 0:00–0:15 | menu → **Rastreadores** | "Rastreador e chip sao estoque: existem no sistema antes de ter dono, como qualquer peca na prateleira." |
| 0:15–0:50 | abra um rastreador | "O campo que mais importa e o IMEI. E por ele que a plataforma de rastreamento reconhece o aparelho — IMEI trocado no cadastro significa aparelho reportando posicao e ninguem sabendo de quem e o carro. Confira digito por digito." |
| 0:50–1:10 | campo comodato | "Comodato marcado quer dizer que o aparelho continua sendo da empresa, emprestado ao cliente enquanto durar o contrato. Na retirada, volta para o estoque." |
| 1:10–1:45 | menu → **Chips** | "O chip tem o ICCID, que e o numero impresso no cartao, e a linha. E o chip que da internet ao rastreador: sem ele o aparelho nao fala com ninguem." |
| 1:45–2:00 | lista | "Com aparelho e chip no estoque, da para abrir a ordem de servico e mandar alguem instalar." |

---

# 4. Ordem de servico e montagem

**Arquivo:** `os-e-montagem-v1.mp4` · **alvo:** 3:00 · admin, supervisor

| tempo | na tela | o que dizer |
|---|---|---|
| 0:00–0:20 | menu → **Ordens de Servico** → Nova | "A ordem de servico e o trabalho que alguem vai fazer em campo. Instalacao, manutencao, retirada, vistoria — aqui vamos de instalacao." |
| 0:20–1:00 | preencha cliente, veiculo, instalador | "Cliente, veiculo, e o instalador responsavel. O que voce escolher aqui decide o que aparece no celular dele: o tecnico ve as ordens dele, e so." |
| 1:00–1:25 | campo **ponto de instalacao** | "O ponto de instalacao e onde o servico vai ser feito — a oficina, o parceiro. O cadastro do ponto guarda tambem quanto a empresa paga a ele por instalacao, e por isso essa tela fica fechada ao tecnico." |
| 1:25–2:10 | menu → **Montar Veiculo** | "Agora a montagem, que e o coracao da operacao: rastreador mais chip mais placa, um conjunto so. Diga isto com todas as letras para a sua equipe: quem monta e a GESTAO, aqui nesta tela. O tecnico nao monta." |
| 2:10–2:40 | volte a OS e mostre o conjunto | "Feita a montagem, a ordem passa a mostrar o conjunto e o ponto. E exatamente isto que o tecnico ve no celular: o IMEI e o ICCID que ele vai conferir contra o aparelho que levou." |
| 2:40–3:00 | — | "Ordem concluida em campo, o caminho segue para a ativacao da placa. E a ativacao e o que gera cobranca — proximo video." |

---

# 5. Ativacao e faturamento

**Arquivo:** `ativacao-e-faturamento-v1.mp4` · **alvo:** 2:30 · admin, financeiro

| tempo | na tela | o que dizer |
|---|---|---|
| 0:00–0:20 | **Veiculos**, uma placa sem ativacao | "Esta placa esta cadastrada, tem cliente, tem aparelho montado. E ela nao esta sendo cobrada. Placa cadastrada nao e placa cobrada." |
| 0:20–0:50 | mostre onde se ativa | "Quem faz a diferenca e a ativacao. A partir dela a placa entra no faturamento do mes e na receita da empresa — e e ela, tambem, que faz nascer a comissao do vendedor." |
| 0:50–1:30 | menu → **Faturas**, abra uma | "Na fatura, dois campos que se confundem e que custam dinheiro quando confundidos. COMPETENCIA e o mes a que a mensalidade se refere. VENCIMENTO e o dia em que ela cai. A fatura de setembro pode vencer em outubro: sao coisas diferentes." |
| 1:30–2:00 | situacoes da fatura | "Aberta, paga, vencida, cancelada. Quando a fatura e paga, ela recebe a BAIXA — o registro do pagamento, que pode vir sozinho do gateway ou ser feito a mao." |
| 2:00–2:30 | — | "Nao vou emitir nada aqui, e recomendo o mesmo a voce enquanto estiver aprendendo: emitir cria cobranca de verdade, com aviso ao cliente. Emissao e cobranca sao o proximo video." |

---

# 6. Cobranca e regua

**Arquivo:** `cobranca-e-regua-v1.mp4` · **alvo:** 3:00 · admin, financeiro

Este e o video com mais consequencia no mundo real. Grave com calma e **nao
acione nada**.

| tempo | na tela | o que dizer |
|---|---|---|
| 0:00–0:25 | menu → **Cobrancas** | "Cobranca e a parte do sistema que fala com dinheiro de verdade. Tudo aqui sai do painel e chega ao cliente, entao vale entender antes de clicar." |
| 0:25–0:55 | mostre o gateway configurado | "GATEWAY e a empresa que emite o boleto e o PIX e avisa quando o cliente paga. Cada empresa configura o seu. Sem gateway configurado, a fatura existe no sistema e nao existe para o cliente." |
| 0:55–1:30 | uma cobranca emitida | "Emitida, a cobranca ganha um documento: boleto, PIX ou cartao. Se o cliente perder, a SEGUNDA VIA gera um documento novo para a MESMA divida — nao cobra duas vezes, e essa e a duvida numero um de quem comeca." |
| 1:30–2:00 | baixa manual | "Baixa manual existe para o pagamento que chegou por fora — PIX na conta, dinheiro. O sistema pede o motivo, e o motivo fica no historico. Isso nao e burocracia: baixa sem explicacao e o que impede de conferir o caixa depois." |
| 2:00–2:40 | menu → **Regua de Cobranca**, SEM ligar | "A regua e a cobranca automatica: lembrete antes, aviso no vencimento, cobranca depois, e bloqueio se a empresa decidir assim. Preste atencao nesta frase: ela AGE SOZINHA e fala com o cliente por WhatsApp e e-mail. Ao ligar, ela nao comeca do zero — ela alcanca tudo que ja esta atrasado." |
| 2:40–3:00 | — | "Por isso, antes de ligar a regua, olhe as faturas em aberto e confira se elas estao certas. Ligar primeiro e conferir depois e o caminho para mandar cobranca indevida para muita gente de uma vez." |

---

## O que ficou faltando, e e voce que decide

- **Narrar.** A voz tem de ser de alguem da operacao. Nenhuma voz sintetica
  explica "por que a regua assusta" com a conviccao de quem ja viu acontecer.
- **Os outros 9 videos.** Tem roteiro detalhado, e ganham narracao palavra por
  palavra quando estes seis estiverem gravados — e nao antes, porque gravar os
  primeiros sempre muda o formato dos seguintes.
- **Legenda `.vtt`.** Sai da tabela de tempos acima depois da gravacao, quando
  os tempos reais forem conhecidos.
