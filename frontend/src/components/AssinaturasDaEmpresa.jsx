/**
 * Plano e módulos de UMA empresa — contratar, editar, encerrar e ver o uso.
 *
 * Fica no cadastro da empresa, e não na Tabela de Preços, porque são coisas
 * diferentes: lá é quanto custa; aqui é quanto ESTA empresa paga. A separação
 * é o que permite `valor_negociado` — dar desconto a um cliente sem editar o
 * pacote e mudar o preço de todos os outros.
 */
import { useEffect, useState } from 'react'
import api from '../services/api'
import { Toast } from '../utils/ui'

const dinheiro = (v) =>
  v == null ? '—' : `R$ ${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`

export default function AssinaturasDaEmpresa({ tenantId, empresaNome }) {
  const [situacao, setSituacao] = useState(null)
  const [pacotes, setPacotes] = useState([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [toast, setToast] = useState('')
  const [contratando, setContratando] = useState(null)

  function avisar(m) { setToast(m); setTimeout(() => setToast(''), 2400) }

  async function carregar() {
    setCarregando(true)
    try {
      const [s, t] = await Promise.all([
        api.get(`/admin/assinaturas/${tenantId}`),
        api.get('/admin/precos/tabela'),
      ])
      setSituacao(s.data.data)
      setPacotes(t.data.data.pacotes)
      setErro('')
    } catch (e) {
      setErro(e?.response?.data?.message || 'Não foi possível carregar as assinaturas.')
    } finally {
      setCarregando(false)
    }
  }
  useEffect(() => { carregar() }, [tenantId])

  async function contratar(e) {
    e.preventDefault()
    try {
      const c = contratando
      const corpo = {
        modulo: c.modulo,
        pacote_id: c.pacote_id ? Number(c.pacote_id) : null,
        valor_negociado: c.valor_negociado === '' || c.valor_negociado == null ? null : Number(c.valor_negociado),
        observacao: c.observacao || null,
      }
      if (c.assinaturaId) await api.put(`/admin/assinaturas/item/${c.assinaturaId}`, corpo)
      else await api.post(`/admin/assinaturas/${tenantId}`, corpo)
      setContratando(null)
      avisar(c.assinaturaId ? 'Assinatura atualizada.' : 'Módulo contratado.')
      carregar()
    } catch (err) {
      setErro(err?.response?.data?.message || 'Erro ao salvar.')
    }
  }

  async function encerrar(m) {
    if (!m.assinatura_id) return
    try {
      await api.put(`/admin/assinaturas/item/${m.assinatura_id}`, { status: 'encerrado' })
      avisar('Módulo encerrado.')
      carregar()
    } catch (err) {
      setErro(err?.response?.data?.message || 'Erro ao encerrar.')
    }
  }

  if (carregando) return <div className="ios-card" style={{ padding: 30, textAlign: 'center' }}>Carregando…</div>
  if (!situacao) return <div className="ios-card" style={{ padding: 20, color: 'var(--color-red)' }}>{erro}</div>

  const p = situacao.plano

  return (
    <div>
      {erro ? (
        <div style={{ background: 'rgba(255,59,48,0.1)', color: 'var(--color-red)', padding: '12px 16px', borderRadius: 10, marginBottom: 16, fontSize: 14 }}>{erro}</div>
      ) : null}

      {/* ── Plano ── */}
      <div className="ios-card" style={{ padding: 20, marginBottom: 16 }}>
        <div style={{ fontSize: 17, fontWeight: 700, marginBottom: 4 }}>Plano do RASTOR</div>
        <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', marginBottom: 14 }}>
          {empresaNome ? `${empresaNome} · ` : ''}{situacao.veiculos} veículos cadastrados
        </div>

        {p.id ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 14 }}>
            <Info rotulo="Tabela" valor={p.tabela_rotulo} />
            <Info rotulo="Faixa" valor={p.faixa} />
            <Info rotulo="Mensalidade" valor={p.sob_consulta ? 'Sob consulta' : dinheiro(p.valor_mensal)} destaque />
            <Info rotulo="Setup" valor={Number(p.setup) === 0 ? 'Grátis' : dinheiro(p.setup)} />
          </div>
        ) : (
          <div style={{ fontSize: 14, color: 'var(--color-text-secondary)' }}>
            Nenhum plano vinculado. Escolha um em <strong>Empresas › Editar › Plano</strong>.
          </div>
        )}

        {p.fora_da_tabela ? (
          <Aviso cor="cinza">
            Este plano não faz parte da tabela oficial — foi criado à mão ou é
            anterior a ela. O valor acima é o dele, não o da tabela.
          </Aviso>
        ) : null}

        {situacao.faixa_sugerida ? (
          <Aviso cor="laranja">
            Com {situacao.veiculos} veículos, a tabela indicaria{' '}
            <strong>{situacao.faixa_sugerida.nome}</strong>
            {situacao.faixa_sugerida.sob_consulta
              ? ' (sob consulta)'
              : ` por ${dinheiro(situacao.faixa_sugerida.valor)}/mês`}.
            Trocar a faixa de quem já paga é decisão comercial — nada foi alterado.
          </Aviso>
        ) : null}
      </div>

      {/* ── Módulos ── */}
      <div className="ios-card" style={{ padding: 20, marginBottom: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 8 }}>
          <div>
            <div style={{ fontSize: 17, fontWeight: 700 }}>Módulos contratados</div>
            <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
              Uso de {situacao.periodo}. A contagem sai de onde o fato aconteceu, não de contador.
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>TOTAL MENSAL</div>
            <div style={{ fontSize: 20, fontWeight: 700 }}>{dinheiro(situacao.total_mensal)}</div>
          </div>
        </div>

        <div style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {situacao.modulos.map((m) => (
            <Modulo
              key={m.modulo}
              m={m}
              onContratar={() => setContratando({
                modulo: m.modulo, nome: m.nome, pacote_id: '', valor_negociado: '', observacao: '',
              })}
              onEditar={() => setContratando({
                modulo: m.modulo, nome: m.nome,
                assinaturaId: m.assinatura_id,
                pacote_id: m.pacote?.id ?? '',
                valor_negociado: m.valor_mensal ?? '',
                observacao: '',
              })}
              onEncerrar={() => encerrar(m)}
            />
          ))}
        </div>
      </div>

      {contratando ? (
        <div
          className="ios-modal-overlay"
          onClick={(e) => { if (e.target === e.currentTarget) setContratando(null) }}
          style={{ display: 'block', position: 'fixed', inset: 0, zIndex: 1100, overflowY: 'auto', background: 'rgba(0,0,0,0.45)', padding: '24px 16px' }}
        >
          <form onSubmit={contratar} className="ios-card" style={{ maxWidth: 520, margin: '0 auto', padding: 20 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ fontSize: 17, fontWeight: 700, marginBottom: 16 }}>
              {contratando.assinaturaId ? 'Editar' : 'Contratar'} — {contratando.nome}
            </div>

            <div className="cadastro-campo">
              <label>Pacote</label>
              <select
                value={contratando.pacote_id}
                onChange={(e) => setContratando({ ...contratando, pacote_id: e.target.value })}
              >
                <option value="">Avulso (sem franquia)</option>
                {pacotes.filter((x) => x.modulo === contratando.modulo).map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.nome} — {dinheiro(x.valor_mensal)}
                    {x.franquia > 0 ? ` · ${x.franquia} inclusas` : ''}
                  </option>
                ))}
              </select>
              <div className="cadastro-ajuda">
                Avulso paga por unidade usada. Pacote traz franquia mensal.
              </div>
            </div>

            <div className="cadastro-campo">
              <label>Valor negociado (R$)</label>
              <input
                type="number" min="0" step="0.01"
                value={contratando.valor_negociado ?? ''}
                onChange={(e) => setContratando({ ...contratando, valor_negociado: e.target.value })}
              />
              <div className="cadastro-ajuda">
                Em branco: vale o preço do pacote. Preenchido, vale só para esta
                empresa — o pacote não muda para os outros clientes.
              </div>
            </div>

            <div className="cadastro-campo">
              <label>Observação</label>
              <input
                value={contratando.observacao ?? ''}
                onChange={(e) => setContratando({ ...contratando, observacao: e.target.value })}
                placeholder="Ex.: desconto de lançamento até 12/2026"
              />
            </div>

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 16 }}>
              <button type="button" className="ios-btn ios-btn-plain" onClick={() => setContratando(null)}>Cancelar</button>
              <button type="submit" className="ios-btn ios-btn-primary">
                {contratando.assinaturaId ? 'Salvar' : 'Contratar'}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      <Toast message={toast} />
    </div>
  )
}

