/**
 * Configuracoes da empresa.
 *
 * A pagina virou uma casca: o cadastro inteiro e renderizado por
 * <CadastroEmpresa/>, a partir do catalogo servido pela API. Antes havia aqui
 * ~430 linhas com a lista de campos escrita a mao — e era essa lista que
 * gravava `tenant_settings.empresa_*`, uma copia da empresa que a geracao de
 * contrato nunca leu. Corrigir o CNPJ aqui nao mudava o CNPJ do contrato.
 *
 * O que sobrou de proprio desta tela e a escolha dos widgets do Dashboard, que
 * e preferencia de quem esta usando a maquina (localStorage), nao parametro da
 * empresa.
 */
import CadastroEmpresa from '../components/CadastroEmpresa'
import { useState } from 'react'
import PageHeader from '../components/PageHeader'

export default function Settings() {
  return (
    <div>
      <PageHeader
        title="Configurações"
        icon="⚙️"
        color="indigo"
        subtitle="O cadastro da sua empresa e o que aparece no painel inicial."
      />
      <CadastroEmpresa titulo="Minha empresa" />
      <DashboardWidgetsAdmin />
    </div>
  )
}

// Admin dos widgets exibidos no Dashboard. Persistencia em localStorage
// (preferencia por usuario/maquina). Dashboard.jsx le esse objeto e
// oculta as secoes/KPIs desativados.
//
// Estrutura aninhada: chaves de bloco (carousel, overview, etc) +
// sub-objetos *_kpis com KPIs individuais. Default: tudo ligado.
const DASHBOARD_WIDGETS_KEY = 'rastor.dashboard.widgets'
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

function loadDashboardWidgets() {
  try {
    const raw = localStorage.getItem(DASHBOARD_WIDGETS_KEY)
    if (!raw) return WIDGETS_DEFAULT
    const parsed = JSON.parse(raw)
    return {
      ...WIDGETS_DEFAULT,
      ...parsed,
      carousel_kpis:  { ...KPIS_DEFAULT.carousel_kpis,  ...(parsed.carousel_kpis  ?? {}) },
      miniLeft_kpis:  { ...KPIS_DEFAULT.miniLeft_kpis,  ...(parsed.miniLeft_kpis  ?? {}) },
      miniRight_kpis: { ...KPIS_DEFAULT.miniRight_kpis, ...(parsed.miniRight_kpis ?? {}) },
    }
  } catch { return WIDGETS_DEFAULT }
}

function saveDashboardWidgets(w) {
  try { localStorage.setItem(DASHBOARD_WIDGETS_KEY, JSON.stringify(w)) }
  catch { /* localStorage indisponivel */ }
}

