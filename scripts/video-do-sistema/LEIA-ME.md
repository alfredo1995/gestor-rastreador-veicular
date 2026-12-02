# Video de apresentacao do sistema (MP4, tela por tela)

Gera um MP4 de ~12 minutos que percorre o painel inteiro — 53 telas, na ordem
do NEGOCIO (venda -> contrato -> OS -> montagem -> ativacao -> cobranca), com
cada tela parada tempo suficiente para alguem ler o que esta ali.

Nasceu de um pedido do dono em 01/10/2026: "mostrando todo sistema, tela por
tela, passando de forma lenta pra dar tempo de ver e entender a tela".

## Por que quadros, e nao captura de tela de verdade

O que se quer num video de apresentacao e uma tela LEGIVEL por alguns
segundos, nao o movimento do ponteiro. Fotografar quadro a quadro e segurar
cada um no ffmpeg da:

- nitidez (nenhuma recompressao de movimento sobre texto pequeno);
- **duracao controlada** — "lento o bastante para entender" vira um numero no
  `SEG` de `gravar.mjs`, e nao uma estimativa de quem gravou;
- arquivo pequeno: 1920x1080, 12min00s em 110 quadros, **20 MB** (medido na
  gravacao de 09/10/2026; o tamanho acompanha quanto DADO a empresa 66 tem na
  tela, entao ele cresce sozinho sem ninguem mexer no roteiro).

## O que entra no video

- capa e cartela de cada modulo, desenhadas em HTML;
- a tela de login;
- cada tela do painel, com faixa no topo trazendo **nome, URL e uma linha
  explicando o que a tela faz** — a captura do navegador nao traz a barra de
  endereco, e video de tela sem a URL dentro da imagem nao diz de onde saiu;
- as telas altas aparecem tambem roladas, em um ou dois passos;
- nove telas abrem o formulario de cadastro, para mostrar o que a tela FAZ e
  nao so o que ela lista.

## So leitura

Roda na conta de vistoria da **empresa 66 (TESTE GERAL)** — dado de teste,
nenhum cliente real na tela. O unico clique e no botao "Novo"; logo depois vem
um `Esc`. Nada e salvo, nada e enviado, nenhum comando vai para a plataforma.
Ver `memory/nunca-testar-com-cliente-real` no memory do assistente.

A empresa 66 e base de teste e o logo que subiram nela e um logo qualquer. O
gravador troca a imagem do cabecalho pelo logo PADRAO do sistema
(`/logo-horizontal.svg`) antes de fotografar: num video de apresentacao, um
logo de terceiro em todos os quadros vira um aval de marca que ninguem deu.

## Como rodar

Precisa de Chrome instalado e do `ffmpeg` (binario estatico serve; o caminho
esta no topo de `montar.mjs`).

```bash
cd scripts/video-do-sistema
export SENHA_VISTORIA='...'        # a senha esta em memory/senhas.md (gitignorado)

node gravar.mjs                     # ~20 min: abre o Chrome headless e fotografa
node acentuar.mjs                   # poe o portugues de verdade nas faixas
node montar.mjs "C:\\...\\video.mp4" # compoe as faixas e codifica o MP4
```

`ROTEIRO_CURTO=1 node gravar.mjs` faz um ensaio de quatro telas — serve para
provar que a sessao monta e que a tela chega preenchida antes de gastar vinte
minutos na gravacao inteira.

`TEMA=dark node gravar.mjs` grava a versao escura. O default e CLARO, e isso e
decisao do video, nao herança: o painel nao tem seletor de tema — ele segue o
`prefers-color-scheme` do sistema operacional. Sem fixar, o video sai no tema
que a maquina de quem gravou estava usando naquela hora, e quem assiste nao
usa aquela maquina. A gravacao de 07/10 saiu inteira no escuro por isso.

## Os arquivos

| arquivo | o que faz |
|---|---|
| `telas.mjs` | o roteiro: quais telas, em que ordem, e quais abrem formulario |
| `gravar.mjs` | abre o Chrome por CDP (sem puppeteer), navega e fotografa |
| `acentos.mjs` | o texto das faixas e das cartelas, em portugues acentuado |
| `acentuar.mjs` | refotografa as cartelas e troca o texto das faixas |
| `montar.mjs` | desenha a faixa em cada quadro e codifica o MP4 |

O texto da faixa entra no ffmpeg por `textfile=`, nunca por `text=`: acento,
barra e dois-pontos dentro de `text=` sao interpretados pelo proprio ffmpeg, e
o que aparece na tela deixa de ser o que foi escrito no roteiro.

## Tela nova

Acrescente a rota em `telas.mjs` **e** a legenda acentuada em `acentos.mjs`.
Se esquecer a segunda, `acentuar.mjs` imprime a tela em "sem correspondencia" e
a faixa fica sem acento — ele avisa, mas nao quebra.
