/**
 * O CHIP — a pilula colorida que carrega UM dado de destaque dentro do cartao.
 *
 * Existia copiado em varias telas e, dentro das de migracao, como um `ChipM`
 * escrito no meio de `Migration.jsx`. Promovido a componente em 07/10/2026,
 * quando as duas telas de migracao passaram a usar o mesmo vocabulario.
 *
 * ─── O chip nao e um rotulo generico ──────────────────────────────────
 *
 * Ele e CARO: colorido, arredondado e com fundo proprio, puxa o olho antes de
 * qualquer texto do cartao. Por isso vale para o que se procura — "quantos
 * registros", "qual plataforma", "para qual tabela vai" — e nao para repetir
 * campo por campo do cadastro. Um cartao com seis chips cinza iguais nao
 * destaca nada: era exatamente o estado da revisao de importacao ate hoje, e
 * o que o dono apontou no print. Campo de cadastro usa `DadoDeFicha`, que
 * separa rotulo de valor; chip usa-se para o que decide.
 *
 * ─── Por que `icone` e um NO, e nao um emoji ──────────────────────────
 *
 * Porque emoji nao aceita cor: dentro de um chip verde o 📍 sai vermelho e o
 * 💰 amarelo, entao cada chip ficava com duas cores brigando — a da
 * informacao e a que a fonte do sistema escolheu. Os desenhos de
 * `IconesDaMigracao`/`IconesDeCampo` usam `currentColor` e ficam da cor do
 * chip, nos dois temas.
 */

/**
 * As cores aceitas, em portugues e em ingles.
 *
 * Os dois nomes porque o painel mistura as duas grafias (`cor="green"` no
 * `PageHeader`, `cor="verde"` nas telas novas), e um chip que recebe o nome
 * "errado" nao pode cair numa cor QUALQUER: cairia no cinza e o aviso
 * vermelho sairia neutro, sem erro nenhum para acusar. Essa familia de defeito
 * ja custou cor de marca trocada antes.
 */
const CORES = {
  azul:      { cor: '#007AFF', fundo: 'rgba(0,122,255,0.10)' },
  verde:     { cor: '#34C759', fundo: 'rgba(52,199,89,0.14)' },
  laranja:   { cor: '#FF9500', fundo: 'rgba(255,149,0,0.14)' },
  vermelho:  { cor: '#FF3B30', fundo: 'rgba(255,59,48,0.12)' },
  roxo:      { cor: '#AF52DE', fundo: 'rgba(175,82,222,0.12)' },
  cinza:     { cor: 'var(--color-text-secondary)', fundo: 'var(--color-surface-tertiary)' },
}
CORES.blue = CORES.azul
CORES.green = CORES.verde
CORES.orange = CORES.laranja
CORES.red = CORES.vermelho
CORES.purple = CORES.roxo
CORES.gray = CORES.cinza

export default function ChipDeCartao({ cor = 'cinza', icone, title, truncar = false, children }) {
  const c = CORES[cor] ?? CORES.cinza
  return (
    <span
      title={title}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 5,
        padding: '3px 10px', borderRadius: 999,
        fontSize: 12, fontWeight: 600, lineHeight: 1.4,
        color: c.cor, background: c.fundo,
        /* `truncar` so onde o conteudo e IMPREVISIVEL — o exemplo da celula da
           planilha, que pode trazer um endereco inteiro. Nos demais o chip
           quebra junto com o cartao: teto fixo em chip de texto conhecido
           cortava "Proposta enviada" no meio num cartao estreito. */
        ...(truncar
          ? { maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
          : { maxWidth: '100%', overflowWrap: 'anywhere' }),
      }}
    >
      {icone && <span style={{ display: 'inline-flex', flexShrink: 0 }}>{icone}</span>}
      {children}
    </span>
  )
}
