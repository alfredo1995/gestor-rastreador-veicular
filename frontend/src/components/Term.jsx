// Componente <T term="MRR">MRR</T> - renderiza o termo com underline
// pontilhada e mostra tooltip ao passar o mouse com a definicao do
// glossary.js. Funciona em mobile via tap.

import { useState, useRef, useEffect } from 'react'
import { lookup } from '../utils/glossary'

export function T({ term, children, color }) {
  const text = children ?? term
  const definition = lookup(term)
  const [open, setOpen] = useState(false)
  const ref = useRef(null)

  useEffect(() => {
    if (!open) return
    function handleOutside(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [open])

  if (!definition) return <span>{text}</span>

  return (
    <span
      ref={ref}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onClick={(e) => { e.stopPropagation(); setOpen((v) => !v) }}
      style={{
        position: 'relative',
        cursor: 'help',
        textDecoration: 'underline dotted',
        textUnderlineOffset: 3,
        textDecorationColor: color || 'currentColor',
      }}
    >
      {text}
      {open && <BolhaDeDica acima>{definition}</BolhaDeDica>}
    </span>
  )
}

/**
 * A bolha preta da dica, sozinha.
 *
 * Nasceu de dentro do <T> para que um cartao INTEIRO possa se explicar — os
 * seis indicadores do Funil de Vendas, onde o rotulo ("Total (3m)",
 * "Conversao Total") e curto demais para dizer o que o numero mede e de que
 * periodo ele fala. O desenho e o mesmo do <T> de proposito: duas bolhas
 * diferentes na mesma tela leem como dois sistemas.
 *
 * `ancora` existe porque a bolha e MAIS LARGA que o elemento que ela explica:
 * centrada sobre o primeiro cartao de uma faixa, ela sai pela esquerda da
 * pagina — e uma caixa absoluta fora da area util acende a rolagem lateral do
 * painel inteiro. Nas pontas da faixa, ela encosta pelo lado de dentro.
 *
 * `acima` poe a bolha em cima (o caso do <T>, no meio de um texto corrido);
 * sem ele a bolha desce, que e o que o cartao de indicador quer — para cima
 * ela cobriria os filtros, que e justamente onde o mouse estava vindo.
 */
export function BolhaDeDica({ children, ancora = 'centro', acima = false }) {
  const lado = ancora === 'esquerda'
    ? { left: 0 }
    : ancora === 'direita'
      ? { right: 0 }
      : { left: '50%', transform: 'translateX(-50%)' }
  return (
    <span
      role="tooltip"
      style={{
        position: 'absolute',
        ...(acima ? { bottom: '125%' } : { top: 'calc(100% + 8px)' }),
        ...lado,
        background: '#1d1d1f',
        color: '#fff',
        padding: '8px 12px',
        borderRadius: 8,
        fontSize: 12,
        fontWeight: 400,
        lineHeight: 1.4,
        whiteSpace: 'normal',
        width: 'max-content',
        maxWidth: 280,
        zIndex: 9999,
        boxShadow: '0 4px 12px rgba(0,0,0,0.25)',
        textTransform: 'none',
        letterSpacing: 0,
        textAlign: 'left',
        // A bolha nao recebe mouse: sem isto ela entra embaixo do cursor,
        // dispara o `mouseleave` do elemento e pisca sem parar.
        pointerEvents: 'none',
        textDecoration: 'none',
      }}
    >
      {children}
      <span
        style={{
          position: 'absolute',
          ...(acima ? { top: '100%' } : { bottom: '100%' }),
          // O bico acompanha a ancora: preso ao meio numa bolha encostada na
          // ponta, ele apontaria para o cartao vizinho.
          ...(ancora === 'centro'
            ? { left: '50%', transform: 'translateX(-50%)' }
            : ancora === 'esquerda' ? { left: 18 } : { right: 18 }),
          borderWidth: 5,
          borderStyle: 'solid',
          borderColor: acima
            ? '#1d1d1f transparent transparent transparent'
            : 'transparent transparent #1d1d1f transparent',
        }}
      />
    </span>
  )
}

export default T
