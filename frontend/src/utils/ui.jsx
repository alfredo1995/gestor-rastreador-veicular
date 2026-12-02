/* eslint-disable react-refresh/only-export-components --
 * `utils/ui.jsx` e, por desenho, o lugar das ajudas de interface: exporta
 * componente (`Toast`) e funcao (`getStatusBadge`) lado a lado. Foi criado
 * assim na v5.5.1 justamente para ser UMA fonte; separar desfaria isso.
 */
import { STATUS_BADGE_MAP } from './formatting'

export function getStatusBadge(status) {
  const s = status || 'ativo'
  const label = String(s).replace(/_/g, ' ').toUpperCase()
  return <span className={`ios-badge ${STATUS_BADGE_MAP[s] || 'ios-badge-gray'}`}>{label}</span>
}

export function Toast({ message }) {
  if (!message) return null
  return (
    <div style={{
      position: 'fixed', bottom: 30, left: '50%', transform: 'translateX(-50%)',
      background: 'rgba(0,0,0,0.8)', color: '#fff', padding: '10px 24px',
      borderRadius: 20, fontSize: 14, fontWeight: 500, zIndex: 9999,
    }}>
      {message}
    </div>
  )
}
