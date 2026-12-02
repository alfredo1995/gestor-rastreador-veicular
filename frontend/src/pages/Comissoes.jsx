/**
 * Comissões e ranking de vendedores.
 *
 * `GET /sellers/ranking` e `GET /sellers/:id/commissions` existiam desde o
 * início e nenhuma tela as chamava. Quem quisesse saber quanto um vendedor tem
 * a receber precisava de `curl` — e por isso a resposta na prática era uma
 * planilha à parte, que ninguém conferia contra o sistema.
 *
 * O pagamento continua em Fechamentos: aqui se OLHA, não se paga. Duas telas
 * capazes de dar baixa na mesma comissão é o caminho mais curto para pagar
 * duas vezes.
 */
import { useCallback, useEffect, useState } from 'react'
import api from '../services/api'
import { useAuth } from '../contexts/AuthContext'
import PageHeader from '../components/PageHeader'
import { Toast } from '../utils/ui'
import { dataBr, paraCampoDeData } from '../utils/formatting'

const dinheiro = (v) =>
  `R$ ${Number(v ?? 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`

// `dataBr` vive em utils/formatting: quatro telas mantinham a mesma copia, e
// as que NAO mantinham mostravam a data um dia antes.

const mesAtual = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

const COR_DA_COMISSAO = {
  pendente: 'ios-badge-orange',
  paga: 'ios-badge-green',
  pago: 'ios-badge-green',
  cancelada: 'ios-badge-gray',
}

/** Cor (hex) da borda do cartão da comissão, por status. */
const HEX_DA_COMISSAO = {
  pendente: '#FF9500', paga: '#34C759', pago: '#34C759', cancelada: '#8E8E93',
}

/**
 * As DUAS datas de uma comissão, cada uma com o seu rótulo.
 *
 * ─── O que esta função conserta (01/10/2026) ──────────────────────────
 *
 * O dono pagou uma comissão e perguntou: "comissão paga, mas não aparece nada
 * em comissão paga, está certo?". Estava certo pela metade, e a metade errada
 * era esta tela.
 *
 * As duas listas de comissão liam `c.pago_em ?? c.data_pagamento`. **Nenhum
 * dos dois campos existe.** A rota devolve `sc.*` de `seller_commissions`, e
 * ali as colunas se chamam `data_receber` (quando vence) e `data_recebido`
 * (quando foi pago). Resultado: a linha "Pago <data>" NUNCA apareceu, para
 * comissão nenhuma, desde que a tela existe.
 *
 * E o que aparecia no lugar era pior que nada. A linha de baixo era
 * `c.descricao ?? c.referencia ?? dataBr(c.created_at)` — e `descricao` e
 * `referencia` também não existem, então sobrava sempre a data de CRIAÇÃO, sem
 * rótulo nenhum, logo abaixo de um selo verde escrito "pago". No caso real: o
 * selo dizia "pago", a data dizia "28/08/2025", e a comissão tinha sido paga em
 * 01/10/2026. Quem lê entende que foi paga em agosto do ano passado.
 *
 * Data sem rótulo ao lado de um status é lida como a data DAQUELE status. Por
 * isso aqui cada data vem escrita por extenso: "Gerada em" e "Paga em".
 *
 * Ver memory/tela-escrita-contra-resposta-imaginada — é o mesmo defeito do
 * Fluxo de Caixa, e a mesma causa: ninguém comparou a resposta da API com o
 * que a tela lê.
 */