const WIDGET_DEFS = [
  {
    key: 'carousel', label: 'Carrossel de KPIs',
    desc: '10 indicadores coloridos no topo do dashboard',
    kpisKey: 'carousel_kpis',
    kpis: [
      { key: 'clientes_ativos',        label: 'Clientes Ativos' },
      { key: 'clientes_inadimplentes', label: 'Inadimplentes' },
      { key: 'veiculos_ativos',        label: 'Veículos Ativos' },
      { key: 'novos_clientes_mes',     label: 'Novos no Mês' },
      { key: 'instalacoes_mes',        label: 'Instalações Mês' },
      { key: 'rastreadores_estoque',   label: 'Rastreadores em Estoque' },
      { key: 'chips_disponiveis',      label: 'Chips Disponíveis' },
      { key: 'vendedores_ativos',      label: 'Vendedores Ativos' },
      { key: 'instaladores_ativos',    label: 'Instaladores Ativos' },
      { key: 'os_abertas',             label: 'OS Abertas' },
    ],
  },
  { key: 'overview',  label: 'Visao Geral',           desc: 'Gráfico de faturamento por mês + receita / lucro / despesas / faturas em atraso' },
  {
    key: 'miniLeft', label: 'Mini cards (esquerda)',
    desc: 'Cards laterais da Visao Geral',
    kpisKey: 'miniLeft_kpis',
    kpis: [
      { key: 'veiculos_ativos',  label: 'Veículos Ativos (com total)' },
      { key: 'instalacoes_mes', label: 'Instalações no Mês' },
    ],
  },
  { key: 'weekly',    label: 'Resumo da Semana',      desc: 'OS abertas, finalizados, tempo medio nos últimos 7 dias' },
  { key: 'topPlanos', label: 'Planos + Vendidos',     desc: 'Top 5 planos mais vendidos nos últimos 90 dias (card azul)' },
  {
    key: 'miniRight', label: 'Mini cards (direita)',
    desc: 'Cards de equipe e suporte',
    kpisKey: 'miniRight_kpis',
    kpis: [
      { key: 'vendedores_ativos',   label: 'Vendedores Ativos' },
      { key: 'instaladores_ativos', label: 'Instaladores Ativos' },
      { key: 'tickets_abertos',     label: 'Tickets de Suporte' },
    ],
  },
  { key: 'recent',  label: 'Faturas Recentes',     desc: 'Tabela com as 5 últimas faturas (cliente, status, vencimento, valor)' },
  { key: 'welcome', label: 'Card de Boas-vindas',  desc: 'Saudacao com nome do usuário, descrição do sistema e info do plano' },
]