function Info({ rotulo, valor, destaque }) {
  return (
    <div>
      <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', fontWeight: 600, letterSpacing: 0.3 }}>
        {String(rotulo).toUpperCase()}
      </div>
      <div style={{ fontSize: destaque ? 19 : 15, fontWeight: destaque ? 700 : 500 }}>{valor ?? '—'}</div>
    </div>
  )
}

function Aviso({ cor, children }) {
  const paleta = cor === 'laranja'
    ? { bg: 'rgba(255,149,0,0.10)', txt: '#8a5200' }
    : { bg: 'var(--color-surface-secondary, #f5f5f7)', txt: 'var(--color-text-secondary)' }
  return (
    <div style={{ marginTop: 14, padding: '10px 14px', borderRadius: 8, fontSize: 13, lineHeight: 1.5, background: paleta.bg, color: paleta.txt }}>
      {children}
    </div>
  )
}

function Modulo({ m, onContratar, onEditar, onEncerrar }) {
  // Barra de consumo só onde há franquia e medição. Onde não há, uma barra
  // cheia ou vazia diria algo que ninguém mediu.
  const temBarra = m.se_mede && m.franquia_total > 0
  const proporcao = temBarra ? Math.min(1, m.uso / m.franquia_total) : 0
  const estourou = m.se_mede && m.uso >= m.franquia_total && m.franquia_total > 0

  return (
    <div style={{
      border: '1px solid var(--color-separator, #e5e5e7)', borderRadius: 12, padding: '14px 16px',
      opacity: m.contratado || m.franquia_gratuita > 0 ? 1 : 0.72,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 18 }}>{m.icone}</span>
        <span style={{ fontWeight: 600, flex: 1, minWidth: 140 }}>{m.nome}</span>

        {m.contratado ? (
          <span className="ios-badge ios-badge-green">CONTRATADO</span>
        ) : m.franquia_gratuita > 0 ? (
          <span className="ios-badge ios-badge-blue">FRANQUIA GRÁTIS</span>
        ) : (
          <span className="ios-badge ios-badge-gray">NÃO CONTRATADO</span>
        )}

        {m.contratado ? (
          <span style={{ fontWeight: 700, minWidth: 90, textAlign: 'right' }}>{dinheiro(m.valor_mensal)}</span>
        ) : null}

        <span style={{ display: 'flex', gap: 5 }}>
          {m.contratado ? (
            <>
              {/* Eram as LETRAS `E` e `X` dentro de botoes coloridos, depois
                  os emojis ✏️ e 🚫 — o mesmo defeito que o dono apontou tres
                  vezes em 01/10. Ficaram escondidos aqui porque a vistoria so
                  varre `pages/`, e este e um componente. */}
              <button type="button" className="ios-btn ios-btn-secondary ios-btn-sm" onClick={onEditar}
                title="Editar assinatura">Editar</button>
              <button type="button" className="ios-btn ios-btn-secondary ios-btn-sm"
                style={{ color: 'var(--color-red)' }}
                onClick={onEncerrar} title="Encerrar a assinatura">Encerrar</button>
            </>
          ) : (
            <button type="button" className="ios-btn ios-btn-secondary ios-btn-sm" onClick={onContratar}
              title="Contratar">Contratar</button>
          )}
        </span>
      </div>

      <div style={{ marginTop: 8, fontSize: 13, color: estourou ? 'var(--color-red)' : 'var(--color-text-secondary)' }}>
        {m.mensagem}
        {m.pacote ? ` · ${m.pacote.nome}` : ''}
      </div>

      {temBarra ? (
        <div style={{ marginTop: 8, height: 6, borderRadius: 3, background: 'var(--color-surface-secondary, #eee)', overflow: 'hidden' }}>
          <div style={{
            width: `${proporcao * 100}%`, height: '100%',
            background: estourou ? 'var(--color-red)' : 'var(--color-green)',
          }} />
        </div>
      ) : null}
    </div>
  )
}

/* `botao(cor)` SAIU em 09/10/2026: era o quadrado de 30x30 pintado, com um
   glifo dentro — e aqui ele estava fora do padrao DUAS vezes, porque os 30x30
   nem os 32px do resto do painel tinham. Agora e o botao padrao com a palavra
   ("aplicar esse padrao de botao ... em todos os botoes do rastor"). */
