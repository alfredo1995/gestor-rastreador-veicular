/**
 * Reajuste anual — a cláusula 12.3 saindo do papel.
 *
 * O contrato promete correção anual pelo IPCA acumulado, a cada 12 meses
 * contados da ativação. Até 27/08/2026 nada aplicava isso: era alteração
 * manual, plano a plano, e ninguém seria lembrado na data. Medido no mesmo
 * dia: **168 das 346 placas ativadas já tinham passado dos 12 meses**, e
 * quatro, ativadas em 2023, já tinham dois aniversários vencidos.
 *
 * ─── Por que a tela mostra a previsão antes de qualquer botão ─────────
 *
 * Reajuste é aumento de preço em contrato vigente. O operador precisa ver, de
 * quanto para quanto, placa por placa, ANTES de decidir — e precisa poder
 * aplicar em algumas e deixar outras de fora, porque abrir mão do reajuste de
 * um cliente específico é uma decisão comercial legítima e comum.
 *
 * Por isso não há "aplicar em todas" sem seleção: marcar é um ato.
 *
 * ─── Por que as impedidas aparecem, e com destaque ────────────────────
 *
 * Uma placa que não pode ser reajustada é dinheiro que o contrato autoriza e a
 * empresa não cobra. Escondê-las faria a tela parecer completa quando está
 * pela metade — e os dois motivos possíveis (falta mês do índice, ou o preço
 * ainda sai do cadastro do cliente) têm conserto conhecido.
 */
import { useEffect, useState } from 'react'
import api from '../services/api'
import PageHeader from '../components/PageHeader'
import { Toast } from '../utils/ui'
import { dataBr, paraCampoDeData } from '../utils/formatting'
import IconeDoVeiculo from '../components/IconeDoVeiculo'
import ListaEmGrade from '../components/ListaEmGrade'

const CHIP_R = {
  blue:   { cor: 'var(--color-blue)',           fundo: 'rgba(0,122,255,0.10)' },
  purple: { cor: 'var(--color-purple)',         fundo: 'rgba(175,82,222,0.12)' },
  green:  { cor: 'var(--color-green)',          fundo: 'rgba(52,199,89,0.14)' },
  orange: { cor: 'var(--color-orange)',         fundo: 'rgba(255,149,0,0.14)' },
  gray:   { cor: 'var(--color-text-secondary)', fundo: 'var(--color-surface-tertiary)' },
}

/** Chip colorido por TIPO de informação (padrão do painel). */
function ChipR({ cor = 'blue', icone, children }) {
  const c = CHIP_R[cor] ?? CHIP_R.blue
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 5,
      padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600,
      color: c.cor, background: c.fundo, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums',
    }}>{icone && <span>{icone}</span>}{children}</span>
  )
}

const dinheiro = (v) =>
  v == null ? '—' : `R$ ${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`

// `dataBr` vive em utils/formatting: quatro telas mantinham a mesma copia, e
// as que NAO mantinham mostravam a data um dia antes.

const mesBr = (d) => {
  if (!d) return '—'
  const s = String(d).slice(0, 7)
  const [ano, mes] = s.split('-')
  return `${mes}/${ano}`
}

