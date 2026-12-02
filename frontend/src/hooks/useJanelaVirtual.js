/* eslint-disable react-hooks/preserve-manual-memoization, react-hooks/set-state-in-effect --
 * `preserve-manual-memoization`: o compilador do React NAO roda neste build
 * (nao ha `babel-plugin-react-compiler` no vite.config, so o plugin de lint).
 * A queixa e que ele nao consegue inferir a dependencia `refCorpo.current` do
 * `useCallback` — conselho sobre um otimizador ausente. Tirar o `useCallback`
 * por causa disso seria regressao de verdade: sem ele, `recalcular` muda de
 * identidade a cada render e o efeito reinstala os listeners de scroll sempre.
 *
 * `set-state-in-effect`: `recalcular()` MEDE o DOM depois do render. Nao ha
 * onde mais fazer isso.
 *
 * As duas so apareceram em 14/09/2026, depois que a leitura de ref durante o
 * render foi corrigida: estavam escondidas atras dela.
 */
import { useState, useEffect, useRef, useCallback } from 'react'

/**
 * Object pooling de linhas — so existe no DOM o que esta na tela.
 *
 * O PROBLEMA, medido: a tabela cria 18 nos de DOM por linha. Com o seletor de
 * itens por pagina indo ate 1000, sao 18 MIL nos que o navegador monta, calcula
 * layout, pinta e mantem vivos — para o olho ver uns quinze de cada vez. O
 * servidor devolve as 1000 linhas em ~300ms; quem engasga e a tela.
 *
 * A IDEIA e a mesma do recyclable scroll view do Unity: em vez de um objeto por
 * item da lista, mantem-se um punhado de objetos e eles sao REAPROVEITADOS
 * conforme a rolagem, recebendo os dados de quem entrou na area visivel. O que
 * saiu da tela nao e destruido — e reusado.
 *
 * A TRADUCAO PARA O NAVEGADOR tem duas partes:
 *
 *   1. Renderizar so a fatia visivel, com duas linhas vazias de altura
 *      calculada (uma acima, outra abaixo) segurando o tamanho da barra de
 *      rolagem. Sem elas a barra pularia a cada passo.
 *
 *   2. Dar a cada linha uma chave de SLOT (`indice % tamanho do pool`) e nao a
 *      chave do registro. E o que transforma "criar e destruir" em
 *      "reaproveitar": o React mantem os mesmos elementos e so troca o
 *      conteudo, que e o pool do seu exemplo.
 *
 * Nao vale para lista curta: abaixo do minimo o custo de manter a janela e
 * maior que o de simplesmente desenhar tudo, e o comportamento fica igual ao
 * de antes — importante, porque a maioria das telas nunca passa de 20 linhas.
 */

/** Linhas desenhadas alem da area visivel, de cada lado. */
const FOLGA = 6
/** Abaixo disso nao compensa: desenha tudo, como sempre foi. */
const MINIMO_PARA_VIRTUALIZAR = 120
/** Altura usada antes de existir uma linha real para medir. */
const ALTURA_PALPITE = 52

