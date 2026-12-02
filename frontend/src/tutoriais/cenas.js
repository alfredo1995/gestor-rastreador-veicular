/**
 * As CENAS dos tutoriais — dados, nao comportamento.
 *
 * ─── O estado deste arquivo ───────────────────────────────────────────
 *
 * NADA importa este arquivo ainda. Em 23/09/2026 o dono pediu para deixar os
 * tutoriais prontos e NAO implementar no painel; o que existe aqui e o
 * conteudo dos 15 tutoriais em formato de dado, para o dia da implementacao
 * ser ligar o player e nao escrever conteudo.
 *
 * Pre-visualizacao tocando, com o player e os tres botoes:
 * https://claude.ai/code/artifact/e0c93fb0-6b59-4712-b889-faa8cdd8c4aa
 *
 * ─── Por que ANIMACAO e nao video gravado ─────────────────────────────
 *
 * Video de tela envelhece sozinho: a tela muda, o arquivo fica, e o tutorial
 * passa a ensinar com confianca um caminho que nao existe mais. Estas cenas
 * nao mostram tela nenhuma — mostram a ORDEM e o PORQUE, que continuam
 * verdadeiros depois de qualquer redesenho.
 *
 * E mais: nao ha arquivo para hospedar (logo, nada no volume que esta fora do
 * backup, e nada publico a quem descobrir o endereco), pesa kilobytes em vez
 * de megabytes no 4G do tecnico, e ja nasce legendado — sem audio, a narracao
 * E a legenda.
 *
 * ─── Como uma cena e escrita ──────────────────────────────────────────
 *
 * Seis tipos cobrem os 15 tutoriais. Escrever um tutorial novo e escrever
 * texto; o movimento vem do tipo:
 *
 *   comparacao  dois paineis lado a lado (o que e do RASTOR x da plataforma)
 *   corrente    nos ligados por seta, acendendo em ordem
 *   fichas      cartoes com codigo (IMEI, ICCID, competencia) -> um alvo
 *   juncao      tres pecas que se juntam num conjunto (a montagem)
 *   estado      antes/depois com o resultado (a ativacao)
 *   aviso       cartao de alerta (a regua, as duas portas de comissao)
 *   tela        o PAINEL desenhado — menu, cabecalho, tabela ou formulario —
 *               com halo piscando no ponto que a fala explica. E replica
 *               esquematica, nao captura: mostra ONDE a coisa fica sem
 *               depender do pixel, entao sobrevive a ajuste de layout. Uma
 *               captura quebraria na primeira mudanca de cor de botao.
 *
 * `dur` e a duracao da cena em segundos. `falas` sao a legenda, com tempo
 * RELATIVO ao inicio da cena — os mesmos textos de
 * `docs/NARRACAO-TUTORIAL-VIDEO.md`, para que, se um dia virar filmagem, os
 * dois casem.
 *
 * Confira com `npm run conferir:tutoriais` (dentro de `frontend/`).
 */

