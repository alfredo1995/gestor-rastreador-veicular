import { useState, useEffect, useCallback } from 'react'
import api from '../services/api'
import PageHeader from '../components/PageHeader'
import { paraCampoDeData } from '../utils/formatting'

const fmtBRL = (v) => Number(v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const fmtNum = (v) => Number(v ?? 0).toLocaleString('pt-BR')
const todayMonth = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

const STATUS_COLOR = {
  pendente:  '#FF9500',
  parcial:   '#FFCC00',
  pago:      '#34C759',
  cancelado: '#8E8E93',
}

const FORMA_PAGAMENTO = [
  { value: '',              label: '-' },
  { value: 'pix',           label: 'PIX' },
  { value: 'transferencia', label: 'Transferência' },
  { value: 'dinheiro',      label: 'Dinheiro' },
  { value: 'boleto',        label: 'Boleto' },
  { value: 'outros',        label: 'Outros' },
]

const card = { background: 'var(--color-bg-elevated, #fff)', borderRadius: 12, border: '1px solid var(--color-separator)', padding: '18px 20px' }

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

/** Cabeçalho de seção do formulário: ícone + título acima da caixa cinza. */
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

function Pill({ status }) {
  const c = STATUS_COLOR[status] || '#5AC8FA'
  return (
    <span style={{
      display: 'inline-block', padding: '3px 10px', borderRadius: 999,
      background: `${c}1A`, color: c, fontSize: 11, fontWeight: 700,
      textTransform: 'uppercase', letterSpacing: 0.4,
    }}>{status || '-'}</span>
  )
}

function KpiBox({ label, value, color }) {
  return (
    <div style={{ ...card, textAlign: 'center', padding: '14px 18px' }}>
      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: 0.5 }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 700, color: color || 'var(--color-text)', marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>{value}</div>
    </div>
  )
}

/**
 * Botão de anexo (comprovante / nota fiscal).
 *
 * Anexado fica VERDE e abre; faltando fica tracejado e convida a anexar. Na
 * tabela antiga a coluna dizia só "Ver" ou "+ anexar", e no celular estava
 * fora da tela — justamente a prova de que o pagamento saiu.
 */
function Anexo({ icone, rotulo, temArquivo, ocupado, onAbrir, onAnexar }) {
  if (temArquivo) {
    return (
      <button className="ios-btn ios-btn-sm" onClick={onAbrir} disabled={ocupado}
        style={{ background: 'rgba(52,199,89,0.14)', color: 'var(--color-green)', border: 'none', fontWeight: 600 }}>
        {ocupado ? '...' : `${icone} ${rotulo} ✓`}
      </button>
    )
  }
  return (
    <button className="ios-btn ios-btn-sm" onClick={onAnexar} disabled={ocupado}
      style={{ background: 'transparent', border: '1px dashed var(--color-separator)', color: 'var(--color-text-secondary)', fontWeight: 600 }}>
      {ocupado ? '...' : `${icone} anexar ${rotulo}`}
    </button>
  )
}

/**
 * Como cada tipo se apresenta — mapa, e não ternário.
 *
 * Até 27/08/2026 eram dois tipos e a tela decidia com
 * `tipo === 'vendedor' ? ... : ...`. Com quatro, indicador e ponto cairiam no
 * ramo do ELSE e a página se anunciaria como "Fechamento mensal de tecnicos",
 * com o ícone e a cor de técnico. O número seria o certo e o rótulo, não.
 *
 * A explicação de cada um está aqui porque quem abre esta tela precisa saber
 * de onde vem o valor antes de mandar pagar.
 */
const APRESENTACAO = {
  vendedor: {
    plural: 'vendedores', icone: 'FV', cor: 'pink',
    origem: 'Comissões geradas no período — desde 27/08 elas nascem na ATIVAÇÃO da placa, e não no cadastro do cliente.',
  },
  tecnico: {
    plural: 'técnicos', icone: 'FT', cor: 'orange',
    origem: 'Soma do valor das ordens concluídas por cada técnico no período.',
  },
  indicador: {
    plural: 'indicadores', icone: 'FI', cor: 'green',
    origem: 'Duas fontes, pela data da conversão: recompensas creditadas a CLIENTES que indicaram (tela Indicações) e a recompensa combinada com PARCEIROS de Equipe › Indicadores, por lead indicado que virou ganho. Quitar pode ser em dinheiro ou como desconto na fatura — registre em forma de pagamento.',
  },
  ponto: {
    plural: 'pontos de instalação', icone: 'FP', cor: 'teal',
    origem: 'Quantidade de instalações concluídas no ponto × o valor por instalação do cadastro dele. Só entram serviços que exigem montar equipamento; atendimento na casa do cliente não conta.',
  },
}

