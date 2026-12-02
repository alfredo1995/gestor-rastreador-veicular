/**
 * SINO DE AVISOS — o aviso que o sistema dava e ninguem via.
 *
 * ─── O defeito concreto, medido em 09/10/2026 ─────────────────────────
 *
 * O contrato #35 da empresa 66 foi assinado pelo cliente as 15:48:33. Cento e
 * vinte e oito milissegundos depois o sistema gravou a notificacao #53,
 * "Contrato #35 assinado" (`registrarChegadaDoContrato`, em
 * `modules/contracts/entrega-do-contrato.ts`). O aviso existia, estava certo,
 * tinha o nome de quem assinou — e **nao aparecia em lugar nenhum**.
 *
 * O unico lugar que mostra `notifications` e a pagina `/notifications`, que
 * fica no fim do menu. Quem opera so descobre que um contrato foi assinado
 * entrando numa tela que nao ha motivo para abrir — que e exatamente a queixa
 * que `entrega-do-contrato.ts` diz ter resolvido ("a empresa so descobria
 * entrando em Contratos emitidos e olhando"). O aviso mudou de tela e
 * continuou invisivel: contrato assinado as 23h de sabado seguia esperando
 * alguem lembrar de conferir.
 *
 * O e-mail para a empresa sai (`enviarEmailsDaAssinatura`), mas depende do
 * SMTP do tenant estar configurado e de alguem ler a caixa. Dentro do painel
 * nao havia nada.
 *
 * ─── Por que um sino, e nao um alerta na tela ─────────────────────────
 *
 * O aviso precisa alcancar quem esta em QUALQUER tela — o contrato e assinado
 * enquanto a pessoa lanca uma despesa ou abre uma OS. Painel no topo de uma
 * pagina so e visto por quem ja esta nela e nao esta rolado para baixo (ver
 * `resposta-fora-do-campo-de-visao`). A barra superior e o unico lugar fixo.
 *
 * ─── O contador nao pode mentir ───────────────────────────────────────
 *
 * O criterio de "nao lida" e `status != 'lido'`, o MESMO que
 * `/notifications/unread-count` usa e o mesmo da pagina. Repetir o criterio
 * aqui com outra redacao faria o cracha e a lista discordarem — foi um dos
 * quatro desencontros que deixaram a pagina de Notificacoes mentindo por
 * semanas (ver o cabecalho de `pages/Notifications.jsx`).
 *
 * ─── Super admin nao tem sino ─────────────────────────────────────────
 *
 * `/notifications` exige `requireTenant`, e super_admin tem `tenant_id` nulo:
 * a chamada responde 403. Sino que so sabe dar erro e pior que sino nenhum,
 * entao ele nao e desenhado para esse perfil.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import api from '../services/api'
import { tempoDecorrido } from '../utils/formatting'

/**
 * De quanto em quanto tempo o sino reconta.
 *
 * Nao ha push: o navegador pergunta. Meio minuto e o intervalo em que o aviso
 * ainda chega "na hora" para quem esta com o painel aberto, sem transformar
 * uma aba esquecida em duas mil chamadas por dia.
 */
const INTERVALO_MS = 30_000

/** Mesma paleta da pagina de Notificacoes — a cor responde "por onde saiu?". */
const COR_DO_CANAL = {
  whatsapp: '#25D366',
  email: '#FF9500',
  sms: '#007AFF',
  sistema: '#5856D6',
}
const corDoAviso = (n) =>
  COR_DO_CANAL[String(n?.canal ?? n?.tipo ?? '').toLowerCase()] ?? '#8E8E93'

/** O criterio unico de nao lida. Ver o cabecalho. */
const naoLida = (n) => n?.status !== 'lido'

/** Quantos cabem no painel sem ele virar a propria pagina de Notificacoes. */
const NO_PAINEL = 6

