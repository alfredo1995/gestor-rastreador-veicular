# Roteiros dos 15 tutoriais em video

> Escritos em 23/09/2026, para gravar quando o dono decidir. Nada foi
> implementado no painel — o catalogo em
> `frontend/src/tutoriais/catalogo.js` e dado, e ninguem o importa ainda.
> Plano tecnico: `docs/PLANO-TUTORIAL-VIDEO.md`.

## Antes de ligar a camera — leia isto

1. **Grave na empresa 63** (EMPRESA TESTE TECNICO LTDA), que ja tem o caso
   completo montado: cliente, ponto de instalacao, dois veiculos com conjunto e
   duas OS. Motivo que nao e burocratico: `/uploads/` responde **200 sem
   login**, medido em producao. Video com nome, CPF, placa ou telefone de
   cliente real fica publico a quem tiver o endereco.
2. **Feche o que nao e do video:** notificacoes do sistema operacional, abas
   com outro cliente, WhatsApp Web, extensao com seu nome.
3. **1280x720, 1 a 3 min, ate 5 MB por video.** Acima de 3 minutos ninguem
   termina — e o assunto provavelmente sao dois videos.
4. **Narre o PORQUE e a ORDEM, nao o clique.** "Ativacao vem antes de cobranca,
   e por isso" continua verdade depois de qualquer redesenho; "clique no botao
   azul no canto direito" morre na primeira mudanca de layout. E a diferenca
   entre um video que dura tres anos e um que mente em tres meses.
5. **Nao execute acao que sai do sistema.** Nao emita cobranca de verdade, nao
   ligue a regua, nao dispare WhatsApp. Mostre a tela e diga o que aconteceria.
   Este sistema ja disparou 32 cobrancas reais num teste.
6. **Legenda `.vtt` junto.** Metade vai assistir sem som, na oficina.

Ao terminar cada video: `./scripts/enviar-tutorial.sh video.mp4 legenda.vtt`,
depois preencher `arquivo` e carimbar `telaMudouEm` no catalogo e rodar
`npm run conferir:tutoriais`.

---

# Nucleo

## 1. O fluxo do RASTOR em 3 minutos · `fluxo-do-rastor`

**Para quem:** admin, supervisor, financeiro · **abre sozinho** no Dashboard
**Quase sem tela** — e por isso e o video que envelhece mais devagar.

**O que ensinar:** a ordem. Errar a ordem e o erro mais comum de quem comeca,
porque cada etapa parece funcionar sozinha.

1. "O RASTOR cuida do NEGOCIO; onde o carro esta e a plataforma de
   rastreamento que sabe. Sao dois sistemas, e confundir os dois ja deu
   trabalho."
2. A corrente, dita devagar: **venda → contrato → ordem de servico →
   montagem na instalacao → ativacao da placa → cobranca.**
3. Onde cada elo aparece no menu (so passeando o mouse, sem entrar).
4. A frase que evita metade das duvidas: **"nada e cobrado antes da ativacao
   da placa."**
5. "Se algo nao aparece onde voce espera, quase sempre e porque um elo anterior
   nao foi feito."

**Nao mostrar:** nenhum formulario. Este video e mapa, nao passo a passo.

## 2. Primeiro dia: plano, cliente e veiculo · `primeiro-dia`

**Para quem:** admin, supervisor, vendedor · **abre sozinho** · 2:30

1. **Planos primeiro.** "E do plano que sai o preco da mensalidade. Sem plano,
   o cadastro do cliente fica sem quanto cobrar." Mostre a tela de Planos e um
   plano existente (nome, valor, periodicidade).
2. **Cliente.** Cadastro minimo: nome, documento, contato. Diga que o
   documento e o que vai no boleto — documento errado, boleto errado.
3. **Veiculo.** Placa, marca, modelo, e o vinculo com o cliente. "O veiculo
   pertence ao cliente; o rastreador ainda nao entrou na conversa."
4. Feche dizendo o que vem depois: "o aparelho e o chip, que e o proximo
   video".

## 3. Estoque: rastreador e chip · `estoque-rastreador-chip`

