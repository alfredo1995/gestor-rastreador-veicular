/**
 * A TRILHA DE PASSOS — "em que ponto da importacao eu estou, e quanto falta".
 *
 * Nasceu em 07/10/2026 juntando as duas trilhas que ja existiam, uma em cada
 * tela de migracao, escritas separado e com desenhos diferentes: a de
 * `BulkImport` tinha quatro caixas sem icone e sem quebra de linha, a de
 * `Migration` tinha cinco com emoji. Duas trilhas diferentes para a mesma
 * ideia, no mesmo item de menu.
 *
 * ─── O que o desenho precisa responder ────────────────────────────────
 *
 * Uma trilha de passos existe para responder tres perguntas de uma olhada, e
 * as duas versoes antigas so respondiam a primeira:
 *
 *   1. onde estou?            — o passo atual, em azul solido
 *   2. o que ja terminei?     — visto verde, nao so "verde claro"; cor sozinha
 *                               nao separa "ja fiz" de "esta liberado"
 *   3. o que ainda vem?       — cinza, com o numero do passo
 *
 * E ela permite VOLTAR: tocar num passo ja concluido e o caminho natural de
 * quem errou o mapeamento e percebeu na revisao. Sem isso a unica saida era o
 * botao "Voltar" no rodape, um passo por vez — e em `Migration`, que tem cinco
 * passos, voltar da migracao para a empresa custava quatro toques e uma
 * rolagem ate o fim da pagina. O passo que ainda NAO foi alcancado continua
 * inerte: pular o mapeamento deixaria a revisao sem colunas.
 *
 * ─── Por que nao e `<button>` ─────────────────────────────────────────
 *
 * Porque `button` no painel tem tamanho fixo (`--btn-altura`, `--btn-corpo`),
 * e a trilha precisa de caixas que crescem com o texto e quebram em duas
 * linhas no celular. Dar tamanho proprio a um `button` e justamente o que a
 * vistoria de UI acusa — e com razao: e assim que o painel acumulou tres
 * tamanhos de botao ao mesmo tempo. Aqui os papeis de acessibilidade sao
 * declarados a mao (`role`, `tabIndex`, teclado) para o passo clicavel.
 */

import { IconeVisto } from './IconesDaMigracao'

/**
 * @param {{n:number, rotulo:string, icone:React.ReactNode}[]} passos
 * @param {number} atual  — o `n` do passo em que a tela esta
 * @param {(n:number)=>void} [aoIr] — se vier, passo CONCLUIDO vira clicavel
 */
export default function PassosDoAssistente({ passos, atual, aoIr }) {
  return (
    <div
      /* GRADE, e nao `flex: 1` em cada caixa. Em flex os cinco passos dividiam
         a largura igualmente e, num celular de 360px, cada um ficava com 64px:
         "Plataforma" virava uma coluna de letras. Com `auto-fit` + minimo de
         150px eles quebram em duas ou tres linhas e cada caixa fica legivel. */
      style={{
        display: 'grid', gap: 8, marginBottom: 20,
        gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
      }}
    >
      {passos.map((p, i) => {
        const feito = atual > p.n
        const agora = atual === p.n
        const podeIr = feito && typeof aoIr === 'function'

        const fundo = agora ? 'var(--color-blue)'
          : feito ? 'rgba(52,199,89,0.12)'
            : 'var(--color-surface-tertiary)'
        const tinta = agora ? '#FFFFFF'
          : feito ? 'var(--color-green)'
            : 'var(--color-text-secondary)'

        return (
          <div
            key={p.n}
            onClick={podeIr ? () => aoIr(p.n) : undefined}
            onKeyDown={podeIr ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); aoIr(p.n) } } : undefined}
            role={podeIr ? 'button' : undefined}
            tabIndex={podeIr ? 0 : undefined}
            title={podeIr ? `Voltar para "${p.rotulo}"` : undefined}
            aria-current={agora ? 'step' : undefined}
            style={{
              display: 'flex', alignItems: 'center', gap: 9, minWidth: 0,
              padding: '10px 12px', borderRadius: 12,
              background: fundo, color: tinta,
              border: `1px solid ${agora ? 'var(--color-blue)' : 'transparent'}`,
              cursor: podeIr ? 'pointer' : 'default',
              /* A sombra separa o passo atual dos outros tambem no tema claro,
                 onde o azul e o cinza tem brilho parecido impresso num print. */
              boxShadow: agora ? '0 2px 8px rgba(0,122,255,0.28)' : 'none',
            }}
          >
            <span
              style={{
                width: 26, height: 26, borderRadius: 999, flexShrink: 0,
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 12.5, fontWeight: 700,
                background: agora ? 'rgba(255,255,255,0.22)'
                  : feito ? 'var(--color-green)' : 'var(--color-surface)',
                color: agora ? '#FFFFFF' : feito ? '#FFFFFF' : 'var(--color-text-tertiary)',
              }}
            >
              {/* Concluido mostra o VISTO; os demais mostram o icone do passo
                  (atual) ou o numero (futuro). O numero so no que ainda nao
                  chegou: ali ele informa "faltam dois", e nos outros dois
                  estados o icone diz mais. */}
              {feito ? <IconeVisto tamanho={15} /> : agora ? p.icone : i + 1}
            </span>
            <span style={{
              fontSize: 13, fontWeight: agora || feito ? 700 : 500,
              minWidth: 0, overflowWrap: 'anywhere', lineHeight: 1.3,
            }}>
              {p.rotulo}
            </span>
          </div>
        )
      })}
    </div>
  )
}
