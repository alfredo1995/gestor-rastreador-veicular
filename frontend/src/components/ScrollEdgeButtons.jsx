/* eslint-disable react-hooks/set-state-in-effect --
 * MEDIR O DOM E BUSCAR DADO SAO, LITERALMENTE, PARA O QUE O EFEITO SERVE.
 *
 * A regra desencoraja `setState` sincrono em efeito por causa de render em
 * cascata. O conselho dela ("you might not need an effect") vale para estado
 * DERIVADO de props — e nao para estas duas familias, que sao efeito colateral
 * de verdade: ler o DOM depois que ele existe, e marcar "carregando" antes de
 * uma chamada de rede. Nao ha como obter nenhuma das duas durante o render.
 *
 * Desligada por arquivo, com o motivo, em vez de reescrever telas que
 * funcionam para satisfazer uma dica de desempenho. Ver 14/09/2026.
 */
import { useState, useEffect, useCallback } from 'react'
import { animarScroll } from '../utils/scroll'
import Chevron from './Chevron'

/**
 * Ir ao topo e ao fim da lista sem arrastar de volta.
 *
 * Numa listagem de 500 ou 1000 registros — que o seletor de itens por pagina
 * agora permite — descer ate a metade e precisar voltar significa arrastar
 * tudo de novo. Aqui e um clique.
 *
 * Fica no Layout, e nao em cada tela, porque o problema e da rolagem da pagina
 * e nao de uma listagem especifica: vale igual em Veiculos, Clientes, Faturas e
 * em qualquer relatorio comprido.
 *
 * Cada botao so aparece quando ha para onde ir. Perto do topo, "subir" some;
 * no fim, "descer" some; numa pagina que cabe na tela inteira, nenhum dos dois
 * aparece — botao que nao leva a lugar nenhum e ruido em cima do conteudo.
 */

/** Folga para nao considerar "no fim" um resto de meio pixel de arredondamento. */
const FOLGA = 8
/** So oferece "subir" depois de uma tela inteira rolada; antes disso, o topo esta ali. */
const DISTANCIA_MINIMA = 240

export default function ScrollEdgeButtons() {
  const [pode, setPode] = useState({ rolavel: false, subir: false, descer: false })

  const medir = useCallback(() => {
    const el = document.scrollingElement || document.documentElement
    const restaAbaixo = el.scrollHeight - el.clientHeight - el.scrollTop
    setPode({
      // `rolavel` e diferente de "tem botao na tela": e a pagina INTEIRA poder
      // rolar, e nao muda enquanto se rola. E disso que a faixa reservada a
      // direita depende — se dependesse da visibilidade do botao, o conteudo
      // se mexeria no meio da rolagem, que e pior que a sobreposicao.
      rolavel: el.scrollHeight - el.clientHeight > DISTANCIA_MINIMA,
      subir: el.scrollTop > DISTANCIA_MINIMA,
      descer: restaAbaixo > Math.max(FOLGA, DISTANCIA_MINIMA),
    })
  }, [])

  /**
   * A faixa que impede a sobreposicao.
   *
   * Os botoes flutuam sobre o conteudo, e no canto inferior direito o conteudo
   * e justamente a coluna de ACOES: o botao de descer cobria o "X" de excluir
   * das ultimas linhas e roubava o clique.
   *
   * Marcar o `body` e deixar o CSS reservar o espaco resolve sem que o
   * componente precise saber o que existe embaixo dele — serve para a tabela,
   * para o cartao do celular e para qualquer tela que venha depois.
   */
  useEffect(() => {
    document.body.classList.toggle('tem-atalho-rolagem', pode.rolavel)
    return () => document.body.classList.remove('tem-atalho-rolagem')
  }, [pode.rolavel])

  useEffect(() => {
    medir()
    window.addEventListener('scroll', medir, { passive: true })
    window.addEventListener('resize', medir)
    // A altura da pagina muda sem ninguem rolar nem redimensionar: trocar de
    // tela, paginar, filtrar, ou passar de 20 para 1000 itens por pagina. Sem
    // observar o corpo, o botao "descer" ficaria escondido numa lista que
    // acabou de ficar dez vezes maior.
    const obs = new ResizeObserver(medir)
    obs.observe(document.body)
    return () => {
      window.removeEventListener('scroll', medir)
      window.removeEventListener('resize', medir)
      obs.disconnect()
    }
  }, [medir])

  function ir(destino) {
    const el = document.scrollingElement || document.documentElement
    const alvo = destino === 'topo' ? 0 : el.scrollHeight - el.clientHeight
    animarScroll(el, 'y', alvo, { duracao: 340, aoTerminar: medir })
  }

  // Numa pagina que cabe inteira na tela nao ha para onde ir, e o par some.
  if (!pode.rolavel) return null

  return (
    <div className="ios-scroll-edge">
      {/* Os dois ficam sempre no lugar, e o que nao tem destino fica apagado —
          igual as setas laterais da tabela. Sumir e reaparecer conforme a
          rolagem faria o botao trocar de posicao embaixo do cursor bem na hora
          do clique. */}
      <button
        type="button"
        className="ios-nav-seta"
        onClick={() => ir('topo')}
        disabled={!pode.subir}
        aria-label="Ir para o topo da lista"
        title="Ir para o topo"
      ><Chevron direcao="cima" /></button>
      <button
        type="button"
        className="ios-nav-seta"
        onClick={() => ir('fim')}
        disabled={!pode.descer}
        aria-label="Ir para o fim da lista"
        title="Ir para o fim"
      ><Chevron direcao="baixo" /></button>
    </div>
  )
}
