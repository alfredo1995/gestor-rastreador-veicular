// Programa de Indicacao (Referrals) - admin painel.
//
// Desenho de 02/10/2026 (pedido do dono: "quero essa tela mais bela e
// intuitiva"). O que mudou, e por que:
//
// - Os cinco numeros do topo eram placar MUDO: diziam "1 pendente" e nao havia
//   como ver QUAL. Viraram os mesmos cartoes de contagem de Clientes
//   (`StatusFilterCards`), que FILTRAM a lista ao clicar.
// - As contagens saem da LISTA que esta na tela, e nao mais do `/stats` (que
//   conta so os ultimos 3 meses): placar e lista discordando na mesma tela
//   fazem a pessoa achar que o sistema perdeu registro.
// - Cada indicacao mostra agora o LINK do indicador no proprio cartao. Antes o
//   link so existia na faixa de "top indicadores", entao quem indicou uma vez
//   so nunca tinha o proprio link de volta.
// - As acoes viram botao com rotulo e icone, no meio da altura do cartao
//   (padrao de 02/10: botao do painel e centralizado).
//
// Em 09/10/2026 o cartao passou a ser o CARTAO PADRAO do sistema — o mesmo de
// Ordens de Servico e de Clientes. Os botoes coloridos de um quarto de linha
// (`AcaoBtn`) sairam para o `ios-btn-sm` neutro, e o avatar de 38px encolheu
// para a figura inline. Ver o comentario na grade, mais abaixo.

import { useState, useEffect, useCallback, useMemo } from 'react'
import api from '../services/api'
import PageHeader from '../components/PageHeader'
import { useAuth } from '../contexts/AuthContext'
import StatusFilterCards from '../components/StatusFilterCards'
import { copyToClipboard, removeAccents } from '../utils/formatting'
import IconeDoCliente from '../components/IconeDoCliente'

const card = { background: 'var(--color-bg-elevated, #fff)', borderRadius: 12, border: '1px solid var(--color-separator)', padding: '16px 18px' }
const fmtNum = (v) => Number(v ?? 0).toLocaleString('pt-BR')
const fmtBRL = (v) => Number(v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const fmtDate = (d) => d ? new Date(d).toLocaleDateString('pt-BR') : '-'

// Cor por status, no vocabulario do painel: laranja=esperando, roxo=em
// andamento, verde=deu certo, cinza=encerrado sem efeito.
const STATUS_COLOR = {
  pendente:    '#FF9500',
  qualificado: '#5856D6',
  convertido:  '#34C759',
  cancelado:   '#8E8E93',
}
// O estagio do lead explica onde o indicado esta no funil — e o que diz se
// vale a pena creditar agora ou esperar.
const ESTAGIO_COR = {
  novo: 'blue', contato: 'blue', proposta: 'purple',
  negociacao: 'purple', ganho: 'green', perdido: 'gray',
}

const CHIP = {
  blue:   { cor: 'var(--color-blue)',           fundo: 'rgba(0,122,255,0.10)' },
  purple: { cor: 'var(--color-purple, #AF52DE)', fundo: 'rgba(175,82,222,0.12)' },
  green:  { cor: 'var(--color-green, #34C759)', fundo: 'rgba(52,199,89,0.14)' },
  orange: { cor: 'var(--color-orange, #FF9500)', fundo: 'rgba(255,149,0,0.14)' },
  gray:   { cor: 'var(--color-text-secondary)', fundo: 'var(--color-surface-tertiary)' },
}

/** Chip colorido por TIPO de informacao (padrao do painel). */
function Chip({ cor = 'blue', icone, children, onClick, titulo }) {
  const c = CHIP[cor] ?? CHIP.blue
  return (
    <span
      title={titulo}
      onClick={onClick}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 5,
        padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600,
        color: c.cor, background: c.fundo, whiteSpace: 'nowrap',
        fontVariantNumeric: 'tabular-nums', cursor: onClick ? 'pointer' : 'default',
      }}>{icone && <span>{icone}</span>}{children}</span>
  )
}

