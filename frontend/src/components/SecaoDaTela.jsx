/**
 * O CABECALHO DE SECAO — icone, titulo, uma linha de explicacao e a acao.
 *
 * O padrao ja existia no painel em duas formas: `ios-list-header` com um emoji
 * colado no titulo (as telas antigas) e um `SecaoM` escrito dentro de
 * `Migration.jsx`, que ninguem mais alcancava. Este arquivo e o `SecaoM`
 * promovido a componente, com o emoji trocado por desenho.
 *
 * A DESCRICAO nao e enfeite: nas telas de migracao cada passo escreve por cima
 * de dado real de uma empresa, e a frase e onde se avisa disso ANTES do botao
 * ("a base lida entra NESTA empresa", "a partir daqui o dado e escrito e nao
 * ha desfazer"). Aviso que mora depois do clique nao e aviso.
 */

/**
 * @param {React.ReactNode} icone     — desenho de `IconesDaMigracao`/`IconesDeCampo`
 * @param {string} titulo
 * @param {React.ReactNode} [descricao] — a linha que explica o passo
 * @param {React.ReactNode} [acao]      — botao a direita (ler, reler, limpar)
 */
export default function SecaoDaTela({ icone, titulo, descricao, acao }) {
  return (
    <div
      className="ios-list-header"
      /* `flexWrap` com `space-between`: sem ele o titulo ocupa a largura e
         empurra o botao da direita para fora da tela no celular — e o botao
         da direita destas secoes e o que FAZ o passo (ler as tabelas). */
      style={{
        padding: '4px 2px 8px', display: 'flex', alignItems: 'flex-start',
        gap: 8, flexWrap: 'wrap', justifyContent: 'space-between',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, flex: '1 1 240px', minWidth: 0 }}>
        <span style={{ display: 'inline-flex', flexShrink: 0, marginTop: 1 }}>{icone}</span>
        <span style={{ minWidth: 0 }}>
          {titulo}
          {descricao && (
            <span style={{
              display: 'block', marginTop: 3, fontSize: 12, fontWeight: 400,
              textTransform: 'none', letterSpacing: 0, lineHeight: 1.45,
              color: 'var(--color-text-secondary)',
            }}>{descricao}</span>
          )}
        </span>
      </div>
      {acao}
    </div>
  )
}
