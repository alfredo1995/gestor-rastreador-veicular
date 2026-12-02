// Indicadores Estrategicos - quadro SaaS para gestao de empresa de
// rastreamento veicular. MRR, Churn, LTV, CAC, Payback, Retention cohort.
//
// Endpoint: GET /api/reports/strategic?meses=12

import { useState, useEffect, useCallback } from 'react'
import api from '../services/api'
import PageHeader from '../components/PageHeader'
import T from '../components/Term'

const fmtBRL = (v) => Number(v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const fmtNum = (v) => Number(v ?? 0).toLocaleString('pt-BR')
const fmtPct = (v) => `${Number(v ?? 0).toFixed(1)}%`

const CHIP = {
  blue:   { cor: 'var(--color-blue)',           fundo: 'rgba(0,122,255,0.10)' },
  purple: { cor: 'var(--color-purple)',         fundo: 'rgba(175,82,222,0.12)' },
  green:  { cor: 'var(--color-green)',          fundo: 'rgba(52,199,89,0.14)' },
  orange: { cor: 'var(--color-orange)',         fundo: 'rgba(255,149,0,0.14)' },
  red:    { cor: '#FF3B30',                     fundo: 'rgba(255,59,48,0.12)' },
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

/** Cabeçalho de seção: ícone + título, no formato do resto do painel. */
function Secao({ icone, titulo, children }) {
  return (
    <div style={{ marginBottom: 18 }}>
      <div className="ios-list-header" style={{ padding: '4px 2px 8px', display: 'flex', alignItems: 'center', gap: 7 }}>
        <span style={{ fontSize: 15 }}>{icone}</span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>{titulo}</span>
      </div>
      {children}
    </div>
  )
}

function KpiBox({ label, value, sublabel, color, big }) {
  return (
    <div className="ios-card" style={{ textAlign: 'center', padding: big ? '22px 18px' : '14px 16px' }}>
      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: 0.5 }}>{label}</div>
      <div style={{ fontSize: big ? 28 : 22, fontWeight: 700, color: color || 'var(--color-text)', marginTop: 6, fontVariantNumeric: 'tabular-nums' }}>{value}</div>
      {sublabel && <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 4 }}>{sublabel}</div>}
    </div>
  )
}

/**
 * Altura util das barras, EM PIXEL.
 *
 * ─── Por que pixel, e nao porcentagem ─────────────────────────────────
 *
 * Porque a versao em porcentagem nunca desenhou nada. Medido na tela em
 * 05/10/2026, na empresa 66: o mes com R$ 2.264,81 de MRR — o MAIOR da serie,
 * logo 100% da escala — saiu com 2px de altura, que e o `minHeight`. Os doze
 * meses viravam uma linha reta, e o grafico parecia "sem dado" num painel que
 * mostrava MRR de R$ 1.960,31 tres secoes acima.
 *
 * A causa: a linha das colunas era `alignItems: 'flex-end'`. Com isso a coluna
 * NAO estica na vertical — ela e alinhada ao pe e fica do tamanho do conteudo.
 * A area da barra, que pedia `flex: 1` esperando os 220px, ficava com os mesmos
 * 2px da barra, e `height: 100%` de 2px e 2px. Altura em porcentagem exige pai
 * com altura DEFINIDA, e `flex: 1` sob `flex-end` nao da uma.
 *
 * Pixel calculado no JavaScript nao depende de resolucao de porcentagem
 * nenhuma: o numero que entra no `style` ja e a altura final. E o que o
 * `Nps.jsx` resolve de outro jeito (coluna com `height: '100%'` explicito), e
 * os dois funcionam — o que nao funciona e depender do `flex`.
 */
const ALTURA_DAS_BARRAS = 190

