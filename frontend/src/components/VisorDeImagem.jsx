/**
 * VER A FOTO DE PERTO — a miniatura não é a prova, é o índice dela.
 *
 * Pedido do dono em 06/10/2026, abrindo uma ordem concluída na auditoria:
 * "preciso conseguir visualizar a foto quando clico nela". As fotos da
 * instalação apareciam em miniaturas de 150px, e era exatamente ali que elas
 * não serviam para nada: a foto existe para provar o estado do veículo — um
 * para-choque já amassado, a etiqueta do rastreador, o chicote ligado —, e
 * nada disso se enxerga num quadrado de 150 pixels. Quem precisava conferir
 * clicava, não acontecia nada, e a conferência parava ali.
 *
 * O visor é LEITURA: amplia, mostra a legenda e fecha. Não remove, não
 * substitui, não edita — em ordem encerrada isso é proibido, e em ordem aberta
 * já existe o botão "Remover" na própria miniatura.
 *
 * Três saídas de propósito (Esc, clique no fundo, botão ✕): o visor cobre a
 * tela inteira, e tela cheia sem saída óbvia é o mesmo que tela travada.
 */
import { useEffect } from 'react'
import { createPortal } from 'react-dom'

export default function VisorDeImagem({ src, legenda, aoFechar }) {
  // Esc fecha. O `keydown` vai no documento porque o foco pode estar em
  // qualquer lugar da página embaixo — prender o foco no visor seria mais
  // correto, mas o custo aqui é alto e o ganho é só para quem navega por
  // teclado dentro de um modal que não tem nenhum campo.
  useEffect(() => {
    const aoTeclar = (e) => { if (e.key === 'Escape') aoFechar() }
    document.addEventListener('keydown', aoTeclar)
    return () => document.removeEventListener('keydown', aoTeclar)
  }, [aoFechar])

  if (!src) return null

  // `createPortal` para o `body`: o visor nasce DENTRO do detalhe da ordem, que
  // é um overlay com `z-index: 1000` e, por ser `position: fixed` com
  // `z-index`, cria contexto de empilhamento próprio. Filho com z-index maior
  // continuaria preso a esse contexto — o mesmo erro de camada que em 21/08
  // abriu a confirmação de Chips ATRÁS do formulário que a chamou.
  return createPortal(
    <div
      onClick={(e) => { if (e.target === e.currentTarget) aoFechar() }}
      style={{
        position: 'fixed', inset: 0, zIndex: 2000,
        // Fundo quase preto, e não o cinza dos modais: o que se julga aqui é a
        // IMAGEM, e qualquer luz em volta falseia o que a foto mostra.
        background: 'rgba(0,0,0,0.88)',
        display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center', gap: 12, padding: 16,
      }}
    >
      {/* O botao usa o tamanho do painel (`.ios-btn` -> `--btn-altura`,
          `--btn-corpo`). Escrever altura e corpo proprios aqui foi a primeira
          tentativa, e a vistoria do padrao de UI reprovou na hora: tamanho de
          botao mora no CSS, em tres variaveis, justamente para nao haver dois
          tamanhos de redondo na mesma tela. O que sobra no `style` e cor e
          posicao — que sao desta tela, e nao do padrao. */}
      <button
        type="button"
        className="ios-btn ios-nav-seta"
        onClick={aoFechar}
        title="Fechar (Esc)"
        aria-label="Fechar"
        style={{
          position: 'absolute', top: 14, right: 16,
          border: '1px solid rgba(255,255,255,0.35)',
          background: 'rgba(0,0,0,0.45)', color: '#FFFFFF',
        }}
      >✕</button>

      <img
        src={src}
        alt={legenda || 'Foto ampliada'}
        onClick={(e) => e.stopPropagation()}
        style={{
          maxWidth: 'min(1100px, 94vw)', maxHeight: '82vh',
          objectFit: 'contain', borderRadius: 10,
          // Fundo branco atrás da imagem: assinatura é PNG com fundo
          // transparente, e traço preto sobre fundo preto é folha em branco.
          background: '#FFFFFF',
        }}
      />

      {legenda && (
        <div style={{
          color: '#FFFFFF', fontSize: 13, textAlign: 'center',
          maxWidth: 'min(1100px, 94vw)', overflowWrap: 'anywhere',
        }}>{legenda}</div>
      )}
    </div>,
    document.body,
  )
}
