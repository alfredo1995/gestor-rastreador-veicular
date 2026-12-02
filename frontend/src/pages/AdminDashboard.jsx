import { useState, useEffect } from 'react'
import api from '../services/api'
import PageHeader from '../components/PageHeader'

/**
 * PAINEL MASTER — o retrato da plataforma inteira, para quem é dono dela.
 *
 * ─── O desenho, em 01/10/2026 ─────────────────────────────────────────
 * Eram sete caixas brancas com uma BOLINHA de 8px no topo e um `<h1>` solto
 * como título. A bolinha era a única cor da tela, e não queria dizer nada: a
 * de "Empresas Inativas" era vermelha mesmo com o valor ZERO — que é
 * exatamente a situação boa. Cor que não acompanha o número é pior que cor
 * nenhuma, porque ensina a ignorá-la.
 *
 * Agora cada número tem ícone, borda na cor e uma linha dizendo o que ele
 * significa para a plataforma — e as cores que dependem do valor (inativas,
 * saldo de placa) mudam com ele.
 */
export default function AdminDashboard() {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  /**
   * Saldo de consultas de placa — crédito do FORNECEDOR (wdapi2), contratado
   * pelo dono da plataforma e gasto por todas as empresas juntas.
   *
   * Aparece aqui, e só aqui, por dois motivos que aprendemos em 25/08/2026:
   * a rota estava com `requireProfile('admin')` — mostrando o número para o
   * admin de cada empresa cliente e escondendo-o justamente de quem paga a
   * conta —, e devolvia o token do fornecedor junto. Os dois foram corrigidos.
   *
   * Sem esta tela, o crédito acabaria em silêncio e a consulta de placa
   * pararia de funcionar sem ninguém saber por quê. É por isso que ele é o
   * único cartão que ACENDE: abaixo de 100 consultas vira laranja, abaixo de
   * 20 vira vermelho.
   */
  const [saldo, setSaldo] = useState(null)
  const [saldoErro, setSaldoErro] = useState('')

  useEffect(() => {
    api.get('/admin/stats')
      .then(r => setData(r.data.data))
      .catch(() => {})
      .finally(() => setLoading(false))

    // Falha aqui não pode derrubar o painel: o fornecedor é serviço de
    // terceiro, e o resto dos números não depende dele.
    api.get('/plates/saldo')
      .then(r => setSaldo(r.data.data?.qtdConsultas ?? null))
      .catch(err => setSaldoErro(
        err.response?.data?.message || 'saldo indisponível'
      ))
  }, [])

  if (loading) {
    return <div className="ios-loading"><div className="ios-spinner" /></div>
  }

  const inativas = Number(data?.tenants_inativos ?? 0)

  const kpis = [
    {
      icone: '🏢', label: 'Empresas ativas', value: data?.tenants_ativos ?? 0,
      cor: 'var(--color-blue)', ajuda: 'Quem está usando a plataforma hoje.',
    },
    {
      icone: inativas > 0 ? '⚠️' : '✅', label: 'Empresas inativas', value: inativas,
      // Zero inativas é a situação BOA, e a tela pintava de vermelho do mesmo
      // jeito. A cor só acusa quando há o que acusar.
      cor: inativas > 0 ? 'var(--color-red)' : 'var(--color-green)',
      ajuda: inativas > 0 ? 'Cadastradas e sem acesso. Vale saber por quê.' : 'Nenhuma empresa desativada.',
    },
    {
      icone: '👥', label: 'Usuários', value: data?.total_usuarios ?? 0,
      cor: 'var(--color-green)', ajuda: 'Logins somados de todas as empresas.',
    },
    {
      icone: '🤝', label: 'Clientes', value: data?.total_clientes ?? 0,
      cor: 'var(--color-purple)', ajuda: 'Os clientes DELAS, não da plataforma.',
    },
    {
      icone: '🚗', label: 'Veículos', value: data?.total_veiculos ?? 0,
      cor: 'var(--color-orange)', ajuda: 'A placa é a unidade que vira dinheiro.',
    },
    {
      icone: '📋', label: 'Planos ativos', value: data?.total_planos ?? 0,
      cor: 'var(--color-teal)', ajuda: 'Planos que as empresas oferecem aos clientes.',
    },
  ]

  // O crédito de placa é do FORNECEDOR e acaba em silêncio — é o único número
  // desta tela que vira problema operacional sozinho.
  const saldoBaixo = saldo != null && saldo < 100
  const saldoCritico = saldo != null && saldo < 20
  // Verde / laranja / vermelho, a MESMA escala do resto do painel. O estado
  // bom usava rosa (a cor "de identidade" do cartao), e um chip rosa escrito
  // "folgado" nao diz que esta tudo bem — diz que ha uma cor a mais para
  // decifrar. Cor so vale enquanto significa a mesma coisa em toda tela.
  const saldoCor = saldo == null ? 'var(--color-text-tertiary)'
    : saldoCritico ? 'var(--color-red)'
      : saldoBaixo ? 'var(--color-orange)'
        : 'var(--color-green)'

  return (
    <div>
      <PageHeader
        title="Painel Master"
        icon="🛡️"
        color="indigo"
        subtitle="A plataforma inteira, somada. Os números das empresas clientes ficam dentro de cada uma."
      />

      <div className="ios-list-header" style={{ padding: '4px 2px 8px', display: 'flex', alignItems: 'center', gap: 7 }}>
        <span style={{ fontSize: 15 }} aria-hidden="true">📊</span>A plataforma hoje
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12, marginBottom: 18 }}>
        {kpis.map(kpi => (
          <div key={kpi.label} className="ios-card" style={{
            padding: '16px 14px', textAlign: 'center',
            borderLeft: `4px solid ${kpi.cor}`,
          }}>
            <div style={{ fontSize: 24, lineHeight: 1, marginBottom: 7 }} aria-hidden="true">{kpi.icone}</div>
            <div style={{
              fontSize: 28, fontWeight: 700, color: kpi.cor,
              fontVariantNumeric: 'tabular-nums', lineHeight: 1.1,
            }}>{Number(kpi.value).toLocaleString('pt-BR')}</div>
            <div style={{
              fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.4,
              color: 'var(--color-text-secondary)', marginTop: 5,
            }}>{kpi.label}</div>
            <div style={{ fontSize: 12, color: 'var(--color-text-tertiary)', marginTop: 5, lineHeight: 1.4 }}>
              {kpi.ajuda}
            </div>
          </div>
        ))}
      </div>

      <div className="ios-list-header" style={{ padding: '4px 2px 8px', display: 'flex', alignItems: 'center', gap: 7 }}>
        <span style={{ fontSize: 15 }} aria-hidden="true">💳</span>Crédito com fornecedor
      </div>

      <div className="ios-card" style={{
        padding: 18, paddingLeft: 20, display: 'flex', gap: 16,
        alignItems: 'center', flexWrap: 'wrap',
        borderLeft: `4px solid ${saldoCor}`,
      }}>
        <div style={{
          width: 52, height: 52, flexShrink: 0, borderRadius: 13,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: 25, lineHeight: 1, background: 'var(--color-surface-tertiary)',
        }} aria-hidden="true">{saldo == null ? '❓' : saldoCritico ? '🚨' : saldoBaixo ? '⚠️' : '🔎'}</div>

        <div style={{ minWidth: 0, flex: '1 1 200px' }}>
          <div style={{
            fontSize: saldo == null ? 17 : 30, fontWeight: 700, color: saldoCor,
            fontVariantNumeric: 'tabular-nums', lineHeight: 1.15, wordBreak: 'break-word',
          }}>
            {saldo == null ? (saldoErro || 'saldo indisponível') : saldo.toLocaleString('pt-BR')}
          </div>
          <div style={{
            fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.4,
            color: 'var(--color-text-secondary)', marginTop: 4,
          }}>Consultas de placa restantes</div>
          {/* O estado do credito como CHIP: o numero sozinho nao diz se 180 e
              muito ou pouco, e quem abre este painel uma vez por semana nao
              tem a referencia na cabeca. */}
          <div style={{ marginTop: 8 }}>
            <span style={{
              display: 'inline-flex', alignItems: 'center', gap: 5,
              padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 700,
              color: saldoCor,
              background: saldo == null ? 'var(--color-surface-tertiary)' : `${saldoCritico ? '#FF3B30' : saldoBaixo ? '#FF9500' : '#34C759'}1A`,
            }}>
              {saldo == null ? '❓ sem leitura' : saldoCritico ? '🚨 acabando' : saldoBaixo ? '⚠️ programe a recarga' : '✅ folgado'}
            </span>
          </div>
          <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', marginTop: 7, lineHeight: 1.5 }}>
            {saldo == null
              ? 'Não deu para ler o saldo no fornecedor agora. O resto do painel não depende dele.'
              : saldoCritico
                ? <>Acabando. Quando zerar, a <strong>consulta de placa para de funcionar em todas as empresas</strong> — e sem aviso nenhum para elas.</>
                : saldoBaixo
                  ? 'Já dá para programar a recarga. O crédito é seu, e é gasto por todas as empresas juntas.'
                  : 'Crédito contratado por você e gasto por todas as empresas juntas, no preenchimento automático do cadastro de veículo.'}
          </div>
        </div>
      </div>
    </div>
  )
}
