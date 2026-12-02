import { useMemo, useState } from 'react'
import PageHeader from '../components/PageHeader'
import ListaEmGrade from '../components/ListaEmGrade'
import { useAuth } from '../contexts/AuthContext'
import { FEATURES, CATEGORIES, STATUS, STATUS_ORDER, CHANGELOG } from '../data/infoUpdates'

// Área "Info / Updates": catálogo vivo de recursos (interno) + vitrine
// comercial (demonstração). Dados vêm de src/data/infoUpdates.js (fonte
// única). Esta tela é só layout — não contém dados de recurso.

const catById = Object.fromEntries(CATEGORIES.map(c => [c.id, c]))

function StatusBadge({ status }) {
  const s = STATUS[status]
  if (!s) return null
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11.5, fontWeight: 700,
      padding: '3px 9px', borderRadius: 20, color: s.fg, background: s.bg, whiteSpace: 'nowrap',
    }}>
      <span style={{ fontSize: 10 }}>{s.ic}</span>{s.label}
    </span>
  )
}

export default function InfoUpdates() {
  const { user } = useAuth()
  const isAdmin = ['admin', 'super_admin'].includes(user?.perfil)

  const [mode, setMode] = useState(isAdmin ? 'interno' : 'comercial')
  const [search, setSearch] = useState('')
  const [cat, setCat] = useState(null)      // id de categoria ou null
  const [stat, setStat] = useState(null)    // chave de status ou null
  const [showChangelog, setShowChangelog] = useState(false)

  const interno = mode === 'interno' && isAdmin

  const counts = useMemo(() => {
    const c = { total: FEATURES.length }
    STATUS_ORDER.forEach(k => { c[k] = FEATURES.filter(f => f.status === k).length })
    return c
  }, [])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return FEATURES.filter(f => {
      if (cat && f.cat !== cat) return false
      if (stat && f.status !== stat) return false
      if (q) {
        const hay = `${f.nome} ${f.tec} ${catById[f.cat]?.nome || ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [search, cat, stat])

  // Agrupa por categoria mantendo a ordem de CATEGORIES
  const grouped = useMemo(() => {
    return CATEGORIES.map(c => ({ cat: c, items: filtered.filter(f => f.cat === c.id) }))
      .filter(g => g.items.length > 0)
  }, [filtered])

  const segBtn = (active) => ({
    padding: '6px 14px', borderRadius: 8, border: 'none', cursor: 'pointer',
    fontSize: 13, fontWeight: 600,
    background: active ? 'var(--color-blue)' : 'transparent',
    color: active ? '#fff' : 'var(--color-text-secondary)',
  })

  return (
    <div className="info-updates">
      <style>{`
        @media print {
          .app-sidebar, .app-topbar, .hamburger-btn, .iu-noprint { display: none !important; }
          .app-main, .app-content { margin: 0 !important; padding: 0 !important; }
          .iu-card { break-inside: avoid; }
        }
        .iu-cat-title { display:flex; align-items:center; gap:10px; margin:26px 0 12px; flex-wrap:wrap; }
        .iu-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(300px,1fr)); gap:12px; }
        /* --color-surface é o token REAL do painel; --color-surface-primary
           era um apelido que só passou a existir em 01/10 e caía no branco
           fixo: cartão branco sobre fundo preto no tema escuro.
           (Sem crases aqui dentro — isto vive numa template string, e uma
            crase no comentário FECHA a string. Foi o que aconteceu.) */
        .iu-card { background:var(--color-surface); border-radius:14px; padding:16px 18px;
                   box-shadow:0 1px 3px rgba(0,0,0,.06),0 2px 8px rgba(0,0,0,.04); border-left:4px solid transparent; }
        .iu-chip { display:inline-flex; align-items:center; gap:6px;
                   padding:6px 12px; border-radius:20px; border:1px solid var(--color-separator); cursor:pointer;
                   font-size:12.5px; font-weight:600; background:transparent; color:var(--color-text-secondary); white-space:nowrap; }
        .iu-chip.active { color:#fff; border-color:transparent; }
        .iu-info { display:inline-flex; align-items:center; gap:5px; padding:3px 10px; border-radius:999px;
                   font-size:12px; font-weight:600; white-space:nowrap;
                   color:var(--color-text-secondary); background:var(--color-surface-tertiary); }
        @media (max-width:640px){ .iu-grid{ grid-template-columns:1fr; } }
      `}</style>

      <PageHeader
        title="Info / Updates"
        subtitle="Catálogo de recursos da plataforma RASTOR — TrackMax Hub"
        icon="📰"
        color="cyan"
        right={
          <div className="iu-noprint" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {/* Interno mostra o que FALTA e a referência técnica; comercial é
                o que se mostra ao cliente. A diferença não é cosmética, por
                isso o nome vem com ícone e não só com o realce de seleção. */}
            {isAdmin && (
              <div style={{ display: 'flex', gap: 2, background: 'var(--color-surface-secondary)', borderRadius: 10, padding: 3 }}>
                <button style={segBtn(mode === 'interno')} onClick={() => setMode('interno')}>🔧 Interno</button>
                <button style={segBtn(mode === 'comercial')} onClick={() => setMode('comercial')}>🤝 Comercial</button>
              </div>
            )}
            <button className="ios-btn ios-btn-sm" onClick={() => window.print()}>🖨️ Imprimir / PDF</button>
          </div>
        }
      />

      {/* Contadores por status (clicáveis para filtrar) */}
      <div className="ios-list-header iu-noprint" style={{ padding: '4px 2px 8px', display: 'flex', alignItems: 'center', gap: 7 }}>
        <span style={{ fontSize: 15 }}>📊</span>Por situação
      </div>
      <div className="iu-noprint" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 18 }}>
        <button className={`iu-chip ${!stat ? 'active' : ''}`} onClick={() => setStat(null)}
          style={!stat ? { background: 'var(--color-blue)' } : undefined}>
          Todos · {counts.total}
        </button>
        {STATUS_ORDER.map(k => (
          <button key={k} className={`iu-chip ${stat === k ? 'active' : ''}`}
            onClick={() => setStat(stat === k ? null : k)}
            style={stat === k ? { background: STATUS[k].fg } : { color: STATUS[k].fg }}>
            <span>{STATUS[k].ic}</span>{STATUS[k].label} · {counts[k]}
          </button>
        ))}
      </div>

      {/* Busca + filtro por categoria */}
      <div className="ios-list-header iu-noprint" style={{ padding: '4px 2px 8px', display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 15 }}>🔎</span>Buscar e filtrar
        {(search || cat || stat) && (
          <span style={{
            display: 'inline-flex', alignItems: 'center', gap: 5,
            padding: '2px 9px', borderRadius: 999, fontSize: 11, fontWeight: 700,
            color: 'var(--color-orange)', background: 'rgba(255,149,0,0.14)',
            textTransform: 'none', letterSpacing: 0,
          }}>mostrando {filtered.length} de {counts.total}</span>
        )}
      </div>
      <div className="iu-noprint" style={{ marginBottom: 6 }}>
        <input
          className="ios-input"
          placeholder="🔍 Buscar recurso..."
          value={search}
          onChange={e => setSearch(e.target.value)}
          style={{ width: '100%', maxWidth: 420, marginBottom: 12 }}
        />
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className={`iu-chip ${!cat ? 'active' : ''}`} onClick={() => setCat(null)}
            style={!cat ? { background: 'var(--color-blue)' } : undefined}>Todas categorias</button>
          {CATEGORIES.map(c => (
            <button key={c.id} className={`iu-chip ${cat === c.id ? 'active' : ''}`}
              onClick={() => setCat(cat === c.id ? null : c.id)}
              style={cat === c.id ? { background: c.color } : { color: c.color }}>
              <span>{c.icon}</span>{c.nome}
            </button>
          ))}
        </div>
      </div>

      {/* Cards agrupados por categoria */}
      {grouped.length === 0 && (
        <div className="ios-empty">
          <div style={{ fontSize: 46, marginBottom: 10, lineHeight: 1 }}>🔍</div>
          <div className="ios-empty-title">Nenhum recurso com estes filtros</div>
          <div className="ios-empty-text">Limpe a busca ou escolha outra categoria.</div>
        </div>
      )}

      {grouped.map(({ cat: c, items }) => (
        <div key={c.id}>
          <div className="iu-cat-title">
            <span style={{
              width: 34, height: 34, borderRadius: 11,
              background: `${c.color}1F`,
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 17,
            }}>{c.icon}</span>
            <h2 style={{ fontSize: 18, fontWeight: 700, margin: 0, color: c.color }}>{c.nome}</h2>
            <span className="iu-info">{items.length}</span>
          </div>
          <div className="iu-grid">
            {items.map(f => (
              <div key={f.id} className="iu-card" style={{ borderLeftColor: STATUS[f.status]?.fg }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start', marginBottom: 8 }}>
                  <div style={{ fontSize: 15.5, fontWeight: 700, lineHeight: 1.25 }}>{f.nome}</div>
                  <StatusBadge status={f.status} />
                </div>
                <div style={{ fontSize: 13.5, color: 'var(--color-text-secondary)', lineHeight: 1.5 }}>{f.tec}</div>

                {/* Pendência: só no modo interno.
                    A cor era `#B25000` fixa — laranja escuro sobre fundo
                    laranja claro, que no tema ESCURO some. O token segue o
                    tema; ver a memória dos 14 tokens fantasma. */}
                {interno && f.falta && (
                  <div style={{
                    marginTop: 10, fontSize: 12.5, lineHeight: 1.45,
                    color: 'var(--color-orange)', background: 'rgba(255,149,0,0.12)',
                    borderLeft: '3px solid var(--color-orange)',
                    borderRadius: 8, padding: '8px 10px',
                  }}>
                    <b>⚠️ Falta p/ 100%:</b> {f.falta}
                  </div>
                )}

                {/* Compatibilidade em CHIPS: onde roda, e com qual aparelho. */}
                {f.compat && (
                  <div style={{ marginTop: 10, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    <span className="iu-info">📲 {f.compat.plataformas}</span>
                    {f.compat.rastreadores && f.compat.rastreadores !== 'N/A' && f.compat.rastreadores !== 'N/A (gestão)' && (
                      <span className="iu-info">📟 {f.compat.rastreadores}</span>
                    )}
                  </div>
                )}

                {/* Referência técnica: só no modo interno */}
                {interno && (
                  <div style={{ marginTop: 10, fontSize: 11, color: 'var(--color-text-tertiary,#8e8e93)', fontFamily: 'monospace', wordBreak: 'break-word' }}>
                    {f.ref} · atualizado {f.atualizado}
                  </div>
                )}
                {!interno && (
                  <div style={{ marginTop: 10, fontSize: 11, color: 'var(--color-text-tertiary,#8e8e93)' }}>
                    Atualizado em {f.atualizado}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      ))}

      {/* Changelog — um CARTÃO por versão, não blocos separados por linha
          fina. A versão mais recente é a que se procura, e ela ganha borda
          azul; as anteriores ficam neutras. */}
      <div style={{ marginTop: 30 }}>
        <div className="ios-list-header iu-noprint" style={{ padding: '4px 2px 8px', display: 'flex', alignItems: 'center', gap: 7 }}>
          <span style={{ fontSize: 15 }}>🗓️</span>Histórico de versões
        </div>
        <button className="ios-btn ios-btn-secondary ios-btn-sm iu-noprint" onClick={() => setShowChangelog(v => !v)}>
          {showChangelog ? '▲ Ocultar changelog' : '▼ Ver changelog'}
        </button>
        {showChangelog && (
          <ListaEmGrade min={340} style={{ marginTop: 14 }}>
            {CHANGELOG.map((v, i) => (
              <div key={i} className="ios-card" style={{
                padding: 14, paddingLeft: 16,
                borderLeft: `4px solid ${i === 0 ? 'var(--color-blue)' : 'var(--color-text-tertiary)'}`,
              }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
                  <span style={{ fontWeight: 700, fontSize: 15 }}>{v.versao}</span>
                  <span className="iu-info">📅 {v.data}</span>
                  {i === 0 && (
                    <span style={{
                      display: 'inline-flex', alignItems: 'center', gap: 5,
                      padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600,
                      color: 'var(--color-blue)', background: 'rgba(0,122,255,0.10)',
                    }}>✨ mais recente</span>
                  )}
                </div>
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, lineHeight: 1.6, color: 'var(--color-text-secondary)' }}>
                  {v.itens.map((it, j) => <li key={j} style={{ marginBottom: 3 }}>{it}</li>)}
                </ul>
              </div>
            ))}
          </ListaEmGrade>
        )}
      </div>
    </div>
  )
}
