import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import api from '../services/api'
import { copyToClipboard, MOTIVO_OPTIONS, caixaDoPainel, dataBr, paraCampoDeData } from '../utils/formatting'
import { getStatusBadge, Toast } from '../utils/ui'
import { corDaMontagem } from '../utils/corDaMontagem'
import PageSizeSelect, { lerPorPaginaSalvo, salvarPorPagina } from '../components/PageSizeSelect'
import PageHeader from '../components/PageHeader'
import IconeDoVeiculo from '../components/IconeDoVeiculo'
import IconeDoRastreador from '../components/IconeDoRastreador'
import IconeDoChip from '../components/IconeDoChip'
import FichaDaMontagem from '../components/FichaDaMontagem'
import SeletorComBusca from '../components/SeletorComBusca'

const up = (v) => caixaDoPainel(v)

/** Chip de atributo, com a cor dizendo o TIPO da informacao. */
const CHIP_VA = {
  blue:   { cor: '#007AFF', fundo: 'rgba(0,122,255,0.10)' },
  purple: { cor: '#AF52DE', fundo: 'rgba(175,82,222,0.12)' },
  pink:   { cor: '#FF2D55', fundo: 'rgba(255,45,85,0.10)' },
  green:  { cor: '#34C759', fundo: 'rgba(52,199,89,0.14)' },
  orange: { cor: '#FF9500', fundo: 'rgba(255,149,0,0.14)' },
  gray:   { cor: 'var(--color-text-secondary)', fundo: 'var(--color-surface-tertiary)' },
}

function ChipVA({ cor = 'gray', icone, children, title, onClick }) {
  const c = CHIP_VA[cor] ?? CHIP_VA.gray
  return (
    <span
      title={title}
      onClick={onClick}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 5,
        padding: '3px 10px', borderRadius: 999,
        fontSize: 12, fontWeight: 600, lineHeight: 1.4,
        color: c.cor, background: c.fundo,
        cursor: onClick ? 'pointer' : 'default',
      }}
    >
      {icone && <span aria-hidden="true">{icone}</span>}
      {children}
    </span>
  )
}

/**
 * Uma das tres pecas do conjunto. O quadradinho trazia as letras `VE`, `DI` e
 * `CH` — abreviacao que so quem escreveu o codigo decifra. Emoji diz a mesma
 * coisa sem precisar de legenda.
 */
function Peca({ icone, fundo, titulo, detalhe }) {
  return (
    /* A peca nao tem mais clique proprio: quem recebe o clique e o CARTAO, e
       ele abre a ficha. Enquanto cada peca copiava, as tres areas pareciam
       tres destinos diferentes e levavam ao mesmo "Copiado!". */
    <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 10 }}>
      <div style={{
        width: 36, height: 36, flexShrink: 0, borderRadius: 9,
        background: fundo, display: 'flex', alignItems: 'center',
        justifyContent: 'center', fontSize: 18, lineHeight: 1,
      }} aria-hidden="true">{icone}</div>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontWeight: 600, fontSize: 15, wordBreak: 'break-word' }}>{titulo}</div>
        <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>{detalhe}</div>
      </div>
    </div>
  )
}

