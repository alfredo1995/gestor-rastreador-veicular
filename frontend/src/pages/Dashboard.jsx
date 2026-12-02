import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import api from '../services/api'
import PageHeader from '../components/PageHeader'
import ListaEmGrade from '../components/ListaEmGrade'
import { useAuth } from '../contexts/AuthContext'
import T from '../components/Term'
import { dataBr } from '../utils/formatting'

// SVG icons inline (estilo SF Symbols / Feather).
const Icons = {
  user: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" /></svg>,
  alert: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3l10 18H2L12 3z" /><path d="M12 10v5" /><circle cx="12" cy="18" r="0.5" fill="currentColor" /></svg>,
  car: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 17h14l-2-7H7l-2 7z" /><circle cx="8" cy="17" r="2" /><circle cx="16" cy="17" r="2" /></svg>,
  add: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M12 8v8M8 12h8" /></svg>,
  wrench: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M14.7 6.3a4 4 0 0 1 5 5l-9 9a3 3 0 0 1-4.5-4.5l9-9z" /><path d="M3 21l4-4" /></svg>,
  device: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><rect x="6" y="3" width="12" height="18" rx="2" /><circle cx="12" cy="18" r="0.5" fill="currentColor" /></svg>,
  chip: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="5" width="14" height="14" rx="2" /><path d="M9 9h6v6H9z" /><path d="M3 9h2M3 15h2M19 9h2M19 15h2M9 3v2M15 3v2M9 19v2M15 19v2" /></svg>,
  team: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="8" r="3" /><circle cx="17" cy="9" r="2.5" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M14 20c0-2.5 2-4.5 4.5-4.5S23 17.5 23 20" /></svg>,
  hammer: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 5l5 5-3 3-5-5z" /><path d="M11 8l-7 7 3 3 7-7" /></svg>,
  clipboard: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><rect x="6" y="4" width="12" height="17" rx="2" /><path d="M9 4V3a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v1" /><path d="M9 11h6M9 15h4" /></svg>,
  check: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M8 12.5l3 3 5-6" /></svg>,
  clock: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>,
  briefcase: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2" /></svg>,
  activity: <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 12h-4l-3 9L9 3l-3 9H2" /></svg>,
  trendUp: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 17l6-6 4 4 8-8" /><path d="M14 7h7v7" /></svg>,
  trendDown: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7l6 6 4-4 8 8" /><path d="M14 17h7v-7" /></svg>,
  dollar: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v18" /><path d="M16 7H10a3 3 0 0 0 0 6h4a3 3 0 0 1 0 6H7" /></svg>,
}

const STATUS_BADGE = {
  pago:        { fg: '#34C759', bg: 'rgba(52,199,89,0.15)' },
  pendente:    { fg: '#FF9500', bg: 'rgba(255,149,0,0.15)' },
  cancelado:   { fg: '#FF3B30', bg: 'rgba(255,59,48,0.15)' },
  vencida:     { fg: '#FF3B30', bg: 'rgba(255,59,48,0.15)' },
  inadimplente: { fg: '#FF3B30', bg: 'rgba(255,59,48,0.15)' },
}

function fmtMoney(v) { return Number(v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) }
function fmtNum(v)  { return Number(v ?? 0).toLocaleString('pt-BR') }

