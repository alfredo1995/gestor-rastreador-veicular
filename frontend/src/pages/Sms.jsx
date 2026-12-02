// Gateway de SMS - saldo de creditos, envio individual, envio em lote e
// historico com consulta de entrega (DLR) junto a operadora.
//
// A configuracao do gateway (token) vive em Integracoes, tipo "sms". Esta
// tela so consome; quando nao ha integracao ativa ela explica onde configurar.

import { useState, useEffect, useCallback } from 'react'
import api from '../services/api'
import PageHeader from '../components/PageHeader'
import ListaEmGrade from '../components/ListaEmGrade'
import StatusFilterCards from '../components/StatusFilterCards'

const card = { background: 'var(--color-bg-elevated, #fff)', borderRadius: 12, border: '1px solid var(--color-separator)', padding: '16px 18px' }
const input = { width: '100%', padding: '10px 12px', borderRadius: 10, border: '1px solid var(--color-separator)', fontSize: 14 }

const LIMITE = 160
const fmtNum = (v) => Number(v ?? 0).toLocaleString('pt-BR')
const fmtDateTime = (d) => d ? new Date(d).toLocaleString('pt-BR') : '-'

const STATUS_COR = { enviado: '#34C759', falha: '#FF3B30', pendente: '#FF9500' }

function StatusBadge({ status }) {
  const c = STATUS_COR[status] ?? '#8E8E93'
  return (
    <span style={{
      padding: '3px 10px', borderRadius: 999, background: `${c}1A`, color: c,
      fontWeight: 700, fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.3,
    }}>{status}</span>
  )
}

function KpiBox({ label, value, sublabel, color }) {
  return (
    <div style={{ ...card, textAlign: 'center' }}>
      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: 0.5 }}>{label}</div>
      <div style={{ fontSize: 28, fontWeight: 700, color: color || 'var(--color-text)', marginTop: 6, fontVariantNumeric: 'tabular-nums' }}>{value}</div>
      {sublabel && <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 4 }}>{sublabel}</div>}
    </div>
  )
}

/**
 * Espelha normalizarTexto do backend para que o contador de caracteres mostre
 * o tamanho real da mensagem: acento vira ASCII antes de contar, porque e
 * assim que ela chega na operadora.
 */
const ACENTOS = 'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ'
const SEM_ACENTOS = 'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'
function semAcento(texto) {
  return [...String(texto || '')].map((ch) => {
    const i = ACENTOS.indexOf(ch)
    return i >= 0 ? SEM_ACENTOS[i] : ch
  }).join('').replace(/\s+/g, ' ').trim()
}

