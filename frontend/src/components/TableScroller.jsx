import { useRef, useState, useEffect, useCallback } from 'react'
import { animarScroll } from '../utils/scroll'
import Chevron from './Chevron'

/**
 * Envolve uma tabela larga e navega nela por setas numa barra, nao por arrasto.
 *
 * O desenho segue a tela de referencia da operacao (iot-v2.trackmax.com.br):
 * linha densa de uma altura so e as setas num cabecalho proprio, a direita.
 *
 * A primeira versao punha as setas FLUTUANDO sobre a tabela, centradas na
 * altura visivel. Duas coisas davam errado. A seta tapava a celula embaixo
 * dela, e a posicao precisava ser recalculada a cada rolagem em JavaScript —
 * porque `.ios-card` tem `overflow: hidden`, que desliga `position: sticky`.
 * Na barra, ela fica no fluxo normal: nao cobre nada e nao precisa de conta.
 *
 * As duas setas aparecem sempre que a tabela transborda, e a que nao tem para
 * onde ir fica desabilitada em vez de sumir — botao que aparece e desaparece
 * embaixo do cursor faz errar o clique.
 *
 * `rolaSempre` e para quem usa este componente SEM ser tabela — hoje o quadro
 * do Funil de Vendas. No celular a tabela vira cartao e a rolagem lateral e
 * desligada de proposito; um quadro de colunas nao vira cartao, e sem esta
 * marca ele ficava cortado ao meio e sem seta nenhuma para alcancar o resto.
 * Ver `.rola-sempre` em cupertino.css.
 */
export default function TableScroller({ children, titulo, rolaSempre = false }) {
  const ref = useRef(null)
  const [pode, setPode] = useState({ esquerda: false, direita: false, transborda: false })

  const medir = useCallback(() => {
    const el = ref.current
    if (!el) return
    // A folga de 2px evita que arredondamento de subpixel acenda a seta no fim
    // do trilho, onde clicar nela nao faria nada.
    const sobra = el.scrollWidth - el.clientWidth
    setPode({
      esquerda: el.scrollLeft > 2,
      direita: sobra - el.scrollLeft > 2,
      transborda: sobra > 2,
    })
  }, [])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    medir()
    // A largura util muda por tres motivos: a janela, o menu lateral abrindo e
    // fechando, e a lista trocando de conteudo ao paginar ou filtrar. O
    // ResizeObserver cobre os tres; ouvir so o `resize` da janela deixaria a
    // seta acesa numa tabela que ja cabe.
    const obs = new ResizeObserver(medir)
    obs.observe(el)
    if (el.firstElementChild) obs.observe(el.firstElementChild)
    return () => obs.disconnect()
  }, [medir, children])

  /** Desloca a tabela um passo para o lado. */
  function andar(direcao) {
    const el = ref.current
    if (!el) return
    const limite = el.scrollWidth - el.clientWidth
    // 80% e nao 100%: uma coluna sempre sobra do lado anterior, e o olho nao
    // perde onde estava.
    const alvo = Math.max(0, Math.min(limite, el.scrollLeft + direcao * el.clientWidth * 0.8))
    animarScroll(el, 'x', alvo, { duracao: 260, aoTerminar: medir })
  }

  return (
    <div className={rolaSempre ? 'ios-table-scroller rola-sempre' : 'ios-table-scroller'}>
      {pode.transborda && (
        <div className="ios-table-barra">
          <span className="ios-table-barra-titulo">{titulo || 'Use as setas para ver as demais colunas'}</span>
          <div className="ios-table-barra-setas">
            <button
              type="button"
              className="ios-nav-seta"
              onClick={() => andar(-1)}
              disabled={!pode.esquerda}
              aria-label="Ver colunas da esquerda"
              title="Ver colunas da esquerda"
            ><Chevron direcao="esquerda" /></button>
            <button
              type="button"
              className="ios-nav-seta"
              onClick={() => andar(1)}
              disabled={!pode.direita}
              aria-label="Ver colunas da direita"
              title="Ver colunas da direita"
            ><Chevron direcao="direita" /></button>
          </div>
        </div>
      )}
      <div className="ios-table-wrapper" ref={ref} onScroll={medir}>
        {children}
      </div>
    </div>
  )
}