// Visão de Gestão - cards das features do roadmap completo. Cada card é
// clicável, leva pra página correspondente, mostra o indicador-chave +
// um sub-valor (ex.: "MRR R$ 81 mil · 539 clientes").
function RoadmapKpis({ extras, navigate }) {
  const cards = [
    {
      key: 'strategic',
      title: <T term="MRR">MRR</T>,
      value: fmtMoney(extras.strategic?.mrr_atual),
      // "N clientes ativos" escondia o que importa quando o MRR esta baixo:
      // quantos deles a cobranca realmente alcanca. Cliente sem placa ATIVADA
      // conta como ativo e nao gera fatura nenhuma.
      sub: (extras.strategic?.clientes_faturaveis ?? 0) < (extras.strategic?.clientes_ativos ?? 0)
        ? `${fmtNum(extras.strategic?.clientes_faturaveis)} de ${fmtNum(extras.strategic?.clientes_ativos)} clientes faturados`
        : `${fmtNum(extras.strategic?.clientes_ativos)} clientes ativos`,
      color: '#007AFF',
      icon: 'dollar',
      onClick: () => navigate('/strategic'),
    },
    {
      key: 'churn',
      title: <T term="CHURN">Churn 3m</T>,
      value: `${extras.strategic?.churn_resumo?.taxa_3m ?? 0}%`,
      sub: <><T term="LTV">LTV</T> {fmtMoney(extras.strategic?.ltv)}</>,
      color: (extras.strategic?.churn_resumo?.taxa_3m ?? 0) < 2 ? '#34C759' : (extras.strategic?.churn_resumo?.taxa_3m ?? 0) < 5 ? '#FF9500' : '#FF3B30',
      icon: 'trendDown',
      onClick: () => navigate('/strategic'),
    },
    {
      key: 'leads',
      title: 'Funil de Vendas',
      value: fmtNum(extras.funnel?.em_andamento),
      sub: `${extras.funnel?.win_rate_pct ?? 0}% win rate · ${fmtNum(extras.funnel?.ganhos)} ganhos`,
      color: '#5856D6',
      icon: 'briefcase',
      onClick: () => navigate('/leads'),
    },
    {
      key: 'nps',
      title: <T term="NPS">NPS Score</T>,
      value: extras.nps?.nps_score ?? 0,
      sub: `${fmtNum(extras.nps?.respondidos)} respostas · nota ${extras.nps?.nota_media ?? 0}`,
      color: (extras.nps?.nps_score ?? 0) >= 50 ? '#34C759' : (extras.nps?.nps_score ?? 0) >= 0 ? '#FF9500' : '#FF3B30',
      icon: 'check',
      onClick: () => navigate('/nps'),
    },
    {
      key: 'referrals',
      title: 'Indicações',
      value: fmtNum(extras.referrals?.total),
      sub: `${fmtNum(extras.referrals?.convertidas)} convertidas · ${fmtMoney(extras.referrals?.recompensa_paga)} pago`,
      color: '#34C759',
      icon: 'team',
      onClick: () => navigate('/referrals'),
    },
    {
      key: 'agenda',
      title: 'Agenda Hoje',
      value: fmtNum(extras.agendaHoje),
      sub: 'OS agendadas para hoje',
      color: '#FF9500',
      icon: 'wrench',
      onClick: () => navigate('/agenda'),
    },
    {
      key: 'dunning',
      title: 'Cobranças em Atraso',
      value: fmtNum(extras.dunning?.atrasados?.qtd),
      sub: fmtMoney(extras.dunning?.atrasados?.total),
      color: '#FF3B30',
      icon: 'alert',
      onClick: () => navigate('/dunning'),
    },
    {
      key: 'fechamentos',
      title: 'Fechamentos do Mês',
      value: fmtNum(extras.payoutsPendentes),
      sub: `${fmtMoney(extras.payoutsTotal)} a pagar`,
      color: '#AF52DE',
      icon: 'briefcase',
      onClick: () => navigate('/fechamentos/vendedores'),
    },
  ]

  return (
    <div style={{
      display: 'grid',
      gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
      gap: 12,
      marginBottom: 24,
    }}>
      {cards.map((c) => (
        <button className="ios-btn"
          key={c.key}
          type="button"
          onClick={c.onClick}
          style={{ background: 'var(--color-bg-elevated, #fff)',
            borderRadius: 14,
            border: `1px solid var(--color-separator)`,
            borderLeft: `4px solid ${c.color}`,
            textAlign: 'left',
            cursor: 'pointer',
            transition: 'all 0.15s',
            display: 'flex',
            flexDirection: 'column',
            gap: 4 }}
          onMouseEnter={(e) => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = '0 4px 16px rgba(0,0,0,0.08)' }}
          onMouseLeave={(e) => { e.currentTarget.style.transform = 'translateY(0)'; e.currentTarget.style.boxShadow = 'none' }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: 0.4 }}>{c.title}</span>
            <span style={{ color: c.color, opacity: 0.7 }}>{Icons[c.icon]}</span>
          </div>
          <div style={{ fontSize: 26, fontWeight: 700, color: c.color, fontVariantNumeric: 'tabular-nums', lineHeight: 1 }}>{c.value}</div>
          <div style={{ fontSize: 11, color: 'var(--color-text-secondary)', marginTop: 2 }}>{c.sub}</div>
        </button>
      ))}
    </div>
  )
}
// Serve so ao vencimento da fatura, que e coluna DATE — por isso `dataBr`,
// que forca UTC. Sem isso o vencimento aparecia um dia antes.
function fmtDate(v) {
  try {
    return dataBr(v, '-')
  } catch { return String(v) }
}