function MrrBars({ series }) {
  // Escala automatica pelo maior valor que aparece no grafico. `novos` e
  // `churn` entram na conta porque sao desenhados na MESMA regua: mes de base
  // nova tem `novos` igual ao `mrr_fim`, e mes de cancelamento pode ter
  // `churn` maior que o saldo que sobrou.
  const max = Math.max(
    1,
    ...series.map((s) => Number(s.mrr_fim ?? 0)),
    ...series.map((s) => Number(s.novos_mrr ?? 0)),
    ...series.map((s) => Number(s.churn_mrr ?? 0)),
  )
  const px = (v) => Math.round((Math.max(0, Number(v) || 0) / max) * ALTURA_DAS_BARRAS)
  return (
    <div>
      <div style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: ALTURA_DAS_BARRAS + 30, padding: '12px 0', minWidth: series.length * 30 }}>
        {series.map((s) => {
          const fim = px(s.mrr_fim)
          // `novos` e PARTE do saldo do mes, entao e desenhado DENTRO da barra,
          // no topo — e nao numa coluna ao lado, que somaria duas vezes a mesma
          // receita aos olhos de quem le. Nunca passa da barra.
          const novos = Math.min(px(s.novos_mrr), fim)
          const churn = px(s.churn_mrr)
          return (
            <div key={s.mes} style={{ flex: 1, minWidth: 24, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', gap: 4 }}>
              <div style={{ width: '100%', position: 'relative', height: ALTURA_DAS_BARRAS, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}>
                {churn > 0 && (
                  <div title={`Churn: ${fmtBRL(s.churn_mrr)}`} style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: churn, background: 'rgba(255,59,48,0.5)', borderRadius: '4px 4px 0 0' }} />
                )}
                <div title={`MRR fim: ${fmtBRL(s.mrr_fim)}`} style={{ position: 'relative', background: 'rgba(0,122,255,0.35)', height: Math.max(fim, Number(s.mrr_fim) > 0 ? 3 : 1), borderRadius: '4px 4px 0 0' }}>
                  {novos > 0 && (
                    <div title={`Novos: ${fmtBRL(s.novos_mrr)}`} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: novos, background: '#34C759', borderRadius: '4px 4px 0 0' }} />
                  )}
                </div>
              </div>
              <div style={{ fontSize: 10, color: 'var(--color-text-secondary)', whiteSpace: 'nowrap' }}>{s.mes.slice(5)}</div>
            </div>
          )
        })}
      </div>
      </div>
      <div style={{ display: 'flex', gap: 14, justifyContent: 'center', flexWrap: 'wrap', fontSize: 11, color: 'var(--color-text-secondary)', marginTop: 8 }}>
        <span><span style={{ display: 'inline-block', width: 10, height: 10, background: 'rgba(0,122,255,0.35)', marginRight: 4, borderRadius: 2 }} /> MRR fim do mês</span>
        <span><span style={{ display: 'inline-block', width: 10, height: 10, background: '#34C759', marginRight: 4, borderRadius: 2 }} /> Novos</span>
        <span><span style={{ display: 'inline-block', width: 10, height: 10, background: 'rgba(255,59,48,0.5)', marginRight: 4, borderRadius: 2 }} /> Churn</span>
      </div>
    </div>
  )
}

/** Verde = quase todo mundo ficou; vermelho = metade foi embora. */
const corDaRetencao = (pct) => {
  if (pct >= 90) return 'green'
  if (pct >= 70) return 'orange'
  if (pct >= 50) return 'orange'
  return 'red'
}
const hexDaRetencao = (pct) => {
  if (pct >= 90) return '#34C759'
  if (pct >= 70) return '#FFCC00'
  if (pct >= 50) return '#FF9500'
  return '#FF3B30'
}

/**
 * A grade das listas desta tela: cartões LADO A LADO, não uma faixa de largura
 * cheia por linha.
 *
 * As tabelas desta tela já viraram cartões antes — mas ficaram UM por faixa, e
 * uma faixa de 1.200px para um mês de MRR (um nome e cinco pílulas curtas) é a
 * planilha de volta com outra moldura: dois terços de branco à direita e doze
 * meses empilhados em telas de rolagem. Em grade cabem três por faixa, e os
 * meses passam a ser COMPARÁVEIS de relance — que é a pergunta desta tela.
 *
 * `auto-fill` e não `auto-fit`: com um só mês no período (filtro de 3 meses numa
 * empresa nova) o `auto-fit` esticaria aquele cartão para a largura inteira,
 * exatamente a faixa que a grade existe para evitar.
 */