export default function SinoDeAvisos() {
  const navigate = useNavigate()
  const [aberto, setAberto] = useState(false)
  const [naoLidas, setNaoLidas] = useState(0)
  const [avisos, setAvisos] = useState([])
  const [carregando, setCarregando] = useState(false)
  const caixaRef = useRef(null)

  const recontar = useCallback(async () => {
    try {
      const r = await api.get('/notifications/unread-count')
      setNaoLidas(Number(r.data?.data?.unread ?? 0))
    } catch {
      // Silencio de proposito: perfil sem acesso, sessao expirando ou rede
      // fora do ar nao podem encher a tela de erro vindos de um relogio que
      // dispara sozinho a cada 30 s. O cracha simplesmente nao muda.
    }
  }, [])

  // Conta ao montar e a cada 30 s. O relogio e limpo no desmonte — sem isso,
  // navegar entre telas acumularia um `setInterval` por visita.
  useEffect(() => {
    recontar()
    const t = setInterval(recontar, INTERVALO_MS)
    return () => clearInterval(t)
  }, [recontar])

  // Fecha no clique fora e no Esc, como o menu de perfil ao lado.
  useEffect(() => {
    if (!aberto) return
    function foraDaCaixa(e) {
      if (caixaRef.current && !caixaRef.current.contains(e.target)) setAberto(false)
    }
    function esc(e) { if (e.key === 'Escape') setAberto(false) }
    document.addEventListener('mousedown', foraDaCaixa)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', foraDaCaixa)
      document.removeEventListener('keydown', esc)
    }
  }, [aberto])

  async function abrirPainel() {
    if (aberto) { setAberto(false); return }
    setAberto(true)
    setCarregando(true)
    try {
      /**
       * QUEM FILTRA E O SERVIDOR (`nao_lidas=1`).
       *
       * A primeira versao disto pedia as 20 mais recentes e separava as nao
       * lidas aqui. Medido em producao em 09/10/2026: havia 35 avisos, 12 nao
       * lidos, e entre os 20 mais recentes so 4 — o painel mostrava 4 e
       * ENCOLHIA o cracha de 12 para 4, porque a contagem parcial sobrescrevia
       * a de verdade. Filtrar uma pagina nao responde a pergunta "quais nao
       * li?", responde "quais nao li ENTRE OS 20 QUE EU BAIXEI".
       *
       * O cracha continua vindo so de `/unread-count`, e esta lista nao o
       * toca: sao a mesma definicao, mas uma conta a tabela e a outra traz um
       * punhado. Deixar a segunda corrigir a primeira e como o numero mentia.
       */
      const r = await api.get('/notifications', {
        params: { per_page: NO_PAINEL, nao_lidas: 1 },
      })
      const naoLidos = Array.isArray(r.data?.data) ? r.data.data : []
      // Sem nenhum pendente, o painel mostra os ultimos avisos em vez de uma
      // caixa vazia: quem abriu o sino quer saber o que o sistema andou
      // dizendo, e nao receber "nada aqui" logo depois de marcar tudo lido.
      if (naoLidos.length > 0) {
        setAvisos(naoLidos)
      } else {
        const ultimos = await api.get('/notifications', { params: { per_page: NO_PAINEL } })
        setAvisos(Array.isArray(ultimos.data?.data) ? ultimos.data.data : [])
      }
    } catch {
      setAvisos([])
    } finally {
      setCarregando(false)
    }
  }

  async function abrirAviso(n) {
    setAberto(false)
    // Marca lida antes de navegar, e sem esperar: o aviso ja foi lido no
    // instante em que a pessoa clicou nele, e travar a navegacao numa chamada
    // de rede faria o clique parecer morto.
    if (naoLida(n)) {
      setNaoLidas((v) => Math.max(0, v - 1))
      api.post(`/notifications/${n.id}/read`).catch(() => recontar())
    }
    navigate('/notifications')
  }

  const cracha = naoLidas > 99 ? '99+' : String(naoLidas)

  return (
    <div ref={caixaRef} className="topbar-sino-wrap">
      <button
        type="button"
        className="topbar-sino-btn"
        onClick={abrirPainel}
        aria-haspopup="true"
        aria-expanded={aberto}
        aria-label={naoLidas > 0 ? `Avisos: ${naoLidas} nao lidos` : 'Avisos'}
        title={naoLidas > 0 ? `${naoLidas} aviso(s) nao lido(s)` : 'Avisos'}
      >
        {/* SVG, e nao emoji: 🔔 nao aceita cor e some em fonte sem o glifo —
            ver `emoji-nao-serve-para-icone-com-cor`. */}
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path
            d="M10 2.5a4.5 4.5 0 0 0-4.5 4.5c0 3.2-.9 4.6-1.5 5.3-.3.4 0 1 .5 1h11c.5 0 .8-.6.5-1-.6-.7-1.5-2.1-1.5-5.3A4.5 4.5 0 0 0 10 2.5Z"
            stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"
          />
          <path d="M8 15.5a2 2 0 0 0 4 0" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        {naoLidas > 0 && <span className="topbar-sino-cracha">{cracha}</span>}
      </button>

      {aberto && (
        <div className="topbar-sino-painel" role="menu">
          <div className="topbar-sino-cabecalho">
            <span>Avisos</span>
            {naoLidas > 0 && <span className="topbar-sino-contagem">{naoLidas} não lidos</span>}
          </div>

          {carregando ? (
            <div className="topbar-sino-vazio">Carregando…</div>
          ) : avisos.length === 0 ? (
            <div className="topbar-sino-vazio">Nenhum aviso por aqui.</div>
          ) : (
            avisos.map((n) => {
              const t = tempoDecorrido(n.created_at)
              return (
                <button
                  key={n.id}
                  type="button"
                  role="menuitem"
                  className={`topbar-sino-item${naoLida(n) ? ' nao-lido' : ''}`}
                  style={{ '--cor-do-aviso': corDoAviso(n) }}
                  onClick={() => abrirAviso(n)}
                  title={t.completo}
                >
                  <span className="topbar-sino-ponto" aria-hidden="true" />
                  <span className="topbar-sino-texto">
                    <span className="topbar-sino-assunto">{n.assunto || 'Aviso'}</span>
                    <span className="topbar-sino-mensagem">{n.mensagem || ''}</span>
                  </span>
                  <span className="topbar-sino-quando">{t.curto}</span>
                </button>
              )
            })
          )}

          <button
            type="button"
            role="menuitem"
            className="topbar-sino-rodape"
            onClick={() => { setAberto(false); navigate('/notifications') }}
          >
            Ver todos os avisos
          </button>
        </div>
      )}
    </div>
  )
}