// Quais widgets do dashboard exibir. Configuravel em /settings -> Dashboard.
// Default: tudo. Persistencia em localStorage (chave compartilhada com Settings).
// Estrutura aninhada: blocos principais + sub-objetos com KPIs individuais
// dentro de cada bloco que tem multiplos cards.
const KPIS_DEFAULT = {
  carousel_kpis: {
    clientes_ativos: true, clientes_inadimplentes: true,
    veiculos_ativos: true, novos_clientes_mes: true,
    instalacoes_mes: true, rastreadores_estoque: true,
    chips_disponiveis: true, vendedores_ativos: true,
    instaladores_ativos: true, os_abertas: true,
  },
  miniLeft_kpis: { veiculos_ativos: true, instalacoes_mes: true },
  miniRight_kpis: { vendedores_ativos: true, instaladores_ativos: true, tickets_abertos: true },
}

const WIDGETS_DEFAULT = {
  carousel: true, overview: true, miniLeft: true, weekly: true,
  topPlanos: true, miniRight: true, recent: true, welcome: true,
  ...KPIS_DEFAULT,
}

function loadWidgets() {
  try {
    const raw = localStorage.getItem('rastor.dashboard.widgets')
    if (!raw) return WIDGETS_DEFAULT
    const parsed = JSON.parse(raw)
    return {
      ...WIDGETS_DEFAULT,
      ...parsed,
      // merge profundo dos sub-objetos
      carousel_kpis: { ...KPIS_DEFAULT.carousel_kpis, ...(parsed.carousel_kpis ?? {}) },
      miniLeft_kpis: { ...KPIS_DEFAULT.miniLeft_kpis, ...(parsed.miniLeft_kpis ?? {}) },
      miniRight_kpis: { ...KPIS_DEFAULT.miniRight_kpis, ...(parsed.miniRight_kpis ?? {}) },
    }
  } catch { return WIDGETS_DEFAULT }
}