const GRADE = (min) => ({
  display: 'grid',
  gridTemplateColumns: `repeat(auto-fill, minmax(${min}px, 1fr))`,
  gap: 12,
  // `alignItems: stretch` (o padrão) + `height: 100%` no cartão: sem isso um mês
  // sem churn fica mais curto que o vizinho e a faixa sai escalonada.
  alignItems: 'stretch',
})

/**
 * Coortes em CARTÕES.
 *
 * Era tabela de seis colunas com 480px de largura mínima: no celular as
 * colunas de 6 e 12 meses — as que dizem se o cliente FICA — saíam da tela.
 */
function Coortes({ cohorts }) {
  if (cohorts.length === 0) {
    return (
      <div className="ios-card" style={{ textAlign: 'center', padding: '28px 20px' }}>
        <div style={{ fontSize: 40, marginBottom: 8, lineHeight: 1 }}>📈</div>
        <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>Sem dados de coorte ainda</div>
        <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
          Ela aparece quando houver pelo menos um mês inteiro de clientes para acompanhar.
        </div>
      </div>
    )
  }
  return (
    // 260px: o cartão de coorte é o mais curto da tela (um mês e quatro
    // pílulas de percentual), então aceita quatro por faixa num monitor.
    <div style={GRADE(260)}>
      {cohorts.map((c) => (
        <div key={c.cohort} className="ios-card" style={{
          padding: 14, paddingLeft: 16, height: '100%', boxSizing: 'border-box',
          borderLeft: `4px solid ${hexDaRetencao(c.m12 ?? c.m6 ?? c.m3 ?? c.m1)}`,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
            <span style={{ fontWeight: 700, fontSize: 15 }}>{c.cohort}</span>
            <Chip cor="gray" icone="👥">{fmtNum(c.size)} cliente(s)</Chip>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {[['1 mês', 'm1'], ['3 meses', 'm3'], ['6 meses', 'm6'], ['12 meses', 'm12']].map(([rotulo, k]) => (
              <Chip key={k} cor={corDaRetencao(c[k])}>{rotulo}: {fmtPct(c[k])}</Chip>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

/**
 * Movimentação do MRR, mês a mês, em cartões.
 *
 * Era tabela de seis colunas. A pergunta da seção — "entrou mais do que
 * saiu?" — estava espalhada em três células distantes; agora entra e sai
 * ficam lado a lado, em verde e vermelho, e o saldo vem escrito.
 */
function MovimentacaoDoMrr({ series }) {
  if (!series?.length) {
    return (
      <div className="ios-card" style={{ textAlign: 'center', padding: '28px 20px' }}>
        <div style={{ fontSize: 40, marginBottom: 8, lineHeight: 1 }}>💵</div>
        <div style={{ fontSize: 15, fontWeight: 600 }}>Sem movimentação no período</div>
      </div>
    )
  }
  // Do mês mais recente para o mais antigo: a pergunta é sobre AGORA.
  // Em grade, "mais recente primeiro" lê da esquerda para a direita e de cima
  // para baixo — a ordem natural de leitura, a mesma de antes.
  return (
    // 320px: aqui são CINCO pílulas, e três delas levam valor em reais com os
    // centavos. Abaixo disso o "fim R$ 12.345,67" quebrava a pílula em duas
    // linhas e o cartão crescia uma linha por mês.
    <div style={GRADE(320)}>
      {[...series].reverse().map((s) => {
        const saldo = Number(s.mrr_fim ?? 0) - Number(s.mrr_inicio ?? 0)
        const taxa = Number(s.churn_rate_pct ?? 0)
        const corDaTaxa = taxa < 1 ? '#34C759' : taxa < 3 ? '#FF9500' : '#FF3B30'
        return (
          <div key={s.mes} className="ios-card" style={{
            padding: 14, paddingLeft: 16, height: '100%', boxSizing: 'border-box',
            borderLeft: `4px solid ${saldo >= 0 ? '#34C759' : '#FF3B30'}`,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
              <span style={{ fontWeight: 700, fontSize: 15 }}>{s.mes}</span>
              <span style={{ fontSize: 13, fontWeight: 600, color: saldo >= 0 ? 'var(--color-green)' : '#FF3B30' }}>
                {saldo >= 0 ? '▲' : '▼'} {fmtBRL(Math.abs(saldo))} no mês
              </span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              <Chip cor="gray" icone="◀">início {fmtBRL(s.mrr_inicio)}</Chip>
              <Chip cor="green" icone="➕">{fmtBRL(s.novos_mrr)} ({fmtNum(s.novos_qtd)} novos)</Chip>
              <Chip cor="red" icone="➖">{fmtBRL(s.churn_mrr)} ({fmtNum(s.churn_qtd)} saíram)</Chip>
              <Chip cor="blue" icone="▶">fim {fmtBRL(s.mrr_fim)}</Chip>
              <span style={{
                display: 'inline-flex', alignItems: 'center', gap: 5,
                padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 700,
                color: corDaTaxa, background: `${corDaTaxa}1A`, whiteSpace: 'nowrap',
              }}>churn {fmtPct(taxa)}</span>
            </div>
          </div>
        )
      })}
    </div>
  )
}

export default function Strategic() {
  const [meses, setMeses] = useState(12)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await api.get('/reports/strategic', { params: { meses } })
      setData(res.data.data)
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Erro ao carregar indicadores')
    } finally {
      setLoading(false)
    }
  }, [meses])

  useEffect(() => { load() }, [load])

  return (
    <div>
      <PageHeader
        title="Indicadores Estratégicos"
        subtitle={<><T term="MRR" /> · <T term="ARR" /> · <T term="CHURN" /> · <T term="LTV" /> · <T term="CAC" /> · <T term="PAYBACK">Payback</T> · <T term="RETENTION" /></>}
        icon="📈"
        color="indigo"
        right={
          <select
            className="ios-input"
            value={meses}
            onChange={(e) => setMeses(Number(e.target.value))}
            style={{ minWidth: 150, maxWidth: 200 }}
          >
            <option value={3}>Últimos 3 meses</option>
            <option value={6}>Últimos 6 meses</option>
            <option value={12}>Últimos 12 meses</option>
            <option value={24}>Últimos 24 meses</option>
          </select>
        }
      />

      {loading && <div className="ios-loading"><div className="ios-spinner" /></div>}

      {error && !loading && (
        <div className="ios-card" style={{ padding: 16, borderLeft: '4px solid #FF3B30' }}>
          <div style={{ fontWeight: 700, color: '#FF3B30', marginBottom: 4 }}>⚠️ Erro ao calcular os indicadores</div>
          <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>{error}</div>
        </div>
      )}

      {!loading && !error && data && (
        <div>
          {/* O painel de cima: o retrato de hoje. */}
          <Secao icone="💙" titulo="O retrato de hoje">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
              <KpiBox big label={<T term="MRR" />} value={fmtBRL(data.mrr_atual)} sublabel={`${fmtNum(data.placas_ativadas)} placas faturadas / mês`} color="#007AFF" />
              <KpiBox big label={<T term="ARR" />} value={fmtBRL(data.arr_atual)} sublabel="Anualizado" color="#5856D6" />
              <KpiBox big label="Clientes Ativos" value={fmtNum(data.clientes_ativos)} sublabel={<>{fmtNum(data.clientes_faturaveis)} faturados · <T term="ARPU" /> {fmtBRL(data.arpu)}</>} color="#34C759" />
              <KpiBox big label={<T term="LTV" />} value={fmtBRL(data.ltv)} sublabel={`vida média ${data.tempo_medio_meses} meses`} color="#AF52DE" />
            </div>
          </Secao>

          {/* Placa montada e não ativada não fatura — e some do MRR sem avisar.
              Ver a memória `mrr-le-o-plano-da-placa`. */}
          {data.placas_montadas_sem_ativacao > 0 && (
            <div className="ios-card" style={{
              padding: 14, paddingLeft: 16, marginBottom: 18,
              borderLeft: '4px solid var(--color-orange)', fontSize: 13, lineHeight: 1.6,
            }}>
              <div style={{ fontWeight: 700, marginBottom: 4, display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 18 }}>⚠️</span>
                {fmtNum(data.placas_montadas_sem_ativacao)} placas estão no ar e não entram no MRR
              </div>
              <div style={{ color: 'var(--color-text-secondary)' }}>
                Elas foram montadas, mas nunca ativadas comercialmente — e o sistema
                não fatura placa sem ativação. A ativação acontece ao CONCLUIR a ordem
                de serviço de instalação daquela placa.
              </div>
            </div>
          )}

          <Secao icone="🎯" titulo="Quanto custa trazer, e quanto se perde">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
              <KpiBox label={<><T term="CAC" /> (mês atual)</>} value={fmtBRL(data.cac_atual)} sublabel="marketing + comissões / novos" color="#FF9500" />
              <KpiBox label={<T term="PAYBACK">Payback</T>} value={`${data.payback_meses} meses`} sublabel="meses para cobrir o CAC" color={data.payback_meses < 12 ? '#34C759' : '#FF3B30'} />
              <KpiBox label={<><T term="CHURN" /> 3m</>} value={fmtPct(data.churn_resumo?.taxa_3m)} sublabel="média do trimestre" color={data.churn_resumo?.taxa_3m < 2 ? '#34C759' : data.churn_resumo?.taxa_3m < 5 ? '#FF9500' : '#FF3B30'} />
              <KpiBox label={<><T term="CHURN" /> 12m</>} value={fmtPct(data.churn_resumo?.taxa_12m)} sublabel="média do ano" color={data.churn_resumo?.taxa_12m < 2 ? '#34C759' : data.churn_resumo?.taxa_12m < 5 ? '#FF9500' : '#FF3B30'} />
            </div>
          </Secao>

          <Secao icone="📊" titulo={`Evolução do MRR · últimos ${data.meses} meses`}>
            <div className="ios-card" style={{ padding: 16 }}>
              <MrrBars series={data.series} />
            </div>
          </Secao>

          <Secao icone="💵" titulo="Movimentação de MRR mês a mês">
            <MovimentacaoDoMrr series={data.series} />
          </Secao>

          <Secao icone="📈" titulo={<><T term="RETENTION" /> por <T term="COHORT">coorte</T> · quantos ainda estão ativos N meses depois</>}>
            <Coortes cohorts={data.retention_cohort} />
          </Secao>

          <Secao icone="📖" titulo="Como ler esta tela">
            <div className="ios-card" style={{ padding: 16, fontSize: 12, color: 'var(--color-text-secondary)', lineHeight: 1.7 }}>
              <T term="MRR" /> é a receita recorrente mensal somada de todos os clientes ativos. <T term="ARR" /> = MRR × 12.{' '}
              <T term="ARPU" /> é a receita média por cliente. <T term="LTV" /> = ARPU × tempo médio de vida do cliente em meses.{' '}
              <T term="CAC" /> é calculado como (marketing + comissões pagas no mês) ÷ (novos clientes no mês).{' '}
              <T term="PAYBACK">Payback</T> = quantos meses um cliente leva para "pagar" seu próprio CAC. Empresas <T term="SAAS" /> saudáveis têm payback abaixo de 12 meses.{' '}
              <T term="CHURN">Churn rate</T> é a % do MRR perdido por cancelamentos no mês. Saudável fica abaixo de 2% ao mês para SaaS B2C; abaixo de 1% para B2B.{' '}
              <T term="RETENTION">Retention</T> <T term="COHORT">cohort</T> mostra quanto % dos clientes que entraram em determinado mês ainda estão ativos N meses depois.
            </div>
          </Secao>
        </div>
      )}
    </div>
  )
}
