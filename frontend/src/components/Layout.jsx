import { useState, useCallback, useEffect } from 'react'
import { Outlet, useLocation, Link } from 'react-router-dom'
import Sidebar, { rotaLiberada } from './Sidebar'
import { useAuth } from '../contexts/AuthContext'
import Topbar from './Topbar'
import ScrollEdgeButtons from './ScrollEdgeButtons'
import AvisoDeLimiteDoPlano from './AvisoDeLimiteDoPlano'

const COMPACT_KEY = 'rastor.sidebar.compact'

function loadCompact() {
  try { return localStorage.getItem(COMPACT_KEY) === 'true' } catch { return false }
}

/** O que aparece no lugar de uma tela fora do acesso da conta. */
function SemAcesso() {
  return (
    <div className="ios-card" style={{ maxWidth: 520, margin: '60px auto', padding: 28, textAlign: 'center' }}>
      <h2 style={{ margin: '0 0 8px', fontSize: 20 }}>Sem acesso a esta tela</h2>
      <p style={{ color: 'var(--color-text-secondary)', fontSize: 14, margin: '0 0 16px' }}>
        Seu usuário não tem permissão para esta área. Se precisar dela, peça ao administrador
        da sua empresa para liberar em Usuários › Permissões.
      </p>
      <Link to="/" className="ios-btn ios-btn-primary">Voltar ao início</Link>
    </div>
  )
}

export default function Layout() {
  const { user } = useAuth()
  const { pathname } = useLocation()
  const liberada = rotaLiberada(user, pathname)
  // sidebarOpen: drawer mobile (<=768px). sidebarCompact: modo recolhido (desktop).
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [sidebarCompact, setSidebarCompact] = useState(loadCompact)

  /**
   * No CELULAR o menu nunca e "recolhido" — ele e um drawer que abre inteiro.
   *
   * ─── O defeito de 01/10/2026, e por que ele parecia outra coisa ───────
   * `compact` e preferencia de DESKTOP e vive no `localStorage`, que o celular
   * le igual. Quem recolheu o menu no computador abria o painel no telefone e
   * via o menu SEM OS TITULOS das categorias (CRM, DISPOSITIVOS, CADASTROS) e
   * com todas elas expandidas ao mesmo tempo: uma pilha de caixas cinzas sem
   * cabecalho, que o dono descreveu como "tudo virou um submenu".
   *
   * O CSS ja tentava consertar isso em `@media (max-width: 768px)`, devolvendo
   * `display: revert` ao titulo — mas quem decide DESENHAR o titulo e o JSX
   * (`section.title && !compact`), e o CSS nao tem como reverter um elemento
   * que nunca foi renderizado. Folha de estilo nao conserta decisao de
   * componente: a largura precisa chegar ate quem decide.
   */
  const [ehCelular, setEhCelular] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 768px)').matches
  )
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 768px)')
    const aoMudar = (e) => setEhCelular(e.matches)
    // Girar o aparelho muda a largura sem recarregar a pagina; sem o `change`
    // o menu ficaria no modo da orientacao em que a pagina abriu.
    mq.addEventListener('change', aoMudar)
    return () => mq.removeEventListener('change', aoMudar)
  }, [])

  const toggleCompact = useCallback(() => {
    setSidebarCompact(v => {
      const next = !v
      // localStorage bloqueado (navegacao privada, politica do navegador):
      // a preferencia nao persiste, mas a tela nao pode quebrar por isso.
      try { localStorage.setItem(COMPACT_KEY, String(next)) } catch { /* preferencia nao persiste */ }
      return next
    })
  }, [])

  return (
    <div className="app-layout">
      <Sidebar
        open={sidebarOpen}
        compact={sidebarCompact && !ehCelular}
        onClose={() => setSidebarOpen(false)}
      />
      <main className={`app-main ${sidebarCompact ? 'sidebar-compact' : ''}`}>
        <Topbar
          onMenuClick={() => setSidebarOpen(!sidebarOpen)}
          onToggleCompact={toggleCompact}
          sidebarCompact={sidebarCompact}
        />
        <div className="app-content">
          {liberada ? <Outlet /> : <SemAcesso />}
        </div>
      </main>
      {/* Fica no Layout, e nao em cada tela: o problema e da rolagem da pagina,
          nao de uma listagem — vale igual em Veiculos, Clientes, Faturas e em
          qualquer relatorio comprido. Fora do <main> para o `position: fixed`
          nao depender de nenhum ancestral com transform ou overflow. */}
      <ScrollEdgeButtons />
      {/* Também fora do <main>, e pelo mesmo motivo do de cima: estourar o
          plano não é assunto de uma tela. A pessoa cadastra a placa 102 em
          Veículos, e é ali que ela precisa saber — não só no Dashboard, que
          ela pode passar a semana sem abrir. O componente decide sozinho se
          aparece (perfil, estouro, e se já foi dispensado hoje). */}
      <AvisoDeLimiteDoPlano />
    </div>
  )
}
