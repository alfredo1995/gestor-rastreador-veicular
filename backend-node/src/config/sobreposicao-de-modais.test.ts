/**
 * Guarda: modal aberto de dentro de outro modal tem de ficar NA FRENTE.
 *
 * ─── O defeito que originou ───────────────────────────────────────────
 *
 * Em 21/08/2026, na tela de Chips, mudar o Status dentro do formulario de
 * edicao abria a confirmacao ATRAS do proprio formulario. Para quem usava, a
 * tela simplesmente parava de responder: o clique caia no overlay de cima, e
 * nada dizia que havia uma pergunta esperando resposta embaixo.
 *
 * A causa nao estava no CSS de nenhuma das duas telas. Todo overlay usa
 * `.ios-modal-overlay`, com o MESMO `z-index`. Entre iguais, quem pinta por
 * cima e quem vem depois no DOM — ou seja, quem foi escrito depois no arquivo.
 *
 * Em Clientes funcionava por acidente: a confirmacao estava escrita depois do
 * formulario. CrudPage, Empresas e Planos de Plataforma copiaram o padrao e
 * escreveram na ordem inversa. Copiaram o que estava visivel; a ordem, que era
 * o que fazia funcionar, nao estava escrita em lugar nenhum.
 *
 * ─── A regra ──────────────────────────────────────────────────────────
 *
 * Se o overlay A pode ser aberto por um `setX(...)` que mora DENTRO do
 * overlay B, e A vem antes de B no arquivo, entao A precisa de
 * `ios-modal-overlay--acima`. Sem isso, A nasce escondido.
 *
 * Esta guarda le o JSX como texto de proposito: nao ha runner de teste no
 * frontend, e o defeito e de ordem no arquivo — coisa que se ve no texto.
 */

import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const RAIZ = resolve(import.meta.dirname, '../../..')
const FRONTEND = join(RAIZ, 'frontend', 'src')
const CLASSE_ACIMA = 'ios-modal-overlay--acima'

function arquivosJsx(dir: string): string[] {
  const achados: string[] = []
  for (const entrada of readdirSync(dir, { withFileTypes: true })) {
    const caminho = join(dir, entrada.name)
    if (entrada.isDirectory()) achados.push(...arquivosJsx(caminho))
    else if (entrada.name.endsWith('.jsx')) achados.push(caminho)
  }
  return achados
}

interface Overlay {
  /** Linha do `<div className="ios-modal-overlay...">`, base 1. */
  linha: number
  /** Ultima linha que ainda conta como "dentro" deste overlay. */
  fim: number
  /** Estados que PRECISAM estar ligados para este overlay aparecer. */
  estados: string[]
  /**
   * Estados que precisam estar DESLIGADOS (`!x` na condicao).
   *
   * Servem para reconhecer par que nunca convive: em Veiculos, o modal de
   * excluir e `deleteTarget && !deleteWarning` e a tela de aviso e
   * `deleteTarget && deleteWarning`. Um liga o outro e se apaga no mesmo
   * gesto — nao ha empilhamento, e acusar isso seria ruido que ensina a
   * ignorar a guarda.
   */
  negados: string[]
  temAcima: boolean
}

/**
 * Nome do setter pela convencao do React: `showActionModal` -> `setShowActionModal`.
 * O painel inteiro segue essa convencao; onde nao seguir, a guarda so deixa de
 * enxergar o par — nunca acusa errado.
 */
const setterDe = (estado: string) => `set${estado[0].toUpperCase()}${estado.slice(1)}`

function lerOverlays(texto: string): Overlay[] {
  const linhas = texto.split('\n')
  const inicios: number[] = []
  linhas.forEach((l, i) => {
    if (l.includes('className="ios-modal-overlay') && l.includes('<div')) inicios.push(i)
  })

  return inicios.map((i, k) => {
    // A condicao esta na linha imediatamente anterior: `{showActionModal && (`.
    const guarda = linhas[i - 1] ?? ''
    const estados: string[] = []
    const negados: string[] = []
    for (const m of guarda.matchAll(/(!?)([a-z][a-zA-Z0-9]*)/g)) {
      if (m[2] === 'length') continue
      ;(m[1] === '!' ? negados : estados).push(m[2])
    }
    return {
      linha: i + 1,
      fim: k + 1 < inicios.length ? inicios[k + 1] : linhas.length,
      estados,
      negados,
      temAcima: linhas[i].includes(CLASSE_ACIMA),
    }
  })
}