/** Cabecalho de secao: icone + titulo, no formato do resto do painel. */
function Secao({ icone, titulo, children }) {
  return (
    <div style={{ marginBottom: 16 }}>
      <div className="ios-list-header" style={{ padding: '4px 2px 6px', display: 'flex', alignItems: 'center', gap: 7 }}>
        <span style={{ fontSize: 15 }}>{icone}</span>{titulo}
      </div>
      <div className="ios-list" style={{ background: 'var(--color-surface-secondary)' }}>{children}</div>
    </div>
  )
}

/**
 * O selo de estado, no formato do cartao padrao (o de Ordens de Servico).
 *
 * As CORES sao as desta tela, e nao as do `STATUS_BADGE_MAP` geral, de
 * proposito: ali `cancelado` e VERMELHO, e aqui cancelar uma indicacao nao e
 * erro nem perda — e encerrar sem efeito, que nesta tela e cinza (e e a mesma
 * cor da borda esquerda do cartao, que tem de concordar com o selo).
 *
 * Saiu o emoji que vinha antes do texto (⏳🎯✅🚫): o selo do cartao padrao e
 * so a palavra, e a figura do cartao ja e a de quem indicou.
 */
function Pill({ status }) {
  const c = STATUS_COLOR[status] ?? '#5AC8FA'
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center',
      padding: '2px 9px', borderRadius: 999,
      background: `${c}1A`, color: c,
      fontSize: 11, fontWeight: 700,
      textTransform: 'uppercase', letterSpacing: 0.4,
    }}>{status}</span>
  )
}

/**
 * Uma linha "Rotulo: valor" do cartao — a mesma de Ordens de Servico e de
 * Clientes.
 *
 * Nunca vaza da coluna (corta com reticencias) e nunca some: o valor ausente
 * vira "—" para que os cartoes da mesma faixa terminem na mesma altura.
 */
function LinhaDoCartao({ rotulo, valor, aoClicar, titulo }) {
  return (
    <div style={{ fontSize: 13, display: 'flex', gap: 5, minWidth: 0, marginTop: 2 }} title={titulo || valor || undefined}>
      <span style={{ color: 'var(--color-text-tertiary)', flexShrink: 0 }}>{rotulo}:</span>
      <span onClick={aoClicar} style={{
        color: 'var(--color-text-secondary)', cursor: aoClicar ? 'pointer' : 'default',
        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0,
      }}>{valor || '—'}</span>
    </div>
  )
}

const FILTROS = [
  { key: 'todas',       label: 'Todas',        color: '#007AFF' },
  { key: 'pendente',    label: 'Pendentes',    color: '#FF9500' },
  { key: 'qualificado', label: 'Qualificadas', color: '#5856D6' },
  { key: 'convertido',  label: 'Convertidas',  color: '#34C759' },
  { key: 'cancelado',   label: 'Canceladas',   color: '#8E8E93' },
]