export default function VehicleAssembly() {
  /**
   * A ordem de servico que trouxe o tecnico ate aqui.
   *
   * A tela Montar Veiculo e a ultima etapa da instalacao: e nela que nasce o
   * vinculo rastreador + chip + placa. Ate 26/08/2026 ela nao sabia de ordem
   * nenhuma — o tecnico saia da OS, procurava a placa de novo aqui, montava, e
   * as duas coisas nunca se encontravam no banco. Com `?os=` a montagem nasce
   * amarrada a ordem, e e por esse vinculo que a ativacao comercial acha a
   * montagem certa quando a OS for concluida.
   */
  const [params] = useSearchParams()
  const osDaUrl = params.get('os') || ''
  const placaDaUrl = params.get('veiculo') || ''

  const [assemblies, setAssemblies] = useState([])
  const [meta, setMeta] = useState(null)
  const [loading, setLoading] = useState(true)
  const [page, setPage] = useState(1)
  const [perPage, setPerPageState] = useState(lerPorPaginaSalvo)
  const [search, setSearch] = useState('')
  const [showModal, setShowModal] = useState(false)
  const [available, setAvailable] = useState({ vehicles: [], devices: [], chips: [] })
  const [loadingAvailable, setLoadingAvailable] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [toastMsg, setToastMsg] = useState('')
  const [form, setForm] = useState({
    vehicle_id: '',
    device_id: '',
    chip_id: '',
    data_instalacao: new Date().toISOString().split('T')[0],
  })

  /* A ficha da montagem (09/10/2026). O cartao inteiro abre este quadro; antes
     ele so copiava, e clicar para LER devolvia "Copiado!" e nada mais. */
  const [vendo, setVendo] = useState(null)

  // Action modal (desmontar com motivo obrigatorio)
  const [removeTarget, setRemoveTarget] = useState(null)
  const [removing, setRemoving] = useState(false)
  const [motivoTipo, setMotivoTipo] = useState('')
  const [motivoDetalhe, setMotivoDetalhe] = useState('')

  // Ativacao comercial pelo gestor: montar NAO ativa (senao sincronizar geraria
  // cobranca sozinho — o caso da DRIVE, 28/09). Aqui o gestor marca uma ou mais
  // placas montadas-mas-nao-ativadas e ATIVA; so entao elas entram em fatura.
  const [selecionadas, setSelecionadas] = useState(() => new Set())
  const [ativarEm, setAtivarEm] = useState(new Date().toISOString().split('T')[0])
  const [ativando, setAtivando] = useState(false)

  const copy = (text) => copyToClipboard(text, setToastMsg)

  function toggleSelecionada(id) {
    setSelecionadas(prev => {
      const n = new Set(prev)
      if (n.has(id)) n.delete(id); else n.add(id)
      return n
    })
  }

  /*
    AS TRES LISTAS DA MONTAGEM, prontas para a busca por digitacao.

    Medido no banco em 09/10/2026, na APOLLOSAT: 413 veiculos, 422
    rastreadores e 395 chips. Num `<select>` nativo isso e uma roda gigante —
    e aqui ela girava TRES vezes na mesma tela, uma por campo. Pior: a opcao
    mais longa de Montar Veiculo e o que estourava a largura do modal (a
    `min-width: 0` do `.ios-form-row` em `cupertino.css` nasceu deste campo),
    entao a lista nativa abria FORA da caixa.

    Cada item leva um `rotulo` curto — o que a pessoa SABE de cor (a placa, o
    IMEI, o numero do chip) — e um `detalhe` com o resto. A busca procura nos
    dois, entao tambem acha pelo modelo, pela operadora ou pelo nome do dono.
  */
  const opcoesDeVeiculo = useMemo(
    () => available.vehicles.map((v) => ({
      valor: String(v.id),
      rotulo: v.placa,
      detalhe: [
        [v.marca, v.modelo, v.ano].filter(Boolean).join(' '),
        v.client_nome || '',
      ].filter(Boolean).join(' · '),
    })),
    [available.vehicles]
  )

  const opcoesDeRastreador = useMemo(
    () => available.devices.map((d) => ({
      valor: String(d.id),
      rotulo: `IMEI ${d.imei}`,
      detalhe: [d.modelo, d.fabricante].filter(Boolean).join(' '),
    })),
    [available.devices]
  )

  const opcoesDeChip = useMemo(
    () => available.chips.map((c) => ({
      valor: String(c.id),
      rotulo: c.numero || c.iccid,
      detalhe: [c.operadora || 'Operadora?', c.numero && c.iccid ? `ICCID ${c.iccid}` : '']
        .filter(Boolean).join(' · '),
    })),
    [available.chips]
  )

  async function ativarSelecionadas() {
    if (selecionadas.size === 0) return
    if (!window.confirm(`Ativar ${selecionadas.size} placa(s) desde ${ativarEm}? A partir da ativacao elas entram em cobranca.`)) return
    setAtivando(true)
    try {
      const { data } = await api.post('/vehicle-assembly/ativar', {
        ids: [...selecionadas],
        ativar_em: ativarEm,
      })
      setToastMsg(data.message || 'Placas ativadas.')
      setSelecionadas(new Set())
      fetchAssemblies()
    } catch (err) {
      alert(err.response?.data?.message || 'Erro ao ativar placas.')
    } finally {
      setAtivando(false)
    }
  }

  // Trocar o tamanho da pagina volta para a primeira: quem esta na pagina 8 e
  // passa para 50 por pagina cairia numa pagina que nao existe mais.
  const setPerPage = useCallback((n) => {
    setPerPageState(n)
    salvarPorPagina(n)
    setPage(1)
  }, [])

  const fetchAssemblies = useCallback(async () => {
    setLoading(true)
    try {
      const params = { page, per_page: perPage }
      if (search) params.search = search
      const { data } = await api.get('/vehicle-assembly', { params })
      setAssemblies(data.data || [])
      setMeta(data.meta || null)
    } catch {
      setAssemblies([])
    } finally {
      setLoading(false)
    }
  }, [page, perPage, search])

  useEffect(() => { fetchAssemblies() }, [fetchAssemblies])

  // Chegou pela ordem de servico: abre a montagem direto.
  //
  // Quem chega aqui com `?os=` clicou em "Montar" dentro da OS — ja disse o
  // que quer fazer. Obrigar a clicar de novo em "Montar Veiculo" seria pedir
  // a mesma decisao duas vezes, e e o tipo de atrito que faz o tecnico
  // desistir do caminho certo e montar pela tela solta, sem vinculo nenhum.
  //
  // `osDaUrl` na dependencia e nao `[]`: navegar de uma OS para outra sem
  // sair da tela precisa reabrir com a ordem nova.
  useEffect(() => {
    if (osDaUrl) openModal()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [osDaUrl])

  async function openModal() {
    setShowModal(true)
    setFormError('')
    setForm({
      vehicle_id: placaDaUrl,
      device_id: '',
      chip_id: '',
      data_instalacao: new Date().toISOString().split('T')[0],
      service_order_id: osDaUrl || null,
    })
    setLoadingAvailable(true)
    try {
      const { data } = await api.get('/vehicle-assembly/available')
      setAvailable(data.data || { vehicles: [], devices: [], chips: [] })
    } catch {
      setAvailable({ vehicles: [], devices: [], chips: [] })
    } finally {
      setLoadingAvailable(false)
    }
  }

  async function handleSave(e) {
    e.preventDefault()
    if (!form.vehicle_id || !form.device_id) {
      setFormError('Selecione um veículo e um dispositivo.')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const payload = { ...form }
      if (!payload.chip_id) delete payload.chip_id
      if (!payload.service_order_id) delete payload.service_order_id
      const { data } = await api.post('/vehicle-assembly', payload)
      if (data.success) {
        setShowModal(false)
        fetchAssemblies()
      } else {
        setFormError(data.message || 'Erro ao montar.')
      }
    } catch (err) {
      setFormError(err.response?.data?.message || 'Erro ao montar veículo.')
    } finally {
      setSaving(false)
    }
  }

  function openRemoveModal(item) {
    setRemoveTarget(item)
    setMotivoTipo('')
    setMotivoDetalhe('')
  }

  async function confirmRemove() {
    if (!removeTarget || !motivoTipo) return
    setRemoving(true)
    try {
      await api.delete(`/vehicle-assembly/${removeTarget.id}`, {
        data: { motivo_tipo: motivoTipo, motivo_detalhe: motivoDetalhe },
      })
      setRemoveTarget(null)
      fetchAssemblies()
    } catch (err) {
      alert(err.response?.data?.message || 'Erro ao desmontar.')
    } finally {
      setRemoving(false)
    }
  }

  // useRef, e nao `let`: uma variavel do corpo do componente e reinicializada
  // a cada render, entao `clearTimeout` sempre limpava `null` e o debounce
  // nunca debouncava — cada tecla disparava uma listagem.
  const searchTimer = useRef(null)
  function handleSearch(value) {
    clearTimeout(searchTimer.current)
    searchTimer.current = setTimeout(() => {
      setPage(1)
      setSearch(value)
    }, 400)
  }

  const selectedVehicle = available.vehicles.find(v => String(v.id) === String(form.vehicle_id))
  const selectedDevice = available.devices.find(d => String(d.id) === String(form.device_id))
  const selectedChip = available.chips.find(c => String(c.id) === String(form.chip_id))

  return (
    <div>
      <PageHeader
        title="Montar Veículo"
        icon="🔩"
        color="purple"
        subtitle="Juntar veículo, rastreador e chip — é daqui que nasce a montagem."
        right={
          <button className="ios-btn ios-btn-primary" onClick={openModal}>
            + Nova Montagem
          </button>
        }
      />

      <div className="ios-search">
        <span className="ios-search-icon">🔍</span>
        <input
          type="text"
          placeholder="Buscar por placa, IMEI, cliente..."
          defaultValue={search}
          onChange={e => handleSearch(e.target.value)}
        />
      </div>

      {/* Barra de ativacao comercial — so aparece quando ha placa montada e nao
          ativada nesta pagina. Ativar e o gatilho de cobranca (clausula 12.2),
          por isso e um ato deliberado do gestor, e nunca efeito do sync. */}
      {(() => {
        const naoAtivadas = assemblies.filter(a => a.status === 'ativo' && !a.ativado_em)
        if (naoAtivadas.length === 0) return null
        const todasMarcadas = naoAtivadas.every(a => selecionadas.has(a.id))
        return (
          <div className="ios-card" style={{ padding: 14, marginBottom: 16, display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            <div style={{ fontSize: 14, fontWeight: 600 }}>
              Ativação comercial
              <div style={{ fontSize: 12, fontWeight: 400, color: 'var(--color-text-secondary)' }}>
                {naoAtivadas.length} placa(s) montada(s) e ainda não ativada(s). Ativar inicia a cobrança.
              </div>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={todasMarcadas}
                onChange={() => setSelecionadas(prev => {
                  const n = new Set(prev)
                  if (todasMarcadas) naoAtivadas.forEach(a => n.delete(a.id))
                  else naoAtivadas.forEach(a => n.add(a.id))
                  return n
                })}
              />
              Selecionar todas
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
              Ativar desde
              <input
                type="date"
                value={paraCampoDeData(ativarEm)}
                max={new Date().toISOString().split('T')[0]}
                onChange={e => setAtivarEm(e.target.value)}
                style={{ padding: '4px 8px' }}
              />
            </label>
            <button
              className="ios-btn ios-btn-primary"
              style={{ marginLeft: 'auto' }}
              disabled={selecionadas.size === 0 || ativando}
              onClick={ativarSelecionadas}
            >
              {ativando ? 'Ativando...' : `Ativar selecionadas (${selecionadas.size})`}
            </button>
          </div>
        )
      })()}

      {loading ? (
        <div className="ios-loading"><div className="ios-spinner" /></div>
      ) : assemblies.length === 0 ? (
        <div className="ios-empty">
          <div style={{ fontSize: 46, marginBottom: 10, lineHeight: 1 }}>🔧</div>
          <div className="ios-empty-title">Nenhum conjunto montado</div>
          <div className="ios-empty-text">
            Montar e amarrar <strong>veículo + rastreador + chip</strong> num conjunto só. É o
            {' '}último passo da instalação, e sem ele a placa não tem de onde receber posição.
            {' '}Comece em <strong>+ Nova Montagem</strong>.
          </div>
        </div>
      ) : (
        <>
          {/* Cards de montagem */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: 16 }}>
            {assemblies.map(item => (
              /* O CARTAO INTEIRO ABRE A FICHA (09/10/2026, pedido do dono).
                 As tres pecas copiavam ao serem clicadas, e eram tres quartos
                 da area do cartao: quem clicava para ver o conjunto recebia
                 "Copiado!" — nenhuma informacao nova, e a area de transferencia
                 trocada sem ter pedido. A copia continua existindo DENTRO da
                 ficha, onde e um ato escolhido.

                 `role`/`tabIndex`/`onKeyDown`: o cartao virou um botao, e botao
                 que so o mouse alcanca deixa de fora quem navega por teclado.
                 O checkbox e o Desmontar seguram o clique (`stopPropagation`):
                 sem isso, marcar uma placa para ativar abriria a ficha por
                 cima da selecao. */
              <div
                key={item.id}
                className="ios-card"
                role="button"
                tabIndex={0}
                title="Ver a ficha desta montagem"
                onClick={() => setVendo(item)}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return
                  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setVendo(item) }
                }}
                style={{
                  padding: 16, paddingLeft: 18, cursor: 'pointer',
                  borderLeft: `4px solid ${corDaMontagem(item.status)}`,
                }}
              >
                {/* Header com status */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {item.status === 'ativo' && !item.ativado_em && (
                      <input
                        type="checkbox"
                        title="Selecionar para ativar comercialmente"
                        checked={selecionadas.has(item.id)}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() => toggleSelecionada(item.id)}
                      />
                    )}
                    {getStatusBadge(item.status)}
                  </div>
                  {item.status === 'ativo' && (
                    <button
                      className="ios-btn ios-btn-destructive ios-btn-sm"
                      onClick={(e) => { e.stopPropagation(); openRemoveModal(item) }}
                    >
                      Desmontar
                    </button>
                  )}
                </div>

                <Peca
                  /* O icone do veiculo montado sai na forma do TIPO e na cor
                   * CADASTRADA — e aqui a cor importa duas vezes: o tecnico
                   * confere no patio se montou no veiculo certo, e a placa
                   * sozinha nao ajuda quando o cadastro esta sem ela (87 dos
                   * 413 da APOLLOSAT). */
                  icone={<IconeDoVeiculo veiculo={item} tamanho={22} />}
                  fundo="rgba(0,122,255,0.12)"
                  titulo={item.placa || '-'}
                  detalhe={
                    ([item.marca, item.veiculo_modelo, item.ano].filter(Boolean).join(' ') || 'Veículo')
                    + (item.cor ? ` · ${item.cor}` : '')
                  }
                />

                <Peca
                  /* As ondas contam a TECNOLOGIA: 2G desenha uma so, e 2G e o
                   * aparelho que vai ter de ser trocado — as operadoras estao
                   * desligando a rede. Sao 80 dos 591 em producao. */
                  icone={<IconeDoRastreador aparelho={item} tamanho={22} />}
                  fundo="rgba(175,82,222,0.12)"
                  titulo={item.imei || 'Sem IMEI'}
                  detalhe={[item.device_modelo, item.fabricante, item.tecnologia].filter(Boolean).join(' · ') || 'Rastreador'}
                />

                <Peca
                  /* O SIM com rede reserva ganha as duas ondas; os outros 563
                   * ficam com o chip limpo. A operadora continua no texto. */
                  icone={<IconeDoChip chip={item} tamanho={22} />}
                  fundo="rgba(255,45,85,0.12)"
                  titulo={item.chip_numero || item.iccid || 'Sem chip'}
                  detalhe={item.operadora || 'Sem operadora'}
                />

                {/* Ativacao comercial: e o que decide se a placa entra em
                    fatura. Montada e nao ativada NAO cobra — de proposito. */}
                {/* O rodape em CHIPS: a ativacao comercial era uma linha de
                    texto com um bolinha ●/○ na frente, e cliente e data vinham
                    noutra linha cinza, do mesmo tamanho. A ativacao e a unica
                    informacao do cartao que decide DINHEIRO (montada e nao
                    ativada nao entra em fatura, de proposito) e precisa pesar
                    mais que as outras duas. */}
                <div style={{
                  borderTop: '1px solid var(--color-separator)',
                  paddingTop: 10, marginTop: 4,
                  display: 'flex', flexWrap: 'wrap', gap: 6,
                }}>
                  {item.status === 'ativo' && (
                    item.ativado_em
                      ? <ChipVA cor="green" icone="✅" title="A placa entra em fatura">Ativada em {dataBr(item.ativado_em, '-')}</ChipVA>
                      : <ChipVA cor="orange" icone="⏸" title="Montada, mas sem cobrança">Não ativada — não fatura</ChipVA>
                  )}
                  <ChipVA icone="👤">{item.client_nome || 'Sem cliente'}</ChipVA>
                  <ChipVA icone="📅">{dataBr(item.data_instalacao, '-')}</ChipVA>
                </div>
              </div>
            ))}
          </div>

          {/* Pagination */}
          {meta && meta.total > 0 && (
            <div className="ios-pagination">
              <span>{meta.from}-{meta.to} de {meta.total}</span>
              <div className="ios-pagination-buttons">
                <PageSizeSelect value={perPage} onChange={setPerPage} />
                {meta.last_page > 1 && (
                  <>
                    <button
                      className="ios-pagination-btn"
                      disabled={meta.current_page <= 1}
                      onClick={() => setPage(meta.current_page - 1)}
                    >Anterior</button>
                    <button
                      className="ios-pagination-btn"
                      disabled={meta.current_page >= meta.last_page}
                      onClick={() => setPage(meta.current_page + 1)}
                    >Próximo</button>
                  </>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* Modal de Nova Montagem */}
      {showModal && (
        <div className="ios-modal-overlay">
          <div className="ios-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 520 }}>
            <div className="ios-modal-header">
              <button className="ios-btn ios-btn-plain" onClick={() => setShowModal(false)}>Cancelar</button>
              <h2>Montar Veículo</h2>
              <button
                className="ios-btn ios-btn-plain"
                style={{ fontWeight: 600 }}
                onClick={handleSave}
                disabled={saving}
              >
                {saving ? '...' : 'Montar'}
              </button>
            </div>
            <div className="ios-modal-body">
              {osDaUrl && (
                <div style={{
                  padding: '10px 14px', marginBottom: 16,
                  background: 'rgba(0,122,255,0.08)', borderRadius: 8,
                  fontSize: 14, color: 'var(--color-blue)',
                }}>
                  Montagem da ordem de serviço <strong>#{osDaUrl}</strong>. O
                  conjunto nasce vinculado a ela — é esse vínculo que faz a
                  placa ganhar data de ativação quando a OS for concluída.
                </div>
              )}
              {formError && (
                <div style={{
                  padding: '10px 14px', marginBottom: 16,
                  background: 'rgba(255,59,48,0.08)', borderRadius: 8,
                  fontSize: 14, color: 'var(--color-red)',
                }}>
                  {formError}
                </div>
              )}

              {loadingAvailable ? (
                <div className="ios-loading"><div className="ios-spinner" /></div>
              ) : (
                <form onSubmit={handleSave}>
                  <div className="ios-list-header" style={{ paddingLeft: 4 }}>🚗 Veículo</div>
                  <div className="ios-list" style={{ background: 'var(--color-surface-secondary)' }}>
                    {/* Veiculo */}
                    <div className="ios-form-row">
                      <label>Veículo *</label>
                      <div style={{ flex: '1 1 0', minWidth: 0 }}>
                        <SeletorComBusca
                          obrigatorio
                          itens={opcoesDeVeiculo}
                          valor={form.vehicle_id}
                          aoEscolher={v => setForm(f => ({ ...f, vehicle_id: v }))}
                          placeholder="Digite a placa, o modelo ou o cliente"
                          vazio="Nenhum veículo disponível com esse termo"
                          desabilitado={available.vehicles.length === 0}
                        />
                      </div>
                      {available.vehicles.length === 0 && (
                        <div style={{ fontSize: 12, color: 'var(--color-orange)', marginTop: 4 }}>
                          Nenhum veículo disponível. Todos já estão montados ou inativos.
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="ios-list-header" style={{ marginTop: 12, paddingLeft: 4 }}>📟 Equipamento</div>
                  <div className="ios-list" style={{ background: 'var(--color-surface-secondary)' }}>
                    {/* Dispositivo */}
                    <div className="ios-form-row">
                      <label>Rastreador (Dispositivo) *</label>
                      <div style={{ flex: '1 1 0', minWidth: 0 }}>
                        <SeletorComBusca
                          obrigatorio
                          itens={opcoesDeRastreador}
                          valor={form.device_id}
                          aoEscolher={v => setForm(f => ({ ...f, device_id: v }))}
                          placeholder="Digite o IMEI ou o modelo"
                          vazio="Nenhum rastreador disponível com esse termo"
                          desabilitado={available.devices.length === 0}
                        />
                      </div>
                      {available.devices.length === 0 && (
                        <div style={{ fontSize: 12, color: 'var(--color-orange)', marginTop: 4 }}>
                          Nenhum rastreador disponível. Cadastre ou libere um dispositivo.
                        </div>
                      )}
                    </div>

                    {/* Chip */}
                    <div className="ios-form-row">
                      <label>Chip (opcional)</label>
                      <div style={{ flex: '1 1 0', minWidth: 0 }}>
                        <SeletorComBusca
                          itens={opcoesDeChip}
                          valor={form.chip_id}
                          aoEscolher={v => setForm(f => ({ ...f, chip_id: v }))}
                          placeholder="Sem chip — digite o número ou o ICCID"
                          vazio="Nenhum chip disponível com esse termo"
                          desabilitado={available.chips.length === 0}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="ios-list-header" style={{ marginTop: 12, paddingLeft: 4 }}>📅 Instalação</div>
                  <div className="ios-list" style={{ background: 'var(--color-surface-secondary)' }}>
                    {/* Data instalacao */}
                    <div className="ios-form-row">
                      <label>Data Instalação *</label>
                      <input
                        type="date"
                        value={paraCampoDeData(form.data_instalacao)}
                        onChange={e => setForm(f => ({ ...f, data_instalacao: e.target.value }))}
                        required
                      />
                    </div>
                  </div>

                  {/*
                    O PREVIEW E SEMPRE RENDERIZADO, mesmo vazio.
                    Ate 08/09/2026 ele so aparecia depois da primeira escolha —
                    e o modal e centrado verticalmente, entao surgir do nada
                    empurrava TODOS os campos de baixo para cima. No percurso de
                    usabilidade meu clique seguinte, no rastreador, caiu no
                    campo errado, com o formulario parecendo preenchido.
                    Reservar a altura desde o inicio custa uma caixa cinza e
                    impede a montagem sair com o rastreador de outro.
                  */}
                  <div style={{
                    marginTop: 20, padding: 16, borderRadius: 12,
                    background: 'var(--color-bg-tertiary)',
                  }}>
                    <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 12, color: 'var(--color-text-secondary)' }}>
                      Preview da Montagem
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'center', minHeight: 46 }}>
                      {!selectedVehicle && !selectedDevice && !selectedChip && (
                        <div style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
                          Escolha o veículo e o rastreador acima.
                        </div>
                      )}
                        {selectedVehicle && (
                          <div style={{
                            padding: '8px 14px', borderRadius: 10,
                            background: 'var(--color-blue)', color: 'white',
                            fontSize: 13, fontWeight: 600, textAlign: 'center',
                          }}>
                            {selectedVehicle.placa}
                            <div style={{ fontSize: 11, opacity: 0.8 }}>
                              {[selectedVehicle.marca, selectedVehicle.modelo].filter(Boolean).join(' ')}
                            </div>
                          </div>
                        )}
                        <span style={{ fontSize: 18, color: 'var(--color-text-secondary)' }}>+</span>
                        {selectedDevice && (
                          <div style={{
                            padding: '8px 14px', borderRadius: 10,
                            background: 'var(--color-purple)', color: 'white',
                            fontSize: 13, fontWeight: 600, textAlign: 'center',
                          }}>
                            {selectedDevice.imei}
                            <div style={{ fontSize: 11, opacity: 0.8 }}>
                              {selectedDevice.modelo || selectedDevice.fabricante || 'Rastreador'}
                            </div>
                          </div>
                        )}
                        {selectedChip && (
                          <>
                            <span style={{ fontSize: 18, color: 'var(--color-text-secondary)' }}>+</span>
                            <div style={{
                              padding: '8px 14px', borderRadius: 10,
                              background: 'var(--color-pink)', color: 'white',
                              fontSize: 13, fontWeight: 600, textAlign: 'center',
                            }}>
                              {selectedChip.numero || selectedChip.iccid}
                              <div style={{ fontSize: 11, opacity: 0.8 }}>
                                {selectedChip.operadora || 'Chip'}
                              </div>
                            </div>
                          </>
                        )}
                    </div>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Action Modal - Desmontar com motivo obrigatorio */}
      {removeTarget && (
        <div className="ios-modal-overlay">
          <div className="ios-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 440 }}>
            <div className="ios-modal-header">
              <button className="ios-btn ios-btn-plain" onClick={() => !removing && setRemoveTarget(null)} disabled={removing}>Fechar</button>
              <h2>Desmontar Veículo</h2>
              <div style={{ width: 44 }} />
            </div>
            <div className="ios-modal-body">
              <div style={{ textAlign: 'center', marginBottom: 16 }}>
                <div style={{ fontSize: 17, fontWeight: 600, marginBottom: 4 }}>{removeTarget.placa || `#${removeTarget.id}`}</div>
                <div style={{ fontSize: 14, color: 'var(--color-text-secondary)' }}>
                  IMEI: {removeTarget.imei || '-'}
                </div>
              </div>

              <div style={{ marginBottom: 12 }}>
                <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--color-text-secondary)', display: 'block', marginBottom: 8 }}>Motivo *</label>
                {MOTIVO_OPTIONS.map(opt => (
                  <label key={opt.value} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', cursor: 'pointer', fontSize: 14 }}>
                    <input
                      type="radio"
                      name="motivo_tipo_assembly"
                      value={opt.value}
                      checked={motivoTipo === opt.value}
                      onChange={() => setMotivoTipo(opt.value)}
                    />
                    {opt.label}
                  </label>
                ))}
              </div>
              {motivoTipo === 'outros' && (
                <div style={{ marginBottom: 12 }}>
                  <textarea
                    value={motivoDetalhe}
                    onChange={e => setMotivoDetalhe(up(e.target.value))}
                    placeholder="Descreva o motivo..."
                    rows={3}
                    style={{ width: '100%', borderRadius: 8, border: '1px solid var(--color-separator)', padding: 10, fontSize: 14, resize: 'vertical', textTransform: 'uppercase' }}
                  />
                </div>
              )}

              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}>
                <button className="ios-btn ios-btn-secondary" onClick={() => setRemoveTarget(null)} disabled={removing}>Cancelar</button>
                <button className="ios-btn ios-btn-destructive" onClick={confirmRemove} disabled={removing || !motivoTipo}>
                  {removing ? 'Desmontando...' : 'Confirmar Desmontagem'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* A ficha da montagem. Ela nao busca nada: o cartao clicado ja traz o
          conjunto inteiro, e quadro que pisca "carregando" para mostrar o que
          ja estava na tela parece lento sem motivo. */}
      {vendo && (
        <FichaDaMontagem
          montagem={vendo}
          aoFechar={() => setVendo(null)}
          aoCopiar={copy}
          /* Fecha a ficha e abre a MESMA confirmacao de desmontar do cartao —
             com motivo obrigatorio. O item vai guardado numa constante porque
             `setVendo(null)` apaga o estado antes da linha seguinte rodar. */
          aoDesmontar={() => {
            const item = vendo
            setVendo(null)
            openRemoveModal(item)
          }}
        />
      )}

      <Toast message={toastMsg} />
    </div>
  )
}