function DatasDaComissao({ comissao }) {
  const gerada = comissao.created_at
  // `data_recebido` e o nome da coluna. Os outros dois ficam aceitos porque
  // custam nada e cobrem uma eventual mudanca de nome na rota — mas e o
  // primeiro que responde hoje.
  const paga = comissao.data_recebido ?? comissao.pago_em ?? comissao.data_pagamento
  const vence = comissao.data_receber

  return (
    // `display: grid` com uma coluna, e nao `flex` em linha: num cartao em
    // GRADE (~280px) as duas datas lado a lado nao cabiam, e o `flexWrap` as
    // quebrava em ordem imprevisivel — "Paga em" subia e "Gerada em" descia
    // dependendo do tamanho do mes escrito. Uma data por linha, sempre na
    // mesma ordem.
    <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', display: 'grid', gap: 2 }}>
      {gerada && <span>Gerada em <strong>{dataBr(gerada)}</strong></span>}
      {paga
        ? <span style={{ color: '#34C759' }}>Paga em <strong>{dataBr(paga)}</strong></span>
        : vence && <span>A receber em <strong>{dataBr(vence)}</strong></span>}
      {/* `origem` diz de onde a comissao nasceu (`ativacao`, hoje o unico
          caso). Vinha no JSON desde sempre e a tela nao mostrava — e e ela
          que explica por que o valor e aquele. */}
      {comissao.origem && <span style={{ color: 'var(--color-text-tertiary)' }}>· {comissao.origem}</span>}
    </div>
  )
}

/**
 * O CARTAO de uma comissao, em grade.
 *
 * Um componente so para as DUAS listas que mostram comissao — a do proprio
 * vendedor e a do modal do ranking. Elas eram duas copias do mesmo JSX, e a
 * prova de que isso custa esta no historico desta tela: as duas liam
 * `pago_em ?? data_pagamento`, campos que nao existem, e o conserto de
 * 01/10/2026 precisou ser feito nos dois lugares.
 *
 * O valor fica EM CIMA das datas, e nao a direita delas. Na faixa de largura
 * cheia havia espaco para os dois lados; num cartao de ~280px o valor a
 * direita comprimia as datas a ponto de quebrarem no meio.
 */