export default function Dashboard() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [widgets] = useState(loadWidgets)
  const [extras, setExtras] = useState(null) // KPIs unificados das novas features

  useEffect(() => {
    api.get('/dashboard')
      .then(r => setData(r.data.data))
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  // KPIs unificados das features do roadmap (Strategic, Leads, NPS, Referrals,
  // Dunning, Agenda, Payouts). Chamadas em paralelo, falhas individuais nao
  // bloqueiam o restante.
  useEffect(() => {
    const today = new Date().toISOString().slice(0, 10)
    const periodo = today.slice(0, 7)
    Promise.allSettled([
      api.get('/reports/strategic', { params: { meses: 12 } }),
      api.get('/leads/funnel',       { params: { meses: 3 } }),
      api.get('/nps/stats',          { params: { meses: 3 } }),
      api.get('/referrals/stats',    { params: { meses: 3 } }),
      api.get('/dunning/stats'),
      api.get('/agenda',             { params: { date_from: today, date_to: today } }),
      api.get('/payouts',            { params: { tipo: 'vendedor', periodo } }),
    ]).then((results) => {
      const get = (i) => results[i].status === 'fulfilled' ? (results[i].value?.data?.data ?? null) : null
      const agendaItems = Array.isArray(get(5)) ? get(5) : []
      const payouts = Array.isArray(get(6)) ? get(6) : []
      setExtras({
        strategic: get(0),
        funnel: get(1),
        nps: get(2),
        referrals: get(3),
        dunning: get(4),
        agendaHoje: agendaItems.length,
        payoutsPendentes: payouts.filter((p) => p.status !== 'pago').length,
        payoutsTotal: payouts.reduce((s, p) => s + Number(p.valor_total ?? 0), 0),
      })
    })
  }, [])

  if (loading) return <div className="ios-loading"><div className="ios-spinner" /></div>

  // Carrossel: 10 cards no estilo CentralMax (cor por familia, fundo light + icone+titulo+numero na cor cheia)
  // Cada item tem 'key' que casa com widgets.carousel_kpis para toggle individual.
  const carouselItemsAll = [
    { key: 'clientes_ativos',       title: 'Clientes Ativos',    value: fmtNum(data?.clientes_ativos),         icon: 'user',      family: 'primary' },
    { key: 'clientes_inadimplentes', title: 'Inadimplentes',     value: fmtNum(data?.clientes_inadimplentes),  icon: 'alert',     family: 'danger' },
    { key: 'veiculos_ativos',       title: 'Veículos Ativos',    value: fmtNum(data?.veiculos_ativos),         icon: 'car',       family: 'success' },
    { key: 'novos_clientes_mes',    title: 'Novos no Mês',       value: fmtNum(data?.novos_clientes_mes),      icon: 'add',       family: 'info' },
    { key: 'instalacoes_mes',       title: 'Instalações Mês',    value: fmtNum(data?.instalacoes_mes),         icon: 'wrench',    family: 'warning' },
    // O numero e o de rastreadores EM ESTOQUE, nao o total. Com os 415
    // equipamentos da base todos instalados, o cartao mostrava "Rastreadores 0"
    // — e quem olhava o painel entendia que nao havia rastreador nenhum.
    { key: 'rastreadores_estoque', title: 'Rastreadores em Estoque', value: fmtNum(data?.rastreadores_estoque),    icon: 'device',    family: 'secondary' },
    { key: 'chips_disponiveis',     title: 'Chips Disponíveis',  value: fmtNum(data?.chips_disponiveis),       icon: 'chip',      family: 'danger' },
    { key: 'vendedores_ativos',     title: 'Vendedores',         value: fmtNum(data?.vendedores_ativos),       icon: 'team',      family: 'primary' },
    { key: 'instaladores_ativos',   title: 'Instaladores',       value: fmtNum(data?.instaladores_ativos),     icon: 'hammer',    family: 'warning' },
    { key: 'os_abertas',            title: 'OS Abertas',         value: fmtNum(data?.os_abertas),              icon: 'clipboard', family: 'info' },
  ]
  const carouselItems = carouselItemsAll.filter(it => widgets.carousel_kpis?.[it.key] !== false)

  const chartData = data?.faturamento_por_mes || []
  const maxChart = Math.max(...chartData.map(m => Number(m.total) || 1), 1)

  const topPlanos = data?.top_planos ?? data?.top_servicos ?? []
  const totalTop = topPlanos.reduce((s, t) => s + Number(t.total), 0) || 1
  const progressColors = ['primary', 'secondary', 'success', 'warning', 'danger']

  const recentes = data?.faturas_recentes || []

  return (
    <div className="dashboard cm">
      <PageHeader
        title="Dashboard"
        subtitle="Painel administrativo gerencial - indicadores e resumo operacional"
        icon="🏠"
        color="blue"
      />

      {/* VISÃO DE GESTÃO - cards do roadmap completo (clicáveis pra cada feature) */}
      {extras && <RoadmapKpis extras={extras} navigate={navigate} />}

      {/* CAROUSEL TOP STATS */}
      {widgets.carousel && carouselItems.length > 0 && (
        <div className="cm-stat-carousel">
          {carouselItems.map((item) => (
            <div key={item.key} className={`cm-stat-item cm-bg-${item.family}`}>
              <div className="cm-stat-icon">{Icons[item.icon]}</div>
              <p className="cm-stat-title">{item.title}</p>
              <h5 className="cm-stat-number">{item.value}</h5>
            </div>
          ))}
        </div>
      )}

      {/* ROW 1: Visao Geral (8) + 2 mini cards (4) */}
      {(widgets.overview || widgets.miniLeft) && (
      <div className="cm-row">
        {widgets.overview && (
        <div className={widgets.miniLeft ? 'cm-col-8' : 'cm-col-8 cm-col-12'}>
          <div className="cm-card">
            <div className="cm-card-body">
              <div className="cm-overview-header">
                <div>
                  <h4 className="cm-card-title">Visão Geral</h4>
                  <p className="cm-card-subtitle">Faturamento por mês (últimos 6 meses)</p>
                </div>
              </div>
              <div className="cm-overview-content">
                <div className="cm-overview-chart-wrap">
                  <div className="cm-overview-chart-area">
                    {chartData.length > 0 ? chartData.map((m, i) => {
                      const pct = Math.max(5, (Number(m.total) / maxChart) * 100)
                      const label = (m.mes || '').slice(5)
                      return (
                        <div key={i} className="cm-chart-col">
                          <div className="cm-chart-bar-wrap">
                            <div className="cm-chart-bar" style={{ height: `${pct}%` }} title={fmtMoney(m.total)} />
                          </div>
                          <span className="cm-chart-label">{label || '?'}</span>
                          <span className="cm-chart-value">{fmtMoney(m.total)}</span>
                        </div>
                      )
                    }) : (
                      <div className="cm-empty">Sem dados no período</div>
                    )}
                  </div>
                </div>
                <div className="cm-overview-stats">
                  <div className="cm-overview-stat-item">
                    <div className="cm-overview-stat-icon cm-bg-primary-icon">{Icons.activity}</div>
                    <div>
                      <h4 className="cm-overview-stat-value">{fmtMoney(data?.receita_mensal)}</h4>
                      <p className="cm-overview-stat-label">Receita do mês</p>
                    </div>
                  </div>
                  <div className="cm-overview-list">
                    <div className="cm-overview-list-item">
                      <span className="cm-dot cm-dot-success" />
                      <div>
                        <p className="cm-overview-list-label">Lucro do mês</p>
                        <h6>{fmtMoney(data?.lucro_mensal)}</h6>
                      </div>
                    </div>
                    <div className="cm-overview-list-item">
                      <span className="cm-dot cm-dot-danger" />
                      <div>
                        <p className="cm-overview-list-label">Despesas</p>
                        <h6>{fmtMoney(data?.despesas_mensal)}</h6>
                      </div>
                    </div>
                    <div className="cm-overview-list-item">
                      <span className="cm-dot cm-dot-warning" />
                      <div>
                        <p className="cm-overview-list-label">Faturas em atraso</p>
                        <h6>{fmtNum(data?.faturas_atrasadas)}</h6>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        )}
        {widgets.miniLeft && (widgets.miniLeft_kpis?.veiculos_ativos !== false || widgets.miniLeft_kpis?.instalacoes_mes !== false) && (
        <div className={widgets.overview ? 'cm-col-4 cm-flex-column' : 'cm-col-8 cm-col-12 cm-flex-column'}>
          {widgets.miniLeft_kpis?.veiculos_ativos !== false && (
          <div className="cm-mini-stat-card">
            <div className="cm-mini-stat-content">
              <p className="cm-mini-stat-label">Veículos Ativos</p>
              <h4>{fmtNum(data?.veiculos_ativos)}</h4>
              <div className="cm-trend">
                <span className="cm-mini-bold">de {fmtNum(data?.veiculos_total)}</span>
                <span className="cm-mini-soft">total</span>
              </div>
            </div>
            <div className="cm-mini-stat-icon cm-bg-success-icon">{Icons.car}</div>
          </div>
          )}
          {widgets.miniLeft_kpis?.instalacoes_mes !== false && (
          <div className="cm-mini-stat-card">
            <div className="cm-mini-stat-content">
              <p className="cm-mini-stat-label">Instalações no Mês</p>
              <h4>{fmtNum(data?.instalacoes_mes)}</h4>
              <div className="cm-trend">
                <span className="cm-mini-bold">{fmtNum(data?.os_concluidas_mes)} OS</span>
                <span className="cm-mini-soft">concluídas no mês</span>
              </div>
            </div>
            <div className="cm-mini-stat-icon cm-bg-warning-icon">{Icons.wrench}</div>
          </div>
          )}
        </div>
        )}
      </div>
      )}

      {/* ROW 2: Resumo Semana (4) + Planos+Vendidos (4) + Mini cards (4) */}
      {(widgets.weekly || widgets.topPlanos || widgets.miniRight) && (
      <div className="cm-row">
        {widgets.weekly && (
        <div className="cm-col-4">
          <div className="cm-card">
            <div className="cm-card-body">
              <h4 className="cm-card-title">Resumo da Semana</h4>
              <p className="cm-card-subtitle" style={{ marginBottom: 24 }}>Últimos 7 dias</p>
              <div className="cm-stats-list">
                <div className="cm-stats-list-item">
                  <div className="cm-stats-list-left">
                    <div className="cm-stats-list-icon cm-bg-primary-icon">{Icons.user}</div>
                    <div>
                      <h6 className="cm-stats-list-title">OS abertas</h6>
                      <p className="cm-stats-list-subtitle">Total na semana</p>
                    </div>
                  </div>
                  <span className="cm-stats-list-badge cm-bg-primary-icon">{fmtNum(data?.os_semana)}</span>
                </div>
                <div className="cm-stats-list-item">
                  <div className="cm-stats-list-left">
                    <div className="cm-stats-list-icon cm-bg-success-icon">{Icons.check}</div>
                    <div>
                      <h6 className="cm-stats-list-title">Finalizados</h6>
                      <p className="cm-stats-list-subtitle">Concluídos com sucesso</p>
                    </div>
                  </div>
                  <span className="cm-stats-list-badge cm-bg-success-icon">{fmtNum(data?.finalizados_semana)}</span>
                </div>
                <div className="cm-stats-list-item">
                  <div className="cm-stats-list-left">
                    <div className="cm-stats-list-icon cm-bg-danger-icon">{Icons.clock}</div>
                    <div>
                      <h6 className="cm-stats-list-title">Tempo Médio</h6>
                      <p className="cm-stats-list-subtitle">De atendimento (90 dias)</p>
                    </div>
                  </div>
                  <span className="cm-stats-list-badge cm-bg-danger-icon">
                    {data?.tempo_medio_min ? `${data.tempo_medio_min}min` : '-'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        )}
        {widgets.topPlanos && (
        <div className="cm-col-4">
          <div className="cm-accent-card">
            <div className="cm-accent-card-header">
              <h4>Planos + Vendidos</h4>
              <p>Top 5 (últimos 90 dias)</p>
            </div>
            <div className="cm-accent-card-inner">
              {topPlanos.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '20px 12px' }}>
                  <div style={{ fontSize: 36, marginBottom: 6, lineHeight: 1 }}>📋</div>
                  <p className="cm-empty" style={{ margin: 0 }}>Sem vendas no período</p>
                </div>
              ) : topPlanos.map((s, i) => {
                const pct = Math.round((Number(s.total) / totalTop) * 100)
                const color = progressColors[i % progressColors.length]
                return (
                  <div className="cm-progress-item" key={i}>
                    <div className="cm-progress-header">
                      <h6>{s.nome || 'Outros'}</h6>
                      <span className={`cm-progress-badge cm-bg-${color}-icon`}>{pct}% ({s.total})</span>
                    </div>
                    <div className={`cm-progress-track cm-track-${color}`}>
                      <div className={`cm-progress-fill cm-fill-${color}`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>

        )}
        {widgets.miniRight && (widgets.miniRight_kpis?.vendedores_ativos !== false || widgets.miniRight_kpis?.instaladores_ativos !== false || widgets.miniRight_kpis?.tickets_abertos !== false) && (
        <div className="cm-col-4 cm-flex-column">
          {(widgets.miniRight_kpis?.vendedores_ativos !== false || widgets.miniRight_kpis?.instaladores_ativos !== false) && (
          <div style={{ display: 'flex', gap: 24 }}>
            {/* Estes três eram os ÚNICOS cartões do painel sem ícone — o
                dono reparou no celular, entre um "Tempo Médio" com relógio
                vermelho e um "Faturas Recentes" com cabeçalho. Caixa só com
                número e rótulo no meio de vizinhos ilustrados lê como se
                estivesse faltando carregar alguma coisa. */}
            {widgets.miniRight_kpis?.vendedores_ativos !== false && (
            <div style={{ flex: 1 }}>
              <div className="cm-mini-stat-card cm-mini-center cm-bg-secondary">
                <div className="cm-stat-icon">{Icons.briefcase}</div>
                <p className="cm-mini-stat-label">Vendedores</p>
                <h4>{fmtNum(data?.vendedores_ativos)}</h4>
                <p className="cm-mini-soft">ativos</p>
              </div>
            </div>
            )}
            {widgets.miniRight_kpis?.instaladores_ativos !== false && (
            <div style={{ flex: 1 }}>
              <div className="cm-mini-stat-card cm-mini-center cm-bg-warning">
                <div className="cm-stat-icon">{Icons.hammer}</div>
                <p className="cm-mini-stat-label">Instaladores</p>
                <h4>{fmtNum(data?.instaladores_ativos)}</h4>
                <p className="cm-mini-soft">ativos</p>
              </div>
            </div>
            )}
          </div>
          )}
          {widgets.miniRight_kpis?.tickets_abertos !== false && (
          <div className={`cm-mini-stat-card cm-mini-center ${Number(data?.tickets_abertos) > 0 ? 'cm-bg-danger' : 'cm-bg-success'}`}>
            {/* Chamado em aberto é pendência: zero é verde, qualquer número
                acima disso é vermelho. A caixa dizia "0" e "3" com a mesma
                cara. */}
            <div className="cm-stat-icon">{Number(data?.tickets_abertos) > 0 ? Icons.alert : Icons.check}</div>
            <p className="cm-mini-stat-label">Tickets de Suporte</p>
            <h4>{fmtNum(data?.tickets_abertos)}</h4>
            <p className="cm-mini-soft">em aberto</p>
          </div>
          )}
        </div>
        )}
      </div>
      )}

      {/* ROW 3: Tabela Faturas Recentes (8) + Welcome (4) */}
      {(widgets.recent || widgets.welcome) && (
      <div className="cm-row">
        {widgets.recent && (
        <div className={widgets.welcome ? 'cm-col-8' : 'cm-col-8 cm-col-12'}>
          <div className="cm-card cm-table-card">
            <div className="cm-card-body">
              <div className="cm-table-card-header">
                <div>
                  <h4 className="cm-card-title">Faturas Recentes</h4>
                  <p className="cm-card-subtitle">Últimos registros</p>
                </div>
              </div>
              {/* Faturas recentes em CARTÕES, não tabela de quatro colunas.
                  No celular a coluna do VALOR — a última — saía da tela, e com
                  ela a única informação que se procura numa lista de faturas. */}
              {recentes.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '28px 16px' }}>
                  <div style={{ fontSize: 40, marginBottom: 8, lineHeight: 1 }}>🧾</div>
                  <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>Nenhuma fatura recente</div>
                  <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
                    Elas aparecem aqui assim que a primeira for emitida.
                  </div>
                </div>
              ) : (
                <ListaEmGrade min={300} gap={10}>
                  {recentes.map(item => {
                    const sb = STATUS_BADGE[item.status] ?? { fg: '#007AFF', bg: 'rgba(0,122,255,0.15)' }
                    return (
                      <div key={item.id} className="ios-card" style={{
                        padding: 12, paddingLeft: 14,
                        borderLeft: `4px solid ${sb.fg}`,
                        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                        gap: 10, flexWrap: 'wrap',
                      }}>
                        <div style={{ flex: 1, minWidth: 170 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
                            <span style={{ fontWeight: 700, fontSize: 14 }}>{item.client_nome ?? '—'}</span>
                            <span className="cm-badge" style={{ background: sb.bg, color: sb.fg }}>
                              {String(item.status || '-').toUpperCase()}
                            </span>
                          </div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                            <span style={{
                              display: 'inline-flex', alignItems: 'center', gap: 5,
                              padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600,
                              color: 'var(--color-text-secondary)', background: 'var(--color-surface-tertiary)',
                            }}>🧾 #{item.id}</span>
                            <span style={{
                              display: 'inline-flex', alignItems: 'center', gap: 5,
                              padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600,
                              color: 'var(--color-blue)', background: 'rgba(0,122,255,0.10)',
                            }}>📅 vence {fmtDate(item.vencimento)}</span>
                          </div>
                        </div>
                        <div style={{
                          fontSize: 16, fontWeight: 700, color: 'var(--color-green)',
                          fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap',
                        }}>{fmtMoney(item.valor)}</div>
                      </div>
                    )
                  })}
                </ListaEmGrade>
              )}
            </div>
          </div>
        </div>
        )}

        {widgets.welcome && (
        <div className={widgets.recent ? 'cm-col-4' : 'cm-col-8 cm-col-12'}>
          <div className="cm-card cm-welcome-card">
            <div className="cm-card-body">
              <div className="cm-welcome-icon">{Icons.activity}</div>
              <h4 className="cm-card-title" style={{ marginTop: 16 }}>Bem-vindo, {user?.nome ?? '-'}</h4>
              <p className="cm-card-subtitle">Sistema de Gestão de Rastreamento</p>
              <p className="cm-welcome-desc">
                Gerencie clientes, veículos, dispositivos e faturas em um só lugar.
              </p>
              {data?.plano_nome && (
                <div className="cm-welcome-plan">
                  <p className="cm-welcome-plan-label">Plano</p>
                  <p className="cm-welcome-plan-name">{data.plano_nome}</p>
                  <p className="cm-welcome-plan-sub">
                    {fmtNum(data?.veiculos_total)} / {fmtNum(data?.veiculos_limite)} veículos
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
        )}
      </div>
      )}
    </div>
  )
}