function DashboardWidgetsAdmin() {
  const [widgets, setWidgets] = useState(loadDashboardWidgets)
  const [saved, setSaved] = useState(false)
  const [expandedBlock, setExpandedBlock] = useState(null) // qual bloco com KPIs esta expandido

  function flashSaved() {
    setSaved(true)
    setTimeout(() => setSaved(false), 1500)
  }

  function toggle(key) {
    const next = { ...widgets, [key]: !widgets[key] }
    setWidgets(next); saveDashboardWidgets(next); flashSaved()
  }

  function toggleKpi(kpisKey, kpiKey) {
    const sub = { ...(widgets[kpisKey] ?? {}) }
    sub[kpiKey] = !sub[kpiKey]
    const next = { ...widgets, [kpisKey]: sub }
    setWidgets(next); saveDashboardWidgets(next); flashSaved()
  }

  function setAllKpis(kpisKey, kpiList, value) {
    const sub = {}
    for (const k of kpiList) sub[k.key] = value
    const next = { ...widgets, [kpisKey]: sub }
    setWidgets(next); saveDashboardWidgets(next); flashSaved()
  }

  function reset() {
    setWidgets(WIDGETS_DEFAULT); saveDashboardWidgets(WIDGETS_DEFAULT); flashSaved()
  }

  const blocosAtivos = WIDGET_DEFS.filter(w => widgets[w.key]).length

  return (
    <>
      <div className="ios-list-header" style={{ padding: '18px 2px 8px', display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 15 }}>🏠</span>Tela inicial
        <span style={{
          display: 'inline-flex', alignItems: 'center', gap: 5,
          padding: '2px 9px', borderRadius: 999, fontSize: 11, fontWeight: 700,
          textTransform: 'none', letterSpacing: 0,
          color: blocosAtivos === WIDGET_DEFS.length ? 'var(--color-green)' : 'var(--color-orange)',
          background: blocosAtivos === WIDGET_DEFS.length ? 'rgba(52,199,89,0.14)' : 'rgba(255,149,0,0.14)',
        }}>{blocosAtivos} de {WIDGET_DEFS.length} blocos</span>
        {saved && (
          <span style={{
            display: 'inline-flex', alignItems: 'center', gap: 4,
            padding: '2px 9px', borderRadius: 999, fontSize: 11, fontWeight: 700,
            textTransform: 'none', letterSpacing: 0,
            color: 'var(--color-green)', background: 'rgba(52,199,89,0.14)',
          }}>✅ salvo</span>
        )}
      </div>

    <div className="ios-card" style={{ padding: 20, marginBottom: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', flex: '1 1 220px' }}>
          Escolha quais blocos e indicadores aparecem no painel inicial. A escolha é
          {' '}<strong>sua</strong>, e não da empresa: fica guardada neste navegador.
        </div>
        <button type="button" className="ios-btn ios-btn-secondary ios-btn-sm" onClick={reset}>
          ↩ Restaurar padrão
        </button>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 16 }}>
        {WIDGET_DEFS.map(w => {
          const hasKpis = !!w.kpis && w.kpis.length > 0
          const isOpen = expandedBlock === w.key
          const kpiSub = widgets[w.kpisKey] ?? {}
          const kpisAtivos = hasKpis ? w.kpis.filter(k => kpiSub[k.key] !== false).length : 0
          return (
            /* Borda VERDE no bloco ligado, cinza no desligado: a lista tinha
               oito caixas iguais e só o interruptor da direita dizia qual
               aparece no painel — e é a pergunta inteira desta tela. */
            <div key={w.key} className="dashboard-widget-block" style={{
              borderLeft: `4px solid ${widgets[w.key] ? 'var(--color-green)' : 'var(--color-text-tertiary)'}`,
            }}>
              <div className="dashboard-widget-row" style={{ background: 'transparent', padding: 12 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 600 }}>{w.label}</div>
                  <div style={{ fontSize: 12, color: 'var(--color-text-tertiary)', marginTop: 2, lineHeight: 1.3 }}>
                    {w.desc}
                  </div>
                  {hasKpis && (
                    <div style={{ marginTop: 6 }}>
                      <span style={{
                        display: 'inline-flex', alignItems: 'center', gap: 5,
                        padding: '2px 9px', borderRadius: 999, fontSize: 11, fontWeight: 700,
                        color: kpisAtivos === w.kpis.length ? 'var(--color-blue)' : 'var(--color-orange)',
                        background: kpisAtivos === w.kpis.length ? 'rgba(0,122,255,0.10)' : 'rgba(255,149,0,0.14)',
                      }}>📊 {kpisAtivos} de {w.kpis.length} indicadores</span>
                    </div>
                  )}
                </div>
                {hasKpis && (
                  <button type="button" className="ios-btn ios-btn-plain"
                    onClick={() => setExpandedBlock(isOpen ? null : w.key)}
                    style={{ marginRight: 4 }}
                  >
                    {isOpen ? 'Ocultar' : 'Indicadores'}
                  </button>
                )}
                <span className={`ios-toggle ${widgets[w.key] ? 'on' : ''}`}>
                  <input type="checkbox" checked={!!widgets[w.key]} onChange={() => toggle(w.key)} />
                  <span className="ios-toggle-slider" />
                </span>
              </div>

              {hasKpis && isOpen && (
                <div className="dashboard-widget-kpis">
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
                    <span style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5, color: 'var(--color-text-tertiary)' }}>
                      Indicadores
                    </span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button type="button" className="ios-btn ios-btn-plain"
                        onClick={() => setAllKpis(w.kpisKey, w.kpis, true)}
                        style={{ color: 'var(--color-blue)' }}
                      >Marcar todos</button>
                      <button type="button" className="ios-btn ios-btn-plain"
                        onClick={() => setAllKpis(w.kpisKey, w.kpis, false)}
                        style={{ color: 'var(--color-text-secondary)' }}
                      >Desmarcar todos</button>
                    </div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 4 }}>
                    {w.kpis.map(k => (
                      <label key={k.key} className="dashboard-kpi-row">
                        <span style={{ flex: 1, fontSize: 13, color: 'var(--color-text-primary)' }}>{k.label}</span>
                        <span className={`ios-toggle ios-toggle-sm ${kpiSub[k.key] !== false ? 'on' : ''}`}>
                          <input
                            type="checkbox"
                            checked={kpiSub[k.key] !== false}
                            onChange={() => toggleKpi(w.kpisKey, k.key)}
                          />
                          <span className="ios-toggle-slider" />
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
    </>
  )
}
