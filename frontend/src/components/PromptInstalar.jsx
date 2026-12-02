import { useEffect, useState } from 'react'
import { marcaDoDominio } from '../marca-do-dominio'

/**
 * Banner de "Instalar o app" — o popup que convida a pessoa a instalar o PWA.
 *
 * ─── Por que um banner PROPRIO, e nao o do navegador ─────────────────
 * O Chrome parou de mostrar o banner automatico de instalacao em 2019: hoje
 * ele apenas DISPARA o evento `beforeinstallprompt` e deixa o site decidir
 * quando pedir. Sem este componente, a instalacao so aconteceria pelo menu
 * escondido do navegador. Aqui a gente guarda o evento e mostra o convite.
 *
 * ─── Os dois mundos ──────────────────────────────────────────────────
 * ANDROID/Chromium: `beforeinstallprompt` existe. Guardamos o evento e o
 * botao "Instalar" o dispara (exige o service worker passthrough — ver
 * `public/sw.js`). iOS/Safari: o evento NAO existe; a instalacao e sempre
 * manual (Compartilhar -> Adicionar a Tela de Inicio), entao mostramos a
 * instrucao no lugar do botao.
 *
 * Nunca aparece quando ja esta instalado (standalone), e "Agora nao" silencia
 * por duas semanas — um convite que reaparece toda hora vira incomodo.
 *
 * ─── A marca e a do DOMINIO, nao a do RASTOR ─────────────────────────
 * Ate 01/10/2026 este banner dizia "Instalar o app RASTOR" com o icone do
 * RASTOR mesmo no dominio proprio da empresa — logo abaixo de uma tela de
 * login que ja mostrava o logo dela. O atalho instalado NASCIA certo (o
 * manifesto ja e por dominio, ver `marca-do-dominio.js`), e so o convite
 * entregava a marca de outro. Em white-label esse e o detalhe que denuncia
 * tudo, e aqui ele aparecia no momento exato em que se pede confianca.
 *
 * Por isso o nome e o icone saem de `GET /api/marca` — a mesma resposta (e a
 * mesma promessa compartilhada) que a aba e a tela de login ja usam, entao
 * nao ha chamada a mais nem risco das duas discordarem.
 */

const CHAVE_DISPENSA = 'rastor_instalar_dispensado_em'
const DIAS_SILENCIO = 14

/**
 * ─── Nunca nas paginas do CLIENTE FINAL (01/10/2026) ─────────────────
 *
 * O banner era montado na raiz do App e aparecia em TODA pagina — inclusive
 * nas de `/portal/*`, que nao sao do usuario do painel: sao a fatura que o
 * cliente da empresa abre para pagar, o contrato que ele assina, a pesquisa
 * que ele responde, a indicacao que ele preenche.
 *
 * Visto num print em 01/10: no pe de uma fatura em atraso, "Instalar o app
 * RASTOR · Acesso rapido, em tela cheia, direto da sua tela inicial". Convidar
 * quem nao tem conta a instalar um painel de GESTAO e, alem de inutil, pedir
 * uma instalacao no momento em que a pessoa esta decidindo se aquela cobranca
 * e legitima. E o banner ainda cobria o rodape, que e onde ficam o telefone e
 * o e-mail de quem esta cobrando.
 *
 * `/login` continua convidando, de proposito: ali e o usuario do painel.
 */
const CAMINHOS_SEM_CONVITE = ['/portal/']

function ehPaginaDoClienteFinal() {
  return CAMINHOS_SEM_CONVITE.some((c) => window.location.pathname.startsWith(c))
}

function jaInstalado() {
  return window.matchMedia?.('(display-mode: standalone)').matches
    || window.navigator.standalone === true // iOS, quando aberto da tela inicial
}
function ehIOS() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent || '') && !window.MSStream
}
function ehSafari() {
  const ua = navigator.userAgent || ''
  // Chrome/Firefox/Edge no iOS trazem "safari" no UA, mas tem o proprio token.
  return /safari/i.test(ua) && !/crios|fxios|edgios/i.test(ua)
}
function dispensadoRecentemente() {
  const t = Number(localStorage.getItem(CHAVE_DISPENSA) || 0)
  return t && (Date.now() - t) < DIAS_SILENCIO * 86400000
}

