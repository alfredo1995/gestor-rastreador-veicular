/**
 * Os icones das telas de MIGRACAO — o passo, a entidade, a acao do cartao.
 *
 * Irmao de `IconesDeCampo.jsx`, e separado dele por um motivo so: aquele
 * arquivo guarda o icone do CAMPO (o fone ao lado do telefone, o alfinete ao
 * lado da cidade), que vale em qualquer tela do painel. Aqui ficam os que so
 * fazem sentido em importacao e migracao — a planilha, o passo do assistente,
 * o caminhao que leva o dado de um lado para o outro.
 *
 * ─── Por que desenho, e nao emoji ─────────────────────────────────────
 *
 * Pelo mesmo motivo ja registrado em `IconesDeCampo.jsx`: emoji NAO ACEITA
 * COR. Nas telas de migracao isso era visivel sem precisar procurar — a
 * trilha de passos pinta o passo atual de azul SOLIDO e escreve em branco, e
 * dentro dela o 🏢 saia cinza-azulado, o 🔑 amarelo e o 🚚 vermelho, cada um
 * com a tinta que a fonte do sistema escolheu, sobre o azul. O texto ao lado
 * era branco. Com `currentColor` o desenho e da cor do passo, nos dois estados
 * e nos dois temas, sem uma regra de CSS a mais.
 *
 * E ha o risco pior, que ja mordeu o painel: glifo que a fonte nao tem vira
 * retangulo vazio (o 🛻 em 82 veiculos, no Windows 10). Um passo do assistente
 * mostrando um tofu e um passo sem icone nenhum.
 *
 * A linguagem visual e a MESMA do menu lateral e dos icones de campo: contorno
 * de peso 2, pontas arredondadas, caixa de 24 — para o painel nao ter dois
 * conjuntos de icones com sotaques diferentes na mesma tela.
 */

/* `tamanho` em vez de width/height soltos: a trilha de passos pede 16, o chip
 * pede 12 e o cartao de entidade pede 22, e e o unico numero que muda. */
const base = (tamanho) => ({
  width: tamanho, height: tamanho, viewBox: '0 0 24 24', fill: 'none',
  stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round',
  /* `aria-hidden` por padrao: o icone esta sempre ao lado do texto que diz a
   * mesma coisa ("1. Carregar planilha"), e anunciado duas vezes o leitor de
   * tela fica repetitivo. */
  'aria-hidden': 'true',
})

/* ─────────────────────────── passos e acoes ─────────────────────────── */

/** Predio — a empresa que vai RECEBER o dado. */
export const IconeEmpresa = ({ tamanho = 16 }) => (
  <svg {...base(tamanho)}>
    <path d="M3 21h18" />
    <path d="M5 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16" />
    <path d="M15 21V10h3a2 2 0 0 1 2 2v9" />
    <path d="M8 7h2M8 11h2M8 15h2" />
  </svg>
)

/** Tomada — a plataforma de onde o dado vem. */
export const IconePlug = ({ tamanho = 16 }) => (
  <svg {...base(tamanho)}>
    <path d="M9 2v6M15 2v6" />
    <path d="M6 8h12v3a6 6 0 0 1-6 6 6 6 0 0 1-6-6z" />
    <path d="M12 17v5" />
  </svg>
)

/** Nuvem com seta para cima — carregar o arquivo. */
export const IconeEnviarArquivo = ({ tamanho = 16 }) => (
  <svg {...base(tamanho)}>
    <path d="M6.5 18.5a4.5 4.5 0 0 1-.5-8.97 6 6 0 0 1 11.6-1.5A4.25 4.25 0 0 1 18.5 18.5" />
    <path d="M12 21V11" />
    <path d="M8.8 14.2 12 11l3.2 3.2" />
  </svg>
)

/** Grade com cabecalho — a planilha, o arquivo CSV. */
export const IconePlanilha = ({ tamanho = 16 }) => (
  <svg {...base(tamanho)}>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M3 9h18M9 9v11M15 9v11" />
  </svg>
)

/** Duas colunas e uma seta entre elas — mapear coluna da planilha em campo. */
export const IconeMapear = ({ tamanho = 16 }) => (
  <svg {...base(tamanho)}>
    <rect x="2.5" y="5" width="6" height="14" rx="1.5" />
    <rect x="15.5" y="5" width="6" height="14" rx="1.5" />
    <path d="M9.5 12h4.5" />
    <path d="M12.5 10.2 14.5 12l-2 1.8" />
  </svg>
)

/** Prancheta com visto — revisar e conferir antes de gravar. */
export const IconeConferir = ({ tamanho = 16 }) => (
  <svg {...base(tamanho)}>
    <path d="M9 3.5h6a1 1 0 0 1 1 1V6H8V4.5a1 1 0 0 1 1-1z" />
    <path d="M16 5h2a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2" />
    <path d="M8.8 13.4 11 15.6l4.2-4.4" />
  </svg>
)

/** Caminhao — levar o dado para dentro do RASTOR. */
export const IconeCaminhao = ({ tamanho = 16 }) => (
  <svg {...base(tamanho)}>
    <path d="M2 7.5h10.5v9H2z" />
    <path d="M12.5 10.5H17l3 3v3h-7.5z" />
    <circle cx="6.5" cy="18.5" r="1.8" />
    <circle cx="16.5" cy="18.5" r="1.8" />
  </svg>
)

