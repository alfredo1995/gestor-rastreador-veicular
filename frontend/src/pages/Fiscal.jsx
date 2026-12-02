// Nota fiscal de servico (NFS-e).
//
// Servico OPCIONAL, contratado por CNPJ num pacote com franquia mensal. Por
// isso a tela abre pelo estado da contratacao: quem nao contratou precisa
// entender que nao e defeito nem falta de configuracao, e sim um servico que
// nao esta incluso — e a quem falar para contratar.
//
// A credencial do provedor (Asaas ou CaptureServices) vive em Integracoes;
// aqui ficam os dados que a PREFEITURA exige, que sao outros.
//
// Dois provedores, uma franquia: trocar o provedor muda por onde a nota sai,
// nao quantas cabem no mes. Os campos extras do CaptureServices so aparecem
// quando ele esta escolhido — pedir inscricao municipal e PIS/COFINS a quem
// emite pelo Asaas seria pedir dado que nao vai a lugar nenhum.

import { useState, useEffect, useCallback } from 'react'
import api from '../services/api'
import PageHeader from '../components/PageHeader'
import ListaEmGrade from '../components/ListaEmGrade'
import StatusFilterCards from '../components/StatusFilterCards'
import { dataBr } from '../utils/formatting'

const card = { background: 'var(--color-bg-elevated, #fff)', borderRadius: 12, border: '1px solid var(--color-separator)', padding: '16px 18px' }
const input = { width: '100%', padding: '10px 12px', borderRadius: 10, border: '1px solid var(--color-separator)', fontSize: 14 }
const label = { fontSize: 12, fontWeight: 600, color: 'var(--color-text-secondary)', display: 'block', marginBottom: 4 }

const fmtMoeda = (v) => Number(v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const fmtData = (d) => dataBr(d, '-')

// Status do provedor traduzidos. O operador nao tem por que saber o vocabulario
// da API para entender se a nota saiu.
const STATUS = {
  pendente:                 { label: 'Enviando', cor: '#FF9500' },
  SCHEDULED:                { label: 'Agendada', cor: '#007AFF' },
  SYNCHRONIZED:             { label: 'Na prefeitura', cor: '#5856D6' },
  AUTHORIZED:               { label: 'Emitida', cor: '#34C759' },
  PROCESSING_CANCELLATION:  { label: 'Cancelando', cor: '#FF9500' },
  CANCELED:                 { label: 'Cancelada', cor: '#8E8E93' },
  CANCELLATION_DENIED:      { label: 'Cancelamento negado', cor: '#FF3B30' },
  ERROR:                    { label: 'Recusada', cor: '#FF3B30' },
}

/**
 * A FAMILIA de cada status, que e o que o contador pergunta.
 *
 * Oito contadores (um por status do provedor) seriam a propria planilha de
 * volta: ninguem procura "PROCESSING_CANCELLATION", procura "deu errado".
 * Recusada e cancelamento negado moram juntos de proposito — nos dois casos ha
 * trabalho humano a fazer, e e o unico grupo que precisa ser achado rapido.
 */
const FAMILIA = {
  AUTHORIZED: 'emitida',
  CANCELED: 'cancelada',
  ERROR: 'problema',
  CANCELLATION_DENIED: 'problema',
}
const familiaDa = (status) => FAMILIA[status] ?? 'andando'

const CHIP = {
  blue:   { cor: 'var(--color-blue)',           fundo: 'rgba(0,122,255,0.10)' },
  purple: { cor: 'var(--color-purple)',         fundo: 'rgba(175,82,222,0.12)' },
  green:  { cor: 'var(--color-green)',          fundo: 'rgba(52,199,89,0.14)' },
  orange: { cor: 'var(--color-orange)',         fundo: 'rgba(255,149,0,0.14)' },
  gray:   { cor: 'var(--color-text-secondary)', fundo: 'var(--color-surface-tertiary)' },
}

/** Chip colorido por TIPO de informação (padrão do painel). */
function Chip({ cor = 'blue', icone, children }) {
  const c = CHIP[cor] ?? CHIP.blue
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 5,
      padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600,
      color: c.cor, background: c.fundo, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums',
    }}>{icone && <span>{icone}</span>}{children}</span>
  )
}

