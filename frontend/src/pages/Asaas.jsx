// Gate de cobranca Asaas - saldo, saude da integracao, reconciliacao das
// faturas em aberto e acoes por fatura (emitir, PIX, sincronizar).
//
// A credencial em si e cadastrada em Integracoes (tipo "asaas"); esta tela
// consome e opera.

import { useState, useEffect, useCallback } from 'react'
import api from '../services/api'
import PageHeader from '../components/PageHeader'
import ListaEmGrade from '../components/ListaEmGrade'
import { dataBr, dataDoInstanteBr } from '../utils/formatting'

const card = { background: 'var(--color-bg-elevated, #fff)', borderRadius: 12, border: '1px solid var(--color-separator)', padding: '16px 18px' }

const fmtNum = (v) => Number(v ?? 0).toLocaleString('pt-BR')
const fmtMoeda = (v) => Number(v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
// O PIX expira num INSTANTE (tem hora); o vencimento da fatura e um DIA.
// Os dois usavam o mesmo formatador, e o segundo saia um dia atras.
const fmtInstante = (d) => dataDoInstanteBr(d, '-')

const STATUS_COR = { pago: '#34C759', pendente: '#FF9500', atrasado: '#FF3B30', cancelado: '#8E8E93' }

const CHIP_A = {
  blue:   { cor: 'var(--color-blue)',           fundo: 'rgba(0,122,255,0.10)' },
  purple: { cor: 'var(--color-purple)',         fundo: 'rgba(175,82,222,0.12)' },
  green:  { cor: 'var(--color-green)',          fundo: 'rgba(52,199,89,0.14)' },
  orange: { cor: 'var(--color-orange)',         fundo: 'rgba(255,149,0,0.14)' },
  gray:   { cor: 'var(--color-text-secondary)', fundo: 'var(--color-surface-tertiary)' },
}

/** Chip colorido por TIPO de informação (padrão do painel). */
function ChipA({ cor = 'blue', icone, children }) {
  const c = CHIP_A[cor] ?? CHIP_A.blue
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 5,
      padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600,
      color: c.cor, background: c.fundo, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums',
    }}>{icone && <span>{icone}</span>}{children}</span>
  )
}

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
      <div style={{ fontSize: 26, fontWeight: 700, color: color || 'var(--color-text)', marginTop: 6, fontVariantNumeric: 'tabular-nums' }}>{value}</div>
      {sublabel && <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 4 }}>{sublabel}</div>}
    </div>
  )
}

