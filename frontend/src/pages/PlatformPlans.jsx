import { useState } from 'react'
import useCrud from '../hooks/useCrud'
import { removeAccents, copyToClipboard, MOTIVO_OPTIONS } from '../utils/formatting'
import { getStatusBadge, Toast } from '../utils/ui'
import { erroAoSalvar } from '../utils/erroDeValidacao'
import PageHeader from '../components/PageHeader'
import PlacasDoPlano from '../components/PlacasDoPlano'
import FichaDoPlano from '../components/FichaDoPlano'
import IconeDoVeiculo from '../components/IconeDoVeiculo'
import { IconePlanoDaPlataforma } from '../components/IconesDeCampo'

const up = (v) => removeAccents(v || '').toUpperCase()

/**
 * O formulario desta tela e escrito a mao, entao o rotulo nao sai de
 * `formFields` como no `CrudPage` — precisa do mapa. Sao os campos EDITAVEIS:
 * `valor_por_veiculo` fica de fora porque e calculado e somente leitura, e o
 * servidor nunca o recusa.
 */
const ROTULO_DO_CAMPO = {
  plataforma: 'Plataforma',
  nome: 'Nome do Plano',
  max_veiculos: 'Max Veículos',
  valor: 'Valor Mensal (R$)',
  status: 'Status',
}

const CHIP_PP = {
  blue:   { cor: 'var(--color-blue)',           fundo: 'rgba(0,122,255,0.10)' },
  purple: { cor: 'var(--color-purple)',         fundo: 'rgba(175,82,222,0.12)' },
  green:  { cor: 'var(--color-green)',          fundo: 'rgba(52,199,89,0.14)' },
  gray:   { cor: 'var(--color-text-secondary)', fundo: 'var(--color-surface-tertiary)' },
}

/** Chip colorido por TIPO de informação (padrão do painel). */
function ChipPP({ cor = 'blue', icone, children }) {
  const c = CHIP_PP[cor] ?? CHIP_PP.blue
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 5,
      padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600,
      color: c.cor, background: c.fundo, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums',
    }}>{icone && <span>{icone}</span>}{children}</span>
  )
}

