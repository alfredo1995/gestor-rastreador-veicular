/**
 * Seletor com busca, para listas que não cabem num `<select>`.
 *
 * ─── Por que não `<select>` e por que não `<datalist>` ────────────────
 *
 * A empresa em produção tem 110 clientes e 403 veículos. Um `<select>` nativo
 * com 403 opções obriga a rolar procurando a placa, e no celular vira uma roda
 * gigante — foi o que a tela de Ordens de Serviço passou a ter quando trocou
 * os campos de ID numérico por seleção.
 *
 * `<datalist>` resolveria em duas linhas e não serve: o Safari não filtra
 * enquanto se digita, o Firefox exige clique para abrir, e nenhum dos dois
 * deixa estilizar. Um campo que funciona em um navegador e não em outro é pior
 * do que um campo feio que funciona nos dois.
 *
 * ─── O que ele garante ────────────────────────────────────────────────
 *
 * O valor só muda quando alguém ESCOLHE um item da lista. Digitar texto solto
 * não seleciona nada — sem isso, o operador digitaria meio nome, salvaria, e o
 * formulário mandaria vazio sem avisar.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { casaTermo } from '../utils/buscaLocal'

/** Quantos itens a lista mostra de uma vez.
 *
 *  Existe para a lista não travar a tela com 403 nós no DOM — mas o teto NÃO
 *  pode ser mudo: ver o rodapé lá embaixo. */
const TETO = 50

