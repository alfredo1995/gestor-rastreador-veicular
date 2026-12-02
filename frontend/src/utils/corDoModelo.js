/**
 * UMA COR POR MODELO DE RASTREADOR — e sempre a mesma cor para o mesmo modelo.
 *
 * Pedido do dono em 06/10/2026, logo depois da cor da operadora nos chips:
 * "em rastreadores a mesma lógica — mostrar o símbolo do rastreador com a cor
 * do modelo, com distinção de cor entre os modelos". Na lista, as 166 pastilhas
 * de modelo eram todas azuis: a cor não separava um ST310U de um GT06N, e
 * conferir o parque exigia ler palavra por palavra.
 *
 * ─── Tabela para o parque de hoje, conta para o de amanhã ────────────
 *
 * São 21 modelos distintos no cadastro de produção (medido em 06/10/2026:
 * TRACKMAX 4G 255, TRACKMAX 4G SPEED 125, ST310U 34, GT06N 29, ST4315U 27,
 * JC400 26, J16 26, TK303 25, TAGMAX V5 5...). Só uma tabela resolveria estes
 * 21 e deixaria o 22º — o modelo que entra no estoque amanhã — sem cor, ou
 * pior, com a cor de reserva, que é a cor de OUTRO modelo. Só uma conta sobre
 * o nome dá cor a qualquer modelo, mas colide: na primeira versão deste
 * arquivo, TRACKMAX 4G SPEED, JC400 e J16 — três dos modelos mais numerosos —
 * caíram todos no mesmo azul-violeta, e a tela voltou a não separar nada.
 *
 * Então os dois: os modelos que EXISTEM entram numa lista, em ordem de
 * quantidade, cada um com a sua cor; qualquer outro cai no cálculo e ganha cor
 * sozinho. O que precisa estar certo é o parque real — e é dele que a lista
 * cuida.
 *
 * ─── A normalização é o que faz a cor ser estável ─────────────────────
 *
 * O cadastro escreve o mesmo modelo de mais de um jeito ("TRACKMAX 4G SPEED" e
 * "TRACK MAX 4G SPEED", 107 contra 18). Sem normalizar, o mesmo aparelho
 * apareceria em duas cores na mesma tela — e aí a cor passaria a mentir.
 */

/* A paleta: 12 matizes separados, todos com luminância entre ~85 e ~165.
 *
 * A faixa não é estética: o painel segue o tema do sistema, e o mesmo chip é
 * desenhado sobre cartão claro E sobre cartão escuro. Abaixo de 85 a cor some
 * no escuro (foi o que derrubou o #004691 oficial da TIM na cor da operadora);
 * acima de 165 ela some no claro. `fundo` é a mesma cor a 14% — o padrão de
 * pastilha do painel, onde a letra é a cor cheia e o fundo é o véu dela. */
const PALETA = [
  { cor: '#2878D0', fundo: 'rgba(40,120,208,0.14)' },   // azul
  { cor: '#2BA35C', fundo: 'rgba(43,163,92,0.14)' },    // verde
  { cor: '#8E24C8', fundo: 'rgba(142,36,200,0.14)' },   // roxo
  { cor: '#E0671C', fundo: 'rgba(224,103,28,0.14)' },   // laranja
  { cor: '#1797A3', fundo: 'rgba(23,151,163,0.14)' },   // turquesa
  { cor: '#D8392B', fundo: 'rgba(216,57,43,0.14)' },    // vermelho
  { cor: '#5B6ABF', fundo: 'rgba(91,106,191,0.14)' },   // azul-violeta
  { cor: '#B5890A', fundo: 'rgba(181,137,10,0.16)' },   // mostarda
  { cor: '#C2185B', fundo: 'rgba(194,24,91,0.14)' },    // magenta
  { cor: '#0F8F6F', fundo: 'rgba(15,143,111,0.14)' },   // verde-azulado
  { cor: '#9C5A2D', fundo: 'rgba(156,90,45,0.16)' },    // marrom
  { cor: '#7A8B1F', fundo: 'rgba(122,139,31,0.16)' },   // oliva
]

/** Sem acento, sem espaço, em caixa alta: "TRACK MAX 4G" e "TRACKMAX 4g" viram o mesmo. */
function normalizar(nome) {
  return String(nome ?? '')
    .normalize('NFD')
    // Em escape, e não no caractere literal: a forma literal depende de o
    // arquivo continuar em UTF-8 por toda a vida dele, e este repositório já
    // converteu fim de linha e codificação mais de uma vez.
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase()
}

/**
 * A pastilha do modelo: `{ cor, fundo }`, pronta para o chip do `CrudPage`.
 *
 * Modelo em branco devolve `null` — o cadastro tem 22 aparelhos sem modelo, e
 * dar cor a eles afirmaria um modelo que ninguém cadastrou.
 */
const CONHECIDOS = {
  // Em ordem de quantidade no parque: os doze primeiros ficam com as doze
  // cores, e nenhum dos modelos que se vê na tela repete a cor de outro.
  TRACKMAX4G: 0,
  TRACKMAX4GSPEED: 1,
  ST310U: 2,
  GT06N: 3,
  ST4315U: 4,
  JC400: 5,
  J16: 6,
  TK303: 7,
  TAGMAXV5: 8,
  TRACKMAX4GIBUTTON: 9,
  TRACKMAX: 10,
  TRACKMAXG4: 11,
  // Daqui para baixo sao modelos de 1 ou 2 aparelhos. Entram para nao
  // disputarem cor com os de cima, repetindo entre si quando preciso.
  J164G: 6,
  TRACKMAXSPEED: 1,
  TRACKMAX3G: 0,
  TRACKMAX2G: 0,
  TRACKMAXOBD4G: 4,
  TRACKMAXIDIBUTTON: 9,
  TAGMAX: 8,
  G52: 2,
}

/**
 * A pastilha do modelo: `{ cor, fundo }`, pronta para o chip do `CrudPage`.
 *
 * Modelo em branco devolve `null` — o cadastro tem 22 aparelhos sem modelo, e
 * dar cor a eles afirmaria um modelo que ninguém cadastrou.
 */
export function corDoModelo(modelo) {
  const n = normalizar(modelo)
  if (!n) return null
  const conhecido = CONHECIDOS[n]
  if (conhecido != null) return PALETA[conhecido]
  // FNV-1a de 32 bits para o modelo que ainda não está na lista: o mesmo nome
  // dá sempre a mesma cor, sem ninguém precisar manter nada. Cabe em três
  // linhas e não traz dependência.
  let h = 0x811c9dc5
  for (let i = 0; i < n.length; i++) {
    h ^= n.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return PALETA[h % PALETA.length]
}

/** Só a cor cheia, para desenho (o ícone do rastreador). `null` sem modelo. */
export function hexDoModelo(modelo) {
  return corDoModelo(modelo)?.cor ?? null
}