export const TUTORIAIS = [
  {
    slug: 'fluxo-do-rastor', titulo: 'O fluxo do RASTOR', modulo: 'Dashboard',
    sub: 'Visão geral da empresa', perfis: ['todos'], auto: true,
    resumo: 'A ordem do negócio, de ponta a ponta. O primeiro que qualquer pessoa deve ver.',
    cenas: [
      { dur: 20, tipo: 'comparacao', titulo: 'São dois sistemas, e só um é este aqui',
        esquerda: { h: 'RASTOR', itens: ['de quem é o veículo', 'qual o plano', 'quem pagou', 'quem instalou'], destaque: true },
        direita: { h: 'Plataforma de rastreamento', itens: ['onde o carro está agora', 'histórico de rota', 'qual IMEI reportou'] },
        rodape: 'Confundir os dois é a fonte de metade das dúvidas.',
        falas: [
          { t: 0, txt: 'O RASTOR cuida do negócio: de quem é o veículo, qual o plano, quem pagou, quem instalou.' },
          { t: 8, txt: 'Onde o carro está agora, quem sabe é a plataforma de rastreamento. São dois sistemas.' },
          { t: 15, txt: 'Confundir os dois é a fonte de metade das dúvidas — e já produziu defeito real.' },
        ] },
      { dur: 25, tipo: 'corrente', titulo: 'O sistema tem uma ordem', acende: true,
        nos: [{ b: 'Plano' }, { b: 'Cliente' }, { b: 'Veículo' }, { b: 'OS' }, { b: 'Montagem' }, { b: 'Cobrança' }],
        rodape: 'Cada etapa parece funcionar sozinha — e é por isso que dá errado.', alerta: true,
        falas: [
          { t: 0, txt: 'O sistema tem uma ordem, e ela não é opcional.' },
          { t: 8, txt: 'Cada etapa parece funcionar sozinha: você cadastra, salva, tudo aceita.' },
          { t: 16, txt: 'E no fim não aparece cobrança nenhuma, porque um elo lá atrás não foi feito.' },
        ] },
      { dur: 25, tipo: 'tela', titulo: 'Onde cada elo mora no menu',
        tela: {
          menu: ['Dashboard', 'Clientes', 'Veículos', 'Rastreadores', 'Ordens de Serviço', 'Montar Veículo', 'Faturas', 'Cobranças'],
          menuAtivo: 0,
          topo: { t: 'Dashboard', s: 'visão geral da empresa' },
          corpo: { tipo: 'cartoes', cartoes: [
            { t: 'Clientes ativos', s: '—' },
            { t: 'Receita do mês', s: '—' },
          ] },
          destaque: 'menu-4',
          nota: 'A ordem do negócio é também a ordem do menu, de cima para baixo.',
        },
        falas: [
          { t: 0, txt: 'No painel, essa ordem está no menu da esquerda, quase de cima para baixo.' },
          { t: 9, txt: 'Cadastros primeiro, depois o trabalho de campo, e o financeiro embaixo.' },
          { t: 17, txt: 'No celular esse menu fica no botão de três traços, no alto.' },
        ] },
      { dur: 30, tipo: 'corrente', titulo: 'Primeiro o preço, depois quem paga',
        nos: [{ b: 'Plano', s: 'R$ 99,90 / mês', aceso: true }, { b: 'Cliente', s: 'quem contrata', aceso: true }, { b: 'Veículo', s: 'placa do cliente', aceso: true }],
        rodape: 'Até aqui, nada foi cobrado — e isso está certo.',
        falas: [
          { t: 0, txt: 'Primeiro o PLANO, porque é dele que sai o preço da mensalidade.' },
          { t: 9, txt: 'Depois o CLIENTE. Depois o VEÍCULO, que pertence ao cliente.' },
          { t: 19, txt: 'Nada disso cobra nada ainda — e isso está certo.' },
        ] },
      { dur: 30, tipo: 'fichas', titulo: 'O estoque existe antes de ter dono',
        fichas: [{ b: 'Rastreador', cod: 'IMEI 3569 3803 5643 809' }, { b: 'Chip', cod: 'ICCID 8955 0312 3456 7890' }],
        alvo: { b: 'Ordem de Serviço', s: 'quem instala, e onde' },
        rodape: 'A OS é o trabalho que alguém vai fazer em campo.',
        falas: [
          { t: 0, txt: 'Em paralelo existe o estoque: o rastreador e o chip, que existem antes de ter dono.' },
          { t: 11, txt: 'O IMEI é como a plataforma reconhece o aparelho; o ICCID é o número do chip.' },
          { t: 20, txt: 'Com cliente, veículo e aparelho, abre-se a ordem de serviço.' },
        ] },
      { dur: 30, tipo: 'juncao', titulo: 'Na instalação nasce a montagem',
        partes: [{ b: 'Rastreador', cod: 'IMEI' }, { b: 'Chip', cod: 'ICCID' }, { b: 'Veículo', cod: 'RSA1T23' }],
        rodape: 'Quem monta é a GESTÃO. O técnico recebe o conjunto pronto e confere.',
        falas: [
          { t: 0, txt: 'Na instalação nasce a montagem: rastreador, chip e placa, um conjunto só.' },
          { t: 11, txt: 'Quem monta é a gestão, aqui no painel. O técnico não monta.' },
          { t: 20, txt: 'Ele recebe o conjunto pronto e confere, com o aparelho na mão.' },
        ] },
      { dur: 25, tipo: 'estado', titulo: 'Nada é cobrado antes da ativação',
        antes: 'placa cadastrada', depois: 'placa ativada',
        resultado: { b: 'Fatura', s: 'R$ 99,90 · setembro' },
        rodape: 'A ativação também é o que faz a comissão do vendedor existir.',
        falas: [
          { t: 0, txt: 'Aqui está a frase que resolve a dúvida mais comum: nada é cobrado antes da ativação.' },
          { t: 11, txt: 'Placa cadastrada não é placa cobrada. A ativação é o que faz a fatura existir.' },
          { t: 18, txt: 'E é ela, também, que faz nascer a comissão do vendedor.' },
        ] },
      { dur: 20, tipo: 'corrente', titulo: 'A corrente inteira', acende: true,
        nos: [{ b: 'Venda', aceso: true }, { b: 'Contrato', aceso: true }, { b: 'OS', aceso: true }, { b: 'Montagem', aceso: true }, { b: 'Ativação', aceso: true }, { b: 'Cobrança', dinheiro: true }],
        rodape: 'Se algo não aparece onde você espera, um elo anterior ficou para trás.',
        falas: [
          { t: 0, txt: 'Guarde a ordem: venda, contrato, ordem de serviço, montagem, ativação, cobrança.' },
          { t: 10, txt: 'Se algo não aparece onde você espera, quase sempre um elo anterior ficou para trás.' },
        ] },
    ],
  },

  {
    slug: 'tecnico-em-campo', titulo: 'Técnico em campo', modulo: 'Minhas Ordens',
    sub: 'As ordens de serviço atribuídas a você', perfis: ['instalador'], auto: true,
    resumo: 'O dia do instalador pelo celular: a ordem, o ponto, a conferência do conjunto e a conclusão.',
    cenas: [
      { dur: 30, tipo: 'passos', titulo: 'O seu dia começa aqui',
        passos: [
          { t: 'Entre no painel pelo celular', s: 'mesmo endereço, mesma senha' },
          { t: 'Você cai direto em Minhas Ordens', s: 'o que aparece aqui é seu, e só' },
          { t: 'Abra a ordem do dia', s: 'cliente, veículo e o que fazer' },
        ],
        falas: [
          { t: 0, txt: 'O painel abre no celular pelo mesmo endereço — não há aplicativo para instalar.' },
          { t: 10, txt: 'O seu login cai direto em Minhas Ordens: o que aparece ali é o que foi atribuído a você.' },
          { t: 21, txt: 'Abra a ordem do dia para ver o cliente, o veículo e o serviço.' },
        ] },
      { dur: 25, tipo: 'tela', titulo: 'É esta a tela que abre no seu celular',
        tela: {
          celular: true,
          topo: { t: 'Minhas Ordens', s: '2 ordens para hoje' },
          corpo: { tipo: 'cartoes', cartoes: [
            { t: 'OS 7 · Instalação', s: 'RSA1T23 · Transportadora Modelo' },
            { t: 'OS 8 · Manutenção', s: 'RSB2U45 · sem reportar desde ontem' },
          ] },
          destaque: 'cartao-0',
          nota: 'Toque na ordem para abrir o serviço do dia.',
        },
        rodape: 'No celular a lista vira cartão — mesmo dado, outra forma.',
        falas: [
          { t: 0, txt: 'É esta a tela que abre quando você entra: as suas ordens, em cartões.' },
          { t: 9, txt: 'Cada cartão traz o número da ordem, o tipo do serviço, a placa e o cliente.' },
          { t: 17, txt: 'Toque na ordem do dia para abrir. O menu lateral não aparece no celular: ele fica no botão de três traços.' },
        ] },
      { dur: 30, tipo: 'fichas', titulo: 'O que a ordem te mostra',
        fichas: [
          { b: 'Cliente e veículo', cod: 'RSA1T23 · Strada 2024' },
          { b: 'Ponto de instalação', cod: 'Oficina Centro · (18) 3222-4040' },
        ],
        alvo: { b: 'Tipo do serviço', s: 'instalação ou manutenção' },
        rodape: 'O ponto é para onde você vai — endereço e telefone estão na ordem.',
        falas: [
          { t: 0, txt: 'A ordem traz o cliente, o veículo e o ponto de instalação: para onde você vai.' },
          { t: 11, txt: 'Endereço, responsável e telefone do ponto ficam ali, para você não depender de ninguém.' },
          { t: 21, txt: 'O tipo do serviço diz o que se espera: instalação, manutenção, vistoria, retirada.' },
        ] },
      { dur: 35, tipo: 'fichas', titulo: 'Confira o conjunto antes de instalar', destaqueFichas: true,
        fichas: [
          { b: 'IMEI na tela', cod: '3569 3803 5643 809' },
          { b: 'ICCID na tela', cod: '8955 0312 3456 7890' },
        ],
        alvo: { b: 'O aparelho na sua mão', s: 'tem de bater, dígito por dígito' },
        rodape: 'Não bateu? Pare e fale com a gestão antes de instalar.', alerta: true,
        falas: [
          { t: 0, txt: 'Esta é a parte que mais importa: o conjunto que a gestão montou aparece na ordem.' },
          { t: 10, txt: 'Confira o IMEI e o ICCID da tela contra o aparelho que você levou, dígito por dígito.' },
          { t: 21, txt: 'Se não bater, pare. O que a plataforma rastreia é o IMEI do cadastro — instalar outro é perder o carro de vista.' },
        ] },
      { dur: 25, tipo: 'tela', titulo: 'Onde o conjunto aparece na ordem',
        tela: {
          celular: true,
          topo: { t: 'OS 7 · Instalação', s: 'RSA1T23 · Strada 2024' },
          corpo: { tipo: 'campos', campos: [
            { r: 'Ponto de instalação', v: 'Oficina Centro — Presidente Prudente' },
            { r: 'Rastreador (IMEI)', v: '356938035643809' },
            { r: 'Chip (ICCID)', v: '89550312345678901234' },
          ] },
          destaque: 'campo-1',
          nota: 'Compare com a etiqueta do aparelho antes de instalar.',
          aviso: true,
        },
        rodape: 'Os dois números ficam no detalhe da ordem, abaixo do ponto.',
        falas: [
          { t: 0, txt: 'Descendo na ordem, você encontra o conjunto que a gestão montou para esta placa.' },
          { t: 10, txt: 'O IMEI aparece aqui, e o ICCID logo abaixo — os dois vêm do cadastro.' },
          { t: 18, txt: 'É contra a etiqueta do aparelho na sua mão que eles precisam bater.' },
        ] },
      { dur: 30, tipo: 'passos', titulo: 'Antes de concluir',
        passos: [
          { t: 'Fotos da instalação', s: 'onde o aparelho ficou' },
          { t: 'Check-list do serviço', s: 'o que foi conferido' },
          { t: 'Assinatura do cliente', s: 'na própria tela do celular' },
          { t: 'Concluir a ordem', s: 'libera a ativação e o seu fechamento' },
        ],
        falas: [
          { t: 0, txt: 'Antes de concluir: fotos da instalação, check-list e assinatura do cliente na tela.' },
          { t: 12, txt: 'A empresa pode exigir cada um desses itens — sem eles, o sistema não deixa concluir.' },
          { t: 21, txt: 'Concluída a ordem, ela segue para a ativação, e entra no seu fechamento do período.' },
        ] },
      { dur: 25, tipo: 'aviso', titulo: 'O que você não vê, e é de propósito',
        aviso: { h: 'Clientes, financeiro e estoque não aparecem para você',
          p: 'Não é falta de cadastro nem defeito: o seu acesso mostra ordens, agenda, notificações e a sua conta. Montar o conjunto também não é seu — quem monta é a gestão, e você confere.' },
        falas: [
          { t: 0, txt: 'Se você procurar clientes, faturas ou estoque e não achar, não é defeito.' },
          { t: 10, txt: 'O seu acesso tem quatro telas: ordens, agenda, notificações e a sua conta.' },
          { t: 18, txt: 'E montar o conjunto não é tarefa sua — quem monta é a gestão; você confere.' },
        ] },
    ],
  },

  {
    slug: 'vendedor-na-rua', titulo: 'Vendedor na rua', modulo: 'Funil de Vendas',
    sub: 'Seus leads, do primeiro contato ao fechamento', perfis: ['vendedor'], auto: true,
    resumo: 'Funil, tabela de preços, conversão em cliente e quando a comissão aparece.',
    cenas: [
      { dur: 30, tipo: 'corrente', titulo: 'O funil é o seu dia', acende: true,
        nos: [{ b: 'Novo' }, { b: 'Qualificado' }, { b: 'Proposta' }, { b: 'Negociação' }, { b: 'Ganho', dinheiro: true }],
        rodape: 'Mover o lead de etapa é o que mantém o funil verdadeiro.',
        falas: [
          { t: 0, txt: 'O seu login abre no funil: cada lead é uma conversa em andamento.' },
          { t: 10, txt: 'Mova o lead de etapa conforme ele avança — novo, qualificado, proposta, negociação.' },
          { t: 20, txt: 'Funil desatualizado engana você primeiro: some o que já foi ganho e o que já era perdido.' },
        ] },
      { dur: 25, tipo: 'tela', titulo: 'O funil no seu celular',
        tela: {
          celular: true,
          topo: { t: 'Funil de Vendas', s: '3 leads em andamento', botao: '+ Novo' },
          corpo: { tipo: 'cartoes', cartoes: [
            { t: 'Mercado São João', s: 'novo · R$ 159,80 · 2 veículos' },
            { t: 'Construtora Horizonte', s: 'proposta · R$ 419,40 · 6 veículos' },
            { t: 'Locadora Centro Oeste', s: 'negociação · R$ 838,80 · 12 veículos' },
          ] },
          destaque: 'cartao-1',
          nota: 'Abra o lead para mudar a etapa ou registrar o contato.',
        },
        falas: [
          { t: 0, txt: 'O funil abre assim: um cartão por lead, com a etapa e o valor estimado.' },
          { t: 10, txt: 'O botão Novo, no alto à direita, cadastra o lead que você acabou de conhecer.' },
          { t: 18, txt: 'Abrindo o lead você muda a etapa, registra o contato e agenda o próximo passo.' },
        ] },
      { dur: 25, tipo: 'tela', titulo: 'A tabela de preços, sempre à mão',
        tela: {
          celular: true,
          topo: { t: 'Tabela de Preços', s: 'valores vigentes' },
          corpo: { tipo: 'tabela', colunas: ['Plano', 'Valor'], linhas: [
            ['Rastreamento Básico', 'R$ 79,90'],
            ['Rastreamento Plus', 'R$ 99,90'],
            ['Frota (5+ placas)', 'R$ 69,90'],
          ] },
          destaque: 'linha-2',
          nota: 'Sem botão de editar: aqui você lê, não altera.',
        },
        falas: [
          { t: 0, txt: 'A Tabela de Preços é uma lista simples: plano, valor e periodicidade.' },
          { t: 9, txt: 'Repare que não há botão de editar — aqui você lê, e quem muda preço é a gestão.' },
          { t: 18, txt: 'É o preço vigente, não o do mês passado. Abra antes de falar valor com o cliente.' },
        ] },
      { dur: 25, tipo: 'fichas', titulo: 'O preço não se combina de cabeça',
        fichas: [
          { b: 'Rastreamento Básico', cod: 'R$ 79,90 / mês' },
          { b: 'Rastreamento Plus', cod: 'R$ 99,90 / mês' },
          { b: 'Frota', cod: 'R$ 69,90 por placa' },
        ],
        rodape: 'A Tabela de Preços é só leitura: quem muda valor é a gestão.',
        falas: [
          { t: 0, txt: 'Antes de falar valor, abra a Tabela de Preços: é o preço vigente, não o do mês passado.' },
          { t: 11, txt: 'Você lê, não altera — mudar preço é da gestão, e isso protege você também.' },
          { t: 18, txt: 'Preço combinado por fora não vira contrato, e vira discussão na hora de cobrar.' },
        ] },
      { dur: 30, tipo: 'passos', titulo: 'Do lead ao cliente',
        passos: [
          { t: 'Lead ganho vira cliente', s: 'sem digitar tudo de novo' },
          { t: 'O cliente já nasce seu', s: 'o sistema marca você como vendedor' },
          { t: 'Veículo e plano entram no cadastro', s: 'é o que define a mensalidade' },
        ],
        falas: [
          { t: 0, txt: 'Quando o lead é ganho, ele vira cliente ali mesmo — sem recadastrar nada.' },
          { t: 11, txt: 'O cliente nasce com o seu nome: a venda entra na sua conta automaticamente.' },
          { t: 21, txt: 'Depois entram veículo e plano, que são o que define quanto ele paga por mês.' },
        ] },
      { dur: 35, tipo: 'estado', titulo: 'Quando a comissão aparece',
        antes: 'cliente cadastrado', depois: 'placa ativada',
        resultado: { b: 'Comissão', s: 'entra no seu fechamento' },
        rodape: 'Por isso ela demora: a venda vira dinheiro quando o carro é instalado e ativado.',
        falas: [
          { t: 0, txt: 'A dúvida mais comum: "vendi, e a comissão não apareceu".' },
          { t: 9, txt: 'A comissão nasce na ATIVAÇÃO da placa, não no cadastro do cliente.' },
          { t: 18, txt: 'Ou seja: instalação feita, placa ativada — aí ela entra no seu fechamento.' },
          { t: 27, txt: 'Em Minhas Comissões você acompanha o percentual, a meta e o que já foi pago.' },
        ] },
    ],
  },

  {
    slug: 'financeiro-no-dia-a-dia', titulo: 'Financeiro no dia a dia', modulo: 'Faturas',
    sub: 'Contas a receber da empresa', perfis: ['financeiro'], auto: true,
    resumo: 'Anatomia da fatura, baixa, conciliação — e o cuidado com a régua.',
    cenas: [
      { dur: 30, tipo: 'tela', titulo: 'A lista de faturas',
        tela: {
          menu: ['Faturas', 'Cobranças', 'Régua', 'Despesas', 'Fluxo de Caixa'], menuAtivo: 0,
          topo: { t: 'Faturas', s: 'contas a receber', botao: 'Exportar' },
          corpo: { tipo: 'tabela', colunas: ['Cliente', 'Competência', 'Vencimento', 'Situação'], linhas: [
            ['Transportadora Modelo', 'set/2026', '10/out', 'aberta'],
            ['Oficina do Zé', 'set/2026', '05/out', 'paga'],
            ['Locadora Centro Oeste', 'ago/2026', '10/set', 'vencida'],
          ] },
          destaque: 'coluna-1',
          nota: 'Competência é o mês da mensalidade — não o do vencimento.',
        },
        rodape: 'A mesma fatura tem duas datas, e elas quase nunca são iguais.',
        falas: [
          { t: 0, txt: 'A tela de Faturas é uma lista: cliente, competência, vencimento e situação.' },
          { t: 10, txt: 'Olhe as duas colunas do meio: a fatura de setembro vence em outubro.' },
          { t: 20, txt: 'É por isso que filtrar "faturas de outubro" pode trazer coisa diferente do que você espera.' },
        ] },
      { dur: 35, tipo: 'fichas', titulo: 'Os dois campos que se confundem', destaqueFichas: true,
        fichas: [
          { b: 'Competência', cod: 'setembro — o mês a que se refere' },
          { b: 'Vencimento', cod: '10/out — o dia em que cai' },
        ],
        alvo: { b: 'R$ 99,90', s: 'valor + multa e juros, se atrasar' },
        rodape: 'Confundir os dois já produziu fatura duplicada neste sistema.', alerta: true,
        falas: [
          { t: 0, txt: 'Toda fatura tem competência e vencimento, e eles não são a mesma coisa.' },
          { t: 10, txt: 'Competência é o mês a que a mensalidade se refere. Vencimento é quando ela cai.' },
          { t: 20, txt: 'A fatura de setembro pode vencer em outubro — e confundir os dois já duplicou fatura aqui.' },
          { t: 29, txt: 'Multa e juros vêm dos percentuais configurados na sua empresa.' },
        ] },
      { dur: 35, tipo: 'corrente', titulo: 'Da emissão à baixa', acende: true,
        nos: [{ b: 'Fatura', s: 'no sistema' }, { b: 'Gateway', s: 'emite boleto e PIX' }, { b: 'Cliente paga' }, { b: 'Baixa', s: 'registrada', dinheiro: true }],
        rodape: 'Baixa manual pede o motivo — e o motivo fica no histórico.',
        falas: [
          { t: 0, txt: 'A fatura existe no sistema; quem a transforma em boleto ou PIX é o gateway.' },
          { t: 11, txt: 'Quando o cliente paga, o gateway avisa e a baixa acontece sozinha.' },
          { t: 20, txt: 'Pagamento que chegou por fora — PIX na conta, dinheiro — recebe baixa manual.' },
          { t: 28, txt: 'E aí o sistema pede o motivo. Isso não é burocracia: é o que permite conferir o caixa depois.' },
        ] },
      { dur: 30, tipo: 'aviso', titulo: 'A régua age sozinha', perigo: true,
        aviso: { h: 'Antes de ligar, olhe as faturas em aberto',
          p: 'A régua manda lembrete, aviso e cobrança por WhatsApp e e-mail, sem ninguém apertar nada. Ao ser ligada ela não começa do zero: alcança tudo que já está atrasado, de uma vez.' },
        falas: [
          { t: 0, txt: 'A régua de cobrança é automática: ela fala com o cliente sem ninguém apertar nada.' },
          { t: 10, txt: 'E ao ser ligada, ela não começa do zero — alcança todo o atraso que já existe.' },
          { t: 20, txt: 'Por isso: confira as faturas em aberto antes. Ligar primeiro e conferir depois cobra gente indevidamente.' },
        ] },
      { dur: 20, tipo: 'passos', titulo: 'O resto do mês',
        passos: [
          { t: 'Despesas', s: 'o que a empresa paga' },
          { t: 'Fluxo de caixa', s: 'o que entra e o que sai, por dia' },
          { t: 'Fechamentos', s: 'acerto com vendedor e instalador' },
        ],
        falas: [
          { t: 0, txt: 'Fora o recebimento, o financeiro tem despesas, fluxo de caixa e os fechamentos.' },
          { t: 10, txt: 'Fechamento é o acerto do período com vendedor e instalador — tem tutorial próprio.' },
        ] },
    ],
  },

  {
    slug: 'primeiro-dia', titulo: 'Primeiro dia: plano, cliente e veículo', modulo: 'Clientes',
    sub: 'Cadastro de clientes da empresa', perfis: ['gestao'], auto: true,
    resumo: 'Os três cadastros que abrem o sistema — e por que o plano vem antes.',
    cenas: [
      { dur: 30, tipo: 'corrente', titulo: 'Nesta ordem, e não em outra', acende: true,
        nos: [{ b: 'Plano', s: 'quanto custa', aceso: true }, { b: 'Cliente', s: 'quem paga', aceso: true }, { b: 'Veículo', s: 'o que é rastreado', aceso: true }],
        rodape: 'Quase todo mundo quer cadastrar o cliente primeiro. O plano vem antes.',
        falas: [
          { t: 0, txt: 'Primeiro dia de sistema: três cadastros, nesta ordem.' },
          { t: 8, txt: 'Começa pelo plano, e isso não é óbvio — quase todo mundo quer cadastrar o cliente primeiro.' },
          { t: 19, txt: 'Sem plano, o cliente entra no sistema e não há de onde tirar o valor da mensalidade.' },
        ] },
      { dur: 25, tipo: 'tela', titulo: 'O cadastro do plano',
        tela: {
          menu: ['Dashboard', 'Clientes', 'Veículos', 'Planos', 'Contratos'], menuAtivo: 3,
          topo: { t: 'Planos', s: 'o que a empresa vende', botao: '+ Novo' },
          corpo: { tipo: 'campos', campos: [
            { r: 'Nome do plano', v: 'Rastreamento Plus' },
            { r: 'Valor', v: 'R$ 99,90' },
            { r: 'Periodicidade', v: 'mensal' },
          ] },
          destaque: 'campo-2',
          nota: 'A periodicidade decide de quanto em quanto tempo a fatura nasce.',
        },
        falas: [
          { t: 0, txt: 'O formulário do plano é curto: nome, valor e periodicidade.' },
          { t: 9, txt: 'A periodicidade decide de quanto em quanto tempo a fatura daquele contrato nasce.' },
          { t: 18, txt: 'Escolher mensal onde era anual gera doze cobranças no lugar de uma.' },
        ] },
      { dur: 35, tipo: 'fichas', titulo: 'O cliente, e o campo que mais custa caro', destaqueFichas: true,
        fichas: [
          { b: 'Nome e contato', cod: 'telefone e WhatsApp' },
          { b: 'CPF ou CNPJ', cod: 'vai no boleto, registrado no banco' },
        ],
        alvo: { b: 'Endereço', s: 'usado em contrato e nota' },
        rodape: 'Documento errado é cobrança emitida contra a pessoa errada.', alerta: true,
        falas: [
          { t: 0, txt: 'O cliente pede nome, contato e documento. O documento merece atenção.' },
          { t: 10, txt: 'É ele que vai no boleto, registrado no banco — e boleto registrado não se apaga pedindo desculpa.' },
          { t: 22, txt: 'Cliente cadastrado, repare: ele ainda não está sendo cobrado. Isso está certo.' },
        ] },
      { dur: 25, tipo: 'fichas', titulo: 'O veículo pertence ao cliente',
        fichas: [{ b: 'Placa', cod: 'RSA1T23' }, { b: 'Marca e modelo', cod: 'Fiat Strada 2024' }],
        alvo: { b: 'Cliente', s: 'de quem é o carro' },
        rodape: 'O rastreador ainda não entrou na conversa: ele é estoque.',
        falas: [
          { t: 0, txt: 'O veículo traz placa, marca, modelo — e a quem ele pertence.' },
          { t: 9, txt: 'Se o plano é por veículo, é aqui que ele entra.' },
          { t: 16, txt: 'Com plano, cliente e veículo, a base está feita. E nada foi cobrado ainda.' },
        ] },
    ],
  },

  {
    slug: 'estoque-rastreador-chip', titulo: 'Estoque: rastreador e chip', modulo: 'Rastreadores',
    sub: 'Aparelhos da empresa, com ou sem dono', perfis: ['gestao'], auto: true,
    resumo: 'IMEI, ICCID e comodato — o que significa cada um e por que erram.',
    cenas: [
      { dur: 25, tipo: 'fichas', titulo: 'Estoque existe antes de ter dono',
        fichas: [{ b: 'Rastreador', cod: 'aparelho no estoque' }, { b: 'Chip', cod: 'dá internet ao aparelho' }],
        alvo: { b: 'Sem veículo ainda', s: 'como peça na prateleira' },
        falas: [
          { t: 0, txt: 'Rastreador e chip são estoque: existem no sistema antes de ter dono.' },
          { t: 10, txt: 'Sem o chip, o aparelho não fala com ninguém — é ele que dá internet ao rastreador.' },
        ] },
      { dur: 40, tipo: 'fichas', titulo: 'Os dois números que não podem errar', destaqueFichas: true,
        fichas: [
          { b: 'IMEI', cod: '3569 3803 5643 809' },
          { b: 'ICCID', cod: '8955 0312 3456 7890' },
        ],
        alvo: { b: 'Confira digitando', s: 'não copie de planilha antiga' },
        rodape: 'IMEI trocado = aparelho reportando e ninguém sabe de quem é o carro.', alerta: true,
        falas: [
          { t: 0, txt: 'O campo que mais importa é o IMEI: é por ele que a plataforma reconhece o aparelho.' },
          { t: 11, txt: 'IMEI trocado no cadastro significa aparelho reportando posição e ninguém sabendo de quem é o carro.' },
          { t: 24, txt: 'O ICCID é o número impresso no cartão do chip. Confira os dois com calma — eles são longos de propósito.' },
        ] },
      { dur: 25, tipo: 'aviso', titulo: 'Comodato',
        aviso: { h: 'O aparelho continua sendo da empresa',
          p: 'Marcado como comodato, o rastreador fica emprestado ao cliente enquanto durar o contrato. Na retirada, ele volta para o estoque — e é por isso que a retirada também é uma ordem de serviço.' },
        falas: [
          { t: 0, txt: 'Comodato quer dizer que o aparelho continua sendo da empresa, emprestado ao cliente.' },
          { t: 11, txt: 'Na retirada ele volta ao estoque — por isso a retirada também é uma ordem de serviço.' },
        ] },
    ],
  },

  {
    slug: 'os-e-montagem', titulo: 'Ordem de serviço e montagem', modulo: 'Ordens de Serviço',
    sub: 'Trabalho de campo: instalação, manutenção, retirada', perfis: ['gestao'], auto: true,
    resumo: 'Abrir a OS, escolher ponto e instalador, e montar o conjunto que o técnico confere.',
    cenas: [
      { dur: 35, tipo: 'passos', titulo: 'Abrindo a ordem',
        passos: [
          { t: 'Tipo do serviço', s: 'instalação, manutenção, retirada, vistoria' },
          { t: 'Cliente e veículo', s: 'de quem é o carro' },
          { t: 'Instalador responsável', s: 'decide o que aparece no celular dele' },
          { t: 'Ponto de instalação', s: 'onde o serviço será feito' },
        ],
        falas: [
          { t: 0, txt: 'A ordem de serviço é o trabalho que alguém vai fazer em campo.' },
          { t: 9, txt: 'O instalador que você escolher aqui é quem vê essa ordem no celular — ele vê as dele, e só.' },
          { t: 21, txt: 'O ponto de instalação é onde o serviço acontece: a oficina, o parceiro.' },
          { t: 28, txt: 'O cadastro do ponto guarda quanto a empresa paga por instalação, e por isso fica fechado ao técnico.' },
        ] },
      { dur: 25, tipo: 'tela', titulo: 'A tela Montar Veículo',
        tela: {
          menu: ['Ordens de Serviço', 'Montar Veículo', 'Rastreadores', 'Chips', 'Pontos Instalação'], menuAtivo: 1,
          topo: { t: 'Montar Veículo', s: 'conjunto rastreador + chip + placa', botao: '+ Montar' },
          corpo: { tipo: 'campos', campos: [
            { r: 'Veículo', v: 'RSA1T23 — Fiat Strada' },
            { r: 'Rastreador', v: 'GT06N · IMEI 356938035643809' },
            { r: 'Chip', v: 'Vivo · ICCID 89550312345678901234' },
            { r: 'Ordem de serviço', v: 'OS 7 — instalação' },
          ] },
          destaque: 'campo-3',
          nota: 'Ligue a montagem à OS: é assim que ela aparece para o técnico.',
        },
        rodape: 'Esta tela é da gestão — o instalador recebe 403 nela.',
        falas: [
          { t: 0, txt: 'A tela Montar Veículo pede quatro coisas: veículo, rastreador, chip e a ordem de serviço.' },
          { t: 11, txt: 'É o campo da ordem que faz o conjunto aparecer no celular do técnico.' },
          { t: 18, txt: 'E esta tela é da gestão: no acesso do instalador ela nem aparece no menu.' },
        ] },
      { dur: 35, tipo: 'juncao', titulo: 'Montar Veículo: o conjunto',
        partes: [{ b: 'Rastreador', cod: 'IMEI' }, { b: 'Chip', cod: 'ICCID' }, { b: 'Veículo', cod: 'RSA1T23' }],
        rodape: 'Diga isto à sua equipe: quem monta é a GESTÃO, nesta tela.',
        falas: [
          { t: 0, txt: 'A montagem é o coração da operação: rastreador, chip e placa viram um conjunto só.' },
          { t: 11, txt: 'E aqui vale dizer com todas as letras para a sua equipe: quem monta é a gestão, nesta tela.' },
          { t: 23, txt: 'O técnico não monta. Ele recebe pronto e confere — quem monta não confere o próprio trabalho.' },
        ] },
      { dur: 30, tipo: 'corrente', titulo: 'O que acontece depois', acende: true,
        nos: [{ b: 'OS concluída', aceso: true }, { b: 'Ativação', aceso: true }, { b: 'Cobrança', dinheiro: true }, { b: 'Comissão', dinheiro: true }],
        rodape: 'A conclusão em campo é o que destrava o resto da corrente.',
        falas: [
          { t: 0, txt: 'Concluída a ordem em campo, o caminho segue para a ativação da placa.' },
          { t: 10, txt: 'É a ativação que gera cobrança — e que faz nascer a comissão do vendedor.' },
          { t: 20, txt: 'Enquanto a ordem ficar aberta, nada disso acontece. Ela é o gargalo, e é onde olhar.' },
        ] },
    ],
  },

  {
    slug: 'ativacao-e-faturamento', titulo: 'Ativação e faturamento', modulo: 'Faturas',
    sub: 'O que transforma uma placa em receita', perfis: ['gestao'], auto: true,
    resumo: 'Por que placa cadastrada não é placa cobrada — e o que a ativação dispara.',
    cenas: [
      { dur: 35, tipo: 'estado', titulo: 'Placa cadastrada não é placa cobrada',
        antes: 'cadastrada · não fatura', depois: 'ativada · entra no mês',
        resultado: { b: 'Fatura', s: 'R$ 99,90 · competência setembro' },
        rodape: 'A ativação é o interruptor entre cadastro e dinheiro.',
        falas: [
          { t: 0, txt: 'Esta placa tem cliente, tem aparelho montado, e não está sendo cobrada.' },
          { t: 10, txt: 'Quem faz a diferença é a ativação: a partir dela a placa entra no faturamento do mês.' },
          { t: 21, txt: 'E entra também na receita da empresa, nos indicadores e na comissão do vendedor.' },
        ] },
      { dur: 30, tipo: 'fichas', titulo: 'A fatura que nasce', destaqueFichas: true,
        fichas: [{ b: 'Competência', cod: 'o mês a que se refere' }, { b: 'Vencimento', cod: 'o dia em que cai' }],
        alvo: { b: 'Situação', s: 'aberta, paga, vencida, cancelada' },
        rodape: 'Fatura recorrente nasce sozinha a cada período, pelo contrato.',
        falas: [
          { t: 0, txt: 'A fatura nasce com competência, vencimento e situação.' },
          { t: 9, txt: 'Recorrente quer dizer que ela se repete sozinha a cada período, a partir do contrato.' },
          { t: 19, txt: 'Ninguém precisa abrir tela nenhuma para a mensalidade do mês seguinte existir.' },
        ] },
      { dur: 25, tipo: 'aviso', titulo: 'Emitir é diferente de faturar',
        aviso: { h: 'A fatura é interna; a cobrança sai para o cliente',
          p: 'Faturar cria o registro no sistema. Emitir manda ao gateway, que gera boleto ou PIX e avisa o cliente. Enquanto estiver aprendendo, olhe a tela e não emita — emissão cria cobrança de verdade.' },
        falas: [
          { t: 0, txt: 'Faturar e emitir não são a mesma coisa: a fatura é interna, a cobrança sai para o cliente.' },
          { t: 12, txt: 'Enquanto estiver aprendendo, olhe a tela e não emita. Emissão cria cobrança de verdade.' },
        ] },
    ],
  },

  {
    slug: 'cobranca-e-regua', titulo: 'Cobrança e régua', modulo: 'Cobranças',
    sub: 'Emitir, acompanhar e dar baixa nas cobranças do gateway', perfis: ['gestao'], auto: true,
    resumo: 'Gateway, baixa, segunda via — e o que a régua faz sozinha.',
    cenas: [
      { dur: 30, tipo: 'corrente', titulo: 'Quem faz o quê', acende: true,
        nos: [{ b: 'RASTOR', s: 'gera a fatura', aceso: true }, { b: 'Gateway', s: 'emite boleto e PIX', aceso: true }, { b: 'Cliente', s: 'paga' }, { b: 'Baixa', s: 'volta ao sistema', dinheiro: true }],
        rodape: 'Sem gateway configurado, a fatura existe aqui e não existe para o cliente.',
        falas: [
          { t: 0, txt: 'Cobrança é a parte que fala com dinheiro de verdade: tudo aqui sai do painel e chega ao cliente.' },
          { t: 11, txt: 'Gateway é a empresa que emite o boleto e o PIX e avisa quando o pagamento entra.' },
          { t: 21, txt: 'Cada empresa configura o seu. Sem gateway, a fatura existe aqui e não existe para o cliente.' },
        ] },
      { dur: 30, tipo: 'tela', titulo: 'A tela de Cobranças',
        tela: {
          menu: ['Faturas', 'Cobranças', 'Régua', 'Nota Fiscal', 'Fluxo de Caixa'], menuAtivo: 1,
          topo: { t: 'Cobranças', s: 'emitir, acompanhar e dar baixa', botao: 'Emitir' },
          corpo: { tipo: 'tabela', colunas: ['Cliente', 'Documento', 'Venc.', 'Situação'], linhas: [
            ['Transportadora Modelo', 'boleto + PIX', '10/out', 'aguardando'],
            ['Oficina do Zé', 'PIX', '05/out', 'pago'],
            ['Locadora Centro Oeste', '—', '10/set', 'não emitida'],
          ] },
          destaque: 'botao',
          nota: 'Emitir cria cobrança de verdade e avisa o cliente.',
          aviso: true,
        },
        rodape: 'Emitir é o botão que sai do sistema e chega ao cliente.',
        falas: [
          { t: 0, txt: 'Na tela de Cobranças, cada linha é uma fatura e o documento que o cliente recebeu.' },
          { t: 10, txt: 'O botão Emitir, no alto, é o que manda a cobrança ao gateway e avisa o cliente.' },
          { t: 20, txt: 'Enquanto estiver aprendendo, olhe a lista e não emita: isso cria cobrança de verdade.' },
        ] },
      { dur: 30, tipo: 'fichas', titulo: 'Baixa e segunda via',
        fichas: [
          { b: 'Baixa automática', cod: 'o gateway avisou o pagamento' },
          { b: 'Baixa manual', cod: 'PIX na conta, dinheiro — pede o motivo' },
        ],
        alvo: { b: 'Segunda via', s: 'mesma dívida, novo documento' },
        rodape: 'Segunda via não cobra duas vezes — é a dúvida número um de quem começa.',
        falas: [
          { t: 0, txt: 'Baixa é registrar que a fatura foi paga: automática quando o gateway avisa.' },
          { t: 10, txt: 'Manual quando o pagamento chegou por fora — e aí o sistema pede o motivo, que fica no histórico.' },
          { t: 21, txt: 'Segunda via gera um documento novo para a MESMA dívida. Não cobra duas vezes.' },
        ] },
      { dur: 35, tipo: 'aviso', titulo: 'A régua de cobrança', perigo: true,
        aviso: { h: 'Ela age sozinha, e alcança todo o atraso de uma vez',
          p: 'Lembrete antes do vencimento, aviso no dia, cobrança depois, e bloqueio se a empresa decidir assim — por WhatsApp e e-mail, sem ninguém apertar nada. Ao ligar, ela não começa do zero: alcança tudo que já está atrasado.' },
        rodape: 'Confira as faturas em aberto ANTES de ligar.',
        falas: [
          { t: 0, txt: 'A régua é a cobrança automática: lembrete, aviso, cobrança e bloqueio, conforme a empresa configurar.' },
          { t: 13, txt: 'Preste atenção nesta frase: ela age sozinha e fala com o cliente por WhatsApp e e-mail.' },
          { t: 24, txt: 'E ao ser ligada, alcança tudo que já está atrasado. Por isso: confira as faturas em aberto antes.' },
        ] },
    ],
  },

  {
    slug: 'telas-de-cadastro', titulo: 'As telas de cadastro são todas iguais', modulo: 'Operadoras',
    sub: 'Um exemplo de cadastro simples', perfis: ['gestao'], auto: false,
    resumo: 'Aprendendo uma, você aprendeu doze: o padrão de todas as telas de apoio.',
    cenas: [
      { dur: 30, tipo: 'tela', titulo: 'Uma tela de cadastro por dentro',
        tela: {
          menu: ['Operadoras', 'APN', 'Pacotes MB', 'Tecnologias', 'Modelos', 'Fornecedores'], menuAtivo: 0,
          topo: { t: 'Operadoras', s: 'cadastro de apoio', botao: '+ Novo' },
          corpo: { tipo: 'tabela', colunas: ['Nome', 'Tipo', 'Situação'], linhas: [
            ['Vivo', 'operadora', 'ativo'],
            ['Claro', 'operadora', 'ativo'],
            ['Arqia', 'MVNO', 'ativo'],
          ] },
          destaque: 'botao',
          nota: 'Busca em cima, Novo à direita, clique na linha para editar.',
        },
        rodape: 'Troque o nome do menu e a tela é a mesma, em doze lugares.',
        falas: [
          { t: 0, txt: 'Esta é a cara de todas elas: lista no meio, busca em cima, botão Novo à direita.' },
          { t: 11, txt: 'Clicar numa linha abre a mesma janela do Novo, já preenchida para editar.' },
          { t: 21, txt: 'Troque o nome no menu — APN, pacotes, tecnologias — e a tela é essa de novo.' },
        ] },
      { dur: 45, tipo: 'passos', titulo: 'O mesmo padrão, doze vezes',
        passos: [
          { t: 'Busca no topo', s: 'por qualquer parte do texto' },
          { t: 'Botão Novo à direita', s: 'abre o formulário' },
          { t: 'Clique na linha para editar', s: 'a mesma janela, preenchida' },
          { t: 'Exportar', s: 'sai o que os filtros estão mostrando' },
        ],
        falas: [
          { t: 0, txt: 'APN, operadoras, pacotes de MB, tecnologias, modelos, fornecedores, instaladores...' },
          { t: 10, txt: 'São telas diferentes com o mesmo formato: busca no topo, Novo à direita, clicar para editar.' },
          { t: 23, txt: 'Aprendendo uma, você aprendeu as doze. Muda o que cada formulário pergunta.' },
          { t: 34, txt: 'No celular, a lista vira cartão: mesmo dado, outra forma.' },
        ] },
      { dur: 45, tipo: 'corrente', titulo: 'Onde elas entram',
        nos: [{ b: 'Operadora', s: 'Vivo, Claro...' }, { b: 'APN', s: 'como o chip conecta' }, { b: 'Pacote MB', s: 'quanto de dados' }, { b: 'Chip', s: 'usa os três', aceso: true }],
        rodape: 'Cadastro de apoio existe para não digitar a mesma coisa toda vez.',
        falas: [
          { t: 0, txt: 'Essas telas guardam o que se repete: a operadora do chip, a APN, o pacote de dados.' },
          { t: 12, txt: 'Cadastrando uma vez, elas viram opção na hora de cadastrar o chip e o rastreador.' },
          { t: 24, txt: 'É o que evita a mesma informação escrita de três jeitos diferentes por três pessoas.' },
          { t: 34, txt: 'Comece pelo que você já usa hoje; o resto entra quando precisar.' },
        ] },
    ],
  },

  {
    slug: 'buscar-filtrar-exportar', titulo: 'Buscar, filtrar e exportar', modulo: 'Clientes',
    sub: 'Vale para qualquer lista do sistema', perfis: ['todos'], auto: false,
    resumo: 'Os três controles que se repetem em todas as listagens.',
    cenas: [
      { dur: 30, tipo: 'tela', titulo: 'Os três controles, na tela',
        tela: {
          menu: ['Clientes', 'Veículos', 'Rastreadores', 'Faturas'], menuAtivo: 0,
          topo: { t: 'Clientes', s: '2 de 2 · filtro: ativos', botao: 'Exportar' },
          corpo: { tipo: 'tabela', colunas: ['Nome', 'Documento', 'Cidade', 'Situação'], linhas: [
            ['Transportadora Modelo', '12.345.678/0001-97', 'Pres. Prudente', 'ativo'],
            ['Oficina do Zé', '19.131.243/0001-97', 'Pres. Prudente', 'ativo'],
          ] },
          destaque: 'botao',
          nota: 'Exportar leva o que o filtro está mostrando — não a base inteira.',
        },
        rodape: 'Repare no "2 de 2": é o filtro dizendo quanto ficou de fora.',
        falas: [
          { t: 0, txt: 'Toda listagem tem busca no alto, filtros ao lado e o botão de exportar.' },
          { t: 10, txt: 'O subtítulo diz quantos registros o filtro está mostrando do total.' },
          { t: 19, txt: 'E a exportação segue o filtro: planilha curta quase sempre é filtro, não base pequena.' },
        ] },
      { dur: 45, tipo: 'passos', titulo: 'Três controles, todas as telas',
        passos: [
          { t: 'Buscar', s: 'qualquer parte do nome, documento ou placa' },
          { t: 'Filtrar por situação', s: 'ativo, inativo, vencido, concluído...' },
          { t: 'Exportar', s: 'planilha com o que está sendo mostrado' },
        ],
        falas: [
          { t: 0, txt: 'Toda lista do sistema tem os mesmos três controles.' },
          { t: 8, txt: 'A busca aceita qualquer parte do texto: pedaço do nome, do documento, da placa.' },
          { t: 19, txt: 'Os filtros de situação encurtam a lista ao que interessa naquele momento.' },
          { t: 30, txt: 'E exportar gera planilha do que está na tela — com os filtros aplicados, não a base inteira.' },
        ] },
      { dur: 45, tipo: 'aviso', titulo: 'Duas armadilhas de lista',
        aviso: { h: '"Nenhum registro" nem sempre quer dizer vazio',
          p: 'Pode ser filtro ligado de uma consulta anterior, ou algo que o seu perfil não tem permissão de ver. Antes de concluir que a empresa não tem o dado: limpe os filtros. E lembre que a exportação respeita o filtro — planilha curta costuma ser filtro, não base pequena.' },
        falas: [
          { t: 0, txt: 'Se uma lista aparece vazia, desconfie do filtro antes de desconfiar do cadastro.' },
          { t: 11, txt: 'Filtro ligado de uma busca anterior é a causa mais comum de "sumiu tudo".' },
          { t: 22, txt: 'A exportação segue a mesma regra: ela leva o que o filtro está mostrando.' },
          { t: 33, txt: 'Planilha menor do que o esperado quase sempre é filtro, e não base pequena.' },
        ] },
    ],
  },

  {
    slug: 'falar-com-o-cliente', titulo: 'Falar com o cliente', modulo: 'WhatsApp',
    sub: 'Mensagens, disparo em massa e pesquisa', perfis: ['gestao'], auto: false,
    resumo: 'Os canais do sistema e o cuidado de cada um.',
    cenas: [
      { dur: 40, tipo: 'corrente', titulo: 'Quatro canais, propósitos diferentes',
        nos: [{ b: 'WhatsApp', s: 'conversa', aceso: true }, { b: 'Disparo', s: 'muitos de uma vez', perigo: true }, { b: 'SMS', s: 'sem WhatsApp' }, { b: 'NPS', s: 'pesquisa pós-instalação' }],
        rodape: 'Cada canal deixa histórico no cadastro do cliente.',
        falas: [
          { t: 0, txt: 'O sistema fala com o cliente por quatro caminhos, e cada um tem o seu propósito.' },
          { t: 11, txt: 'WhatsApp é conversa, um a um, com histórico guardado no cadastro.' },
          { t: 21, txt: 'SMS serve quem não tem WhatsApp. E o NPS é a pesquisa que sai depois da instalação.' },
          { t: 32, txt: 'Tudo que sai fica registrado — é assim que se descobre o que foi dito e quando.' },
        ] },
      { dur: 40, tipo: 'aviso', titulo: 'Disparo em massa', perigo: true,
        aviso: { h: 'Confira o filtro antes, sempre',
          p: 'O disparo alcança de uma vez todo mundo que o filtro selecionou. Mensagem enviada não volta, e mensagem errada em massa custa a confiança da base inteira — este sistema já viu uma empresa precisar avisar os clientes de que a própria cobrança dela não era golpe.' },
        falas: [
          { t: 0, txt: 'O disparo em massa é o recurso mais perigoso desta parte do sistema.' },
          { t: 10, txt: 'Ele alcança de uma vez todo mundo que o filtro selecionou.' },
          { t: 19, txt: 'Confira o filtro, confira o texto, e mande para você primeiro se houver dúvida.' },
          { t: 30, txt: 'Mensagem enviada não volta — e mensagem errada em massa custa a confiança da base inteira.' },
        ] },
    ],
  },

  {
    slug: 'contrato-e-assinatura', titulo: 'Contrato e assinatura digital', modulo: 'Contratos',
    sub: 'Modelos, geração e assinatura pelo link', perfis: ['gestao'], auto: false,
    resumo: 'Do modelo ao contrato assinado, sem papel.',
    cenas: [
      { dur: 45, tipo: 'corrente', titulo: 'Do modelo à assinatura', acende: true,
        nos: [{ b: 'Modelo', s: 'escrito uma vez', aceso: true }, { b: 'Contrato', s: 'do cliente', aceso: true }, { b: 'Link', s: 'enviado a ele', aceso: true }, { b: 'Assinado', s: 'com comprovação', dinheiro: true }],
        rodape: 'O modelo preenche sozinho nome, documento, veículo e valor.',
        falas: [
          { t: 0, txt: 'O contrato nasce de um modelo, escrito uma vez e reaproveitado.' },
          { t: 10, txt: 'O sistema preenche sozinho nome, documento, veículo e valor a partir do cadastro.' },
          { t: 22, txt: 'Gerado o contrato, sai um link: o cliente abre, lê e assina na própria tela.' },
          { t: 33, txt: 'Fica guardada a prova de quem assinou e quando — é o que vale numa discussão depois.' },
        ] },
      { dur: 45, tipo: 'aviso', titulo: 'O que o modelo não deve ter',
        aviso: { h: 'Valor escrito à mão dentro do texto',
          p: 'Se o preço estiver digitado no corpo do modelo, ele não acompanha reajuste nem plano diferente, e o contrato passa a dizer uma coisa enquanto a fatura diz outra. Use os campos que o sistema preenche: eles sempre refletem o cadastro do momento.' },
        falas: [
          { t: 0, txt: 'Um cuidado ao escrever o modelo: não digite o valor dentro do texto.' },
          { t: 11, txt: 'Valor escrito à mão não acompanha reajuste, nem muda quando o plano muda.' },
          { t: 22, txt: 'E aí o contrato diz uma coisa enquanto a fatura diz outra — discussão garantida.' },
          { t: 33, txt: 'Use os campos que o sistema preenche: eles refletem o cadastro no momento da geração.' },
        ] },
    ],
  },

  {
    slug: 'reajuste-anual', titulo: 'Reajuste anual pelo IPCA', modulo: 'Reajustes',
    sub: 'Correção dos contratos por índice', perfis: ['gestao'], auto: false,
    resumo: 'O que muda, para quem, e a partir de quando.',
    cenas: [
      { dur: 40, tipo: 'estado', titulo: 'O que o reajuste faz',
        antes: 'R$ 99,90 · valor atual', depois: 'R$ 104,60 · após o índice',
        resultado: { b: 'Vale daqui para frente', s: 'faturas seguintes' },
        rodape: 'Reajuste não é retroativo: não mexe em fatura já emitida.',
        falas: [
          { t: 0, txt: 'Reajuste é a correção do valor do contrato por um índice, na data de aniversário.' },
          { t: 11, txt: 'O índice vem do IBGE e o sistema busca sozinho — você não digita percentual.' },
          { t: 22, txt: 'E ele vale daqui para frente: não é retroativo, não mexe em fatura já emitida.' },
          { t: 32, txt: 'Quem já pagou continua tendo pago o valor antigo. Muda a mensalidade seguinte.' },
        ] },
      { dur: 40, tipo: 'passos', titulo: 'Antes de aplicar',
        passos: [
          { t: 'Veja a lista de quem será reajustado', s: 'confira contrato por contrato' },
          { t: 'Confira o índice do período', s: 'e a data de aniversário de cada um' },
          { t: 'Aplique', s: 'e avise o cliente antes da próxima fatura' },
        ],
        falas: [
          { t: 0, txt: 'Antes de aplicar, olhe a lista: o sistema mostra quem entra no reajuste e com qual valor.' },
          { t: 12, txt: 'Confira a data de aniversário de cada contrato — não é todo mundo no mesmo mês.' },
          { t: 24, txt: 'Aplicado, avise o cliente antes que a fatura nova chegue. Aumento sem aviso vira cancelamento.' },
        ] },
    ],
  },

  {
    slug: 'fechamento-de-comissao', titulo: 'Fechamento de comissão', modulo: 'Fechamentos',
    sub: 'Acerto do período com vendedores e instaladores', perfis: ['gestao'], auto: false,
    resumo: 'Como fechar o período — e o erro que já pagou duas vezes.',
    cenas: [
      { dur: 40, tipo: 'corrente', titulo: 'O que entra no fechamento', acende: true,
        nos: [{ b: 'Ativações', s: 'do período', aceso: true }, { b: 'Ordens concluídas', s: 'do instalador', aceso: true }, { b: 'Soma', s: 'a receber', aceso: true }, { b: 'Pagamento', s: 'registrado', dinheiro: true }],
        rodape: 'O período fechado guarda o que foi pago, e a quem.',
        falas: [
          { t: 0, txt: 'Fechamento é o acerto do período com quem vendeu e com quem instalou.' },
          { t: 10, txt: 'Ele soma as ativações do vendedor e as ordens concluídas do instalador.' },
          { t: 21, txt: 'Você confere, registra o pagamento, e fica guardado o que foi pago e a quem.' },
          { t: 31, txt: 'É o que permite responder, meses depois, "isso já foi pago?" sem depender de memória.' },
        ] },
      { dur: 50, tipo: 'aviso', titulo: 'Existem DUAS portas para pagar comissão', perigo: true,
        aviso: { h: 'Escolha uma e use sempre a mesma',
          p: 'O Fechamento registra o pagamento de um jeito; o botão de pagar dentro da tela de Comissões registra de outro. Eles não conversam entre si: pagar nos dois lugares paga duas vezes o mesmo trabalho — e isso já aconteceu neste sistema, com dinheiro real.' },
        rodape: 'Combine com a equipe qual das duas é a oficial da sua empresa.',
        falas: [
          { t: 0, txt: 'E aqui vai o aviso que já custou dinheiro de verdade neste sistema.' },
          { t: 9, txt: 'Existem duas portas para pagar comissão: o Fechamento e o botão na tela de Comissões.' },
          { t: 21, txt: 'As duas registram pagamento, e elas não conversam entre si.' },
          { t: 30, txt: 'Pagar nos dois lugares paga duas vezes o mesmo trabalho.' },
          { t: 39, txt: 'Combine com a sua equipe qual é a porta oficial — e use só ela, sempre.' },
        ] },
    ],
  },
];