export default function Reajustes() {
  const [previsao, setPrevisao] = useState(null)
  const [indices, setIndices] = useState([])
  const [aplicados, setAplicados] = useState([])
  const [marcadas, setMarcadas] = useState(new Set())
  const [carregando, setCarregando] = useState(true)
  const [aplicando, setAplicando] = useState(false)
  const [aviso, setAviso] = useState('')
  const [erro, setErro] = useState('')
  const [novoMes, setNovoMes] = useState({ competencia: '', variacao_pct: '' })

  async function carregar() {
    setCarregando(true)
    setErro('')
    try {
      const [p, i, h] = await Promise.all([
        api.get('/reajustes/preview'),
        api.get('/indices'),
        api.get('/reajustes'),
      ])
      setPrevisao(p.data?.data ?? null)
      setIndices(i.data?.data ?? [])
      setAplicados(h.data?.data ?? [])
      setMarcadas(new Set())
    } catch (e) {
      setErro(e?.response?.data?.message || 'Não foi possível carregar a previsão.')
    } finally {
      setCarregando(false)
    }
  }

  useEffect(() => { carregar() }, [])

  function alternar(id) {
    setMarcadas((antes) => {
      const s = new Set(antes)
      if (s.has(id)) s.delete(id)
      else s.add(id)
      return s
    })
  }

  const aReajustar = previsao?.a_reajustar ?? []
  const impedidas = previsao?.impedidas ?? []

  function marcarTodas() {
    setMarcadas(marcadas.size === aReajustar.length
      ? new Set()
      : new Set(aReajustar.map((p) => p.vehicle_id)))
  }

  const somaMarcadas = aReajustar
    .filter((p) => marcadas.has(p.vehicle_id))
    .reduce((s, p) => ({ atual: s.atual + p.valor_atual, novo: s.novo + p.valor_novo }), { atual: 0, novo: 0 })

  async function aplicar() {
    if (marcadas.size === 0) return
    setAplicando(true)
    setErro('')
    try {
      const { data } = await api.post('/reajustes/aplicar', {
        vehicle_ids: [...marcadas],
      })
      const r = data?.data
      setAviso(`${r.aplicados} placa(s) reajustada(s): ${dinheiro(r.total_anterior)} → ${dinheiro(r.total_novo)}`)
      await carregar()
    } catch (e) {
      setErro(e?.response?.data?.message || 'Não foi possível aplicar.')
    } finally {
      setAplicando(false)
    }
  }

  async function gravarMes(ev) {
    ev.preventDefault()
    setErro('')
    try {
      await api.post('/indices', {
        competencia: novoMes.competencia,
        variacao_pct: Number(String(novoMes.variacao_pct).replace(',', '.')),
      })
      setNovoMes({ competencia: '', variacao_pct: '' })
      setAviso('Mês gravado na série.')
      await carregar()
    } catch (e) {
      setErro(e?.response?.data?.message || 'Não foi possível gravar o mês.')
    }
  }

  return (
    <div>
      <PageHeader
        title="Reajuste anual"
        icon="📈"
        color="purple"
        subtitle="Cláusula 12.3 — IPCA acumulado, a cada 12 meses contados da ativação"
      />

      {aviso && <Toast message={aviso} />}

      {erro && (
        <div style={{
          padding: '10px 14px', marginBottom: 16, borderRadius: 8,
          background: 'rgba(255,59,48,0.08)', color: 'var(--color-red)', fontSize: 14,
        }}>{erro}</div>
      )}

      {carregando && <div className="ios-card" style={{ padding: 24 }}>Calculando…</div>}

      {!carregando && previsao && (
        <>
          {/* ── o que seria aplicado ── */}
          <div className="ios-card" style={{ marginBottom: 20 }}>
            <div style={{
              display: 'flex', justifyContent: 'space-between', alignItems: 'center',
              flexWrap: 'wrap', gap: 12, marginBottom: 12,
            }}>
              <h3 style={{ margin: 0 }}>
                📅 {aReajustar.length} placa(s) com aniversário vencido
              </h3>
              {aReajustar.length > 0 && (
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <button className="ios-btn" onClick={marcarTodas}>
                    {marcadas.size === aReajustar.length ? 'Desmarcar todas' : 'Marcar todas'}
                  </button>
                  <button
                    className="ios-btn ios-btn-primary"
                    disabled={marcadas.size === 0 || aplicando}
                    onClick={aplicar}
                  >
                    {aplicando ? 'Aplicando…' : `Aplicar em ${marcadas.size}`}
                  </button>
                </div>
              )}
            </div>

            {marcadas.size > 0 && (
              <div style={{
                padding: '10px 14px', marginBottom: 12, borderRadius: 8,
                background: 'rgba(0,122,255,0.08)', fontSize: 14,
              }}>
                Selecionadas: <strong>{dinheiro(somaMarcadas.atual)}</strong> passariam a{' '}
                <strong>{dinheiro(somaMarcadas.novo)}</strong> por mês.
              </div>
            )}

            {aReajustar.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '24px 16px' }}>
                <div style={{ fontSize: 40, marginBottom: 8 }}>✅</div>
                <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>Nada a reajustar agora</div>
                <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
                  Placas vencidas que não puderam entrar aparecem abaixo.
                </div>
              </div>
            ) : (
              /* Uma placa por CARTÃO, com a caixa de seleção no título. Era
                 tabela de NOVE colunas: no celular, "Hoje" e "Passa a" — os
                 dois números que a pessoa compara antes de aplicar reajuste —
                 ficavam fora da tela, e é dinheiro do cliente. */
              <ListaEmGrade min={300}>
                {aReajustar.map((p) => (
                  <label
                    key={p.vehicle_id}
                    className="ios-card"
                    style={{
                      display: 'block', padding: 14, paddingLeft: 16, cursor: 'pointer',
                      borderLeft: `4px solid ${marcadas.has(p.vehicle_id) ? 'var(--color-green)' : 'var(--color-text-tertiary)'}`,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
                      <input
                        type="checkbox"
                        checked={marcadas.has(p.vehicle_id)}
                        onChange={() => alternar(p.vehicle_id)}
                        aria-label={`Selecionar ${p.placa || p.vehicle_id}`}
                      />
                      <strong style={{ fontSize: 15 }}>{p.placa || `veículo ${p.vehicle_id}`}</strong>
                      {/* Dois aniversários vencidos significam que este é o
                          primeiro de dois — cada um tem a sua janela. */}
                      {p.aniversarios_vencidos > 1 && (
                        <span className="ios-badge ios-badge-orange">{p.aniversarios_vencidos} vencidos</span>
                      )}
                    </div>

                    {/* O de-para fica junto e em destaque: é a conta que se faz
                        de olho antes de marcar a caixa. */}
                    <div style={{
                      display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8,
                      fontVariantNumeric: 'tabular-nums',
                    }}>
                      <span style={{ fontSize: 14, color: 'var(--color-text-secondary)' }}>{dinheiro(p.valor_atual)}</span>
                      <span style={{ color: 'var(--color-text-tertiary)' }}>→</span>
                      <strong style={{ fontSize: 16, color: 'var(--color-green)' }}>{dinheiro(p.valor_novo)}</strong>
                      <ChipR cor="purple" icone="📈">{p.variacao_pct?.toFixed(2)}%</ChipR>
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      <ChipR cor="gray" icone="👤">{p.cliente}</ChipR>
                      <ChipR cor="blue" icone="📅">ativada {dataBr(p.ativado_em)}</ChipR>
                      <ChipR cor="gray" icone="📄">vigência {dataBr(p.vigencia)}</ChipR>
                      <ChipR cor="gray" icone="📆">{mesBr(p.janela?.inicio)} – {mesBr(p.janela?.fim)}</ChipR>
                    </div>
                  </label>
                ))}
              </ListaEmGrade>
            )}
          </div>

          {/* ── as que não dá para reajustar ── */}
          {impedidas.length > 0 && (
            <div className="ios-card" style={{ marginBottom: 20 }}>
              <h3 style={{ marginTop: 0 }}>
                {impedidas.length} placa(s) vencida(s) que não puderam ser reajustadas
              </h3>
              <p style={{ color: 'var(--color-gray)', fontSize: 14, marginTop: 0 }}>
                É reajuste que o contrato autoriza e a empresa não está cobrando. Os dois
                motivos abaixo têm conserto.
              </p>
              {/* As impedidas em cartão LARANJA: cada uma é reajuste que o
                  contrato autoriza e a empresa não está cobrando, e o MOTIVO
                  (que tem conserto) era a última coluna da tabela. */}
              <ListaEmGrade min={290} gap={10}>
                {impedidas.map((p) => (
                  <div key={p.vehicle_id} className="ios-card" style={{
                    padding: 12, paddingLeft: 14,
                    borderLeft: '4px solid var(--color-orange)',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
                      <strong style={{ fontSize: 14 }}>{p.placa || `veículo ${p.vehicle_id}`}</strong>
                      <ChipR cor="gray" icone="👤">{p.cliente}</ChipR>
                      <ChipR cor="gray" icone="📄">{dataBr(p.vigencia)}</ChipR>
                    </div>
                    <div style={{ fontSize: 13, color: 'var(--color-orange)' }}>⚠️ {p.motivo}</div>
                  </div>
                ))}
              </ListaEmGrade>
            </div>
          )}

          {/* ── o que já foi aplicado ── */}
          {aplicados.length > 0 && (
            <div className="ios-card" style={{ marginBottom: 20 }}>
              <h3 style={{ marginTop: 0 }}>Reajustes já aplicados</h3>
              <p style={{ color: 'var(--color-gray)', fontSize: 14, marginTop: 0 }}>
                Aumento de preço é o que o cliente contesta, e “o sistema calculou” não é
                resposta. Cada linha guarda a janela usada e os dois valores — a conta é
                refazível anos depois.
              </p>
              {/* Tabela de SETE colunas: "De" e "Para" eram as duas últimas, e
                  são exatamente o que se mostra ao cliente que contesta. */}
              <ListaEmGrade min={290} gap={10}>
                {aplicados.map((r) => (
                  <div key={r.id} className="ios-card" style={{
                    padding: 12, paddingLeft: 14,
                    borderLeft: '4px solid var(--color-green)',
                  }}>
                    <div style={{
                      display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6,
                      fontVariantNumeric: 'tabular-nums',
                    }}>
                      <span style={{ fontSize: 14, color: 'var(--color-text-secondary)' }}>{dinheiro(r.valor_anterior)}</span>
                      <span style={{ color: 'var(--color-text-tertiary)' }}>→</span>
                      <strong style={{ fontSize: 15, color: 'var(--color-green)' }}>{dinheiro(r.valor_novo)}</strong>
                      <ChipR cor="purple" icone="📈">{Number(r.variacao_pct).toFixed(2)}%</ChipR>
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      <ChipR cor="blue" icone="📅">vigência {dataBr(String(r.vigencia).slice(0, 10))}</ChipR>
                      {/* A placa, e nao o `vehicle_id`: a tela dizia "veiculo 441", e ninguem
                          conhece a frota por numero de registro. O id so aparece quando
                          o veiculo nao tem placa cadastrada. */}
                      <ChipR cor="gray" icone={<IconeDoVeiculo veiculo={r} tamanho={13} />}>
                        {r.vehicle_placa || `veículo ${r.vehicle_id}`}
                      </ChipR>
                      <ChipR cor="gray" icone="📊">{String(r.indice).toUpperCase()}</ChipR>
                      <ChipR cor="gray" icone="📆">{mesBr(r.janela_inicio)} – {mesBr(r.janela_fim)}</ChipR>
                    </div>
                  </div>
                ))}
              </ListaEmGrade>
            </div>
          )}

          {/* ── a série do índice ── */}
          <div className="ios-card">
            <h3 style={{ marginTop: 0 }}>📈 Série do IPCA</h3>
            <p style={{ color: 'var(--color-gray)', fontSize: 14, marginTop: 0 }}>
              A variação de cada mês, em pontos percentuais. Uma janela com mês faltando
              não reajusta — o sistema prefere não fazer a conta a fazê-la errada.
            </p>

            <form onSubmit={gravarMes} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
              <input
                type="month"
                className="ios-input"
                required
                value={paraCampoDeData(novoMes.competencia, 'month')}
                onChange={(e) => setNovoMes({ ...novoMes, competencia: e.target.value })}
                style={{ maxWidth: 180 }}
              />
              <input
                className="ios-input"
                required
                placeholder="Variação do mês, ex.: 0,44"
                value={novoMes.variacao_pct}
                onChange={(e) => setNovoMes({ ...novoMes, variacao_pct: e.target.value })}
                style={{ maxWidth: 220 }}
              />
              <button className="ios-btn ios-btn-primary" type="submit">Gravar mês</button>
            </form>

            {indices.length === 0 ? (
              <p style={{ color: 'var(--color-gray)', margin: 0 }}>
                Nenhum mês cadastrado ainda. Sem a série, nenhuma placa pode ser reajustada.
              </p>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {indices.map((i) => {
                  const v = Number(i.variacao_pct)
                  // Verde subiu, vermelho caiu (deflação), cinza zero — a série
                  // se lê de relance, sem procurar o sinal no número.
                  const cor = v > 0 ? '#34C759' : v < 0 ? '#FF3B30' : '#8E8E93'
                  const fundo = v > 0 ? 'rgba(52,199,89,0.14)' : v < 0 ? 'rgba(255,59,48,0.12)' : 'var(--color-surface-tertiary)'
                  return (
                    <span key={i.id} style={{
                      display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 10px', borderRadius: 999,
                      fontSize: 12, fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: cor, background: fundo,
                    }}>
                      {mesBr(i.competencia)} · {v > 0 ? '↑' : v < 0 ? '↓' : ''}{v.toFixed(2)}%
                    </span>
                  )
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}