**Para quem:** admin, supervisor · **abre sozinho** · 2:00

1. "O rastreador e o chip sao estoque: existem antes de ter dono."
2. **IMEI** — "e por ele que a plataforma reconhece o aparelho. IMEI errado no
   cadastro e aparelho que reporta e ninguem sabe de quem e."
3. **ICCID** — o numero do chip; mostre onde se le no cartao.
4. Comodato: "o aparelho continua sendo da empresa e volta ao estoque na
   retirada."
5. Feche: "com aparelho e chip cadastrados, da para abrir a ordem de servico."

## 4. Ordem de servico e montagem · `os-e-montagem`

**Para quem:** admin, supervisor · **abre sozinho** · 3:00

1. Abrir a OS: tipo (instalacao), cliente, veiculo, instalador, **ponto de
   instalacao** ("onde o servico vai ser feito; o cadastro do ponto guarda
   quanto a empresa paga por instalacao").
2. **Montar Veiculo:** rastreador + chip + placa. Diga em voz alta: **"quem
   monta e a gestao, aqui. O tecnico nao monta — ele recebe o conjunto pronto
   e confere."**
3. Mostre a OS ja com o conjunto e o ponto, do jeito que o tecnico vai ver.
4. "Concluir a OS e o que libera a ativacao — e a ativacao e o que gera
   cobranca."

## 5. Ativacao e faturamento · `ativacao-e-faturamento`

**Para quem:** admin, financeiro · **abre sozinho** · 2:30

1. "Placa cadastrada nao e placa cobrada." Mostre uma placa sem ativacao.
2. Onde se ativa, e o que muda: a partir dali ela entra no faturamento e na
   receita do mes.
3. **Competencia x vencimento** — "competencia e o mes a que a mensalidade se
   refere; vencimento e quando ela cai. A fatura de setembro pode vencer em
   outubro." (Este e o erro classico, e ja produziu fatura duplicada aqui.)
4. Onde ver as faturas do cliente e o que cada situacao quer dizer.
5. **Nao emita nada de verdade.** Mostre a tela e diga o que o botao faria.

## 6. Cobranca e regua · `cobranca-e-regua`

**Para quem:** admin, financeiro · **abre sozinho** · 3:00

1. **Gateway:** "e a empresa que emite o boleto e o PIX e avisa quando o
   cliente paga. Cada empresa configura o seu."
2. **Baixa:** automatica (o gateway avisou) ou manual (e aqui o sistema exige o
   motivo, que fica no historico).
3. **Segunda via:** "mesma divida, novo documento. Nao cobra duas vezes."
4. **Regua**, com o aviso no meio e nao no fim: **"ela age sozinha e fala com o
   cliente por WhatsApp e e-mail. Antes de ligar, olhe as faturas em aberto —
   ao ligar, ela alcanca tudo que ja esta atrasado."**
5. Encerre sem ligar nada.

---

# Por perfil

## 7. Tecnico em campo · `tecnico-em-campo`

**Para quem:** instalador · **abre sozinho** · 2:30 · **grave no CELULAR**

1. Login no celular; "voce cai direto em Minhas Ordens — o que aparece aqui e
   o que e seu."
2. Abrir a ordem do dia: cliente, veiculo, **ponto de instalacao** e como
   chegar.
3. **A parte que mais importa:** o conjunto montado na tela — IMEI e ICCID.
   "Confira na mao, contra o aparelho que voce levou. Se nao bater, pare e
   fale com a gestao: o que a plataforma rastreia e o IMEI do cadastro."
4. Fotos, check-list e assinatura do cliente.
5. Concluir — e o que a conclusao dispara adiante.
6. Diga o que ele NAO ve, para nao parecer defeito: "clientes, financeiro e
   estoque nao aparecem no seu acesso, de proposito."

## 8. Vendedor na rua · `vendedor-na-rua`

**Para quem:** vendedor · **abre sozinho** · 2:30 · **grave no CELULAR**

1. Login cai no **Funil de Vendas**. Mover um lead entre estagios.
2. **Tabela de Precos:** "consulte aqui antes de falar valor. Preco combinado
   por fora nao vira contrato."
3. Converter o lead em cliente. "O cliente que voce cadastra ja nasce seu."
4. **Minhas Comissoes:** comissao, meta, vendas do mes — e a frase que evita a
   duvida mais comum: **"a comissao nasce na ATIVACAO da placa, nao no
   cadastro. Por isso ela demora a aparecer."**

## 9. Financeiro no dia a dia · `financeiro-no-dia-a-dia`

**Para quem:** financeiro · **abre sozinho** · 3:00

1. Ler uma fatura: competencia, vencimento, situacao, multa e juros ("os
   percentuais vem da configuracao da empresa").
2. Dar baixa manual com motivo; quando a baixa vem sozinha do gateway.
3. Conciliar: conferir o que o gateway diz ter recebido contra o que o sistema
   registrou.
4. Despesas e Fluxo de Caixa: o que entra em cada um.
5. O aviso: "a regua de cobranca manda mensagem para cliente real. Ligar e
   decisao de quem manda na empresa, nao tarefa de rotina."

---

# Transversais

## 10. As telas de cadastro sao todas iguais · `telas-de-cadastro`

**Cobre 12 telas** · 1:30 · so no botao

1. "APN, operadoras, pacotes de MB, tecnologias, modelos, fornecedores,
   instaladores, vendedores: mesma tela, campos diferentes."
2. O padrao: busca no topo, Novo a direita, clicar na linha para editar,
   exportar.
3. "Aprendendo uma, voce aprendeu as doze."

## 11. Buscar, filtrar e exportar · `buscar-filtrar-exportar`

1:30 · so no botao

1. Busca por qualquer parte do texto.
2. Filtros de situacao e os filtros da tela.
3. Exportar: sai o que os filtros estao mostrando, nao a tela inteira.
4. No celular, a lista vira cartao — mesmo dado, outra forma.

## 12. Falar com o cliente · `falar-com-o-cliente`

2:30 · so no botao

1. WhatsApp: conversa e historico.
2. **Disparo em massa** com o cuidado dito na frente: "isto chega a muita gente
   de uma vez. Confira o filtro antes."
3. SMS: quando vale (cliente sem WhatsApp).
4. NPS: a pesquisa que sai depois da instalacao, e onde a resposta aparece.
5. **Nao dispare nada durante a gravacao.**

---

# Sob demanda

## 13. Contrato e assinatura digital · `contrato-e-assinatura`

2:30 · so no botao

1. Modelo de contrato e os campos que o sistema preenche sozinho.
2. Gerar o contrato de um cliente.
3. O link de assinatura: o que o cliente ve, e onde fica a prova da assinatura.
4. Cancelamento de contrato, em uma frase.

## 14. Reajuste anual pelo IPCA · `reajuste-anual`

2:00 · so no botao

1. "Reajuste muda o que o cliente paga daqui para frente. Nao e retroativo."
2. De onde vem o indice (IBGE, buscado automaticamente).
3. Simular antes de aplicar; ler a lista de quem sera reajustado.
4. "Aplicado, o valor novo vale nas faturas seguintes."

## 15. Fechamento de comissao · `fechamento-de-comissao`

2:30 · so no botao

1. O que o fechamento faz: soma o periodo de um vendedor ou instalador e
   registra o pagamento.
2. **O aviso que custou dinheiro de verdade:** "existem DUAS portas para pagar
   comissao — o Fechamento e o botao na tela de Comissoes. Pagar nos dois
   lugares paga duas vezes. Escolha uma e use sempre a mesma."
3. Onde ver o que ja foi pago.

---

## Ordem de gravacao sugerida

Os seis do nucleo primeiro (um dia de trabalho): eles cobrem a corrente do
negocio e sao os que abrem sozinhos. Depois o do perfil de quem for usar o
sistema primeiro — tecnico ou vendedor, que sao os mais curtos. Os seis
restantes entram um por semana; tela sem video nao mostra botao, entao nao
fica buraco na interface.