// De onde a pessoa veio, em palavras. Indicador tem duas origens e os ids
// colidem: "clients 3" e "indicadores 3" são pessoas diferentes.
const NOME_DA_ORIGEM = {
  clients: 'Cliente',
  indicadores: 'Parceiro',
  sellers: 'Vendedor',
  installers: 'Instalador',
  users: 'Usuário',
  installation_points: 'Ponto de instalação',
}

export default function Fechamentos({ tipo, title, pageColor }) {
  const apresentacao = APRESENTACAO[tipo] ?? APRESENTACAO.tecnico
  const [periodo, setPeriodo] = useState(todayMonth)
  const [items, setItems] = useState([])
  const [meta, setMeta] = useState({ counts: {}, total: 0, pago: 0, pendente: 0 })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [generating, setGenerating] = useState(false)
  const [editing, setEditing] = useState(null)
  const [editForm, setEditForm] = useState({})
  const [saving, setSaving] = useState(false)
  const [uploadingKind, setUploadingKind] = useState(null)
  // Quitar e acao de DINHEIRO, e ate 09/10/2026 saia em um clique, sem
  // confirmacao e sem perguntar a forma de pagamento (a forma so entrava
  // depois, pelo Editar). Nao ha desfazer visivel: a comissao do periodo e
  // marcada como paga no mesmo PUT. Agora o clique abre esta confirmacao, que
  // mostra de quem e, de que mes e quanto — e pergunta por onde o dinheiro
  // saiu, que e o que faz o comprovante conferir depois.
  const [aPagar, setAPagar] = useState(null)
  const [formaDoPagamento, setFormaDoPagamento] = useState('pix')
  const [pagando, setPagando] = useState(false)
  // O que o "Gerar / Atualizar" encontrou DEPOIS de um fechamento ja quitado.
  // Antes isto entrava por cima do valor pago, calado; ver `payouts.routes.ts`.
  const [aposQuitacao, setAposQuitacao] = useState([])
  // `fileRef` saiu: o upload cria o <input type="file"> na hora (ver abaixo),
  // entao a referencia nunca era usada.
  const [toast, setToast] = useState('')

  const fetchList = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await api.get('/payouts', { params: { tipo, periodo } })
      setItems(res.data.data || [])
      setMeta(res.data.meta || { counts: {}, total: 0, pago: 0, pendente: 0 })
    } catch (err) {
      setError(err.response?.data?.message || 'Erro ao carregar fechamentos')
    } finally {
      setLoading(false)
    }
  }, [tipo, periodo])

  useEffect(() => { fetchList() }, [fetchList])

  async function handleGenerate() {
    setGenerating(true)
    try {
      const res = await api.post('/payouts/generate', { tipo, periodo })
      const r = res.data.data || {}
      setAposQuitacao(r.apos_quitacao || [])
      setToast(`Gerado: ${r.created} novos, ${r.updated} atualizados`)
      setTimeout(() => setToast(''), 2500)
      await fetchList()
    } catch (err) {
      setError(err.response?.data?.message || 'Erro ao gerar')
    } finally {
      setGenerating(false)
    }
  }

  function openEdit(item) {
    setEditing(item)
    setEditForm({
      valor_total: item.valor_total,
      valor_pago: item.valor_pago,
      status: item.status,
      forma_pagamento: item.forma_pagamento || '',
      ciclo: item.ciclo || 'mensal',
      observacao: item.observacao || '',
      data_pagamento: item.data_pagamento ? String(item.data_pagamento).slice(0, 10) : '',
    })
  }

  async function handleSave() {
    if (!editing) return
    setSaving(true)
    try {
      await api.put(`/payouts/${editing.id}`, editForm)
      setEditing(null)
      await fetchList()
      setToast('Atualizado')
      setTimeout(() => setToast(''), 1800)
    } catch (err) {
      setError(err.response?.data?.message || 'Erro ao salvar')
    } finally {
      setSaving(false)
    }
  }

  function pedirConfirmacaoDePagamento(item) {
    setFormaDoPagamento(item.forma_pagamento || 'pix')
    setAPagar(item)
  }

  async function confirmarPagamento() {
    const item = aPagar
    if (!item) return
    setPagando(true)
    try {
      await api.put(`/payouts/${item.id}`, {
        valor_pago: item.valor_total,
        status: 'pago',
        forma_pagamento: formaDoPagamento,
        data_pagamento: new Date().toISOString().slice(0, 10),
      })
      setAPagar(null)
      await fetchList()
      setToast('Marcado como pago')
      setTimeout(() => setToast(''), 1800)
    } catch (err) {
      setError(err.response?.data?.message || 'Erro')
    } finally {
      setPagando(false)
    }
  }

  async function handleUpload(item, kind, file) {
    if (!file) return
    setUploadingKind(`${item.id}:${kind}`)
    try {
      const fd = new FormData()
      fd.append('file', file)
      const url = `/payouts/${item.id}/upload-${kind}`
      await api.post(url, fd, { headers: { 'Content-Type': 'multipart/form-data' } })
      await fetchList()
      setToast(kind === 'comprovante' ? 'Comprovante anexado' : 'NF anexada')
      setTimeout(() => setToast(''), 1800)
    } catch (err) {
      setError(err.response?.data?.message || 'Erro no upload')
    } finally {
      setUploadingKind(null)
    }
  }

  /**
   * Baixa o anexo pela API autenticada.
   *
   * Antes o link apontava direto para /uploads/payouts/..., servido pelo nginx
   * sem autenticacao nenhuma — comprovante de pagamento e nota fiscal ficavam
   * abertos para quem tivesse a URL. Esse caminho foi fechado no servidor, e o
   * download passa pela API, que confere a qual empresa o fechamento pertence.
   *
   * Como a rota exige o token, nao da para usar um <a href>: o navegador nao
   * envia o cabecalho. Buscamos o arquivo pelo cliente HTTP (que injeta o
   * token) e disparamos o download a partir do blob.
   */
  async function baixarAnexo(item, kind) {
    const chave = `${item.id}:${kind}:download`
    setUploadingKind(chave)
    try {
      const { data } = await api.get(`/payouts/${item.id}/${kind}`, { responseType: 'blob' })
      const url = URL.createObjectURL(data)
      const a = document.createElement('a')
      a.href = url
      a.download = `${kind}-${item.id}`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    } catch {
      setToast('Não foi possível abrir o anexo.')
      setTimeout(() => setToast(''), 1800)
    } finally {
      setUploadingKind(null)
    }
  }

  function triggerUpload(item, kind) {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.pdf,image/*'
    input.onchange = (e) => handleUpload(item, kind, e.target.files?.[0])
    input.click()
  }

  return (
    <div>
      <PageHeader
        title={title}
        subtitle={`Fechamento mensal de ${apresentacao.plural}`}
        icon={apresentacao.icone}
        color={pageColor || apresentacao.cor}
        right={
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <input
              type="month"
              value={paraCampoDeData(periodo, 'month')}
              onChange={(e) => setPeriodo(e.target.value)}
              className="ios-input"
              style={{ minWidth: 140, padding: '8px 12px', borderRadius: 10, border: '1px solid var(--color-separator)', fontSize: 14 }}
            />
            <button className="ios-btn ios-btn-primary" onClick={handleGenerate} disabled={generating}>
              {generating ? 'Gerando...' : 'Gerar / Atualizar'}
            </button>
          </div>
        }
      />

      {/* De onde vem o número. Mandar pagar sem saber a origem do valor é o
          jeito mais fácil de pagar errado — e cada tipo apura de um jeito. */}
      <div style={{
        fontSize: 13, color: 'var(--color-text-secondary)', marginBottom: 14,
        padding: '10px 14px', background: 'var(--color-bg-secondary)', borderRadius: 10,
      }}>
        {apresentacao.origem}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12, marginBottom: 16 }}>
        <KpiBox label="Pessoas"  value={fmtNum(meta.counts?.todos || 0)} color="#007AFF" />
        <KpiBox label="A Pagar"  value={fmtBRL(meta.total)} color="#FF9500" />
        <KpiBox label="Pago"     value={fmtBRL(meta.pago)} color="#34C759" />
        <KpiBox label="Pendente" value={fmtBRL(meta.pendente)} color="#FF3B30" />
        <KpiBox label="Pendentes" value={fmtNum(meta.counts?.pendente || 0)} color="#FF9500" />
        <KpiBox label="Pagos"    value={fmtNum(meta.counts?.pago || 0)} color="#34C759" />
      </div>

      {/*
        O "Gerar / Atualizar" nao reescreve fechamento ja quitado. Quando ele
        apura valor DEPOIS do pagamento — uma comissao que nasceu mais tarde no
        mesmo mes —, o numero nao entra por cima do que ja foi pago: aparece
        aqui, com nome e valor, para alguem decidir. Entrar por cima apagava o
        registro do que saiu, e quem nao sabe quanto saiu paga de novo.
      */}
      {aposQuitacao.length > 0 && (
        <div style={{ ...card, borderColor: '#FF9500', background: 'rgba(255,149,0,0.06)', marginBottom: 16 }}>
          <div style={{ fontWeight: 700, color: '#FF9500', marginBottom: 6 }}>
            ⚠️ Valor apurado depois do pagamento
          </div>
          <div style={{ fontSize: 13, lineHeight: 1.5, marginBottom: 8 }}>
            {aposQuitacao.length === 1 ? 'Um fechamento já quitado' : `${aposQuitacao.length} fechamentos já quitados`} deste
            período não {aposQuitacao.length === 1 ? 'foi alterado' : 'foram alterados'}. O valor abaixo nasceu depois da
            quitação e ainda não foi pago:
          </div>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.7 }}>
            {aposQuitacao.map((a) => (
              <li key={a.payout_id}>
                <strong>{a.pessoa_nome}</strong> — {fmtBRL(a.valor_apurado_depois)} (fechamento {a.status})
              </li>
            ))}
          </ul>
        </div>
      )}

      {error && (
        <div style={{ ...card, borderColor: '#FF3B30', background: 'rgba(255,59,48,0.06)', marginBottom: 16 }}>
          <div style={{ fontWeight: 700, color: '#FF3B30' }}>{error}</div>
        </div>
      )}

      {loading ? (
        <div style={{ ...card, textAlign: 'center', padding: 40 }}>
          <div className="ios-spinner" style={{ margin: '0 auto 12px' }} />
          <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>Carregando...</div>
        </div>
      ) : items.length === 0 ? (
        <div className="ios-empty">
          <div style={{ fontSize: 46, marginBottom: 10, lineHeight: 1 }}>🧮</div>
          <div className="ios-empty-title">Nenhum fechamento em {periodo}</div>
          <div className="ios-empty-text">
            Toque em <strong>Gerar / Atualizar</strong> para apurar os valores do período a partir das comissões e das ordens concluídas.
          </div>
        </div>
      ) : (
        /* Cada pessoa num CARTÃO, agora em GRADE: três por faixa numa tela de
           1.200px, um por faixa no celular.

           A tabela antiga tinha nove colunas e 900px de largura mínima — no
           celular "Pagar" ficava fora da tela —, e virou cartão de faixa
           cheia. Mas uma faixa inteira para quatro chips e dois botões deixava
           meia tela de branco à direita e uma pessoa por rolagem: pedido do
           dono em 07/10/2026, "transforma as planilhas em card nessa tela de
           indicadores", o mesmo que já tinha feito Clientes, Veículos e a
           Agenda.

           `alignItems: stretch` é o que faz os cartões da mesma linha
           terminarem juntos; sem ele, quem não tem observação fica mais curto
           e a faixa sai escalonada. */
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(min(320px, 100%), 1fr))',
          gap: 12, alignItems: 'stretch',
        }}>
          {items.map((p) => {
            const falta = Number(p.valor_total ?? 0) - Number(p.valor_pago ?? 0)
            return (
              <div key={p.id} className="ios-card" style={{
                padding: 14, paddingLeft: 16,
                display: 'flex', flexDirection: 'column', gap: 8,
                height: '100%', boxSizing: 'border-box', overflow: 'hidden',
                borderLeft: `4px solid ${STATUS_COLOR[p.status] || '#8E8E93'}`,
              }}>
                {/* `overflowWrap` no nome: num cartão de 320px, "CONTATO DA
                    FEIRA — ORCAMENTO DE 6 CAMINHOES" sairia pela borda. O que
                    estreitou foi o CARTÃO, e é aqui que isso aparece. */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
                  <span style={{ fontWeight: 700, fontSize: 15, overflowWrap: 'anywhere' }}>{p.pessoa_nome}</span>
                  <span className="badge-no-titulo"><Pill status={p.status} /></span>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                  <span className="badge-nos-atributos"><Pill status={p.status} /></span>
                  <Chip cor="gray" icone="👤">{NOME_DA_ORIGEM[p.pessoa_origem] || p.pessoa_origem || '—'}</Chip>
                  <Chip cor="blue" icone="💰">{fmtBRL(p.valor_total)} total</Chip>
                  {Number(p.valor_pago ?? 0) > 0 && <Chip cor="green" icone="✅">{fmtBRL(p.valor_pago)} pago</Chip>}
                  {falta > 0.009 && <Chip cor="orange" icone="⏳">{fmtBRL(falta)} a pagar</Chip>}
                  {p.forma_pagamento && <Chip cor="purple" icone="💳">{p.forma_pagamento}</Chip>}
                  <Chip cor="gray" icone="🔁">{p.ciclo || 'mensal'}</Chip>
                </div>

                {p.observacao && (
                  <div style={{ fontSize: 13, color: 'var(--color-text-secondary)', overflowWrap: 'anywhere' }}>
                    <span style={{ color: 'var(--color-text-tertiary)' }}>Observação: </span>{p.observacao}
                  </div>
                )}

                {/* Os dois anexos em linha própria. Na faixa cheia eles
                    dividiam a linha com os botões (`marginLeft: auto`); num
                    cartão de 320px os quatro não cabem, e o que acontecia era
                    "Editar" cair sozinho numa terceira linha, desalinhado. */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                  <Anexo icone="🧾" rotulo="comprovante" temArquivo={!!p.comprovante_url}
                    ocupado={uploadingKind === `${p.id}:comprovante` || uploadingKind === `${p.id}:comprovante:download`}
                    onAbrir={() => baixarAnexo(p, 'comprovante')}
                    onAnexar={() => triggerUpload(p, 'comprovante')} />
                  <Anexo icone="📄" rotulo="NF" temArquivo={!!p.nf_url}
                    ocupado={uploadingKind === `${p.id}:nf` || uploadingKind === `${p.id}:nf:download`}
                    onAbrir={() => baixarAnexo(p, 'nf')}
                    onAnexar={() => triggerUpload(p, 'nf')} />
                </div>

                {/* Ações no PÉ, centralizadas e coladas embaixo
                    (`marginTop: auto`) — o padrão de botão do painel desde
                    02/10/2026, e o que faz os cartões da mesma faixa terem a
                    linha de botões na mesma altura. */}
                <div className="acoes-cartao" style={{
                  marginTop: 'auto', paddingTop: 4, display: 'flex', gap: 8,
                  alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap',
                }}>
                  {p.status !== 'pago' && (
                    <button className="ios-btn ios-btn-secondary ios-btn-sm" onClick={() => pedirConfirmacaoDePagamento(p)}>Pagar</button>
                  )}
                  <button className="ios-btn ios-btn-secondary ios-btn-sm" onClick={() => openEdit(p)}>Editar</button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* MODAL EDIT — formulário em SEÇÕES (padrão do painel). */}
      {editing && (
        <div className="ios-modal-overlay" onClick={() => setEditing(null)}>
          <div className="ios-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 520 }}>
            <div className="ios-modal-header">
              <button className="ios-btn ios-btn-plain" onClick={() => setEditing(null)}>Cancelar</button>
              <h2>Fechamento</h2>
              <button className="ios-btn ios-btn-plain" style={{ fontWeight: 600 }} onClick={handleSave} disabled={saving}>
                {saving ? '...' : 'Salvar'}
              </button>
            </div>
            <div className="ios-modal-body">
              {/* Identidade do fechamento: de quem é e de que mês. */}
              <div className="ios-card" style={{
                padding: 12, marginBottom: 16,
                borderLeft: `4px solid ${STATUS_COLOR[editing.status] || '#8E8E93'}`,
              }}>
                <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 6 }}>{editing.pessoa_nome}</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  <Chip cor="gray" icone="👤">{NOME_DA_ORIGEM[editing.pessoa_origem] || editing.pessoa_origem || '—'}</Chip>
                  <Chip cor="blue" icone="📅">{editing.periodo}</Chip>
                </div>
              </div>

              <Secao icone="💰" titulo="Valores">
                <div className="ios-form-row">
                  <label>Valor total (R$)</label>
                  <input type="number" step="0.01" value={editForm.valor_total} onChange={(e) => setEditForm({ ...editForm, valor_total: e.target.value })} />
                </div>
                <div className="ios-form-row">
                  <label>Valor pago (R$)</label>
                  <input type="number" step="0.01" value={editForm.valor_pago} onChange={(e) => setEditForm({ ...editForm, valor_pago: e.target.value })} />
                </div>
                <div className="ios-form-row">
                  <label>Status</label>
                  <select value={editForm.status} onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}>
                    <option value="pendente">Pendente</option>
                    <option value="parcial">Parcial</option>
                    <option value="pago">Pago</option>
                    <option value="cancelado">Cancelado</option>
                  </select>
                </div>
              </Secao>

              <Secao icone="💳" titulo="Pagamento">
                <div className="ios-form-row">
                  <label>Forma de pagamento</label>
                  <select value={editForm.forma_pagamento} onChange={(e) => setEditForm({ ...editForm, forma_pagamento: e.target.value })}>
                    {FORMA_PAGAMENTO.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
                  </select>
                </div>
                <div className="ios-form-row">
                  <label>Ciclo</label>
                  <select value={editForm.ciclo} onChange={(e) => setEditForm({ ...editForm, ciclo: e.target.value })}>
                    <option value="mensal">Mensal</option>
                    <option value="quinzenal">Quinzenal</option>
                  </select>
                </div>
                <div className="ios-form-row">
                  <label>Data do pagamento</label>
                  <input type="date" value={paraCampoDeData(editForm.data_pagamento)} onChange={(e) => setEditForm({ ...editForm, data_pagamento: e.target.value })} />
                </div>
              </Secao>

              <Secao icone="📝" titulo="Observação">
                <div className="ios-form-row">
                  <label>Anotação</label>
                  <textarea rows={2} value={editForm.observacao} onChange={(e) => setEditForm({ ...editForm, observacao: e.target.value })} />
                </div>
              </Secao>
            </div>
          </div>
        </div>
      )}

      {aPagar && (
        <div className="ios-modal-overlay" onClick={() => !pagando && setAPagar(null)}>
          <div className="ios-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 440 }}>
            <div className="ios-modal-header">
              <button className="ios-btn ios-btn-plain" onClick={() => setAPagar(null)} disabled={pagando}>Cancelar</button>
              <h2>Confirmar pagamento</h2>
              <span style={{ width: 70 }} />
            </div>
            <div className="ios-modal-body">
              <div className="ios-card" style={{ padding: 12, marginBottom: 16, borderLeft: '4px solid #34C759' }}>
                <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 6 }}>{aPagar.pessoa_nome}</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  <Chip cor="blue" icone="📅">{aPagar.periodo}</Chip>
                  <Chip cor="green" icone="💰">{fmtBRL(aPagar.valor_total)}</Chip>
                </div>
              </div>

              <Secao icone="💳" titulo="Como o dinheiro saiu">
                <div className="ios-form-row">
                  <label>Forma de pagamento</label>
                  <select value={formaDoPagamento} onChange={(e) => setFormaDoPagamento(e.target.value)}>
                    {FORMA_PAGAMENTO.filter((f) => f.value).map((f) => (
                      <option key={f.value} value={f.value}>{f.label}</option>
                    ))}
                  </select>
                </div>
              </Secao>

              {/*
                O texto diz o que nao se ve na tela: o PUT que quita tambem
                marca as comissoes do periodo como pagas, e e por isso que elas
                nao voltam a ser apuradas. Quem nao sabe disso procura o botao
                de baixa em outro lugar — que e exatamente como o vendedor
                recebeu duas vezes em 04/09/2026.
              */}
              <p style={{ fontSize: 12.5, lineHeight: 1.5, color: 'var(--color-text-secondary)', margin: '4px 2px 0' }}>
                Este é o único lugar que paga comissão. Ao confirmar, as comissões
                de {aPagar.periodo} deste vendedor ficam marcadas como pagas e não
                voltam a ser apuradas no próximo fechamento.
              </p>
            </div>
            <div style={{ display: 'flex', justifyContent: 'center', padding: '4px 20px 20px' }}>
              <button className="ios-btn ios-btn-success" onClick={confirmarPagamento} disabled={pagando}>
                {pagando ? 'Pagando...' : `Pagar ${fmtBRL(aPagar.valor_total)}`}
              </button>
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