export default function Asaas() {
  const [status, setStatus] = useState(null)
  const [faturas, setFaturas] = useState([])
  const [loading, setLoading] = useState(true)
  const [ocupado, setOcupado] = useState('')
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  const [pix, setPix] = useState(null)

  const carregar = useCallback(async () => {
    setLoading(true)
    setErro('')
    try {
      const [s, f] = await Promise.all([
        api.get('/billing/asaas/status'),
        api.get('/invoices', { params: { status: 'pendente', per_page: 50 } }).catch(() => ({ data: { data: [] } })),
      ])
      setStatus(s.data.data)
      setFaturas(f.data.data || [])
    } catch (err) {
      setErro(err.response?.data?.message || err.message || 'Erro ao carregar')
    } finally { setLoading(false) }
  }, [])

  useEffect(() => { carregar() }, [carregar])

  async function acao(chave, fn, mensagemPadrao) {
    setOcupado(chave); setErro(''); setAviso('')
    try {
      const r = await fn()
      setAviso(r?.data?.message || mensagemPadrao)
      await carregar()
      return r
    } catch (err) {
      setErro(err.response?.data?.message || mensagemPadrao + ' — falhou')
      return null
    } finally { setOcupado('') }
  }

  const reconciliar = () => acao('sync',
    () => api.post('/billing/asaas/sync', { limite: 50 }), 'Reconciliação concluída')

  const emitir = (id) => acao(`charge-${id}`,
    () => api.post(`/billing/asaas/invoices/${id}/charge`), 'Cobrança emitida')

  const sincronizar = (id) => acao(`sync-${id}`,
    () => api.post(`/billing/asaas/invoices/${id}/sync`), 'Fatura sincronizada')

  async function verPix(id) {
    setOcupado(`pix-${id}`); setErro(''); setAviso(''); setPix(null)
    try {
      const r = await api.get(`/billing/asaas/invoices/${id}/pix`)
      setPix({ id, ...r.data.data })
    } catch (err) {
      setErro(err.response?.data?.message || 'Erro ao obter PIX')
    } finally { setOcupado('') }
  }

  return (
    <div>
      <PageHeader
        title="Cobrança Asaas"
        subtitle="Gate de cobrança · saldo, emissão e reconciliação"
        icon="💳"
        color="green"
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
        <div style={{ ...card, textAlign: 'center', padding: 40 }}>
          <div style={{ fontSize: 46, marginBottom: 10, lineHeight: 1 }}>🏦</div>
          <div style={{ fontSize: 17, fontWeight: 600, marginBottom: 8 }}>Asaas não configurado</div>
          <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', lineHeight: 1.7, maxWidth: 560, margin: '0 auto' }}>
            Cadastre uma integração do tipo <strong>asaas</strong> em Integrações com a chave de API
            em <code>api_key</code> e o token do webhook em <code>api_secret</code>. Para o ambiente
            de testes, use uma URL que contenha <code>sandbox</code>.
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Pendencia de seguranca: sem token, o webhook aceita qualquer origem */}
          {!status.webhook_autenticado && (
            <div style={{ ...card, borderColor: '#FF9500', background: 'rgba(255,149,0,0.08)', fontSize: 13, lineHeight: 1.7 }}>
              <strong>Webhook sem autenticação.</strong> A rota pública que recebe as notificações de
              pagamento está aceitando qualquer origem — na prática, qualquer um que conheça o
              endereço pode marcar uma fatura como paga. Gere um token no painel do Asaas
              (Integrações → Webhooks) e grave o mesmo valor em <code>api_secret</code> da
              integração <code>asaas</code>.
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
            <KpiBox label="Saldo" color="#34C759"
              value={status.saldo_ok ? fmtMoeda(status.saldo) : '—'}
              sublabel={status.saldo_ok ? `conta ${status.ambiente}` : (status.saldo_erro || 'saldo indisponível')} />
            <KpiBox label="Em aberto" value={fmtNum(status.faturas_em_aberto)} sublabel="pendentes + atrasadas" color="#FF9500" />
            <KpiBox label="Com cobrança" value={fmtNum(status.faturas_com_cobranca)} sublabel="emitidas no Asaas" color="#007AFF" />
            <KpiBox label="Sem cobrança" value={fmtNum(status.faturas_sem_cobranca)} sublabel="em aberto, não emitidas"
              color={status.faturas_sem_cobranca > 0 ? '#FF3B30' : '#8E8E93'} />
          </div>

          <div style={{ ...card, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', lineHeight: 1.6, maxWidth: 620 }}>
              <strong style={{ color: 'var(--color-text)' }}>Reconciliar</strong> pergunta ao Asaas o
              estado de cada fatura em aberto que já tem cobrança emitida. Serve para quando o webhook
              se perde: sem isso, uma fatura paga no Asaas continua sendo cobrada aqui.
            </div>
            <button className="ios-btn ios-btn-primary" onClick={reconciliar} disabled={!!ocupado}>
              {ocupado === 'sync' ? 'Reconciliando...' : 'Reconciliar em aberto'}
            </button>
          </div>

          {pix && (
            <div style={card}>
              <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 10 }}>
                PIX da fatura #{pix.id}
                {pix.expira_em && <span style={{ fontWeight: 400, color: 'var(--color-text-secondary)' }}> · expira {fmtInstante(pix.expira_em)}</span>}
              </div>
              <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start', flexWrap: 'wrap' }}>
                {pix.imagem_base64 && (
                  <img src={`data:image/png;base64,${pix.imagem_base64}`} alt="QR Code PIX"
                    style={{ width: 180, height: 180, borderRadius: 8, border: '1px solid var(--color-separator)' }} />
                )}
                <div style={{ flex: 1, minWidth: 240 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--color-text-secondary)', marginBottom: 4 }}>COPIA E COLA</div>
                  <textarea readOnly value={pix.payload || ''} onFocus={(e) => e.target.select()}
                    style={{ width: '100%', minHeight: 90, fontFamily: 'monospace', fontSize: 12, padding: 10, borderRadius: 8, border: '1px solid var(--color-separator)' }} />
                  <button className="ios-btn ios-btn-secondary ios-btn-sm" style={{ marginTop: 8 }}
                    onClick={() => setPix(null)}>Fechar</button>
                </div>
              </div>
            </div>
          )}

          <div style={{ ...card, padding: 0, overflow: 'hidden' }}>
            <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--color-separator)', fontSize: 13, fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: 0.5 }}>
              Faturas pendentes ({faturas.length})
            </div>
            {faturas.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '28px 20px' }}>
                <div style={{ fontSize: 40, marginBottom: 8, lineHeight: 1 }}>✅</div>
                <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>Nenhuma fatura pendente</div>
                <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>Nada aguardando cobrança no momento.</div>
              </div>
            ) : (
              /* Uma fatura por CARTÃO. Era tabela de sete colunas com 820px de
                 largura mínima — no celular as AÇÕES (emitir, sincronizar,
                 PIX) ficavam na última coluna, fora da tela. */
              <ListaEmGrade min={320} style={{ padding: '0 4px 4px' }}>
                {faturas.map((f) => {
                  const temCobranca = f.provider === 'asaas' && f.provider_id
                  return (
                    <div key={f.id} className="ios-card" style={{
                      padding: 14, paddingLeft: 16,
                      borderLeft: `4px solid ${temCobranca ? 'var(--color-green)' : 'var(--color-orange)'}`,
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                        <span style={{ fontWeight: 700, fontSize: 15 }}>{f.client_nome ?? `Fatura ${f.id}`}</span>
                        <StatusBadge status={f.status} />
                      </div>

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
                        <ChipA cor="gray" icone="🧾">#{f.id}</ChipA>
                        <ChipA cor="green" icone="💰">{fmtMoeda(f.valor)}</ChipA>
                        <ChipA cor="blue" icone="📅">vence {dataBr(f.vencimento, '-')}</ChipA>
                        {/* Sem cobrança no gateway o cliente não tem como
                            pagar — e isso era uma célula com um travessão. */}
                        {temCobranca
                          ? <ChipA cor="purple" icone="🏦">cobrança emitida</ChipA>
                          : <ChipA cor="orange" icone="⏳">sem cobrança emitida</ChipA>}
                      </div>

                      <div className="acoes-cartao" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {temCobranca ? (
                          <>
                            <button className="ios-btn ios-btn-secondary ios-btn-sm" disabled={!!ocupado}
                              onClick={() => sincronizar(f.id)}>
                              {ocupado === `sync-${f.id}` ? '...' : '🔄 Sincronizar'}
                            </button>
                            <button className="ios-btn ios-btn-secondary ios-btn-sm" disabled={!!ocupado}
                              onClick={() => verPix(f.id)}>
                              {ocupado === `pix-${f.id}` ? '...' : '📱 PIX'}
                            </button>
                          </>
                        ) : (
                          <button className="ios-btn ios-btn-primary ios-btn-sm" disabled={!!ocupado}
                            onClick={() => emitir(f.id)}>
                            {ocupado === `charge-${f.id}` ? '...' : '💳 Emitir cobrança'}
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </ListaEmGrade>
            )}
          </div>

          <div style={{ ...card, fontSize: 12, color: 'var(--color-text-secondary)', lineHeight: 1.7 }}>
            <strong style={{ color: 'var(--color-text)' }}>Cliente no Asaas:</strong> a emissão exige que
            o cliente exista no gateway. O gate procura pelo CPF/CNPJ e cria o cadastro se necessário,
            guardando o id — por isso a fatura de um cliente sem CPF/CNPJ não pode ser cobrada.
            <br /><br />
            <strong style={{ color: 'var(--color-text)' }}>Ambiente:</strong> {status.ambiente}.
            Credencial lida de <code>{status.origem_credencial}</code>.
          </div>
        </div>
      )}
    </div>
  )
}
