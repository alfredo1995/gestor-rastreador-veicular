import { useNavigate } from 'react-router-dom'
import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import SinoDeAvisos from './SinoDeAvisos'

export default function Topbar({ onMenuClick, onToggleCompact, sidebarCompact }) {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [profileOpen, setProfileOpen] = useState(false)
  const profileRef = useRef(null)

  useEffect(() => {
    if (!profileOpen) return
    function onDocClick(e) {
      if (profileRef.current && !profileRef.current.contains(e.target)) setProfileOpen(false)
    }
    function onEsc(e) { if (e.key === 'Escape') setProfileOpen(false) }
    document.addEventListener('mousedown', onDocClick)
    document.addEventListener('keydown', onEsc)
    return () => {
      document.removeEventListener('mousedown', onDocClick)
      document.removeEventListener('keydown', onEsc)
    }
  }, [profileOpen])

  function handleLogout() {
    setProfileOpen(false)
    logout()
    navigate('/login')
  }

  const logoSrc = user?.tenant_logo_url || '/logo-horizontal.svg'
  const logoAlt = user?.tenant_nome || 'RASTOR'
  const perfilLabel = user?.perfil === 'super_admin' ? 'Super Admin' : (user?.perfil || '').replace(/^./, c => c.toUpperCase())
  const initials = (user?.nome || '?').split(/\s+/).slice(0, 2).map(p => p[0] || '').join('').toUpperCase()

  return (
    <header className="app-topbar">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {/* Botao mobile (hamburguer) - so aparece em <=768px via CSS */}
        <button
          onClick={onMenuClick}
          className="hamburger-btn"
          aria-label="Abrir menu"
        >
          <svg width="22" height="22" viewBox="0 0 22 22" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
            <path d="M3 6h16M3 11h16M3 16h16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>

        {/* Botao recolher/expandir sidebar - so aparece em desktop */}
        <button
          id="sidebarCompactBtn"
          onClick={onToggleCompact}
          className="ios-btn ios-btn-plain topbar-compact-btn"
          aria-label={sidebarCompact ? 'Expandir menu lateral' : 'Recolher menu lateral'}
          title={sidebarCompact ? 'Expandir menu lateral' : 'Recolher menu lateral'}
        >
          {sidebarCompact ? '»' : '«'}
        </button>
        <style>{`@media(max-width:768px){#sidebarCompactBtn{display:none!important}}`}</style>
      </div>

      {/* Centro: logo aparece quando sidebar esta recolhida (sumiu da sidebar) */}
      {sidebarCompact && (
        <div className="app-topbar-logo-center" aria-hidden="true">
          <img
            src={logoSrc}
            alt={logoAlt}
            draggable={false}
            onError={(e) => { e.currentTarget.src = '/logo-horizontal.svg' }}
          />
        </div>
      )}

      <div className="app-topbar-actions">
        {/* Sino de avisos — contrato assinado, fatura, lembrete. Fora para
            super_admin: `/notifications` exige tenant e responderia 403. */}
        {user?.perfil !== 'super_admin' && <SinoDeAvisos />}

        {/* Botao perfil */}
        <div ref={profileRef} className="topbar-profile-wrap">
          <button
            type="button"
            className="topbar-profile-btn"
            onClick={() => setProfileOpen(o => !o)}
            aria-haspopup="true"
            aria-expanded={profileOpen}
          >
            <div className="topbar-avatar">{initials}</div>
            <div className="topbar-user-info">
              <span className="user-name">{user?.nome || 'Usuário'}</span>
              <span className="user-perfil">{perfilLabel}</span>
            </div>
            <span className="topbar-chevron" aria-hidden="true">▾</span>
          </button>

          {profileOpen && (
            <div className="topbar-profile-menu" role="menu">
              <div className="topbar-profile-header">
                <div className="topbar-avatar topbar-avatar-lg">{initials}</div>
                <div style={{ minWidth: 0 }}>
                  <div className="topbar-profile-name">{user?.nome || 'Usuário'}</div>
                  <div className="topbar-profile-email">{user?.email || '-'}</div>
                </div>
              </div>

              <div className="topbar-profile-rows">
                <div className="topbar-profile-row">
                  <span>Perfil</span>
                  <span className="topbar-profile-badge">{perfilLabel}</span>
                </div>
                {user?.tenant_nome && (
                  <div className="topbar-profile-row">
                    <span>Empresa</span>
                    <span style={{ fontWeight: 500 }}>{user.tenant_nome}</span>
                  </div>
                )}
                {user?.modo_operacao && (
                  <div className="topbar-profile-row">
                    <span>Modo</span>
                    <span style={{ fontWeight: 500, textTransform: 'capitalize' }}>{user.modo_operacao}</span>
                  </div>
                )}
              </div>

              <div className="topbar-profile-divider" />

              <button
                type="button"
                role="menuitem"
                className="topbar-profile-action"
                onClick={() => { setProfileOpen(false); navigate('/settings') }}
              >
                <span>Configurações</span>
                <span className="topbar-chevron">›</span>
              </button>

              <button
                type="button"
                role="menuitem"
                className="topbar-profile-action danger"
                onClick={handleLogout}
              >
                <span>Sair</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
