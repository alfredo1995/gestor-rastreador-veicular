/**
 * UM DADO DENTRO DE UM CARTAO — rotulo pequeno em cima, valor embaixo.
 *
 * E a peca que substitui o `Rotulo: valor` escrito em linha, e a diferenca
 * entre as duas formas aparece quando o cartao tem seis campos:
 *
 *   antes   [Nome: ANA PAULA RIBEIRO] [Telefone: (43) 3322-1190] [E-mail: ...]
 *   agora   NOME                      TELEFONE                   E-MAIL
 *           Ana Paula Ribeiro         (43) 3322-1190             ana@...
 *
 * Na primeira forma o rotulo e o valor tem o mesmo peso e a mesma cor, e o
 * olho nao sabe qual dos dois ler — num cartao de revisao de importacao, onde
 * se confere cem linhas contra a planilha aberta ao lado, a palavra "Nome:"
 * repetida cem vezes e tudo o que se enxerga. Com o rotulo em caixa alta,
 * pequeno e cinza, o que salta e o VALOR, que e o que se esta conferindo.
 *
 * O desenho e o mesmo da ficha do Indicador e da do Ponto de Instalacao
 * (`Indicadores.jsx`, 07/10/2026): duas fichas do painel com o mesmo formato
 * se leem sem reaprender nada.
 *
 * Campo vazio mostra travessao em vez de sumir: numa conferencia, o buraco
 * informa — "esta linha nao trouxe telefone" e exatamente o que se precisa ver
 * antes de gravar 300 contatos.
 */

const ROTULO = {
  fontSize: 11, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase',
  color: 'var(--color-text-secondary)',
  display: 'flex', alignItems: 'center', gap: 5,
  /* O rotulo e curto por natureza, mas "E-MAIL SECUNDARIO" num cartao de
     320px passa de uma linha. Sem a quebra ele vazava por cima do vizinho. */
  overflowWrap: 'anywhere', lineHeight: 1.3,
}

export default function Dado({ icone, rotulo, children, title }) {
  return (
    <div style={{ minWidth: 0 }} title={title}>
      <div style={ROTULO}>
        {icone && <span style={{ display: 'inline-flex', flexShrink: 0 }}>{icone}</span>}
        {rotulo}
      </div>
      <div style={{
        fontSize: 14, marginTop: 2, lineHeight: 1.35,
        /* `anywhere`: chassi, ICCID e IMEI sao sequencias de 17 a 20 digitos
           sem espaco nenhum, e dentro de uma coluna de 150px elas empurravam
           a largura do cartao inteiro. */
        overflowWrap: 'anywhere',
      }}>
        {children === '' || children == null ? <span style={{ color: 'var(--color-text-tertiary)' }}>—</span> : children}
      </div>
    </div>
  )
}

/**
 * A grade onde os dados ficam: duas a tres colunas no desktop, uma no celular.
 *
 * `auto-fit` com minimo, e nao numero fixo de colunas: o mesmo cartao aparece
 * numa grade de 320px (listagem) e numa ficha de 580px (modal), e com colunas
 * fixas a versao estreita cortava o valor no meio.
 */
export function GradeDeDados({ minimo = 140, children }) {
  return (
    <div style={{
      display: 'grid', gap: 12,
      gridTemplateColumns: `repeat(auto-fit, minmax(${minimo}px, 1fr))`,
    }}>
      {children}
    </div>
  )
}