export default function PromptInstalar() {
  const [evento, setEvento] = useState(null)   // beforeinstallprompt adiado
  const [visivel, setVisivel] = useState(false)
  const [modo, setModo] = useState(null)        // 'android' | 'ios'
  const [marca, setMarca] = useState(null)

  // Promessa compartilhada com a aba e a tela de login: nao custa chamada nova.
  useEffect(() => { marcaDoDominio().then(setMarca) }, [])

  useEffect(() => {
    if (jaInstalado() || dispensadoRecentemente() || ehPaginaDoClienteFinal()) return

    const aoPrompt = (e) => {
      e.preventDefault()          // guarda para disparar no clique do usuario
      setEvento(e)
      setModo('android')
      setVisivel(true)
    }
    window.addEventListener('beforeinstallprompt', aoPrompt)

    // iOS Safari: sem evento, mostra a instrucao um instante depois para nao
    // competir com o primeiro toque na tela de login.
    let t
    if (ehIOS() && ehSafari()) {
      t = setTimeout(() => { setModo('ios'); setVisivel(true) }, 1800)
    }

    const aoInstalar = () => setVisivel(false)
    window.addEventListener('appinstalled', aoInstalar)

    return () => {
      window.removeEventListener('beforeinstallprompt', aoPrompt)
      window.removeEventListener('appinstalled', aoInstalar)
      clearTimeout(t)
    }
  }, [])

  function dispensar() {
    localStorage.setItem(CHAVE_DISPENSA, String(Date.now()))
    setVisivel(false)
  }

  async function instalar() {
    if (!evento) return
    evento.prompt()
    try { await evento.userChoice } catch { /* a escolha do usuario nao nos cabe */ }
    setEvento(null)
    setVisivel(false)
  }

  if (!visivel) return null

  // Sem dominio proprio (ou com a API fora) continua sendo o RASTOR — que e
  // exatamente o que este banner era antes.
  const proprio = Boolean(marca?.proprio)
  const nome = proprio && marca.nome ? marca.nome : 'RASTOR'
  // `icone_url` e quadrado por contrato (e o mesmo do manifesto); `logo_url` e
  // deitado, entao entra com `contain` para nao sair esticado na caixa de 44.
  const icone = (proprio && (marca.icone_url || marca.logo_url)) || '/icon-192.png'
  const iconeEhLogo = proprio && !marca.icone_url && Boolean(marca.logo_url)

  return (
    <div style={{
      position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 3000,
      padding: '0 12px calc(12px + env(safe-area-inset-bottom))', pointerEvents: 'none',
    }}>
      <div style={{
        maxWidth: 460, margin: '0 auto', pointerEvents: 'auto',
        background: 'var(--color-surface, #fff)', borderRadius: 16,
        boxShadow: '0 8px 30px rgba(0,0,0,0.18)', border: '1px solid var(--color-separator)',
        padding: 14, display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap',
      }}>
        <img
          src={icone}
          alt=""
          width={44}
          height={44}
          style={{ borderRadius: 10, flexShrink: 0, objectFit: iconeEhLogo ? 'contain' : 'cover' }}
        />
        <div style={{ flex: 1, minWidth: 160 }}>
          <div style={{ fontWeight: 700, fontSize: 14 }}>Instalar o app {nome}</div>
          {modo === 'ios' ? (
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 2, lineHeight: 1.45 }}>
              Toque em <strong>Compartilhar</strong> e depois em <strong>Adicionar à Tela de Início</strong>.
            </div>
          ) : (
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 2 }}>
              Acesso rápido, em tela cheia, direto da sua tela inicial.
            </div>
          )}
        </div>
        <div style={{ display: 'flex', gap: 6, flexShrink: 0, marginLeft: 'auto' }}>
          <button onClick={dispensar} className="ios-btn ios-btn-secondary ios-btn-sm">Agora não</button>
          {modo === 'android' && (
            <button onClick={instalar} className="ios-btn ios-btn-primary ios-btn-sm">Instalar</button>
          )}
        </div>
      </div>
    </div>
  )
}