function CartaoDaComissao({ comissao: c, compacto = false }) {
  return (
    <div className="ios-card" style={{
      padding: compacto ? 12 : 14, paddingLeft: compacto ? 14 : 16,
      borderLeft: `4px solid ${HEX_DA_COMISSAO[c.status] ?? '#8E8E93'}`,
      // `height: 100%` para que os cartoes da mesma faixa terminem na mesma
      // linha: comissao ja paga tem uma linha de data mais que a pendente, e
      // sem isso a faixa saia escalonada.
      height: '100%', boxSizing: 'border-box',
      display: 'flex', flexDirection: 'column', gap: 6,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <span className={`ios-badge ${COR_DA_COMISSAO[c.status] ?? 'ios-badge-gray'}`}>{c.status ?? '—'}</span>
        <span style={{
          fontSize: compacto ? 15 : 16, fontWeight: 700, color: '#34C759',
          fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap',
        }}>{dinheiro(c.valor)}</span>
      </div>
      <DatasDaComissao comissao={c} />
    </div>
  )
}

export default function Comissoes() {
  const { user } = useAuth()
  // O ranking (`/sellers/ranking`) e da gestao: o vendedor recebia "Perfil sem
  // permissao" na tela inteira e nao via nem a PROPRIA comissao, que a API
  // sempre deixou ele ler (`/sellers/:id` e `/commissions`, so o dele).
  if (user?.perfil === 'vendedor') return <MinhasComissoes />
  return <RankingDeComissoes />
}

/**
 * A comissao do proprio vendedor: o mes corrente e o que ja foi lancado.
 *
 * O cadastro comercial (Equipe > Vendedores) e ligado ao login por
 * `sellers.user_id`. Sem esse vinculo `/sellers` volta vazio para ele — e a
 * tela diz isso com todas as letras, porque "nenhuma comissao" seria mentira:
 * a comissao existe, so nao esta ligada a este login.
 */
function MinhasComissoes() {
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [cadastro, setCadastro] = useState(null)
  const [comissoes, setComissoes] = useState([])
  const [semVinculo, setSemVinculo] = useState(false)

  useEffect(() => {
    let vivo = true
    ;(async () => {
      try {
        const { data } = await api.get('/sellers')
        const meu = (data?.data ?? [])[0]
        if (!meu) { if (vivo) setSemVinculo(true); return }
        const [resumo, lista] = await Promise.all([
          api.get(`/sellers/${meu.id}`),
          api.get(`/sellers/${meu.id}/commissions`),
        ])
        if (!vivo) return
        setCadastro(resumo.data?.data ?? meu)
        setComissoes(lista.data?.data ?? [])
      } catch (e) {
        if (vivo) setErro(e.response?.data?.message ?? 'Não foi possível carregar as suas comissões.')
      } finally { if (vivo) setCarregando(false) }
    })()
    return () => { vivo = false }
  }, [])

  return (
    <div>
      <PageHeader title="Minhas Comissões" icon="🏆" color="pink"
        subtitle="O que você vendeu no mês e o que tem a receber." />

      {carregando ? (
        <div className="ios-loading"><div className="ios-spinner" /></div>
      ) : erro ? (
        <div className="ios-card" style={{ padding: 16 }}>{erro}</div>
      ) : semVinculo ? (
        <div className="ios-empty">
          <div style={{ fontSize: 46, marginBottom: 10, lineHeight: 1 }}>🔗</div>
          <div className="ios-empty-title">Seu login não está ligado a um cadastro de vendedor</div>
          <div className="ios-empty-text">
            Peça ao administrador para abrir Equipe › Vendedores e escolher o seu usuário no cadastro.
            Enquanto isso, as vendas são registradas, mas a comissão não aparece aqui.
          </div>
        </div>
      ) : (
        <>
          <div style={{
            display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
            gap: 12, marginBottom: 16,
          }}>
            <Indicador rotulo="Vendas no mês" valor={cadastro?.vendas_mes ?? 0} />
            <Indicador rotulo="Vendido no mês" valor={dinheiro(cadastro?.valor_vendas_mes)} />
            <Indicador rotulo="Sua comissão" valor={`${Number(cadastro?.comissao ?? 0)}%`} />
            <Indicador rotulo="A receber" valor={dinheiro(cadastro?.comissoes?.pendente)} destaque />
            <Indicador rotulo="Já recebido" valor={dinheiro(cadastro?.comissoes?.pago)} />
          </div>

          {Number(cadastro?.meta_mensal ?? 0) > 0 && (
            <div className="ios-card" style={{ padding: 16, marginBottom: 16 }}>
              <div style={{ fontSize: 13, marginBottom: 8 }}>
                Meta do mês: <strong>{dinheiro(cadastro.meta_mensal)}</strong>
              </div>
              <BarraDaMeta percentual={Number(cadastro.meta_atingida ?? 0)} />
            </div>
          )}

          <p style={{ fontSize: 13, color: 'var(--color-text-secondary)', margin: '0 0 12px' }}>
            A comissão é lançada quando o rastreador é instalado e a placa é ativada, e não no cadastro do cliente.
          </p>

          {comissoes.length === 0 ? (
            <div className="ios-empty">
              <div style={{ fontSize: 46, marginBottom: 10, lineHeight: 1 }}>💰</div>
              <div className="ios-empty-title">Nenhuma comissão lançada ainda</div>
              <div className="ios-empty-text">Ela aparece aqui quando a instalação da sua venda for concluída.</div>
            </div>
          ) : (
            // GRADE de cartões, e não uma faixa de largura cheia por comissão.
            // Uma comissão tem três coisas para dizer — status, valor e as
            // datas —, e numa faixa de 1.200px elas ocupavam o terço da
            // esquerda; um vendedor com trinta comissões rolava trinta faixas
            // quase vazias. Em cartão de 280px cabem quatro por faixa: o mesmo
            // desenho de Clientes, Indicações e do Funil.
            //
            // `minmax(min(280px, 100%), 1fr)`, e não `minmax(280px, 1fr)` — nas
            // três grades desta tela. O mínimo CRU não cede: numa tela de 360px
            // a grade fica mais larga que o viewport e a PÁGINA inteira passa a
            // rolar de lado. Com `min()` a coluna encolhe junto.
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(280px, 100%), 1fr))', gap: 12 }}>
              {comissoes.map((c) => <CartaoDaComissao key={c.id} comissao={c} />)}
            </div>
          )}
        </>
      )}
    </div>
  )
}

