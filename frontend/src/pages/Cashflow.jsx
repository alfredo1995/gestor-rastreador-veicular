/* eslint-disable react-hooks/set-state-in-effect --
 * MEDIR O DOM E BUSCAR DADO SAO, LITERALMENTE, PARA O QUE O EFEITO SERVE.
 *
 * A regra desencoraja `setState` sincrono em efeito por causa de render em
 * cascata. O conselho dela ("you might not need an effect") vale para estado
 * DERIVADO de props — e nao para estas duas familias, que sao efeito colateral
 * de verdade: ler o DOM depois que ele existe, e marcar "carregando" antes de
 * uma chamada de rede. Nao ha como obter nenhuma das duas durante o render.
 *
 * Desligada por arquivo, com o motivo, em vez de reescrever telas que
 * funcionam para satisfazer uma dica de desempenho. Ver 14/09/2026.
 */

/**
 * Fluxo de Caixa — o que entrou e o que saiu no mes.
 *
 * ─── A TELA NUNCA MOSTROU NADA, E POR TRES MOTIVOS SOMADOS ────────────
 *
 * Medido em producao em 28/09/2026, na empresa 66, com uma fatura recebida e
 * duas despesas pagas no mes: a API respondia receitas 159,80 / despesas 990 /
 * saldo -830,20, e a tela dizia "Sem dados para o periodo".
 *
 * 1. O PARAMETRO. A tela mandava `?mes=09&ano=2026`. A rota valida `mes` com
 *    `/^\d{4}-\d{2}$/` e nao conhece `ano`: `09` nao casa, o zod recusa, e a
 *    resposta e 422. O `.catch()` transformava o 422 em `data = null`, que e o
 *    mesmo estado de "mes sem movimento" — entao o erro se disfarcava de mes
 *    vazio, e nao havia como notar sem abrir a aba de rede.
 *
 * 2. OS CAMPOS. Ainda que o parametro estivesse certo, os cartoes liam
 *    `data.receita` e `data.lucro`; a rota devolve `receitas` e `saldo`. Os
 *    tres cartoes sairiam R$ 0,00 sobre dado que existe — pior do que vazio,
 *    porque R$ 0,00 parece resposta.
 *
 * 3. A TABELA. Ela dependia de `data.detalhes`, que nao existe: as linhas vem
 *    em `movimentacoes.receitas` e `movimentacoes.despesas`, separadas. Como o
 *    campo nunca chegava, a tabela inteira ficava fora do render em silencio.
 *
 * Os tres sao a mesma classe de defeito: a tela foi escrita contra uma
 * resposta imaginada, e nenhum dos lados reclamou. Por isso agora o erro de
 * rede tem estado PROPRIO (`erro`), separado de "mes sem movimento" — um pede
 * conserto, o outro e a operacao do mes, e mostrar a mesma frase para os dois
 * foi o que escondeu isto.
 */
import { useState, useEffect } from 'react'
import api from '../services/api'
import PageHeader from '../components/PageHeader'
import { dataBr, paraCampoDeData } from '../utils/formatting'

/** Receitas e despesas viram uma lista so, em ordem de data. */
function movimentos(data) {
  const m = data?.movimentacoes ?? {}
  const receitas = (m.receitas ?? []).map((r) => ({
    tipo: 'receita',
    descricao: r.descricao || r.origem || 'Recebimento',
    valor: r.valor,
    data: r.data,
  }))
  const despesas = (m.despesas ?? []).map((d) => ({
    tipo: 'despesa',
    descricao: d.descricao || d.origem || 'Despesa',
    valor: d.valor,
    data: d.data,
  }))
  return [...receitas, ...despesas].sort((a, b) => String(a.data).localeCompare(String(b.data)))
}

