/**
 * Os icones de CAMPO: o fone ao lado do telefone, o alfinete ao lado da cidade.
 *
 * Nasceram em 07/10/2026 do pedido do dono sobre a tela de Indicadores —
 * "coloca icone de telefone" — e ficam num arquivo so porque o mesmo telefone
 * aparece em tres lugares da mesma tela (o cartao, o cabecalho da secao do
 * formulario e a ficha que o botao Ver abre). Tres desenhos soltos divergiriam
 * no primeiro ajuste.
 *
 * ─── Por que desenho, e nao emoji ─────────────────────────────────────
 *
 * Porque emoji NAO ACEITA COR. O painel ja tinha sido mordido por isso: o 📞
 * sai vermelho e o 💳 amarelo dentro de um cabecalho cinza, cada um puxando o
 * olho para um lado enquanto o texto ao lado e cinza — e nao ha CSS que
 * conserte, `color` nao atinge a tinta do glifo. Pior, o desenho do emoji vem
 * da fonte do SISTEMA: muda de forma entre Windows, Android e iPhone, e glifo
 * que a fonte nao tem vira o retangulo vazio (foi o caso do 🛻 em 82 veiculos,
 * no Windows 10).
 *
 * Com `currentColor` o icone herda a cor de onde esta — cinza no cabecalho da
 * secao, terciario ao lado do telefone no cartao — e vale nos dois temas sem
 * nenhuma regra a mais.
 *
 * A linguagem visual e a MESMA do menu lateral (`Sidebar.jsx`): contorno de
 * peso 2, pontas arredondadas, caixa de 24. Sem isso o painel teria dois
 * conjuntos de icones com sotaques diferentes na mesma tela.
 */

/* `tamanho` em vez de width/height soltos: o cartao pede 14, o cabecalho da
 * secao pede 15 e a ficha pede 16, e e o unico numero que muda entre eles. */
const base = (tamanho) => ({
  width: tamanho, height: tamanho, viewBox: '0 0 24 24', fill: 'none',
  stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round',
  /* `aria-hidden` por padrao: o icone esta sempre ao lado de um texto que ja
   * diz a mesma coisa (o rotulo do campo, ou o `title` de quem o posiciona).
   * Anunciado duas vezes, o leitor de tela fica repetitivo. */
  'aria-hidden': 'true',
})

/** Fone no gancho — telefone de contato. */
export const IconeTelefone = ({ tamanho = 14 }) => (
  <svg {...base(tamanho)}>
    <path d="M21 16.9v2.6a2 2 0 0 1-2.2 2 19.5 19.5 0 0 1-8.5-3 19.2 19.2 0 0 1-5.9-5.9 19.5 19.5 0 0 1-3-8.6A2 2 0 0 1 3.4 2H6a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L7.1 9.8a16 16 0 0 0 6 6l1.2-1.1a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.8 2z" />
  </svg>
)

/** Envelope — e-mail. */
export const IconeEmail = ({ tamanho = 14 }) => (
  <svg {...base(tamanho)}>
    <rect x="2.5" y="5" width="19" height="14" rx="2" />
    <path d="M3 6.5l9 6 9-6" />
  </svg>
)

/** Alfinete no mapa — cidade, endereco. */
export const IconeLocal = ({ tamanho = 14 }) => (
  <svg {...base(tamanho)}>
    <path d="M12 21.5s7-6.4 7-11a7 7 0 1 0-14 0c0 4.6 7 11 7 11z" />
    <circle cx="12" cy="10.2" r="2.6" />
  </svg>
)

/** Cracha com a foto e duas linhas — CPF/CNPJ. */
export const IconeDocumento = ({ tamanho = 14 }) => (
  <svg {...base(tamanho)}>
    <rect x="2.5" y="4.5" width="19" height="15" rx="2" />
    <circle cx="8" cy="10.5" r="2" />
    <path d="M4.8 16.2a3.4 3.4 0 0 1 6.4 0" />
    <path d="M14.5 9.5h4.5M14.5 13.5h4.5" />
  </svg>
)

/**
 * Chave — a chave PIX.
 *
 * Chave de porta, e nao o simbolo do PIX: o losango do PIX nao se le a 14px
 * (vira um quadrado torto) e, desenhado em contorno, fica igual ao alfinete.
 * A palavra "chave" esta no rotulo do campo, e o desenho a confirma.
 */
export const IconeChave = ({ tamanho = 14 }) => (
  <svg {...base(tamanho)}>
    <circle cx="7.5" cy="16.5" r="3.5" />
    <path d="M10 14l8.5-8.5" />
    <path d="M16 8l2.5 2.5M19 5l2 2" />
  </svg>
)

/** Cedula — valor combinado, recompensa. */
export const IconeDinheiro = ({ tamanho = 14 }) => (
  <svg {...base(tamanho)}>
    <rect x="2.5" y="6" width="19" height="12" rx="2" />
    <circle cx="12" cy="12" r="2.6" />
    <path d="M6 12h.01M18 12h.01" />
  </svg>
)