export default function PlatformPlans() {
  const crud = useCrud('/admin/platform-plans')
  const [showModal, setShowModal] = useState(false)
  const [editing, setEditing] = useState(null)
  const [formData, setFormData] = useState({})
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [filterPlat, setFilterPlat] = useState('')
  const [toastMsg, setToastMsg] = useState('')
  // O plano cujo quadro de placas esta aberto (null = fechado).
  const [placasDe, setPlacasDe] = useState(null)
  // O plano cuja FICHA esta aberta (null = fechada). Separado do de cima
  // porque os dois quadros se abrem um do outro: a ficha leva as placas.
  const [fichaDe, setFichaDe] = useState(null)
  // Action modal
  const [showActionModal, setShowActionModal] = useState(false)
  const [actionType, setActionType] = useState('')
  const [actionItem, setActionItem] = useState(null)
  const [actionSaving, setActionSaving] = useState(false)
  const [motivoTipo, setMotivoTipo] = useState('')
  const [motivoDetalhe, setMotivoDetalhe] = useState('')

  const copy = (text) => copyToClipboard(text, setToastMsg)

  function openCreate() {
    setEditing(null)
    setFormData({ plataforma: 'trackmax' })
    setFormError('')
    setShowModal(true)
  }

  function openEdit(item) {
    setEditing(item)
    setFormData({ ...item })
    setFormError('')
    setShowModal(true)
  }

  async function handleSave(e) {
    if (e) e.preventDefault()
    setSaving(true)
    setFormError('')

    try {
      const result = editing
        ? await crud.update(editing.id, formData)
        : await crud.create(formData)

      if (result.success) {
        setShowModal(false)
      } else {
        setFormError(result.message || 'Erro ao salvar')
      }
    } catch (err) {
      setFormError(erroAoSalvar(err, ROTULO_DO_CAMPO))
    } finally {
      setSaving(false)
    }
  }

  function openAction(type, item) {
    setActionType(type)
    setActionItem(item)
    setMotivoTipo('')
    setMotivoDetalhe('')
    setShowActionModal(true)
  }

  async function handleAction() {
    if ((actionType === 'inactivate' || actionType === 'delete') && !motivoTipo) return
    setActionSaving(true)
    try {
      // O motivo VAI junto — ate 19/08/2026 era exigido e descartado.
      const motivo = { motivo_tipo: motivoTipo, motivo_detalhe: motivoDetalhe || null }
      if (actionType === 'inactivate') {
        await crud.update(actionItem.id, { status: actionItem._novoStatus || 'inativo', ...motivo })
      } else if (actionType === 'reactivate') {
        await crud.update(actionItem.id, { status: 'ativo', ...motivo })
      } else if (actionType === 'delete') {
        await crud.remove(actionItem.id, motivo)
      }
      setShowActionModal(false)
      setShowModal(false)
    } catch (err) {
      alert(err.response?.data?.message || 'Erro ao executar ação')
    } finally {
      setActionSaving(false)
    }
  }

  function handleField(key, value) {
    setFormData(prev => {
      const next = { ...prev, [key]: value }
      if ((key === 'valor' || key === 'max_veiculos') && next.max_veiculos > 0 && next.valor > 0) {
        next.valor_por_veiculo = (parseFloat(next.valor) / parseInt(next.max_veiculos)).toFixed(2)
      }
      return next
    })
  }

  const trackmax = (crud.items || []).filter(i => filterPlat ? i.plataforma === filterPlat : true)
    .filter(i => i.plataforma === 'trackmax')
  const traccar = (crud.items || []).filter(i => filterPlat ? i.plataforma === filterPlat : true)
    .filter(i => i.plataforma === 'traccar')

  /** Um plano por CARTÃO, agrupados pela plataforma a que pertencem. */
  function renderTable(title, items, color) {
    if (filterPlat && items.length === 0) return null
    return (
      <div style={{ marginBottom: 24 }}>
        <div className="ios-list-header" style={{ padding: '4px 2px 8px', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ width: 10, height: 10, borderRadius: '50%', background: color, flexShrink: 0 }} />
          <span style={{ color }}>{title}</span>
          <span style={{
            display: 'inline-flex', alignItems: 'center', padding: '2px 9px', borderRadius: 999,
            fontSize: 11, fontWeight: 700, textTransform: 'none', letterSpacing: 0,
            color: 'var(--color-text-secondary)', background: 'var(--color-surface-tertiary)',
          }}>{items.length} plano(s)</span>
        </div>

        {items.length === 0 ? (
          <div className="ios-card" style={{ textAlign: 'center', padding: '24px 16px' }}>
            <div style={{ fontSize: 38, marginBottom: 8, lineHeight: 1 }}>📦</div>
            <div style={{ fontSize: 14, color: 'var(--color-text-secondary)' }}>Nenhum plano para esta plataforma.</div>
          </div>
        ) : (
          /* Era tabela de SETE colunas com `nowrap`: Status e Ações ficavam
             fora do alcance, sem barra e sem seta — a mesma correção de
             Clientes e Empresas. E "Empresas" (quantas usam o plano) é o que
             diz se dá para mexer no preço: era a quinta coluna.
             Os cartões LADO A LADO desde 07/10/2026 (mesmo pedido de Empresas):
             um plano é um nome e cinco pílulas curtas, e em faixa de largura
             cheia a tabela de preços virava uma pilha de linhas quase vazias —
             de novo com cara de planilha. A pergunta desta tela é "qual plano
             vale mais", que só se responde comparando um ao lado do outro. */
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(340px, 100%), 1fr))', gap: 12 }}>
            {items.map(item => (
              /* `height: 100%` + coluna: os cartões da mesma faixa terminam na
                 mesma linha e as ações descem para o pé (`marginTop: auto`). */
              <div key={item.id} className="ios-card" style={{
                padding: 14, paddingLeft: 16,
                display: 'flex', flexDirection: 'column', height: '100%',
                boxSizing: 'border-box', overflow: 'hidden',
                borderLeft: `4px solid ${item.status === 'ativo' ? color : 'var(--color-text-tertiary)'}`,
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                  <span
                    style={{ fontWeight: 700, fontSize: 15, cursor: 'pointer', minWidth: 0, overflowWrap: 'anywhere' }}
                    title="Clique para copiar"
                    onClick={() => copy(item.nome)}
                  >{item.nome}</span>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', marginBottom: 10 }}>
                  {/* O status mora SO na linha de atributos, sem a classe
                      `badge-no-titulo`/`badge-nos-atributos`: essas duas
                      trocam de lugar por MEDIA QUERY, que mede a JANELA — e
                      na grade quem ficou estreito foi o CARTAO. Com a janela
                      larga o badge voltava para o titulo e, num nome que
                      quebra em duas linhas, caia sozinho numa terceira. */}
                  <span>{getStatusBadge(item.status)}</span>
                  <ChipPP cor="blue" icone="🚗">até {parseInt(item.max_veiculos).toLocaleString('pt-BR')} veículos</ChipPP>
                  <ChipPP cor="green" icone="💰">R$ {parseFloat(item.valor).toFixed(2)}/mês</ChipPP>
                  <ChipPP cor="gray" icone="➗">R$ {parseFloat(item.valor_por_veiculo).toFixed(2)} por veículo</ChipPP>
                  {/* Quantas empresas usam este plano é o que diz se dá para
                      mexer no preço sem avisar ninguém. */}
                  <ChipPP cor={Number(item.tenants_count) > 0 ? 'purple' : 'gray'} icone="🏢">
                    {item.tenants_count || 0} empresa(s)
                  </ChipPP>
                </div>

                {/* `flexBasis: auto` desfaz o `flex-basis: 100%` da classe: na
                    coluna ele valeria como ALTURA e esticaria os botões até o
                    pé. `marginTop: auto` é o que cola as ações embaixo. */}
                <div className="acoes-cartao" style={{
                  display: 'flex', gap: 5, flexShrink: 0,
                  marginTop: 'auto', flexBasis: 'auto',
                  alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', paddingTop: 2,
                }}>
                  {/* O botao azul abre a FICHA do plano, e e a unica porta
                      dele: o cartao mostra cinco pilulas, e metade do que o
                      plano guarda (`min_veiculos`, `valor_minimo`, `setup`,
                      `sob_consulta`, `referencia`) nao aparecia em lugar
                      nenhum — ver tudo exigia abrir a tela que ESCREVE a
                      tabela de precos.

                      O LAPIS saiu do cartao em 09/10/2026, a pedido do dono:
                      editar mora dentro da ficha (`aoEditar`), que e onde se
                      ve o que esta sendo mudado. Cartao que oferece "escrever"
                      antes de "ler" convida a salvar por cima de um campo que
                      a pessoa nem sabia que existia.

                      O ICONE durou meio dia: no botao PADRAO, de 09/10/2026,
                      cabe a palavra, e "Ficha" diz o que nem o olho nem a pilha
                      de camadas diziam sozinhos. */}
                  <button
                    className="ios-btn ios-btn-secondary ios-btn-sm"
                    onClick={() => setFichaDe(item)}
                    title="Ver a ficha deste plano (e editar)"
                  >Ficha</button>
                  {/* As placas sao VERDE, e nao azul: com a ficha ocupando o
                      azul (o "ver" do painel inteiro), dois botoes azuis lado a
                      lado se leem como o mesmo botao repetido. Verde + desenho
                      de veiculo e exatamente o par que Clientes usa para "ver
                      os veiculos". O botao so aparece quando ha empresa no
                      plano: num plano que ninguem usa ele abriria um quadro
                      vazio toda vez. */}
                  {Number(item.tenants_count) > 0 && (
                    <button
                      className="ios-btn ios-btn-secondary ios-btn-sm"
                      onClick={() => setPlacasDe(item)}
                      title="Ver as placas que ocupam este plano"
                    >Placas</button>
                  )}
                  <button className="ios-btn ios-btn-secondary ios-btn-sm" style={{ color: 'var(--color-red)' }}
                    onClick={() => openAction('delete', item)} title="Excluir">Excluir</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    )
  }

  return (
    <div>
      <PageHeader
        title="Planos da Plataforma"
        icon="📋"
        color="teal"
        subtitle="O que a plataforma cobra de cada empresa — não é a tabela de preços do cliente final."
        right={
          <button className="ios-btn ios-btn-primary" onClick={openCreate}>
            + Novo Plano
          </button>
        }
      />

      <div style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
        {['', 'trackmax', 'traccar'].map(p => (
          <button
            key={p}
            className={`ios-btn ios-btn-sm ${filterPlat === p ? 'ios-btn-primary' : 'ios-btn-secondary'}`}
            onClick={() => setFilterPlat(p)}
          >
            {p === '' ? 'Todos' : p === 'trackmax' ? 'TrackMax' : 'Traccar'}
          </button>
        ))}
      </div>

      {crud.loading ? (
        <div className="ios-loading"><div className="ios-spinner" /></div>
      ) : (
        <>
          {(!filterPlat || filterPlat === 'trackmax') && renderTable('TrackMax', trackmax, 'var(--color-blue)')}
          {(!filterPlat || filterPlat === 'traccar') && renderTable('Traccar', traccar, 'var(--color-green)')}
        </>
      )}

      {/* ════════════════ ACTION MODAL (Inativar / Reativar / Excluir) ════════════════ */}
      {/* `--acima`: o seletor de Status, la dentro do formulario, abre este
          modal. Sem a camada ele nasce ATRAS do formulario que o abriu. */}
      {showActionModal && (
        <div className="ios-modal-overlay ios-modal-overlay--acima">
          <div className="ios-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 440 }}>
            <div className="ios-modal-header">
              <button className="ios-btn ios-btn-plain" onClick={() => setShowActionModal(false)}>Fechar</button>
              <h2>
                {actionType === 'inactivate' ? `Alterar Status - ${(actionItem?._novoStatus || 'INATIVO').toUpperCase()}`
                  : actionType === 'reactivate' ? 'Reativar Plano'
                  : 'Excluir Plano'}
              </h2>
              <div style={{ width: 44 }} />
            </div>
            <div className="ios-modal-body">
              <div style={{ marginBottom: 16, fontSize: 14, color: 'var(--color-text-secondary)' }}>
                {actionType === 'reactivate' ? (
                  <span>Deseja reativar o plano <strong>"{actionItem?.nome}"</strong>?</span>
                ) : actionType === 'inactivate' ? (
                  <span>Alterar status do plano <strong>"{actionItem?.nome}"</strong> para <strong>{(actionItem?._novoStatus || 'inativo').toUpperCase()}</strong>?</span>
                ) : (
                  <>
                    <span>Excluir permanentemente o plano <strong>"{actionItem?.nome}"</strong>?</span>
                    <br /><span style={{ color: 'var(--color-red)', fontWeight: 600 }}>Esta ação não pode ser desfeita.</span>
                  </>
                )}
              </div>

              {(actionType === 'inactivate' || actionType === 'delete') && (
                <>
                  <div style={{ marginBottom: 12 }}>
                    <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--color-text-secondary)', display: 'block', marginBottom: 8 }}>Motivo *</label>
                    {MOTIVO_OPTIONS.map(opt => (
                      <label key={opt.value} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', cursor: 'pointer', fontSize: 14 }}>
                        <input type="radio" name="motivo_tipo_pp" value={opt.value} checked={motivoTipo === opt.value} onChange={() => setMotivoTipo(opt.value)} />
                        {opt.label}
                      </label>
                    ))}
                  </div>
                  {motivoTipo === 'outros' && (
                    <div style={{ marginBottom: 12 }}>
                      <textarea value={motivoDetalhe} onChange={e => setMotivoDetalhe(up(e.target.value))} placeholder="Descreva o motivo..." rows={3}
                        style={{ width: '100%', borderRadius: 8, border: '1px solid var(--color-separator)', padding: 10, fontSize: 14, resize: 'vertical', textTransform: 'uppercase' }} />
                    </div>
                  )}
                </>
              )}

              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}>
                <button className="ios-btn ios-btn-secondary" onClick={() => setShowActionModal(false)}>Cancelar</button>
                {actionType === 'reactivate' ? (
                  <button className="ios-btn" style={{ background: 'var(--color-green)', color: '#fff' }} onClick={handleAction} disabled={actionSaving}>
                    {actionSaving ? '...' : 'Reativar'}
                  </button>
                ) : actionType === 'delete' ? (
                  <button className="ios-btn ios-btn-destructive" onClick={handleAction} disabled={actionSaving || !motivoTipo}>
                    {actionSaving ? '...' : 'Excluir'}
                  </button>
                ) : (
                  <button className="ios-btn" style={{ background: 'var(--color-orange)', color: '#fff' }} onClick={handleAction} disabled={actionSaving || !motivoTipo}>
                    {actionSaving ? '...' : `Confirmar ${(actionItem?._novoStatus || 'INATIVO').toUpperCase()}`}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ════════════════ EDIT/CREATE MODAL ════════════════ */}
      {showModal && (
        <div className="ios-modal-overlay">
          <div className="ios-modal" onClick={e => e.stopPropagation()}>
            <div className="ios-modal-header">
              <button className="ios-btn ios-btn-plain" onClick={() => setShowModal(false)}>Cancelar</button>
              <h2>{editing ? 'Editar Plano' : 'Novo Plano'}</h2>
              <button className="ios-btn ios-btn-plain" style={{ fontWeight: 600 }} onClick={handleSave} disabled={saving}>
                {saving ? '...' : 'Salvar'}
              </button>
            </div>
            <div className="ios-modal-body">
              {formError && (
                <div style={{
                  padding: '10px 14px', marginBottom: 16,
                  background: 'rgba(255,59,48,0.08)', borderRadius: 8,
                  fontSize: 14, color: 'var(--color-red)',
                }}>
                  {formError}
                </div>
              )}

              {/* Em SECOES: os cinco campos vinham numa lista unica, e o
                  ultimo deles NAO E CAMPO — e o resultado da divisao dos dois
                  anteriores, so leitura. Entre quatro campos iguais, nada
                  dizia qual se preenche e qual o sistema calcula. */}
              <div className="ios-list-header" style={{ padding: '4px 2px 8px', display: 'flex', alignItems: 'center', gap: 7 }}>
                <span style={{ fontSize: 15 }} aria-hidden="true">📋</span>O plano
              </div>
              <div className="ios-list" style={{ background: 'var(--color-surface-secondary)' }}>
                <div className="ios-form-row">
                  <label>Plataforma</label>
                  <select
                    value={formData.plataforma || 'trackmax'}
                    onChange={e => handleField('plataforma', e.target.value)}
                    style={{ flex: 1, padding: '8px 12px', border: 'none', background: 'transparent', fontSize: 15 }}
                  >
                    <option value="trackmax">TrackMax</option>
                    <option value="traccar">Traccar</option>
                  </select>
                </div>
                <div className="ios-form-row">
                  <label>Nome do Plano</label>
                  <input
                    type="text" placeholder="Ex: Plano 100 Placas"
                    value={formData.nome || ''}
                    onChange={e => handleField('nome', up(e.target.value))}
                    required
                    style={{ textTransform: 'uppercase' }}
                  />
                </div>
              </div>

              <div className="ios-list-header" style={{ padding: '16px 2px 8px', display: 'flex', alignItems: 'center', gap: 7 }}>
                <span style={{ fontSize: 15 }} aria-hidden="true">💰</span>Tamanho e preço
              </div>
              <div className="ios-list" style={{ background: 'var(--color-surface-secondary)' }}>
                <div className="ios-form-row">
                  <label>Máximo de veículos</label>
                  <input
                    type="number" placeholder="50"
                    value={formData.max_veiculos || ''}
                    onChange={e => handleField('max_veiculos', e.target.value)}
                    required
                  />
                </div>
                <div className="ios-form-row">
                  <label>Valor mensal (R$)</label>
                  <input
                    type="number" step="0.01" placeholder="100.00"
                    value={formData.valor || ''}
                    onChange={e => handleField('valor', e.target.value)}
                    required
                  />
                </div>
                <div className="ios-form-row">
                  <label>R$ por veículo</label>
                  <input
                    type="text"
                    value={formData.valor_por_veiculo ? `R$ ${parseFloat(formData.valor_por_veiculo).toFixed(2)}` : '—'}
                    readOnly
                    style={{ color: 'var(--color-text-secondary)' }}
                  />
                </div>
                {/* O campo calculado estava no meio dos outros com a mesma
                    cara: so o `readOnly` o distinguia, e `readOnly` nao se ve. */}
                <div style={{
                  padding: '8px 14px 12px', fontSize: 12,
                  color: 'var(--color-text-tertiary)', lineHeight: 1.5,
                }}>
                  🔒 O <strong>R$ por veículo</strong> é calculado: valor mensal ÷ máximo de
                  {' '}veículos. É ele que a empresa compara entre os planos.
                </div>
              </div>

              {/* Status (somente ao editar) */}
              {editing && (
                <>
                  <div className="ios-list-header" style={{ padding: '16px 2px 8px', display: 'flex', alignItems: 'center', gap: 7 }}>
                    <span style={{ fontSize: 15 }} aria-hidden="true">🚦</span>Situação
                  </div>
                  <div className="ios-list" style={{ background: 'var(--color-surface-secondary)' }}>
                    <div className="ios-form-row">
                      <label>Status</label>
                      <select
                        value={formData.status || 'ativo'}
                        onChange={e => {
                          const novoStatus = e.target.value
                          const statusAtual = formData.status || 'ativo'
                          if (novoStatus !== 'ativo' && novoStatus !== statusAtual) {
                            setActionType('inactivate')
                            setActionItem({ ...editing, _novoStatus: novoStatus })
                            setMotivoTipo('')
                            setMotivoDetalhe('')
                            setShowActionModal(true)
                          } else {
                            setFormData(prev => ({ ...prev, status: novoStatus }))
                          }
                        }}
                      >
                        <option value="ativo">ATIVO</option>
                        <option value="inativo">INATIVO</option>
                      </select>
                    </div>
                  </div>

                  {editing.status && editing.status !== 'ativo' && (
                    <div style={{ marginTop: 16 }}>
                      <button
                        className="ios-btn"
                        style={{ width: '100%',
                          background: 'rgba(52,199,89,0.1)', color: 'var(--color-green)',
                          border: '1px solid rgba(52,199,89,0.3)', borderRadius: 10, fontWeight: 600 }}
                        onClick={() => openAction('reactivate', editing)}
                        type="button"
                      >
                        Reativar Plano
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* A ficha sai da frente quando leva a outra tela: deixar as duas
          abertas empilharia dois modais, e o "Fechar" de cima pareceria nao
          ter fechado nada. */}
      {fichaDe && (
        <FichaDoPlano
          key={fichaDe.id}
          plano={fichaDe}
          aoFechar={() => setFichaDe(null)}
          aoEditar={() => { const p = fichaDe; setFichaDe(null); openEdit(p) }}
          aoVerPlacas={() => { const p = fichaDe; setFichaDe(null); setPlacasDe(p) }}
        />
      )}

      {placasDe && <PlacasDoPlano key={placasDe.id} plano={placasDe} aoFechar={() => setPlacasDe(null)} />}

      <Toast message={toastMsg} />
    </div>
  )
}