export default function Cashflow() {
  const [data, setData] = useState(null)
  const [erro, setErro] = useState('')
  const [loading, setLoading] = useState(true)
  const [periodo, setPeriodo] = useState(() => {
    const now = new Date()
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  })

  useEffect(() => {
    setLoading(true)
    setErro('')
    // `mes` vai inteiro, no formato AAAA-MM que a rota exige. Nao existe `ano`.
    api.get('/cashflow', { params: { mes: periodo } })
      .then(res => setData(res.data.data))
      .catch(e => {
        setData(null)
        setErro(e?.response?.data?.message || 'Não foi possível carregar o fluxo de caixa.')
      })
      .finally(() => setLoading(false))
  }, [periodo])

  const fmt = (v) => parseFloat(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

  const linhas = movimentos(data)
  const receitas = Number(data?.receitas ?? 0)
  const despesas = Number(data?.despesas ?? 0)
  const saldo = data?.saldo != null ? Number(data.saldo) : receitas - despesas

  return (
    <div>
      <PageHeader
        title="Fluxo de Caixa"
        icon="💵"
        color="green"
        right={
          <input type="month" value={paraCampoDeData(periodo, 'month')} onChange={e => setPeriodo(e.target.value)}
            className="ios-input" style={{ width: 180 }} />
        }
      />

      {loading ? (
        <div className="ios-loading"><div className="ios-spinner" /></div>
      ) : erro ? (
        // Erro de rede NAO se parece com mes vazio: foi exatamente essa
        // confusao que manteve a tela muda enquanto a API respondia 422.
        <div className="ios-card"><p style={{ padding: 20, textAlign: 'center', color: 'var(--color-red)' }}>{erro}</p></div>
      ) : (
        <>
          <div className="ios-grid-3" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 16, marginBottom: 24 }}>
            <div className="ios-card" style={{ padding: 20, textAlign: 'center' }}>
              <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>Recebido</div>
              <div style={{ fontSize: 24, fontWeight: 700, color: 'var(--color-green)' }}>{fmt(receitas)}</div>
            </div>
            <div className="ios-card" style={{ padding: 20, textAlign: 'center' }}>
              <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>Pago</div>
              <div style={{ fontSize: 24, fontWeight: 700, color: 'var(--color-red)' }}>{fmt(despesas)}</div>
            </div>
            <div className="ios-card" style={{ padding: 20, textAlign: 'center' }}>
              <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>Saldo</div>
              <div style={{ fontSize: 24, fontWeight: 700, color: saldo >= 0 ? 'var(--color-green)' : 'var(--color-red)' }}>
                {fmt(saldo)}
              </div>
            </div>
          </div>

          {/* O caixa conta o que ACONTECEU: fatura recebida e despesa paga. */}
          <p style={{ fontSize: 13, color: 'var(--color-text-secondary)', margin: '0 0 12px' }}>
            Entra aqui a fatura com baixa e a despesa paga no período. Fatura em aberto não é caixa.
          </p>

          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: 0.4, margin: '4px 0 10px', paddingLeft: 2 }}>
            💸 Movimentações do mês
          </div>
          {linhas.length === 0 ? (
            <div className="ios-card" style={{ padding: '40px 20px', textAlign: 'center' }}>
              <div style={{ fontSize: 40, marginBottom: 8 }}>💸</div>
              <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>Nenhuma movimentação</div>
              <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>Nada recebido nem pago neste mês.</div>
            </div>
          ) : (
            // Cada movimento num CARTÃO, e os cartões em GRADE: borda verde
            // (recebido) ou vermelha (pago), tipo + data no topo e o valor
            // grande com sinal na cor.
            //
            // A grade é o que faz o MÊS caber na tela. Um movimento tem quatro
            // informações curtas — tipo, data, descrição e valor — e numa
            // faixa de 1.200px sobrava meia tela em branco à direita de cada
            // uma; trinta movimentos viravam trinta linhas de planilha, e
            // "quanto entrou e quanto saiu em outubro" exigia rolar. Com três
            // por faixa o mês inteiro se vê de uma vez, que é a pergunta que
            // traz alguém ao fluxo de caixa.
            //
            // 300px é o mínimo porque o pior caso é a descrição de uma fatura
            // ("Mensalidade 09/2026 (proporcional)") com o valor ao lado.
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(300px, 100%), 1fr))', gap: 12 }}>
              {linhas.map((item, i) => {
                const receita = item.tipo === 'receita'
                const cor = receita ? '#34C759' : '#FF3B30'
                return (
                  // `height: 100%`: a grade estica a célula até a altura da
                  // faixa, e descrição de uma linha ao lado de outra de duas
                  // deixaria os cartões da mesma faixa terminando em degrau.
                  <div key={i} className="ios-card" style={{
                    padding: 14, paddingLeft: 16,
                    height: '100%', boxSizing: 'border-box',
                    borderLeft: `4px solid ${cor}`,
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap',
                  }}>
                    <div style={{ flex: 1, minWidth: 180 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
                        <span className={`ios-badge ${receita ? 'ios-badge-green' : 'ios-badge-red'}`}>{item.tipo}</span>
                        <span style={{ fontSize: 12, color: 'var(--color-text-tertiary)' }}>{dataBr(item.data, '-')}</span>
                      </div>
                      <div style={{ fontSize: 14, color: 'var(--color-text-secondary)' }}>{item.descricao}</div>
                    </div>
                    <div style={{ fontSize: 16, fontWeight: 700, color: cor, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                      {receita ? '+' : '−'}{fmt(item.valor)}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </>
      )}
    </div>
  )
}