describe('sobreposicao de modais', () => {
  it('a classe de camada existe no CSS — sem ela a marcacao nao faz nada', () => {
    const css = readFileSync(join(FRONTEND, 'styles', 'cupertino.css'), 'utf8')
    expect(css).toContain(`.${CLASSE_ACIMA}`)
    // Precisa ficar acima do overlay padrao. Igualar os dois recria o defeito
    // com a aparencia de estar resolvido.
    const padrao = /\.ios-modal-overlay\s*\{[^}]*z-index:\s*(\d+)/.exec(css)
    const acima = new RegExp(`\\.${CLASSE_ACIMA}\\s*\\{[^}]*z-index:\\s*(\\d+)`).exec(css)
    expect(padrao, 'overlay padrao sem z-index declarado').not.toBeNull()
    expect(acima, 'classe de camada sem z-index declarado').not.toBeNull()
    expect(Number(acima![1])).toBeGreaterThan(Number(padrao![1]))
  })

  it('nenhum modal nasce atras do modal que o abre', () => {
    const faltando: string[] = []

    for (const arquivo of arquivosJsx(FRONTEND)) {
      const texto = readFileSync(arquivo, 'utf8')
      const overlays = lerOverlays(texto)
      if (overlays.length < 2) continue

      const linhas = texto.split('\n')
      for (const alvo of overlays) {
        if (alvo.temAcima) continue
        const setters = alvo.estados.map(setterDe)

        for (const outro of overlays) {
          // So interessa quem vem DEPOIS: esse pinta por cima do alvo.
          if (outro.linha <= alvo.linha) continue
          // Par que nunca esta aberto ao mesmo tempo nao empilha.
          const excludentes =
            alvo.negados.some(n => outro.estados.includes(n)) ||
            outro.negados.some(n => alvo.estados.includes(n))
          if (excludentes) continue

          const dentro = linhas.slice(outro.linha - 1, outro.fim).join('\n')
          // `setX(false)` e `setX(null)` FECHAM — contar isso como abertura
          // acusaria todo botao Cancelar.
          const gatilho = setters.find(s =>
            new RegExp(`${s}\\((?!\\s*(?:false|null)\\s*\\))`).test(dentro)
          )
          if (!gatilho) continue

          faltando.push(
            `${arquivo.replace(RAIZ, '').replace(/\\/g, '/')}:${alvo.linha} — ` +
              `o overlay de "${alvo.estados[0]}" e aberto por ${gatilho}() dentro do ` +
              `overlay da linha ${outro.linha}, que pinta por cima dele. ` +
              `Falta a classe ${CLASSE_ACIMA}.`
          )
        }
      }
    }

    expect(faltando, faltando.join('\n')).toEqual([])
  })

  it('a guarda enxerga o defeito — prova com o arquivo que o tinha', () => {
    // Sem esta prova, um erro no leitor de JSX faria a guarda passar sempre, e
    // "0 problemas" seria indistinguivel de "nao sei olhar".
    const comDefeito = [
      '      {showActionModal && (',
      '        <div className="ios-modal-overlay">',
      '          <p>confirmacao</p>',
      '      {showModal && (',
      '        <div className="ios-modal-overlay">',
      '          <select onChange={() => setShowActionModal(true)} />',
    ].join('\n')

    const overlays = lerOverlays(comDefeito)
    expect(overlays).toHaveLength(2)
    expect(overlays[0].temAcima).toBe(false)
    expect(overlays[0].estados).toContain('showActionModal')
    const dentroDoSegundo = comDefeito.split('\n').slice(overlays[1].linha - 1).join('\n')
    expect(dentroDoSegundo).toContain('setShowActionModal(')
  })
})