/** Folha com dobra — observacao. */
export const IconeNota = ({ tamanho = 14 }) => (
  <svg {...base(tamanho)}>
    <path d="M14 2.5H6.5a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V8z" />
    <path d="M14 2.5V8h5.5" />
    <path d="M8.5 13h7M8.5 17h4.5" />
  </svg>
)

/**
 * Olho — o botao de VER a ficha.
 *
 * Desenho, e nao o emoji 👁️, por um motivo medido no dia anterior nos Pontos
 * de Instalacao: a tinta do 👁️ a 16px da 18x13, contra os 18x19 do ✏️ e do 🗑️
 * que ficam ao lado — dois tercos da altura dos vizinhos, e o botao do meio
 * parecia menor que os outros dois. O contorno aqui ocupa a caixa inteira, e
 * `currentColor` o deixa branco sobre o azul do botao sem nenhuma regra extra.
 */
export const IconeOlho = ({ tamanho = 17 }) => (
  <svg {...base(tamanho)}>
    <path d="M1.8 12S5.5 5.2 12 5.2 22.2 12 22.2 12 18.5 18.8 12 18.8 1.8 12 1.8 12z" />
    <circle cx="12" cy="12" r="3.1" />
  </svg>
)

/**
 * CAMADAS EMPILHADAS — o PLANO DA PLATAFORMA.
 *
 * E o mesmo desenho do item "Planos" no menu lateral (`Sidebar.jsx`, caso
 * `planos-plataforma`), de proposito: em 09/10/2026 o dono pediu que o botao
 * que abre a ficha do plano deixasse de ser o olho generico e passasse a
 * carregar o icone DAQUELA tela. Com o lapis fora do cartao (editar mora
 * dentro da ficha), o botao azul virou a unica porta do plano — e um olho nao
 * diz para onde leva, enquanto a pilha de camadas repete o que o menu ja
 * ensinou.
 *
 * Copia e nao reuso: `ItemIcon` do Sidebar e interno dele e fixa 15px, e
 * exporta-lo arrastaria os ~60 casos do menu para dentro de cada tela que
 * precisasse de um icone so.
 */
export const IconePlanoDaPlataforma = ({ tamanho = 17 }) => (
  <svg {...base(tamanho)}>
    <path d="M12 3l9 4.5-9 4.5-9-4.5L12 3z" />
    <path d="M3 12.5l9 4.5 9-4.5" />
    <path d="M3 17l9 4.5 9-4.5" />
  </svg>
)

/**
 * CAPACETE de obra — o TECNICO, no titulo do cartao de Instaladores.
 *
 * Nos cartoes de Indicadores o avatar carrega informacao (predio para CNPJ,
 * pessoa para CPF). Aqui todo cadastro e uma pessoa, entao o desenho e sempre o
 * mesmo — e vale assim mesmo, pela mesma razao que vale em Chips e
 * Rastreadores: o titulo e um nome solto, e o icone diz DE QUE LISTA aquele
 * nome e quando o cartao e visto fora do contexto do menu.
 *
 * Capacete, e nao a chave inglesa que estava aqui primeiro: medida na tela a
 * 17px, a chave virava um TRACO DIAGONAL com um gancho — indistinguivel do
 * lapis laranja que fica dois centimetros abaixo, no botao de editar. O
 * capacete tem silhueta propria (cupula larga sobre uma aba reta) e sobrevive
 * ao tamanho; cupula, duas nervuras e aba se leem como uma coisa so.
 */
export const IconeTecnico = ({ tamanho = 17 }) => (
  <svg {...base(tamanho)}>
    {/* Cupula */}
    <path d="M5 14.5v-1.2a7 7 0 0 1 14 0v1.2" />
    {/* As duas nervuras: sem elas a cupula lisa parece um arco qualquer. */}
    <path d="M9.4 7.6v6.9M14.6 7.6v6.9" />
    {/* Aba */}
    <path d="M2.6 14.5h18.8v2.2a1.6 1.6 0 0 1-1.6 1.6H4.2a1.6 1.6 0 0 1-1.6-1.6z" />
  </svg>
)

/**
 * Celular — o ACESSO AO APLICATIVO.
 *
 * E o unico dado do cartao que nao e cadastro e sim consequencia: tecnico
 * "Sem login" nao enxerga ordem nenhuma no celular, e a instalacao nao
 * acontece sem erro em lugar nenhum. O desenho de um telefone de mao e o que
 * liga a palavra "acesso" ao aparelho onde ele falta.
 */
export const IconeCelular = ({ tamanho = 14 }) => (
  <svg {...base(tamanho)}>
    <rect x="6.5" y="2.5" width="11" height="19" rx="2.5" />
    <path d="M10.5 5.5h3" />
    <circle cx="12" cy="18" r="0.9" fill="currentColor" stroke="none" />
  </svg>
)

/** Etiqueta com furo — o codigo interno do cadastro. */
export const IconeEtiqueta = ({ tamanho = 14 }) => (
  <svg {...base(tamanho)}>
    <path d="M12.6 2.6H20a1.4 1.4 0 0 1 1.4 1.4v7.4a2 2 0 0 1-.6 1.4l-7.4 7.4a2 2 0 0 1-2.8 0l-7-7a2 2 0 0 1 0-2.8l7.4-7.4a2 2 0 0 1 1.4-.6z" />
    <circle cx="17" cy="7" r="1.4" />
  </svg>
)