function StatusBadge({ status }) {
  const s = STATUS[status] ?? { label: status, cor: '#8E8E93' }
  return (
    <span style={{
      padding: '3px 10px', borderRadius: 999, background: `${s.cor}1A`, color: s.cor,
      fontWeight: 700, fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.3,
    }}>{s.label}</span>
  )
}

function KpiBox({ label: titulo, value, sublabel, color }) {
  return (
    <div style={{ ...card, textAlign: 'center' }}>
      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: 0.5 }}>{titulo}</div>
      <div style={{ fontSize: 28, fontWeight: 700, color: color || 'var(--color-text)', marginTop: 6, fontVariantNumeric: 'tabular-nums' }}>{value}</div>
      {sublabel && <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 4 }}>{sublabel}</div>}
    </div>
  )
}

/** Cada motivo de recusa tem uma acao diferente — por isso o codigo, nao o texto. */
const ORIENTACAO = {
  sem_contrato: 'Este e um serviço opcional, contratado a parte por CNPJ. Fale com a central para contratar um pacote.',
  contrato_vencido: 'O contrato do pacote esta fora da vigencia. Fale com a central para renovar.',
  franquia_esgotada: 'A franquia do mês acabou e este pacote não admite excedente. Para seguir emitindo, e preciso trocar de pacote.',
  sem_configuracao: 'Falta informar o serviço municipal exigido pela sua prefeitura. Preencha abaixo.',
  sem_provedor: 'O provedor escolhido para emitir a nota não esta configurado. Configure a credencial em Integracoes.',
}

const PROVEDORES = [
  { valor: 'asaas', nome: 'Asaas', ajuda: 'Usa a mesma credencial da cobranca. O cadastro do prestador fica na conta Asaas.' },
  { valor: 'captureservices', nome: 'CaptureServices', ajuda: 'Portal portalenfse.com.br. Exige usuário e senha em Integracoes e os dados do prestador abaixo.' },
]