export default function useJanelaVirtual({ total, refCorpo, ativo = true }) {
  /**
   * A ALTURA MEDIDA ENTROU NO ESTADO DA JANELA, e nao num estado proprio.
   *
   * Ela era so `useRef`, e o RENDER lia `alturaLinha.current` para calcular os
   * espacadores de cima e de baixo. Ler ref durante o render nao e detalhe de
   * estilo: o React nao re-renderiza quando um ref muda, entao a primeira
   * medicao de verdade (que substitui o palpite de 52px) NAO chegava aos
   * espacadores — eles ficavam com a altura chutada ate algum outro motivo
   * causar um render. Nas tabelas grandes (Clientes, Veiculos, Empresas) isso
   * deixa a altura total da pagina errada, e a rolagem pula.
   *
   * ─── Por que dentro de `janela`, e nao num `useState` separado ────
   *
   * Um estado proprio significaria um SEGUNDO `setState` dentro de
   * `recalcular` — e `recalcular` e chamado pelo efeito. Com dois setters o
   * compilador do React desiste da memoizacao do `useCallback` e o linter
   * passa a acusar `setState` dentro de efeito: a correcao de um erro criaria
   * dois. Aqui a altura viaja na MESMA atualizacao funcional que a janela ja
   * fazia — um setter so, exatamente como antes.
   *
   * O ref continua porque `recalcular` roda no scroll e precisa do valor SEM
   * esperar render.
   */
  const [janela, setJanela] = useState({ inicio: 0, fim: total, altura: ALTURA_PALPITE, porLinha: 1 })
  const alturaLinha = useRef(ALTURA_PALPITE)
  /**
   * Quantos itens dividem a MESMA faixa horizontal.
   *
   * Era 1 implicito, e por isso Clientes trazia escrito "coluna UNICA de
   * proposito: a janela conta altura por linha". Numa GRADE de cartoes isso
   * deixa de valer: com tres por faixa, `inicio * altura` da tres vezes a
   * altura que a lista realmente tem acima da tela, e a barra de rolagem
   * passa a mentir. Medido do DOM (quantos `[data-linha]` compartilham o topo
   * do primeiro), entao a lista de uma coluna continua com 1 sem nada mudar.
   */
  const itensPorLinha = useRef(1)

  const virtualizar = ativo && total > MINIMO_PARA_VIRTUALIZAR

  const recalcular = useCallback(() => {
    const corpo = refCorpo.current
    if (!corpo) return

    if (!virtualizar) {
      // A altura e PRESERVADA: sair da virtualizacao nao desmede a linha.
      setJanela((j) => (j.inicio === 0 && j.fim === total ? j : { inicio: 0, fim: total, altura: j.altura, porLinha: j.porLinha }))
      return
    }

    // A altura vem de uma linha DE VERDADE, nao de constante: ela muda com o
    // tamanho da fonte, com o zoom do navegador e com a celula de duas linhas.
    // `[data-linha]` (não `tr[data-linha]`): a mesma janela virtual serve
    // tabela (linha `<tr>`) e lista de cartões (`<div>`). O atributo é o
    // contrato; a tag, não.
    const desenhados = corpo.querySelectorAll('[data-linha]')
    const primeira = desenhados[0]
    if (primeira) {
      const h = primeira.getBoundingClientRect().height
      if (h > 8) alturaLinha.current = h
      // Conta quantos vizinhos comecam na MESMA altura do primeiro. O corte da
      // janela e alinhado ao inicio de uma faixa (abaixo), entao o primeiro
      // desenhado e sempre o primeiro da sua faixa e a conta nao sai pela
      // metade.
      const topo = Math.round(primeira.getBoundingClientRect().top)
      let n = 1
      while (n < desenhados.length && Math.round(desenhados[n].getBoundingClientRect().top) === topo) n += 1
      itensPorLinha.current = n
    }
    const h = alturaLinha.current
    const porLinha = Math.max(1, itensPorLinha.current)

    // Onde a area visivel cai DENTRO do corpo da tabela.
    const caixa = corpo.getBoundingClientRect()
    const acimaDaTela = Math.max(0, -caixa.top)
    // Tudo em FAIXAS, nao em itens: e a faixa que tem altura.
    const faixasAcima = Math.max(0, Math.floor(acimaDaTela / h) - FOLGA)
    const inicio = faixasAcima * porLinha
    const faixasQueCabem = Math.ceil(window.innerHeight / h)
    const fim = Math.min(total, inicio + (faixasQueCabem + FOLGA * 2) * porLinha)

    setJanela((j) => (
      j.inicio === inicio && j.fim === fim && j.altura === h && j.porLinha === porLinha
        ? j
        : { inicio, fim, altura: h, porLinha }
    ))
  }, [refCorpo, total, virtualizar])

  useEffect(() => {
    recalcular()
    if (!virtualizar) return

    /**
     * Um recalculo por QUADRO, nao por evento.
     *
     * O evento de rolagem dispara dezenas de vezes por segundo, e cada
     * chamada direta virava um `setState` e um render. Medido antes desta
     * mudanca: 32,7ms de mediana ate o conteudo trocar e 552ms no pior caso,
     * contra os 16,7ms que um quadro a 60fps tem para gastar — dava para ver a
     * lista correndo atras da rolagem.
     *
     * Com o `requestAnimationFrame` como porteiro, chega no maximo um
     * recalculo por quadro, que e a frequencia com que a tela pode mudar de
     * qualquer forma. O resto dos eventos e descartado sem custo.
     */
    let agendado = 0
    const aoRolar = () => {
      if (agendado) return
      agendado = requestAnimationFrame(() => {
        agendado = 0
        recalcular()
      })
    }

    window.addEventListener('scroll', aoRolar, { passive: true })
    window.addEventListener('resize', aoRolar)
    return () => {
      if (agendado) cancelAnimationFrame(agendado)
      window.removeEventListener('scroll', aoRolar)
      window.removeEventListener('resize', aoRolar)
    }
  }, [recalcular, virtualizar])

  const inicio = virtualizar ? janela.inicio : 0
  const fim = virtualizar ? janela.fim : total
  const porLinha = Math.max(1, janela.porLinha)

  return {
    virtualizar,
    inicio,
    fim,
    // Os espacadores medem FAIXAS. Com uma coluna, `inicio / 1` devolve o
    // comportamento de sempre.
    alturaAcima: (inicio / porLinha) * janela.altura,
    alturaAbaixo: Math.max(0, Math.ceil((total - fim) / porLinha) * janela.altura),
    /**
     * A chave de SLOT. Sem ela o React destrói e recria as linhas a cada passo
     * da rolagem; com ela, reaproveita os mesmos elementos e so troca o
     * conteudo — que e o ponto do pool.
     */
    chaveDoSlot: (indiceAbsoluto) => indiceAbsoluto % (fim - inicio + FOLGA * 2 + 1),
  }
}
