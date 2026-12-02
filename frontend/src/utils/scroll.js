/**
 * Rolagem animada que sempre chega.
 *
 * Nao usa `behavior: 'smooth'` do navegador de proposito. A rolagem suave
 * nativa depende de `requestAnimationFrame` e simplesmente NAO acontece quando
 * a aba esta fora de foco — medido no proprio painel: `scrollBy` com
 * `behavior: 'instant'` movia os 300px pedidos e com `'smooth'` nao movia nada,
 * no mesmo elemento. Um botao que as vezes nao faz nada e o pior resultado
 * possivel.
 *
 * Dai a rede de seguranca do `setTimeout`: se os quadros nao vierem, o
 * deslocamento acontece de uma vez no fim. Sem animacao, mas acontece.
 *
 * @param {Element} el      quem rola (um elemento, ou document.scrollingElement)
 * @param {'x'|'y'} eixo
 * @param {number} alvo     posicao final, em pixels
 * @param {object} [opcoes] `duracao` em ms e `aoTerminar`
 */
export function animarScroll(el, eixo, alvo, opcoes = {}) {
  if (!el) return
  const { duracao = 300, aoTerminar } = opcoes
  const prop = eixo === 'x' ? 'scrollLeft' : 'scrollTop'

  const inicio = el[prop]
  const distancia = alvo - inicio
  if (Math.abs(distancia) < 1) return

  let t0 = null
  let pronto = false

  const encerrar = () => {
    pronto = true
    if (aoTerminar) aoTerminar()
  }

  const passo = (t) => {
    if (pronto) return
    if (t0 === null) t0 = t
    const p = Math.min(1, (t - t0) / duracao)
    // easeOutCubic: sai rapido e encosta devagar.
    el[prop] = inicio + distancia * (1 - Math.pow(1 - p, 3))
    if (p < 1) requestAnimationFrame(passo)
    else encerrar()
  }
  requestAnimationFrame(passo)

  setTimeout(() => {
    if (pronto) return
    el[prop] = alvo
    encerrar()
  }, duracao + 140)
}