/** Bandeira — o resultado, o fim do percurso. */
export const IconeBandeira = ({ tamanho = 16 }) => (
  <svg {...base(tamanho)}>
    <path d="M5 21V4" />
    <path d="M5 4.5h11l-2 3.5 2 3.5H5z" />
  </svg>
)

/** Visto — passo concluido, linha valida. */
export const IconeVisto = ({ tamanho = 16 }) => (
  <svg {...base(tamanho)}>
    <path d="M5 12.5 9.5 17 19 7" />
  </svg>
)

/** Triangulo com exclamacao — linha recusada, erro de validacao. */
export const IconeAlerta = ({ tamanho = 16 }) => (
  <svg {...base(tamanho)}>
    <path d="M12 3.8 21.2 19.5H2.8z" />
    <path d="M12 9.5v4.2M12 16.8v.1" />
  </svg>
)

/** Relogio — linha ainda pendente de conferencia. */
export const IconeEspera = ({ tamanho = 16 }) => (
  <svg {...base(tamanho)}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 1.8" />
  </svg>
)

/** Lapis — editar a linha antes de migrar. */
export const IconeLapis = ({ tamanho = 16 }) => (
  <svg {...base(tamanho)}>
    <path d="M16.6 3.9a2 2 0 0 1 2.8 2.8L8.3 17.8 4 19l1.2-4.3z" />
    <path d="M15.2 5.3 18 8.1" />
  </svg>
)

/** Lixeira — descartar a linha da importacao. */
export const IconeLixeira = ({ tamanho = 16 }) => (
  <svg {...base(tamanho)}>
    <path d="M4 6.5h16" />
    <path d="M9.5 6.5V4.8a1.3 1.3 0 0 1 1.3-1.3h2.4a1.3 1.3 0 0 1 1.3 1.3v1.7" />
    <path d="M6.5 6.5 7.4 20a1.5 1.5 0 0 0 1.5 1.4h6.2a1.5 1.5 0 0 0 1.5-1.4l.9-13.5" />
    <path d="M10.5 10.5v6.5M13.5 10.5v6.5" />
  </svg>
)

/** Lupa — consultar a placa na API. */
export const IconeLupa = ({ tamanho = 16 }) => (
  <svg {...base(tamanho)}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="M15.8 15.8 21 21" />
  </svg>
)

/** Setas em circulo — reler, recomecar. */
export const IconeRecarregar = ({ tamanho = 16 }) => (
  <svg {...base(tamanho)}>
    <path d="M20 11a8 8 0 0 0-13.7-5.3L3.5 8.5" />
    <path d="M4 13a8 8 0 0 0 13.7 5.3l2.8-2.8" />
    <path d="M3.5 4.5v4h4M20.5 19.5v-4h-4" />
  </svg>
)

/** Cilindros empilhados — a tabela do banco de origem/destino. */
export const IconeTabela = ({ tamanho = 16 }) => (
  <svg {...base(tamanho)}>
    <ellipse cx="12" cy="6" rx="7.5" ry="3" />
    <path d="M4.5 6v12c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V6" />
    <path d="M4.5 12c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3" />
  </svg>
)

/** Seta para a direita — "daqui vai para ali". */
export const IconeSeta = ({ tamanho = 16 }) => (
  <svg {...base(tamanho)}>
    <path d="M4 12h15" />
    <path d="M13.5 6.5 19 12l-5.5 5.5" />
  </svg>
)

/** Chave inglesa — nada lido ainda / conexao a ajustar. */
export const IconeChaveDeAcesso = ({ tamanho = 16 }) => (
  <svg {...base(tamanho)}>
    <circle cx="8" cy="12" r="4" />
    <path d="M12 12h9M18.5 12v3M15.5 12v2.2" />
  </svg>
)

/* ───────────────────── as entidades que se importa ──────────────────── */

/** Carro visto de lado — entidade Veiculos. */
export const IconeCarro = ({ tamanho = 22 }) => (
  <svg {...base(tamanho)}>
    <path d="M3 16.5v-3l2-5a2 2 0 0 1 1.9-1.3h10.2A2 2 0 0 1 19 8.5l2 5v3" />
    <path d="M3 13.5h18" />
    <circle cx="7" cy="17" r="1.8" />
    <circle cx="17" cy="17" r="1.8" />
  </svg>
)

/** Pessoa — entidade Clientes, e o campo Nome. */
export const IconePessoa = ({ tamanho = 22 }) => (
  <svg {...base(tamanho)}>
    <circle cx="12" cy="8" r="3.8" />
    <path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" />
  </svg>
)

/** Caixa com antena — entidade Dispositivos (o rastreador). */
export const IconeRastreador = ({ tamanho = 22 }) => (
  <svg {...base(tamanho)}>
    <rect x="5" y="9" width="14" height="11" rx="2" />
    <path d="M12 9V5.5" />
    <path d="M8.5 3.5a5 5 0 0 1 7 0" />
    <path d="M9.5 14.5h5" />
  </svg>
)

/** Chip de celular — entidade Chips. */
export const IconeSim = ({ tamanho = 22 }) => (
  <svg {...base(tamanho)}>
    <path d="M6 3.5h7.5L19 9v11.5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-16a1 1 0 0 1 1-1z" />
    <rect x="8.5" y="11.5" width="7" height="6" rx="1" />
    <path d="M12 11.5v6M8.5 14.5h7" />
  </svg>
)

/** Funil — entidade Leads. */
export const IconeFunil = ({ tamanho = 22 }) => (
  <svg {...base(tamanho)}>
    <path d="M3.5 5h17l-6.5 7.5v6.8l-4 2.2v-9z" />
  </svg>
)
