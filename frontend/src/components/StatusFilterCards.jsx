// Cards horizontais com contadores por status. Cada card aplica um
// filtro quando clicado. Cor por familia (verde=ativo, vermelho=
// inadimplente, etc). O card ativo ganha borda + tint da cor.
//
// Uso:
//   <StatusFilterCards
//     filters={[{key:'todos', label:'Todos', color:'#007AFF'}, ...]}
//     active="ativo"
//     counts={{todos: 600, ativo: 539, ...}}
//     onChange={(key) => ...}
//   />

const fmtNum = (v) => Number(v ?? 0).toLocaleString('pt-BR')

export default function StatusFilterCards({ filters, active, counts, onChange }) {
  return (
    <div className="status-filter-cards">
      {filters.map((f) => {
        const count = counts?.[f.key] ?? 0
        const isActive = active === f.key
        return (
          <button
            key={f.key}
            type="button"
            onClick={() => onChange(f.key)}
            className={`status-filter-card ${isActive ? 'active' : ''}`}
            style={{ '--card-color': f.color || '#007AFF' }}
          >
            <span className="status-filter-card-label">{f.label}</span>
            <span className="status-filter-card-count">{fmtNum(count)}</span>
          </button>
        )
      })}
    </div>
  )
}