/**
 * Placa de veículo — a unidade que o plano cobra: uma placa, uma mensalidade.
 *
 * Existe porque `IconeDoVeiculo` não serve aqui. Ele carrega a COR do veículo
 * e desenha as rodas em cinza-escuro fixo (é o que o faz visível numa listagem
 * de frota), e dentro de um chip de 13px essas duas coisas viram um borrão
 * escuro: a silhueta some e sobra uma mancha onde devia haver um ícone.
 * Medido no print de 09/10/2026.
 *
 * A faixa de cima é o que separa este desenho do da cédula (`IconeDinheiro`),
 * que é um retângulo do mesmo tamanho — e os dois aparecem LADO A LADO no
 * cartão do plano ("16 placas", "4 faturando").
 */
export const IconePlaca = ({ tamanho = 14 }) => (
  <svg {...base(tamanho)}>
    <rect x="2.5" y="6.5" width="19" height="11" rx="1.8" />
    <path d="M2.5 10h19M7 14h10" />
  </svg>
)

/**
 * Relógio — um PRAZO que corre: a carência do plano, o tempo até começar a
 * cobrar. Distinto do calendário abaixo de propósito: um conta dias até um
 * evento, o outro marca uma duração contratada, e num cartão onde os dois
 * aparecem lado a lado ("carência de 30 dias", "fidelidade de 12 meses") o
 * mesmo desenho nos dois faria os números se confundirem.
 */
export const IconeRelogio = ({ tamanho = 14 }) => (
  <svg {...base(tamanho)}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3.2 1.9" />
  </svg>
)

/** Calendário — a duração contratada: os meses de fidelidade do plano. */
export const IconeCalendario = ({ tamanho = 14 }) => (
  <svg {...base(tamanho)}>
    <rect x="3" y="5" width="18" height="16" rx="2" />
    <path d="M3 10h18M8 3v4M16 3v4" />
  </svg>
)

/** Prancheta — as ordens de servico do tecnico. */
export const IconeOrdem = ({ tamanho = 14 }) => (
  <svg {...base(tamanho)}>
    <path d="M9 3.5H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-14a2 2 0 0 0-2-2h-2" />
    <rect x="9" y="1.8" width="6" height="3.4" rx="1" />
    <path d="M8.5 11h7M8.5 15h4.5" />
  </svg>
)

/**
 * CARRO DE FRENTE — o botao de VER a ficha do veiculo.
 *
 * Pedido do dono em 09/10/2026: "em veiculo o icone pra ver pode ser um carro
 * de frente". Antes era o olho generico, o mesmo de Instaladores e
 * Indicadores; de frente, o botao diz O QUE se vai abrir, e nao so que se vai
 * olhar alguma coisa.
 *
 * DE FRENTE aqui, e de PERFIL no `IconeDoVeiculo`, e isso nao e incoerencia:
 * o perfil existe para separar carro de moto, caminhao e van pela silhueta — e
 * de frente todos viram um retangulo com dois farois. Este botao nao separa
 * tipo nenhum; e um so para a tela inteira, e e nessa posicao que a vista
 * frontal e reconhecida mais depressa.
 *
 * Contorno em `currentColor`, como os vizinhos: o botao e branco sobre cor, e
 * desenho vazado deixa o fundo colorido passar por dentro do para-brisa.
 */
export const IconeCarroDeFrente = ({ tamanho = 18 }) => (
  /* `strokeWidth` 1.9 em vez dos 2 do `base`: a vista frontal tem mais linhas
     dentro da mesma caixa que os outros icones (teto, capo e dois farois), e a
     17-18px o traco de 2 fecha o vao entre o capo e os farois — o desenho vira
     uma mancha. Medido desenhando quatro variantes lado a lado, ampliadas 6x.

     As ROTULAS que o primeiro desenho tinha (dois tracinhos descendo do
     para-choque) sairam pela mesma medicao: a essa altura elas desenhavam dois
     pontos soltos abaixo do corpo, que nao se liam como rodas. */
  <svg {...base(tamanho)} strokeWidth={1.9}>
    {/* O CONTORNO INTEIRO num traco so — teto, as duas colunas inclinadas e as
        laterais ate o para-choque. E a silhueta que faz a vista ser frontal. */}
    <path d="M4 18v-5.1a2 2 0 0 1 .3-1.05l2.6-4A2 2 0 0 1 8.6 7h6.8a2 2 0 0 1 1.7.85l2.6 4A2 2 0 0 1 20 12.9V18" />
    {/* A linha do capo, que fecha o para-brisa. */}
    <path d="M6.3 12.2h11.4" />
    {/* Os farois, redondos, e a grade entre eles. */}
    <circle cx="7.2" cy="15" r="0.95" />
    <circle cx="16.8" cy="15" r="0.95" />
    <path d="M10.6 15h2.8" />
  </svg>
)