export default function Sms() {
  const [status, setStatus] = useState(null)
  const [historico, setHistorico] = useState([])
  /**
   * O historico do GATEWAY — o que a operadora diz ter recebido.
   *
   * Nao e o mesmo que `historico`, que e a tabela `sms_queue` deste sistema.
   * Os dois divergem exatamente quando importa: envio que saiu daqui e nunca
   * chegou la (falha de rede engolida), ou cobranca no gateway sem linha
   * correspondente aqui. Conferir os dois lados e o unico jeito de descobrir.
   *
   * `GET /sms/gateway-history` existia desde que o modulo nasceu e nenhuma
   * tela o chamava — achado em 25/08/2026 pela guarda de contrato de rotas.
   */
  const [noGateway, setNoGateway] = useState(null)
  const [conferindo, setConferindo] = useState(false)
  const [loading, setLoading] = useState(true)
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')

  /**
   * O filtro conta a JANELA carregada (os 50 ultimos), e o titulo diz isso.
   * Contar 50 e escrever "3 falhas" sem dizer de quantos seria o numero com
   * cara de total que esta tela ja produziu uma vez.
   */
  const [situacao, setSituacao] = useState('todos')
  const [aba, setAba] = useState('individual')
  const [numero, setNumero] = useState('')
  const [mensagem, setMensagem] = useState('')
  const [lote, setLote] = useState('')
  const [enviando, setEnviando] = useState(false)

  const carregar = useCallback(async () => {
    setLoading(true)
    setErro('')
    try {
      const [s, h] = await Promise.all([
        api.get('/sms/status'),
        api.get('/sms/history', { params: { per_page: 50 } }).catch(() => ({ data: { data: [] } })),
      ])
      setStatus(s.data.data)
      setHistorico(h.data.data || [])
    } catch (err) {
      setErro(err.response?.data?.message || err.message || 'Erro ao carregar')
    } finally { setLoading(false) }
  }, [])

  useEffect(() => { carregar() }, [carregar])

  async function conferirNoGateway() {
    setConferindo(true); setErro('')
    try {
      const r = await api.get('/sms/gateway-history', { params: { limit: 50 } })
      setNoGateway(r.data.data?.items || [])
    } catch (err) {
      setErro(err.response?.data?.message || 'Não foi possível ler o histórico do gateway.')
    } finally { setConferindo(false) }
  }

  async function enviarIndividual(e) {
    e.preventDefault()
    setEnviando(true); setErro(''); setAviso('')
    try {
      const r = await api.post('/sms/send', { numero, mensagem })
      setAviso(r.data.data?.truncada
        ? `Enviado para ${r.data.data.numero} — a mensagem foi truncada em ${LIMITE} caracteres.`
        : `Enviado para ${r.data.data?.numero}.`)
      setNumero(''); setMensagem('')
      carregar()
    } catch (err) {
      setErro(err.response?.data?.message || 'Erro ao enviar')
    } finally { setEnviando(false) }
  }

  async function enviarLote(e) {
    e.preventDefault()
    setEnviando(true); setErro(''); setAviso('')
    try {
      const numeros = lote.split(/[\s,;]+/).map((n) => n.trim()).filter(Boolean)
      const r = await api.post('/sms/send-bulk', { numeros, mensagem })
      const d = r.data.data || {}
      setAviso(`${d.enviados} enviado(s), ${d.falhas} falha(s)` +
        (d.descartados_invalidos ? `, ${d.descartados_invalidos} número(s) inválido(s) descartado(s)` : '') + '.' +
        (d.falhas_nao_atribuidas ? ` ${d.falhas_nao_atribuidas} falha(s) não foram atribuídas a um número pelo gateway — o histórico pode estar otimista.` : ''))
      setLote(''); setMensagem('')
      carregar()
    } catch (err) {
      setErro(err.response?.data?.message || 'Erro ao enviar lote')
    } finally { setEnviando(false) }
  }

  async function consultarEntrega(id) {
    setErro(''); setAviso('')
    try {
      const r = await api.get(`/sms/${id}/delivery`)
      const g = r.data.data?.gateway || {}
      setAviso(`Entrega #${id}: ${g.status ?? '-'} · DLR ${g.deliveryStatus ?? '-'} · ${g.carrierName ?? 'operadora desconhecida'}`)
      carregar()
    } catch (err) {
      setErro(err.response?.data?.message || 'Erro ao consultar entrega')
    }
  }

  const texto = semAcento(mensagem)
  const restantes = LIMITE - texto.length
  const destinatariosLote = lote.split(/[\s,;]+/).filter(Boolean).length

  return (
    <div>
      <PageHeader
        title="SMS"
        subtitle="Gateway TrackMAX SMS · envio, saldo e entrega"
        icon="📱"
        color="orange"
        right={
          <button className="ios-btn ios-btn-secondary" onClick={carregar} disabled={loading}>
            Atualizar
          </button>
        }
      />

      {erro && (
        <div style={{ ...card, borderColor: '#FF3B30', background: 'rgba(255,59,48,0.06)', marginBottom: 16, padding: 12, color: '#FF3B30', fontWeight: 600 }}>
          {erro}
        </div>
      )}
      {aviso && (
        <div style={{ ...card, borderColor: '#34C759', background: 'rgba(52,199,89,0.08)', marginBottom: 16, padding: 12, fontWeight: 600 }}>
          {aviso}
        </div>
      )}

      {loading ? (
        <div style={{ ...card, textAlign: 'center', padding: 40 }}>
          <div className="ios-spinner" style={{ margin: '0 auto 12px' }} />
          <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>Carregando...</div>
        </div>
      ) : !status?.configurado ? (
        // Estado vazio no padrão: ícone grande + título + o que fazer. Sem o
        // ícone esta tela era a única da Comunicação que abria como um
        // parágrafo solto — e o dono reparou.
        <div style={{ ...card, textAlign: 'center', padding: 40 }}>
          <div style={{ fontSize: 46, marginBottom: 10, lineHeight: 1 }}>📱</div>
          <div style={{ fontSize: 17, fontWeight: 600, marginBottom: 8 }}>Gateway de SMS não configurado</div>
          <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', lineHeight: 1.7, maxWidth: 520, margin: '0 auto' }}>
            Cadastre uma integração do tipo <strong>sms</strong> em Integrações com o token
            do gateway (formato <code>tmx_...</code>, gerado em Meu Perfil no painel do
            TrackMAX SMS). A URL pode ficar em branco — o padrão é
            <code> https://sms.trackmax.com.br</code>.
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
            <KpiBox label="Créditos" color="#FF9500"
              value={status.saldo_ok ? fmtNum(status.creditos) : '—'}
              sublabel={status.saldo_ok ? 'disponíveis no gateway' : (status.saldo_erro || 'saldo indisponível')} />
            <KpiBox label="Enviados" value={fmtNum(status.enviados)} sublabel="total desta empresa" color="#34C759" />
            <KpiBox label="Falhas" value={fmtNum(status.falhas)} sublabel="envios recusados" color="#FF3B30" />
          </div>

          {/* Envio */}
          <div style={{ ...card, padding: 0, overflow: 'hidden' }}>
            <div style={{ display: 'flex', borderBottom: '1px solid var(--color-separator)' }}>
              {[['individual', 'Envio individual'], ['lote', 'Envio em lote']].map(([k, label]) => (
                <button className="ios-btn" key={k} onClick={() => setAba(k)}
                  style={{ flex: 1, border: 'none', cursor: 'pointer',
                    background: aba === k ? 'rgba(255,149,0,0.10)' : 'transparent',
                    color: aba === k ? '#FF9500' : 'var(--color-text-secondary)',
                    fontWeight: 700 }}>{label}</button>
              ))}
            </div>

            <form onSubmit={aba === 'individual' ? enviarIndividual : enviarLote} style={{ padding: 18, display: 'grid', gap: 12 }}>
              {aba === 'individual' ? (
                <div>
                  <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--color-text-secondary)' }}>Número</label>
                  <input style={input} value={numero} onChange={(e) => setNumero(e.target.value)}
                    placeholder="(85) 99999-8888 ou 5585999998888" required />
                  <div style={{ fontSize: 11, color: 'var(--color-text-secondary)', marginTop: 4 }}>
                    Sem DDI, o 55 é adicionado automaticamente.
                  </div>
                </div>
              ) : (
                <div>
                  <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--color-text-secondary)' }}>
                    Números ({destinatariosLote} · máx. 1000)
                  </label>
                  <textarea style={{ ...input, minHeight: 90, fontFamily: 'monospace' }} value={lote}
                    onChange={(e) => setLote(e.target.value)}
                    placeholder="Um por linha, ou separados por vírgula" required />
                  <div style={{ fontSize: 11, color: 'var(--color-text-secondary)', marginTop: 4 }}>
                    Números repetidos ou inválidos são descartados antes do envio.
                  </div>
                </div>
              )}

              <div>
                <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--color-text-secondary)' }}>Mensagem</label>
                <textarea style={{ ...input, minHeight: 80 }} value={mensagem}
                  onChange={(e) => setMensagem(e.target.value)} placeholder="Texto do SMS..." required />
                <div style={{ fontSize: 11, marginTop: 4, color: restantes < 0 ? '#FF3B30' : 'var(--color-text-secondary)' }}>
                  {texto.length}/{LIMITE} caracteres
                  {restantes < 0 && ` · será truncada em ${LIMITE}`}
                  {' · '}acentos são removidos (limite GSM-7)
                </div>
              </div>

              <div>
                <button className="ios-btn ios-btn-primary" disabled={enviando}>
                  {enviando ? 'Enviando...' : aba === 'individual' ? 'Enviar SMS' : `Enviar para ${destinatariosLote}`}
                </button>
              </div>
            </form>
          </div>

          {/* Historico local */}
          <div style={{ ...card, padding: 0, overflow: 'hidden' }}>
            <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--color-separator)', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: 0.5 }}>
                Histórico — últimos {historico.length}
              </span>
              <button className="ios-btn ios-btn-secondary ios-btn-sm" onClick={conferirNoGateway} disabled={conferindo}>
                {conferindo ? 'Conferindo...' : 'Conferir no gateway'}
              </button>
            </div>

            {noGateway && (
              <div style={{ padding: '12px 18px', borderBottom: '1px solid var(--color-separator)', background: 'var(--color-bg-secondary, #f5f5f7)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', alignItems: 'center', gap: 12, marginBottom: noGateway.length ? 8 : 0 }}>
                  <strong style={{ fontSize: 13 }}>
                    {noGateway.length} registro(s) no gateway
                    {noGateway.length !== historico.length && (
                      <span style={{ color: '#FF9500', marginLeft: 8 }}>
                        (aqui: {historico.length})
                      </span>
                    )}
                  </strong>
                  <button className="ios-btn ios-btn-secondary ios-btn-sm" onClick={() => setNoGateway(null)}>Fechar</button>
                </div>
                {noGateway.slice(0, 10).map((g, i) => (
                  <div key={g.id ?? i} style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
                    {g.numero ?? g.to ?? '-'} · {g.status ?? '-'} · {fmtDateTime(g.data ?? g.created_at)}
                  </div>
                ))}
              </div>
            )}
            {historico.length > 0 && (
              <div style={{ padding: '12px 18px 0' }}>
                <StatusFilterCards
                  filters={[
                    { key: 'todos', label: 'Todos', color: '#007AFF' },
                    { key: 'enviado', label: 'Enviados', color: '#34C759' },
                    { key: 'pendente', label: 'Na fila', color: '#FF9500' },
                    { key: 'falha', label: 'Com falha', color: '#FF3B30' },
                  ]}
                  active={situacao}
                  counts={historico.reduce(
                    (acc, it) => ({ ...acc, todos: acc.todos + 1, [it.status]: (acc[it.status] ?? 0) + 1 }),
                    { todos: 0, enviado: 0, pendente: 0, falha: 0 },
                  )}
                  onChange={setSituacao}
                />
              </div>
            )}

            {historico.length === 0 ? (
              <div style={{ padding: '36px 16px', textAlign: 'center' }}>
                <div style={{ fontSize: 40, marginBottom: 8 }}>📱</div>
                <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>Nenhum SMS enviado ainda</div>
                <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>Os envios aparecem aqui.</div>
              </div>
            ) : (
              // Cada SMS num CARTÃO: borda na cor do status, número + badge +
              // quando no topo, texto e o motivo da falha abaixo.
              <ListaEmGrade min={320} style={{ padding: '14px 18px' }}>
                {(situacao === 'todos' ? historico : historico.filter((it) => it.status === situacao)).map((it) => (
                  <div key={it.id} className="ios-card" style={{
                    padding: 12, paddingLeft: 14,
                    borderLeft: `4px solid ${STATUS_COR[it.status] ?? '#8E8E93'}`,
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
                      <span style={{ fontWeight: 600, fontSize: 14 }}>📱 {it.numero}</span>
                      <StatusBadge status={it.status} />
                      <span style={{ fontSize: 11, color: 'var(--color-text-tertiary)', marginLeft: 'auto' }}>{fmtDateTime(it.enviado_em || it.created_at)}</span>
                    </div>
                    <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', lineHeight: 1.4 }}>{it.texto}</div>
                    {it.erro && <div style={{ color: '#FF3B30', fontSize: 12, marginTop: 4 }}>{it.erro}</div>}
                    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginTop: 8 }}>
                      {it.entrega_status && <span style={{ fontSize: 11, color: 'var(--color-text-tertiary)' }}>Entrega: {it.entrega_status}{it.operadora ? ` · ${it.operadora}` : ''}</span>}
                      {it.provider_id && (
                        <button className="ios-btn ios-btn-secondary ios-btn-sm"
                          onClick={() => consultarEntrega(it.id)}>Consultar entrega</button>
                      )}
                    </div>
                  </div>
                ))}
              </ListaEmGrade>
            )}
          </div>

          <div style={{ ...card, fontSize: 12, color: 'var(--color-text-secondary)', lineHeight: 1.7 }}>
            <strong style={{ color: 'var(--color-text)' }}>Limites do gateway:</strong> 160 caracteres por mensagem,
            1000 destinatários por lote e 60 requisições por minuto no token.
            <br /><br />
            <strong style={{ color: 'var(--color-text)' }}>Régua de cobrança:</strong> passos com canal SMS passam a
            disparar por este gateway. Como a mensagem cabe em 160 caracteres, textos longos escritos
            para WhatsApp chegam truncados — vale escrever uma versão curta para os passos de SMS.
          </div>
        </div>
      )}
    </div>
  )
}
