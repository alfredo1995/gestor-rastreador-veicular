/**
 * V — A CONVERSA DE UM CHAMADO: a abertura e cada resposta, em ordem.
 *
 * Pedido do dono em 26/09/2026: depois que o técnico ou o instalador manda a
 * mensagem, saber QUAL foi a tratativa dada. Até aqui a tela de Suporte só
 * RESPONDIA (botão R, uma caixa de texto) e nunca mostrava o que já tinha
 * sido respondido: quem abria o chamado de novo não via a conversa, e
 * respondia outra vez a mesma coisa.
 *
 * Cada mensagem traz o autor e o PERFIL dele — "técnico", "suporte" —, porque
 * a pergunta de quem abre esta tela é "quem respondeu, e o quê", e o nome
 * sozinho não diz de que lado a pessoa está.
 */
import { useCallback, useEffect, useState } from 'react'
import api from '../services/api'

const NOME_DO_PERFIL = {
  admin: 'administrador', financeiro: 'financeiro', supervisor: 'supervisor',
  vendedor: 'vendedor', instalador: 'técnico', suporte: 'suporte',
}

function quando(iso) {
  if (!iso) return ''
  return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function Balao({ autor, perfil, data, texto, destaque }) {
  return (
    <div style={{
      padding: '10px 14px', borderRadius: 12, marginBottom: 10,
      background: destaque ? 'rgba(0,122,255,0.08)' : 'var(--color-bg-secondary, #f2f2f7)',
      borderLeft: `3px solid ${destaque ? 'var(--color-blue)' : 'var(--color-separator)'}`,
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', fontSize: 12, marginBottom: 4 }}>
        <span>
          <strong>{autor || 'Sem autor'}</strong>
          {perfil && <span style={{ color: 'var(--color-text-secondary)' }}> · {NOME_DO_PERFIL[perfil] ?? perfil}</span>}
        </span>
        <span style={{ color: 'var(--color-text-secondary)' }}>{quando(data)}</span>
      </div>
      <div style={{ fontSize: 14, whiteSpace: 'pre-wrap' }}>{texto}</div>
    </div>
  )
}

export default function ConversaDoChamado({ chamadoId, onFechar }) {
  const [chamado, setChamado] = useState(null)
  const [erro, setErro] = useState('')
  const [resposta, setResposta] = useState('')
  const [enviando, setEnviando] = useState(false)

  const carregar = useCallback(() => {
    api.get(`/support-tickets/${chamadoId}`)
      .then((r) => setChamado(r.data.data))
      .catch((e) => setErro(e.response?.data?.message || 'Não foi possível abrir o chamado.'))
  }, [chamadoId])

  useEffect(() => { carregar() }, [carregar])

  async function responder(e) {
    e.preventDefault()
    if (resposta.trim().length < 3) return
    setEnviando(true)
    setErro('')
    try {
      await api.post(`/support-tickets/${chamadoId}/reply`, { mensagem: resposta.trim() })
      setResposta('')
      carregar()
    } catch (err) {
      setErro(err.response?.data?.message || 'Não foi possível enviar a resposta.')
    } finally {
      setEnviando(false)
    }
  }

  const fechado = chamado?.status === 'fechado'
  const mensagens = chamado?.messages ?? []

  return (
    <div className="ios-modal-overlay" onClick={() => !enviando && onFechar(false)}>
      <div className="ios-modal" onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 720, width: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div className="ios-modal-header">
          <h2>Chamado nº {chamadoId}{chamado?.assunto ? ` · ${chamado.assunto}` : ''}</h2>
        </div>

        <div className="ios-modal-body" style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
          {erro && <div className="ios-alert ios-alert-error" style={{ marginBottom: 12 }}>{erro}</div>}
          {!chamado && !erro && <p style={{ color: 'var(--color-text-secondary)' }}>Carregando…</p>}

          {chamado && (
            <>
              <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 13, marginBottom: 14, color: 'var(--color-text-secondary)' }}>
                <span>Cliente: <strong style={{ color: 'var(--color-text)' }}>{chamado.client?.nome ?? '—'}</strong></span>
                <span>Responsável: <strong style={{ color: 'var(--color-text)' }}>{chamado.responsavel?.nome ?? '—'}</strong></span>
                <span>Status: <strong style={{ color: 'var(--color-text)' }}>{String(chamado.status).replace('_', ' ')}</strong></span>
                <span>Prioridade: <strong style={{ color: 'var(--color-text)' }}>{chamado.prioridade}</strong></span>
              </div>

              <h3 style={{ margin: '0 0 8px', fontSize: 12, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--color-text-secondary)' }}>
                Abertura
              </h3>
              {/* Sem autor pessoal: o chamado guarda o RESPONSAVEL, e nao quem o
                  abriu — desde 26/09/2026 os dois podem ser pessoas diferentes. */}
              <Balao autor={`Aberto para ${chamado.client?.nome ?? 'o cliente'}`} data={chamado.created_at} texto={chamado.descricao} destaque />

              <h3 style={{ margin: '16px 0 8px', fontSize: 12, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--color-text-secondary)' }}>
                Respostas e tratativas ({mensagens.length})
              </h3>
              {mensagens.length === 0 && (
                <p style={{ fontSize: 14, color: 'var(--color-orange)', margin: '0 0 8px' }}>
                  Ainda sem resposta. Nenhuma tratativa foi registrada neste chamado.
                </p>
              )}
              {mensagens.map((m) => (
                <Balao key={m.id} autor={m.user_nome} perfil={m.user_perfil} data={m.created_at} texto={m.mensagem} />
              ))}
            </>
          )}
        </div>

        <div className="ios-modal-body" style={{ paddingTop: 12, borderTop: '1px solid var(--color-separator)', flexShrink: 0 }}>
          {chamado && !fechado && (
            <form onSubmit={responder} style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
              <textarea className="ios-input" rows={2} value={resposta} onChange={(e) => setResposta(e.target.value)}
                placeholder="Escreva a tratativa ou a resposta…" style={{ flex: 1, minWidth: 240 }} />
              <button type="submit" className="ios-btn ios-btn-primary" disabled={enviando || resposta.trim().length < 3}>
                {enviando ? 'Enviando…' : 'Responder'}
              </button>
            </form>
          )}
          {fechado && <p style={{ fontSize: 13, color: 'var(--color-text-secondary)', margin: 0 }}>Chamado fechado: não recebe mais respostas.</p>}
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
            <button type="button" className="ios-btn" onClick={() => onFechar(true)}>Fechar</button>
          </div>
        </div>
      </div>
    </div>
  )
}