function RankingDeComissoes() {
  const [mes, setMes] = useState(mesAtual())
  const [ranking, setRanking] = useState([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [toast, setToast] = useState('')
  const [aberto, setAberto] = useState(null)   // { vendedor, comissoes }

  const avisar = useCallback((m) => { setToast(m); setTimeout(() => setToast(''), 3200) }, [])

  const carregar = useCallback(async () => {
    setCarregando(true)
    setErro('')
    try {
      const { data } = await api.get('/sellers/ranking', { params: { mes } })
      setRanking(data?.data ?? [])
    } catch (e) {
      setErro(e.response?.data?.message ?? 'Não foi possível carregar o ranking.')
    } finally { setCarregando(false) }
  }, [mes])

  useEffect(() => { void carregar() }, [carregar])

  async function abrir(vendedor) {
    try {
      const { data } = await api.get(`/sellers/${vendedor.id}/commissions`)
      setAberto({ vendedor, comissoes: data?.data ?? [] })
    } catch (e) {
      avisar(e.response?.data?.message ?? 'Não foi possível abrir as comissões.')
    }
  }

  const totalComissao = ranking.reduce((s, v) => s + Number(v.comissao_gerada ?? 0), 0)
  const totalVendas = ranking.reduce((s, v) => s + Number(v.valor_vendas ?? 0), 0)

  return (
    <div>
      <PageHeader
        title="Comissões"
        icon="🏆"
        color="pink"
        subtitle="Ranking do mês e o que cada vendedor tem a receber."
        right={
          <input className="ios-input" type="month" value={paraCampoDeData(mes, 'month')}
            onChange={(e) => setMes(e.target.value)} style={{ maxWidth: 170 }} />
        }
      />

      {erro && <div className="ios-card" style={{ padding: 16, marginBottom: 16 }}>{erro}</div>}

      {carregando ? (
        <div className="ios-loading"><div className="ios-spinner" /></div>
      ) : ranking.length === 0 ? (
        <div className="ios-empty">
          <div style={{ fontSize: 46, marginBottom: 10, lineHeight: 1 }}>💰</div>
          <div className="ios-empty-title">Nenhuma venda no período</div>
          <div className="ios-empty-text">Escolha outro mês no seletor acima.</div>
        </div>
      ) : (
        <>
          <div style={{
            display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: 12, marginBottom: 16,
          }}>
            <Indicador rotulo="Vendedores com venda" valor={ranking.length} />
            <Indicador rotulo="Vendido no mês" valor={dinheiro(totalVendas)} />
            <Indicador rotulo="Comissão gerada" valor={dinheiro(totalComissao)} destaque />
          </div>

          {/* Ranking em GRADE de cartões: posição + nome no topo,
              vendas/vendido/% e a comissão como chips, a barra de meta e o
              botão no pé. Era uma faixa de largura cheia por vendedor, com os
              quatro chips num canto e o resto da linha em branco; em cartão de
              340px cabem três por faixa e o ranking inteiro aparece sem
              rolagem — que é justamente o que se quer de um ranking. */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(340px, 100%), 1fr))', gap: 12 }}>
            {ranking.map((v, i) => (
              // `height: 100%` + coluna: os cartões da mesma faixa terminam na
              // mesma linha mesmo quando um nome quebra em duas, e o botão fica
              // colado no pé (`marginTop: auto`) em vez de flutuar no meio.
              <div key={v.id} className="ios-card" style={{
                padding: 14, paddingLeft: 16, borderLeft: '4px solid var(--color-pink, #FF2D55)',
                height: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, minWidth: 0 }}>
                  <span style={{ fontWeight: 700, fontSize: 13, color: 'var(--color-text-tertiary)', flexShrink: 0 }}>#{i + 1}</span>
                  {/* `flex: 1 1 0` + `minWidth: 0`, e o `flexWrap` do pai SAIU.
                      O navegador quebra pela largura que o item PEDE antes de
                      encolher: com base `auto`, um nome de 60 caracteres pede a
                      linha inteira e desce sozinho, deixando o "#1" orfao numa
                      linha de cima. Com base 0 ele encolhe. `overflowWrap` para
                      o nome sem espaco: `.ios-card` tem `overflow: hidden` e o
                      corte seria silencioso, sem reticencias nem `title` — por
                      isso o nome inteiro vai no `title`. */}
                  <span title={v.nome} style={{
                    fontWeight: 700, fontSize: 15, flex: '1 1 0', minWidth: 0,
                    overflowWrap: 'anywhere',
                  }}>{v.nome}</span>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
                  <span style={{ padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600, color: 'var(--color-blue)', background: 'rgba(0,122,255,0.10)' }}>🛒 {v.vendas_mes} vendas</span>
                  <span style={{ padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600, color: 'var(--color-text-secondary)', background: 'var(--color-surface-tertiary)' }}>{dinheiro(v.valor_vendas)}</span>
                  <span style={{ padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600, color: 'var(--color-purple)', background: 'rgba(175,82,222,0.12)' }}>{Number(v.comissao_percent ?? 0)}%</span>
                  <span style={{ padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600, color: 'var(--color-green)', background: 'rgba(52,199,89,0.14)' }}>💰 {dinheiro(v.comissao_gerada)}</span>
                </div>
                <BarraDaMeta percentual={Number(v.meta_atingida ?? 0)} />
                {/* Ação em LINHA PRÓPRIA e centralizada, no pé do cartão — a
                    regra de todo cartão do painel. A classe `.acoes-cartao`
                    não serve aqui: ela traz `flex-basis: 100%`, que num pai em
                    COLUNA vale como ALTURA e esticaria o botão até o pé (o
                    mesmo defeito que Indicações levou em 02/10/2026). */}
                <div style={{ display: 'flex', justifyContent: 'center', marginTop: 'auto', paddingTop: 10 }}>
                  <button className="ios-btn ios-btn-secondary ios-btn-sm" onClick={() => abrir(v)}>Ver comissões</button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {aberto && (
        <Sobreposicao onFechar={() => setAberto(null)}>
          <div className="ios-modal" style={{ padding: 20 }}>
            <h2 style={{ margin: '0 0 4px', fontSize: 18 }}>💰 {aberto.vendedor.nome}</h2>
            {/*
              O MODAL NAO SEGUE O MES DO FILTRO, e isso precisa estar escrito.

              `/sellers/:id/commissions` devolve o historico INTEIRO do vendedor;
              o cartao de onde se clicou mostra o mes escolhido la em cima. As
              duas coisas estao certas e dizem numeros diferentes — e foi
              exatamente isso que o dono encontrou: o cartao dizia "Comissao
              gerada R$ 0,00" em outubro/2026 e o modal, aberto dali, listava
              uma comissao de R$ 6,99. Nenhum dos dois estava errado; o que
              faltava era a tela avisar que mudou de recorte.
            */}
            <p style={{ margin: '0 0 12px', fontSize: 13, color: 'var(--color-text-secondary)' }}>
              Histórico <strong>completo</strong> deste vendedor — não apenas o mês escolhido.
              O pagamento é dado em <strong>Fechamentos</strong>.
            </p>

            {/* VENDA NÃO É COMISSÃO, e os dois números juntos explicam um ao
                outro. Em 06/10/2026 o dono apontou o cartão com "15 vendas" ao
                lado de um histórico com três linhas e perguntou por que não
                batia: a comissão nasce na ATIVAÇÃO da placa, não no fechamento
                da venda — venda sem instalação concluída ainda não gerou nada.
                Sem esta linha, a diferença parece erro de conta. */}
            <div style={{
              display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
              gap: 10, margin: '0 0 14px',
            }}>
              {[
                ['Vendas no mês', aberto.vendedor.vendas_mes ?? 0, 'var(--color-text)'],
                ['Valor vendido', dinheiro(aberto.vendedor.valor_vendas ?? 0), 'var(--color-text)'],
                ['Comissões lançadas', aberto.comissoes.length, 'var(--color-blue)'],
                ['A receber', dinheiro(aberto.comissoes
                  .filter((c) => c.status !== 'pago')
                  .reduce((t, c) => t + Number(c.valor ?? 0), 0)), 'var(--color-orange)'],
                ['Já pago', dinheiro(aberto.comissoes
                  .filter((c) => c.status === 'pago')
                  .reduce((t, c) => t + Number(c.valor ?? 0), 0)), 'var(--color-green)'],
              ].map(([rotulo, valor, cor]) => (
                <div key={rotulo} style={{
                  background: 'var(--color-surface-secondary)', borderRadius: 10, padding: '8px 10px',
                }}>
                  <div style={{
                    fontSize: 10.5, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase',
                    color: 'var(--color-text-secondary)',
                  }}>{rotulo}</div>
                  <div style={{ fontSize: 15, fontWeight: 700, color: cor }}>{valor}</div>
                </div>
              ))}
            </div>
            <p style={{ margin: '0 0 16px', fontSize: 12.5, color: 'var(--color-text-secondary)' }}>
              A comissão nasce quando a placa é <strong>ativada</strong> — ou seja, quando a ordem
              de instalação é concluída. Venda fechada e ainda não instalada conta em "vendas no
              mês" e <strong>ainda não</strong> gerou comissão.
            </p>

            {aberto.comissoes.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '24px 12px' }}>
                <div style={{ fontSize: 38, marginBottom: 8 }}>💰</div>
                <div style={{ fontSize: 14, color: 'var(--color-text-secondary)' }}>Nenhuma comissão lançada para este vendedor.</div>
              </div>
            ) : (
              // Grade de DUAS colunas dentro do modal (ele tem 640px): o
              // histórico completo de um vendedor passa de trinta comissões, e
              // empilhadas uma por faixa isso é meia hora de rolagem dentro de
              // uma sobreposição — onde rolar já é desconfortável.
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(240px, 100%), 1fr))', gap: 8 }}>
                {aberto.comissoes.map((c) => <CartaoDaComissao key={c.id} comissao={c} compacto />)}
              </div>
            )}

            <button className="ios-btn ios-btn-secondary" style={{ marginTop: 16 }}
              onClick={() => setAberto(null)}>Fechar</button>
          </div>
        </Sobreposicao>
      )}

      {toast && <Toast message={toast} />}
    </div>
  )
}

function Indicador({ rotulo, valor, destaque = false }) {
  return (
    <div className="ios-card" style={{ padding: 16 }}>
      <div style={{
        fontSize: 11, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase',
        color: 'var(--color-text-secondary)',
      }}>{rotulo}</div>
      <div style={{
        fontSize: 22, fontWeight: 700, marginTop: 4,
        color: destaque ? 'var(--color-green)' : 'var(--color-text-primary)',
      }}>{valor}</div>
    </div>
  )
}

/**
 * A barra passa de 100% com frequência — a meta é para ser batida. Por isso o
 * preenchimento é limitado a 100 e o número continua mostrando o real: cortar
 * o número junto esconderia justamente o mês bom.
 */
function BarraDaMeta({ percentual }) {
  const cor = percentual >= 100 ? 'var(--color-green)' : percentual >= 60 ? 'var(--color-orange)' : 'var(--color-red)'
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <div style={{ flex: 1, height: 6, borderRadius: 3, background: 'var(--color-surface-secondary)', overflow: 'hidden' }}>
        <div style={{ width: `${Math.min(percentual, 100)}%`, height: '100%', background: cor }} />
      </div>
      <span style={{ fontSize: 12, color: 'var(--color-text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
        {percentual}%
      </span>
    </div>
  )
}

function Sobreposicao({ children, onFechar }) {
  return (
    <div
      className="ios-modal-overlay"
      onClick={(e) => { if (e.target === e.currentTarget) onFechar() }}
      style={{
        display: 'block', position: 'fixed', inset: 0, zIndex: 1000,
        overflowY: 'auto', background: 'rgba(0,0,0,0.45)', padding: '24px 16px',
      }}
    >
      <div style={{ maxWidth: 640, margin: '0 auto' }} onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  )
}
