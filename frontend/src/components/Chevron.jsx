/**
 * A setinha dentro dos botoes redondos de navegacao.
 *
 * Era caractere de texto: `‹` e `›` nas setas da tabela, `↑` e `↓` nos atalhos
 * de rolagem. Parecem equivalentes na fonte do editor, mas nao sao — `‹` e uma
 * aspa angular, curta e magra, e `↑` e uma seta de corpo inteiro. No mesmo
 * tamanho de fonte, a primeira sobrava dentro do circulo e a segunda encostava
 * nas bordas. Nao havia numero de `font-size` que igualasse as duas em toda
 * fonte e todo sistema.
 *
 * Desenhada em SVG, a forma e a mesma para as quatro direcoes por construcao:
 * um unico tracado, girado. O que muda entre um botao e outro e so o angulo.
 */
const GIRO = { esquerda: 0, cima: 90, direita: 180, baixo: 270 }

export default function Chevron({ direcao = 'esquerda' }) {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      focusable="false"
      style={{ transform: `rotate(${GIRO[direcao] ?? 0}deg)` }}
    >
      {/* `currentColor` faz a seta seguir a cor do botao — branca quando ativo,
          cinza quando apagado — sem repetir a paleta aqui. */}
      <path
        d="M13 4 L7 10 L13 16"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
