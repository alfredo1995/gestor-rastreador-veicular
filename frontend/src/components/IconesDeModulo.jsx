/**
 * Os icones dos MODULOS COBRAVEIS — nota fiscal, cobranca, captura, placa,
 * WhatsApp e SMS.
 *
 * O catalogo do servidor (`precos.catalogo.ts`) traz um EMOJI por modulo, e
 * ele e o que a tela de Modulos e Precos mostrava. Dois problemas, os mesmos
 * ja pagos em [[emoji-nao-serve-para-icone-com-cor]]:
 *
 *   · emoji nao aceita cor — dentro do quadradinho tingido de verde que o
 *     painel usa para icone de secao, o 🧾 sai cinza, o 💳 azul-escuro e o 📱
 *     preto, cada um puxando para um lado;
 *   · o desenho vem da fonte do SISTEMA e muda entre Windows, Android e
 *     iPhone — e glifo que a fonte nao tem vira retangulo vazio.
 *
 * Aqui o desenho e escolhido pela CHAVE do modulo, que e estavel (o servidor
 * compara `chave` em todo lugar). Modulo que o painel nao conhece cai no
 * emoji que a API mandou: a tela nova nao pode ficar SEM icone porque alguem
 * cadastrou um modulo novo no servidor.
 */

const base = (tamanho) => ({
  width: tamanho, height: tamanho, viewBox: '0 0 24 24', fill: 'none',
  stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round',
  'aria-hidden': 'true',
})

/** Documento com linhas e um recorte — a nota fiscal. */
export const IconeNotaFiscal = ({ tamanho = 20 }) => (
  <svg {...base(tamanho)}>
    <path d="M6 2.8h12v18.4l-3-1.8-3 1.8-3-1.8-3 1.8z" />
    <path d="M9.5 8h5M9.5 12h5M9.5 16h3" />
  </svg>
)

/** Cartao com tarja — a cobranca digital (boleto, PIX e cartao). */
export const IconeCartao = ({ tamanho = 20 }) => (
  <svg {...base(tamanho)}>
    <rect x="2.5" y="5.5" width="19" height="13" rx="2.5" />
    <path d="M2.5 10h19" />
    <path d="M6 14.5h3" />
  </svg>
)

/** Bandeja com seta para dentro — a captura de notas recebidas. */
export const IconeCaptura = ({ tamanho = 20 }) => (
  <svg {...base(tamanho)}>
    <path d="M3 14.5h4l1.5 2.5h7l1.5-2.5h4" />
    <path d="M3 14.5 5.6 5.8A2 2 0 0 1 7.5 4.5h9a2 2 0 0 1 1.9 1.3L21 14.5v3.6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
  </svg>
)

/** Placa de veiculo com lupa — a consulta de placa. */
export const IconePlaca = ({ tamanho = 20 }) => (
  <svg {...base(tamanho)}>
    <rect x="2.5" y="6" width="19" height="12" rx="2" />
    <path d="M6 10.5h5M6 14h8" />
    <circle cx="17" cy="13" r="2.6" />
    <path d="M18.9 14.9 21 17" />
  </svg>
)

/** Balao de conversa — o gateway de WhatsApp. */
export const IconeConversa = ({ tamanho = 20 }) => (
  <svg {...base(tamanho)}>
    <path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9 9 0 0 1-2.9-.4L4 21l1.5-4.1A8.1 8.1 0 0 1 3.5 11.5 8.4 8.4 0 0 1 12 3.5a8.4 8.4 0 0 1 9 8z" />
  </svg>
)

/** Celular com uma mensagem — o SMS. */
export const IconeSms = ({ tamanho = 20 }) => (
  <svg {...base(tamanho)}>
    <rect x="6" y="2.5" width="12" height="19" rx="2.5" />
    <path d="M10.5 18.5h3" />
    <path d="M9 7h6M9 10.5h4" />
  </svg>
)

/** Peca de quebra-cabeca — "modulo" como ideia, no cabecalho da tela. */
export const IconeModulo = ({ tamanho = 20 }) => (
  <svg {...base(tamanho)}>
    <path d="M9.5 4.5a2 2 0 0 1 4 0V6h3.5a1 1 0 0 1 1 1v3.5h1.5a2 2 0 0 1 0 4H18V18a1 1 0 0 1-1 1h-3.5v-1.5a2 2 0 0 0-4 0V19H6a1 1 0 0 1-1-1v-3.5H6.5a2 2 0 0 0 0-4H5V7a1 1 0 0 1 1-1h3.5z" />
  </svg>
)

/** Etiqueta de preco — a faixa de mensalidade. */
export const IconePreco = ({ tamanho = 20 }) => (
  <svg {...base(tamanho)}>
    <path d="M3.5 11.6V4.5a1 1 0 0 1 1-1h7.1a1 1 0 0 1 .7.3l8 8a1 1 0 0 1 0 1.4l-7.1 7.1a1 1 0 0 1-1.4 0l-8-8a1 1 0 0 1-.3-.7z" />
    <circle cx="7.8" cy="7.8" r="1.4" />
  </svg>
)

/** Grafico de barras — o consumo medido do mes. */
export const IconeConsumo = ({ tamanho = 20 }) => (
  <svg {...base(tamanho)}>
    <path d="M3.5 20.5h17" />
    <path d="M7 20.5v-6M12 20.5V7M17 20.5v-9" />
  </svg>
)

/** Caixa fechada — o pacote vendido. */
export const IconePacote = ({ tamanho = 20 }) => (
  <svg {...base(tamanho)}>
    <path d="M3.5 7.5 12 3.5l8.5 4v9L12 20.5l-8.5-4z" />
    <path d="M3.5 7.5 12 11.5l8.5-4M12 11.5v9" />
  </svg>
)

/** Circulo cortado — "para ao esgotar a franquia". */
export const IconeBloqueio = ({ tamanho = 20 }) => (
  <svg {...base(tamanho)}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M6 6l12 12" />
  </svg>
)

/** Mais dentro de um circulo — o excedente, o que passa da franquia. */
export const IconeExcedente = ({ tamanho = 20 }) => (
  <svg {...base(tamanho)}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 8.2v7.6M8.2 12h7.6" />
  </svg>
)

/** Engrenagem com chave — o que o setup de implantacao inclui. */
export const IconeImplantacao = ({ tamanho = 20 }) => (
  <svg {...base(tamanho)}>
    <path d="M14.5 6.2a4 4 0 0 0-5.3 5l-5 5a1.5 1.5 0 0 0 0 2.1l1.5 1.5a1.5 1.5 0 0 0 2.1 0l5-5a4 4 0 0 0 5-5.3l-2.6 2.6-2.3-2.3z" />
  </svg>
)
