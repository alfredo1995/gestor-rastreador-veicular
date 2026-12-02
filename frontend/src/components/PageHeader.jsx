// Cabecalho padronizado das paginas. Mostra icone redondo na cor da
// categoria (mesma logica do menu da esquerda) + titulo + subtitulo.
//
// Uso:
//   <PageHeader title="Clientes" icon="🤝" color="green" subtitle="..." />
//
// O `icon` e um EMOJI, nao uma sigla. Ate 01/10/2026 eram duas letras
// ("V" em Veiculos, "FC" em Fluxo de Caixa, "NO" em Notificacoes): sigla
// precisa ser decifrada, e quem nao conhece o sistema nao decifra. Foi a
// QUARTA vez que o dono apontou "letra fazendo papel de icone" — nas tres
// primeiras consertamos os BOTOES, e o cabecalho, que esta no topo de
// toda tela, continuou com a letra.
//
// Mapa de cores compartilhado com o Sidebar (PALETTE local: nao importa
// pra nao acoplar). Se passar uma cor CSS direta (color="#FF3B30") usa.

const PALETTE = {
  blue:   { fg: '#007AFF', bg: 'rgba(0,122,255,0.12)' },
  green:  { fg: '#34C759', bg: 'rgba(52,199,89,0.12)' },
  red:    { fg: '#FF3B30', bg: 'rgba(255,59,48,0.12)' },
  orange: { fg: '#FF9500', bg: 'rgba(255,149,0,0.12)' },
  purple: { fg: '#AF52DE', bg: 'rgba(175,82,222,0.12)' },
  teal:   { fg: '#30B0C7', bg: 'rgba(48,176,199,0.12)' },
  indigo: { fg: '#5856D6', bg: 'rgba(88,86,214,0.12)' },
  pink:   { fg: '#FF2D55', bg: 'rgba(255,45,85,0.12)' },
  cyan:   { fg: '#32ADE6', bg: 'rgba(50,173,230,0.12)' },
  yellow: { fg: '#FFCC00', bg: 'rgba(255,204,0,0.16)' },
}

export default function PageHeader({
  title,
  subtitle,
  icon = '•',
  color = 'blue',
  filled = true,    // true: fundo solido + icone branco, false: tint + icone colorido
  right = null,     // node a direita (botoes, badges)
}) {
  const p = PALETTE[color] ?? { fg: color, bg: color + '20' }
  const iconStyle = filled
    ? { background: p.fg, color: '#FFFFFF' }
    : { background: p.bg, color: p.fg }
  return (
    <div className="app-page-header">
      <div className="app-page-header-icon" style={iconStyle}>
        <span className="app-page-header-icon-letter">{icon}</span>
      </div>
      <div className="app-page-header-text">
        <div className="app-page-header-title">{title}</div>
        {subtitle ? <div className="app-page-header-sub">{subtitle}</div> : null}
      </div>
      {right ? <div className="app-page-header-acoes">{right}</div> : null}
    </div>
  )
}