export default function Fiscal() {
  const [status, setStatus] = useState(null)
  const [consumo, setConsumo] = useState(null)
  const [notas, setNotas] = useState([])
  const [config, setConfig] = useState(null)
  const [loading, setLoading] = useState(true)
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [emitindo, setEmitindo] = useState(false)
  const [testando, setTestando] = useState(false)
  const [form, setForm] = useState({ invoice_id: '', client_id: '', valor: '', descricao_servico: '' })
  const [filtroNotas, setFiltroNotas] = useState('todas')

  const carregar = useCallback(async () => {
    setErro('')
    try {
      const [s, c, n, cfg] = await Promise.all([
        api.get('/fiscal/status'),
        api.get('/fiscal/consumo').catch(() => ({ data: { data: null } })),
        api.get('/fiscal/notas', { params: { per_page: 30 } }).catch(() => ({ data: { data: [] } })),
        api.get('/fiscal/config').catch(() => ({ data: { data: null } })),
      ])
      setStatus(s.data?.data ?? null)
      setConsumo(c.data?.data ?? null)
      setNotas(n.data?.data ?? [])
      const cf = cfg.data?.data ?? null
      setConfig(cf ?? {
        provider: 'asaas',
        municipal_service_id: '', municipal_service_code: '', municipal_service_name: '',
        descricao_servico: '', aliquota_iss: 0, iss_retido: 0, deducoes: 0, dias_para_emitir: 0,
        inscricao_municipal: '', tributacao_rps: 'T',
        aliquota_pis: 0, aliquota_cofins: 0, aliquota_csll: 0, aliquota_ir: 0,
        aliquota_ibs: 0, aliquota_cbs: 0, layout_2026: 0, email_notificacao: '',
      })
    } catch (e) {
      setErro(e?.response?.data?.message || 'Falha ao carregar dados fiscais.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { carregar() }, [carregar])

  const salvarConfig = async () => {
    setSalvando(true); setErro(''); setAviso('')
    try {
      await api.put('/fiscal/config', {
        provider: config.provider || 'asaas',
        municipal_service_id: config.municipal_service_id || null,
        municipal_service_code: config.municipal_service_code || null,
        municipal_service_name: config.municipal_service_name || null,
        descricao_servico: config.descricao_servico || null,
        aliquota_iss: Number(config.aliquota_iss || 0),
        iss_retido: Number(config.iss_retido) === 1,
        deducoes: Number(config.deducoes || 0),
        dias_para_emitir: Number(config.dias_para_emitir || 0),
        inscricao_municipal: config.inscricao_municipal || null,
        tributacao_rps: config.tributacao_rps || 'T',
        aliquota_pis: Number(config.aliquota_pis || 0),
        aliquota_cofins: Number(config.aliquota_cofins || 0),
        aliquota_csll: Number(config.aliquota_csll || 0),
        aliquota_ir: Number(config.aliquota_ir || 0),
        aliquota_ibs: Number(config.aliquota_ibs || 0),
        aliquota_cbs: Number(config.aliquota_cbs || 0),
        layout_2026: Number(config.layout_2026) === 1,
        email_notificacao: config.email_notificacao || '',
      })
      setAviso('Dados fiscais salvos.')
      carregar()
    } catch (e) {
      setErro(e?.response?.data?.message || 'Falha ao salvar.')
    } finally {
      setSalvando(false)
    }
  }

  const emitir = async () => {
    setEmitindo(true); setErro(''); setAviso('')
    try {
      const body = {}
      if (form.invoice_id) body.invoice_id = Number(form.invoice_id)
      if (form.client_id) body.client_id = Number(form.client_id)
      if (form.valor) body.valor = Number(form.valor)
      if (form.descricao_servico) body.descricao_servico = form.descricao_servico

      const r = await api.post('/fiscal/notas', body)
      setAviso(r.data?.message || 'Nota solicitada.')
      setForm({ invoice_id: '', client_id: '', valor: '', descricao_servico: '' })
      carregar()
    } catch (e) {
      const d = e?.response?.data
      setErro([d?.message, ORIENTACAO[d?.motivo]].filter(Boolean).join(' — ') || 'Falha ao emitir.')
    } finally {
      setEmitindo(false)
    }
  }

  // Testar a credencial antes de emitir: descobrir que a senha do portal esta
  // errada no meio de uma emissao ja gravou nota e ja assustou alguem.
  const testarProvedor = async () => {
    setTestando(true); setErro(''); setAviso('')
    try {
      const r = await api.post('/fiscal/provedor/testar')
      const d = r.data?.data
      if (d?.ok) setAviso(d.mensagem + (d.team_id ? ` (equipe ${d.team_id})` : ''))
      else setErro(d?.mensagem || 'Falha ao testar o provedor.')
      carregar()
    } catch (e) {
      setErro(e?.response?.data?.message || 'Falha ao testar o provedor.')
    } finally {
      setTestando(false)
    }
  }

  const cancelarNota = async (nota) => {
    const motivo = window.prompt('Motivo do cancelamento:')
    if (!motivo) return
    setErro(''); setAviso('')
    try {
      await api.post(`/fiscal/notas/${nota.id}/cancelar`, { motivo })
      setAviso('Cancelamento solicitado.')
      carregar()
    } catch (e) {
      setErro(e?.response?.data?.message || 'Falha ao cancelar.')
    }
  }

  if (loading) return <div style={{ padding: 24 }}>Carregando…</div>

  const contratado = status?.contratado
  const provedor = config?.provider || status?.provedor || 'asaas'
  const pacote = status?.pacote
  const incluidas = pacote?.notas_incluidas ?? 0
  const usadas = status?.uso ?? 0
  const pct = incluidas > 0 ? Math.min(100, Math.round((usadas / incluidas) * 100)) : 0

  return (
    <div style={{ padding: 24, display: 'grid', gap: 18 }}>
      <PageHeader title="Nota Fiscal" icon="🧾" color="indigo"
        subtitle="Emissão de NFS-e — serviço opcional, contratado a parte por CNPJ" />

      {erro && <div className="ios-card" style={{ padding: 14, marginBottom: 14, borderLeft: '4px solid #FF3B30', color: '#FF3B30' }}>⚠️ {erro}</div>}
      {aviso && <div className="ios-card" style={{ padding: 14, marginBottom: 14, borderLeft: '4px solid #34C759', color: 'var(--color-green)' }}>✅ {aviso}</div>}

      {/* Nao contratado: a tela para aqui e explica. Mostrar formulario de
          emissao para quem nao pode emitir so gera tentativa e frustracao. */}
      {!contratado && (
        <div className="ios-card" style={{ padding: 16, marginBottom: 16, borderLeft: '4px solid var(--color-orange)' }}>
          <div style={{ fontWeight: 700, marginBottom: 6, display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 18 }}>🔒</span>Emissao de nota fiscal nao contratada
          </div>
          <div style={{ color: 'var(--color-text-secondary)', fontSize: 14 }}>
            {ORIENTACAO.sem_contrato}
          </div>
        </div>
      )}

      {contratado && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
            <KpiBox label="Pacote" value={pacote?.nome ?? '-'} sublabel={`CNPJ ${status?.contrato?.cnpj ?? '-'}`} />
            <KpiBox label="Emitidas no mês" value={usadas} sublabel={`franquia: ${incluidas}`} />
            <KpiBox
              label="Restantes"
              value={status?.restantes ?? 0}
              color={status?.restantes > 0 ? '#34C759' : '#FF3B30'}
              sublabel={pacote?.valor_excedente === null ? 'sem excedente' : `excedente ${fmtMoeda(pacote?.valor_excedente)}/nota`}
            />
            <KpiBox
              label="Excedentes"
              value={consumo?.excedentes ?? 0}
              color={(consumo?.excedentes ?? 0) > 0 ? '#FF9500' : undefined}
              sublabel={consumo?.valor_excedente_total !== null && consumo?.valor_excedente_total !== undefined
                ? fmtMoeda(consumo.valor_excedente_total) : '—'}
            />
          </div>

          <div style={card}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 6 }}>
              <span style={{ fontWeight: 700 }}>📊 Franquia de {status?.periodo}</span>
              <span style={{ color: 'var(--color-text-secondary)' }}>{usadas} de {incluidas}</span>
            </div>
            <div style={{ height: 8, borderRadius: 999, background: 'var(--color-separator)', overflow: 'hidden' }}>
              <div style={{ width: `${pct}%`, height: '100%', background: pct >= 100 ? '#FF3B30' : pct >= 80 ? '#FF9500' : '#34C759' }} />
            </div>
            {status?.proxima_excedente && (
              <div style={{ marginTop: 8, fontSize: 12, color: '#FF9500' }}>
                A franquia acabou. As proximas notas entram como excedente e serao cobradas a parte.
              </div>
            )}
          </div>

          {!status?.pode_emitir && status?.motivo && (
            <div style={{ ...card, borderColor: '#FF9500' }}>
              <div style={{ fontWeight: 700, marginBottom: 4 }}>{status.mensagem}</div>
              <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>{ORIENTACAO[status.motivo]}</div>
            </div>
          )}

          {/* Emitir */}
          <div style={card}>
            <div style={{ fontWeight: 700, marginBottom: 12, display: 'flex', alignItems: 'center', gap: 7 }}><span style={{ fontSize: 16 }}>🧾</span>Emitir nota</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12 }}>
              <div>
                <label style={label}>Fatura (id)</label>
                <input style={input} value={form.invoice_id} onChange={(e) => setForm({ ...form, invoice_id: e.target.value })} placeholder="da fatura" />
              </div>
              <div>
                <label style={label}>ou Cliente (id)</label>
                <input style={input} value={form.client_id} onChange={(e) => setForm({ ...form, client_id: e.target.value })} placeholder="nota avulsa" />
              </div>
              <div>
                <label style={label}>Valor</label>
                <input style={input} value={form.valor} onChange={(e) => setForm({ ...form, valor: e.target.value })} placeholder="da fatura, se vazio" />
              </div>
              <div style={{ gridColumn: '1 / -1' }}>
                <label style={label}>Descrição do serviço</label>
                <input style={input} value={form.descricao_servico} onChange={(e) => setForm({ ...form, descricao_servico: e.target.value })} placeholder="usa a descrição padrao, se vazio" />
              </div>
            </div>
            <button className="ios-btn"
              onClick={emitir}
              disabled={emitindo || !status?.pode_emitir}
              style={{ marginTop: 12, borderRadius: 10, border: 'none',
                background: status?.pode_emitir ? '#007AFF' : 'var(--color-separator)',
                color: status?.pode_emitir ? '#fff' : 'var(--color-text-secondary)',
                fontWeight: 700, cursor: status?.pode_emitir ? 'pointer' : 'not-allowed' }}
            >
              {emitindo ? 'Emitindo…' : 'Emitir nota'}
            </button>
          </div>
        </>
      )}

      {/* Provedor — de onde a nota sai. Fica antes dos dados da prefeitura
          porque a escolha decide quais campos abaixo sao exigidos. */}
      <div className="ios-list-header" style={{ padding: '4px 2px 8px', display: 'flex', alignItems: 'center', gap: 7 }}>
        <span style={{ fontSize: 15 }}>📨</span>Provedor de emissao
      </div>
      <div className="ios-card" style={{
        padding: 16, marginBottom: 16,
        borderLeft: `4px solid ${status?.provedor_pronto ? '#34C759' : '#FF9500'}`,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 200 }}>
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>
              {PROVEDORES.find((p) => p.valor === provedor)?.ajuda}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {status?.provedor_pronto
              ? <Chip cor="green" icone="🔑">credencial ok</Chip>
              : <Chip cor="orange" icone="🔑">sem credencial</Chip>}
            <button className="ios-btn ios-btn-secondary ios-btn-sm" onClick={testarProvedor} disabled={testando}>
              {testando ? 'Testando…' : 'Testar credencial'}
            </button>
          </div>
        </div>

        <div style={{ marginTop: 12, maxWidth: 320 }}>
          <label style={label}>Emitir pela</label>
          <select style={input} value={provedor}
            onChange={(e) => setConfig({ ...config, provider: e.target.value })}>
            {PROVEDORES.map((p) => <option key={p.valor} value={p.valor}>{p.nome}</option>)}
          </select>
        </div>

        {/* Trocar o provedor nao mexe nas notas ja emitidas: cada uma guarda
            por onde saiu e continua sendo consultada la. */}
        <div style={{ marginTop: 8, fontSize: 12, color: 'var(--color-text-secondary)' }}>
          A troca vale para as proximas notas. As ja emitidas continuam sendo consultadas no provedor que as emitiu,
          e a franquia do pacote e a mesma nos dois.
        </div>
      </div>

      {/* Dados da prefeitura — aparecem mesmo sem contrato, para adiantar */}
      <div className="ios-list-header" style={{ padding: '4px 2px 8px', display: 'flex', alignItems: 'center', gap: 7 }}>
        <span style={{ fontSize: 15 }}>🏛️</span>Dados exigidos pela prefeitura
      </div>
      <div className="ios-card" style={{ padding: 16, marginBottom: 16 }}>
        <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginBottom: 12 }}>
          Quando sua prefeitura publica a lista de servicos, use o <b>ID</b>. Quando não publica, use o <b>código</b>.
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
          <div>
            <label style={label}>ID do serviço municipal</label>
            <input style={input} value={config?.municipal_service_id ?? ''} onChange={(e) => setConfig({ ...config, municipal_service_id: e.target.value })} />
          </div>
          <div>
            <label style={label}>Código do serviço</label>
            <input style={input} value={config?.municipal_service_code ?? ''} onChange={(e) => setConfig({ ...config, municipal_service_code: e.target.value })} />
          </div>
          <div>
            <label style={label}>Nome do serviço</label>
            <input style={input} value={config?.municipal_service_name ?? ''} onChange={(e) => setConfig({ ...config, municipal_service_name: e.target.value })} />
          </div>
          <div>
            <label style={label}>Aliquota ISS (%)</label>
            <input style={input} value={config?.aliquota_iss ?? 0} onChange={(e) => setConfig({ ...config, aliquota_iss: e.target.value })} />
          </div>
          <div>
            <label style={label}>ISS retido</label>
            <select style={input} value={Number(config?.iss_retido) === 1 ? '1' : '0'} onChange={(e) => setConfig({ ...config, iss_retido: Number(e.target.value) })}>
              <option value="0">Não</option>
              <option value="1">Sim</option>
            </select>
          </div>
          <div>
            <label style={label}>Dias ate a competencia</label>
            <input style={input} value={config?.dias_para_emitir ?? 0} onChange={(e) => setConfig({ ...config, dias_para_emitir: e.target.value })} />
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <label style={label}>Descrição padrao do serviço</label>
            <input style={input} value={config?.descricao_servico ?? ''} onChange={(e) => setConfig({ ...config, descricao_servico: e.target.value })} placeholder="Ex.: Monitoramento e rastreamento veicular" />
          </div>
        </div>

        {/* So o CaptureServices manda prestador e tributos em cada emissao.
            No Asaas esses dados vivem na conta do gateway. */}
        {provedor === 'captureservices' && (
          <div style={{ marginTop: 18, paddingTop: 16, borderTop: '1px solid var(--color-separator)' }}>
            <div style={{ fontWeight: 700, marginBottom: 4 }}>Dados do prestador (CaptureServices)</div>
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginBottom: 12 }}>
              O portal nao guarda o cadastro do emitente: estes campos vao em <b>toda</b> emissao.
              A nota sai sob o CNPJ do contrato ({status?.contrato?.cnpj ?? 'sem contrato'}).
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
              <div>
                <label style={label}>Inscricao municipal</label>
                <input style={input} value={config?.inscricao_municipal ?? ''} onChange={(e) => setConfig({ ...config, inscricao_municipal: e.target.value })} placeholder="obrigatória" />
              </div>
              <div>
                <label style={label}>Tributacao do RPS</label>
                <input style={input} value={config?.tributacao_rps ?? 'T'} onChange={(e) => setConfig({ ...config, tributacao_rps: e.target.value })} placeholder="T = tributado no municipio" />
              </div>
              <div>
                <label style={label}>PIS (%)</label>
                <input style={input} value={config?.aliquota_pis ?? 0} onChange={(e) => setConfig({ ...config, aliquota_pis: e.target.value })} />
              </div>
              <div>
                <label style={label}>COFINS (%)</label>
                <input style={input} value={config?.aliquota_cofins ?? 0} onChange={(e) => setConfig({ ...config, aliquota_cofins: e.target.value })} />
              </div>
              <div>
                <label style={label}>CSLL (%)</label>
                <input style={input} value={config?.aliquota_csll ?? 0} onChange={(e) => setConfig({ ...config, aliquota_csll: e.target.value })} />
              </div>
              <div>
                <label style={label}>IR (%)</label>
                <input style={input} value={config?.aliquota_ir ?? 0} onChange={(e) => setConfig({ ...config, aliquota_ir: e.target.value })} />
              </div>
              <div>
                <label style={label}>E-mail para copia da nota</label>
                <input style={input} value={config?.email_notificacao ?? ''} onChange={(e) => setConfig({ ...config, email_notificacao: e.target.value })} placeholder="vazio: usa o e-mail do cliente" />
              </div>
              <div>
                <label style={label}>Layout da nota</label>
                <select style={input} value={Number(config?.layout_2026) === 1 ? '1' : '0'} onChange={(e) => setConfig({ ...config, layout_2026: Number(e.target.value) })}>
                  <option value="0">Classico (eNFSe)</option>
                  <option value="1">2026 — com IBS e CBS</option>
                </select>
              </div>
              {Number(config?.layout_2026) === 1 && (
                <>
                  <div>
                    <label style={label}>IBS (%)</label>
                    <input style={input} value={config?.aliquota_ibs ?? 0} onChange={(e) => setConfig({ ...config, aliquota_ibs: e.target.value })} />
                  </div>
                  <div>
                    <label style={label}>CBS (%)</label>
                    <input style={input} value={config?.aliquota_cbs ?? 0} onChange={(e) => setConfig({ ...config, aliquota_cbs: e.target.value })} />
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        <button className="ios-btn ios-btn-primary" onClick={salvarConfig} disabled={salvando}
          style={{ marginTop: 12 }}>
          {salvando ? 'Salvando…' : 'Salvar dados fiscais'}
        </button>
      </div>

      {/* Notas emitidas em CARTÕES: borda na cor do status, número no título,
          valor/competência/franquia como chips e os arquivos como botões. A
          tabela antiga tinha sete colunas e rolava para o lado no celular —
          "Cancelar" e o motivo da recusa ficavam fora da tela. */}
      <div className="ios-list-header" style={{ padding: '4px 2px 8px', display: 'flex', alignItems: 'center', gap: 7 }}>
        <span style={{ fontSize: 15 }}>🧾</span>Notas emitidas
      </div>

      {/* O contador FILTRA. Numa lista com as notas do mes inteiro, as duas
          recusadas sao as unicas que pedem acao — e achavam-se rolando. */}
      {notas.length > 0 && (
        <StatusFilterCards
          filters={[
            { key: 'todas', label: 'Todas', color: '#007AFF' },
            { key: 'emitida', label: 'Emitidas', color: '#34C759' },
            { key: 'andando', label: 'Em andamento', color: '#FF9500' },
            { key: 'problema', label: 'Com problema', color: '#FF3B30' },
            { key: 'cancelada', label: 'Canceladas', color: '#8E8E93' },
          ]}
          active={filtroNotas}
          counts={notas.reduce(
            (acc, n) => ({ ...acc, todas: acc.todas + 1, [familiaDa(n.status)]: (acc[familiaDa(n.status)] ?? 0) + 1 }),
            { todas: 0, emitida: 0, andando: 0, problema: 0, cancelada: 0 },
          )}
          onChange={setFiltroNotas}
        />
      )}

      {notas.length === 0 ? (
        <div className="ios-empty">
          <div style={{ fontSize: 46, marginBottom: 10, lineHeight: 1 }}>🧾</div>
          <div className="ios-empty-title">Nenhuma nota emitida</div>
          <div className="ios-empty-text">As notas aparecem aqui assim que a primeira fatura for emitida com NFS-e ligada.</div>
        </div>
      ) : (
        <ListaEmGrade min={320}>
          {(filtroNotas === 'todas' ? notas : notas.filter((n) => familiaDa(n.status) === filtroNotas)).map((n) => {
            const s = STATUS[n.status] ?? { label: n.status, cor: '#8E8E93' }
            return (
              <div key={n.id} className="ios-card" style={{
                padding: 14, paddingLeft: 16, borderLeft: `4px solid ${s.cor}`,
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                  <span style={{ fontWeight: 700, fontSize: 15 }}>
                    {n.numero ? `Nota ${n.numero}` : 'Nota sem número ainda'}
                  </span>
                  <span className="badge-no-titulo"><StatusBadge status={n.status} /></span>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', marginBottom: 10 }}>
                  <span className="badge-nos-atributos"><StatusBadge status={n.status} /></span>
                  <Chip cor="green" icone="💰">{fmtMoeda(n.valor)}</Chip>
                  <Chip cor="blue" icone="📅">{fmtData(n.competencia)}</Chip>
                  {Number(n.excedente) === 1
                    ? <Chip cor="orange" icone="⚠️">excedente da franquia</Chip>
                    : <Chip cor="gray" icone="📦">inclusa na franquia</Chip>}
                </div>

                {/* O motivo da recusa é a informação mais útil da linha: quem
                    emite precisa dele para corrigir e reenviar. */}
                {n.status === 'ERROR' && n.erro && (
                  <div style={{
                    fontSize: 13, color: '#FF3B30', background: 'rgba(255,59,48,0.08)',
                    borderRadius: 10, padding: '8px 12px', marginBottom: 10,
                  }}>{n.erro}</div>
                )}

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                  {n.pdf_url && (
                    <a className="ios-btn ios-btn-secondary ios-btn-sm" href={n.pdf_url} target="_blank" rel="noreferrer">📄 PDF</a>
                  )}
                  {n.xml_url && (
                    <a className="ios-btn ios-btn-secondary ios-btn-sm" href={n.xml_url} target="_blank" rel="noreferrer">🗂️ XML</a>
                  )}
                  {!n.pdf_url && !n.xml_url && (
                    <span style={{ fontSize: 12, color: 'var(--color-text-tertiary)' }}>Sem arquivos ainda</span>
                  )}
                  {['SCHEDULED', 'SYNCHRONIZED', 'AUTHORIZED'].includes(n.status) && (
                    <div className="acoes-cartao" style={{ display: 'flex', gap: 8, marginLeft: 'auto' }}>
                      <button className="ios-btn ios-btn-secondary ios-btn-sm" style={{ color: 'var(--color-red)' }}
                        onClick={() => cancelarNota(n)}>Cancelar</button>
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </ListaEmGrade>
      )}
    </div>
  )
}