export default function SeletorComBusca({
  itens,                 // [{ valor, rotulo, detalhe? }]
  valor,                 // valor escolhido (ou '')
  aoEscolher,
  placeholder = 'Digite para buscar',
  vazio = 'Nenhum resultado',
  desabilitado = false,
  obrigatorio = false,
  id,
}) {
  const [busca, setBusca] = useState('')
  const [aberto, setAberto] = useState(false)
  const [destacado, setDestacado] = useState(0)
  const [lugarDaLista, setLugarDaLista] = useState(null)
  const caixa = useRef(null)
  const lista = useRef(null)

  const escolhido = useMemo(
    () => itens.find((i) => String(i.valor) === String(valor)) ?? null,
    [itens, valor]
  )

  // Fecha ao clicar fora. Sem isso a lista fica aberta por cima do resto do
  // formulário e o operador não consegue chegar no campo de baixo.
  //
  // A lista mora FORA desta caixa (ver `lugarDaLista`), então ela precisa ser
  // excluída à mão: sem isso, clicar num item seria "clicar fora".
  useEffect(() => {
    function fora(e) {
      const dentro = caixa.current?.contains(e.target) || lista.current?.contains(e.target)
      if (!dentro) setAberto(false)
    }
    document.addEventListener('mousedown', fora)
    return () => document.removeEventListener('mousedown', fora)
  }, [])

  /*
    ONDE A LISTA APARECE — e por que ela não é mais filha do campo.

    Medido na tela em 09/10/2026, em Montar Veículo: a seção "🚗 Veículo" tem
    UMA linha só, e `.ios-list` é `overflow: hidden` (é o que arredonda os
    cantos). A lista, que era `position: absolute` dentro do campo, saía da
    seção e era CORTADA — sobrava uma tira de 8px embaixo do campo, com cara
    de lista vazia. Em Veículos o mesmo código parecia certo só porque havia
    linhas suficientes abaixo para a lista caber dentro da caixa.

    A saída é tirar a lista do fluxo: ela vai para o `<body>` com
    `position: fixed`, medida a partir do campo. Nenhum ancestral pode
    recortá-la, nem a seção, nem o modal.
  */
  const medirLugar = useCallback(() => {
    const r = caixa.current?.getBoundingClientRect()
    if (!r) return
    const folgaAbaixo = window.innerHeight - r.bottom - 8
    const folgaAcima = r.top - 8
    // Abre para CIMA quando embaixo não cabe nada útil — num modal rolado até
    // o fim, o campo fica colado no rodapé e a lista ficaria fora da janela.
    const paraCima = folgaAbaixo < 160 && folgaAcima > folgaAbaixo
    setLugarDaLista({
      esquerda: r.left,
      largura: r.width,
      topo: paraCima ? undefined : r.bottom + 4,
      base: paraCima ? window.innerHeight - r.top + 4 : undefined,
      altura: Math.max(120, Math.min(260, paraCima ? folgaAcima : folgaAbaixo)),
    })
  }, [])

  /* A medida nasce no ABRIR, e não num efeito: o que se mede é a caixa de
     fora, que já está na tela e não muda de lugar quando a lista aparece. */
  const abrir = useCallback(() => {
    medirLugar()
    setAberto(true)
  }, [medirLugar])

  useEffect(() => {
    if (!aberto) return undefined
    // `capture` porque quem rola é o corpo do modal, e não a janela: sem isso
    // a lista ficaria parada no ar enquanto o formulário desliza por baixo.
    window.addEventListener('scroll', medirLugar, true)
    window.addEventListener('resize', medirLugar)
    return () => {
      window.removeEventListener('scroll', medirLugar, true)
      window.removeEventListener('resize', medirLugar)
    }
  }, [aberto, medirLugar])

  /*
    `casaTermo` e não `includes`: a lista de clientes mistura documento com
    máscara e sem ela (`11.333.448/0001-43` ao lado de `52000277055`), e com
    `includes` metade dos clientes só é achada de um jeito. Ver
    `utils/buscaLocal.js` — as regras são as mesmas que a busca do servidor
    aprendeu em 08/10/2026.
  */
  const { filtrados, escondidos } = useMemo(() => {
    const casam = busca.trim()
      ? itens.filter((i) => casaTermo(busca, [i.rotulo, i.detalhe]))
      : itens
    // Conta o que ficou de fora em vez de cortar calado: lista cortada em
    // silêncio parece completa, e o item na posição 51 some sem sinal — que é
    // exatamente o "não existe" que a busca veio desfazer.
    return { filtrados: casam.slice(0, TETO), escondidos: Math.max(0, casam.length - TETO) }
  }, [itens, busca])

  function escolher(item) {
    aoEscolher(item ? String(item.valor) : '')
    setBusca('')
    setAberto(false)
  }

  function teclado(e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); abrir(); setDestacado((d) => Math.min(d + 1, filtrados.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setDestacado((d) => Math.max(d - 1, 0)) }
    else if (e.key === 'Enter' && aberto) { e.preventDefault(); if (filtrados[destacado]) escolher(filtrados[destacado]) }
    else if (e.key === 'Escape') { setAberto(false) }
  }

  return (
    <div ref={caixa} style={{ position: 'relative' }}>
      {escolhido && !aberto ? (
        <div
          className="ios-input"
          /*
            Sem `flex-wrap`: o "×" tem de ficar NA LINHA do nome.

            Com `wrap`, quem decidia era a largura hipotética do texto — e
            "BEATRIZ GOMES QUEIROZ — 52000277055" não cabe, então o botão de
            limpar descia para uma linha própria, com cara de campo quebrado.
            Quem segura isso é a `flex-basis: 0` do texto (ver
            [[flex-wrap-decide-pela-base]]): ele encolhe e vira reticências
            em vez de empurrar o irmão para baixo.
          */
          style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            gap: 8, cursor: desabilitado ? 'not-allowed' : 'pointer',
            opacity: desabilitado ? 0.5 : 1,
          }}
          onClick={() => { if (!desabilitado) { abrir(); setDestacado(0) } }}
        >
          <span style={{
            flex: '1 1 0', minWidth: 0,
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>
            {escolhido.rotulo}
            {escolhido.detalhe && (
              <span style={{ color: 'var(--color-text-secondary)' }}> — {escolhido.detalhe}</span>
            )}
          </span>
          <button className="ios-btn"
            type="button"
            aria-label="Limpar seleção"
            onClick={(e) => { e.stopPropagation(); escolher(null) }}
            style={{
              flexShrink: 0,
              border: 'none', background: 'none', cursor: 'pointer', color: 'var(--color-text-secondary)',
            }}
          >×</button>
        </div>
      ) : (
        <input
          id={id}
          className="ios-input"
          value={busca}
          disabled={desabilitado}
          placeholder={placeholder}
          autoComplete="off"
          onChange={(e) => { setBusca(e.target.value); abrir(); setDestacado(0) }}
          onFocus={abrir}
          onKeyDown={teclado}
        />
      )}

      {/* O campo escondido carrega a validação nativa do formulário: sem ele,
          `required` não teria em que se apoiar, já que o visível some quando há
          escolha. */}
      {obrigatorio && (
        <input
          tabIndex={-1}
          required
          value={valor ?? ''}
          onChange={() => {}}
          style={{ position: 'absolute', opacity: 0, height: 0, width: 0, pointerEvents: 'none' }}
        />
      )}

      {aberto && !desabilitado && lugarDaLista && createPortal(
        <ul
          ref={lista}
          role="listbox"
          style={{
            /* `fixed` e no <body>: nenhum ancestral pode recortar a lista.
               O z-index passa do modal (1000 no `.ios-modal`) de proposito —
               a lista nasce de um campo que esta DENTRO dele. */
            position: 'fixed', zIndex: 2000,
            left: lugarDaLista.esquerda, width: lugarDaLista.largura,
            top: lugarDaLista.topo, bottom: lugarDaLista.base,
            maxHeight: lugarDaLista.altura, overflowY: 'auto',
            listStyle: 'none', padding: 4, margin: 0,
            background: 'var(--color-surface)', border: '1px solid var(--color-separator)',
            borderRadius: 10, boxShadow: '0 8px 24px rgba(0,0,0,0.18)',
          }}
        >
          {filtrados.length === 0 && (
            <li style={{ padding: '8px 10px', fontSize: 14, color: 'var(--color-text-secondary)' }}>{vazio}</li>
          )}
          {filtrados.map((i, idx) => (
            <li
              key={i.valor}
              role="option"
              aria-selected={idx === destacado}
              onMouseEnter={() => setDestacado(idx)}
              onMouseDown={(e) => { e.preventDefault(); escolher(i) }}
              style={{
                padding: '8px 10px', borderRadius: 7, cursor: 'pointer', fontSize: 14,
                background: idx === destacado ? 'var(--color-surface-secondary)' : 'transparent',
              }}
            >
              <div>{i.rotulo}</div>
              {i.detalhe && (
                <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>{i.detalhe}</div>
              )}
            </li>
          ))}
          {/* O teto que se anuncia. Sem esta linha, quem procura um cliente
              que caiu na posição 51 recebe uma lista com cara de resposta
              completa e conclui que ele não está cadastrado. */}
          {escondidos > 0 && (
            <li
              aria-live="polite"
              style={{
                padding: '8px 10px', fontSize: 12, color: 'var(--color-text-secondary)',
                borderTop: '1px solid var(--color-separator)', marginTop: 4,
              }}
            >
              Mostrando {TETO} de {TETO + escondidos} — escreva mais para estreitar a busca.
            </li>
          )}
        </ul>,
        document.body
      )}
    </div>
  )
}