export default function Referrals() {
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(null)
  const [editForm, setEditForm] = useState({ valor: 0, observacao: '' })
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState('')
  /**
   * CREDITAR a recompensa e de ADMIN, e so ele ve o botao.
   *
   * `POST /referrals/:id/credit` exige o perfil admin desde que a rota nasceu:
   * creditar e mexer em dinheiro de cliente. O botao, porem, aparecia para
   * todo mundo que alcanca a tela — inclusive para o VENDEDOR, que a tem no
   * menu. Ele clicava, preenchia o valor e levava 403.
   *
   * Botao que so existe para dar erro e pior que botao nenhum: ensina que o
   * sistema "nao funciona", e some com a confianca no resto da tela. O que o
   * vendedor faz aqui continua inteiro — acompanhar as indicacoes dele,
   * qualificar, cancelar e copiar o link.
   */
  const { user } = useAuth()
  const podeCreditar = user?.perfil === 'admin'
  const [showLink, setShowLink] = useState(null)
  const [filtro, setFiltro] = useState('todas')
  const [busca, setBusca] = useState('')

  const flash = (m) => { setToast(m); setTimeout(() => setToast(''), 1800) }

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      // So a LISTA. Nesta tela o `/referrals/stats` servia unicamente ao cartao
      // "Quem mais indica", retirado a pedido do dono em 02/10/2026 — placar,
      // recompensas e contagens ja saiam da lista. A ROTA continua de pe: quem
      // a chama agora e o Dashboard.
      const l = await api.get('/referrals')
      setItems(l.data.data || [])
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Erro')
    } finally { setLoading(false) }
  }, [])

  useEffect(() => { load() }, [load])

  // Placar e lista saem da MESMA fonte (a lista carregada). O `/stats` conta
  // so os ultimos meses: usado para o placar, ele dizia "3 indicacoes" com
  // quatro cartoes na tela logo abaixo.
  const contagens = useMemo(() => {
    const c = { todas: items.length, pendente: 0, qualificado: 0, convertido: 0, cancelado: 0 }
    for (const it of items) if (c[it.status] != null) c[it.status] += 1
    return c
  }, [items])

  const premios = useMemo(() => {
    let total = 0, pago = 0
    for (const it of items) {
      const v = Number(it.recompensa_valor ?? 0)
      total += v
      if (Number(it.recompensa_aplicada) === 1) pago += v
    }
    return { total, pago }
  }, [items])

  const conversaoPct = contagens.todas > 0
    ? Math.round((contagens.convertido / contagens.todas) * 1000) / 10
    : 0

  const visiveis = useMemo(() => {
    const termo = removeAccents(busca.trim().toLowerCase())
    return items.filter((it) => {
      if (filtro !== 'todas' && it.status !== filtro) return false
      if (!termo) return true
      const alvo = removeAccents([it.indicador_nome, it.indicado_nome, it.codigo_usado].join(' ').toLowerCase())
      return alvo.includes(termo)
    })
  }, [items, filtro, busca])

  async function applyCredit() {
    if (!editing) return
    setBusy(true)
    try {
      await api.post(`/referrals/${editing.id}/credit`, editForm)
      setEditing(null)
      flash('Recompensa creditada')
      await load()
    } catch (err) {
      setError(err.response?.data?.message || 'Erro')
    } finally { setBusy(false) }
  }

  async function changeStatus(item, status) {
    try {
      await api.put(`/referrals/${item.id}`, { status })
      flash('Status atualizado')
      await load()
    } catch (err) { setError(err.response?.data?.message || 'Erro') }
  }

  async function copyLink(clientId) {
    try {
      const r = await api.get(`/referrals/code/${clientId}`)
      const link = r.data.data.link
      if (link) {
        await navigator.clipboard.writeText(link)
        setShowLink({ link, code: r.data.data.referral_code, nome: r.data.data.nome })
        flash('Link copiado')
      } else {
        setError('Cliente sem código de indicação.')
      }
    } catch (err) { setError(err.response?.data?.message || 'Erro') }
  }

  return (
    <div>
      <PageHeader
        title="Programa de Indicação"
        subtitle="Indique e ganhe: clientes ganham crédito ao trazer novos clientes"
        icon="🤝"
        color="green"
      />

      {error && (
        <div style={{ ...card, borderColor: '#FF3B30', background: 'rgba(255,59,48,0.06)', marginBottom: 16, padding: 12 }}>
          <div style={{ color: '#FF3B30', fontWeight: 600 }}>⚠️ {error}</div>
        </div>
      )}

      {/* Dois numeros que NAO sao filtro ficam fora da faixa de contagem: a
          faixa inteira se clica, e cartao clicavel ao lado de cartao inerte
          ensina que ali nao se clica. */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12, marginBottom: 14 }}>
        <div style={{ ...card, display: 'flex', alignItems: 'center', gap: 13 }}>
          <span style={{
            width: 42, height: 42, borderRadius: 12, flexShrink: 0,
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            background: 'rgba(88,86,214,0.14)', fontSize: 20,
          }}>📈</span>
          <div>
            <div style={{ fontSize: 22, fontWeight: 700, color: '#5856D6', lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>{conversaoPct}%</div>
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 2 }}>
              {fmtNum(contagens.convertido)} de {fmtNum(contagens.todas)} indicações viraram cliente
            </div>
          </div>
        </div>
        <div style={{ ...card, display: 'flex', alignItems: 'center', gap: 13 }}>
          <span style={{
            width: 42, height: 42, borderRadius: 12, flexShrink: 0,
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            background: 'rgba(52,199,89,0.14)', fontSize: 20,
          }}>💳</span>
          <div>
            <div style={{ fontSize: 22, fontWeight: 700, color: '#34C759', lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>{fmtBRL(premios.total)}</div>
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)', marginTop: 2 }}>
              em recompensas · {fmtBRL(premios.pago)} já creditado
            </div>
          </div>
        </div>
      </div>

      {/* Contagem por status: cada cartao FILTRA a lista. */}
      <StatusFilterCards
        filters={FILTROS}
        active={filtro}
        counts={contagens}
        onChange={(k) => setFiltro(k)}
      />

      {items.length > 6 && (
        <div className="ios-search">
          <span className="ios-search-icon">🔍</span>
          <input
            type="text"
            placeholder="Buscar por indicador, indicado ou código..."
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        </div>
      )}

      {loading ? (
        <div style={{ ...card, textAlign: 'center', padding: 40 }}>
          <div className="ios-spinner" style={{ margin: '0 auto 12px' }} />
        </div>
      ) : items.length === 0 ? (
        <div style={{ ...card, textAlign: 'center', padding: '40px 20px' }}>
          <div style={{ fontSize: 42, marginBottom: 8 }}>🤝</div>
          <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>Nenhuma indicação ainda</div>
          <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
            Cada cliente tem um link de indicação próprio. Envie o dele: toda indicação que chegar por esse link aparece aqui.
          </div>
        </div>
      ) : visiveis.length === 0 ? (
        // Lista vazia por FILTRO e outra coisa de lista vazia por falta de
        // dado: aqui a saida e tirar o filtro, e o botao diz isso.
        <div style={{ ...card, textAlign: 'center', padding: '32px 20px' }}>
          <div style={{ fontSize: 36, marginBottom: 8 }}>🔎</div>
          <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>Nada com esse recorte</div>
          <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', marginBottom: 14 }}>
            Há {fmtNum(items.length)} indicaç{items.length === 1 ? 'ão' : 'ões'} no total.
          </div>
          <button className="ios-btn ios-btn-secondary"
            onClick={() => { setFiltro('todas'); setBusca('') }}>
            Mostrar todas
          </button>
        </div>
      ) : (
        // CARTOES LADO A LADO, e nao faixas de ponta a ponta (pedido do dono em
        // 02/10: "assim ta ruim... transforma em card, e os botoes tem que ficar
        // centralizado ao texto das informacoes do card"). Numa faixa de 1.200px
        // o conteudo ocupava o terco da esquerda e o botao centralizado caia no
        // meio do branco, longe do texto que ele serve. Num cartao de ~340px o
        // centro do cartao E o centro do texto.
        <div>
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: 0.5, margin: '4px 0 10px', paddingLeft: 2 }}>
            🤝 {filtro === 'todas' ? 'Indicações' : FILTROS.find(f => f.key === filtro)?.label} ({fmtNum(visiveis.length)})
          </div>
          {/* O CARTÃO PADRÃO do sistema, o mesmo de Ordens de Serviço e de
              Clientes (pedido do dono em 09/10/2026, logo depois de Clientes):
              borda esquerda na cor do estado, nome + selo na primeira linha,
              atributos curtos como CHIPS, os longos como "Rótulo: valor", e as
              ações no pé em botões PADRÃO (`ios-btn-sm`) centralizados.

              O que saiu daqui: o avatar de 38px (a figura de quem indicou ficou,
              inline e em 18px) e os quatro botões de cor cheia — azul, roxo,
              verde e cinza —, que dividiam a linha em quartos iguais. A divisão
              em quartos existia porque eles eram largos; com o botão padrão os
              quatro cabem numa linha pelo tamanho natural. */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(330px, 1fr))', gap: 12 }}>
          {visiveis.map((it) => {
            const cor = STATUS_COLOR[it.status] ?? '#5AC8FA'
            return (
              <div key={it.id} className="ios-card" style={{
                padding: 14, paddingLeft: 16,
                borderLeft: `4px solid ${cor}`,
                // ALTURA IGUAL para todos os cartões da faixa (`height: 100%`
                // dentro da célula da grade): indicação com recompensa tem um
                // chip a mais que a sem, e sem isto a faixa sai escalonada.
                display: 'flex', flexDirection: 'column', gap: 6, height: '100%',
                boxSizing: 'border-box', overflow: 'hidden',
              }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6, minWidth: 0 }}>
                    {/* A figura de quem INDICOU: prédio para empresa, pessoa
                      * para pessoa física. Era a inicial do nome ("TL" de
                      * TRANSPORTES AURORA LTDA), que não distinguia nada.
                      * Medido em produção: dos indicadores, 7 são CNPJ e 6 são
                      * CPF — um prédio fixo erraria quase metade. */}
                    <span style={{ flexShrink: 0, color: cor, display: 'inline-flex' }}>
                      <IconeDoCliente
                        cliente={{ nome: it.indicador_nome, cpf_cnpj: it.indicador_cpf_cnpj }}
                        tamanho={18}
                      />
                    </span>
                    <span
                      style={{
                        fontWeight: 700, fontSize: 15, cursor: 'pointer', minWidth: 0,
                        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                      }}
                      title={it.indicador_nome ?? 'Clique para copiar'}
                      onClick={() => copyToClipboard(it.indicador_nome, setToast)}
                    >{it.indicador_nome ?? '—'}</span>
                    {/* `flexShrink: 0`: "QUALIFICADO" é o selo mais longo e,
                        apertado, quebrava dentro da própria pílula. Quem
                        encolhe é o nome, que corta com reticências. */}
                    <span style={{ flexShrink: 0, display: 'inline-flex' }}><Pill status={it.status} /></span>
                  </div>

                  {/* Atributos curtos como CHIPS: estágio do indicado no funil,
                      código usado e recompensa. Quebram linha em vez de serem
                      cortados — esconder o valor da recompensa para manter o
                      cartão bonito seria esconder dinheiro. */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6, minWidth: 0 }}>
                    {it.lead_estagio && (
                      <Chip cor={ESTAGIO_COR[it.lead_estagio] ?? 'blue'} icone="📊" titulo="Estágio do indicado no funil de vendas">
                        {it.lead_estagio}
                      </Chip>
                    )}
                    {it.codigo_usado && (
                      <Chip cor="gray" icone="🏷️" titulo="Código usado · clique para copiar"
                        onClick={() => copyToClipboard(it.codigo_usado, setToast)}>
                        {it.codigo_usado}
                      </Chip>
                    )}
                    {Number(it.recompensa_valor) > 0 && (
                      <Chip cor="green" icone="💳">
                        {fmtBRL(it.recompensa_valor)}{Number(it.recompensa_aplicada) === 1 ? ' · creditada' : ' · a creditar'}
                      </Chip>
                    )}
                  </div>

                  {/* As três linhas de texto — e sempre as três, com "—" quando
                      não há valor. "Convertida" só existe quando deu certo, mas
                      a linha fica: ela é o que diz, de relance, que ESTA ainda
                      não virou cliente. */}
                  <LinhaDoCartao rotulo="Indicado" valor={it.indicado_nome} />
                  <LinhaDoCartao rotulo="Indicada em" valor={fmtDate(it.data_indicacao)} />
                  <LinhaDoCartao rotulo="Convertida" valor={it.data_conversao ? fmtDate(it.data_conversao) : ''} />
                </div>

                {/* `marginTop: auto` cola as ações no PÉ do cartão.

                    `flexBasis: auto` e `alignItems: center` desfazem, AQUI, a
                    regra geral de `.acoes-cartao` (`flex-basis: 100%`), que foi
                    escrita para cartão em LINHA. Neste cartão o eixo principal é
                    a COLUNA, então `flex-basis` virou ALTURA: no cartão mais
                    curto a linha de ações esticava até o pé e os botões cresciam
                    junto — "Creditar" com o dobro da altura do "Link" do cartão
                    vizinho (02/10/2026). */}
                <div className="acoes-cartao" style={{
                  display: 'flex', gap: 5, flexShrink: 0,
                  marginTop: 'auto', flexBasis: 'auto', justifyContent: 'center', alignItems: 'center',
                }}>
                  {it.indicador_client_id ? (
                    <button className="ios-btn ios-btn-secondary ios-btn-sm"
                      title={`Copiar o link de indicação de ${it.indicador_nome ?? 'cliente'}`}
                      onClick={() => copyLink(it.indicador_client_id)}>Link</button>
                  ) : null}
                  {it.status === 'pendente' && (
                    <button className="ios-btn ios-btn-secondary ios-btn-sm"
                      title="Marcar como qualificada: o indicado tem perfil e está em negociação"
                      onClick={() => changeStatus(it, 'qualificado')}>Qualificar</button>
                  )}
                  {podeCreditar && it.status !== 'convertido' && (
                    <button className="ios-btn ios-btn-secondary ios-btn-sm"
                      title="Creditar a recompensa e dar a indicação por convertida"
                      onClick={() => { setEditing(it); setEditForm({ valor: 50, observacao: '' }) }}>Creditar</button>
                  )}
                  {/* Cancelar em vermelho e na ponta, como o Excluir de
                      Clientes: é a ação que encerra a indicação, e a distância
                      das outras é o que reduz o clique errado. */}
                  {it.status !== 'convertido' && it.status !== 'cancelado' && (
                    <button className="ios-btn ios-btn-secondary ios-btn-sm"
                      style={{ color: 'var(--color-red)' }}
                      title="Cancelar a indicação"
                      onClick={() => changeStatus(it, 'cancelado')}>Cancelar</button>
                  )}
                  {it.status === 'cancelado' && (
                    <button className="ios-btn ios-btn-secondary ios-btn-sm"
                      title="Voltar para pendente"
                      onClick={() => changeStatus(it, 'pendente')}>Reabrir</button>
                  )}
                </div>
              </div>
            )
          })}
          </div>
        </div>
      )}

      {/* Modal creditar */}
      {editing && (
        <div className="ios-modal-overlay" onClick={() => setEditing(null)}>
          <div className="ios-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 460 }}>
            <div className="ios-modal-header">
              <button className="ios-btn ios-btn-plain" onClick={() => setEditing(null)}>Cancelar</button>
              <h2>Creditar Recompensa</h2>
              <button className="ios-btn ios-btn-plain" style={{ fontWeight: 700 }} onClick={applyCredit} disabled={busy}>
                {busy ? '...' : 'Aplicar'}
              </button>
            </div>
            <div className="ios-modal-body">
              <div style={{
                display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16,
                padding: '10px 12px', borderRadius: 10, background: 'var(--color-surface-secondary)',
              }}>
                <span style={{ fontSize: 18 }}>🤝</span>
                <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
                  <strong style={{ color: 'var(--color-text-primary)' }}>{editing.indicador_nome}</strong> indicou{' '}
                  <strong style={{ color: 'var(--color-text-primary)' }}>{editing.indicado_nome ?? '—'}</strong>
                </div>
              </div>

              <Secao icone="💳" titulo="Recompensa">
                <div className="ios-form-row">
                  <label>Valor (R$)</label>
                  <input type="number" step="0.01" value={editForm.valor}
                    onChange={(e) => setEditForm({ ...editForm, valor: e.target.value })} />
                </div>
                <div className="ios-form-row">
                  <label>Como será creditada</label>
                  <textarea rows={3} value={editForm.observacao}
                    onChange={(e) => setEditForm({ ...editForm, observacao: e.target.value })}
                    placeholder="Ex: desconto de R$ 50,00 na próxima fatura" />
                </div>
              </Secao>

              {/* A explicacao fica no FIM: ela se le uma vez, o formulario se
                  preenche sempre. */}
              <div style={{
                fontSize: 12, color: 'var(--color-text-secondary)', lineHeight: 1.6,
                padding: '10px 12px', borderRadius: 10, background: 'rgba(255,149,0,0.10)',
              }}>
                ⚠️ A indicação passa para <strong>convertida</strong>. O valor <strong>não entra sozinho na fatura</strong> —
                anote acima como o crédito será dado, para o financeiro aplicar.
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal link copiado */}
      {showLink && (
        <div className="ios-modal-overlay" onClick={() => setShowLink(null)}>
          <div className="ios-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 480 }}>
            <div className="ios-modal-header">
              <span />
              <h2>Link de Indicação</h2>
              <button className="ios-btn ios-btn-plain" onClick={() => setShowLink(null)}>Fechar</button>
            </div>
            <div className="ios-modal-body">
              <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', marginBottom: 12 }}>
                Link {showLink.nome ? <>de <strong style={{ color: 'var(--color-text-primary)' }}>{showLink.nome}</strong></> : null} para compartilhar
                por WhatsApp, e-mail ou redes sociais:
              </div>
              <div
                onClick={() => copyToClipboard(showLink.link, setToast)}
                title="Clique para copiar"
                style={{
                  padding: 14, background: 'var(--color-surface-secondary, #f5f5f7)', borderRadius: 10,
                  fontFamily: 'monospace', fontSize: 13, wordBreak: 'break-all', cursor: 'pointer',
                  border: '1px solid var(--color-separator)',
                }}>
                {showLink.link}
              </div>
              <div style={{ marginTop: 8, fontSize: 12, color: '#34C759' }}>✓ Já copiado para a área de transferência</div>

              <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
                <a
                  className="ios-btn ios-btn-primary"
                  href={`https://wa.me/?text=${encodeURIComponent(`Indique e ganhe: cadastre-se por este link ${showLink.link}`)}`}
                  target="_blank" rel="noreferrer"
                  style={{ textDecoration: 'none', color: '#fff', flex: 1, minWidth: 180 }}
                >💬 Enviar por WhatsApp</a>
                <button className="ios-btn ios-btn-secondary" style={{ flex: 1, minWidth: 140 }}
                  onClick={() => copyToClipboard(showLink.link, setToast)}>🔗 Copiar de novo</button>
              </div>

              <div style={{ marginTop: 16, padding: 12, background: 'rgba(0,122,255,0.08)', borderRadius: 8, fontSize: 12, color: 'var(--color-text)' }}>
                Código: <strong style={{ fontFamily: 'monospace' }}>{showLink.code}</strong>
              </div>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div style={{ position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)', background: 'rgba(0,0,0,0.85)', color: '#fff', padding: '10px 18px', borderRadius: 999, fontSize: 13, fontWeight: 500, zIndex: 9999 }}>
          {toast}
        </div>
      )}
    </div>
  )
}
